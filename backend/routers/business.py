"""Monthly shop analytics, in IST. Values represent booked orders, not cash receipts."""
import hashlib
import re
import secrets
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from db import db
from security import require_module, ROLE_MODULES
from helpers import log_audit

router = APIRouter(prefix="/api")
IST = timezone(timedelta(hours=5, minutes=30))
REPORT = "/admin/reports/business/{month}"


def start(month):
    if not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", month):
        raise HTTPException(422, "Use YYYY-MM")
    return datetime.strptime(month, "%Y-%m").replace(tzinfo=IST)


def utc(d):
    return d.astimezone(timezone.utc).isoformat()


def visitor(request, month):
    key = getattr(request, "cookies", {}).get("vm_month", "")
    if re.fullmatch("[a-f0-9]{32}", key) and request.headers.get("dnt") != "1" and request.headers.get("sec-gpc") != "1":
        return hashlib.sha256((month + key).encode()).hexdigest()


class Visit(BaseModel):
    campaign: str = Field(default="", pattern=r"^[a-zA-Z0-9_-]{0,60}$")


@router.post("/shop/visit")
async def visit(body: Visit, request: Request, response: Response):
    if request.headers.get("dnt") == "1" or request.headers.get("sec-gpc") == "1":
        return {}
    now = datetime.now(IST)
    month = now.strftime("%Y-%m")
    key = visitor(request, month)
    if key and await db.shop_visits.find_one({"_id": key}, {"_id": 1}):
        return {}
    bucket = int(now.timestamp()) // 60
    ip = request.client.host if request.client else ""
    limit = await db.public_chat_limits.find_one_and_update(
        {"_id": hashlib.sha256(f"visit:{bucket}:{ip}".encode()).hexdigest()},
        {"$inc": {"count": 1}, "$setOnInsert": {"expires_at": now + timedelta(minutes=3)}},
        upsert=True, return_document=True)
    if limit["count"] > 300:
        raise HTTPException(429, "Visitor limit")
    token = secrets.token_hex(16)
    key = hashlib.sha256((month + token).encode()).hexdigest()
    end = (start(month) + timedelta(days=32)).replace(day=1)
    response.set_cookie("vm_month", token, max_age=max(1, int((end-now).total_seconds())),
                        secure=True, httponly=True, samesite="lax", path="/api")
    await db.shop_visits.update_one({"_id": key}, {"$setOnInsert": {
        "month": month, "expires_at": now + timedelta(days=400), "campaign": body.campaign}}, upsert=True)
    return {}


@router.delete("/shop/visit")
async def stop_tracking(response: Response):
    response.delete_cookie("vm_month", path="/api", secure=True, httponly=True, samesite="lax")
    return {}


class Target(BaseModel):
    amount: Decimal = Field(ge=0, max_digits=12, decimal_places=2)


@router.put(REPORT)
async def set_target(month: str, body: Target, admin=Depends(require_module("*"))):
    start(month)
    amount = int(body.amount * 100)
    await db.sales_targets.update_one({"_id": month}, {"$set": {"paise": amount}}, upsert=True)
    await log_audit(db, admin, "set_sales_target", "sales_targets", month, {"paise": amount})
    return {"target": amount / 100}


async def outstanding():
    balances = Counter()
    async for r in db.ledger_entries.find({"status": {"$in": ["posted", "confirmed"]}},
                                          {"customer_id": 1, "direction": 1, "amount_paise": 1, "entry_type": 1}):
        sign = -1 if r.get("entry_type") == "payment" or r.get("direction") == "credit" else 1
        balances[r.get("customer_id")] += sign * r["amount_paise"]
    async for o in db.orders.find({"invoice.status": "posted"}, {"customer_id": 1, "invoice.amount_paise": 1}):
        balances[o.get("customer_id")] += o["invoice"]["amount_paise"]
    return sum(max(0, n) for n in balances.values()) / 100


def money(line):
    return int(round(Decimal(str(line.get("unit_price") or 0)) * (line.get("qty") or 0) * 100))


