import pytest
from security import create_token

OWNER = {"Authorization": "Bearer " + create_token("owner", "admin")}


@pytest.mark.asyncio
async def test_stop_contact_and_delete_keep_history(client, database):
    await database.admin_users.insert_one({"id": "owner", "name": "Owner", "role": "super_admin", "active": True})
    await database.customers.insert_one({"id":"account","name":"Registered","mobile":"9876543210","status":"active"})
    await database.crm_customers.insert_one({"id":"crm","contact_name":"Registered","phone":"+91 98765 43210","company_name":"","next_followup_date":"2026-12-10"})
    await database.tickets.insert_one({"id":"ticket","customer_id":"crm","customer_phone":"9876543210","due_date":"2026-12-10","reminder":"2026-12-10","status":"open"})
    r=client.post("/api/crm/customers/crm/followups",headers=OWNER,json={"action":"contact","method":"Call","outcome":"Not Interested"})
    assert r.status_code==200,r.text
    def get(state="active"):
        r=client.get("/api/crm/customers",headers=OWNER,params={"crm_state":state})
        assert r.status_code==200,r.text
        return r.json()
    assert get()["total"]==0 and get()["counts"]["do_not_contact"]==1
    inactive=get("inactive")["items"][0]
    assert inactive["do_not_contact"] and inactive["next_followup_date"] is None
    assert client.post("/api/crm/customers/crm/followups",headers=OWNER,json={"action":"schedule","next_followup_date":"2026-12-11"}).status_code==409
    assert client.post("/api/tickets/ticket/reply",headers=OWNER,json={"message":"hello"}).status_code==409
    assert (await database.tickets.find_one({"id":"ticket"}))["due_date"] is None
    assert client.get("/api/admin/customers",headers=OWNER).json()["items"][0]["do_not_contact"]
    assert client.delete("/api/crm/customers/crm",headers=OWNER).status_code==200
    assert get()["total"]==0 and get("deleted")["total"]==1
    assert await database.customers.count_documents({"id":"account","status":"active"})==1
    assert await database.tickets.count_documents({"id":"ticket"})==1
