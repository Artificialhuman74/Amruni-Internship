"""Emergency contacts and alert history.

Previously the one part of the product living in Firestore, with credentials
that were never configured in production — so the list the SOS button reads
could not be added to at all. It lives here now, alongside everything else, on
one database with one auth path and one failure mode.
"""
import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .auth import current_user
from . import crypto
from .db import get_db, new_id, utcnow_iso

router = APIRouter()


class ContactBody(BaseModel):
    name: str
    phone: str
    relation: str | None = None


class AlertBody(BaseModel):
    message: str
    sentTo: list[str] = []
    isTest: bool = False


def _contact_json(row) -> dict:
    return {
        "id": row["id"],
        "name": crypto.dec(row["name"]),
        "phone": crypto.dec(row["phone"]),
        "relation": crypto.dec(row["relation"]),
        "createdAt": row["created_at"],
    }


@router.get("/me/sos/contacts")
def list_contacts(user: dict = Depends(current_user)):
    with get_db() as db:
        rows = db.execute(
            "SELECT * FROM sos_contacts WHERE user_id = ? ORDER BY created_at ASC", (user["id"],)
        ).fetchall()
    return [_contact_json(r) for r in rows]


@router.post("/me/sos/contacts", status_code=201)
def add_contact(body: ContactBody, user: dict = Depends(current_user)):
    name = body.name.strip()
    phone = body.phone.strip()
    if not name or not phone:
        raise HTTPException(422, "A contact needs a name and a phone number.")
    with get_db() as db:
        # The same number twice is never intended, and would mean she is texted
        # about twice in an emergency.
        # Encrypted phones cannot be compared in SQL, so the duplicate check
        # reads her contacts and compares decrypted. The list is a handful of
        # people by design.
        existing = next(
            (r for r in db.execute(
                "SELECT id, phone FROM sos_contacts WHERE user_id = ?", (user["id"],)
            ).fetchall() if crypto.dec(r["phone"]) == phone),
            None,
        )
        if existing:
            db.execute(
                "UPDATE sos_contacts SET name = ?, relation = ? WHERE id = ?",
                (crypto.enc(name), crypto.enc(body.relation), existing["id"]),
            )
            row = db.execute("SELECT * FROM sos_contacts WHERE id = ?", (existing["id"],)).fetchone()
            return _contact_json(row)

        contact_id = new_id("contact")
        db.execute(
            "INSERT INTO sos_contacts (id, user_id, name, phone, relation) VALUES (?, ?, ?, ?, ?)",
            (contact_id, user["id"], crypto.enc(name), crypto.enc(phone), crypto.enc(body.relation)),
        )
        row = db.execute("SELECT * FROM sos_contacts WHERE id = ?", (contact_id,)).fetchone()
    return _contact_json(row)


@router.delete("/me/sos/contacts/{contact_id}")
def delete_contact(contact_id: str, user: dict = Depends(current_user)):
    with get_db() as db:
        db.execute(
            "DELETE FROM sos_contacts WHERE id = ? AND user_id = ?", (contact_id, user["id"])
        )
    return {"success": True}


@router.get("/me/sos/alerts")
def list_alerts(user: dict = Depends(current_user)):
    with get_db() as db:
        rows = db.execute(
            "SELECT * FROM sos_alerts WHERE user_id = ? ORDER BY timestamp DESC LIMIT 50",
            (user["id"],),
        ).fetchall()
    return [
        {
            "id": r["id"],
            "message": crypto.dec(r["message"]),
            "sentTo": crypto.dec_json(r["sent_to"], []),
            "isTest": bool(r["is_test"]),
            "timestamp": r["timestamp"],
        }
        for r in rows
    ]


@router.post("/me/sos/alerts", status_code=201)
def save_alert(body: AlertBody, user: dict = Depends(current_user)):
    alert_id = new_id("alert")
    with get_db() as db:
        db.execute(
            """INSERT INTO sos_alerts (id, user_id, message, sent_to, is_test, timestamp)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (alert_id, user["id"], crypto.enc(body.message), crypto.enc_json(body.sentTo),
             int(body.isTest), utcnow_iso()),
        )
    return {"id": alert_id}

class DispatchBody(BaseModel):
    message: str
    contactIds: list[str]


@router.post("/me/sos/dispatch")
def dispatch_alert(body: DispatchBody, user: dict = Depends(current_user)):
    """Only send to saved contacts belonging to the signed-in patient."""
    import os
    import re
    import httpx
    from concurrent.futures import ThreadPoolExecutor

    contacts = list_contacts(user)
    phones = {c["phone"] for c in contacts if c["id"] in body.contactIds}
    if not phones or len(phones) > 10 or not 1 <= len(body.message.strip()) <= 1500:
        raise HTTPException(422, "Check the saved contacts and message length.")
    sid, token, sender = (os.getenv(k) for k in
                          ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"))
    if not all((sid, token, sender)):
        raise HTTPException(503, "Automatic SMS is unavailable.")

    def send(phone):
        number = re.sub(r"[^0-9]", "", phone)
        if len(number) == 10 and not phone.startswith("+"):
            number = "91" + number
        try:
            response = httpx.post(
                f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json",
                auth=(sid, token), timeout=6,
                data={"To": "+" + number, "From": sender, "Body": body.message})
            if response.is_success and response.json().get("status") in (
                    "queued", "accepted", "sending", "sent", "delivered"):
                return phone
        except (httpx.HTTPError, ValueError):
            pass
        return None

    with ThreadPoolExecutor(max_workers=5) as pool:
        accepted = [p for p in pool.map(send, phones) if p]
    save_alert(AlertBody(message=f"SMS accepted for {len(accepted)} of {len(body.contactIds)} contacts. "
                         "Delivery unconfirmed.", sentTo=accepted), user)
    return {"accepted": accepted}
