import pytest
from security import create_token

OWNER = {"Authorization":"Bearer "+create_token("owner","admin")}

@pytest.mark.asyncio
async def test_import_rejects_missing_and_invalid_primary_numbers(client,database):
    await database.admin_users.insert_one({"id":"owner","role":"super_admin","name":"Owner","active":True})
    rows=[
        {"contact_name":"Missing","email":"a@example.test","_excel_row":2},
        {"contact_name":"Alternate only","phone":"","alt_phone":"9876543210","_excel_row":4},
        {"contact_name":"Invalid","phone":"123","_excel_row":5},
        {"contact_name":"Letters","phone":"abc9876543210","_excel_row":7},
        {"contact_name":"Valid","phone":"+91 98765 43210","email":"valid@example.test","_excel_row":9},
    ]
    r=client.post("/api/crm/customers/import",headers=OWNER,json={"rows":rows})
    assert r.status_code==200,r.text
    data=r.json()
    assert data["imported"]==1 and data["invalid"]==4
    assert [e["row"] for e in data["errors"]]==[2,4,5,7]
    assert await database.crm_customers.count_documents({})==1
    assert (await database.crm_customers.find_one({}))["phone"]=="9876543210"


@pytest.mark.asyncio
async def test_duplicate_mobile_preview_and_import(client,database):
    await database.admin_users.insert_one({"id":"owner","role":"super_admin","name":"Owner","active":True})
    await database.customers.insert_one({"id":"registered","mobile":"9876543210","status":"active"})
    await database.crm_customers.insert_many([
        {"id":"existing","phone":"8765432109","alt_phone":"7654321098","contact_name":"Existing"},
        {"id":"inactive","phone":"9000000001","crm_state":"inactive","contact_name":"Inactive"},
        {"id":"deleted","phone":"9000000002","crm_state":"deleted","contact_name":"Deleted"},
    ])
    rows=[
        {"contact_name":"Already registered","phone":"+91 98765 43210"},
        {"contact_name":"Same primary","phone":"08765432109"},
        {"contact_name":"Existing alternate","phone":"7654321098"},
        {"contact_name":"Inactive","phone":"9000000001"},
        {"contact_name":"Deleted","phone":"9000000002"},
        {"contact_name":"New","phone":"9000000003","alt_phone":"9000000004"},
        {"contact_name":"Repeated","phone":"+91 90000 00003"},
        {"contact_name":"Repeated alternate","phone":"9000000005","alt_phone":"9000000004"},
    ]
    preview=client.post("/api/crm/customers/import",headers=OWNER,json={"rows":rows,"dry_run":True})
    assert preview.status_code==200,preview.text
    assert preview.json()["imported"]==1 and preview.json()["duplicates"]==7
    assert await database.crm_customers.count_documents({})==3
    saved=client.post("/api/crm/customers/import",headers=OWNER,json={"rows":rows})
    assert saved.status_code==200,saved.text
    assert saved.json()["imported"]==1 and saved.json()["duplicates"]==7
    assert await database.crm_customers.count_documents({})==4
    again=client.post("/api/crm/customers/import",headers=OWNER,json={"rows":rows})
    assert again.json()["imported"]==0
    assert await database.crm_customers.count_documents({})==4


@pytest.mark.asyncio
async def test_private_ai_worker_import_and_filter(client,database):
    await database.admin_users.insert_one({"id":"owner","role":"super_admin","name":"Owner","active":True})
    rows=[{"contact_name":"AI Worker","phone":"9000000006","category":"PRIVATE AI WORKER"}]
    preview=client.post("/api/crm/customers/import",headers=OWNER,json={"rows":rows,"dry_run":True})
    assert preview.status_code==200,preview.text
    assert preview.json()["imported"]==1
    saved=client.post("/api/crm/customers/import",headers=OWNER,json={"rows":rows})
    assert saved.status_code==200,saved.text
    assert saved.json()["imported"]==1
    result=client.get("/api/crm/customers",headers=OWNER,params={"category":"Private AI Worker"})
    assert result.status_code==200,result.text
    assert result.json()["total"]==1
    assert result.json()["items"][0]["category"]=="Private AI Worker"
