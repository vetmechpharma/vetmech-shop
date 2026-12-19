"""Marketing draft workspace. No campaign dispatch or account rotation."""
import re
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from fastapi.responses import Response
from wpp_attachment import parse_attachment
from db import db
from security import get_current_admin
from helpers import new_id, now_iso, applicable_schemes
from pricing_engine import pick_offer_schemes, scheme_desc

router = APIRouter(prefix="/api/admin/marketing", tags=["marketing-drafts"])

async def require_marketing(admin=Depends(get_current_admin)):
    if admin.get("role") != "super_admin":
        raise HTTPException(403, "Marketing drafts require Super Admin")
    return admin

@router.get("/products")
async def products(q: str = Query("", max_length=100), page: int = Query(1, ge=1, le=10000),
                   admin=Depends(require_marketing)):
    query = {"active": True, "deleted_at": {"$exists": False}}
    # Match catalogue name, brand, generic/composition, codes and SKU. Treat
    # spaces, hyphens and slashes as word separators (e.g. BACTAVEX-200).
    terms = re.findall(r"[^\W_]+", q, flags=re.UNICODE)[:12]
    fields = ("name", "brand_name", "product_code", "sku", "composition", "slug", "variants.sku")
    if terms:
        query["$and"] = [{"$or": [{field: {"$regex": re.escape(term), "$options": "i"}}
                                 for field in fields]} for term in terms]
    from db import paginate
    return await paginate(db.products, query, page, 30, sort_field="name", sort_dir=1,
                          projection={"id": 1, "name": 1, "brand_name": 1, "product_code": 1})

@router.get("/sessions")
async def sessions(admin=Depends(require_marketing)):
    from datetime import datetime
    from routers import wpp_bridge
    state = await wpp_bridge.status(admin=admin)
    if not state.get("configured") or not state.get("session"):
        return {"items": []}
    configured = state["session"]
    inventory = await db.settings.find_one({"id": "wpp_session_inventory"}, {"_id": 0}) or {}
    fresh = False
    try:
        age = (wpp_bridge.now() - datetime.fromisoformat(inventory["at"])).total_seconds()
        fresh = inventory.get("source_session") == configured and 0 <= age < 60
    except (KeyError, ValueError, TypeError):
        pass
    items = {}
    if inventory.get("source_session") == configured:
        for item in inventory.get("items", []):
            items[item["id"]] = {"id": item["id"], "name": item["name"], "provider": "WPPConnect",
                "connected": fresh and item["status"] == "CONNECTED", "online": fresh,
                "status": item["status"] if fresh else "UNKNOWN", "configured": False}
    items[configured] = {"id": configured, "name": configured, "provider": "WPPConnect",
        "connected": state["connected"], "online": state["online"], "configured": True,
        "status": "CONNECTED" if state["connected"] else "UNKNOWN"}
    reply = state.get("reply") or {}
    if reply.get("session"):
        secondary = reply["session"]
        items[secondary] = {"id": secondary, "name": secondary, "provider": "WPPConnect",
            "connected": reply["connected"], "online": reply["online"], "configured": False,
            "reply_only": True, "status": "CONNECTED" if reply["connected"] else "UNKNOWN"}
    return {"items": sorted(items.values(), key=lambda x: (not x["configured"], x["name"])),
            "inventory_fresh": fresh}

@router.get("/products/{pid}")
async def product(pid: str, admin=Depends(require_marketing)):
    p = await db.products.find_one({"id": pid, "active": True, "deleted_at": {"$exists": False}}, {"_id": 0})
    if not p:
        raise HTTPException(404, "Product unavailable")
    variants = []
    for v in p.get("variants", []):
        if not v.get("id") or v.get("active") is False:
            continue
        schemes = pick_offer_schemes(await applicable_schemes(db, v["id"], pid), None)
        variants.append({"id": v["id"], "pack_size": v.get("pack_size"), "unit": v.get("unit"),
                         "mrp": v.get("mrp"), "base_rate": v.get("selling_price"),
                         "offers": [{**scheme_desc(s), "max": s.get("max_quantity"),
                                     "end_date": s.get("end_date")} for s in schemes]})
    return {"id": pid, "name": p["name"], "short_description": p.get("short_description", ""),
            "slug": p.get("slug", ""), "variants": variants}

class DraftMedia(BaseModel):
    name: str = Field(max_length=255)
    mime: str = Field(max_length=100)
    base64: str = Field(max_length=6990508)

