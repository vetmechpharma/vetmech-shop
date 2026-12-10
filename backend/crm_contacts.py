"""CRM contact fields and registration matching (independent of account approval)."""
import re

CATEGORIES = ("Doctor", "Clinic", "Medical", "LI", "Farmer", "Distributor", "Others")
GRADES = ("Bulk Buyer", "New", "Bargainer", "High Priority Customer")
LEGACY_CATEGORIES = {
    "Veterinary Clinic": "Clinic", "Hospital": "Clinic", "Dairy Farm": "Farmer",
    "Distributor": "Distributor", "Retailer": "Medical", "Dealer": "Others",
    "Individual": "Others", "Other": "Others",
}
CONTACT_FIELDS = (
    "prefix", "contact_name", "job", "company_name", "category", "phone", "alt_phone",
    "location", "district", "state", "lead_grade", "email", "address", "notes", "customer_type",
)


def phone_key(value):
    """Accept Indian national numbers, +91/91 and trunk-zero formats only."""
    digits = re.sub(r"[^0-9]", "", str(value or ""))
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits if len(digits) == 10 and digits[0] in "6789" else ""


def contact_phones(contact):
    return {key for value in (contact.get("phone"), contact.get("alt_phone")) if (key := phone_key(value))}


def registered_phones(customer):
    return {key for value in (customer.get("mobile"), customer.get("normalized_mobile")) if (key := phone_key(value))}


def contact_view(contact, registered):
    result = dict(contact)
    result["category"] = contact.get("category") or LEGACY_CATEGORIES.get(contact.get("customer_type"), "Others")
    result["lead_grade"] = contact.get("lead_grade") or "New"
    result["contact_status"] = "Customer" if contact_phones(contact) & registered else "Lead"
    return result


def contact_payload(body, existing=None):
    existing = existing or {}
    data = {key: str(body[key] or "").strip() for key in CONTACT_FIELDS if key in body}
    merged = {**existing, **data}
    if not merged.get("contact_name"):
        raise ValueError("Name is required")
    for field, label in (("phone", "Phone number"), ("alt_phone", "Additional phone number")):
        value = merged.get(field)
        if (field == "phone" or value) and (existing.get(field) != value or not existing):
            key = phone_key(value)
            if not key:
                raise ValueError(label + " must be a valid Indian mobile number")
            data[field] = key
    if not existing or "category" in data:
        category = merged.get("category") or LEGACY_CATEGORIES.get(merged.get("customer_type"), "Others")
        if category not in CATEGORIES:
            raise ValueError("Invalid category")
        data["category"] = category
    if not existing or "lead_grade" in data:
        grade = merged.get("lead_grade") or "New"
        if grade not in GRADES:
            raise ValueError("Invalid lead grade")
        data["lead_grade"] = grade
    return data
