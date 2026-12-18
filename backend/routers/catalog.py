import re
from catalog_taxonomy import category_parent_ids, normalize_parents, normalize_assignments, assignment_query
from fastapi import APIRouter, HTTPException, Depends, Query, Body
from typing import Optional

from db import db, paginate
from security import get_current_admin, require_module, optional_customer
from helpers import new_id, now_iso, log_audit, applicable_schemes, compute_scheme

router = APIRouter(prefix="/api", tags=["catalog"])
RELATED_PRODUCT_LIMIT = 4


def slugify(text):
    text = (text or "").lower().strip()
    text = re.sub(r"[^a-z0-9\s-]", "", text)
    text = re.sub(r"[\s-]+", "-", text)
    return text.strip("-") or new_id()[:8]


async def unique_slug(collection, base, exclude_id=None):
    slug = base
    i = 2
    while True:
        q = {"slug": slug}
        if exclude_id:
            q["id"] = {"$ne": exclude_id}
        if not await collection.find_one(q):
            return slug
        slug = f"{base}-{i}"
        i += 1


# =============== CATEGORIES ===============
@router.get("/categories")
async def public_categories():
    cats = await db.categories.find({"active": True, "legacy_main": {"$ne": True}}, {"_id": 0}).sort("order", 1).to_list(500)
    return cats


@router.get("/categories/{slug}")
async def public_category(slug: str):
    cat = await db.categories.find_one({"slug": slug, "active": True}, {"_id": 0})
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found")
    parents = category_parent_ids(cat)
    if parents:
        cat["parents"] = await db.categories.find({"id": {"$in": parents}}, {"_id": 0, "id": 1, "name": 1, "slug": 1}).to_list(20)
        if len(parents) == 1:
            cat["parent"] = next(iter(cat["parents"]), None)
    return cat


@router.get("/admin/categories")
async def admin_categories(admin=Depends(require_module("categories"))):
    return await db.categories.find({}, {"_id": 0}).sort("order", 1).to_list(500)


@router.post("/admin/categories")
async def create_category(body: dict = Body(...), admin=Depends(require_module("categories"))):
    parents = await normalize_parents(db, body)
    if not (body.get("name") or "").strip():
        raise HTTPException(400, "Subcategory name is required")
    doc = {
        "id": new_id(),
        "name": body.get("name", "Untitled"),
        **parents,
        "slug": await unique_slug(db.categories, slugify(body.get("slug") or body.get("name"))),
        "description": body.get("description", ""),
        "image": body.get("image", ""),
        "active": body.get("active", True),
        "order": body.get("order", 0),
        "seo": body.get("seo", {}),
        "is_demo": body.get("is_demo", False),
        "created_at": now_iso(),
    }
    await db.categories.insert_one(dict(doc))
    await log_audit(db, admin, "create", "category", doc["id"], {"name": doc["name"]})
    doc.pop("_id", None)
    return doc


@router.put("/admin/categories/{cid}")
async def update_category(cid: str, body: dict = Body(...), admin=Depends(require_module("categories"))):
    existing = await db.categories.find_one({"id": cid})
    if not existing:
        raise HTTPException(status_code=404, detail="Not found")
    if existing.get("fixed_main"):
        body["legacy_main"] = False
        if any(key in body and body[key] != existing.get(key) for key in ["name", "parent_id", "parent_ids", "slug", "active"]):
            raise HTTPException(400, "The six main animal categories cannot be renamed, moved or disabled")
    else:
        parents = await normalize_parents(db, body, existing)
        removed = set(category_parent_ids(existing)) - set(parents["parent_ids"])
        if removed:
            if await db.categories.find_one({"$or": [{"parent_id": cid}, {"parent_ids": cid}]}):
                raise HTTPException(409, "Reassign child subcategories first")
            for parent in removed:
                if await db.products.find_one(assignment_query(parent, existing)):
                    raise HTTPException(409, "Remove this main category/subcategory combination from assigned products first")
        body.update(parents)
        body["legacy_main"] = False
    body.pop("fixed_main", None)
    body.pop("id", None)
    body.pop("_id", None)
    if body.get("slug"):
        body["slug"] = await unique_slug(db.categories, slugify(body["slug"]), exclude_id=cid)
    await db.categories.update_one({"id": cid}, {"$set": body})
    await log_audit(db, admin, "update", "category", cid)
    return await db.categories.find_one({"id": cid}, {"_id": 0})


