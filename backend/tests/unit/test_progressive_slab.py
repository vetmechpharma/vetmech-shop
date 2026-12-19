import pytest
from helpers import compute_scheme
from pricing_engine import compute_upsell, price_line

OFFERS = [{"id": str(b), "scheme_type": "free_qty", "buy_quantity": b, "free_quantity": f}
          for b, f in [(6, 2), (20, 10), (60, 40)]] + [
    {"id": "110", "scheme_type": "special_price", "min_quantity": 110, "special_price": 65}]


@pytest.mark.parametrize("qty,free,net", [(5,0,120),(6,2,90),(9,3,90),(18,6,90),(19,6,91.2),
    (20,10,80),(44,22,80),(59,29,80.45),(60,40,72),(61,40,72.48),(62,41,72.23),
    (90,60,72),(109,72,72.27),(110,0,65),(150,0,65)])
def test_progressive(qty,free,net):
    sc = compute_scheme(qty, list(reversed(OFFERS)), 120)
    assert (sc["free_qty"],sc["net_rate"]) == (free,net)
    assert sc["special_price"] == (65 if qty >= 110 else None)
    up = compute_upsell(qty, OFFERS, free, 120, net)
    assert (up and up["target_qty"]) == next((n for n in [6,20,60,110] if n>qty),None)


def test_original_admin_example():
    offers = [{**OFFERS[0],"buy_quantity":10,"free_quantity":5},{**OFFERS[1],"free_quantity":12},
              {**OFFERS[3],"min_quantity":60,"special_price":55}]
    assert compute_scheme(9, offers, 120)["free_qty"] == 0
    for q in range(10,20):
        sc = compute_scheme(q, offers, 120)
        assert sc["scheme_label"] == "10+5" and sc["free_qty"] == q//2
    assert compute_scheme(20, offers, 120)["free_qty"] == 12
    assert compute_scheme(60, offers, 120)["special_price"] == 55


@pytest.mark.asyncio
async def test_cart_line(database):
    await database.schemes.insert_many([{**s,"variant_id":"v","active":True} for s in OFFERS])
    for qty,free,unit in [(5,0,120),(44,22,120),(62,41,120),(110,0,65)]:
        line = await price_line(database,{"id":"p"},{"id":"v","selling_price":120},qty,None)
        assert (line["free_qty"],line["unit_price"]) == (free,unit)


@pytest.mark.asyncio
async def test_edit_reprice_and_manual_override(database, client):
    from routers.orders import build_priced_lines
    await database.products.insert_one({"id":"p","name":"Sample","variants":[{"id":"v","selling_price":120}]})
    await database.schemes.insert_many([{**s,"variant_id":"v","active":True} for s in OFFERS])
    for qty, expected in [(5,0),(9,3),(44,22),(62,41),(110,0)]:
        row = (await build_priced_lines([{"variant_id":"v","qty":qty}],None))[0]
        assert row["free_qty"] == expected
        assert row["unit_price"] == (65 if qty >= 110 else 120)
    for qty, expected in [(5,0),(9,3)]:
        row = (await build_priced_lines([{"variant_id":"v","qty":qty,"rate":120,"offer":OFFERS[0]}],None))[0]
        assert row["free_qty"] == expected
