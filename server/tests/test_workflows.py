"""Patient workflow tests against a disposable database and stubbed providers."""
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        path = Path(tmp.name) / "qa.db"
        config = patch.dict(os.environ, DB_PATH=str(path), TEST_OTP_NUMBERS="9876543201:123456")
        config.start()
        self.addCleanup(config.stop)
        from app import main, db
        swap = patch.object(db, "DB_PATH", path)
        swap.start()
        self.addCleanup(swap.stop)
        db.init_db()
        self.db = db
        self.client = TestClient(main.app)
        self.addCleanup(self.client.close)
        phone = {"phone": "9876543201"}
        self.client.post("/api/auth/request-otp", json=phone).raise_for_status()
        token = self.client.post("/api/auth/verify-otp", json={**phone, "code": "123456"}).json()["token"]
        self.client.headers["Authorization"] = "Bearer " + token

    def test_dispatch_tracks_only_accepted_contacts(self):
        ids = []
        for number in ("9876543202", "9876543203"):
            contact = self.client.post("/api/me/sos/contacts", json={"name": "QA", "phone": number})
            ids.append(contact.json()["id"])
        body = {"contactIds": ids, "message": "Test only"}
        url = "/api/me/sos/dispatch"
        with patch.dict(os.environ, TWILIO_ACCOUNT_SID="ACtest", TWILIO_FROM_NUMBER="+10000000000",
                        TWILIO_AUTH_TOKEN="dummy"), patch("httpx.post") as send:
            send.side_effect = lambda *a, **kw: (httpx.Response(201, json={"status": "queued"})
                if kw["data"]["To"].endswith("02") else httpx.Response(400))
            self.assertEqual(self.client.post(url, json=body).json()["accepted"], ["9876543202"])
            self.assertEqual(self.client.get("/api/me/sos/alerts").json()[0]["sentTo"], ["9876543202"])
            self.assertEqual(self.client.post(url, json={**body, "contactIds": ["missing"]}).status_code, 422)
            send.side_effect = httpx.TimeoutException("timeout")
            self.assertEqual(self.client.post(url, json=body).json()["accepted"], [])

    def book(self):
        doctor = self.client.get("/api/doctors").json()[0]
        with patch("app.payments.provider_name", return_value="mock"):
            result = self.client.post("/api/bookings", json={"mode": "chat", "doctorId": doctor["id"]})
            payment = result.json()["payment"]["paymentId"]
            self.client.post(f"/api/payments/{payment}/confirm", json={}).raise_for_status()
        return result.json()["appointmentId"]

    def test_summary_and_rating(self):
        uid = self.book()
        url = "/api/appointments/" + uid
        self.assertEqual(self.client.get(url).json()["status"], "confirmed")
        self.assertEqual(self.client.put(url + "/rating", json={"rating": 4}).status_code, 409)
        with self.db.get_db() as db:
            db.execute("UPDATE appointments SET status = 'completed' WHERE id = ?", (uid,))
        for rating in (4, 2):
            self.client.put(url + "/rating", json={"rating": rating}).raise_for_status()
        self.assertEqual(self.client.get(url).json()["patientRating"], 4)
        self.assertEqual(self.client.delete(url).status_code, 409)

    def test_refund_is_not_reissued_or_falsely_confirmed(self):
        uid = self.book()
        with self.db.get_db() as db:
            db.execute("UPDATE payments SET provider = 'razorpay' WHERE appointment_id = ?", (uid,))
        with patch("app.payments.request_refund", return_value=None) as refund:
            for _ in range(2):
                self.assertTrue(self.client.delete("/api/appointments/" + uid).json()["refundPending"])
            refund.assert_called_once()
        with self.db.get_db() as db:
            self.assertEqual(db.execute("SELECT status FROM payments").fetchone()[0], "refund_pending")

    def test_production_cannot_confirm_mock_payments(self):
        from fastapi import HTTPException
        from app import payments
        with patch.object(payments, "IS_PROD", True), patch.object(payments, "RAZORPAY_KEY_ID", None):
            with self.assertRaises(HTTPException) as error:
                payments.verify({"provider": "mock"}, None, None)
            self.assertEqual(error.exception.status_code, 503)
