"""Bounded CRM attachments; bytes never appear in chat history responses."""
import base64
import binascii
import re
from fastapi import HTTPException

MAX_BYTES = 5 * 1024 * 1024
MAX_BASE64 = 4 * ((MAX_BYTES + 2) // 3)
TYPES = {
    "application/pdf": (".pdf", lambda b: b.startswith(b"%PDF-")),
    "image/jpeg": (".jpg", lambda b: b.startswith(bytes.fromhex("ffd8ff"))),
    "image/png": (".png", lambda b: b.startswith(bytes.fromhex("89504e470d0a1a0a"))),
    "image/webp": (".webp", lambda b: b[:4] == b"RIFF" and b[8:12] == b"WEBP"),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": (".docx", lambda b: b.startswith(b"PK\x03\x04")),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": (".xlsx", lambda b: b.startswith(b"PK\x03\x04")),
    "video/mp4": (".mp4", lambda b: b[4:8] == b"ftyp"),
}

def parse_attachment(value):
    if not isinstance(value, dict):
        raise HTTPException(400, "Invalid attachment")
    mime, raw, name = value.get("mime"), value.get("base64"), value.get("name")
    if not isinstance(mime, str) or mime not in TYPES:
        raise HTTPException(400, "Unsupported attachment type")
    if not isinstance(raw, str) or not raw or len(raw) > MAX_BASE64:
        raise HTTPException(400, "Attachment must be 5 MB or smaller")
    try:
        data = base64.b64decode(raw, validate=True)
    except (ValueError, binascii.Error):
        raise HTTPException(400, "Invalid attachment encoding")
    suffix, signature = TYPES[mime]
    if not data or len(data) > MAX_BYTES or not signature(data):
        raise HTTPException(400, "Attachment type or size is invalid")
    name = re.sub(r"[^A-Za-z0-9_. -]", "_", str(name or "attachment").split("/")[-1].split("\\")[-1])[:100].strip(" .")
    stem = name.rsplit(".", 1)[0] if "." in name else name
    return {"name": (stem or "attachment") + suffix, "mime": mime, "size": len(data)}, data
