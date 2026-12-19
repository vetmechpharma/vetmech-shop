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


@pytest.mark.asyncio
async def test_send_only_chat_uses_admin_number(client, database, monkeypatch):
    from routers import cms
    await database.settings.insert_one({"id":"whatsapp","sender_number":"9876543210"})
    monkeypatch.setattr(cms, "whatsapp_status", AsyncMock(return_value={"configured":True,"connected":True,"status":"send_only"}))
    data = {"name":"Sample","mobile":"9876543211","state":"Tamil Nadu","district":"Tiruppur","category":"Doctor","sender_number":"9000000001"}
    r = client.post("/api/whatsapp/chat-enquiry", json=data)
    assert r.status_code == 200, r.text
    assert r.json()["chat_url"].startswith("https://wa.me/919876543210?")
    assert (await database.enquiries.find_one({"mobile":data["mobile"]}))["crm_contact_id"]


@pytest.mark.asyncio
async def test_registration_to_order(client, database, monkeypatch):
    from routers import orders, admin_routes, auth_routes
    for module in [orders, admin_routes, auth_routes]:
        for name in ["send_whatsapp", "send_email"]:
            monkeypatch.setattr(module, name, AsyncMock(return_value={"status":"sent"}))
    monkeypatch.setattr(orders, "_geo_from_ip", AsyncMock(return_value=""))
    await database.admin_users.insert_one({"id":"owner","role":"super_admin","active":True})
    await database.settings.insert_one({"id":"pricing_engine","allow_registration_without_otp":True})
    await database.products.insert_one({"id":"prod","name":"Sample","active":True,"variants":[{"id":"v1","pack_size":"100","unit":"ml","mrp":100,"active":True}]})
    details = {"mobile":"9876543210","password":"Testing1234"}
    reg = client.post("/api/auth/register",json={**details,"email":"sample@example.com","whatsapp":"9876543210","address":"12 Sample Street","state":"Tamil Nadu","district":"Tiruppur","pincode":"641601","registration_mode":"password","name":"Sample","category":"farm"})
    assert reg.json()["status"]=="pending"
    login = client.post("/api/auth/login/password",json=details).json()
    h = {"Authorization":"Bearer "+login["token"]}
    payload = {"items":[{"variant_id":"v1","qty":1}],"accept_terms":True,"mobile":details["mobile"],"address":{"line1":"Sample street","state":"Tamil Nadu","district":"Tiruppur","pincode":"641601"}}
    assert client.post("/api/orders",headers=h,json=payload).status_code==403
    approve = client.post("/api/admin/customers/"+login["customer"]["id"]+"/approve",headers={"Authorization":"Bearer "+create_token("owner","admin")})
    assert approve.status_code==200
    admin_routes.send_whatsapp.assert_awaited_once()
    # An approved account still needs a price. The listed MRP alone is insufficient.
    assert client.post("/api/orders",headers=h,json=payload).status_code==400
    await database.category_prices.insert_one({"variant_id":"v1","category":"farm","active":True,"rate":80})
    result = client.post("/api/orders",headers=h,json=payload)
    assert result.status_code==200, result.text
    assert result.json()["customer_id"]==login["customer"]["id"]