@router.delete("/admin/categories/{cid}")
async def delete_category(cid: str, admin=Depends(require_module("categories"))):
    existing = await db.categories.find_one({"id": cid})
    if existing and existing.get("fixed_main"):
        raise HTTPException(400, "Default main categories cannot be deleted")
    if await db.products.find_one({"$or": [{"category_id": cid}, {"category_ids": cid}, {"subcategory_id": cid}, {"subcategory_ids": cid}]}):
        raise HTTPException(409, "Remove this category from assigned products before deleting it")
    if await db.categories.find_one({"$or": [{"parent_id": cid}, {"parent_ids": cid}]}):
        raise HTTPException(409, "Reassign child subcategories before deleting this category")
    await db.categories.delete_one({"id": cid})
    await log_audit(db, admin, "delete", "category", cid)
    return {"deleted": True}


# =============== BRANDS ===============
@router.get("/brands")
async def public_brands():
    return await db.brands.find({"active": True}, {"_id": 0}).sort("name", 1).to_list(500)


@router.get("/admin/brands")
async def admin_brands(admin=Depends(require_module("brands"))):
    return await db.brands.find({}, {"_id": 0}).sort("name", 1).to_list(500)


@router.post("/admin/brands")
async def create_brand(body: dict = Body(...), admin=Depends(require_module("brands"))):
    doc = {"id": new_id(), "name": body.get("name", "Brand"), "logo": body.get("logo", ""),
           "description": body.get("description", ""), "active": body.get("active", True),
           "is_demo": body.get("is_demo", False), "created_at": now_iso()}
    await db.brands.insert_one(dict(doc))
    await log_audit(db, admin, "create", "brand", doc["id"])
    doc.pop("_id", None)
    return doc


@router.put("/admin/brands/{bid}")
async def update_brand(bid: str, body: dict = Body(...), admin=Depends(require_module("brands"))):
    body.pop("id", None); body.pop("_id", None)
    await db.brands.update_one({"id": bid}, {"$set": body})
    await log_audit(db, admin, "update", "brand", bid)
    return await db.brands.find_one({"id": bid}, {"_id": 0})


@router.delete("/admin/brands/{bid}")
async def delete_brand(bid: str, admin=Depends(require_module("brands"))):
    await db.brands.delete_one({"id": bid})
    return {"deleted": True}


# =============== UNITS ===============
@router.get("/units")
async def public_units():
    return await db.units.find({}, {"_id": 0}).sort("name", 1).to_list(200)


@router.post("/admin/units")
async def create_unit(body: dict = Body(...), admin=Depends(require_module("units"))):
    doc = {"id": new_id(), "name": body.get("name"), "created_at": now_iso()}
    await db.units.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@router.delete("/admin/units/{uid}")
async def delete_unit(uid: str, admin=Depends(require_module("units"))):
    await db.units.delete_one({"id": uid})
    return {"deleted": True}


