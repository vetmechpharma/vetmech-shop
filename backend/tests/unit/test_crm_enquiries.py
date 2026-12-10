import pytest

from crm_enquiries import enquiry_fields, CONTACT_FORM_TAG


@pytest.mark.asyncio
async def test_contact_enquiry_creates_crm_and_preserves_history(client, database, monkeypatch):
    from routers import cms
    async def fake_email(*args, **kwargs):
        return True
    monkeypatch.setattr(cms, "send_email", fake_email)
    payload = {"name": "Example", "mobile": "+91 98765 43210", "message": "First enquiry",
               "state": "Tamil Nadu", "district": "Tiruppur", "location": "Town", "subject": "Product"}
    response = client.post("/api/enquiries", json=payload)
    assert response.status_code == 200
    contact = await database.crm_customers.find_one({"phone": "9876543210"})
    assert contact["tags"] == [CONTACT_FORM_TAG]
    assert contact["state"] == "Tamil Nadu" and contact["district"] == "Tiruppur"
    await database.crm_customers.update_one({"id": contact["id"]}, {"$set": {"lead_grade": "Bulk Buyer", "notes": "Staff note"}})
    response = client.post("/api/enquiries", json={**payload, "name": "Another name", "state": "Kerala", "district": "Palakkad", "message": "Second"})
    assert response.status_code == 200
    assert await database.crm_customers.count_documents({}) == 1
    saved = await database.crm_customers.find_one({"id": contact["id"]})
    assert saved["contact_name"] == "Example" and saved["lead_grade"] == "Bulk Buyer" and saved["notes"] == "Staff note"
    assert await database.enquiries.count_documents({"crm_contact_id": contact["id"]}) == 2


@pytest.mark.asyncio
async def test_contact_enquiry_matches_existing_alternate_phone(client, database, monkeypatch):
    from routers import cms
    async def fake_email(*args, **kwargs):
        return True
    monkeypatch.setattr(cms, "send_email", fake_email)
    await database.crm_customers.insert_one({"id": "existing", "phone": "8765432109", "alt_phone": "+91 98765 43210", "contact_name": "Staff name", "source": "manual"})
    response = client.post("/api/enquiries", json={"name": "Website name", "mobile": "9876543210", "message": "Hello"})
    assert response.status_code == 200
    assert await database.crm_customers.count_documents({}) == 1
    c = await database.crm_customers.find_one({"id": "existing"})
    assert c["source"] == "manual" and c["tags"] == [CONTACT_FORM_TAG]
    assert (await database.enquiries.find_one({}))["crm_contact_id"] == "existing"


def test_invalid_enquiry():
    with pytest.raises(ValueError):
        enquiry_fields({"name": "Example", "mobile": "123", "message": "Hi"})
    with pytest.raises(ValueError):
        enquiry_fields({"name": "Example", "mobile": "9876543210", "message": ""})


@pytest.mark.asyncio
async def test_enquiry_email_escapes_visitor_html_and_normalizes_subject(client, database, monkeypatch):
    from routers import cms
    sent = []
    async def fake_email(db, recipient, subject, body, **kwargs):
        sent.append((subject, body))
    monkeypatch.setattr(cms, "send_email", fake_email)
    result = client.post("/api/enquiries", json={"name": "Example", "mobile": "9876543210",
        "subject": "Hello\nWorld", "message": "<script>alert(1)</script>"})
    assert result.status_code == 200
    assert sent[0][0] == "New Enquiry: Hello World"
    assert "&lt;script&gt;" in sent[0][1] and "<script>" not in sent[0][1]
