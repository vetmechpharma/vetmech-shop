import re
import hashlib
import hmac
import logging
from datetime import date, datetime, timezone, timedelta
from collections import Counter, defaultdict
from fastapi import APIRouter, HTTPException, Depends, Body, Query, Request
from typing import Optional
from pymongo.errors import DuplicateKeyError

from db import db, paginate
from security import require_module, get_current_admin, resolved_status, customer_status_label
from helpers import new_id, now_iso, log_audit, send_whatsapp
from crm_contacts import (phone_key, contact_payload, contact_phones, contact_view, registered_phones,
                          crm_today, crm_date, match_account, order_summary, followup_state, order_matches,
                          location_matches, location_options, registered_contact, directory_contacts, REGISTERED_PREFIX,
                          crm_suppression, outreach_blocked)
from routers.customer_360 import permitted
from crm_enquiries import CONTACT_FORM_TAG, WHATSAPP_CHAT_TAG

router = APIRouter(prefix="/api", tags=["tickets"])
require_tickets = require_module("tickets")
logger_wh = logging.getLogger("vetmech.webhook")

STATUSES = ["open", "in_progress", "pending", "closed"]
STATUS_LABELS = {"open": "Open", "in_progress": "In Progress", "pending": "Pending", "closed": "Closed", "overdue": "Overdue"}


async def next_ticket_number():
    res = await db.counters.find_one_and_update(
        {"id": "ticket"}, {"$inc": {"seq": 1}}, upsert=True, return_document=True)
    return f"VM-{res['seq']}"


def decorate(t):
    """Add derived overdue info + effective status."""
    t.pop("_id", None)
    is_overdue = False
    days_overdue = 0
    if t.get("status") != "closed" and t.get("due_date"):
        try:
            due = datetime.fromisoformat(t["due_date"].replace("Z", "+00:00"))
            if due.tzinfo is None:
                due = due.replace(tzinfo=timezone.utc)
            now = datetime.now(timezone.utc)
            if due < now:
                is_overdue = True
                days_overdue = (now - due).days
        except Exception:
            pass
    t["is_overdue"] = is_overdue
    t["days_overdue"] = days_overdue
    t["effective_status"] = "overdue" if is_overdue else t.get("status")
    return t


async def add_activity(ticket, action, actor, message=""):
    ticket.setdefault("activity", []).append({
        "id": new_id(), "action": action, "message": message,
        "user": actor.get("name", "System"), "at": now_iso(),
    })


async def notify(ticket_id, message, ntype, target_user_id=None):
    await db.ticket_notifications.insert_one({
        "id": new_id(), "ticket_id": ticket_id, "message": message, "type": ntype,
        "target_user_id": target_user_id, "read": False, "created_at": now_iso(),
    })


async def send_ticket_whatsapp(ticket, template_key, status_label=""):
    """Send an editable WhatsApp message to the ticket's customer (respects channel toggle)."""
    if outreach_blocked(ticket, await crm_suppression(db)):
        return
    phone = ticket.get("customer_phone")
    if not phone:
        return
    cfg = await db.settings.find_one({"id": "ticket_config"}, {"_id": 0}) or {}
    if cfg.get("channels") and cfg["channels"].get("whatsapp") is False:
        return
    from routers.orders import get_templates
    tmpls = await get_templates()
    body = (tmpls.get(template_key) or {}).get("body", "")
    if not body:
        return
    msg = (body.replace("{name}", ticket.get("customer_name", ""))
              .replace("{ticket}", ticket.get("ticket_number", ""))
              .replace("{title}", ticket.get("title", ""))
              .replace("{status}", status_label))
    await send_whatsapp(db, phone, msg, kind=template_key)


# =============== CONFIG ===============
DEFAULT_TYPES = [
    {"name": "Product Discussion", "icon": "MessageSquare"}, {"name": "Meeting", "icon": "Users"},
    {"name": "Call to Person", "icon": "Phone"}, {"name": "Order Related", "icon": "ShoppingBag"},
    {"name": "Replacement", "icon": "RefreshCw"}, {"name": "Complaint", "icon": "AlertTriangle"},
    {"name": "Payment Follow-up", "icon": "IndianRupee"}, {"name": "Delivery Issue", "icon": "Truck"},
    {"name": "Product Enquiry", "icon": "HelpCircle"}, {"name": "Sample Request", "icon": "Package"},
    {"name": "WhatsApp", "icon": "MessageCircle"},
    {"name": "Other", "icon": "Circle"},
]
CUSTOMER_TYPES = ["Veterinary Clinic", "Dairy Farm", "Distributor", "Dealer", "Retailer", "Hospital", "Individual", "Other"]


@router.get("/tickets/config")
async def get_config(admin=Depends(require_tickets)):
    cfg = await db.settings.find_one({"id": "ticket_config"}, {"_id": 0})
    if not cfg:
        cfg = {"id": "ticket_config", "types": DEFAULT_TYPES,
               "priorities": ["Low", "Normal", "High", "Urgent"],
               "customer_types": CUSTOMER_TYPES,
               "channels": {"whatsapp": True, "email": True, "sms": False, "inapp": True}}
        await db.settings.insert_one(dict(cfg))
        cfg.pop("_id", None)
    return cfg


@router.put("/admin/tickets/config")
async def update_config(body: dict = Body(...), admin=Depends(require_tickets)):
    body.pop("_id", None); body["id"] = "ticket_config"
    await db.settings.update_one({"id": "ticket_config"}, {"$set": body}, upsert=True)
    return await db.settings.find_one({"id": "ticket_config"}, {"_id": 0})


# =============== INCOMING WHATSAPP WEBHOOK (wa.animitra.in) ===============
@router.get("/whatsapp/webhook")
async def whatsapp_webhook_verify(token: Optional[str] = None):
    """GET verification ping (some providers check reachability before enabling)."""
    return {"ok": True, "service": "vetmech-whatsapp-webhook"}


@router.get("/admin/whatsapp/webhook-debug")
async def webhook_debug(admin=Depends(require_tickets)):
    """Shows the last raw payloads received from wa.animitra.in (for diagnosing format)."""
    items = await db.webhook_debug.find({}, {"_id": 0}).sort("at", -1).limit(20).to_list(20)
    return {"items": items, "count": len(items)}