# =============== PRODUCTS ===============
def build_product(body, existing=None):
    base = existing or {}
    variants = body.get("variants", base.get("variants", []))
    for v in variants:
        if not v.get("id"):
            v["id"] = new_id()
    return {
        "name": body.get("name", base.get("name", "Product")),
        "brand_id": body.get("brand_id", base.get("brand_id")),
        "brand_name": body.get("brand_name", base.get("brand_name", "")),
        "product_code": body.get("product_code", base.get("product_code", "")),
        "sku": body.get("sku", base.get("sku", "")),
        "category_id": body.get("category_id", base.get("category_id")),
        "subcategory_id": body.get("subcategory_id", base.get("subcategory_id")),
        "category_ids": body["category_ids"] if "category_ids" in body else base.get("category_ids", [x for x in [body.get("category_id", base.get("category_id"))] if x]),
        "subcategory_ids": body["subcategory_ids"] if "subcategory_ids" in body else base.get("subcategory_ids", [x for x in [body.get("subcategory_id", base.get("subcategory_id"))] if x]),
        **({"category_pairs": body.get("category_pairs", base.get("category_pairs"))} if "category_pairs" in body or "category_pairs" in base else {}),
        "image": body.get("image", base.get("image", "")),
        "images": body.get("images", base.get("images", [])),
        "short_description": body.get("short_description", base.get("short_description", "")),
        "full_description": body.get("full_description", base.get("full_description", "")),
        "composition": body.get("composition", base.get("composition", "")),
        "indications": body.get("indications", base.get("indications", "")),
        "dosage": body.get("dosage", base.get("dosage", "")),
        "benefits": body.get("benefits", base.get("benefits", "")),
        "precautions": body.get("precautions", base.get("precautions", "")),
        "storage": body.get("storage", base.get("storage", "")),
        "additional_info": body.get("additional_info", base.get("additional_info", "")),
        "badges": body.get("badges", base.get("badges", {})),
        "brochure_url": body.get("brochure_url", base.get("brochure_url", "")),
        "visual_aid_url": body.get("visual_aid_url", base.get("visual_aid_url", "")),
        "related_product_ids": body.get("related_product_ids", base.get("related_product_ids", [])),
        "variants": variants,
        "seo": body.get("seo", base.get("seo", {})),
        "active": body.get("active", base.get("active", True)),
        "order": body.get("order", base.get("order", 0)),
    }


async def enrich_products(products, customer=None):
    from pricing_engine import resolve_pricing, pick_offer_schemes, scheme_desc, is_active_customer, get_pricing_settings, _scheme_from_custom
    settings = await get_pricing_settings(db)
    active = is_active_customer(customer)
    for p in products:
        for v in p.get("variants", []):
            pr = await resolve_pricing(db, p, v, customer, settings)
            if pr["custom_offer"]:
                offer_schemes = [_scheme_from_custom(pr["custom_offer"])]
            else:
                ct = pr["category"] if active else None
                schemes = await applicable_schemes(db, v["id"], p["id"], ct)
                offer_schemes = pick_offer_schemes(schemes, ct)
            v["active_schemes"] = [scheme_desc(s) for s in offer_schemes]
            if active and pr["source"] != "public":
                v["your_price"] = pr["rate"]
                v["price_source"] = pr["source"]
                v["is_special"] = True
        # Non-logged-in ("universal") customers: show MRP only — no price, no offers
        if customer is None:
            for v in p.get("variants", []):
                v["active_schemes"] = []
                v["login_required"] = True
                v["selling_price"] = None
    return products


@router.get("/products")
async def public_products(
    q: Optional[str] = None, category: Optional[str] = None, subcategory: Optional[str] = None,
    brand: Optional[str] = None, availability: Optional[str] = None, badge: Optional[str] = None,
    page: int = 1, limit: int = 12, customer=Depends(optional_customer),
):
    query = {"active": True}
    ands = []
    # A shared subcategory must be filtered by an explicit main/subcategory pair.
    # Old single-slug shop links may also refer to a subcategory directly.
    active_category = {"active": {"$ne": False}, "legacy_main": {"$ne": True}}
    async def find_category(value):
        if not value:
            return None
        return await db.categories.find_one({**active_category, "$or": [{"slug": value}, {"id": value}]})
    cat = await find_category(category)
    sc = await find_category(subcategory)
    if (category and not cat) or (subcategory and not sc):
        ands.append({"id": {"$in": []}})
    elif cat and not cat.get("fixed_main") and category_parent_ids(cat):
        if sc:
            ands.append({"id": {"$in": []}})
        else:
            sc, cat = cat, None
    if cat:
        ands.append({"$or": [{"category_id": cat["id"]}, {"category_ids": cat["id"]}]})
    if sc:
        if sc.get("fixed_main") or (cat and cat["id"] not in category_parent_ids(sc)):
            ands.append({"id": {"$in": []}})
        elif cat:
            ands.append(assignment_query(cat["id"], sc))
        else:
            ands.append({"$or": [{"subcategory_id": sc["id"]}, {"subcategory_ids": sc["id"]}]})
    if brand:
        query["brand_id"] = brand
    if badge:
        query[f"badges.{badge}"] = True
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        ands.append({"$or": [{"name": rx}, {"brand_name": rx}, {"product_code": rx},
                             {"sku": rx}, {"composition": rx}]})
    if availability == "out_of_stock":
        ands.append({"$or": [{"badges.out_of_stock": True}, {"variants.stock_status": availability}]})
    elif availability:
        query["badges.out_of_stock"] = {"$ne": True}
        query["variants.stock_status"] = availability
    if ands:
        query["$and"] = ands
    res = await paginate(db.products, query, page, limit, sort_field="order", sort_dir=1)
    res["items"] = await enrich_products(res["items"], customer)
    return res


