"""Iteration 5: reminders (settings, test send, slot logic, tick claim), push register, company logo, sign-off notes."""
import asyncio
import os
import sys
import time
import uuid
from datetime import datetime, timezone

import pytest
import requests

from tests.conftest import api_url
from tests.test_horeca_api import _png

T = 60
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dotenv import load_dotenv  # noqa: E402

load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env"))


_EMAILS: dict[str, str] = {}


def _reg():
    email = f"test_{uuid.uuid4().hex[:10]}@example.com"
    r = requests.post(api_url("/auth/register"), json={"company_name": f"TEST_Co {email}", "email": email, "password": "Test1234!"}, timeout=T)
    assert r.status_code == 200, r.text
    d = r.json()
    _EMAILS[d["token"]] = email
    return {"Authorization": f"Bearer {d['token']}"}, d["token"], d["user"]["company_id"]


def _del(h):
    r = requests.delete(api_url("/account"), json={"password": "Test1234!"}, headers=h, timeout=T)
    email = _EMAILS.get(h["Authorization"].split(" ", 1)[1])
    if r.status_code != 200 and email:
        sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts"))
        from cleanup_test_accounts import purge_test_email

        purge_test_email(email)


@pytest.fixture(scope="module")
def acc():
    h, tok, cid = _reg()
    yield h, tok, cid
    _del(h)


@pytest.fixture(scope="module")
def other():
    h, tok, cid = _reg()
    yield h, tok, cid
    _del(h)


def _dept(h):
    return requests.get(api_url("/departments"), headers=h, timeout=T).json()[0]["id"]


# --- Reminder settings
class TestReminderSettings:
    def test_defaults(self, acc):
        s = requests.get(api_url("/settings"), headers=acc[0], timeout=T).json()
        assert s["logo_url"] is None
        assert s["reminders"] == {"enabled": False, "frequency": "weekly", "weekday": 0, "time": "09:00", "timezone": "Europe/Amsterdam"}

    @pytest.mark.parametrize("bad", [
        {"time": "24:00"}, {"time": "9:00"}, {"weekday": 7}, {"weekday": -1}, {"frequency": "monthly"}, {"timezone": "Mars/Base"},
    ])
    def test_validation(self, acc, bad):
        body = {"enabled": True, "frequency": "daily", "weekday": 2, "time": "08:30", "timezone": "Europe/Amsterdam", **bad}
        r = requests.put(api_url("/settings/reminders"), json=body, headers=acc[0], timeout=T)
        assert r.status_code == 422, (bad, r.status_code, r.text)

    def test_persist(self, acc):
        body = {"enabled": True, "frequency": "weekly", "weekday": 4, "time": "17:30", "timezone": "America/New_York"}
        r = requests.put(api_url("/settings/reminders"), json=body, headers=acc[0], timeout=T)
        assert r.status_code == 200 and r.json()["reminders"] == body
        assert requests.get(api_url("/settings"), headers=acc[0], timeout=T).json()["reminders"] == body

    def test_requires_auth(self):
        assert requests.put(api_url("/settings/reminders"), json={}, timeout=T).status_code == 401


# --- Test reminder statuses
class TestReminderSend:
    def test_flow(self, acc):
        h = acc[0]
        r = requests.post(api_url("/reminders/test"), headers=h, timeout=T).json()
        assert r["status"] == "no_staff" and "medewerkers" in r["message"]
        did = _dept(h)
        it = requests.post(api_url(f"/departments/{did}/items"), json={"title": "TEST_taak"}, headers=h, timeout=T).json()
        s1 = requests.post(api_url("/staff"), json={"name": "TEST_A", "department_id": did}, headers=h, timeout=T).json()
        s2 = requests.post(api_url("/staff"), json={"name": "TEST_B", "department_id": did}, headers=h, timeout=T).json()
        r = requests.post(api_url("/reminders/test"), headers=h, timeout=T).json()
        # placeholder push key -> error with Dutch message
        assert r["status"] == "error", r
        assert "gepubliceerd" in r["message"] or "Push" in r["message"], r
        for s in (s1, s2):
            requests.put(api_url(f"/staff/{s['id']}/items/{it['id']}"), json={"checked": True}, headers=h, timeout=T)
        r = requests.post(api_url("/reminders/test"), headers=h, timeout=T).json()
        assert r["status"] == "all_trained", r

    def test_message_text(self):
        import server
        assert server.reminder_message(3) == "3 medewerkers zijn nog niet volledig opgeleid – ga verder met de inwerklijsten."
        assert server.reminder_message(1).startswith("1 medewerker is nog")


