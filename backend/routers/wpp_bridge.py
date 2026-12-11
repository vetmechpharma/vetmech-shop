"""Opt-in Windows connector for CRM conversations only; never used for OTP."""
import base64
import hmac
import os
import re
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from wpp_attachment import parse_attachment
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

def reply_session():
    value = os.getenv("WPP_CRM_REPLY_SESSION", "").strip()
    return value if enabled() and value != session_name() and re.fullmatch(r"[A-Za-z0-9_-]{1,80}", value) else ""

async def reply_connection():
    name = reply_session()
    state = await db.settings.find_one({"id": "wpp_reply_heartbeat"}, {"_id": 0}) or {}
    try:
        age = (now() - datetime.fromisoformat(state["at"])).total_seconds()
        online = bool(name and state.get("session") == name and 0 <= age < 35)
    except (KeyError, ValueError, TypeError):
        online = False
    return {"session": name, "connected": online and state.get("connected") is True, "online": online}

async def reply_allowed(contact_id, phone, sender, incoming_id):
    if not sender or sender != reply_session() or not incoming_id:
        return False
    # Only reply to a recent customer-initiated conversation on this exact account.
    row = await db[COL].find_one({"id": incoming_id, "contact_id": contact_id,
        "phone": phone, "direction": "incoming", "sender_session": sender,
        "created_at": {"$gte": (now()-timedelta(hours=24)).isoformat()}}, {"_id": 1})
    return bool(row)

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
            "session": session_name() if enabled() else None, "reply": await reply_connection()}

class SessionInventoryItem(BaseModel):
    session: str = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9_-]+$")
    status: str = Field(max_length=40)

class SessionInventory(BaseModel):
    session: str = Field(max_length=80)
    items: list[SessionInventoryItem] = Field(max_length=50)

@router.post("/integrations/wpp/session-inventory", dependencies=[Depends(authenticate)])
async def record_session_inventory(body: SessionInventory):
    if body.session != session_name():
        raise HTTPException(403, "Wrong connector session")
    # Metadata only: never receive or store tokens, QR codes or phone numbers.
    items = {item.session: {"id": item.session, "name": item.session,
                            "status": item.status.upper() if re.fullmatch(r"[A-Za-z0-9_-]+", item.status) else "UNKNOWN"}
             for item in body.items}
    await db.settings.update_one({"id": "wpp_session_inventory"},
        {"$set": {"at": now().isoformat(), "items": list(items.values()), "source_session": body.session}}, upsert=True)
    return {"ok": True}

@router.post("/integrations/wpp/claim", dependencies=[Depends(authenticate)])
async def claim(body: Poll):
    secondary = bool(reply_session() and body.session == reply_session())
    if body.session != session_name() and not secondary:
        raise HTTPException(403, "Wrong session")
    t = now()
    await db.settings.update_one({"id": "wpp_reply_heartbeat" if secondary else "wpp_crm_heartbeat"}, {"$set": {
        "at": t.isoformat(), "connected": body.connected, "session": body.session}}, upsert=True)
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
        {"engine": "wppconnect", "status": "queued", "direction": "outgoing",
         **({"sender_session": body.session, "reply_to": {"$exists": True}} if secondary else
            {"$or": [{"sender_session": {"$exists": False}}, {"sender_session": body.session}]})},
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
    if job.get("marketing") and not await db.marketing_consent.find_one(
        {"_id": job["phone"], "contact_id": job["contact_id"], "status": "opted_in"}, {"_id": 1}):
        await messages.update_one({"id": job["id"], "lease": lease}, {"$set": {"status": "cancelled"}})
        return {"job": None}
    if secondary and not await reply_allowed(job["contact_id"], job["phone"], body.session, job.get("reply_to")):
        await messages.update_one({"id": job["id"], "lease": lease}, {"$set": {"status": "cancelled"}})
        return {"job": None}
    payload = {"id": job["id"], "lease": lease, "phone": "91"+job["phone"], "text": job["text"], "sender_session": body.session}
    if job.get("attachment"):
        payload["attachment"] = {**job["attachment"], "base64": base64.b64encode(job["attachment_bytes"]).decode("ascii")}
    return {"job": payload}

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

@router.post("/integrations/wpp/incoming-attachment", dependencies=[Depends(authenticate)])
async def incoming_attachment(body: dict):
    mid = body.get("message_id")
    if not isinstance(mid, str) or len(mid) != 64:
        raise HTTPException(400, "Invalid incoming message ID")
    q = {"_id": mid, "direction": "incoming", "media_pending": True}
    row = await db[COL].find_one(q, {"attachment_bytes": 0})
    if not row:
        return {"ok": True, "skipped": True}
    from routers.tickets import _crm_accounts
    stored = await db.crm_customers.find({}, {"_id": 0}).to_list(None)
    matches = [c for c in directory_contacts(stored, await _crm_accounts(), True)
               if row["phone"] in contact_phones(c)]
    if len(matches) != 1 or matches[0]["id"] != row["contact_id"] or outreach_blocked(matches[0], await crm_suppression(db)):
        return {"ok": True, "skipped": True}
    metadata, data = parse_attachment(body.get("attachment"))
    await db[COL].update_one(q, {"$set": {"attachment": metadata,
        "attachment_bytes": data, "media_pending": False}})
    return {"ok": True}

@router.get("/crm/customers/{cid}/whatsapp/attachment/{mid}")
async def download_attachment(cid: str, mid: str, admin=Depends(require_module("tickets"))):
    from routers.tickets import _crm_chat_contact
    await _crm_chat_contact(cid, admin)
    row = await db[COL].find_one({"contact_id": cid, "id": mid, "attachment_bytes": {"$exists": True}},
                                {"attachment": 1, "attachment_bytes": 1})
    if not row:
        raise HTTPException(404, "Attachment not available")
    return Response(bytes(row["attachment_bytes"]), media_type="application/octet-stream", headers={
        "Content-Disposition": 'attachment; filename="' + row["attachment"]["name"] + '"',
        "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"})
