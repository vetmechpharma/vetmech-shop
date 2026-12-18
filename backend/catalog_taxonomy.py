"""Fixed animal groups; preserve legacy taxonomy for explicit reassignment."""
from datetime import datetime, timezone
from fastapi import HTTPException

MAIN_GROUPS = [
    ("ruminants", "Ruminants", {"ruminants", "ruminant", "large animal", "large animals", "cattle", "livestock"}),
    ("companion-pets", "Companion Pets", {"companion pets", "companion animals", "pets", "pet", "small animal", "small animals"}),
    ("poultry", "Poultry", {"poultry"}),
    ("pig", "Pig", {"pig", "pigs", "swine"}),
    ("horses", "Horses", {"horses", "horse", "equine", "equines"}),
    ("exotic-birds", "Exotic Birds", {"exotic birds", "exotic bird"}),
]
MIGRATION = "animal-taxonomy-v1"


def ids(record, singular, plural):
    return list(dict.fromkeys([*(record.get(plural) or []), *([record[singular]] if record.get(singular) else [])]))


async def merge_pig_roots(db):
    # Use Mongo _id: historical rows can share both the public id and slug.
    rows = [c async for c in db.categories.find({"slug": "pig"}).sort("_id", 1)
            if c.get("parent_id") in (None, "", "none") and not c.get("parent_ids")
            and str(c.get("name", "")).strip().casefold() in {"pig", "pigs", "swine"}]
    if len(rows) < 2:
        return
    rows.sort(key=lambda c: (not c.get("fixed_main"), c["id"] != "species-pig"))
    keep, extras = rows[0], rows[1:]
    canonical = keep["id"]
    aliases = list({c["id"] for c in extras} - {canonical})
    for collection, single, plural in ((db.products, "category_id", "category_ids"),
                                       (db.categories, "parent_id", "parent_ids")):
        query = {"$or": [{field: {"$in": aliases}} for field in (single, plural)]}
        async for doc in collection.find(query):
            changes = {}
            if doc.get(single) in aliases:
                changes[single] = canonical
            if isinstance(doc.get(plural), list):
                changes[plural] = list(dict.fromkeys(canonical if v in aliases else v for v in doc[plural]))
            if changes:
                await collection.update_one({"_id": doc["_id"]}, {"$set": changes})
    await db.categories.delete_many({"_id": {"$in": [c["_id"] for c in extras]}})


async def ensure_animal_categories(db):
    await merge_pig_roots(db)
    if await db.settings.find_one({"id": MIGRATION}):
        return
    rows = await db.categories.find({}, {"_id": 0}).to_list(None)
    roots = [r for r in rows if not r.get("parent_id") or r.get("parent_id") == "none"]
    mapping, main_ids = {}, []
    now = datetime.now(timezone.utc).isoformat()
    for index, (slug, name, aliases) in enumerate(MAIN_GROUPS):
        matches = [r for r in roots if r.get("name", "").strip().casefold() in aliases]
        existing = next((r for r in matches if r.get("fixed_main")), matches[0] if matches else None)
        cid = existing["id"] if existing else "species-" + slug
        main_ids.append(cid)
        if existing:
            await db.categories.update_one({"id": cid}, {"$set": {"name": name, "parent_id": None, "fixed_main": True, "legacy_main": False, "active": True, "order": index}})
        else:
            candidate = slug
            while await db.categories.find_one({"slug": candidate}):
                candidate += "-species"
            await db.categories.update_one({"id": cid}, {"$setOnInsert": {"id": cid, "name": name, "slug": candidate, "parent_id": None, "fixed_main": True, "active": True, "order": index, "description": "", "image": "", "seo": {}, "created_at": now}}, upsert=True)
        for row in matches:
            mapping[row["id"]] = cid
    for row in roots:
        if row["id"] not in main_ids:
            await db.categories.update_one({"id": row["id"]}, {"$set": {"legacy_main": True, "fixed_main": False, "parent_id": None}})
    for row in rows:
        if row.get("parent_id") in mapping:
            await db.categories.update_one({"id": row["id"]}, {"$set": {"parent_id": mapping[row["parent_id"]]}})
    categories = {c["id"]: c for c in await db.categories.find({}, {"_id": 0}).to_list(None)}
    async for product in db.products.find({}):
        old = ids(product, "category_id", "category_ids")
        mains = list(dict.fromkeys(mapping.get(cid, cid) for cid in old if mapping.get(cid, cid) in main_ids))
        old_subs = ids(product, "subcategory_id", "subcategory_ids")
        subs = [cid for cid in old_subs if categories.get(cid, {}).get("parent_id") in mains]
        await db.products.update_one({"id": product["id"]}, {"$set": {
            "category_ids": mains, "category_id": next(iter(mains), None),
            "subcategory_ids": subs, "subcategory_id": next(iter(subs), None),
            "legacy_category_ids": list(dict.fromkeys([*(product.get("legacy_category_ids") or []), *[cid for cid in old if mapping.get(cid, cid) not in main_ids]])),
            "legacy_subcategory_ids": list(dict.fromkeys([*(product.get("legacy_subcategory_ids") or []), *[cid for cid in old_subs if cid not in subs]])),
        }})
    await db.settings.update_one({"id": MIGRATION}, {"$setOnInsert": {"id": MIGRATION, "applied_at": now}}, upsert=True)


def category_parent_ids(row):
    """Legacy categories have only parent_id; keep it as their original parent."""
    values = row.get("parent_ids") or [row.get("parent_id")]
    return list(dict.fromkeys(v for v in values if isinstance(v, str) and v and v != "none"))


