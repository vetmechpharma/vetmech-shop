from decimal import Decimal
import hashlib
import json
import re
from pymongo.errors import DuplicateKeyError
from pydantic import ValidationError
from routers.ledger import CloseBody, check_date, paise
from fastapi import APIRouter, HTTPException, Depends, Body, Query, BackgroundTasks, Header, Request
from pydantic import BaseModel, Field
from typing import Optional, List

from db import db, paginate
from security import get_current_customer, optional_customer, require_module, get_current_admin
from helpers import (new_id, now_iso, next_order_number, log_audit, add_order_activity,
                     send_whatsapp, send_email, email_for, normalize_mobile)
from pricing_engine import price_line, get_pricing_settings
from pending_items import prepare_pending_items, pending_reorder_links

router = APIRouter(prefix="/api", tags=["orders"])

STATUS_FLOW = ["new", "confirmed", "processing", "ready_to_dispatch", "dispatched", "delivered"]
STATUS_LABELS = {
    "new": "New", "confirmed": "Confirmed", "processing": "Processing",
    "ready_to_dispatch": "Ready to Dispatch", "dispatched": "Dispatched",
    "delivered": "Delivered", "closed": "Closed / Invoiced", "cancelled": "Cancelled", "on_hold": "On Hold",
}
STATUS_TEMPLATE_KEY = {
    "confirmed": "order_confirmed", "processing": "order_processing",
    "dispatched": "order_dispatched", "delivered": "order_delivered",
}


async def resolve_cart(items, customer=None):
    """items: [{variant_id, qty}] -> detailed line items priced for the given customer."""
    settings = await get_pricing_settings(db)
    lines = []
    for it in items:
        vid = it.get("variant_id")
        qty = int(it.get("qty", 0))
        if qty <= 0:
            continue
        product = await db.products.find_one({"variants.id": vid}, {"_id": 0})
        if product and product.get("deleted_at"):
            raise HTTPException(400, "A product was deleted from the catalogue. Remove it from the order before continuing.")
        if not product:
            continue
        variant = next((v for v in product.get("variants", []) if v["id"] == vid), None)
        if not variant:
            continue
        pl = await price_line(db, product, variant, qty, customer, settings)
        lines.append({
            "product_id": product["id"],
            "product_name": product["name"],
            "brand_name": product.get("brand_name", ""),
            "image": product.get("image", ""),
            "slug": product.get("slug"),
            "variant_id": vid,
            "pack_size": variant.get("pack_size", ""),
            "unit": variant.get("unit", ""),
            "units_per_case": variant.get("units_per_case") or 0,
            "sku": variant.get("sku", ""),
            "mrp": variant.get("mrp"),
            "selling_price": variant.get("selling_price"),
            "unit_price": pl["unit_price"],
            "net_rate": pl.get("net_rate"),
            "price_source": pl["price_source"],
            "offer_source": pl["offer_source"],
            "gst_percent": variant.get("gst_percent", 0),
            "gst_inclusive": variant.get("gst_inclusive", True),
            "stock_status": "out_of_stock" if (product.get("badges") or {}).get("out_of_stock") else variant.get("stock_status", "in_stock"),
            "qty": qty,
            "scheme_id": pl["scheme_id"],
            "scheme_label": pl["scheme_label"],
            "free_qty": pl["free_qty"],
            "dispatch_qty": qty + pl["free_qty"],
            "upsell": pl.get("upsell"),
            "case_suggestion": pl.get("case_suggestion"),
        })
    return lines


class CartItem(BaseModel):
    variant_id: str
    qty: int


class CartCalc(BaseModel):
    items: List[CartItem]


@router.post("/cart/calculate")
async def cart_calculate(body: CartCalc, customer=Depends(optional_customer)):
    lines = await resolve_cart([i.model_dump() for i in body.items], customer)
    total_qty = sum(l["qty"] for l in lines)
    total_free = sum(l["free_qty"] for l in lines)
    return {"items": lines, "total_qty": total_qty, "total_free": total_free,
            "total_dispatch": total_qty + total_free, "line_count": len(lines)}


class Address(BaseModel):
    line1: str
    line2: Optional[str] = ""
    line3: Optional[str] = ""
    pincode: str
    state: str
    district: str


class CheckoutBody(BaseModel):
    items: List[CartItem]
    pending_item_ids: List[str] = Field(default_factory=list, max_length=100)
    # customer profile (for first-time registration)
    prefix: Optional[str] = "Mr."
    name: Optional[str] = None
    mobile: str
    whatsapp: Optional[str] = None
    company_name: Optional[str] = ""
    category: Optional[str] = "other"
    address: Address
    save_address: Optional[bool] = True
    notes: Optional[str] = ""
    accept_terms: Optional[bool] = False
    cash_discount: Optional[bool] = False
    client_meta: Optional[dict] = None


async def checkout_customer(body: CheckoutBody, customer):
    mobile = normalize_mobile(body.mobile)
    if mobile != normalize_mobile(customer.get("mobile")):
        raise HTTPException(status_code=403, detail="The order must use your logged-in mobile number")
    if customer.get("status", "active") != "active":
        raise HTTPException(status_code=403, detail="Your account must be approved before placing an order")
    cust = customer
    addr = body.address.model_dump()
    addr["id"] = new_id()
    if body.save_address:
        fields = ("line1", "line2", "line3", "district", "state", "pincode")
        def key(a):
            return tuple(str(a.get(k) or "").strip().casefold() for k in fields)
        addresses = [addr] + [a for a in cust.get("addresses", []) if key(a) != key(addr)]
        update = {"addresses": addresses[:10], "default_address": addr}
        await db.customers.update_one({"id": cust["id"]}, {"$set": update})
        cust.update(update)
    return cust, addr


