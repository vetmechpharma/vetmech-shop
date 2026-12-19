"""CRM contact fields and registration matching (independent of account approval)."""
import re

CATEGORIES = ("Doctor", "Clinic", "Medical", "LI", "Private AI Worker", "Farmer", "Distributor", "Others")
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


def canonical_category(value):
    label = " ".join(str(value or "").split()).casefold()
    return next((category for category in CATEGORIES if category.casefold() == label), None)


def contact_view(contact, registered):
    result = dict(contact)
    category = contact.get("category") or LEGACY_CATEGORIES.get(contact.get("customer_type"), "Others")
    result["category"] = canonical_category(category) or category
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
        category = canonical_category(category)
        if category is None:
            raise ValueError("Invalid category")
        data["category"] = category
    if not existing or "lead_grade" in data:
        grade = merged.get("lead_grade") or "New"
        if grade not in GRADES:
            raise ValueError("Invalid lead grade")
        data["lead_grade"] = grade
    return data


# CRM activity helpers: calendar days are evaluated in India.
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")


def crm_today():
    return datetime.now(IST).date()


def crm_date(value):
    if not value:
        return None
    try:
        if isinstance(value, date) and not isinstance(value, datetime):
            return value
        if isinstance(value, str) and len(value) == 10:
            return date.fromisoformat(value)
        parsed = value if isinstance(value, datetime) else datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return parsed.replace(tzinfo=parsed.tzinfo or timezone.utc).astimezone(IST).date()
    except (ValueError, TypeError):
        return None


def match_account(contact, by_phone):
    """Only link a single unambiguous account, even when two numbers are supplied."""
    matches = {a["id"]: a for p in contact_phones(contact) for a in by_phone.get(p, []) if a.get("id")}
    return (next(iter(matches.values())), False) if len(matches) == 1 else (None, len(matches) > 1)


def order_summary(orders, today):
    valid = [o for o in orders if o.get("status") != "cancelled"]
    dated = [(crm_date(o.get("created_at")), str(o.get("created_at") or ""), o) for o in valid]
    dated = [x for x in dated if x[0] is not None]
    latest = max(dated, key=lambda x: (x[0], x[1])) if dated else None
    return {"order_count": len(valid), "cancelled_orders": len(orders) - len(valid),
            "last_order_at": str(latest[2]["created_at"]) if latest else None,
            "last_order_days": max(0, (today - latest[0]).days) if latest else None,
            "last_order_status": latest[2].get("status") if latest else None}


def followup_state(contact, as_of):
    due = crm_date(contact.get("next_followup_date"))
    if due is None:
        return "none"
    return "overdue" if due < as_of else "today" if due == as_of else "upcoming"


def order_matches(contact, mode, days):
    if not mode:
        return True
    if contact.get("contact_status") != "Customer" or not contact.get("orders_visible"):
        return False
    count, age = contact.get("order_count"), contact.get("last_order_days")
    if mode == "never":
        return count == 0
    if mode == "ordered":
        return bool(count)
    if mode == "inactive":
        return count == 0 or (age is not None and age >= days)
    if mode == "recent":
        return age is not None and age < days
    return False


def location_key(value):
    """Normalize case and whitespace without changing stored contact details."""
    return " ".join(str(value or "").split()).casefold()


def location_matches(contact, state=None, district=None):
    return ((not state or location_key(contact.get("state")) == location_key(state))
            and (not district or location_key(contact.get("district")) == location_key(district)))


def location_options(contacts):
    states, districts = {}, {}
    for contact in contacts:
        state = " ".join(str(contact.get("state") or "").split())
        district = " ".join(str(contact.get("district") or "").split())
        sk, dk = location_key(state), location_key(district)
        if sk:
            states[sk] = min(states.get(sk, state), state)
        if dk:
            key = (sk, dk)
            districts[key] = min(districts.get(key, district), district)
    return {
        "states": [{"value": k, "label": states[k]} for k in sorted(states)],
        "districts": [{"state": sk, "value": dk, "label": districts[(sk, dk)]}
                      for sk, dk in sorted(districts, key=lambda pair: (pair[1], pair[0]))],
    }