@router.get("/search")
async def search(q: str = Query(...), limit: int = 8):
    rx = {"$regex": re.escape(q), "$options": "i"}
    query = {"active": True, "$or": [{"name": rx}, {"brand_name": rx}, {"product_code": rx},
                                     {"sku": rx}, {"composition": rx}]}
    items = await db.products.find(query, {"_id": 0}).limit(limit).to_list(limit)
    results = []
    for p in items:
        v0 = (p.get("variants") or [{}])[0]
        results.append({
            "id": p["id"], "name": p["name"], "slug": p.get("slug"),
            "brand_name": p.get("brand_name", ""), "image": p.get("image", ""),
            "pack_size": f"{v0.get('pack_size','')} {v0.get('unit','')}".strip(),
            "stock_status": "out_of_stock" if (p.get("badges") or {}).get("out_of_stock") else v0.get("stock_status", "in_stock"),
        })
    return {"results": results}


@router.get("/products/by-ids")
async def products_by_ids(ids: str = Query(...), customer=Depends(optional_customer)):
    id_list = [i for i in ids.split(",") if i]
    items = await db.products.find({"id": {"$in": id_list}, "active": True}, {"_id": 0}).to_list(100)
    await enrich_products(items, customer)
    ordered = [next((p for p in items if p["id"] == i), None) for i in id_list]
    return [p for p in ordered if p]