def _parse_ua(ua):
    ua_l = (ua or "").lower()
    browser = "Unknown"
    for name, key in [("edg", "Edge"), ("opr", "Opera"), ("chrome", "Chrome"), ("firefox", "Firefox"), ("safari", "Safari")]:
        if name in ua_l:
            browser = key
            break
    os_name = "Unknown"
    for k, v in [("windows", "Windows"), ("android", "Android"), ("iphone", "iOS"), ("ipad", "iPadOS"), ("mac os", "macOS"), ("linux", "Linux")]:
        if k in ua_l:
            os_name = v
            break
    device = "Mobile" if ("mobile" in ua_l or "android" in ua_l or "iphone" in ua_l) else "Desktop"
    return browser, os_name, device


async def _geo_from_ip(ip):
    if not ip or ip.startswith(("127.", "10.", "192.168.", "172.")) or ip in ("localhost", "::1"):
        return ""
    try:
        import httpx
        async with httpx.AsyncClient(timeout=2.5) as c:
            r = await c.get(f"http://ip-api.com/json/{ip}", params={"fields": "city,regionName,country"})
            d = r.json()
            return ", ".join([x for x in [d.get("city"), d.get("regionName"), d.get("country")] if x])
    except Exception:
        return ""


@router.post("/orders")
async def create_order(body: CheckoutBody, request: Request, customer=Depends(get_current_customer)):
    if not body.accept_terms:
        raise HTTPException(status_code=400, detail="Please accept the Terms & Conditions to place your order")
    cust, addr = await checkout_customer(body, customer)
    lines = await resolve_cart([i.model_dump() for i in body.items], cust)
    if not lines:
        raise HTTPException(status_code=400, detail="Cart is empty")
    unavailable = [line for line in lines if line["stock_status"] == "out_of_stock"]
    if unavailable:
        packs = ", ".join(f"{line['product_name']} {line['pack_size']}".strip() for line in unavailable)
        raise HTTPException(409, f"Out of stock: {packs}. Remove from your cart before ordering.")
    pending_reorders = await pending_reorder_links(db, cust["id"], body.pending_item_ids, lines)
    order_no = await next_order_number(db)
    total_qty = sum(l["qty"] for l in lines)
    total_free = sum(l["free_qty"] for l in lines)
    xff = request.headers.get("x-forwarded-for", "")
    ip = (xff.split(",")[0].strip() if xff else (request.client.host if request.client else ""))
    ua = request.headers.get("user-agent", "")
    browser, os_name, device = _parse_ua(ua)
    from routers.business import visitor, IST
    from datetime import datetime as clock
    cm = body.client_meta or {}
    origin = {
        "visit": visitor(request, clock.now(IST).strftime("%Y-%m")),
        "ip": ip, "user_agent": ua, "browser": browser, "os": os_name, "device": device,
        "location": await _geo_from_ip(ip), "timezone": cm.get("timezone", ""),
        "screen": cm.get("screen", ""), "language": cm.get("language", ""), "captured_at": now_iso(),
    }
    order = {
        "id": new_id(),
        "order_number": order_no,
        "customer_id": cust["id"],
        "customer_name": cust["name"],
        "customer_mobile": cust["mobile"],
        "customer_whatsapp": cust.get("whatsapp", cust["mobile"]),
        "company_name": cust.get("company_name", ""),
        "customer_category": cust.get("category", "other"),
        "address": addr,
        "items": lines,
        "pending_reorders": pending_reorders,
        "total_qty": total_qty,
        "total_free": total_free,
        "total_dispatch": total_qty + total_free,
        "status": "new",
        "notes": body.notes or "",
        "cash_discount": bool(body.cash_discount),
        "accept_terms": True,
        "origin": origin,
        "internal_notes": "",
        "activity": [],
        "created_at": now_iso(),
        "updated_at": now_iso(),
    }
    add_order_activity(order, f"Order created ({len(lines)} products, qty {total_qty})", cust["name"])
    await db.orders.insert_one(dict(order))

    # Notifications
    prod_lines = "\n".join([f"- {l['product_name']} {l['pack_size']} {l['unit']} — {l['qty']}"
                            + (f" + {l['free_qty']} FREE" if l['free_qty'] else "") for l in lines])
    cd_line = "\n\nBilling: CASH DISCOUNT BILL (4%) OPTED" if body.cash_discount else ""
    origin_line = (f"\n\nOrder placed from: {origin['device']} · {origin['browser']} · {origin['os']} · IP {origin['ip']}"
                   + (f" · {origin['location']}" if origin['location'] else ""))
    sheet = f"{prod_lines}{cd_line}{origin_line}"
    cust_msg = (f"Dear {cust['name']}, your VETMECH order {order_no} has been RECEIVED.\n\n{sheet}\n\n"
                f"Our team will confirm shortly. Thank you!")
    await send_whatsapp(db, cust.get("whatsapp", cust["mobile"]), cust_msg, kind="order_received")
    if cust.get("email"):
        subj, ebody = await email_for(db, "order_received", {"name": cust["name"], "order": order_no, "items": sheet})
        await send_email(db, cust["email"], subj, ebody, kind="order_received")

    settings = await db.settings.find_one({"id": "whatsapp"}, {"_id": 0}) or {}
    admin_numbers = settings.get("admin_numbers", [])
    admin_msg = (f"NEW ORDER {order_no}\nCustomer: {cust['name']} ({cust.get('company_name','')})\n"
                 f"Products: {len(lines)}\nOrdered Qty: {total_qty}\nFree Qty: {total_free}\nStatus: NEW"
                 + ("\n⚠ CASH DISCOUNT BILL (4%) REQUESTED" if body.cash_discount else "")
                 + f"\nOrigin: {origin['device']}/{origin['browser']}, IP {origin['ip']}"
                 + (f", {origin['location']}" if origin['location'] else ""))
    for num in admin_numbers:
        await send_whatsapp(db, num, admin_msg, kind="admin_new_order")
    await send_email(db, "admin", f"New Order {order_no}", admin_msg, kind="new_order")

    order.pop("_id", None)
    return order


