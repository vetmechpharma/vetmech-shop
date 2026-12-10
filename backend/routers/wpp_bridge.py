"""Opt-in Windows connector for CRM conversations only; never used for OTP."""
import hmac
import os
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo import ReturnDocument
from db import db
from security import require_module
from crm_contacts import contact_phones, crm_suppression, outreach_blocked, directory_contacts

router = APIRouter(prefix="/api", tags=["windows-whatsapp"])
COL = "crm_whatsapp_messages"

def now():
    return datetime.now(timezone.utc)

def requested():
    return os.getenv("WPP_CRM_ENABLED", "").lower() == "true"

def enabled():
    return requested() and len(os.getenv("WPP_CRM_BRIDGE_KEY", "")) >= 32

def authenticate(request: Request):
    key = os.getenv("WPP_CRM_BRIDGE_KEY", "")
    if not enabled() or not hmac.compare_digest(request.headers.get("X-WPP-Bridge-Key", ""), key):
        raise HTTPException(401, "Connector authentication required")

def session_name():
    return os.getenv("WPP_CRM_SESSION", "ANIMITRA-TEST")

class Poll(BaseModel):
    session: str = Field(max_length=80)
    connected: bool

class Result(BaseModel):
    id: str = Field(max_length=100)
    lease: str = Field(max_length=100)
    status: str
    provider_id: str = Field(default="", max_length=500)

@router.get("/crm/whatsapp/windows-status")
async def status(admin=Depends(require_module("tickets"))):
    state = await db.settings.find_one({"id": "wpp_crm_heartbeat"}, {"_id": 0}) or {}
    try:
        age = (now() - datetime.fromisoformat(state["at"])).total_seconds()
        online = 0 <= age < 35
    except (KeyError, ValueError, TypeError):
        online = False
    return {"enabled": requested(), "configured": enabled(), "online": enabled() and online,
            "connected": enabled() and online and state.get("connected") is True,
            "session": session_name() if enabled() else None}

@router.post("/integrations/wpp/claim", dependencies=[Depends(authenticate)])
async def claim(body: Poll):
    if body.session != session_name():
        raise HTTPException(403, "Wrong session")
    t = now()
    await db.settings.update_one({"id": "wpp_crm_heartbeat"}, {"$set": {
        "at": t.isoformat(), "connected": body.connected}}, upsert=True)
    messages = db[COL]
    # Expired claims are uncertain, never automatically resent.
    await messages.update_many({"engine": "wppconnect", "status": "sending",
        "lease_until": {"$lt": t.isoformat()}}, {"$set": {"status": "uncertain"}})
    await messages.update_many({"engine": "wppconnect", "status": "queued",
        "created_at": {"$lt": (t-timedelta(hours=24)).isoformat()}},
        {"$set": {"status": "expired"}})
    if not body.connected:
        return {"job": None}
    from helpers import new_id
    from routers.tickets import _crm_accounts
    lease = new_id()
    job = await messages.find_one_and_update(
        {"engine": "wppconnect", "status": "queued", "direction": "outgoing"},
        {"$set": {"status": "sending", "lease": lease, "lease_until": (t+timedelta(seconds=120)).isoformat()}},
        sort=[("created_at", 1)], return_document=ReturnDocument.AFTER)
    if not job:
        return {"job": None}
    stored = await db.crm_customers.find({}, {"_id": 0}).to_list(None)
    matches = [c for c in directory_contacts(stored, await _crm_accounts(), True)
               if job["phone"] in contact_phones(c)]
    if len(matches) != 1 or matches[0]["id"] != job["contact_id"] or outreach_blocked(matches[0], await crm_suppression(db)):
        await messages.update_one({"id": job["id"], "lease": lease}, {"$set": {"status": "cancelled"}})
        return {"job": None}
    return {"job": {"id": job["id"], "lease": lease, "phone": "91"+job["phone"], "text": job["text"]}}

@router.post("/integrations/wpp/result", dependencies=[Depends(authenticate)])
async def result(body: Result):
    if body.status not in {"sent", "failed", "uncertain"} or (body.status == "sent" and not body.provider_id):
        raise HTTPException(400, "Invalid result")
    q = {"id": body.id, "lease": body.lease, "engine": "wppconnect"}
    row = await db[COL].find_one(q)
    if not row:
        raise HTTPException(404, "Unknown job")
    if row.get("status") == body.status and row.get("provider_id", "") == body.provider_id:
        return {"ok": True}
    updated = await db[COL].update_one({**q, "status": {"$in": ["sending", "uncertain"]}},
        {"$set": {"status": body.status, "provider_id": body.provider_id, "completed_at": now().isoformat()}})
    if not updated.modified_count:
        raise HTTPException(409, "Job already finalized")
    return {"ok": True}
