import pytest
from security import create_token

OWNER = {"Authorization": "Bearer " + create_token("owner", "admin")}


@pytest.mark.asyncio
async def test_shared_subcategory_exact_pair_filters_and_legacy_safety(client, database):
    await database.admin_users.insert_one({"id": "owner", "role": "super_admin", "active": True})
    await database.categories.insert_many([
        {"id": "r", "slug": "ruminants", "name": "Ruminants", "fixed_main": True, "active": True},
        {"id": "p", "slug": "poultry", "name": "Poultry", "fixed_main": True, "active": True},
        {"id": "g", "slug": "pig", "name": "Pig", "fixed_main": True, "active": True},
        {"id": "a", "slug": "antibiotics", "name": "Antibiotics", "parent_id": "r", "active": True},
    ])
    await database.products.insert_one({
        "id": "legacy", "name": "Legacy ruminant antibiotic", "slug": "legacy", "active": True,
        "category_id": "r", "category_ids": ["r", "p"], "subcategory_id": "a", "subcategory_ids": ["a"], "variants": [],
    })
    # Add another parent even if the legacy subcategory is already used.
    r = client.put("/api/admin/categories/a", headers=OWNER, json={"parent_ids": ["p", "r"]})
    assert r.status_code == 200, r.text
    assert r.json()["parent_ids"] == ["p", "r"] and r.json()["parent_id"] == "r"
    def listing(main=None, sub="antibiotics"):
        params = {k: v for k, v in {"category": main, "subcategory": sub}.items() if v}
        response = client.get("/api/products", params=params)
        assert response.status_code == 200, response.text
        return {p["name"] for p in response.json()["items"]}
    assert listing("ruminants") == {"Legacy ruminant antibiotic"}
    assert listing("poultry") == set()
    # An unrelated status edit must not erase the legacy fallback or broaden its selection.
    r = client.put("/api/admin/products/legacy", headers=OWNER, json={"active": True})
    assert r.status_code == 200 and "category_pairs" not in r.json()
    payload = {"name": "Poultry antibiotic", "category_ids": ["r", "p"], "subcategory_ids": ["a"], "variants": []}
    # Ambiguous flat arrays cannot create a cross-species assignment.
    assert client.post("/api/admin/products", headers=OWNER, json=payload).status_code == 400
    r = client.post("/api/admin/products", headers=OWNER, json={
        **payload, "category_pairs": [{"category_id": "p", "subcategory_id": "a"}],
    })
    assert r.status_code == 200, r.text
    pid = r.json()["id"]
    assert r.json()["subcategory_ids"] == ["a"]
    assert listing("ruminants") == {"Legacy ruminant antibiotic"}
    assert listing("poultry") == {"Poultry antibiotic"}
    assert listing("pig") == set()
    assert listing(None) == {"Legacy ruminant antibiotic", "Poultry antibiotic"}
    assert listing("antibiotics", None) == listing(None)
    assert client.put("/api/admin/products/" + pid, headers=OWNER, json={
        "category_ids": ["g"], "category_pairs": [{"category_id": "g", "subcategory_id": "a"}],
    }).status_code == 400
    assert client.put("/api/admin/categories/a", headers=OWNER, json={"parent_ids": ["r"]}).status_code == 409
    assert client.put("/api/admin/categories/a", headers=OWNER, json={"parent_ids": ["p"]}).status_code == 409
    assert client.put("/api/admin/products/" + pid, headers=OWNER, json={"category_pairs": []}).status_code == 200
    assert client.put("/api/admin/categories/a", headers=OWNER, json={"parent_ids": ["r"]}).status_code == 200
    assert listing("poultry") == set()
    assert listing("ruminants") == {"Legacy ruminant antibiotic"}


@pytest.mark.asyncio
async def test_create_shared_category_and_validate_parent_list(client, database):
    await database.admin_users.insert_one({"id": "owner", "role": "super_admin", "active": True})
    await database.categories.insert_many([
        {"id": "r", "name": "Ruminants", "slug": "ruminants", "fixed_main": True, "active": True},
        {"id": "p", "name": "Poultry", "slug": "poultry", "fixed_main": True, "active": True},
    ])
    for parents in ([], ["unknown"], "r"):
        assert client.post("/api/admin/categories", headers=OWNER, json={"name": "Feed", "parent_ids": parents}).status_code == 400
    r = client.post("/api/admin/categories", headers=OWNER, json={"name": "Feed", "parent_ids": ["r", "p", "r"]})
    assert r.status_code == 200, r.text
    assert r.json()["parent_ids"] == ["r", "p"]
    assert await database.categories.count_documents({"name": "Feed"}) == 1
    public = client.get("/api/categories/feed").json()
    assert {x["id"] for x in public["parents"]} == {"r", "p"}
    assert "parent" not in public
