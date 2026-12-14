"""Public contact enquiry ingestion. Never modify existing CRM identity or account data."""
import re
from uuid import uuid5, NAMESPACE_URL
from pymongo.errors import DuplicateKeyError
from crm_contacts import phone_key, contact_phones, canonical_category, registered_contact, registered_phones

CONTACT_FORM_TAG = "Contact Form Enquiry"
WHATSAPP_CHAT_TAG = "WhatsApp Chat Enquiry"


def enquiry_fields(body):
    limits = {"name": 160, "mobile": 40, "email": 254, "subject": 250,
              "message": 5000, "state": 100, "district": 100, "location": 150}
    data = {}
    for field, limit in limits.items():
        value = body.get(field) or ""
        if not isinstance(value, str) or len(value) > limit:
            raise ValueError("Invalid " + field)
        data[field] = value.strip()
    if not data["name"] or not data["message"]:
        raise ValueError("Name and message are required")
    mobile = phone_key(data["mobile"])
    if not mobile:
        raise ValueError("Enter a valid Indian mobile number")
    data["mobile"] = mobile
    data["subject"] = " ".join(data["subject"].split()) or "General enquiry"
    if data["district"] and not data["state"]:
        raise ValueError("Select a state before entering a district")
    return data


async def link_enquiry_contact(db, enquiry, tag=CONTACT_FORM_TAG):
    mobile = enquiry["mobile"]
    # Look for national, +91 and trunk-zero numbers with optional formatting.
    pattern = r"^\D*(?:(?:9\D*1|0)\D*)?" + r"\D*".join(mobile) + r"\D*$"
    query = {"$or": [{"phone": {"$regex": pattern}}, {"alt_phone": {"$regex": pattern}}]}
    matches = []
    async for row in db.crm_customers.find(query, {"_id": 1, "id": 1, "phone": 1, "alt_phone": 1}):
        if row.get("id") and mobile in contact_phones(row):
            matches.append(row)
    if matches:
        # Prefer a primary-number match, then a stable existing ID. Never merge contacts.
        matched = min(matches, key=lambda row: (phone_key(row.get("phone")) != mobile, str(row["id"])))
        await db.crm_customers.update_one({"_id": matched["_id"]}, {"$addToSet": {"tags": tag}})
        return matched["id"]
    # Keep the existing virtual registered-contact ID so earlier chats remain accessible.
    if tag == WHATSAPP_CHAT_TAG:
        accounts = []
        account_query = {"status": {"$ne": "deleted"}, "$or": [{"mobile": {"$regex": pattern}}, {"normalized_mobile": {"$regex": pattern}}]}
        async for account in db.customers.find(account_query, {"_id": 0, "id": 1, "name": 1, "mobile": 1, "normalized_mobile": 1, "email": 1, "prefix": 1, "category": 1, "state": 1, "district": 1, "location": 1, "address": 1, "default_address": 1, "company_name": 1, "created_at": 1}):
            if account.get("id") and mobile in registered_phones(account):
                accounts.append(account)
        if len(accounts) > 1:
            raise ValueError("Please contact our team to confirm your mobile number")
        if accounts:
            doc = registered_contact(accounts[0])
            doc.pop("virtual_contact", None)
            cid = doc["id"]
            try:
                await db.crm_customers.update_one({"_id": cid}, {"$setOnInsert": doc, "$addToSet": {"tags": tag}}, upsert=True)
            except DuplicateKeyError:
                await db.crm_customers.update_one({"_id": cid}, {"$addToSet": {"tags": tag}})
            return cid
    # Deterministic Mongo _id makes simultaneous first submissions for one mobile converge.
    cid = str(uuid5(NAMESPACE_URL, "vetmech-crm-contact-form:" + mobile))
    doc = {"id": cid, "contact_name": enquiry["name"], "phone": mobile,
           "email": enquiry["email"], "state": enquiry["state"], "district": enquiry["district"],
           "location": enquiry["location"], "company_name": "", "alt_phone": "",
           "address": "", "notes": "", "customer_type": "Other", "category": enquiry.get("category") or "Others",
           "lead_grade": "New", "source": "whatsapp_chat" if tag == WHATSAPP_CHAT_TAG else "contact_form", "created_at": enquiry["created_at"]}
    try:
        await db.crm_customers.update_one({"_id": cid}, {"$setOnInsert": doc, "$addToSet": {"tags": tag}}, upsert=True)
    except DuplicateKeyError:
        await db.crm_customers.update_one({"_id": cid}, {"$addToSet": {"tags": tag}})
    return cid


def whatsapp_chat_fields(body):
    fields = enquiry_fields({**body, "message": "Website visitor requested a WhatsApp chat",
                             "subject": WHATSAPP_CHAT_TAG})
    category = canonical_category(body.get("category"))
    if not category:
        raise ValueError("Select a valid category")
    if not fields["state"] or not fields["district"]:
        raise ValueError("Select state and district")
    if fields["email"] and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", fields["email"]):
        raise ValueError("Enter a valid email address")
    fields["category"] = category
    return fields