REGISTERED_PREFIX = "registered:"
ACCOUNT_CATEGORIES = {"doctor": "Doctor", "clinic": "Clinic", "medical_shop": "Medical",
                      "agency": "Others", "distributor": "Distributor", "farm": "Farmer",
                      "farmer": "Farmer", "li": "LI", "other": "Others"}


def registered_contact(account):
    """CRM-safe projection, never include credentials or other account internals."""
    address = account.get("default_address") or {}
    if not isinstance(address, dict):
        address = {}
    return {
        "id": REGISTERED_PREFIX + str(account["id"]),
        "prefix": account.get("prefix") or "", "contact_name": account.get("name") or "",
        "phone": phone_key(account.get("normalized_mobile")) or phone_key(account.get("mobile")) or str(account.get("mobile") or ""),
        "alt_phone": "", "email": account.get("email") or "", "company_name": account.get("company_name") or "",
        "state": account.get("state") or address.get("state") or "",
        "district": account.get("district") or address.get("district") or "",
        "location": account.get("location") or address.get("city") or "",
        "address": (account.get("address") if isinstance(account.get("address"), str) else "") or address.get("line1") or "",
        "category": ACCOUNT_CATEGORIES.get(str(account.get("category") or "").lower(), "Others"),
        "customer_type": "Other", "lead_grade": "New", "job": "", "notes": "",
        "source": "registered_customer", "created_at": account.get("created_at") or "",
        "virtual_contact": True,
    }


def directory_contacts(stored, accounts, include_registered):
    """Existing CRM rows win; add only unmatched registered accounts for authorized staff."""
    covered = set()
    stored = list(stored)
    primary = {r.get("id"): dict(r) for r in stored if not r.get("merged_into")}
    hidden = set()
    for row in stored:
        target = primary.get(row.get("merged_into"))
        if target and phone_key(row.get("phone")) and phone_key(row["phone"]) == phone_key(target.get("phone")) and target.get("crm_state") not in ("deleted", "inactive"):
            for field in ("state", "district", "location", "company_name", "email"):
                if not target.get(field) and row.get(field):
                    target[field] = row[field]
            hidden.add(row["id"])
    for raw in stored:
        if raw.get("id") in hidden:
            continue
        raw = primary.get(raw.get("id"), raw)
        account, _ = match_account(raw, accounts)
        for number in contact_phones(raw):
            covered.update(a["id"] for a in accounts.get(number, []) if a.get("id"))
        if account and include_registered:
            profile = registered_contact(account)
            raw = {**raw, **{k: profile[k] for k in ("state", "district", "location")
                              if not raw.get(k) and profile.get(k)}}
        yield raw
    if include_registered:
        seen = set()
        for values in accounts.values():
            for account in values:
                cid = account["id"]
                if cid not in covered and cid not in seen:
                    seen.add(cid)
                    yield registered_contact(account)


async def crm_suppression(db):
    numbers, ids = set(), set()
    async for row in db.crm_customers.find({"crm_state": {"$in": ["inactive", "deleted"]}},
                                           {"_id": 0, "id": 1, "phone": 1, "alt_phone": 1}):
        numbers.update(contact_phones(row))
        if row.get("id"):
            ids.add(row["id"])
    return numbers, ids


def outreach_blocked(row, suppression):
    numbers, ids = suppression
    keys = contact_phones(row) | registered_phones(row)
    keys.update(key for value in (row.get("whatsapp"), row.get("customer_phone"),
                                  row.get("customer_mobile"), row.get("customer_whatsapp"))
                if (key := phone_key(value)))
    return bool(keys & numbers or row.get("id") in ids or row.get("customer_id") in ids
                or row.get("crm_state") in {"inactive", "deleted"})
