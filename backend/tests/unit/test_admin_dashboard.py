import pytest
from security import create_token

@pytest.mark.asyncio
async def test_dashboard_excludes_cancelled_sales_and_counts_same_named_customers_separately(client, database):
    await database.admin_users.insert_one({"id": "a1", "role": "super_admin", "active": True})
    await database.products.insert_one({"id": "p1", "category_id": "cat1"})
    await database.categories.insert_one({"id": "cat1", "name": "Large Animal"})
    for index, (cid, status, qty) in enumerate([("c1", "confirmed", 2), ("c2", "delivered", 3), ("c1", "cancelled", 100)]):
        await database.orders.insert_one({"id": str(index), "customer_id": cid, "customer_name": "Same Name", "status": status, "created_at": "2026-10-27T00:00:00+00:00", "items": [{"product_id": "p1", "product_name": "Test", "qty": qty, "unit_price": 10}]})
    # A legacy incomplete record must not break the whole dashboard.
    await database.orders.insert_one({"id": "legacy", "items": []})
    response = client.get("/api/admin/dashboard", headers={"Authorization": "Bearer " + create_token("a1", "admin")})
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["total_orders"] == 4
    assert data["sales_value"] == 50
    assert data["repeat_customers"] == 0
    assert data["top_products"] == [{"name": "Test", "qty": 5}]
    assert data["category_performance"] == [{"name": "Large Animal", "qty": 5}]

@pytest.mark.asyncio
async def test_business_report(client, database):
    for role in ("super_admin", "manager", "support_user"):
        await database.admin_users.insert_one({"id": role, "role": role, "name": "Test", "active": True})
    def headers(role="super_admin"):
        return {"Authorization": "Bearer " + create_token(role, "admin")}
    path = "/api/admin/reports/business/2026-12"
    assert client.get(path, headers=headers("support_user")).status_code == 403
    assert client.put(path, headers=headers("manager"), json={"amount": 1}).status_code == 403
    assert client.put(path, headers=headers(), json={"amount": 500}).status_code == 200
    assert client.get(path+"0", headers=headers()).status_code == 422
    await database.shop_visits.insert_one({"_id":"abc", "month":"2026-12", "campaign":"winter"})
    await database.ledger_entries.insert_many([
        {"customer_id":"a", "status":"confirmed", "entry_type":"payment", "amount_paise":2000},
        {"customer_id":"b", "status":"confirmed", "entry_type":"payment", "amount_paise":9000}])
    for i, at in enumerate(["2026-11-30T18:29:59+00:00","2026-11-30T18:30:00+00:00","2026-12-20T10:00:00+00:00","2026-12-21T12:00:00+00:00"]):
        order = {"id": str(i), "created_at":at, "customer_id":"a", "origin":{"visit":"abc"},
                 "address":{"state":"Tamil Nadu","district":"Tiruppur"},
                 "items":[{"product_name":"A","qty":2,"unit_price":50,"free_qty":1}],
                 "status":"cancelled" if i == 3 else "confirmed"}
        if i == 1:
            order["invoice"] = {"amount_paise":10000,"status":"posted"}
        await database.orders.insert_one(order)
    data = client.get(path, headers=headers()).json()
    assert (data["sales"], data["target"], data["outstanding"]) == (200,500,80)
    assert data["trend"][-2]["sales"] == 100
    assert (data["orders"],data["cancelled"],data["repeat"],data["free"]) == (2,1,1,2)
    assert data["groups"]["Districts"][0]["sales"] == 200
    assert data["campaigns"] == [{"name":"winter","visits":1,"converted":1}]
    assert client.get(path, headers=headers("manager")).json()["outstanding"] is None
    assert client.get("/api/admin/reports/summary", headers=headers()).json()["total_value"] == 300
    res = client.post("/api/shop/visit", json={"campaign":"winter"})
    assert res.status_code == 200 and "vm_month" in res.cookies
    assert client.post("/api/shop/visit", headers={"dnt":"1"}, json={}).cookies.get("vm_month") is None
