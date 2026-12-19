from collections import Counter, defaultdict
from datetime import date, datetime
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from crm_contacts import phone_key, crm_suppression, outreach_blocked
from db import db
from helpers import log_audit, now_iso
from security import require_module
from routers.customer_360 import india_date, permitted

router = APIRouter(prefix="/api/admin/relationships", tags=["customer management"])
access = require_module("customers")


class Plan(BaseModel):
    owner: str = Field(default="", max_length=100)
    credit: int | None = Field(default=None, ge=0, le=100000000000)
    due: date | None = None
    note: str = Field(default="", max_length=500)


@router.put("/plan/{cid}")
async def plan(cid: str, body: Plan, admin=Depends(access)):
    if not await db.customers.find_one({"id": cid, "status": {"$ne": "deleted"}}):
        raise HTTPException(404, "Customer unavailable")
    if body.owner and not await db.admin_users.find_one({"id": body.owner, "active": {"$ne": False}}):
        raise HTTPException(400, "Choose an active staff member")
    fields = body.model_dump()
    fields["due"] = body.due.isoformat() if body.due else None
    await db.relationships.update_one({"_id": cid}, {"$set": fields}, upsert=True)
    await log_audit(db, admin, "update", "customer_plan", cid, {"owner": body.owner, "due": fields["due"], "credit": body.credit})
    return {"saved": True}


@router.get("")
async def book(cid: str = "", admin=Depends(access)):
    today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
    query = {"status": {"$ne": "deleted"}}
    if cid:
        query["id"] = cid
    staff = [{"id": a["id"], "name": a.get("name") or a["id"]} async for a in db.admin_users.find({"active": {"$ne": False}}, {"id": 1, "name": 1})]
    plans = {p["_id"]: p async for p in db.relationships.find({"_id": cid} if cid else {})}
    scope = {"customer_id": cid} if cid else {}
    balances, billed, count, last, products = Counter(), Counter(), Counter(), {}, defaultdict(Counter)
    orders = permitted(admin, "orders")
    async for row in db.ledger_entries.find(scope):
        if row.get("status") in ("posted", "confirmed"):
            balances[row["customer_id"]] += row["amount_paise"] * (-1 if row.get("direction") == "credit" or row["entry_type"] == "payment" else 1)
    async for row in db.orders.find(scope, {"customer_id": 1, "invoice": 1, "created_at": 1, "items": 1, "status": 1}):
        key = row.get("customer_id")
        inv = row.get("invoice") or {}
        if inv.get("status") in ("posted", "confirmed"):
            balances[key] += inv["amount_paise"]
            billed[key] += inv["amount_paise"]
        if not orders or row.get("status") == "cancelled":
            continue
        count[key] += 1
        last[key] = max(last.get(key, ""), india_date(row.get("created_at")))
        for line in row.get("items") or []:
            products[key][str(line.get("product_name") or "Product") + " " + str(line.get("pack_size") or "")] += int(line.get("qty") or 0)
    items = []
    suppressed = await crm_suppression(db)
    async for c in db.customers.find(query, {"id": 1, "mobile": 1, "whatsapp": 1, "name": 1, "registration_method": 1, "mobile_verified_at": 1, "status": 1}):
        k = c["id"]
        p = plans.get(k, {})
        try:
            days = (today - date.fromisoformat(last[k])).days if last.get(k) else None
        except ValueError:
            days = None
        credit = p.get("credit")
        items.append({"id": k, "name": c.get("name"), "mobile": c.get("mobile"), "status": c.get("status"),
            "unverified": not bool(c.get("mobile_verified_at")),
            "blocked": outreach_blocked(c, suppressed), "owner": p.get("owner", ""), "due": p.get("due"),
            "note": p.get("note", ""), "credit": credit, "outstanding": max(0, balances[k]),
            "over": credit is not None and balances[k] > credit,
            **({"days": days, "count": count[k], "billed": billed[k], "top": products[k].most_common(3),
                "grade": "High value" if billed[k] >= 10000000 else "Regular" if count[k] >= 3 else "Returning" if count[k] else "No orders"} if orders else {})})
    return {"items": items, "today": today.isoformat(), "staff": staff, "orders": orders, "me": admin["id"], "merge": admin.get("role") == "super_admin"}


def super_only(admin):
    if admin.get("role") != "super_admin":
        raise HTTPException(403, "Super admin required")


@router.get("/duplicates")
async def duplicates(admin=Depends(access)):
    super_only(admin)
    groups = defaultdict(list)
    async for c in db.crm_customers.find({}, {"id": 1, "phone": 1, "contact_name": 1, "merged_into": 1, "crm_state": 1}):
        key = phone_key(c.get("phone"))
        if key and c.get("id") and c.get("crm_state") not in ("inactive", "deleted"):
            groups[key].append({"id": c["id"], "name": c.get("contact_name"), "target": c.get("merged_into")})
    return [{"phone": k, "rows": v} for k, v in groups.items() if len(v) > 1]


class Merge(BaseModel):
    source: str
    target: str
    undo: bool = False


@router.post("/merge")
async def merge(body: Merge, admin=Depends(access)):
    super_only(admin)
    a = await db.crm_customers.find_one({"id": body.source})
    b = await db.crm_customers.find_one({"id": body.target})
    if not a or not b or body.source == body.target:
        raise HTTPException(400, "Select two different contacts")
    if body.undo:
        result = await db.crm_customers.update_one({"id": body.source, "merged_into": body.target}, {"$unset": {"merged_into": ""}})
    else:
        suppression = await crm_suppression(db)
        if not phone_key(a.get("phone")) or phone_key(a.get("phone")) != phone_key(b.get("phone")) or any(outreach_blocked(x, suppression) or x.get("merged_into") for x in (a, b)) or await db.crm_customers.find_one({"merged_into": body.source}):
            raise HTTPException(409, "Review matching active contacts again")
        result = await db.crm_customers.update_one({"id": body.source, "merged_into": None, "phone": a["phone"]}, {"$set": {"merged_into": body.target}})
    if not result.modified_count:
        raise HTTPException(409, "Contact changed. Refresh and try again")
    await log_audit(db, admin, "undo_merge" if body.undo else "merge", "crm_contact", body.source, {"target": body.target})
    return {"saved": True}