@router.get("/products/{slug}")
async def public_product(slug: str, customer=Depends(optional_customer)):
    p = await db.products.find_one({"slug": slug, "active": True}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Product not found")
    await enrich_products([p], customer)
    # Select on each request, so new products participate without saved assignments.
    related = []
    cids = list({*(p.get("category_ids") or []), *([p["category_id"]] if p.get("category_id") else [])})
    if cids:
        related = await db.products.aggregate([
            {"$match": {"$or": [{"category_id": {"$in": cids}}, {"category_ids": {"$in": cids}}],
                        "active": True, "id": {"$ne": p["id"]}}},
            {"$sample": {"size": RELATED_PRODUCT_LIMIT}},
            {"$project": {"_id": 0}},
        ]).to_list(RELATED_PRODUCT_LIMIT)
    remaining = RELATED_PRODUCT_LIMIT - len(related)
    if remaining:
        related.extend(await db.products.aggregate([
            {"$match": {"active": True, "id": {"$nin": [p["id"], *[row["id"] for row in related]]}}},
            {"$sample": {"size": remaining}},
            {"$project": {"_id": 0}},
        ]).to_list(remaining))
    await enrich_products(related, customer)
    p["related"] = related
    # Attach category/subcategory {name, slug} for breadcrumbs + structured data
    if p.get("category_id"):
        p["category"] = await db.categories.find_one({"id": p["category_id"]}, {"_id": 0, "name": 1, "slug": 1})
    if p.get("subcategory_id"):
        p["subcategory"] = await db.categories.find_one({"id": p["subcategory_id"]}, {"_id": 0, "name": 1, "slug": 1})
    _, rc, ravg = await review_aggregate(p["id"], "product")
    p["review_count"] = rc
    p["review_avg"] = ravg
    return p


@router.get("/admin/products")
async def admin_products(q: Optional[str] = None, category: Optional[str] = None,
                         page: int = 1, limit: int = 20, admin=Depends(require_module("products"))):
    query = {"deleted_at": {"$exists": False}}
    filters = []
    if category:
        filters.append({"$or": [{"category_id": category}, {"category_ids": category}]})
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        filters.append({"$or": [{"name": rx}, {"product_code": rx}, {"sku": rx}]})
    if filters:
        query["$and"] = filters
    return await paginate(db.products, query, page, limit, sort_field="order", sort_dir=1)


@router.get("/admin/products/{pid}")
async def admin_product(pid: str, admin=Depends(require_module("products"))):
    p = await db.products.find_one({"id": pid}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Not found")
    return p


@router.post("/admin/products")
async def create_product(body: dict = Body(...), admin=Depends(require_module("products"))):
    body = await normalize_assignments(db, body)
    doc = build_product(body)
    doc["id"] = new_id()
    doc["slug"] = await unique_slug(db.products, slugify(body.get("slug") or doc["name"]))
    doc["is_demo"] = body.get("is_demo", False)
    doc["created_at"] = now_iso()
    await db.products.insert_one(dict(doc))
    await log_audit(db, admin, "create", "product", doc["id"], {"name": doc["name"]})
    doc.pop("_id", None)
    return doc


@router.put("/admin/products/{pid}")
async def update_product(pid: str, body: dict = Body(...), admin=Depends(require_module("products"))):
    existing = await db.products.find_one({"id": pid})
    if not existing:
        raise HTTPException(status_code=404, detail="Not found")
    if existing.get("deleted_at"):
        raise HTTPException(404, "Product has been deleted from the catalogue")
    body = await normalize_assignments(db, body, existing)
    doc = build_product(body, existing)
    if body.get("slug"):
        doc["slug"] = await unique_slug(db.products, slugify(body["slug"]), exclude_id=pid)
    await db.products.update_one({"id": pid}, {"$set": doc})
    await log_audit(db, admin, "update", "product", pid, {"name": doc["name"]})
    return await db.products.find_one({"id": pid}, {"_id": 0})


@router.delete("/admin/products/{pid}")
async def delete_product(pid: str, admin=Depends(require_module("products"))):
    result = await db.products.update_one({"id": pid, "deleted_at": {"$exists": False}}, {"$set": {"active": False, "deleted_at": now_iso(), "deleted_by": admin["id"]}})
    if not result.matched_count:
        raise HTTPException(404, "Product not found or already deleted")
    await log_audit(db, admin, "delete", "product", pid)
    return {"deleted": True}


# =============== SCHEMES ===============
@router.get("/admin/schemes")
async def admin_schemes(admin=Depends(require_module("schemes"))):
    return await db.schemes.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)


@router.post("/admin/schemes")
async def create_scheme(body: dict = Body(...), admin=Depends(require_module("schemes"))):
    doc = {
        "id": new_id(),
        "name": body.get("name", "Scheme"),
        "scheme_type": body.get("scheme_type", "free_qty"),
        "product_id": body.get("product_id"),
        "variant_id": body.get("variant_id"),
        "buy_quantity": body.get("buy_quantity"),
        "free_quantity": body.get("free_quantity"),
        "special_price": body.get("special_price"),
        "min_quantity": body.get("min_quantity"),
        "max_quantity": body.get("max_quantity"),
        "customer_type": body.get("customer_type", "all"),
        "start_date": body.get("start_date"),
        "end_date": body.get("end_date"),
        "active": body.get("active", True),
        "is_demo": body.get("is_demo", False),
        "created_at": now_iso(),
    }
    await db.schemes.insert_one(dict(doc))
    await log_audit(db, admin, "create", "scheme", doc["id"], {"name": doc["name"]})
    doc.pop("_id", None)
    return doc


@router.put("/admin/schemes/{sid}")
async def update_scheme(sid: str, body: dict = Body(...), admin=Depends(require_module("schemes"))):
    body.pop("id", None); body.pop("_id", None)
    await db.schemes.update_one({"id": sid}, {"$set": body})
    await log_audit(db, admin, "update", "scheme", sid)
    return await db.schemes.find_one({"id": sid}, {"_id": 0})


@router.delete("/admin/schemes/{sid}")
async def delete_scheme(sid: str, admin=Depends(require_module("schemes"))):
    await db.schemes.delete_one({"id": sid})
    return {"deleted": True}


# =============== REVIEWS & RATINGS ===============
async def review_aggregate(product_id=None, kind="product"):
    q = {"status": "approved", "kind": kind}
    if product_id:
        q["product_id"] = product_id
    docs = await db.reviews.find(q, {"_id": 0}).sort("created_at", -1).to_list(2000)
    count = len(docs)
    avg = round(sum(d.get("rating", 0) for d in docs) / count, 1) if count else 0
    return docs, count, avg


@router.post("/reviews")
async def create_review(body: dict = Body(...)):
    rating = int(body.get("rating") or 0)
    if rating < 1 or rating > 5:
        raise HTTPException(status_code=400, detail="Please give a rating between 1 and 5 stars")
    if not (body.get("name") or "").strip():
        raise HTTPException(status_code=400, detail="Please enter your name")
    kind = "site" if body.get("kind") == "site" else "product"
    doc = {
        "id": new_id(), "kind": kind,
        "product_id": body.get("product_id") if kind == "product" else None,
        "name": (body.get("name") or "").strip()[:80], "rating": rating,
        "title": (body.get("title") or "").strip()[:120],
        "comment": (body.get("comment") or "").strip()[:1500],
        "designation": (body.get("designation") or "").strip()[:80],
        "status": "pending", "created_at": now_iso(),
    }
    if kind == "product" and doc["product_id"]:
        prod = await db.products.find_one({"id": doc["product_id"]}, {"_id": 0, "name": 1})
        doc["product_name"] = prod.get("name") if prod else ""
    await db.reviews.insert_one(dict(doc))
    return {"submitted": True, "message": "Thank you! Your review will appear once approved."}


@router.post("/admin/reviews")
async def admin_create_review(body: dict = Body(...), admin=Depends(require_module("news"))):
    doc = {
        "id": new_id(), "kind": "site" if body.get("kind") == "site" else "product",
        "product_id": body.get("product_id"),
        "name": (body.get("name") or "").strip()[:80],
        "rating": max(1, min(5, int(body.get("rating") or 5))),
        "title": (body.get("title") or "").strip()[:120],
        "comment": (body.get("comment") or "").strip()[:1500],
        "designation": (body.get("designation") or "").strip()[:80],
        "status": body.get("status", "approved"), "created_at": now_iso(),
    }
    await db.reviews.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@router.get("/reviews")
async def list_reviews(product_id: Optional[str] = None, kind: str = "product"):
    docs, count, avg = await review_aggregate(product_id, kind)
    return {"items": docs, "count": count, "average": avg}


@router.get("/admin/reviews")
async def admin_reviews(status: Optional[str] = None, admin=Depends(require_module("news"))):
    q = {}
    if status:
        q["status"] = status
    return {"items": await db.reviews.find(q, {"_id": 0}).sort("created_at", -1).to_list(3000)}


@router.put("/admin/reviews/{rid}")
async def update_review(rid: str, body: dict = Body(...), admin=Depends(require_module("news"))):
    body.pop("id", None)
    body.pop("_id", None)
    await db.reviews.update_one({"id": rid}, {"$set": body})
    await log_audit(db, admin, "update", "review", rid)
    return await db.reviews.find_one({"id": rid}, {"_id": 0})


@router.delete("/admin/reviews/{rid}")
async def delete_review(rid: str, admin=Depends(require_module("news"))):
    await db.reviews.delete_one({"id": rid})
    return {"deleted": True}