@router.get("/orders/mine")
async def my_orders(customer=Depends(get_current_customer)):
    orders = await db.orders.find({"customer_id": customer["id"]}, {"_id": 0}).sort("created_at", -1).to_list(200)
    return orders


@router.get("/orders/last")
async def last_order(customer=Depends(get_current_customer)):
    order = await db.orders.find_one({"customer_id": customer["id"]}, {"_id": 0}, sort=[("created_at", -1)])
    return order or {}


@router.get("/orders/{oid}")
async def get_order(oid: str, customer=Depends(get_current_customer)):
    order = await db.orders.find_one({"id": oid, "customer_id": customer["id"]}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    return order


@router.post("/orders/{oid}/reorder")
async def reorder(oid: str, customer=Depends(get_current_customer)):
    order = await db.orders.find_one({"id": oid, "customer_id": customer["id"]}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    items = [{"variant_id": l["variant_id"], "qty": l["qty"]} for l in order.get("items", [])]
    lines = await resolve_cart(items, customer)
    available = [line for line in lines if line["stock_status"] != "out_of_stock"]
    if not available:
        raise HTTPException(409, "No packs from this order are currently available")
    return {"items": available, "skipped": len(lines)-len(available)}


# =============== ADMIN ORDERS ===============
@router.get("/admin/orders")
async def admin_orders(status: Optional[str] = None, q: Optional[str] = None,
                       customer_category: Optional[str] = None,
                       date_from: Optional[str] = None, date_to: Optional[str] = None,
                       page: int = 1, limit: int = 20, admin=Depends(require_module("orders"))):
    query = {}
    if status:
        query["status"] = status
    if customer_category:
        query["customer_category"] = customer_category
    if q:
        import re as _re
        rx = {"$regex": _re.escape(q), "$options": "i"}
        query["$or"] = [{"order_number": rx}, {"customer_name": rx}, {"customer_mobile": rx}]
    if date_from or date_to:
        rng = {}
        if date_from:
            rng["$gte"] = date_from
        if date_to:
            rng["$lte"] = date_to + "T23:59:59"
        query["created_at"] = rng
    return await paginate(db.orders, query, page, limit)


def dispatch_version(order):
    # Transport changes and invoice replacements invalidate the dispatch editor.
    state = [order.get("dispatch"), (order.get("invoice") or {}).get("id")]
    return hashlib.sha256(json.dumps(state, sort_keys=True, default=str).encode()).hexdigest()


@router.get("/admin/orders/{oid}")
async def admin_order(oid: str, admin=Depends(require_module("orders"))):
    order = await db.orders.find_one({"id": oid}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Not found")
    return {**order, "dispatch_version": dispatch_version(order)}


@router.get("/admin/orders/{oid}/prev-pricing")
async def order_prev_pricing(oid: str, admin=Depends(require_module("orders"))):
    """Customer's previously-confirmed rate/offer per variant in this order (avoids pricing mismatch)."""
    order = await db.orders.find_one({"id": oid}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Not found")
    cid = order.get("customer_id")
    prices = {}
    if cid:
        vids = [l.get("variant_id") for l in order.get("items", [])]
        docs = await db.customer_prices.find({"customer_id": cid, "variant_id": {"$in": vids}, "active": True}, {"_id": 0}).to_list(500)
        for d in docs:
            prices[d["variant_id"]] = {"rate": d.get("rate"), "offer": d.get("offer"),
                                       "source": d.get("source"), "qty": d.get("qty")}
    return {"customer_id": cid, "prices": prices}


@router.get("/admin/order-products")
async def order_products(admin=Depends(require_module("orders"))):
    fields = {"_id": 0, "id": 1, "name": 1, "variants.id": 1, "variants.pack_size": 1, "variants.unit": 1}
    return {"items": await db.products.find({"deleted_at": {"$exists": False}}, fields).sort("name", 1).to_list(None)}


@router.get("/admin/order-customers")
async def order_customers(q: str = Query(min_length=2, max_length=100), admin=Depends(require_module("orders"))):
    rx = {"$regex": re.escape(q.strip()), "$options": "i"}
    query = {"status": {"$ne": "deleted"}, "$or": [{k: rx} for k in ("mobile", "normalized_mobile", "name", "company_name")]}
    fields = {k: 1 for k in ("id", "name", "mobile", "company_name", "category", "address", "default_address", "district", "state", "pincode")}
    return {"items": await db.customers.find(query, {**fields, "_id": 0}).limit(20).to_list(20)}


@router.post("/admin/orders")
async def admin_create_order(body: dict = Body(...), admin=Depends(require_module("orders"))):
    if body.get("status") == "closed":
        raise HTTPException(400, "Create the order first, then close it with invoice details")
    cust = None
    if body.get("customer_id"):
        cust = await db.customers.find_one({"id": body["customer_id"]}, {"_id": 0})
        if not cust or cust.get("status") == "deleted":
            raise HTTPException(404, "Selected customer is unavailable")
    elif body.get("mobile"):
        mobile = normalize_mobile(body["mobile"])
        if len(mobile) != 10:
            raise HTTPException(400, "Enter a valid mobile number")
        cust = await db.customers.find_one({"$or": [{"normalized_mobile": mobile}, {"mobile": mobile}]})
        if cust and cust.get("status") == "deleted":
            raise HTTPException(409, "This customer is deleted")
    if not cust:
        cust = {
            "id": new_id(), "prefix": body.get("prefix", "Mr."), "name": body.get("name", "Customer"),
            "mobile": body.get("mobile", ""), "whatsapp": body.get("whatsapp") or body.get("mobile", ""),
            "company_name": body.get("company_name", ""), "category": body.get("category", "other"),
            "addresses": [], "default_address": body.get("address"), "active": True, "created_at": now_iso(),
        }
        if body.get("save_customer", True):
            await db.customers.insert_one(dict(cust)); cust.pop("_id", None)
    lines = await resolve_cart(body.get("items", []), cust)
    if not lines:
        raise HTTPException(status_code=400, detail="Add at least one product")
    order_no = await next_order_number(db)
    total_qty = sum(l["qty"] for l in lines)
    total_free = sum(l["free_qty"] for l in lines)
    addr = body.get("address") or cust.get("default_address") or {}
    order = {
        "id": new_id(), "order_number": order_no, "customer_id": cust["id"], "customer_name": cust["name"],
        "customer_mobile": cust["mobile"], "customer_whatsapp": cust.get("whatsapp", cust["mobile"]),
        "company_name": cust.get("company_name", ""), "customer_category": cust.get("category", "other"),
        "address": addr, "items": lines, "total_qty": total_qty, "total_free": total_free,
        "total_dispatch": total_qty + total_free, "status": body.get("status", "new"),
        "notes": body.get("notes", ""), "internal_notes": body.get("internal_notes", ""),
        "activity": [], "created_at": now_iso(), "updated_at": now_iso(),
    }
    add_order_activity(order, f"Order created by admin ({len(lines)} products, qty {total_qty})", admin["name"])
    await db.orders.insert_one(dict(order))
    await log_audit(db, admin, "create", "order", order["id"], {"number": order_no})
    order.pop("_id", None)
    return order


@router.delete("/admin/orders/{oid}")
async def delete_order(oid: str, admin=Depends(require_module("orders"))):
    raise HTTPException(409, "Order numbers are permanent. Cancel the order instead.")


@router.post("/admin/orders/{oid}/cancel")
async def cancel_order(oid: str, admin=Depends(require_module("orders"))):
    order = await db.orders.find_one({"id": oid}, {"_id": 0})
    if not order:
        raise HTTPException(404, "Order not found")
    if order["status"] == "cancelled":
        return {"status": "cancelled"}
    now = now_iso()
    update = {"$set": {"status": "cancelled", "updated_at": now},
              "$push": {"activity": {"id": new_id(), "at": now, "actor": admin["name"], "text": "Order cancelled; original order number retained"}}}
    if order.get("invoice"):
        update["$push"]["voided_invoices"] = {**order["invoice"], "status": "voided", "reason": "Order cancelled", "voided_at": now, "voided_by": admin["id"]}
        update["$unset"] = {"invoice": "", "invoice_key": "", "closed_at": ""}
    result = await db.orders.update_one({"id": oid, "updated_at":order.get("updated_at")}, update)
    if not result.matched_count:
        raise HTTPException(409, "Order changed; refresh before cancelling")
    await log_audit(db, admin, "cancel", "order", oid)
    return {"status": "cancelled"}


@router.patch("/admin/orders/{oid}/status")
async def update_status(oid: str, body: dict = Body(...), admin=Depends(require_module("orders"))):
    order = await db.orders.find_one({"id": oid})
    if not order:
        raise HTTPException(status_code=404, detail="Not found")
    new_status = body.get("status")
    if order["status"] == "cancelled":
        raise HTTPException(409, "Cancelled orders cannot change status")
    if new_status not in STATUS_LABELS:
        raise HTTPException(status_code=400, detail="Invalid status")
    if new_status == "closed":
        raise HTTPException(400, "Use Close order with an invoice number, date and amount")
    if order.get("invoice", {}).get("status") == "posted" and new_status != "delivered":
        raise HTTPException(409, "Void the posted invoice before changing this order's status")
    add_order_activity(order, f"Status changed {STATUS_LABELS.get(order['status'])} → {STATUS_LABELS[new_status]}", admin["name"])
    set_fields = {"status": new_status, "updated_at": now_iso(), "activity": order["activity"]}
    if new_status == "delivered":
        set_fields["delivered_at"] = now_iso()
    changed = await db.orders.update_one({"id": oid, "updated_at": order.get("updated_at"), "status": order["status"]}, {"$set": set_fields})
    if not changed.matched_count:
        raise HTTPException(409, "This order was invoiced; refresh it before changing status")
    # WhatsApp status notification — uses editable Message Templates
    order["status"] = new_status
    tmpls = await get_templates()
    key = STATUS_TEMPLATE_KEY.get(new_status)
    if key and key in tmpls:
        msg = render_template(tmpls[key]["body"], order)
    else:
        msg = f"Update: Your VETMECH order {order['order_number']} is now {STATUS_LABELS[new_status].upper()}."
    await send_whatsapp(db, order.get("customer_whatsapp", order["customer_mobile"]), msg, kind=f"status_{new_status}")
    cust = await db.customers.find_one({"id": order.get("customer_id")}, {"_id": 0, "email": 1})
    if cust and cust.get("email"):
        subj, ebody = await email_for(db, "order_status", {"name": order.get("customer_name", ""), "order": order["order_number"], "status_message": msg})
        await send_email(db, cust["email"], subj, ebody, kind=f"status_{new_status}")
    await log_audit(db, admin, "status_change", "order", oid, {"status": new_status})
    return await db.orders.find_one({"id": oid}, {"_id": 0})


async def build_priced_lines(items, customer):
    """Like resolve_cart but honors per-line admin overrides (rate / free_qty / offer)."""
    settings = await get_pricing_settings(db)
    lines = []
    for it in items:
        vid = it.get("variant_id")
        qty = int(it.get("qty", 0))
        if qty <= 0:
            continue
        product = await db.products.find_one({"variants.id": vid}, {"_id": 0})
        if not product:
            continue
        variant = next((v for v in product.get("variants", []) if v["id"] == vid), None)
        if not variant:
            continue
        override = it.get("rate")
        customer_offer = None
        if override not in (None, ""):
            unit_price = float(override)
            offer = it.get("offer") or None
            free_qty = int(it.get("free_qty") or 0)
            scheme_label = None
            if offer and offer.get("buy_quantity") and offer.get("free_quantity"):
                b, f = int(offer["buy_quantity"]), int(offer["free_quantity"])
                free_qty = qty * f // b if qty >= b > 0 and f > 0 else 0
                scheme_label = f"{b}+{f}" if free_qty else None
                customer_offer = {"scheme_type": "free_qty", "buy_quantity": b, "free_quantity": f, "name": scheme_label}
            elif offer and offer.get("special_price"):
                mq = int(offer.get("min_quantity") or qty)
                if qty < mq:
                    raise HTTPException(400, "Quantity below the selected direct rate minimum")
                free_qty = 0
                unit_price = float(offer["special_price"])
                scheme_label = f"{mq} @ ₹{unit_price}"
                customer_offer = {"scheme_type": "special_price", "min_quantity": mq, "special_price": unit_price, "name": scheme_label}
            elif free_qty:
                scheme_label = f"+{free_qty} free"
            price_source = offer_source = "manual_admin"
        else:
            pl = await price_line(db, product, variant, qty, customer, settings)
            unit_price, free_qty, scheme_label = pl["unit_price"], pl["free_qty"], pl["scheme_label"]
            price_source, offer_source = pl["price_source"], pl["offer_source"]
        lines.append({
            "product_id": product["id"], "product_name": product["name"], "brand_name": product.get("brand_name", ""),
            "image": product.get("image", ""), "slug": product.get("slug"), "variant_id": vid,
            "pack_size": variant.get("pack_size", ""), "unit": variant.get("unit", ""),
            "units_per_case": variant.get("units_per_case") or 0, "sku": variant.get("sku", ""),
            "mrp": variant.get("mrp"), "selling_price": variant.get("selling_price"),
            "unit_price": unit_price, "price_source": price_source, "offer_source": offer_source,
            "gst_percent": variant.get("gst_percent", 0), "gst_inclusive": variant.get("gst_inclusive", True),
            "stock_status": "out_of_stock" if bool(it.get("out_of_stock")) else variant.get("stock_status", "in_stock"),
            "out_of_stock": bool(it.get("out_of_stock")), "qty": qty,
            "scheme_id": None, "scheme_label": scheme_label, "free_qty": free_qty, "dispatch_qty": 0 if it.get("out_of_stock") else qty + free_qty,
            "_customer_offer": customer_offer,
        })
    return lines


async def apply_last_confirmed(customer_id, lines, admin):
    """Save the confirmed order rate/offer as the customer's negotiated (last-confirmed) pricing."""
    for l in lines:
        doc = {"rate": l["unit_price"], "offer": l.get("_customer_offer"), "source": "last_confirmed",
               "qty": int(l.get("qty") or 0), "active": True, "updated_at": now_iso()}
        existing = await db.customer_prices.find_one({"customer_id": customer_id, "variant_id": l["variant_id"]}, {"_id": 0})
        if existing:
            doc["protected"] = existing.get("protected", False)
            await db.customer_prices.update_one({"customer_id": customer_id, "variant_id": l["variant_id"]}, {"$set": doc})
        else:
            doc.update({"id": new_id(), "protected": False, "customer_id": customer_id,
                        "product_id": l["product_id"], "variant_id": l["variant_id"], "created_at": now_iso()})
            await db.customer_prices.insert_one(doc)
        await db.pricing_audit.insert_one({
            "id": new_id(), "kind": "last_confirmed", "at": now_iso(), "by": admin.get("name", "Admin"),
            "customer_id": customer_id, "product_id": l["product_id"], "product_name": l["product_name"],
            "variant_id": l["variant_id"], "new_rate": l["unit_price"], "source": "order_confirm"})


@router.get("/admin/orders/{oid}/offers")
async def order_offers(oid: str, admin=Depends(require_module("orders"))):
    """Available configured offers per line variant for the order's customer category."""
    from helpers import applicable_schemes
    from pricing_engine import scheme_desc
    order = await db.orders.find_one({"id": oid}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    ct = order.get("customer_category") or "other"
    out = {}
    for l in order.get("items", []):
        vid = l.get("variant_id")
        if not vid or vid in out:
            continue
        schemes = await applicable_schemes(db, vid, l.get("product_id"), ct)
        out[vid] = [scheme_desc(s) for s in schemes]
    return out


@router.put("/admin/orders/{oid}")
async def edit_order(oid: str, body: dict = Body(...), admin=Depends(require_module("orders"))):
    order = await db.orders.find_one({"id": oid})
    if not order:
        raise HTTPException(status_code=404, detail="Not found")
    if order["status"] == "cancelled":
        raise HTTPException(409, "Cancelled orders cannot be edited")
    if "items" in body and order.get("invoice", {}).get("status") == "posted":
        raise HTTPException(409, "Void the posted invoice before changing order items or pricing")
    updates = {"updated_at": now_iso()}
    if "items" in body:
        cust = await db.customers.find_one({"id": order.get("customer_id")}, {"_id": 0})
        requested_vids = [it.get("variant_id") for it in body["items"] if int(it.get("qty", 0)) > 0]
        lines = await build_priced_lines(body["items"], cust)
        if not lines:
            raise HTTPException(400, "At least one order item is required")
        resolved_vids = {l["variant_id"] for l in lines}
        missing = [v for v in requested_vids if v not in resolved_vids]
        if requested_vids and missing:
            raise HTTPException(status_code=400, detail=f"{len(missing)} item(s) could not be found in the catalog (they may have been changed or removed). Order was not modified.")
        if body.get("update_customer_pricing") and order.get("customer_id"):
            await apply_last_confirmed(order["customer_id"], lines, admin)
            add_order_activity(order, "Updated customer's negotiated pricing from this order", admin["name"])
        for l in lines:
            l.pop("_customer_offer", None)
        updates["items"] = lines
        updates["total_qty"] = sum(l["qty"] for l in lines)
        updates["total_free"] = sum(l["free_qty"] for l in lines)
        updates["total_dispatch"] = sum(line["dispatch_qty"] for line in lines)
        updates["pending_items"] = prepare_pending_items(order, lines)
        add_order_activity(order, "Admin edited order items & pricing", admin["name"])
    if "address" in body:
        updates["address"] = body["address"]
        add_order_activity(order, "Admin changed delivery address", admin["name"])
    if "internal_notes" in body:
        updates["internal_notes"] = body["internal_notes"]
    updates["activity"] = order["activity"]
    query = {"id": oid}
    if "items" in body:
        query["invoice.status"] = {"$ne": "posted"}
        query["updated_at"] = order.get("updated_at")
    changed = await db.orders.update_one(query, {"$set": updates})
    if not changed.matched_count:
        raise HTTPException(409, "This order was invoiced; refresh it before changing items")
    await log_audit(db, admin, "edit", "order", oid)
    saved = await db.orders.find_one({"id": oid}, {"_id": 0})
    if "items" in body and body.get("notify_out_of_stock"):
        from routers.pending_routes import send_out_of_stock_notice
        saved["stock_notice_result"] = await send_out_of_stock_notice(saved)
    return saved



# =============== REVIEW REMINDER CRON ===============
async def _run_review_reminders():
    import os
    from datetime import datetime, timezone, timedelta
    cutoff = (datetime.now(timezone.utc) - timedelta(days=3)).isoformat()
    base = os.environ.get("APP_BASE_URL") or os.environ.get("SITE_URL") or ""
    orders = await db.orders.find({"status": {"$in": ["delivered", "closed"]}, "review_reminder_sent": {"$ne": True}}, {"_id": 0}).to_list(500)
    from crm_contacts import crm_suppression, outreach_blocked
    suppression = await crm_suppression(db)
    for o in orders:
        if o.get("sample_data") or outreach_blocked(o, suppression):
            continue
        da = o.get("delivered_at") or o.get("updated_at") or ""
        if da and da > cutoff:
            continue
        name = o.get("customer_name", "")
        first = (o.get("items") or [{}])[0]
        slug = first.get("slug")
        link = (f"{base}/products/{slug}" if slug else base).strip()
        msg = (f"Dear {name}, thank you for your recent VETMECH order {o.get('order_number','')}! "
               f"We'd love your feedback — please rate the products you received"
               + (f": {link}" if link else ".")).strip()
        await send_whatsapp(db, o.get("customer_whatsapp") or o.get("customer_mobile"), msg, kind="review_reminder")
        cust = await db.customers.find_one({"id": o.get("customer_id")}, {"_id": 0, "email": 1})
        if cust and cust.get("email"):
            await send_email(db, cust["email"], "How was your VETMECH order?", msg, kind="review_reminder")
        await db.orders.update_one({"id": o["id"]}, {"$set": {"review_reminder_sent": True}})


@router.post("/cron/review-reminders")
async def cron_review_reminders(background: BackgroundTasks, authorization: str = Header(None)):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    import os, hmac
    secret = os.environ.get("WEBHOOK_CRON_SECRET", "")
    token = (authorization or "").replace("Bearer ", "").strip()
    if not secret or not hmac.compare_digest(token, secret):
        raise HTTPException(status_code=401, detail="Unauthorized")
    background.add_task(_run_review_reminders)
    return {"accepted": True}


# =============== TRANSPORT MASTER ===============
@router.get("/admin/transports")
async def list_transports(admin=Depends(require_module("orders"))):
    return {"items": await db.transports.find({}, {"_id": 0}).sort("name", 1).to_list(500)}


@router.post("/admin/transports")
async def create_transport(body: dict = Body(...), admin=Depends(require_module("orders"))):
    doc = {"id": new_id(), "name": body.get("name", "").strip(), "contact": body.get("contact", ""),
           "address": body.get("address", ""), "active": body.get("active", True), "created_at": now_iso()}
    if not doc["name"]:
        raise HTTPException(400, "Transport name required")
    await db.transports.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@router.put("/admin/transports/{tid}")
async def update_transport(tid: str, body: dict = Body(...), admin=Depends(require_module("orders"))):
    body.pop("id", None); body.pop("_id", None)
    await db.transports.update_one({"id": tid}, {"$set": body})
    return await db.transports.find_one({"id": tid}, {"_id": 0})


@router.delete("/admin/transports/{tid}")
async def delete_transport(tid: str, admin=Depends(require_module("orders"))):
    await db.transports.delete_one({"id": tid})
    return {"deleted": True}


# =============== MESSAGE TEMPLATES ===============
DEFAULT_TEMPLATES = {
    "order_received": {"label": "Order Received", "body": "Dear {name}, your VETMECH order {order} has been RECEIVED. Our team will confirm shortly. Thank you!"},
    "order_confirmed": {"label": "Order Confirmed", "body": "Dear {name}, your VETMECH order {order} is CONFIRMED and being processed."},
    "order_processing": {"label": "Order Processing", "body": "Dear {name}, your VETMECH order {order} is now being PROCESSED and will be dispatched soon."},
    "order_dispatched": {"label": "Order Dispatched", "body": "Dear {name}, your VETMECH order {order} has been DISPATCHED via {transport} ({cases} case(s), LR {lr}, freight {freight}). Thank you!"},
    "order_delivered": {"label": "Order Delivered", "body": "Dear {name}, your VETMECH order {order} has been DELIVERED. Thank you for choosing VETMECH!"},
    "order_items_out_of_stock": {"label": "Items Out of Stock", "body": "Dear {name}, regarding your VETMECH order {order}, the following items are currently OUT OF STOCK:\n{items}\nWe will notify you once they are available. The other items in your order will be processed."},
    "order_items_back_in_stock": {"label": "Items Back in Stock", "body": "Dear {name}, the following items missed from your previous VETMECH order(s) {order} are now IN STOCK:\n{items}\nYou can add them again at your next checkout. Thank you!"},
    "ticket_created": {"label": "Support Ticket Created", "body": "Dear {name}, your VETMECH support request {ticket} ({title}) has been registered. Our team will get back to you shortly."},
    "ticket_status": {"label": "Support Ticket Status", "body": "Update on your VETMECH support request {ticket}: status is now {status}."},
}
TEMPLATE_PLACEHOLDERS = ["{name}", "{order}", "{transport}", "{cases}", "{lr}", "{freight}", "{items}", "{ticket}", "{status}", "{title}"]


async def get_templates():
    doc = await db.settings.find_one({"id": "message_templates"}, {"_id": 0}) or {}
    tmpls = doc.get("templates", {})
    merged = {k: {**v, **tmpls.get(k, {})} for k, v in DEFAULT_TEMPLATES.items()}
    legacy = {
        "order_items_out_of_stock": "Dear {name}, regarding your VETMECH order {order}, the following item(s) are currently OUT OF STOCK: {items}. We will update you once they are available. The rest of your order will be processed.",
        "order_items_back_in_stock": "Good news {name}! The following item(s) from your VETMECH order {order} are now BACK IN STOCK: {items}. We are processing them for dispatch. Thank you for your patience!",
    }
    for key, old_body in legacy.items():
        if merged[key]["body"] == old_body:
            merged[key]["body"] = DEFAULT_TEMPLATES[key]["body"]
    return merged


def render_template(body: str, order: dict) -> str:
    d = order.get("dispatch", {}) or {}
    ctx = {
        "name": order.get("customer_name", ""),
        "order": order.get("order_number", ""),
        "transport": d.get("transport", ""),
        "cases": d.get("cases", ""),
        "lr": d.get("lr_number", ""),
        "freight": ("Paid" if d.get("freight") == "paid" else "To Pay"),
    }
    out = body
    for k, v in ctx.items():
        out = out.replace("{" + k + "}", str(v))
    return out


@router.get("/admin/message-templates")
async def list_templates(admin=Depends(require_module("orders"))):
    return {"templates": await get_templates(), "placeholders": TEMPLATE_PLACEHOLDERS}


@router.put("/admin/message-templates")
async def save_templates(body: dict = Body(...), admin=Depends(require_module("orders"))):
    incoming = body.get("templates", {})
    clean = {}
    for k in DEFAULT_TEMPLATES:
        if k in incoming and isinstance(incoming[k], dict):
            clean[k] = {"label": DEFAULT_TEMPLATES[k]["label"], "body": incoming[k].get("body", DEFAULT_TEMPLATES[k]["body"])}
    await db.settings.update_one({"id": "message_templates"}, {"$set": {"id": "message_templates", "templates": clean, "updated_at": now_iso()}}, upsert=True)
    await log_audit(db, admin, "update", "message_templates", "message_templates")
    return {"templates": await get_templates(), "placeholders": TEMPLATE_PLACEHOLDERS}


# =============== DISPATCH REGISTER ===============
@router.get("/admin/dispatches")
async def dispatch_register(transport: Optional[str] = None, freight: Optional[str] = None,
                            date_from: Optional[str] = None, date_to: Optional[str] = None,
                            q: Optional[str] = None, admin=Depends(require_module("orders"))):
    query = {"dispatch": {"$exists": True, "$ne": None}}
    if transport:
        query["dispatch.transport"] = transport
    if freight:
        query["dispatch.freight"] = freight
    if date_from or date_to:
        rng = {}
        if date_from:
            rng["$gte"] = date_from
        if date_to:
            rng["$lte"] = date_to
        query["dispatch.dispatch_date"] = rng
    if q:
        import re as _re
        rx = {"$regex": _re.escape(q), "$options": "i"}
        query["$or"] = [{"order_number": rx}, {"customer_name": rx}, {"dispatch.lr_number": rx}, {"dispatch.invoice_number": rx}]
    fields = {k: 1 for k in ("id", "order_number", "customer_name", "company_name", "customer_mobile", "address", "dispatch", "total_dispatch", "status")}
    orders = db.orders.find(query, {**fields, "_id": 0}).sort("dispatch.dispatched_at", -1)
    rows = []
    async for o in orders:
        d = o.get("dispatch", {})
        rows.append({
            "id": o["id"], "order_number": o.get("order_number"), "customer_name": o.get("customer_name"),
            "company_name": o.get("company_name", ""), "customer_mobile": o.get("customer_mobile"),
            "city": (o.get("address") or {}).get("district", ""), "state": (o.get("address") or {}).get("state", ""),
            "cases": d.get("cases"), "transport": d.get("transport"), "freight": d.get("freight"),
            "freight_amount": d.get("freight_amount"), "lr_number": d.get("lr_number"), "invoice_number": d.get("invoice_number", ""),
            "invoice_value": d.get("invoice_value"), "invoice_date": d.get("invoice_date", ""),
            "dispatch_date": d.get("dispatch_date"),
            "dispatched_by": d.get("dispatched_by"), "total_dispatch": o.get("total_dispatch"),
            "status": o.get("status"),
        })
    transports = [t["name"] for t in await db.transports.find({}, {"_id": 0, "name": 1}).to_list(500)]
    return {"items": rows, "count": len(rows), "transports": transports}


# =============== DISPATCH ===============
@router.post("/admin/orders/{oid}/dispatch")
async def dispatch_order(oid: str, body: dict = Body(...), admin=Depends(require_module("orders"))):
    order = await db.orders.find_one({"id": oid})
    if not order:
        raise HTTPException(404, "Not found")
    if order["status"] == "cancelled" or (order.get("invoice") and not body):
        raise HTTPException(409, "Cannot apply this dispatch update")
    if "expected_dispatch_version" in body:
        if body["expected_dispatch_version"] != dispatch_version(order):
            raise HTTPException(409, "Dispatch or invoice details changed. Reload the latest details before saving.")
    elif body.get("expected_updated_at") and body["expected_updated_at"] != order.get("updated_at"):
        raise HTTPException(409, "Order changed. Refresh before editing dispatch.")
    current = order.get("invoice") or {}
    cases = body.get("cases")
    transport = (body.get("transport") or "").strip()
    lr = (body.get("lr_number") or "").strip()
    already = order.get("status") == "dispatched" or bool(order.get("dispatch"))
    if not re.fullmatch(r"[1-9][0-9]{0,5}", str(cases or "")):
        raise HTTPException(400, "Number of cases is required")
    if not transport:
        raise HTTPException(400, "Transport is required")
    prev = order.get("dispatch") or {}
    mode = body.get("freight", prev.get("freight", "to_pay"))
    if mode not in ("paid", "to_pay"):
        raise HTTPException(400, "Choose Paid or To Pay")
    amount = body.get("freight_amount", prev.get("freight_amount"))
    if amount not in (None, ""):
        if not re.fullmatch(r"[0-9]{1,9}(?:\.[0-9]{1,2})?", str(amount)):
            raise HTTPException(400, "Enter a non-negative freight amount with up to two decimals")
        amount = format(Decimal(str(amount)), ".2f")
    else:
        amount = None
    dispatch = {
        "cases": int(cases), "transport": transport,
        "freight": mode, "freight_amount": amount, "lr_number": lr,
        "invoice_number": (body.get("invoice_number") or prev.get("invoice_number") or "").strip(),
        "invoice_value": body.get("invoice_value") if body.get("invoice_value") not in (None, "") else prev.get("invoice_value"),
        "invoice_date": body.get("invoice_date") or prev.get("invoice_date") or "",
        "dispatch_date": body.get("dispatch_date") or prev.get("dispatch_date") or now_iso()[:10],
        "remarks": body.get("remarks", prev.get("remarks", "")),
        "dispatched_by": prev.get("dispatched_by") or admin.get("name", "Admin"),
        "dispatched_at": prev.get("dispatched_at") or now_iso(),
    }
    if already:
        activity = add_order_activity(order, f"Updated dispatch details · LR {lr or '—'} · Invoice {dispatch['invoice_number'] or '—'}", admin["name"])
    else:
        activity = add_order_activity(order, f"Dispatched via {transport} · {dispatch['cases']} case(s) · LR {lr or '—'} · Freight {dispatch['freight']}", admin["name"])
    changes = {"status": order["status"] if order["status"] in ("closed", "delivered") else "dispatched",
               "dispatch": dispatch, "updated_at": now_iso()}
    update = {"$set": changes, "$push": {"activity": activity}}
    if current and not (prev.get("invoice_number") or body.get("invoice_number")):
        dispatch.update(invoice_number=current["invoice_number"], invoice_date=current["invoice_date"],
                        invoice_value=current["amount_paise"] / 100)
    if dispatch["invoice_number"] or dispatch["invoice_value"] not in ("", None):
        try:
            bill = CloseBody(invoice_number=dispatch["invoice_number"], invoice_date=dispatch["invoice_date"], amount=dispatch["invoice_value"])
        except ValidationError:
            raise HTTPException(400, "Enter the invoice number, date and a positive value with up to two decimals")
        values = {"invoice_number": bill.invoice_number, "invoice_date": check_date(bill.invoice_date), "amount_paise": paise(bill.amount)}
        if any(current.get(k) != v for k, v in values.items()):
            year = bill.invoice_date.year - (bill.invoice_date.month < 4)
            changes["invoice_key"] = f"{year}:{bill.invoice_number.casefold()}"
            changes["invoice"] = {**values, "id": new_id(), "status": "posted", "created_at": now_iso(), "created_by": admin["id"]}
            if current:
                update["$push"]["voided_invoices"] = {**current, "status": "voided", "reason": "Corrected in dispatch", "voided_at": now_iso(), "voided_by": admin["id"]}
    try:
        changed = await db.orders.update_one({"id": oid, "dispatch": order.get("dispatch"), "invoice.id": current.get("id"), "status": order["status"]}, update)
    except DuplicateKeyError:
        raise HTTPException(409, "Invoice number already used in this financial year")
    if not changed.matched_count:
        raise HTTPException(409, "Order changed; refresh before saving dispatch")
    await log_audit(db, admin, "dispatch", "order", oid, {"transport": transport, "lr": lr})
    if body.get("notify"):
        cust = await db.customers.find_one({"id": order.get("customer_id")}, {"_id": 0})
        order["dispatch"] = dispatch
        tmpls = await get_templates()
        msg = body.get("message") or render_template(tmpls["order_dispatched"]["body"], order)
        if cust:
            await send_whatsapp(db, cust.get("whatsapp") or cust.get("mobile"), msg, kind="order_dispatched")
    return await db.orders.find_one({"id": oid}, {"_id": 0})