class Draft(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    text: str = Field(default="", max_length=4000)
    session: str = Field(default="", max_length=80)
    attachment: DraftMedia | None = None
    attachment_source_id: str = Field(default="", max_length=100)

@router.get("/templates")
async def templates(admin=Depends(require_marketing)):
    return {"items": await db.marketing_draft_templates.find({}, {"_id": 0, "attachment_bytes": 0}).sort("updated_at", -1).limit(200).to_list(200)}

@router.get("/templates/{tid}/attachment")
async def template_attachment(tid: str, admin=Depends(require_marketing)):
    row = await db.marketing_draft_templates.find_one({"id": tid, "attachment_bytes": {"$exists": True}},
        {"_id": 0, "attachment": 1, "attachment_bytes": 1})
    if not row or not row.get("attachment"):
        raise HTTPException(404, "Template attachment not found")
    return Response(bytes(row["attachment_bytes"]), media_type="application/octet-stream", headers={
        "Content-Disposition": 'attachment; filename="' + row["attachment"]["name"] + '"',
        "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"})

@router.post("/templates")
async def save_template(body: Draft, admin=Depends(require_marketing)):
    if not body.name.strip() or not (body.text.strip() or body.attachment or body.attachment_source_id):
        raise HTTPException(400, "Template name and message or attachment are required")
    if body.attachment and body.attachment_source_id:
        raise HTTPException(400, "Select only one attachment")
    from routers import wpp_bridge
    if body.session and (not wpp_bridge.enabled() or body.session != wpp_bridge.session_name()):
        raise HTTPException(400, "Selected session is not configured")
    row = {"id": new_id(), "name": body.name.strip(), "text": body.text.strip(),
           "session": body.session, "updated_at": now_iso(), "created_by": admin["id"]}
    data = None
    allowed = {"application/pdf", "image/jpeg", "image/png", "image/webp"}
    if body.attachment:
        if body.attachment.mime not in allowed:
            raise HTTPException(400, "Choose a PDF, JPG, PNG or WebP image")
        row["attachment"], data = parse_attachment(body.attachment.model_dump())
    elif body.attachment_source_id:
        source = await db.marketing_draft_templates.find_one({"id": body.attachment_source_id},
            {"_id": 0, "attachment": 1, "attachment_bytes": 1})
        if not source or not source.get("attachment") or not source.get("attachment_bytes"):
            raise HTTPException(404, "Previous attachment no longer available")
        row["attachment"], data = source["attachment"], source["attachment_bytes"]
        if row["attachment"].get("mime") not in allowed or len(data) > 5 * 1024 * 1024:
            raise HTTPException(400, "Unsupported previous attachment")
    await db.marketing_draft_templates.insert_one({**row, **({"attachment_bytes": data} if data is not None else {})})
    return row

class ConsentRecord(BaseModel):
    phone: str = Field(max_length=30)
    opted_in: bool
    evidence: str = Field(min_length=1, max_length=500)

@router.put("/consent/{cid}")
async def record_consent(cid: str, body: ConsentRecord, admin=Depends(require_marketing)):
    from crm_contacts import phone_key, contact_phones
    from routers.tickets import _crm_chat_contact, _crm_directory, _crm_accounts
    number = phone_key(body.phone)
    contact = await _crm_chat_contact(cid, admin)
    if not number or number not in contact_phones(contact):
        raise HTTPException(400, "Choose a valid number belonging to this contact")
    if len([c for c in await _crm_directory(await _crm_accounts(), admin) if number in contact_phones(c)]) != 1:
        raise HTTPException(409, "Shared number cannot be used for marketing")
    if not body.evidence.strip():
        raise HTTPException(400, "Document the actual permission or withdrawal")
    record = {"phone": number, "contact_id": cid, "status": "opted_in" if body.opted_in else "opted_out",
              "source": "admin_record", "evidence": body.evidence.strip(),
              "updated_at": now_iso(), "actor": admin["id"]}
    # One record per normalized number; revocation applies to all marketing accounts.
    await db.marketing_consent.update_one({"_id": number}, {"$set": record}, upsert=True)
    await db.marketing_consent_audit.insert_one(dict(record))
    return record

@router.get("/recipients")
async def recipients(q: str = Query("", max_length=100), page: int = Query(1, ge=1, le=10000),
                     admin=Depends(require_marketing)):
    """List only currently opted-in, unique, non-suppressed CRM contacts."""
    from collections import Counter
    from crm_contacts import contact_phones, phone_key, crm_suppression, outreach_blocked
    from routers.tickets import _crm_directory, _crm_accounts
    directory = await _crm_directory(await _crm_accounts(), admin)
    counts = Counter(p for c in directory for p in contact_phones(c))
    suppression = await crm_suppression(db)
    permissions = {d["phone"]: d async for d in db.marketing_consent.find({"status": "opted_in"}, {"_id": 0, "phone": 1, "contact_id": 1})}
    needle = q.strip().casefold()
    rows = []
    for c in directory:
        if outreach_blocked(c, suppression):
            continue
        phones = sorted(p for p in contact_phones(c) if counts[p] == 1 and
                        permissions.get(p, {}).get("contact_id") == c["id"])
        if not phones:
            continue
        phone = phone_key(c.get("phone"))
        phone = phone if phone in phones else phones[0]
        label = " ".join(str(c.get(k) or "") for k in ("prefix", "contact_name", "company_name", "district", "state"))
        if needle and needle not in (label + " " + " ".join(phones)).casefold():
            continue
        rows.append({"id": c["id"], "contact_name": c.get("contact_name"), "prefix": c.get("prefix"),
                     "phone": phone, "marketing_phone": phone, "district": c.get("district"), "state": c.get("state")})
    rows.sort(key=lambda x: (str(x.get("contact_name") or "").casefold(), x["id"]))
    total = len(rows)
    return {"items": rows[(page-1)*50:page*50], "total": total, "pages": (total+49)//50}

@router.get("/consent/{cid}")
async def permission_status(cid: str, admin=Depends(require_marketing)):
    from collections import Counter
    from crm_contacts import contact_phones
    from routers.tickets import _crm_chat_contact, _crm_directory, _crm_accounts
    c = await _crm_chat_contact(cid, admin)
    counts = Counter(p for row in await _crm_directory(await _crm_accounts(), admin) for p in contact_phones(row))
    result = []
    for p in sorted(contact_phones(c)):
        if counts[p] != 1:
            continue
        d = await db.marketing_consent.find_one({"_id": p, "contact_id": cid}, {"_id": 0, "status": 1, "updated_at": 1})
        result.append({"phone": p, "status": (d or {}).get("status", "unknown"), "updated_at": (d or {}).get("updated_at")})
    return {"items": result}
