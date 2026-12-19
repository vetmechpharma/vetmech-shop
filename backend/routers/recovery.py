import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, BackgroundTasks, HTTPException, Request
from pydantic import BaseModel, Field
from db import db
from helpers import send_whatsapp
from security import get_jwt_secret, hash_password, validate_customer_password, resolved_status
from routers.auth_routes import _mobile, _existing_customer

router = APIRouter(prefix="/api/auth/recovery", tags=["customer recovery"])


class Start(BaseModel):
    mobile: str


class Finish(Start):
    code: str = Field(pattern=r"^[0-9]{6}$")
    password: str


def digest(mobile, nonce, code):
    return hmac.new(get_jwt_secret().encode(), f"reset:{mobile}:{nonce}:{code}".encode(), hashlib.sha256).hexdigest()


async def deliver(mobile, nonce, code):
    result = await send_whatsapp(db, mobile, f"VETMECH password reset code: {code}. Expires in 10 minutes. Never share this code.", kind="password_reset")
    if result.get("status") != "sent":
        await db.password_resets.delete_one({"_id": mobile, "nonce": nonce})


@router.post("/request")
async def request_reset(body: Start, request: Request, background_tasks: BackgroundTasks):
    mobile = _mobile(body.mobile)
    now = datetime.now(timezone.utc)
    for key, limit in [(request.client.host if request.client else "unknown", 30), (mobile, 3)]:
        row = await db.registration_limits.find_one_and_update(
            {"_id": f"reset:{key}:{int(now.timestamp()) // 900}"},
            {"$inc": {"count": 1}, "$setOnInsert": {"expires_at": now + timedelta(minutes=30)}},
            upsert=True, return_document=True)
        if row["count"] > limit:
            raise HTTPException(429, "Please wait 15 minutes before trying again.")
    customer = await _existing_customer(mobile)
    if customer and customer.get("mobile_verified_at") and resolved_status(customer) in ("pending", "active"):
        nonce = secrets.token_hex(16)
        code = str(secrets.randbelow(900000) + 100000)
        await db.password_resets.replace_one({"_id": mobile}, {
            "_id": mobile, "cid": customer["id"], "nonce": nonce, "attempts": 0,
            "digest": digest(mobile, nonce, code), "version": customer.get("auth_version", 0),
            "expires_at": now + timedelta(minutes=10)}, upsert=True)
        background_tasks.add_task(deliver, mobile, nonce, code)
    return {"message": "If your mobile was verified, check WhatsApp for a code. Otherwise contact VETMECH for help."}


@router.post("/confirm")
async def confirm_reset(body: Finish):
    mobile = _mobile(body.mobile)
    validate_customer_password(body.password)
    invalid = HTTPException(400, "Invalid or expired code. Request a new code if needed.")
    row = await db.password_resets.find_one_and_update(
        {"_id": mobile, "attempts": {"$lt": 5}, "expires_at": {"$gt": datetime.now(timezone.utc)}},
        {"$inc": {"attempts": 1}})
    if not row or not hmac.compare_digest(row["digest"], digest(mobile, row["nonce"], body.code)):
        raise invalid
    customer = await _existing_customer(mobile)
    if not customer or customer["id"] != row["cid"] or not customer.get("mobile_verified_at") or resolved_status(customer) not in ("pending", "active") or customer.get("auth_version", 0) != row["version"]:
        raise invalid
    if not await db.password_resets.find_one_and_delete({"_id": mobile, "nonce": row["nonce"]}):
        raise invalid
    result = await db.customers.update_one({"id": row["cid"], "mobile": customer["mobile"],
        "mobile_verified_at": customer["mobile_verified_at"], "auth_version": customer.get("auth_version"),
        "status": customer.get("status")}, {"$set": {"password_hash": hash_password(body.password)},
        "$inc": {"auth_version": 1}, "$unset": {"password": ""}})
    if not result.modified_count:
        raise invalid
    await db.login_attempts.delete_one({"identifier": f"pw:{mobile}"})
    return {"success": True}
