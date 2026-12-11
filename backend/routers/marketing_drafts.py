"""Marketing draft workspace. No campaign dispatch or account rotation."""
import re
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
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
async def products(q: str = Query("", max_length=100), admin=Depends(require_marketing)):
    query = {"active": True, "deleted_at": {"$exists": False}}
    if q.strip():
        query["name"] = {"$regex": re.escape(q.strip()), "$options": "i"}
    return {"items": await db.products.find(query, {"_id": 0, "id": 1, "name": 1}).sort("name", 1).limit(50).to_list(50)}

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

class Draft(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    text: str = Field(min_length=1, max_length=4000)

@router.get("/templates")
async def templates(admin=Depends(require_marketing)):
    return {"items": await db.marketing_draft_templates.find({}, {"_id": 0}).sort("updated_at", -1).limit(200).to_list(200)}

@router.post("/templates")
async def save_template(body: Draft, admin=Depends(require_marketing)):
    if not body.name.strip() or not body.text.strip():
        raise HTTPException(400, "Template name and message are required")
    row = {"id": new_id(), "name": body.name.strip(), "text": body.text.strip(),
           "updated_at": now_iso(), "created_by": admin["id"]}
    await db.marketing_draft_templates.insert_one(dict(row))
    return row
