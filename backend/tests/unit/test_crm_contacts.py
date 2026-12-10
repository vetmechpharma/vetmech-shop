import unittest

from crm_contacts import contact_payload, contact_phones, contact_view, phone_key, registered_phones


class CRMContactTests(unittest.TestCase):
    def test_phone_formats(self):
        for value in ("9876543210", "+91 98765 43210", "09876543210", "919876543210"):
            self.assertEqual(phone_key(value), "9876543210")
        self.assertEqual(phone_key("+1 9876543210"), "")
        self.assertEqual(phone_key("12345"), "")

    def test_live_status_and_alternate(self):
        c = {"phone": "9876543210", "alt_phone": "8765432109"}
        self.assertEqual(contact_view(c, set())["contact_status"], "Lead")
        self.assertEqual(contact_view(c, registered_phones({"mobile": "+91 8765432109"}))["contact_status"], "Customer")
        self.assertNotIn("contact_status", c)

    def test_fields_and_legacy(self):
        c = contact_payload({"contact_name": "Example", "phone": "+91 9876543210", "category": "Doctor", "lead_grade": "Bulk Buyer", "contact_status": "Customer"})
        self.assertEqual(c["phone"], "9876543210")
        self.assertNotIn("contact_status", c)
        self.assertEqual(contact_view({"customer_type": "Dairy Farm"}, set())["category"], "Farmer")
        self.assertEqual(contact_view({}, set())["lead_grade"], "New")

    def test_private_ai_worker_category(self):
        for category in ("Private AI Worker", "PRIVATE AI WORKER", "  private   ai worker  "):
            result = contact_payload({"contact_name": "Example", "phone": "9876543210", "category": category})
            self.assertEqual(result["category"], "Private AI Worker")
        self.assertEqual(contact_view({"category": "PRIVATE AI WORKER"}, set())["category"], "Private AI Worker")
        with self.assertRaises(ValueError):
            contact_payload({"contact_name": "Example", "phone": "9876543210", "category": "Unknown Category"})

    def test_invalid_rows(self):
        for row in ({"contact_name": "", "phone": "9876543210"}, {"contact_name": "Example", "phone": "123"}, {"contact_name": "Example", "phone": "9876543210", "lead_grade": "invalid"}):
            with self.assertRaises(ValueError):
                contact_payload(row)

    def test_duplicate_keys(self):
        self.assertTrue(contact_phones({"phone": "9876543210"}) & contact_phones({"alt_phone": "+91 9876543210"}))


if __name__ == "__main__":
    unittest.main()