# --- Push register
class TestPushRegister:
    def test_requires_auth(self):
        r = requests.post(api_url("/push/register"), json={"platform": "android", "device_token": "x" * 20}, timeout=T)
        assert r.status_code == 401

    def test_placeholder_503(self, acc):
        r = requests.post(api_url("/push/register"), json={"user_id": "u1", "platform": "android", "device_token": "x" * 20}, headers=acc[0], timeout=T)
        assert r.status_code == 503, r.text
        assert "gepubliceerd" in r.json()["detail"]

    def test_validation(self, acc):
        r = requests.post(api_url("/push/register"), json={"platform": "web", "device_token": "x" * 20}, headers=acc[0], timeout=T)
        assert r.status_code == 422


# --- reminder_slot unit tests
class TestReminderSlot:
    def test_daily_window(self):
        from server import ReminderSettings, reminder_slot
        r = ReminderSettings(enabled=True, frequency="daily", time="09:00", timezone="Europe/Amsterdam")
        # 2026-12-07 08:10 UTC = 09:10 Amsterdam (CET)
        assert reminder_slot(r, datetime(2026, 12, 7, 8, 10, tzinfo=timezone.utc)) == "daily-2026-12-07"
        assert reminder_slot(r, datetime(2026, 12, 7, 7, 59, tzinfo=timezone.utc)) is None
        assert reminder_slot(r, datetime(2026, 12, 7, 8, 30, tzinfo=timezone.utc)) is None
        assert reminder_slot(r, datetime(2026, 12, 7, 8, 0, tzinfo=timezone.utc)) == "daily-2026-12-07"
        # summer time (CEST, UTC+2)
        assert reminder_slot(r, datetime(2026, 7, 1, 7, 5, tzinfo=timezone.utc)) == "daily-2026-07-01"

    def test_weekly(self):
        from server import ReminderSettings, reminder_slot
        r = ReminderSettings(enabled=True, frequency="weekly", weekday=0, time="09:00", timezone="Europe/Amsterdam")
        assert reminder_slot(r, datetime(2026, 12, 7, 8, 10, tzinfo=timezone.utc)) == "weekly-2026-12-07"  # Monday
        assert reminder_slot(r, datetime(2026, 12, 8, 8, 10, tzinfo=timezone.utc)) is None  # Tuesday

    def test_timezone_date_shift(self):
        from server import ReminderSettings, reminder_slot
        r = ReminderSettings(enabled=True, frequency="weekly", weekday=1, time="07:00", timezone="Asia/Tokyo")
        # Mon 22:10 UTC = Tue 07:10 Tokyo
        assert reminder_slot(r, datetime(2026, 12, 7, 22, 10, tzinfo=timezone.utc)) == "weekly-2026-12-08"


# --- reminder_tick claims slot once (scoped to the test company)
class TestReminderTick:
    def test_claims_once(self, acc):
        import server
        from bson import ObjectId
        h, _, cid = acc
        now_local = datetime.now(timezone.utc).astimezone(server.ZoneInfo("Europe/Amsterdam"))
        body = {"enabled": True, "frequency": "daily", "weekday": 0, "time": now_local.strftime("%H:%M"), "timezone": "Europe/Amsterdam"}
        assert requests.put(api_url("/settings/reminders"), json=body, headers=h, timeout=T).status_code == 200
        calls = []

        async def fake_send(company_id, slot=None):
            calls.append((company_id, slot))
            return "sent"

        async def run():
            from motor.motor_asyncio import AsyncIOMotorClient
            cli = AsyncIOMotorClient(os.environ["MONGO_URL"])
            real = cli[os.environ["DB_NAME"]]

            class Coll:
                def __getattr__(self, n):
                    return getattr(real.companies, n)

                def find(self, q, *a, **k):
                    return real.companies.find({**q, "_id": ObjectId(cid)}, *a, **k)

            class DB:
                companies = Coll()

            orig_db, orig_send = server.db, server.send_company_reminder
            server.db, server.send_company_reminder = DB(), fake_send
            try:
                await server.reminder_tick()
                await server.reminder_tick()
                doc = await real.companies.find_one({"_id": ObjectId(cid)})
            finally:
                server.db, server.send_company_reminder = orig_db, orig_send
                cli.close()
            return doc

        doc = asyncio.run(run())
        assert len(calls) == 1, calls
        assert calls[0][1] == doc["reminder_last_slot"] and calls[0][1].startswith("daily-")