@router.post("/whatsapp/webhook")
async def whatsapp_webhook(request: Request, token: Optional[str] = None):
    """Receive only known, active CRM contacts. Never store unknown sender payloads."""
    settings = await db.settings.find_one({"id": "whatsapp"}, {"_id": 0}) or {}
    secret = str(settings.get("webhook_token") or "").strip()
    bridge = bool(request.headers.get("X-WPP-Bridge-Key"))
    if bridge:
        from routers.wpp_bridge import authenticate, session_name, reply_session
        authenticate(request)
    elif not secret or not hmac.compare_digest(secret, token or ""):
        raise HTTPException(401, "Configure a matching webhook secret")
    try:
        raw = await request.json()
    except Exception:
        raise HTTPException(400, "Expected JSON")
    if not isinstance(raw, dict):
        raise HTTPException(400, "Expected an object")
    layers = [raw]
    for layer in list(layers):
        for field in ("data", "payload", "messages", "message"):
            value = layer.get(field)
            if isinstance(value, dict):
                layers.append(value)
            elif isinstance(value, list) and value and isinstance(value[0], dict):
                layers.append(value[0])
    # Accommodate common nested message/key envelopes from the existing gateway.
    for layer in list(layers):
        for field in ("key", "message", "data"):
            if isinstance(layer.get(field), dict):
                layers.append(layer[field])
    def pick(*keys):
        for key in keys:
            for layer in layers:
                value = layer.get(key)
                if value not in (None, ""):
                    return value
        return None
    if pick("fromMe", "from_me") in (True, "true", 1, "1"):
        return {"ok": True, "skipped": "outgoing"}
    direction = pick("direction")
    if direction and direction not in ("incoming", "inbound", "received"):
        return {"ok": True, "skipped": "direction"}
    jid = pick("remote_jid", "remoteJid", "from", "sender", "chatId", "chat_id", "jid", "author")
    if not isinstance(jid, str):
        return {"ok": True, "skipped": "unknown"}
    if "@" in jid and jid.rsplit("@", 1)[1] not in {"s.whatsapp.net", "c.us"}:
        return {"ok": True, "skipped": "non-contact"}
    number = phone_key(jid.split("@")[0].split(":")[0])
    if not number:
        return {"ok": True, "skipped": "unknown"}
    accounts = await _crm_accounts()
    stored = await db.crm_customers.find({}, {"_id": 0}).to_list(None)
    matches = [row for row in directory_contacts(stored, accounts, True) if number in contact_phones(row)]
    # Do not disclose one person's message to another contact when the phone is ambiguous.
    if len(matches) != 1 or outreach_blocked(matches[0], await crm_suppression(db)):
        return {"ok": True, "skipped": "unknown-or-inactive"}
    contact = matches[0]
    value = pick("text", "body", "caption", "conversation", "content")
    if isinstance(value, dict):
        value = value.get("text") or value.get("conversation")
    if not isinstance(value, str):
        for layer in layers:
            extended = layer.get("extendedTextMessage")
            if isinstance(extended, dict) and isinstance(extended.get("text"), str):
                value = extended["text"]
                break
    text = value.strip()[:16000] if isinstance(value, str) else ""
    media = any(any(k in layer for k in ("imageMessage", "videoMessage", "documentMessage",
                                        "audioMessage", "stickerMessage", "media", "attachment"))
                for layer in layers)
    if not text and not media:
        return {"ok": True, "skipped": "unsupported-event"}
    # Explicit opt-out is applied by normalized phone, across all marketing accounts.
    if text.strip().casefold() in {"stop", "unsubscribe", "opt out", "opt-out"}:
        await db.marketing_consent.update_one({"_id": number}, {"$set": {
            "phone": number, "contact_id": contact["id"], "status": "opted_out",
            "source": "incoming_whatsapp", "updated_at": now_iso()}}, upsert=True)
    provider_id = pick("message_id", "messageId")
    if not isinstance(provider_id, str):
        provider_id = next((layer["id"] for layer in reversed(layers) if isinstance(layer.get("id"), str)), "")
    sender_session = ""
    if bridge:
        sender_session = raw.get("sender_session") or session_name()
        if sender_session not in {session_name(), reply_session()}:
            raise HTTPException(403, "Unknown sender session")
    session = "wpp:" + sender_session if bridge else str(settings.get("session_id") or "")
    mid = hashlib.sha256((session + ":" + number + ":" + provider_id).encode()).hexdigest() if provider_id else new_id()
    message = {"_id": mid, "id": mid, "contact_id": contact["id"], "phone": number,
               "direction": "incoming", "text": text, "media_pending": media,
               "sender_session": sender_session,
               "provider_id": provider_id[:500], "status": "received",
               "unread": True, "created_at": now_iso()}
    try:
        await db.crm_whatsapp_messages.insert_one(message)
    except DuplicateKeyError:
        return {"ok": True, "duplicate": True, **({"message_id": mid} if bridge else {})}
    return {"ok": True, "received": True, **({"message_id": mid} if bridge else {})}


@router.get("/tickets/staff")
async def staff(admin=Depends(require_tickets)):
    users = await db.admin_users.find({"active": True}, {"_id": 0, "id": 1, "name": 1, "role": 1, "department": 1}).to_list(200)
    return users


# =============== CRM CUSTOMERS ===============
async def _crm_registered_phones():
    numbers = set()
    async for account in db.customers.find(
        {"status": {"$ne": "deleted"}}, {"_id": 0, "mobile": 1, "normalized_mobile": 1}
    ):
        numbers.update(registered_phones(account))
    return numbers


async def _crm_existing_phones(exclude_id=None):
    numbers = set()
    query = {"id": {"$ne": exclude_id}} if exclude_id else {}
    async for contact in db.crm_customers.find(query, {"_id": 0, "phone": 1, "alt_phone": 1}):
        numbers.update(contact_phones(contact))
    return numbers


def _crm_payload(body, existing=None):
    try:
        return contact_payload(body, existing)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


async def _crm_accounts():
    by_phone = defaultdict(list)
    fields = {key: 1 for key in ("id", "mobile", "normalized_mobile", "status", "active", "prefix", "name",
              "email", "company_name", "state", "district", "location", "address", "default_address", "category", "created_at")}
    fields["_id"] = 0
    async for account in db.customers.find({"status": {"$ne": "deleted"}}, fields):
        if account.get("id"):
            for phone in registered_phones(account):
                by_phone[phone].append(account)
    return by_phone


async def _crm_order_summaries(ids, today):
    grouped = defaultdict(list)
    for start in range(0, len(ids), 500):
        async for order in db.orders.find({"customer_id": {"$in": ids[start:start + 500]}},
                                          {"_id": 0, "customer_id": 1, "status": 1, "created_at": 1}):
            grouped[order["customer_id"]].append(order)
    return {cid: order_summary(grouped[cid], today) for cid in ids}


def _crm_enrich(raw, accounts, summaries, can_customer, can_orders, as_of):
    c = contact_view(raw, accounts.keys())
    account, ambiguous = match_account(raw, accounts)
    if raw.get("virtual_contact"):
        c["contact_status"] = "Customer"
        account = next((a for phone in contact_phones(raw) for a in accounts.get(phone, [])
                        if REGISTERED_PREFIX + str(a["id"]) == raw["id"]), account)
        ambiguous = False
    c["account_match_ambiguous"] = ambiguous
    if account and can_customer:
        # Use the live registered email when the CRM copy is empty, including older leads.
        # Keep explicit CRM email values, and never borrow from ambiguous accounts.
        if not str(c.get("email") or "").strip() and not ambiguous:
            c["email"] = str(account.get("email") or "").strip()
        c["registered_customer_id"] = account["id"]
        c["account_status"] = resolved_status(account)
        c["account_status_label"] = customer_status_label(c["account_status"])
    c["orders_visible"] = bool(account and can_orders and account["id"] in summaries)
    if c["orders_visible"]:
        c.update(summaries[account["id"]])
    history = raw.get("crm_followups") or []
    c["contact_count"] = sum(1 for entry in history if entry.get("action") == "contact")
    c["last_contact_at"] = next((entry.get("at") for entry in reversed(history) if entry.get("action") == "contact"), None)
    c["followup_status"] = followup_state(raw, as_of)
    c["crm_state"] = raw.get("crm_state") or "active"
    c["do_not_contact"] = c["crm_state"] in {"inactive", "deleted"}
    c.pop("crm_followups", None)
    return c