async def normalize_parents(db, body, existing=None):
    existing = existing or {}
    if "parent_ids" in body:
        parents = body["parent_ids"]
    elif "parent_id" in body:
        parents = [body["parent_id"]]
    else:
        parents = category_parent_ids(existing)
    if not isinstance(parents, list) or not parents or any(not isinstance(v, str) or not v for v in parents):
        raise HTTPException(400, "Select at least one main animal category")
    parents = list(dict.fromkeys(parents))
    for parent in parents:
        await validate_subcategory_parent(db, parent)
    # Keep the original singular parent stable when adding/reordering parents;
    # old product assignments must never automatically broaden.
    primary = existing.get("parent_id")
    if primary not in parents:
        primary = parents[0]
    return {"parent_ids": parents, "parent_id": primary}


def assignment_query(category_id, subcategory):
    """Match exact pairs; legacy flat records belong to the original parent only."""
    sub_id = subcategory["id"]
    exact = {"category_pairs": {"$elemMatch": {"category_id": category_id, "subcategory_id": sub_id}}}
    if subcategory.get("parent_id") != category_id:
        return exact
    legacy = {"$and": [
        {"category_pairs": {"$exists": False}},
        {"$or": [{"category_id": category_id}, {"category_ids": category_id}]},
        {"$or": [{"subcategory_id": sub_id}, {"subcategory_ids": sub_id}]},
    ]}
    return {"$or": [exact, legacy]}


def product_pairs(record, categories):
    """Restore legacy pairs without inferring a Cartesian product."""
    if "category_pairs" in record:
        return record.get("category_pairs") or []
    mains = ids(record, "category_id", "category_ids")
    return [{"category_id": categories[sub].get("parent_id"), "subcategory_id": sub}
            for sub in ids(record, "subcategory_id", "subcategory_ids")
            if sub in categories and categories[sub].get("parent_id") in mains]


async def validate_subcategory_parent(db, parent):
    if not parent or parent == "none":
        raise HTTPException(400, "Select one of the six main animal categories. Only subcategories can be created manually.")
    row = await db.categories.find_one({"id": parent, "fixed_main": True})
    if not row:
        raise HTTPException(400, "Subcategories must belong directly to a main animal category")


async def normalize_assignments(db, body, existing=None):
    keys = {"category_id", "category_ids", "subcategory_id", "subcategory_ids", "category_pairs"}
    if not keys.intersection(body):
        return body
    existing = existing or {}
    source = dict(existing)
    source.update(body)
    mains = body["category_ids"] if "category_ids" in body else ids(source, "category_id", "category_ids")
    subs = body["subcategory_ids"] if "subcategory_ids" in body else ids(source, "subcategory_id", "subcategory_ids")
    if not isinstance(mains, list) or not isinstance(subs, list) or any(not isinstance(x, str) for x in mains + subs):
        raise HTTPException(400, "Category selections must be lists of IDs")
    mains, subs = list(dict.fromkeys(mains)), list(dict.fromkeys(subs))
    for cid in mains:
        if not await db.categories.find_one({"id": cid, "fixed_main": True}):
            raise HTTPException(400, "Select valid main animal categories")
    rows = {}
    for cid in set(subs) | set(ids(existing, "subcategory_id", "subcategory_ids")):
        row = await db.categories.find_one({"id": cid, "fixed_main": {"$ne": True}, "legacy_main": {"$ne": True}})
        if row:
            rows[cid] = row

    if "category_pairs" in body:
        pairs = body["category_pairs"]
        if not isinstance(pairs, list):
            raise HTTPException(400, "Category pairs must be a list")
    else:
        # Old clients can still assign a subcategory with exactly one eligible main.
        # For an existing product retain its exact assignments instead of widening them.
        previous = product_pairs(existing, rows)
        pairs = []
        for cid in subs:
            row = rows.get(cid)
            candidates = [main for main in mains if row and main in category_parent_ids(row)]
            retained = [p for p in previous if p.get("subcategory_id") == cid and p.get("category_id") in candidates]
            if retained:
                pairs.extend(retained)
            elif len(candidates) == 1:
                pairs.append({"category_id": candidates[0], "subcategory_id": cid})
            elif len(candidates) > 1:
                raise HTTPException(400, "Select the specific main category for each shared subcategory")
            else:
                raise HTTPException(400, "Select subcategories belonging to the selected main categories")

    result, seen = [], set()
    for pair in pairs:
        if not isinstance(pair, dict):
            raise HTTPException(400, "Invalid category pair")
        main, sub = pair.get("category_id"), pair.get("subcategory_id")
        if not isinstance(main, str) or not isinstance(sub, str) or main not in mains:
            raise HTTPException(400, "Select valid main/subcategory pairs")
        if sub not in rows:
            row = await db.categories.find_one({"id": sub, "fixed_main": {"$ne": True}, "legacy_main": {"$ne": True}})
            if row:
                rows[sub] = row
        if sub not in rows or main not in category_parent_ids(rows[sub]):
            raise HTTPException(400, "Subcategory is not assigned to that main category")
        if (main, sub) not in seen:
            result.append({"category_id": main, "subcategory_id": sub})
            seen.add((main, sub))
    subs = list(dict.fromkeys(p["subcategory_id"] for p in result))
    return dict(body, category_ids=mains, category_id=next(iter(mains), None),
                subcategory_ids=subs, subcategory_id=next(iter(subs), None), category_pairs=result)
