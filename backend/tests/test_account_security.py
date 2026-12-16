import sys
# Iteration 4: forgot/reset password, change password, account deletion, staff completed_at
import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import bcrypt
import pytest
import requests
from bson import ObjectId
from dotenv import load_dotenv
from pymongo import MongoClient

from tests.conftest import api_url

load_dotenv("/app/backend/.env")
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
T = 60


def register(prefix="acct"):
    email = f"test_{prefix}_{uuid.uuid4().hex[:8]}@example.com"
    r = requests.post(api_url("/auth/register"), json={"company_name": f"TEST_{prefix}", "email": email, "password": "Start123!"}, timeout=T)
    assert r.status_code == 200, r.text
    d = r.json()
    return email, d["token"], d["user"]


def h(tok):
    return {"Authorization": f"Bearer {tok}"}


def set_code(user_id, code, **extra):
    rdoc = mdb.password_resets.find_one({"user_id": ObjectId(user_id), "used": False}, sort=[("created_at", -1)])
    assert rdoc
    mdb.password_resets.update_one({"_id": rdoc["_id"]}, {"$set": {"code_hash": bcrypt.hashpw(code.encode(), bcrypt.gensalt()).decode(), **extra}})
    return rdoc["_id"]


def cleanup(token, pw, email=None):
    """Delete the test account via the API; if that fails (e.g. password/token changed), remove exactly this test email."""
    try:
        r = requests.delete(api_url("/account"), json={"password": pw}, headers=h(token), timeout=T)
        if r.status_code == 200:
            return
    except Exception:
        pass
    if email:
        sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts"))
        from cleanup_test_accounts import purge_test_email

        purge_test_email(email)


# Forgot password: no enumeration, doc created, rate limit
class TestForgot:
    def test_identical_response_and_doc(self):
        email, tok, user = register("forgot")
        try:
            r1 = requests.post(api_url("/auth/forgot-password"), json={"email": email}, timeout=T)
            time.sleep(1.5)  # reset code is issued in the background
            r2 = requests.post(api_url("/auth/forgot-password"), json={"email": f"nobody_{uuid.uuid4().hex[:6]}@example.com"}, timeout=T)
            time.sleep(1.5)  # reset code is issued in the background
            assert r1.status_code == r2.status_code == 200
            assert r1.json() == r2.json()
            docs = list(mdb.password_resets.find({"user_id": ObjectId(user["id"])}))
            assert len(docs) == 1
            d = docs[0]
            assert d["code_hash"].startswith("$2") and d["attempts"] == 0 and d["used"] is False
            exp = datetime.fromisoformat(d["expires_at"]) - datetime.fromisoformat(d["created_at"])
            assert timedelta(minutes=14) < exp <= timedelta(minutes=15, seconds=5)
            # second within 60s -> no new doc
            r3 = requests.post(api_url("/auth/forgot-password"), json={"email": email.upper()}, timeout=T)
            time.sleep(1.5)  # reset code is issued in the background
            assert r3.json() == r1.json()
            assert mdb.password_resets.count_documents({"user_id": ObjectId(user["id"])}) == 1
        finally:
            cleanup(tok, "Start123!", email)

    def test_invalid_email_422(self):
        r = requests.post(api_url("/auth/forgot-password"), json={"email": "notanemail"}, timeout=T)
        time.sleep(1.5)  # reset code is issued in the background
        assert r.status_code == 422

    def test_extra_fields_ignored(self):
        r = requests.post(api_url("/auth/forgot-password"), json={"email": "x@example.com", "to": "a@b.com", "html": "<b>x</b>", "subject": "x"}, timeout=T)
        time.sleep(1.5)  # reset code is issued in the background
        assert r.status_code == 200