async def _crm_directory(accounts, admin):
    stored = []
    async for row in db.crm_customers.find({}, {"_id": 0}).sort("created_at", -1):
        stored.append(row)
    return list(directory_contacts(stored, accounts, permitted(admin, "customers")))


async def _crm_get_contact(cid, admin, materialize=False):
    current = await db.crm_customers.find_one({"id": cid}, {"_id": 0})
    if current or not isinstance(cid, str) or not cid.startswith(REGISTERED_PREFIX):
        return current
    if not permitted(admin, "customers"):
        return None
    accounts = await _crm_accounts()
    directory = await _crm_directory(accounts, admin)
    virtual = next((row for row in directory if row["id"] == cid and row.get("virtual_contact")), None)
    if not virtual or not materialize:
        return virtual
    doc = {key: value for key, value in virtual.items() if key != "virtual_contact"}
    # Materialize only on an explicit edit, follow-up or ticket action.
    try:
        await db.crm_customers.update_one({"_id": cid}, {"$setOnInsert": doc}, upsert=True)
    except DuplicateKeyError:
        pass
    return await db.crm_customers.find_one({"id": cid}, {"_id": 0})


# =============== CRM WhatsApp conversations ===============
async def _crm_chat_contact(cid, admin):
    contact = await _crm_get_contact(cid, admin)
    if not contact:
        raise HTTPException(404, "Contact not found")
    if outreach_blocked(contact, await crm_suppression(db)):
        raise HTTPException(409, "Do Not Contact — chat is disabled")
    return contact


@router.get("/crm/whatsapp/unread")
async def crm_whatsapp_unread(admin=Depends(require_tickets)):
    accounts = await _crm_accounts()
    suppression = await crm_suppression(db)
    contacts = {row["id"]: row for row in await _crm_directory(accounts, admin)
                if not outreach_blocked(row, suppression)}
    rows = {}
    async for message in db.crm_whatsapp_messages.find(
        {"direction": "incoming", "unread": True}, {"_id": 0, "contact_id": 1, "text": 1, "created_at": 1, "media_pending": 1}
    ).sort("created_at", -1):
        contact = contacts.get(message["contact_id"])
        if not contact:
            continue
        cid = contact["id"]
        if cid not in rows:
            rows[cid] = {"id": cid, "contact_name": contact.get("contact_name", ""),
                         "prefix": contact.get("prefix", ""), "phone": contact.get("phone", ""),
                         "alt_phone": contact.get("alt_phone", ""), "unread": 0,
                         "last_message": (message.get("text") or "Attachment")[:160],
                         "last_at": message["created_at"]}
        rows[cid]["unread"] += 1
    return {"items": list(rows.values()), "total": sum(row["unread"] for row in rows.values())}


@router.get("/crm/customers/{cid}/whatsapp")
async def crm_whatsapp_history(cid: str, limit: int = Query(100, ge=1, le=500), admin=Depends(require_tickets)):
    contact = await _crm_chat_contact(cid, admin)
    items = await db.crm_whatsapp_messages.find({"contact_id": cid}, {"_id": 0, "attachment_bytes": 0, "lease": 0}).sort(
        [("created_at", -1), ("id", -1)]).limit(limit).to_list(limit)
    total = await db.crm_whatsapp_messages.count_documents({"contact_id": cid})
    return {"items": list(reversed(items)), "total": total, "phones": sorted(contact_phones(contact)),
            "name": contact.get("contact_name", ""), "primary": phone_key(contact.get("phone"))}


@router.post("/crm/customers/{cid}/whatsapp/read")
async def crm_whatsapp_read(cid: str, body: dict = Body(...), admin=Depends(require_tickets)):
    await _crm_chat_contact(cid, admin)
    ids = body.get("ids")
    if not isinstance(ids, list) or len(ids) > 500 or any(not isinstance(i, str) or len(i) > 100 for i in ids):
        raise HTTPException(400, "Invalid message IDs")
    result = await db.crm_whatsapp_messages.update_many(
        {"contact_id": cid, "id": {"$in": ids}, "direction": "incoming", "unread": True},
        {"$set": {"unread": False, "read_at": now_iso(), "read_by": admin.get("id")}})
    return {"read": result.modified_count}


@router.post("/crm/customers/{cid}/whatsapp")
async def crm_whatsapp_send(cid: str, body: dict = Body(...), admin=Depends(require_tickets)):
    contact = await _crm_chat_contact(cid, admin)
    text = body.get("text", "")
    attachment = body.get("attachment")
    if not isinstance(text, str) or len(text) > 4000 or (not text.strip() and attachment is None):
        raise HTTPException(400, "Enter a message or select an attachment")
    number = phone_key(body.get("phone") or contact.get("phone"))
    if not number or number not in contact_phones(contact):
        raise HTTPException(400, "Select an existing contact mobile number")
    if len([row for row in await _crm_directory(await _crm_accounts(), admin)
            if number in contact_phones(row)]) != 1:
        raise HTTPException(409, "Mobile number is shared by multiple contacts")
    from routers.wpp_bridge import enabled, requested, session_name, reply_session, reply_connection, reply_allowed
    sender = body.get("sender_session") or session_name()
    reply_to = body.get("reply_to")
    if not isinstance(sender, str) or sender not in {session_name(), reply_session()}:
        raise HTTPException(400, "Invalid sender session")
    secondary = sender != session_name()
    if secondary:
        if not isinstance(reply_to, str) or not await reply_allowed(cid, number, sender, reply_to):
            raise HTTPException(403, "Select a recent incoming message from this account to reply")
        if not (await reply_connection())["connected"]:
            raise HTTPException(503, "Reply account not connected")
    marketing = body.get("marketing") is True
    if marketing:
        if secondary or not enabled() or admin.get("role") != "super_admin":
            raise HTTPException(403, "Marketing requires the configured CRM account and Super Admin")
        if not await db.marketing_consent.find_one({"_id": number, "contact_id": cid, "status": "opted_in"}, {"_id": 1}):
            raise HTTPException(403, "No current marketing permission for this number")
    if requested() and not enabled():
        raise HTTPException(503, "Windows connector configuration incomplete")
    if enabled():
        from envelope_samples import SAMPLE_MOBILE
        if number == SAMPLE_MOBILE:
            raise HTTPException(400, "Sample recipient cannot receive live messages")
        message = {"id": new_id(), "contact_id": cid, "phone": number, "direction": "outgoing",
                   "text": text.strip(), "status": "queued", "engine": "wppconnect", "unread": False,
                   "provider_id": "", "actor": admin.get("name", ""), "created_at": now_iso(),
                   "sender_session": sender, "marketing": marketing}
        record = dict(message)
        if secondary:
            message["reply_to"] = reply_to
            record["reply_to"] = reply_to
            # At most one queued reply per customer-initiated message.
            record["_id"] = "reply:" + reply_to
        if attachment is not None:
            from wpp_attachment import parse_attachment
            metadata, data = parse_attachment(attachment)
            message["attachment"] = metadata
            record.update({"attachment": metadata, "attachment_bytes": data})
        try:
            await db.crm_whatsapp_messages.insert_one(record)
        except DuplicateKeyError:
            raise HTTPException(409, "A reply to this message has already been queued")
        return message
    if attachment is not None:
        raise HTTPException(503, "Attachments require the Windows connector")
    # The existing gateway text sender logs its result; do not label simulated messages as sent.
    result = await send_whatsapp(db, number, text.strip(), kind="crm_chat")
    message = {"id": new_id(), "contact_id": cid, "phone": number, "direction": "outgoing",
               "text": text.strip(), "status": result.get("status", "failed"), "unread": False,
               "provider_id": result.get("message_id") or "", "actor": admin.get("name", ""),
               "created_at": now_iso()}
    await db.crm_whatsapp_messages.insert_one(dict(message))
    return message


