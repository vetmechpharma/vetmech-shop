import pytest
from security import create_token

OWNER = {"Authorization": "Bearer " + create_token("owner", "admin")}
LIMITED = {"Authorization": "Bearer " + create_token("limited", "admin")}


@pytest.mark.asyncio
async def test_crm_includes_registered_and_leads_with_stable_totals(client, database):
    await database.admin_users.insert_many([{"id": "owner", "name": "Owner", "role": "super_admin", "active": True},
                                           {"id": "limited", "role": "support_user", "active": True}])
    await database.customers.insert_many([
        {"id": "a", "name": "Registered only", "mobile": "9876543210", "state": "Tamil Nadu", "district": "Tiruppur", "password_hash": "SECRET"},
        {"id": "b", "name": "Existing match", "mobile": "8765432109", "state": "Kerala", "district": "Palakkad"},
        {"id": "deleted", "name": "Deleted", "mobile": "7654321098", "status": "deleted"},
    ])
    await database.crm_customers.insert_many([
        {"id": "c", "contact_name": "Existing CRM", "phone": "+91 87654 32109", "company_name": "", "lead_grade": "Bulk Buyer"},
        {"id": "lead", "contact_name": "Lead", "phone": "9000000000", "company_name": ""},
    ])
    await database.orders.insert_one({"id": "o", "customer_id": "b", "status": "closed", "created_at": "2020-01-01"})
    def get(params=None, headers=OWNER):
        response = client.get("/api/crm/customers", params=params or {}, headers=headers)
        assert response.status_code == 200, response.text
        return response.json()
    data = get()
    assert data["total"] == 3 and data["counts"]["Customer"] == 2 and data["counts"]["Lead"] == 1
    assert data["counts"]["never"] == 1
    assert "SECRET" not in str(data)
    assert await database.crm_customers.count_documents({}) == 2
    assert get({"order_mode": "never"})["total"] == 1
    assert get({"order_mode": "never"})["counts"] == data["counts"]
    assert get({"contact_status": "Lead"})["total"] == 1
    assert get({"state": "Kerala"})["items"][0]["id"] == "c"
    assert get(headers=LIMITED)["total"] == 2
    virtual = next(x for x in data["items"] if x["contact_name"] == "Registered only")
    assert virtual["registered_customer_id"] == "a" and virtual["order_count"] == 0
    detail = client.get("/api/crm/customers/" + virtual["id"], headers=OWNER)
    assert detail.status_code == 200 and detail.json()["order_count"] == 0
    saved = client.post("/api/crm/customers/" + virtual["id"] + "/followups", headers=OWNER,
                        json={"action": "schedule", "next_followup_date": "2026-12-10"})
    assert saved.status_code == 200, saved.text
    assert await database.crm_customers.count_documents({}) == 3
    assert get()["total"] == 3
    assert get({"as_of": "2026-12-10", "followup": "today"})["total"] == 1
    locations = client.get("/api/crm/customers/locations", headers=OWNER).json()
    assert {"tamil nadu", "kerala"} <= {x["value"] for x in locations["states"]}


@pytest.mark.asyncio
async def test_registered_email_fallback_in_list_profile_and_search(client, database):
    await database.admin_users.insert_many([
        {"id":"owner","role":"super_admin","active":True},
        {"id":"limited","role":"support_user","active":True},
    ])
    await database.customers.insert_many([
        {"id":"a","name":"A","mobile":"9876543210","email":"registered@example.test"},
        {"id":"b","name":"B","mobile":"8765432109","email":"account-b@example.test"},
        {"id":"c","name":"C","mobile":"7654321098","email":"account-c@example.test"},
        {"id":"d","name":"D","mobile":"9000000001","email":"virtual@example.test"},
    ])
    await database.crm_customers.insert_many([
        {"id":"missing","phone":"+91 98765 43210","contact_name":"Existing","email":"  "},
        {"id":"explicit","phone":"8765432109","contact_name":"Explicit","email":"crm@example.test"},
        {"id":"ambiguous","phone":"7654321098","alt_phone":"8765432109","contact_name":"Ambiguous"},
        {"id":"lead","phone":"9000000002","contact_name":"Lead","email":"lead@example.test"},
    ])
    def rows(headers=OWNER, **params):
        r=client.get("/api/crm/customers",headers=headers,params=params)
        assert r.status_code==200,r.text
        return {c["id"]:c for c in r.json()["items"]}
    result=rows()
    assert result["missing"]["email"]=="registered@example.test"
    assert result["explicit"]["email"]=="crm@example.test"
    assert not result["ambiguous"].get("email")
    assert result["registered:d"]["email"]=="virtual@example.test"
    assert result["lead"]["email"]=="lead@example.test"
    assert set(rows(q="registered@example.test"))=={"missing"}
    detail=client.get("/api/crm/customers/missing",headers=OWNER)
    assert detail.status_code==200,detail.text
    assert detail.json()["email"]=="registered@example.test"
    assert not rows(headers=LIMITED)["missing"]["email"].strip()
    assert (await database.crm_customers.find_one({"id":"missing"}))["email"]=="  "
    await database.customers.update_one({"id":"a"},{"$set":{"email":"updated@example.test"}})
    assert rows()["missing"]["email"]=="updated@example.test"