# Reset password: wrong code, attempts, expiry, success + token invalidation
class TestReset:
    def test_wrong_attempts_then_lockout(self):
        email, tok, user = register("lock")
        pw = "Start123!"
        try:
            requests.post(api_url("/auth/forgot-password"), json={"email": email}, timeout=T)
            time.sleep(1.5)  # reset code is issued in the background
            rid = set_code(user["id"], "123456")
            for i in range(5):
                r = requests.post(api_url("/auth/reset-password"), json={"email": email, "code": "000000", "new_password": "NewPass1!"}, timeout=T)
                assert r.status_code == 400
            assert mdb.password_resets.find_one({"_id": rid})["attempts"] == 5
            r = requests.post(api_url("/auth/reset-password"), json={"email": email, "code": "123456", "new_password": "NewPass1!"}, timeout=T)
            assert r.status_code == 400
        finally:
            cleanup(tok, pw, email)

    def test_expired_fails(self):
        email, tok, user = register("exp")
        try:
            requests.post(api_url("/auth/forgot-password"), json={"email": email}, timeout=T)
            time.sleep(1.5)  # reset code is issued in the background
            set_code(user["id"], "222222", expires_at=(datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat())
            r = requests.post(api_url("/auth/reset-password"), json={"email": email, "code": "222222", "new_password": "NewPass1!"}, timeout=T)
            assert r.status_code == 400
        finally:
            cleanup(tok, "Start123!", email)

    def test_success_flow(self):
        email, tok, user = register("ok")
        new = "NewPass1!"
        try:
            requests.post(api_url("/auth/forgot-password"), json={"email": email}, timeout=T)
            time.sleep(1.5)  # reset code is issued in the background
            rid = set_code(user["id"], "654321")
            r = requests.post(api_url("/auth/reset-password"), json={"email": email, "code": "654321", "new_password": new}, timeout=T)
            assert r.status_code == 200, r.text
            ntok = r.json()["token"]
            assert requests.get(api_url("/auth/me"), headers=h(tok), timeout=T).status_code == 401
            assert requests.get(api_url("/auth/me"), headers=h(ntok), timeout=T).status_code == 200
            assert mdb.password_resets.find_one({"_id": rid})["used"] is True
            # reuse fails
            r2 = requests.post(api_url("/auth/reset-password"), json={"email": email, "code": "654321", "new_password": "Other12!"}, timeout=T)
            assert r2.status_code == 400
            assert requests.post(api_url("/auth/login"), json={"email": email, "password": "Start123!"}, timeout=T).status_code == 401
            assert requests.post(api_url("/auth/login"), json={"email": email, "password": new}, timeout=T).status_code == 200
            tok = ntok
        finally:
            cleanup(tok, new, email)

    def test_unknown_email_400(self):
        r = requests.post(api_url("/auth/reset-password"), json={"email": "nobody_zz@example.com", "code": "123456", "new_password": "NewPass1!"}, timeout=T)
        assert r.status_code == 400

    def test_bad_code_format_422(self):
        r = requests.post(api_url("/auth/reset-password"), json={"email": "x@example.com", "code": "12ab", "new_password": "NewPass1!"}, timeout=T)
        assert r.status_code == 422


# Change password
class TestChangePassword:
    def test_change(self):
        email, tok, _ = register("chg")
        pw = "Start123!"
        try:
            r = requests.post(api_url("/auth/change-password"), json={"current_password": "wrong", "new_password": "NewPass1!"}, headers=h(tok), timeout=T)
            assert r.status_code == 400
            r = requests.post(api_url("/auth/change-password"), json={"current_password": pw, "new_password": "NewPass1!"}, headers=h(tok), timeout=T)
            assert r.status_code == 200
            ntok = r.json()["token"]
            assert requests.get(api_url("/auth/me"), headers=h(tok), timeout=T).status_code == 401
            assert requests.get(api_url("/auth/me"), headers=h(ntok), timeout=T).status_code == 200
            assert requests.post(api_url("/auth/login"), json={"email": email, "password": "NewPass1!"}, timeout=T).status_code == 200
            tok, pw = ntok, "NewPass1!"
        finally:
            cleanup(tok, pw, email)

    def test_unauth(self):
        r = requests.post(api_url("/auth/change-password"), json={"current_password": "a", "new_password": "NewPass1!"}, timeout=T)
        assert r.status_code == 401

    def test_short_new_422(self):
        email, tok, _ = register("chgs")
        try:
            r = requests.post(api_url("/auth/change-password"), json={"current_password": "Start123!", "new_password": "1"}, headers=h(tok), timeout=T)
            assert r.status_code == 422
        finally:
            cleanup(tok, "Start123!", email)


# Account deletion purges all company data
class TestDeleteAccount:
    def test_delete(self):
        email, tok, user = register("del")
        cid = ObjectId(user["company_id"])
        depts = requests.get(api_url("/departments"), headers=h(tok), timeout=T).json()
        did = depts[0]["id"]
        item = requests.post(api_url(f"/departments/{did}/items"), json={"title": "TEST_task"}, headers=h(tok), timeout=T).json()
        st = requests.post(api_url("/staff"), json={"name": "TEST_staff", "department_id": did}, headers=h(tok), timeout=T).json()
        requests.put(api_url(f"/staff/{st['id']}/items/{item['id']}"), json={"checked": True}, headers=h(tok), timeout=T)
        requests.post(api_url("/forgot-password".join(["/auth", ""])), json={"email": email}, timeout=T)
        time.sleep(1.5)  # reset code is issued in the background
        mdb.files.insert_one({"company_id": cid, "storage_path": f"TEST/{uuid.uuid4()}.png", "is_deleted": False, "content_type": "image/png", "size": 1, "original_filename": "x", "created_at": "x"})
        r = requests.delete(api_url("/account"), json={"password": "wrong"}, headers=h(tok), timeout=T)
        assert r.status_code == 400
        r = requests.delete(api_url("/account"), json={"password": "Start123!"}, headers=h(tok), timeout=T)
        assert r.status_code == 200
        assert mdb.companies.count_documents({"_id": cid}) == 0
        assert mdb.users.count_documents({"company_id": cid}) == 0
        for c in ("staff", "departments", "checklist_items", "signoffs"):
            assert mdb[c].count_documents({"company_id": cid}) == 0, c
        assert mdb.password_resets.count_documents({"user_id": ObjectId(user["id"])}) == 0
        assert mdb.files.count_documents({"company_id": cid, "is_deleted": False}) == 0
        assert requests.get(api_url("/auth/me"), headers=h(tok), timeout=T).status_code == 401
        assert requests.post(api_url("/auth/login"), json={"email": email, "password": "Start123!"}, timeout=T).status_code == 401
        mdb.files.delete_many({"company_id": cid, "storage_path": {"$regex": "^TEST/"}})

    def test_unauth(self):
        r = requests.delete(api_url("/account"), json={"password": "x"}, timeout=T)
        assert r.status_code == 401


# completed_at on staff list/detail
class TestCompletedAt:
    def test_completed_toggle(self):
        email, tok, _ = register("cert")
        try:
            did = requests.get(api_url("/departments"), headers=h(tok), timeout=T).json()[0]["id"]
            i1 = requests.post(api_url(f"/departments/{did}/items"), json={"title": "TEST_a"}, headers=h(tok), timeout=T).json()
            i2 = requests.post(api_url(f"/departments/{did}/items"), json={"title": "TEST_b"}, headers=h(tok), timeout=T).json()
            st = requests.post(api_url("/staff"), json={"name": "TEST_s", "department_id": did}, headers=h(tok), timeout=T).json()
            d = requests.put(api_url(f"/staff/{st['id']}/items/{i1['id']}"), json={"checked": True}, headers=h(tok), timeout=T).json()
            assert d["completed_at"] is None
            d = requests.put(api_url(f"/staff/{st['id']}/items/{i2['id']}"), json={"checked": True}, headers=h(tok), timeout=T).json()
            latest = max(i["signed_at"] for i in d["items"])
            assert d["completed_at"] == latest and d["percent"] == 100
            lst = [s for s in requests.get(api_url("/staff"), headers=h(tok), timeout=T).json() if s["id"] == st["id"]][0]
            assert lst["completed_at"] == latest
            requests.post(api_url(f"/departments/{did}/items"), json={"title": "TEST_c"}, headers=h(tok), timeout=T)
            d = requests.get(api_url(f"/staff/{st['id']}"), headers=h(tok), timeout=T).json()
            assert d["completed_at"] is None and d["percent"] == 67
            lst = [s for s in requests.get(api_url("/staff"), headers=h(tok), timeout=T).json() if s["id"] == st["id"]][0]
            assert lst["completed_at"] is None
        finally:
            cleanup(tok, "Start123!", email)