@router.get("/crm/customers")
async def list_crm(q: Optional[str] = None, customer_type: Optional[str] = None,
                   category: Optional[str] = None, lead_grade: Optional[str] = None,
                   contact_status: Optional[str] = None, account_status: Optional[str] = None,
                   state: Optional[str] = None, district: Optional[str] = None,
                   enquiry_source: Optional[str] = None, crm_state: str = "active",
                   order_mode: Optional[str] = None, inactive_days: int = Query(30, ge=1, le=3650),
                   last_order_status: Optional[str] = None, followup: Optional[str] = None,
                   as_of: Optional[date] = None, contact_min: Optional[int] = Query(None, ge=0),
                   contact_max: Optional[int] = Query(None, ge=0),
                   page: int = 1, limit: int = 50, marketing_audience: bool = False,
                   marketing_recipients: bool = False, recipient_q: str = Query("", max_length=100),
                   admin=Depends(require_tickets)):
    if (marketing_audience or marketing_recipients) and admin.get("role") != "super_admin":
        raise HTTPException(403, "Marketing audience requires Super Admin")
    today = crm_today()
    as_of = as_of or today
    can_customer = permitted(admin, "customers")
    can_orders = can_customer and permitted(admin, "orders")
    if (order_mode or last_order_status) and not can_orders:
        raise HTTPException(403, "Customer and order permissions required")
    if account_status and not can_customer:
        raise HTTPException(403, "Customer permission required")
    page, limit = max(page, 1), max(1, min(limit, 200))
    accounts = await _crm_accounts()
    raw_rows = await _crm_directory(accounts, admin)
    suppression = await crm_suppression(db)
    ids = {a["id"] for values in accounts.values() for a in values} if can_orders else set()
    summaries = await _crm_order_summaries(sorted(ids), today) if can_orders else {}
    counts = {"Customer": 0, "Lead": 0, "never": 0, "inactive": 0, "today": 0, "overdue": 0, "upcoming": 0, "uncontacted": 0, "do_not_contact": 0, "deleted": 0}
    rows = []
    order_statuses = set()
    search = (q or "").strip().casefold()
    for raw in raw_rows:
        c = _crm_enrich(raw, accounts, summaries, can_customer, can_orders, as_of)
        if outreach_blocked(c, suppression):
            c["do_not_contact"] = True
            c["crm_state"] = "deleted" if c["crm_state"] == "deleted" else "inactive"
            c["followup_status"] = "none"
            c["next_followup_date"] = None
            counts["deleted" if c["crm_state"] == "deleted" else "do_not_contact"] += 1
        else:
            counts[c["contact_status"]] += 1
            counts["never"] += int(order_matches(c, "never", inactive_days))
            counts["inactive"] += int(order_matches(c, "inactive", inactive_days))
            counts["uncontacted"] += int(c["contact_count"] == 0)
            if c["followup_status"] != "none":
                counts[c["followup_status"]] += 1
        if c["crm_state"] != crm_state:
            continue
        if c.get("last_order_status"):
            order_statuses.add(c["last_order_status"])
        if enquiry_source == "contact_form" and CONTACT_FORM_TAG not in (c.get("tags") or []):
            continue
        if enquiry_source == "whatsapp_chat" and WHATSAPP_CHAT_TAG not in (c.get("tags") or []):
            continue
        if customer_type and c.get("customer_type") != customer_type:
            continue
        if search and not any(search in str(c.get(field) or "").casefold() for field in (
            "contact_name", "company_name", "phone", "alt_phone", "email", "job",
            "location", "district", "state", "prefix", "notes", "address"
        )):
            continue
        if not location_matches(c, state, district):
            continue
        if category and c["category"] != category:
            continue
        if lead_grade and c["lead_grade"] != lead_grade:
            continue
        if account_status and c.get("account_status") != account_status:
            continue
        if not order_matches(c, order_mode, inactive_days):
            continue
        if last_order_status and c.get("last_order_status") != last_order_status:
            continue
        if contact_min is not None and c["contact_count"] < contact_min:
            continue
        if contact_max is not None and c["contact_count"] > contact_max:
            continue
        if contact_status and c["contact_status"] != contact_status:
            continue
        if followup == "due":
            if c["followup_status"] not in {"today", "overdue"}:
                continue
        elif followup and c["followup_status"] != followup:
            continue
        rows.append(c)
    priority = {"today": 0, "overdue": 1, "upcoming": 2, "none": 3}
    rows.sort(key=lambda c: (priority[c["followup_status"]],
                             c.get("next_followup_date") or "9999-12-31", str(c["id"])))
    audience = None
    if marketing_audience or marketing_recipients:
        phone_counts = Counter(p for c in raw_rows for p in contact_phones(c))
        consent_by_phone = {d["phone"]: d async for d in db.marketing_consent.find({}, {"_id": 0})}
        audience = {"eligible": 0, "missing_consent": 0, "blocked": 0, "invalid_or_shared": 0, "reviewable": 0}
        for c in rows:
            phones = sorted(contact_phones(c))
            valid = [p for p in phones if phone_counts[p] == 1]
            permitted_phones = [p for p in valid if consent_by_phone.get(p, {}).get("status") == "opted_in"
                                and consent_by_phone[p].get("contact_id") == c["id"]]
            if c.get("crm_state") != "active" or outreach_blocked(c, suppression):
                reason = "blocked"
            elif not valid:
                reason = "invalid_or_shared"
            elif permitted_phones:
                reason = "eligible"
            else:
                reason = "missing_consent"
            audience[reason] += 1
            # Planning is independent of dispatch permission; never modify consent records.
            c["marketing_reviewable"] = reason in {"eligible", "missing_consent"}
            if c["marketing_reviewable"]:
                audience["reviewable"] += 1
                c["marketing_review_index"] = audience["reviewable"] - 1
            c["marketing_eligibility"] = reason
            c["marketing_phone"] = (phone_key(c.get("phone")) if phone_key(c.get("phone")) in permitted_phones
                                    else permitted_phones[0] if permitted_phones else "") if reason == "eligible" else ""
            c["marketing_valid_phones"] = valid if reason != "blocked" else []
            c["marketing_consent"] = [{"phone": p, "status": consent_by_phone.get(p, {}).get("status", "unknown")
                if consent_by_phone.get(p, {}).get("contact_id") == c["id"] else "unknown"} for p in valid]
    if marketing_recipients:
        # Intersect the exact CRM filters with delivery permission BEFORE pagination.
        needle = recipient_q.strip().casefold()
        recipient_rows = []
        for c in rows:
            if c["marketing_eligibility"] != "eligible":
                continue
            label = " ".join(str(c.get(k) or "") for k in (
                "prefix", "contact_name", "company_name", "location", "district", "state", "marketing_phone"))
            if needle and needle not in label.casefold():
                continue
            recipient_rows.append({k: c.get(k) for k in ("id", "prefix", "contact_name", "marketing_phone", "district", "state", "category")})
        total = len(recipient_rows)
        return {"items": recipient_rows[(page-1)*limit:page*limit], "total": total,
                "page": page, "pages": (total+limit-1)//limit}
    total = len(rows)
    items = rows[(page - 1) * limit:page * limit]
    for c in items:
        c["ticket_count"] = await db.tickets.count_documents({"customer_id": c["id"]})
        if any(tag in (c.get("tags") or []) for tag in (CONTACT_FORM_TAG, WHATSAPP_CHAT_TAG)):
            c["enquiry_count"] = await db.enquiries.count_documents({"crm_contact_id": c["id"]})
    return {"items": items, "total": total, "page": page, "limit": limit,
            "pages": (total + limit - 1) // limit, "counts": counts,
            "as_of": as_of.isoformat(), "permissions": {"customers": can_customer, "orders": can_orders, "marketing": admin.get("role") == "super_admin"},
            "order_statuses": sorted(order_statuses), "marketing_audience": audience}


@router.get("/crm/customers/locations")
async def crm_locations(admin=Depends(require_tickets)):
    accounts = await _crm_accounts()
    suppression = await crm_suppression(db)
    return location_options([row for row in await _crm_directory(accounts, admin) if not outreach_blocked(row, suppression)])


@router.get("/crm/customers/{cid}")
async def get_crm(cid: str, admin=Depends(require_tickets)):
    c = await _crm_get_contact(cid, admin)
    if not c:
        raise HTTPException(status_code=404, detail="Customer not found")
    tickets = [decorate(t) for t in await db.tickets.find({"customer_id": cid}, {"_id": 0}).sort("created_at", -1).to_list(500)]
    c["tickets"] = tickets
    c["stats"] = {
        "total": len(tickets),
        "open": sum(1 for t in tickets if t["effective_status"] == "open"),
        "pending": sum(1 for t in tickets if t["effective_status"] == "pending"),
        "completed": sum(1 for t in tickets if t["status"] == "closed"),
        "overdue": sum(1 for t in tickets if t["is_overdue"]),
    }
    timeline = []
    for t in tickets:
        for a in t.get("activity", []):
            timeline.append({**a, "ticket_number": t["ticket_number"]})
    timeline.sort(key=lambda x: x["at"], reverse=True)
    c["timeline"] = timeline[:30]
    accounts = await _crm_accounts()
    account, _ = match_account(c, accounts)
    can_customer = permitted(admin, "customers")
    can_orders = can_customer and permitted(admin, "orders")
    if c.get("virtual_contact"):
        account = next((a for values in accounts.values() for a in values if REGISTERED_PREFIX + str(a["id"]) == cid), None)
    summaries = await _crm_order_summaries([account["id"]], crm_today()) if account and can_orders else {}
    result = _crm_enrich(c, accounts, summaries, can_customer, can_orders, crm_today())
    if outreach_blocked(c, await crm_suppression(db)):
        result.update(do_not_contact=True, crm_state="deleted" if c.get("crm_state") == "deleted" else "inactive", followup_status="none", next_followup_date=None)
    result["crm_followups"] = list(reversed(c.get("crm_followups") or []))
    result["contact_enquiries"] = await db.enquiries.find({"crm_contact_id": cid}, {"_id": 0, "id": 1, "name": 1, "mobile": 1, "email": 1, "state": 1, "district": 1, "location": 1, "category": 1, "source": 1, "subject": 1, "message": 1, "created_at": 1}).sort("created_at", -1).to_list(100)
    result["enquiry_count"] = await db.enquiries.count_documents({"crm_contact_id": cid})
    return result


async def _crm_stop_contact(cid, admin, state, reason):
    current = await _crm_get_contact(cid, admin, materialize=True)
    if not current:
        raise HTTPException(404, "Contact not found")
    at = now_iso()
    await db.crm_customers.update_one({"id": cid}, {"$set": {
        "crm_state": state, "next_followup_date": None, "crm_inactive_at": at,
        "crm_inactive_by": admin.get("name", ""), "crm_inactive_reason": reason,
        "updated_at": at,
    }})
    suppression = await crm_suppression(db)
    async for ticket in db.tickets.find({}, {"_id": 0, "id": 1, "customer_id": 1, "customer_phone": 1}):
        if outreach_blocked(ticket, suppression):
            await db.tickets.update_one({"id": ticket["id"]}, {"$set": {"due_date": None, "reminder": None}})
    await log_audit(db, admin, state, "crm_customer", cid, {"reason": reason})


@router.post("/crm/customers/{cid}/stop-contact")
async def stop_crm_contact(cid: str, body: dict = Body(...), admin=Depends(require_tickets)):
    reason = str(body.get("reason") or "Not Interested — No More Follow-up").strip()[:2000]
    await _crm_stop_contact(cid, admin, "inactive", reason)
    return {"inactive": True}


@router.post("/crm/customers/{cid}/followups")
async def crm_followup(cid: str, body: dict = Body(...), admin=Depends(require_tickets)):
    current = await _crm_get_contact(cid, admin)
    if not current:
        raise HTTPException(404, "Contact not found")
    if outreach_blocked(current, await crm_suppression(db)):
        raise HTTPException(409, "Do not contact: follow-ups are disabled")
    action = body.get("action")
    if action not in {"contact", "schedule", "clear", "stop"}:
        raise HTTPException(400, "Choose contact, schedule or clear")
    method = str(body.get("method") or "").strip()
    outcome = str(body.get("outcome") or "").strip()
    notes = str(body.get("notes") or "").strip()
    if len(notes) > 2000:
        raise HTTPException(400, "Remarks must be 2000 characters or less")
    if action == "contact" and (method not in {"Call", "WhatsApp", "Email", "Meeting", "Other"} or outcome not in {"Connected", "No Answer", "Interested", "Not Interested", "Follow-up Requested", "Order Expected", "Other"}):
        raise HTTPException(400, "Select a valid contact method and outcome")
    due = body.get("next_followup_date")
    if due is not None and due != "":
        try:
            due = date.fromisoformat(str(due)).isoformat()
        except ValueError:
            raise HTTPException(400, "Enter a valid follow-up date")
    else:
        due = None
    if action == "schedule" and not due:
        raise HTTPException(400, "Follow-up date is required")
    if action == "contact" and outcome == "Follow-up Requested" and not due:
        raise HTTPException(400, "Enter the requested follow-up date")
    if action in {"clear", "stop"} or (action == "contact" and outcome == "Not Interested"):
        due = None
    entry = {"id": new_id(), "action": action, "method": method if action == "contact" else "",
             "outcome": outcome if action == "contact" else "", "notes": notes,
             "next_followup_date": due, "at": now_iso(), "actor": admin.get("name", "")}
    changes = {"updated_at": entry["at"], "next_followup_date": due}
    if action == "contact":
        changes.update(last_contact_at=entry["at"], last_contact_outcome=outcome)
    await _crm_get_contact(cid, admin, materialize=True)
    result = await db.crm_customers.update_one({"id": cid}, {"$push": {"crm_followups": entry}, "$set": changes})
    if not result.matched_count:
        raise HTTPException(404, "Contact not found")
    if action == "stop" or (action == "contact" and outcome == "Not Interested"):
        await _crm_stop_contact(cid, admin, "inactive", notes or "Not Interested — No More Follow-up")
    await log_audit(db, admin, "followup", "crm_customer", cid, {"action": action})
    return entry


@router.post("/crm/customers")
async def create_crm(body: dict = Body(...), admin=Depends(require_tickets)):
    fields = _crm_payload(body)
    if contact_phones(fields) & await _crm_existing_phones():
        raise HTTPException(status_code=409, detail="A CRM contact already uses this mobile number")
    doc = {"company_name": "", "address": "", "email": "", "alt_phone": "",
           "notes": "", "customer_type": "Other", **fields, "id": new_id(),
           "is_demo": body.get("is_demo", False), "source": "manual", "created_at": now_iso()}
    await db.crm_customers.insert_one(dict(doc))
    await log_audit(db, admin, "create", "crm_customer", doc["id"], {"name": doc["contact_name"]})
    return contact_view(doc, await _crm_registered_phones())


@router.post("/crm/customers/import")
async def import_crm(body: dict = Body(...), admin=Depends(require_tickets)):
    rows = body.get("rows")
    if not isinstance(rows, list) or not rows or len(rows) > 1000:
        raise HTTPException(status_code=400, detail="Provide between 1 and 1000 contact rows")
    dry_run = body.get("dry_run") is True
    known = await _crm_existing_phones()
    registered = await _crm_registered_phones()
    batch_phones = set()
    result = {"imported": 0, "duplicates": 0, "invalid": 0, "customers": 0, "leads": 0, "errors": []}
    for index, row in enumerate(rows, start=2):
        if isinstance(row, dict) and type(row.get("_excel_row")) is int and 2 <= row["_excel_row"] <= 1048576:
            index = row["_excel_row"]
        try:
            if not isinstance(row, dict):
                raise ValueError("Invalid row")
            primary = str(row.get("phone") or "").strip()
            if not primary:
                raise ValueError("Primary Phone Number is mandatory; contact skipped")
            if not re.fullmatch(r"[0-9+().\s-]+", primary):
                raise ValueError("Invalid primary Phone Number; contact skipped")
            fields = contact_payload(row)
        except ValueError as exc:
            result["invalid"] += 1
            result["errors"].append({"row": index, "reason": str(exc)})
            continue
        phones = contact_phones(fields)
        reason = None
        if phones & known:
            reason = "Duplicate existing CRM mobile number (including inactive/deleted); contact skipped"
        elif phones & registered:
            reason = "Mobile number already registered as a customer; contact skipped"
        elif phones & batch_phones:
            reason = "Duplicate mobile number within this Excel file; contact skipped"
        if reason:
            result["duplicates"] += 1
            result["errors"].append({"row": index, "reason": reason})
            continue
        doc = {"company_name": "", "address": "", "email": "", "alt_phone": "",
               "notes": "", "customer_type": "Other", **fields, "id": new_id(),
               "source": "excel_import", "created_at": now_iso()}
        if not dry_run:
            await db.crm_customers.insert_one(dict(doc))
        batch_phones.update(phones)
        result["imported"] += 1
        result["customers" if phones & registered else "leads"] += 1
    if not dry_run:
        await log_audit(db, admin, "import", "crm_customer", "bulk", {k: v for k, v in result.items() if k != "errors"})
    result["dry_run"] = dry_run
    return result


@router.put("/crm/customers/{cid}")
async def update_crm(cid: str, body: dict = Body(...), admin=Depends(require_tickets)):
    current = await _crm_get_contact(cid, admin, materialize=True)
    if not current:
        raise HTTPException(status_code=404, detail="Contact not found")
    if outreach_blocked(current, await crm_suppression(db)):
        raise HTTPException(409, "Inactive contacts cannot be edited")
    fields = _crm_payload(body, current)
    added = contact_phones({**current, **fields}) - contact_phones(current)
    if added and added & await _crm_existing_phones(cid):
        raise HTTPException(status_code=409, detail="A CRM contact already uses this mobile number")
    await db.crm_customers.update_one({"id": cid}, {"$set": {**fields, "updated_at": now_iso()}})
    await log_audit(db, admin, "update", "crm_customer", cid)
    return contact_view({**current, **fields}, await _crm_registered_phones())


@router.delete("/crm/customers/{cid}")
async def delete_crm(cid: str, admin=Depends(require_tickets)):
    await _crm_stop_contact(cid, admin, "deleted", "CRM contact deleted")
    return {"deleted": True}


# =============== TICKETS ===============
@router.get("/tickets")
async def list_tickets(status: Optional[str] = None, priority: Optional[str] = None,
                       type: Optional[str] = None, assignee: Optional[str] = None,
                       customer: Optional[str] = None, q: Optional[str] = None,
                       mine: Optional[bool] = False, admin=Depends(require_tickets)):
    query = {}
    if priority:
        query["priority"] = priority
    if type:
        query["type"] = type
    if assignee:
        query["assignee_id"] = assignee
    if customer:
        query["customer_id"] = customer
    if mine:
        query["assignee_id"] = admin["id"]
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        query["$or"] = [{"ticket_number": rx}, {"title": rx}, {"customer_name": rx},
                        {"company_name": rx}, {"customer_phone": rx}, {"customer_email": rx}, {"assignee_name": rx}]
    items = [decorate(t) for t in await db.tickets.find(query, {"_id": 0}).sort("created_at", -1).to_list(1000)]
    if status:
        items = [t for t in items if t["effective_status"] == status]
    return {"items": items, "total": len(items)}


@router.get("/tickets/dashboard")
async def dashboard(admin=Depends(require_tickets)):
    tickets = [decorate(t) for t in await db.tickets.find({}, {"_id": 0}).to_list(5000)]
    total = len(tickets)
    eff = Counter(t["effective_status"] for t in tickets)
    today = datetime.now(timezone.utc).date().isoformat()

    by_type = Counter(t.get("type", "Other") for t in tickets)
    by_priority = Counter(t.get("priority", "Normal") for t in tickets)
    by_assignee = Counter(t.get("assignee_name", "Unassigned") for t in tickets)
    by_customer = Counter(t.get("company_name") or t.get("customer_name", "?") for t in tickets)

    daily = defaultdict(int)
    for t in tickets:
        daily[t["created_at"][:10]] += 1
    trend = [{"date": d[5:], "count": daily.get(d, 0)} for d in sorted(daily.keys())[-7:]]

    # ticket overview over time by status (last 7 create days)
    overview = []
    for d in sorted(daily.keys())[-7:]:
        day_t = [t for t in tickets if t["created_at"][:10] <= d]
        overview.append({"date": d[5:],
                         "open": sum(1 for t in day_t if t["status"] == "open"),
                         "in_progress": sum(1 for t in day_t if t["status"] == "in_progress"),
                         "pending": sum(1 for t in day_t if t["status"] == "pending"),
                         "closed": sum(1 for t in day_t if t["status"] == "closed")})

    overdue_list = sorted([t for t in tickets if t["is_overdue"]], key=lambda x: x["days_overdue"], reverse=True)[:10]
    upcoming = sorted([t for t in tickets if not t["is_overdue"] and t["status"] != "closed" and t.get("due_date")],
                      key=lambda x: x["due_date"])[:10]
    recent = sorted(tickets, key=lambda x: x["updated_at"], reverse=True)[:10]

    activity = []
    for t in tickets:
        for a in t.get("activity", []):
            activity.append({**a, "ticket_number": t["ticket_number"]})
    activity.sort(key=lambda x: x["at"], reverse=True)

    return {
        "kpi": {"total": total, "open": eff.get("open", 0), "in_progress": eff.get("in_progress", 0),
                "pending": eff.get("pending", 0), "overdue": eff.get("overdue", 0),
                "completed": sum(1 for t in tickets if t["status"] == "closed")},
        "task_summary": {
            "today": sum(1 for t in tickets if (t.get("due_date") or "")[:10] == today and t["status"] != "closed"),
            "upcoming": len(upcoming), "pending": eff.get("pending", 0),
            "overdue": eff.get("overdue", 0), "completed": sum(1 for t in tickets if t["status"] == "closed")},
        "by_type": [{"name": k, "value": v} for k, v in by_type.most_common()],
        "by_priority": [{"name": k, "value": v} for k, v in by_priority.most_common()],
        "by_status": [{"name": STATUS_LABELS[k], "value": v} for k, v in eff.items()],
        "by_assignee": [{"name": k, "value": v} for k, v in by_assignee.most_common(8)],
        "top_customers": [{"name": k, "value": v} for k, v in by_customer.most_common(6)],
        "trend": trend, "overview": overview,
        "overdue": overdue_list, "upcoming": upcoming, "recent": recent,
        "activity": activity[:15],
    }


@router.get("/tickets/reports")
async def reports(admin=Depends(require_tickets)):
    tickets = [decorate(t) for t in await db.tickets.find({}, {"_id": 0}).to_list(5000)]
    closed = [t for t in tickets if t["status"] == "closed"]
    # avg completion time (hours)
    durations = []
    for t in closed:
        if t.get("closed_date") and t.get("created_at"):
            try:
                d = (datetime.fromisoformat(t["closed_date"]) - datetime.fromisoformat(t["created_at"])).total_seconds() / 3600
                durations.append(d)
            except Exception:
                pass
    avg_hours = round(sum(durations) / len(durations), 1) if durations else 0

    staff = await db.admin_users.find({}, {"_id": 0, "id": 1, "name": 1}).to_list(200)
    employee = []
    for s in staff:
        assigned = [t for t in tickets if t.get("assignee_id") == s["id"]]
        if not assigned:
            continue
        comp = sum(1 for t in assigned if t["status"] == "closed")
        employee.append({"name": s["name"], "total": len(assigned), "completed": comp,
                         "pending": sum(1 for t in assigned if t["effective_status"] == "pending"),
                         "overdue": sum(1 for t in assigned if t["is_overdue"]),
                         "rate": round(comp / len(assigned) * 100) if assigned else 0})

    by_customer = Counter(t.get("company_name") or t.get("customer_name", "?") for t in tickets)
    complaints = Counter(t.get("company_name") or t.get("customer_name", "?") for t in tickets if t.get("type") == "Complaint")
    by_type = Counter(t.get("type", "Other") for t in tickets)

    return {
        "performance": {"total": len(tickets), "completed": len(closed),
                        "pending": sum(1 for t in tickets if t["effective_status"] == "pending"),
                        "overdue": sum(1 for t in tickets if t["is_overdue"]),
                        "avg_completion_hours": avg_hours},
        "employee": sorted(employee, key=lambda x: x["total"], reverse=True),
        "top_customers": [{"name": k, "value": v} for k, v in by_customer.most_common(10)],
        "most_complaints": [{"name": k, "value": v} for k, v in complaints.most_common(5)],
        "by_type": [{"name": k, "value": v} for k, v in by_type.most_common()],
    }


@router.get("/tickets/{tid}")
async def get_ticket(tid: str, admin=Depends(require_tickets)):
    t = await db.tickets.find_one({"id": tid}, {"_id": 0})
    if not t:
        raise HTTPException(status_code=404, detail="Ticket not found")
    t["do_not_contact"] = outreach_blocked(t, await crm_suppression(db))
    return decorate(t)


@router.post("/tickets")
async def create_ticket(body: dict = Body(...), admin=Depends(require_tickets)):
    cust = await _crm_get_contact(body.get("customer_id"), admin, materialize=True)
    if not cust:
        raise HTTPException(status_code=400, detail="Valid customer is required")
    if outreach_blocked(cust, await crm_suppression(db)):
        raise HTTPException(409, "Do not contact: new outreach tickets are disabled")
    assignee = await db.admin_users.find_one({"id": body.get("assignee_id")}, {"_id": 0}) if body.get("assignee_id") else None
    num = await next_ticket_number()
    doc = {
        "id": new_id(), "ticket_number": num, "customer_id": cust["id"],
        "customer_name": cust["contact_name"], "company_name": cust["company_name"],
        "customer_phone": cust.get("phone", ""), "customer_email": cust.get("email", ""),
        "title": body.get("title", "Untitled"), "type": body.get("type", "Other"),
        "description": body.get("description", ""), "priority": body.get("priority", "Normal"),
        "status": "open", "assignee_id": assignee["id"] if assignee else None,
        "assignee_name": assignee["name"] if assignee else "Unassigned",
        "created_by": admin["id"], "created_by_name": admin["name"],
        "due_date": body.get("due_date"), "reminder": body.get("reminder"),
        "attachments": body.get("attachments", []), "activity": [],
        "is_demo": body.get("is_demo", False),
        "created_at": now_iso(), "updated_at": now_iso(), "closed_date": None,
    }
    await add_activity(doc, "created", admin, "Ticket created")
    if assignee:
        await add_activity(doc, "assigned", admin, f"Assigned to {assignee['name']}")
    await db.tickets.insert_one(dict(doc))
    await notify(doc["id"], f"New ticket {num} assigned to you", "assigned", assignee["id"] if assignee else None)
    await send_ticket_whatsapp(doc, "ticket_created")
    await log_audit(db, admin, "create", "ticket", doc["id"], {"number": num})
    return decorate(doc)


@router.put("/tickets/{tid}")
async def update_ticket(tid: str, body: dict = Body(...), admin=Depends(require_tickets)):
    t = await db.tickets.find_one({"id": tid})
    if not t:
        raise HTTPException(status_code=404, detail="Not found")
    if (body.get("due_date") or body.get("reminder")) and outreach_blocked(t, await crm_suppression(db)):
        raise HTTPException(409, "Do not contact: reminders disabled")
    updates = {"updated_at": now_iso()}
    for k in ["title", "type", "description", "priority", "due_date", "reminder", "attachments"]:
        if k in body:
            updates[k] = body[k]
    if "assignee_id" in body and body["assignee_id"] != t.get("assignee_id"):
        assignee = await db.admin_users.find_one({"id": body["assignee_id"]}, {"_id": 0})
        updates["assignee_id"] = body["assignee_id"]
        updates["assignee_name"] = assignee["name"] if assignee else "Unassigned"
        await add_activity(t, "assigned", admin, f"Reassigned to {updates['assignee_name']}")
        await notify(tid, f"Ticket {t['ticket_number']} assigned to you", "assigned", body["assignee_id"])
    if "due_date" in body and body["due_date"] != t.get("due_date"):
        await add_activity(t, "due_changed", admin, "Due date changed")
    updates["activity"] = t["activity"]
    await db.tickets.update_one({"id": tid}, {"$set": updates})
    await log_audit(db, admin, "update", "ticket", tid)
    return decorate(await db.tickets.find_one({"id": tid}, {"_id": 0}))


@router.patch("/tickets/{tid}/status")
async def change_status(tid: str, body: dict = Body(...), admin=Depends(require_tickets)):
    t = await db.tickets.find_one({"id": tid})
    if not t:
        raise HTTPException(status_code=404, detail="Not found")
    st = body.get("status")
    if st not in STATUSES:
        raise HTTPException(status_code=400, detail="Invalid status")
    upd = {"status": st, "updated_at": now_iso()}
    if st == "closed":
        upd["closed_date"] = now_iso()
    await add_activity(t, "status_changed", admin, f"Status changed to {STATUS_LABELS[st]}")
    upd["activity"] = t["activity"]
    await db.tickets.update_one({"id": tid}, {"$set": upd})
    await notify(tid, f"Ticket {t['ticket_number']} is now {STATUS_LABELS[st]}", "status", t.get("assignee_id"))
    await send_ticket_whatsapp(t, "ticket_status", STATUS_LABELS[st])
    await log_audit(db, admin, "status_change", "ticket", tid, {"status": st})
    return decorate(await db.tickets.find_one({"id": tid}, {"_id": 0}))


@router.post("/tickets/{tid}/updates")
async def add_update(tid: str, body: dict = Body(...), admin=Depends(require_tickets)):
    t = await db.tickets.find_one({"id": tid})
    if not t:
        raise HTTPException(status_code=404, detail="Not found")
    await add_activity(t, "comment", admin, body.get("message", ""))
    await db.tickets.update_one({"id": tid}, {"$set": {"activity": t["activity"], "updated_at": now_iso()}})
    await notify(tid, f"New update on ticket {t['ticket_number']}", "comment", t.get("assignee_id"))
    return decorate(await db.tickets.find_one({"id": tid}, {"_id": 0}))


@router.post("/tickets/{tid}/reply")
async def reply_whatsapp(tid: str, body: dict = Body(...), admin=Depends(require_tickets)):
    """Send an agent reply to the customer via the WhatsApp API and log it to the timeline."""
    t = await db.tickets.find_one({"id": tid})
    if not t:
        raise HTTPException(status_code=404, detail="Not found")
    if outreach_blocked(t, await crm_suppression(db)):
        raise HTTPException(409, "Do not contact: WhatsApp reply disabled")
    phone = t.get("customer_phone")
    if not phone:
        raise HTTPException(status_code=400, detail="Customer has no phone number")
    msg = (body.get("message") or "").strip()
    if not msg:
        raise HTTPException(status_code=400, detail="Message is required")
    res = await send_whatsapp(db, phone, msg, kind="ticket_reply")
    ok = res.get("status") == "sent"
    note = f"↩ WhatsApp to customer: {msg}" + ("" if ok else f"  (delivery: {res.get('status')})")
    await add_activity(t, "whatsapp_reply", admin, note)
    await db.tickets.update_one({"id": tid}, {"$set": {"activity": t["activity"], "updated_at": now_iso()}})
    return {"ok": ok, "delivery": res.get("status"), "ticket": decorate(await db.tickets.find_one({"id": tid}, {"_id": 0}))}


@router.post("/tickets/{tid}/attachments")
async def add_attachment(tid: str, body: dict = Body(...), admin=Depends(require_tickets)):
    t = await db.tickets.find_one({"id": tid})
    if not t:
        raise HTTPException(status_code=404, detail="Not found")
    att = {"id": new_id(), "filename": body.get("filename", "file"), "url": body.get("url", ""),
           "size": body.get("size", 0), "uploaded_by": admin["name"], "uploaded_at": now_iso()}
    atts = t.get("attachments", []) + [att]
    await add_activity(t, "attachment", admin, f"Uploaded {att['filename']}")
    await db.tickets.update_one({"id": tid}, {"$set": {"attachments": atts, "activity": t["activity"], "updated_at": now_iso()}})
    return decorate(await db.tickets.find_one({"id": tid}, {"_id": 0}))


@router.delete("/tickets/{tid}/attachments/{aid}")
async def del_attachment(tid: str, aid: str, admin=Depends(require_tickets)):
    t = await db.tickets.find_one({"id": tid})
    if not t:
        raise HTTPException(status_code=404, detail="Not found")
    atts = [a for a in t.get("attachments", []) if a["id"] != aid]
    await db.tickets.update_one({"id": tid}, {"$set": {"attachments": atts}})
    return {"deleted": True}


@router.delete("/tickets/{tid}")
async def delete_ticket(tid: str, admin=Depends(require_tickets)):
    await db.tickets.delete_one({"id": tid})
    return {"deleted": True}


# =============== NOTIFICATIONS ===============
@router.get("/tickets/notifications/list")
async def notifications(admin=Depends(require_tickets)):
    items = await db.ticket_notifications.find(
        {"$or": [{"target_user_id": admin["id"]}, {"target_user_id": None}]},
        {"_id": 0}).sort("created_at", -1).limit(50).to_list(50)
    unread = sum(1 for n in items if not n.get("read"))
    return {"items": items, "unread": unread}


@router.patch("/tickets/notifications/{nid}/read")
async def read_notif(nid: str, admin=Depends(require_tickets)):
    await db.ticket_notifications.update_one({"id": nid}, {"$set": {"read": True}})
    return {"ok": True}


@router.patch("/tickets/notifications/read-all")
async def read_all(admin=Depends(require_tickets)):
    await db.ticket_notifications.update_many(
        {"$or": [{"target_user_id": admin["id"]}, {"target_user_id": None}]}, {"$set": {"read": True}})
    return {"ok": True}
