from fastapi import FastAPI, APIRouter, UploadFile, File, Depends, HTTPException
from fastapi.responses import Response, PlainTextResponse
from dotenv import load_dotenv
from pathlib import Path
import os

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

from starlette.middleware.cors import CORSMiddleware
import logging
import base64
import uuid
import io
import json
import zipfile
from datetime import datetime, timezone
from PIL import Image

from starlette.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from product_watermark import PHOTO_EXTENSIONS, product_photo_query, public_copy
from db import db
from config import demo_enabled
from backup import export_database, export_uploads, backup_stats as database_backup_stats
from security import get_current_admin, require_module
from seed_data import run_seed
from seed_tickets import run_seed_tickets
from routers import auth_routes, catalog, orders, cms, admin_routes, tickets, quotations, pricing, seo, ledger, pending_routes
from routers import business
from routers import recovery, relationships, customer_360, wpp_bridge, marketing_drafts
from pending_items import backfill_pending_items
from company_profile import remove_sample_company_address, install_company_contacts

logging.basicConfig(level=logging.INFO,
                    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger("vetmech")

app = FastAPI(title="VETMECH Pharmaceuticals API")

UPLOAD_DIR = Path(os.environ.get("UPLOAD_DIR", str(ROOT_DIR / "uploads")))
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


@app.get("/api/")
async def root():
    return {"message": "VETMECH Pharmaceuticals API", "status": "ok"}


@app.get("/api/health")
async def health():
    try:
        await db.command("ping")
    except Exception:
        raise HTTPException(status_code=503, detail="Database unavailable")
    return {"status": "ok", "database": "ok"}


# --- File upload (images auto-converted to compressed WebP) stored on disk ---
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}


