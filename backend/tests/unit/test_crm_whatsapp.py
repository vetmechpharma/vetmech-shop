import pytest
from security import create_token

OWNER = {"Authorization":"Bearer "+create_token("owner","admin")}

@pytest.mark.asyncio
async def test_known_only_whatsapp_messages_and_read_state(client,database,monkeypatch):
    from routers import tickets
    await database.admin_users.insert_one({"id":"owner","name":"Owner","role":"super_admin","active":True})
    await database.settings.insert_one({"id":"whatsapp","webhook_token":"test-secret","session_id":"test"})
    await database.crm_customers.insert_many([
        {"id":"c","contact_name":"Known","phone":"9876543210","alt_phone":"8765432109"},
        {"id":"blocked","contact_name":"Blocked","phone":"9000000001","crm_state":"inactive"},
    ])
    await database.customers.insert_one({"id":"a","name":"Registered","mobile":"9000000002"})
    url="/api/whatsapp/webhook?token=test-secret"
    assert client.post("/api/whatsapp/webhook",json={"from":"919876543210","text":"Spoof"}).status_code==401
    for sender in ("919999999999","919000000001","919876543210@g.us"):
        r=client.post(url,json={"from":sender,"text":"Ignored","messageId":sender})
        assert r.status_code==200
    assert await database.crm_whatsapp_messages.count_documents({})==0
    assert await database.crm_customers.count_documents({})==2
    msg={"from":"918765432109@s.whatsapp.net","text":"Hello","messageId":"known-1"}
    assert client.post(url,json=msg).json()["received"]
    assert client.post(url,json=msg).json()["duplicate"]
    assert client.post(url,json={"from":"919000000002","text":"Registered","messageId":"known-2"}).json()["received"]
    unread=client.get("/api/crm/whatsapp/unread",headers=OWNER).json()
    assert unread["total"]==2
    history=client.get("/api/crm/customers/c/whatsapp",headers=OWNER).json()
    assert len(history["items"])==1 and history["items"][0]["text"]=="Hello"
    mid=history["items"][0]["id"]
    assert client.post("/api/crm/customers/c/whatsapp/read",headers=OWNER,json={"ids":[mid]}).json()["read"]==1
    assert client.get("/api/crm/whatsapp/unread",headers=OWNER).json()["total"]==1
    async def fake_send(db,number,text,kind):
        assert number=="8765432109" and text=="Reply" and kind=="crm_chat"
        return {"status":"sent","message_id":"out-1"}
    monkeypatch.setattr(tickets,"send_whatsapp",fake_send)
    r=client.post("/api/crm/customers/c/whatsapp",headers=OWNER,json={"phone":"8765432109","text":"Reply"})
    assert r.status_code==200,r.text
    assert r.json()["status"]=="sent"
    assert client.post("/api/crm/customers/blocked/whatsapp",headers=OWNER,json={"text":"No"}).status_code==409
    assert client.get("/api/crm/customers/c/whatsapp").status_code in (401,403)
    assert len(client.get("/api/crm/customers/c/whatsapp",headers=OWNER).json()["items"])==2
