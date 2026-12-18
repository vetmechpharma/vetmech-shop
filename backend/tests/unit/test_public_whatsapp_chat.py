import pytest
from security import create_token

OWNER = {"Authorization":"Bearer "+create_token("owner","admin")}

@pytest.mark.asyncio
async def test_public_whatsapp_chat_links_session_and_crm(client,database,monkeypatch):
    from routers import cms
    async def connected(admin=None):
        return {"configured":True,"connected":True,"phone":"919876543210"}
    monkeypatch.setattr(cms,"whatsapp_status",connected)
    await database.admin_users.insert_one({"id":"owner","role":"super_admin","active":True})
    payload={"name":"Visitor","category":"PRIVATE AI WORKER","mobile":"9000000006","email":"visitor@example.test","state":"Tamil Nadu","district":"Tiruppur"}
    r=client.post("/api/whatsapp/chat-enquiry",json=payload)
    assert r.status_code==200,r.text
    assert r.json()["chat_url"].startswith("https://wa.me/919876543210?")
    assert "visitor%40" not in r.json()["chat_url"]
    saved=await database.crm_customers.find_one({"phone":"9000000006"})
    assert saved["category"]=="Private AI Worker" and saved["tags"]==["WhatsApp Chat Enquiry"]
    assert saved["email"]=="visitor@example.test"
    r=client.post("/api/whatsapp/chat-enquiry",json={**payload,"name":"New name"})
    assert r.status_code==200,r.text
    assert await database.crm_customers.count_documents({})==1
    assert (await database.crm_customers.find_one({}))["contact_name"]=="Visitor"
    assert await database.enquiries.count_documents({"source":"whatsapp_chat"})==2
    r=client.get("/api/crm/customers",headers=OWNER,params={"enquiry_source":"whatsapp_chat"})
    assert r.status_code==200,r.text
    assert r.json()["total"]==1
    assert await database.notification_logs.count_documents({})==0
    assert client.post("/api/whatsapp/chat-enquiry",json={**payload,"district":""}).status_code==400
    assert client.post("/api/whatsapp/chat-enquiry",json={**payload,"mobile":"123"}).status_code==400

@pytest.mark.asyncio
async def test_chat_uses_existing_registered_identity_and_requires_session(client,database,monkeypatch):
    from routers import cms
    await database.customers.insert_one({"id":"a","mobile":"9000000008","name":"Registered","email":"existing@example.test","status":"active"})
    payload={"name":"Website visitor","category":"Doctor","mobile":"9000000008","state":"Tamil Nadu","district":"Erode"}
    async def disconnected(admin=None):
        return {"configured":True,"connected":False,"phone":"919876543210"}
    monkeypatch.setattr(cms,"whatsapp_status",disconnected)
    assert client.post("/api/whatsapp/chat-enquiry",json=payload).status_code==503
    assert await database.crm_customers.count_documents({})==0
    async def connected(admin=None):
        return {"configured":True,"connected":True,"phone":"919876543210"}
    monkeypatch.setattr(cms,"whatsapp_status",connected)
    r=client.post("/api/whatsapp/chat-enquiry",json=payload)
    assert r.status_code==200,r.text
    saved=await database.crm_customers.find_one({})
    assert saved["id"]=="registered:a" and saved["contact_name"]=="Registered"
    assert saved["email"]=="existing@example.test"
