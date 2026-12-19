"""Central pricing resolution engine (user-wise pricing).

Priority (rate): customer-specific (manual / last_confirmed) -> category -> legacy public rate
Priority (offer): customer-specific offer -> category offer -> public offer (no auto-stacking)
Security: only the applicable price for the given customer is ever computed here.
"""
from helpers import applicable_schemes, compute_scheme, offer_minimum
from fastapi import HTTPException


def is_active_customer(c):
    if not c:
        return False
    st = c.get("status") or ("active" if c.get("active", True) else "suspended")
    return st == "active"


async def get_pricing_settings(db):
    return await db.settings.find_one({"id": "pricing_engine"}, {"_id": 0}) or {}


def _scheme_from_custom(offer):
    """Normalize a stored customer-specific offer into a scheme-shaped dict."""
    return {
        "id": "custom", "name": offer.get("name") or "Special Offer",
        "scheme_type": offer.get("scheme_type", "free_qty"),
        "buy_quantity": offer.get("buy_quantity"), "free_quantity": offer.get("free_quantity"),
        "special_price": offer.get("special_price"), "min_quantity": offer.get("min_quantity"),
        "max_quantity": offer.get("max_quantity"), "active": True,
    }


def pick_offer_schemes(schemes, category):
    """Honor category > public priority; never stack."""
    if category:
        cat_specific = [s for s in schemes if s.get("customer_type") and s.get("customer_type") != "all"
                        and s.get("customer_type") == category]
        if cat_specific:
            return cat_specific
    return [s for s in schemes if not s.get("customer_type") or s.get("customer_type") == "all"]


def scheme_desc(s):
    return {"id": s.get("id"), "name": s.get("name"), "type": s.get("scheme_type"),
            "buy": s.get("buy_quantity"), "free": s.get("free_quantity"),
            "special_price": s.get("special_price"), "min": s.get("min_quantity"), "max": s.get("max_quantity")}


async def resolve_pricing(db, product, variant, customer, settings=None, qty=None):
    """Return the applicable base rate + offer descriptor for a customer (or guest).

    `qty` (when provided) enforces quantity-bound negotiated rates: a rate agreed
    for a specific quantity applies ONLY at that exact quantity, never as a
    standing base rate for other quantities.
    """
    settings = settings if settings is not None else await get_pricing_settings(db)
    mrp = variant.get("mrp")
    public = variant.get("selling_price")
    result = {"mrp": mrp, "public_price": public, "rate": public, "source": "public",
              "offer_source": "public", "category": None, "custom_offer": None}

    if not is_active_customer(customer) or not settings.get("enable_customer_pricing", True):
        return result

    cat = customer.get("category")
    result["category"] = cat

    cp = None
    if settings.get("enable_customer_specific_pricing", True):
        cp = await db.customer_prices.find_one(
            {"customer_id": customer["id"], "variant_id": variant["id"], "active": True}, {"_id": 0})
    if cp and cp.get("rate") is not None:
        bound_qty = cp.get("qty")
        # A negotiated (last-confirmed) rate is tied to the exact quantity it was agreed
        # at. Outside that quantity it must fall back to normal category/public pricing.
        if cp.get("source") == "last_confirmed" and bound_qty and qty != bound_qty:
            pass  # not the negotiated quantity -> ignore this rate, fall through below
        else:
            result["rate"] = cp["rate"]
            result["source"] = cp.get("source") or "customer_specific"
            if cp.get("offer"):
                result["custom_offer"] = cp["offer"]
                result["offer_source"] = "customer"
            return result

    if settings.get("enable_category_pricing", True) and cat:
        catp = await db.category_prices.find_one(
            {"variant_id": variant["id"], "category": cat, "active": True}, {"_id": 0})
        if catp and catp.get("rate") is not None:
            result["rate"] = catp["rate"]
            result["source"] = "category"

    return result


def compute_upsell(qty, offer_schemes, current_free, base_rate=None, current_net=None):
    """Suggest the next configured threshold using the same calculation as checkout."""
    for target in sorted({offer_minimum(s) for s in offer_schemes}):
        if target <= qty:
            continue
        sc = compute_scheme(target, offer_schemes, base_rate)
        if sc["scheme_label"] is None:
            continue
        if current_net is not None and sc["net_rate"] is not None and sc["net_rate"] >= current_net:
            continue
        add = target - qty
        if sc["special_price"] is not None:
            message = f"Add {add} more to reach {target} at ₹{float(sc['special_price']):g} per unit"
        elif sc["free_qty"] > current_free:
            message = f"Add {add} more to reach {target} and get {sc['free_qty']} free ({sc['scheme_label']})"
        else:
            continue
        return {"add": add, "target_qty": target, "free_qty": sc["free_qty"],
                "label": sc["scheme_label"], "message": message}
    return None


async def price_line(db, product, variant, qty, customer, settings=None):
    """Full priced line for cart/order: unit price, free qty, offer + source labels + upsell nudges."""
    settings = settings if settings is not None else await get_pricing_settings(db)
    pr = await resolve_pricing(db, product, variant, customer, settings, qty)
    if pr["custom_offer"]:
        offer_schemes = [_scheme_from_custom(pr["custom_offer"])]
        offer_source = "customer"
    else:
        ct = pr["category"] if is_active_customer(customer) else None
        schemes = await applicable_schemes(db, variant["id"], product["id"], ct)
        offer_schemes = pick_offer_schemes(schemes, ct)
        offer_source = "category" if (ct and any(
            s.get("customer_type") == ct for s in offer_schemes)) else "public"
    if pr["rate"] is None:
        offer_schemes = [s for s in offer_schemes if s.get("scheme_type") in ("special_price", "case_price")]
    sc = compute_scheme(qty, offer_schemes, pr["rate"])
    unit_price = sc["special_price"] if sc["special_price"] is not None else pr["rate"]
    if unit_price is None:
        raise HTTPException(status_code=400, detail="A rate has not been assigned for this product. Please contact VETMECH before ordering.")
    free_qty = sc["free_qty"]
    denom = qty + free_qty
    net_rate = round(unit_price * qty / denom, 2) if denom else unit_price
    upsell = compute_upsell(qty, offer_schemes, sc["free_qty"], pr["rate"], net_rate)

    # Case offer nudge: a full case may be cheaper per unit than the current effective rate
    case_suggestion = None
    upc = variant.get("units_per_case") or 0
    case_schemes = [s for s in offer_schemes if s.get("scheme_type") == "case_price" and s.get("special_price") is not None]
    if upc and case_schemes and qty < upc:
        winner = compute_scheme(upc, offer_schemes, pr["rate"])
        cs = next((s for s in case_schemes if s.get("id") == winner["scheme_id"]), None)
        denom = qty + sc["free_qty"]
        eff_now = (unit_price * qty / denom) if denom else unit_price
        if cs and cs["special_price"] < eff_now and (not upsell or upsell["target_qty"] != upc):
            case_suggestion = {"case_qty": upc, "case_price": cs["special_price"],
                               "message": f"Order a full case ({upc}) at ₹{cs['special_price']}/unit for the best rate"}

    return {
        "unit_price": unit_price, "free_qty": sc["free_qty"], "net_rate": net_rate,
        "scheme_id": sc["scheme_id"], "scheme_label": sc["scheme_label"],
        "mrp": pr["mrp"], "public_price": pr["public_price"],
        "price_source": pr["source"], "offer_source": offer_source,
        "upsell": upsell, "case_suggestion": case_suggestion,
    }
