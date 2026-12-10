from datetime import date

from crm_contacts import crm_date, followup_state, match_account, order_matches, order_summary


def test_order_summary_ignores_cancelled():
    orders = [{"status": "delivered", "created_at": "2026-11-10T00:00:00Z"},
              {"status": "cancelled", "created_at": "2026-12-09T00:00:00Z"}]
    summary = order_summary(orders, date(2026, 12, 10))
    assert summary["order_count"] == 1 and summary["last_order_days"] == 30
    c = {**summary, "contact_status": "Customer", "orders_visible": True}
    assert order_matches(c, "inactive", 30)
    assert not order_matches(c, "recent", 30)
    assert order_matches({**c, **order_summary([], date(2026, 12, 10))}, "never", 30)
    assert not order_matches({**c, "orders_visible": False}, "inactive", 30)


def test_followup_ist_and_as_of():
    assert crm_date("2026-12-09T19:00:00Z") == date(2026, 12, 10)
    contact = {"next_followup_date": "2026-12-10"}
    assert followup_state(contact, date(2026, 12, 10)) == "today"
    assert followup_state(contact, date(2026, 12, 11)) == "overdue"
    assert followup_state(contact, date(2026, 12, 9)) == "upcoming"
    assert followup_state({}, date(2026, 12, 10)) == "none"


def test_account_ambiguity():
    contact = {"phone": "9876543210", "alt_phone": "8765432109"}
    a, b = {"id": "a"}, {"id": "b"}
    assert match_account(contact, {"9876543210": [a]}) == (a, False)
    assert match_account(contact, {"9876543210": [a], "8765432109": [b]}) == (None, True)


def test_location_filters_and_options():
    from crm_contacts import location_matches, location_options
    contacts = [
        {"state": "Tamil Nadu", "district": "Tiruppur"},
        {"state": " tamil  nadu ", "district": "TIRUPPUR"},
        {"state": "Tamil Nadu", "district": "Coimbatore"},
        {"state": "Kerala", "district": "Palakkad"},
        {"district": "Unknown state district"},
        {},
    ]
    options = location_options(contacts)
    assert {row["value"] for row in options["states"]} == {"tamil nadu", "kerala"}
    assert {row["value"] for row in options["districts"] if row["state"] == "tamil nadu"} == {"tiruppur", "coimbatore"}
    assert location_matches(contacts[1], "TAMIL NADU", "tiruppur")
    assert location_matches(contacts[3], None, "Palakkad")
    assert not location_matches(contacts[3], "Tamil Nadu", None)
    assert not location_matches(contacts[0], "Tamil Nadu", "Tirup")
    assert location_matches({}, None, None)