@app.post("/api/admin/upload")
async def upload_file(file: UploadFile = File(...), square: bool = False, admin=Depends(get_current_admin)):
    ext = os.path.splitext(file.filename or "")[1].lower()
    allowed = IMAGE_EXTS | {".pdf", ".svg", ".doc", ".docx", ".xls", ".xlsx"}
    if ext not in allowed:
        raise HTTPException(status_code=400, detail="File type not allowed")
    data = await file.read()
    if len(data) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File too large (max 15MB)")

    if ext in IMAGE_EXTS:
        # Convert + compress to WebP for faster loading. Original bytes are never stored.
        try:
            img = Image.open(io.BytesIO(data))
            if img.mode in ("P", "LA"):
                img = img.convert("RGBA")
            elif img.mode == "CMYK":
                img = img.convert("RGB")
            if square:
                # Pad to a uniform square canvas so all product images share identical dimensions
                size = min(max(img.width, img.height), 1200)
                canvas = Image.new("RGBA", (size, size), (255, 255, 255, 255))
                scale = min(size / img.width, size / img.height)
                nw, nh = int(img.width * scale), int(img.height * scale)
                resized = img.convert("RGBA").resize((nw, nh))
                canvas.paste(resized, ((size - nw) // 2, (size - nh) // 2), resized)
                img = canvas.convert("RGB")
            else:
                max_w = 1600
                if img.width > max_w:
                    ratio = max_w / img.width
                    img = img.resize((max_w, int(img.height * ratio)))
            name = f"{uuid.uuid4().hex}.webp"
            out = io.BytesIO()
            img.save(out, format="WEBP", quality=80, method=4)
            (UPLOAD_DIR / name).write_bytes(out.getvalue())
            return {"url": f"/api/uploads/{name}"}
        except Exception as e:
            logger.warning(f"Image WebP conversion failed, saving raw: {e}")
            pass  # fall back to raw save
    name = f"{uuid.uuid4().hex}{ext}"
    (UPLOAD_DIR / name).write_bytes(data)
    return {"url": f"/api/uploads/{name}"}


@app.post("/api/careers/upload-resume")
async def upload_resume(file: UploadFile = File(...)):
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in {".pdf", ".doc", ".docx"}:
        raise HTTPException(status_code=400, detail="Only PDF or DOC/DOCX files are allowed")
    data = await file.read()
    if len(data) > 2 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File too large (max 2MB)")
    name = f"resume_{uuid.uuid4().hex}{ext}"
    (UPLOAD_DIR / name).write_bytes(data)
    return {"url": f"/api/uploads/{name}", "filename": file.filename}


# --- Backups (Super Admin only) ---
@app.get("/api/admin/backup/database")
async def backup_database(admin=Depends(require_module("*"))):
    content = await export_database(db)
    ts = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    return Response(content=content, media_type="application/json",
                    headers={"Content-Disposition": f"attachment; filename=vetmech-db-{ts}.json",
                             "Cache-Control": "no-store"})


@app.get("/api/admin/backup/images")
async def backup_images(admin=Depends(require_module("*"))):
    ts = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    return Response(content=export_uploads(UPLOAD_DIR), media_type="application/zip",
                    headers={"Content-Disposition": f"attachment; filename=vetmech-images-{ts}.zip",
                             "Cache-Control": "no-store"})


@app.get("/api/admin/backup/stats")
async def backup_stats(admin=Depends(require_module("*"))):
    result = await database_backup_stats(db)
    img_count = sum(1 for f in UPLOAD_DIR.iterdir() if f.is_file())
    img_size = sum(f.stat().st_size for f in UPLOAD_DIR.iterdir() if f.is_file())
    return {**result,
            "image_count": img_count, "image_size_mb": round(img_size / 1024 / 1024, 2)}


CONTENT_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
                 ".webp": "image/webp", ".gif": "image/gif", ".pdf": "application/pdf",
                 ".svg": "image/svg+xml", ".doc": "application/msword",
                 ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}


@app.get("/api/uploads/{name}")
async def serve_upload(name: str):
    path = UPLOAD_DIR / name
    if name.startswith(".") or not path.is_file() or ".." in name:
        raise HTTPException(status_code=404, detail="Not found")
    ext = os.path.splitext(name)[1].lower()
    if ext in PHOTO_EXTENSIONS and await db.products.find_one(product_photo_query(name, _site_base()), {"_id": 1}):
        marked = await run_in_threadpool(public_copy, path)
        return FileResponse(marked, media_type="image/webp", headers={"Cache-Control": "no-cache"})
    return Response(content=path.read_bytes(),
                    media_type=CONTENT_TYPES.get(ext, "application/octet-stream"))


def _site_base():
    return os.environ.get("SITE_URL", "").rstrip("/")


def _xml_escape(s):
    return (str(s or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace('"', "&quot;").replace("'", "&apos;"))


async def _sitemap_urls():
    """(loc_path, lastmod, changefreq, priority) tuples for every indexable public URL."""
    urls = [
        ("/", None, "daily", "1.0"),
        ("/products", None, "daily", "0.9"),
        ("/about", None, "monthly", "0.6"),
        ("/quality", None, "monthly", "0.5"),
        ("/infrastructure", None, "monthly", "0.5"),
        ("/calculators", None, "monthly", "0.6"),
        ("/calculators/pet/dose-calculator", None, "monthly", "0.6"),
        ("/calculators/pet/fluid-calculator", None, "monthly", "0.6"),
        ("/calculators/pet/advanced-fluid-calculator", None, "monthly", "0.6"),
        ("/research", None, "monthly", "0.5"),
        ("/news", None, "weekly", "0.6"),
        ("/gallery", None, "monthly", "0.4"),
        ("/careers", None, "monthly", "0.4"),
        ("/contact", None, "monthly", "0.5"),
    ]
    pages = await db.pages.find({}, {"_id": 0, "slug": 1, "seo": 1}).to_list(1000)
    hidden_pages = {page.get("slug") for page in pages if not seo.indexable(page)}
    urls = [entry for entry in urls if entry[0].lstrip("/") not in hidden_pages]
    cats = await db.categories.find({"active": True}, {"_id": 0, "slug": 1, "updated_at": 1, "seo": 1}).to_list(1000)
    urls += [(f"/categories/{c['slug']}", c.get("updated_at"), "weekly", "0.7") for c in cats if c.get("slug") and seo.indexable(c)]
    news = await db.news.find({"active": True}, {"_id": 0, "slug": 1, "updated_at": 1, "publish_date": 1, "seo": 1}).to_list(2000)
    urls += [(f"/news/{n['slug']}", n.get("updated_at") or n.get("publish_date"), "monthly", "0.5") for n in news if n.get("slug") and seo.indexable(n)]
    return urls


@app.get("/sitemap.xml", include_in_schema=False)
@app.get("/api/sitemap.xml")
async def sitemap():
    base = _site_base()

    parts = []
    for path, lastmod, cf, pr in await _sitemap_urls():
        lm = f"<lastmod>{_xml_escape(str(lastmod)[:10])}</lastmod>" if lastmod else ""
        parts.append(f"<url><loc>{_xml_escape(base + path)}</loc>{lm}<changefreq>{cf}</changefreq><priority>{pr}</priority></url>")
    # Associate each catalog image with its canonical product landing page.
    prods = await db.products.find({"active": True}, {"_id": 0, "slug": 1, "image": 1, "images": 1, "variants.images": 1, "updated_at": 1, "created_at": 1, "seo": 1}).to_list(5000)
    for p in prods:
        if not p.get("slug") or not seo.indexable(p):
            continue
        lastmod = p.get("updated_at") or p.get("created_at")
        lm = f"<lastmod>{_xml_escape(str(lastmod)[:10])}</lastmod>" if lastmod else ""
        candidates = [p.get("image"), *(p.get("images") or [])]
        for variant in p.get("variants") or []:
            candidates.extend(variant.get("images") or [])
        imgs = list(dict.fromkeys(seo.media_abs(i.strip()) for i in candidates
                                 if isinstance(i, str) and i.strip().startswith(("/", "https://", "http://"))))
        itags = "".join(f"<image:image><image:loc>{_xml_escape(i)}</image:loc></image:image>"
                        for i in imgs if i)
        parts.append(f"<url><loc>{_xml_escape(base + '/products/' + p['slug'])}</loc>{lm}<changefreq>weekly</changefreq><priority>0.8</priority>{itags}</url>")
    xml = ('<?xml version="1.0" encoding="UTF-8"?>'
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" '
           'xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">' + "".join(parts) + "</urlset>")
    return Response(content=xml, media_type="application/xml")


@app.get("/robots.txt", include_in_schema=False)
@app.get("/api/robots.txt")
async def robots():
    base = _site_base()
    lines = [
        "User-agent: *",
        "Allow: /",
        "Disallow: /admin",
        "Disallow: /account",
        "Disallow: /cart",
        "Disallow: /checkout",
        "Disallow: /order-confirmed",
        "Disallow: /api/admin",
        "Allow: /api/uploads",
        "",
        f"Sitemap: {base}/sitemap.xml",
    ]
    return PlainTextResponse("\n".join(lines) + "\n")


app.include_router(auth_routes.router)
app.include_router(catalog.router)
app.include_router(orders.router)
app.include_router(cms.router)
app.include_router(admin_routes.router)
app.include_router(business.router)
app.include_router(tickets.router)
app.include_router(quotations.router)
app.include_router(pricing.router)
app.include_router(seo.router)
app.include_router(ledger.router)
app.include_router(pending_routes.router)
app.include_router(customer_360.router)
app.include_router(recovery.router)
app.include_router(relationships.router)
app.include_router(wpp_bridge.router)
app.include_router(marketing_drafts.router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=[origin.strip() for origin in os.environ.get(
        "CORS_ORIGINS", os.environ.get("SITE_URL", "http://localhost:3000")
    ).split(",") if origin.strip()],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup():
    await db.admin_users.create_index("email", unique=True)
    await db.customers.create_index("mobile")
    await db.customers.create_index("normalized_mobile")
    await db.enquiries.create_index("crm_contact_id")
    await db.shop_visits.create_index("expires_at", expireAfterSeconds=0)
    await db.shop_visits.create_index("month")
    await db.orders.create_index("created_at")
    await db.public_chat_limits.create_index("expires_at", expireAfterSeconds=0)
    await db.password_resets.create_index("expires_at", expireAfterSeconds=0)
    await db.relationships.create_index("due")
    await db.registration_limits.create_index("expires_at", expireAfterSeconds=0)
    await db.registration_locks.create_index("expires_at", expireAfterSeconds=0)
    await db.crm_whatsapp_messages.create_index([("contact_id", 1), ("created_at", -1)])
    await db.crm_whatsapp_messages.create_index([("unread", 1), ("direction", 1), ("created_at", -1)])
    await db.login_attempts.create_index("identifier")
    await db.products.create_index("slug")
    for field in ("image", "images", "variants.images", "seo.og_image"):
        await db.products.create_index(field, sparse=True)
    await db.categories.create_index("slug")
    await db.orders.create_index("order_number")
    await db.orders.create_index("invoice_key", unique=True, sparse=True)
    await db.orders.create_index("customer_id")
    await db.orders.create_index("pending_items.variant_id")
    await db.orders.create_index("pending_reorders.pending_id")
    await db.ledger_entries.create_index([("customer_id", 1), ("transaction_date", 1)])
    await db.ledger_entries.create_index([("entry_type", 1), ("status", 1)])
    await run_seed(db)
    if demo_enabled():
        await run_seed_tickets(db)
    from catalog_taxonomy import ensure_animal_categories
    await ensure_animal_categories(db)
    await migrate_customers(db)
    await backfill_pending_items(db)
    await remove_sample_company_address(db)
    await install_company_contacts(db)
    await pricing.ensure_settings()


async def migrate_customers(db):
    """Grandfather existing customers as active/approved and backfill normalized_mobile."""
    from helpers import normalize_mobile
    async for c in db.customers.find({"$or": [{"status": {"$exists": False}}, {"normalized_mobile": {"$exists": False}}]},
                                     {"_id": 0, "id": 1, "mobile": 1, "status": 1}):
        upd = {}
        if not c.get("status"):
            upd["status"] = "active"
        upd["normalized_mobile"] = normalize_mobile(c.get("mobile", ""))
        await db.customers.update_one({"id": c["id"]}, {"$set": upd})
    logger.info("VETMECH backend ready")


@app.on_event("shutdown")
async def shutdown():
    from db import client
    client.close()