@router.get(REPORT)
async def business(month: str, admin=Depends(require_module("reports"))):
    first = start(month)
    end = (first + timedelta(days=32)).replace(day=1)
    months = [first]
    for _ in range(5):
        months.insert(0, (months[0] - timedelta(days=1)).replace(day=1))
    trend = {d.strftime("%Y-%m"): 0 for d in months}
    window = {"created_at": {"$gte": utc(first), "$lt": utc(end)}}
    groups = {k: {} for k in ("States", "Districts", "Customers", "Products", "Categories", "Customer types")}
    buyers = Counter()
    visits = {}
    async for v in db.shop_visits.find({"month": month}):
        visits[v["_id"]] = v.get("campaign")
    clicks = Counter(c for c in visits.values() if c)
    conversions = set()
    total = cancelled = free = 0
    categories = {c["id"]: c.get("name") async for c in db.categories.find({"id": {"$exists": True}}, {"id": 1, "name": 1})}
    products = {p["id"]: p.get("category_id") async for p in db.products.find({"id": {"$exists": True}}, {"id": 1, "category_id": 1})}

    def add(group, key, name, value, qty):
        row = groups[group].setdefault(key, {"name": name or "Unknown", "paise": 0, "qty": 0, "orders": 0})
        row["paise"] += value
        row["qty"] += qty
        if (group, key) not in seen:
            row["orders"] += 1
            seen.add((group, key))

    fields = "created_at status customer_id customer_mobile customer_name customer_category address.state address.district items origin.visit"
    async for o in db.orders.find({"created_at": {"$gte": utc(months[0]), "$lt": utc(end)}}, {k: 1 for k in fields.split()}):
        try:
            at = datetime.fromisoformat(o["created_at"])
            period = (at if at.tzinfo else at.replace(tzinfo=timezone.utc)).astimezone(IST).strftime("%Y-%m")
        except (TypeError, ValueError):
            continue
        if o.get("status") == "cancelled":
            cancelled += int(period == month)
            continue
        lines = o.get("items") or []
        value = sum(money(l) for l in lines)
        if period in trend:
            trend[period] += value
        if period != month:
            continue
        total += 1
        seen = set()
        vid = (o.get("origin") or {}).get("visit")
        if vid in visits:
            conversions.add(vid)
        qty = sum(l.get("qty") or 0 for l in lines)
        free += sum(l.get("free_qty") or 0 for l in lines)
        customer = o.get("customer_id") or o.get("customer_mobile")
        if customer:
            buyers[customer] += 1
        add("Customers", customer, o.get("customer_name"), value, qty)
        address = o.get("address") or {}
        state = address.get("state") or "Unknown"
        district = address.get("district") or "Unknown"
        add("States", state, state, value, qty)
        add("Districts", (state, district), f"{district} · {state}", value, qty)
        kind = o.get("customer_category")
        add("Customer types", kind, kind, value, qty)
        for line in lines:
            pid = line.get("product_id")
            cat = products.get(pid)
            name = line.get("product_name")
            add("Products", pid or name, name, money(line), line.get("qty") or 0)
            add("Categories", cat, categories.get(cat, "Other"), money(line), line.get("qty") or 0)

    ranked = {}
    for k, rows in groups.items():
        ranked[k] = [{**r, "sales": r["paise"]/100} for r in sorted(rows.values(), key=lambda r: -r["paise"])]
    target = await db.sales_targets.find_one({"_id": month}) or {}
    permissions = admin.get("permissions") or ROLE_MODULES.get(admin.get("role"), [])
    root = admin.get("role") == "super_admin" or "*" in permissions
    converted = Counter(visits[i] for i in conversions if visits[i])
    return {
        "sales": trend[month]/100, "orders": total, "cancelled": cancelled, "free": free,
        "buyers": len(buyers), "repeat": sum(n > 1 for n in buyers.values()),
        "trend": [{"month": k, "sales": n/100} for k, n in trend.items()], "groups": ranked,
        "outstanding": await outstanding() if root or "customers" in permissions else None,
        "pending": await db.orders.count_documents({"status": {"$in": ["new", "confirmed", "processing", "ready_to_dispatch"]}}),
        "registrations": await db.customers.count_documents(window),
        "chats": await db.enquiries.count_documents({**window, "source": "whatsapp_chat"}),
        "target": target.get("paise", 0)/100, "can_edit": root,
        "visitors": len(visits), "converted": len(conversions),
        "campaigns": [{"name": c, "visits": n, "converted": converted[c]} for c, n in clicks.most_common()]
    }