# --- Logo upload / data-uri / isolation / delete
class TestLogo:
    def test_flow(self, acc, other):
        h, tok, cid = acc
        bad = requests.post(api_url("/settings/logo"), files={"file": ("x.pdf", b"%PDF-1.4", "application/pdf")}, headers=h, timeout=T)
        assert bad.status_code == 415
        r = requests.post(api_url("/settings/logo"), files={"file": ("logo.png", _png(), "image/png")}, headers=h, timeout=T)
        assert r.status_code == 200, r.text
        url = r.json()["logo_url"]
        assert url.startswith("/api/files/") and "/logos/" in url and "key" not in r.text.lower()
        path = url[len("/api/files/"):]
        assert not path.startswith("/") and not path.startswith("your-app-name")
        f = requests.get(api_url(f"/files/{path}"), headers=h, timeout=T)
        assert f.status_code == 200 and f.content == _png() and f.headers["content-type"] == "image/png"
        assert requests.get(api_url(f"/files/{path}"), headers=other[0], timeout=T).status_code == 404
        assert requests.get(api_url(f"/files/{path}"), timeout=T).status_code == 401
        du = requests.get(api_url("/settings/logo/data-uri"), headers=h, timeout=T).json()["data_uri"]
        assert du.startswith("data:image/png;base64,")
        _r = requests.get(api_url("/settings/logo/data-uri"), headers=other[0], timeout=T); print("DBG", _r.status_code, _r.text)
        assert _r.json()["data_uri"] is None
        d = requests.delete(api_url("/settings/logo"), headers=h, timeout=T)
        assert d.status_code == 200 and d.json()["logo_url"] is None
        assert requests.get(api_url(f"/files/{path}"), headers=h, timeout=T).status_code == 404
        assert requests.get(api_url("/settings/logo/data-uri"), headers=h, timeout=T).json()["data_uri"] is None

    def test_account_delete_soft_deletes_logo(self):
        h, tok, cid = _reg()
        r = requests.post(api_url("/settings/logo"), files={"file": ("logo.png", _png(), "image/png")}, headers=h, timeout=T)
        path = r.json()["logo_url"][len("/api/files/"):]
        assert requests.delete(api_url("/account"), json={"password": "Test1234!"}, headers=h, timeout=T).status_code == 200
        from pymongo import MongoClient
        from bson import ObjectId
        mc = MongoClient(os.environ["MONGO_URL"])
        doc = mc[os.environ["DB_NAME"]].files.find_one({"storage_path": path})
        assert doc and doc["is_deleted"] is True and doc["company_id"] == ObjectId(cid)
        assert mc[os.environ["DB_NAME"]].companies.find_one({"_id": ObjectId(cid)}) is None


# --- Sign-off notes
class TestNotes:
    def test_flow(self, acc, other):
        h = acc[0]
        did = _dept(h)
        it = requests.post(api_url(f"/departments/{did}/items"), json={"title": "TEST_notitie_taak"}, headers=h, timeout=T).json()
        s = requests.post(api_url("/staff"), json={"name": "TEST_Note", "department_id": did}, headers=h, timeout=T).json()
        u = api_url(f"/staff/{s['id']}/items/{it['id']}")
        r = requests.put(u + "/note", json={"note": "hoi"}, headers=h, timeout=T)
        assert r.status_code == 400 and "Teken" in r.json()["detail"]
        requests.put(u, json={"checked": True}, headers=h, timeout=T)
        r = requests.put(u + "/note", json={"note": "  Goed gedaan  "}, headers=h, timeout=T)
        assert r.status_code == 200
        assert next(i for i in r.json()["items"] if i["id"] == it["id"])["note"] == "Goed gedaan"
        g = requests.get(api_url(f"/staff/{s['id']}"), headers=h, timeout=T).json()
        assert next(i for i in g["items"] if i["id"] == it["id"])["note"] == "Goed gedaan"
        assert requests.put(u + "/note", json={"note": "x" * 301}, headers=h, timeout=T).status_code == 422
        assert requests.put(u + "/note", json={"note": "x" * 300}, headers=h, timeout=T).status_code == 200
        r = requests.put(u + "/note", json={"note": "   "}, headers=h, timeout=T)
        assert next(i for i in r.json()["items"] if i["id"] == it["id"])["note"] is None
        requests.put(u + "/note", json={"note": "weer"}, headers=h, timeout=T)
        # isolation
        assert requests.put(u + "/note", json={"note": "hack"}, headers=other[0], timeout=T).status_code == 404
        assert requests.put(api_url(f"/staff/{s['id']}/items/notanid/note"), json={"note": "a"}, headers=h, timeout=T).status_code == 404
        # untick removes note; re-tick has no note
        requests.put(u, json={"checked": False}, headers=h, timeout=T)
        r = requests.put(u, json={"checked": True}, headers=h, timeout=T).json()
        it_out = next(i for i in r["items"] if i["id"] == it["id"])
        assert it_out["signed_off"] is True and it_out["note"] is None
