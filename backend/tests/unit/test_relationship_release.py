from unittest.mock import AsyncMock
import re
import pytest
from routers import recovery
from security import create_token, hash_password
from crm_contacts import directory_contacts


@pytest.mark.asyncio
async def test_reset_is_mobile_bound_single_use_and_revokes_sessions(database, client, monkeypatch):
    send = AsyncMock(return_value={"status": "sent"})
    monkeypatch.setattr(recovery, "send_whatsapp", send)
    phone = "9876543210"
    await database.customers.insert_one({"id": "one", "mobile": phone, "status": "active", "password_hash": hash_password("OldPass123")})
    url = "/api/auth/recovery/"
    assert client.post(url+"request", json={"mobile": phone}).status_code == 200
    send.assert_not_awaited()
    await database.customers.update_one({"id": "one"}, {"$set": {"mobile_verified_at": "2026-12-01"}})
    assert client.post(url+"request", json={"mobile": phone}).status_code == 200
    code = re.search(r"\d{6}", send.await_args.args[2]).group()
    body = {"mobile": phone, "code": code, "password": "UpdatedPass123"}
    old = create_token("one", "customer")
    assert client.post(url+"confirm", json={**body, "mobile": "9876543211"}).status_code == 400
    assert client.post(url+"confirm", json={**body, "code": "000000"}).status_code == 400
    assert client.post(url+"confirm", json=body).status_code == 200
    assert client.post(url+"confirm", json=body).status_code == 400
    assert client.get("/api/auth/customer/me", headers={"Authorization": "Bearer "+old}).status_code == 401
    response = client.post("/api/auth/login/password", json={"mobile": phone, "password": body["password"]})
    assert response.status_code == 200
    assert client.get("/api/auth/customer/me", headers={"Authorization": "Bearer "+response.json()["token"]}).status_code == 200


@pytest.mark.asyncio
async def test_management_and_reversible_merge(client, database):
    await database.admin_users.insert_one({"id":"boss","role":"super_admin","active":True})
    h = {"Authorization":"Bearer "+create_token("boss","admin")}
    root = "/api/admin/relationships"
    assert client.get(root).status_code in (401,403)
    await database.customers.insert_one({"id":"c","name":"Test","mobile":"9876543210","registration_method":"password_only"})
    await database.orders.insert_one({"id":"o","customer_id":"c","created_at":"2026-01-01","invoice":{"status":"posted","amount_paise":10000000},"items":[{"product_name":"Sample","qty":3}]})
    await database.ledger_entries.insert_one({"customer_id":"c","entry_type":"payment","status":"confirmed","amount_paise":500})
    assert client.put(root+"/plan/c",headers=h,json={"owner":"boss","credit":500,"due":"2026-01-01"}).status_code == 200
    r = client.get(root,headers=h).json()["items"][0]
    assert r["grade"]=="High value" and r["over"] and r["unverified"] and r["outstanding"]==9999500
    assert r["owner"]=="boss" and r["count"]==1
    await database.crm_customers.insert_many([{"id":"a","phone":"9876543210","district":"Tiruppur"},{"id":"b","phone":"+91 9876543210"},{"id":"c","phone":"9876543211"}])
    assert len(client.get(root+"/duplicates",headers=h).json())==1
    assert client.post(root+"/merge",headers=h,json={"source":"a","target":"c"}).status_code==409
    pair = {"source":"a","target":"b"}
    assert client.post(root+"/merge",headers=h,json=pair).status_code==200
    rows = list(directory_contacts(await database.crm_customers.find({}).to_list(None),{},False))
    assert len(rows)==2 and next(r for r in rows if r["id"]=="b")["district"]=="Tiruppur"
    assert client.post(root+"/merge",headers=h,json={**pair,"undo":True}).status_code==200
    assert len(list(directory_contacts(await database.crm_customers.find({}).to_list(None),{},False)))==3
