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
