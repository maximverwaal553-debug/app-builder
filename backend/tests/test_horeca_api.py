# Horeca Checklijst API regression tests: auth, checklist seed, staff CRUD, toggle, overview, isolation
import uuid

import pytest
import requests

from .conftest import api_url


def _register(prefix="TEST_"):
    email = f"{prefix.lower()}{uuid.uuid4().hex[:10]}@example.com"
    r = requests.post(api_url("/auth/register"), json={"company_name": f"{prefix}Company", "email": email, "password": "Test1234!"})
    assert r.status_code == 200, r.text
    d = r.json()
    return {"email": email, "token": d["token"], "user": d["user"], "h": {"Authorization": f"Bearer {d['token']}"}}


@pytest.fixture(scope="module")
def acc_a():
    return _register("TEST_A")


@pytest.fixture(scope="module")
def acc_b():
    return _register("TEST_B")


# --- Auth ---
class TestAuth:
    def test_register_returns_token_user(self, acc_a):
        assert acc_a["user"]["company_name"] == "TEST_ACompany"
        assert acc_a["user"]["email"] == acc_a["email"]
        assert "password_hash" not in acc_a["user"]

    def test_register_duplicate_400(self, acc_a):
        r = requests.post(api_url("/auth/register"), json={"company_name": "X", "email": acc_a["email"].upper(), "password": "Test1234!"})
        assert r.status_code == 400
        assert "geregistreerd" in r.json()["detail"]

    @pytest.mark.parametrize("body", [
        {"company_name": "X", "email": "not-an-email", "password": "Test1234!"},
        {"company_name": "   ", "email": "x@example.com", "password": "Test1234!"},
        {"company_name": "X", "email": "y@example.com", "password": "123"},
        {"email": "z@example.com", "password": "Test1234!"},
    ])
    def test_register_invalid_422(self, body):
        assert requests.post(api_url("/auth/register"), json=body).status_code == 422

    def test_login_success_seeded_manager(self):
        r = requests.post(api_url("/auth/login"), json={"email": "manager@dehaven.nl", "password": "Test1234!"})
        assert r.status_code == 200
        assert r.json()["user"]["company_name"]

    def test_login_case_insensitive_email(self, acc_a):
        r = requests.post(api_url("/auth/login"), json={"email": acc_a["email"].upper(), "password": "Test1234!"})
        assert r.status_code == 200

    def test_login_wrong_password_401(self, acc_a):
        r = requests.post(api_url("/auth/login"), json={"email": acc_a["email"], "password": "wrongpw"})
        assert r.status_code == 401

    def test_login_unknown_email_401(self):
        r = requests.post(api_url("/auth/login"), json={"email": "nobody_xyz@example.com", "password": "wrongpw"})
        assert r.status_code == 401

    def test_me(self, acc_a):
        r = requests.get(api_url("/auth/me"), headers=acc_a["h"])
        assert r.status_code == 200 and r.json()["email"] == acc_a["email"]

    @pytest.mark.parametrize("path", ["/auth/me", "/staff", "/checklist", "/overview"])
    def test_unauthenticated_401(self, path):
        assert requests.get(api_url(path)).status_code == 401

    def test_bad_token_401(self):
        assert requests.get(api_url("/auth/me"), headers={"Authorization": "Bearer garbage"}).status_code == 401


# --- Checklist seed ---
class TestChecklist:
    def test_seed_12_12(self, acc_a):
        items = requests.get(api_url("/checklist"), headers=acc_a["h"]).json()
        assert len([i for i in items if i["department"] == "keuken"]) == 12
        assert len([i for i in items if i["department"] == "bediening"]) == 12

    def test_filter_department(self, acc_a):
        items = requests.get(api_url("/checklist?department=keuken"), headers=acc_a["h"]).json()
        assert len(items) == 12 and all(i["department"] == "keuken" for i in items)

    def test_companies_have_own_items(self, acc_a, acc_b):
        a = {i["id"] for i in requests.get(api_url("/checklist"), headers=acc_a["h"]).json()}
        b = {i["id"] for i in requests.get(api_url("/checklist"), headers=acc_b["h"]).json()}
        assert a and b and not (a & b)


# --- Staff CRUD + toggle + overview ---
class TestStaffFlow:
    def test_full_flow(self, acc_a, acc_b):
        h = acc_a["h"]
        # validation
        assert requests.post(api_url("/staff"), headers=h, json={"name": " ", "department": "keuken"}).status_code == 422
        assert requests.post(api_url("/staff"), headers=h, json={"name": "X", "department": "bar"}).status_code == 422
        # create
        k = requests.post(api_url("/staff"), headers=h, json={"name": "TEST_Kok", "department": "keuken"}).json()
        b = requests.post(api_url("/staff"), headers=h, json={"name": "TEST_Ober", "department": "bediening"}).json()
        assert k["total"] == 12 and k["percent"] == 0 and k["completed"] == 0
        lst = requests.get(api_url("/staff"), headers=h).json()
        assert {s["id"] for s in lst} >= {k["id"], b["id"]}
        # detail
        d = requests.get(api_url(f"/staff/{k['id']}"), headers=h).json()
        assert len(d["items"]) == 12 and all(not i["signed_off"] for i in d["items"])
        items = d["items"]
        # toggle 3 on
        for it in items[:3]:
            r = requests.put(api_url(f"/staff/{k['id']}/items/{it['id']}"), headers=h, json={"checked": True})
            assert r.status_code == 200
        d = r.json()
        assert d["completed"] == 3 and d["percent"] == 25
        signed = [i for i in d["items"] if i["signed_off"]]
        assert all(i["signed_at"] and i["signed_by"] == acc_a["email"] for i in signed)
        # idempotent check (signed_at preserved)
        first_at = signed[0]["signed_at"]
        d2 = requests.put(api_url(f"/staff/{k['id']}/items/{items[0]['id']}"), headers=h, json={"checked": True}).json()
        assert d2["completed"] == 3
        assert next(i for i in d2["items"] if i["id"] == items[0]["id"])["signed_at"] == first_at
        # untick
        d3 = requests.put(api_url(f"/staff/{k['id']}/items/{items[2]['id']}"), headers=h, json={"checked": False}).json()
        assert d3["completed"] == 2 and d3["percent"] == 17
        u = next(i for i in d3["items"] if i["id"] == items[2]["id"])
        assert u["signed_off"] is False and u["signed_at"] is None
        # wrong-department item -> 404
        bed_item = requests.get(api_url("/checklist?department=bediening"), headers=h).json()[0]
        assert requests.put(api_url(f"/staff/{k['id']}/items/{bed_item['id']}"), headers=h, json={"checked": True}).status_code == 404
        assert requests.put(api_url(f"/staff/{k['id']}/items/badid"), headers=h, json={"checked": True}).status_code == 404
        assert requests.put(api_url(f"/staff/{k['id']}/items/{items[0]['id']}"), headers=h, json={}).status_code == 422
        # list persisted
        row = next(s for s in requests.get(api_url("/staff"), headers=h).json() if s["id"] == k["id"])
        assert row["completed"] == 2 and row["percent"] == 17
        # overview math: keuken 2/12 , bediening 0/12, overall 2/24 = 8
        ov = requests.get(api_url("/overview"), headers=h).json()
        assert ov["total_staff"] == 2
        assert ov["keuken"]["staff_count"] == 1 and ov["keuken"]["percent"] == 17
        assert ov["bediening"]["staff_count"] == 1 and ov["bediening"]["percent"] == 0
        assert ov["overall_percent"] == 8
        # complete bediening fully -> completed_staff 1
        for it in requests.get(api_url(f"/staff/{b['id']}"), headers=h).json()["items"]:
            requests.put(api_url(f"/staff/{b['id']}/items/{it['id']}"), headers=h, json={"checked": True})
        ov = requests.get(api_url("/overview"), headers=h).json()
        assert ov["bediening"]["percent"] == 100 and ov["bediening"]["completed_staff"] == 1
        assert ov["overall_percent"] == round(14 * 100 / 24)

        # isolation: B can't see/modify A's data
        hb = acc_b["h"]
        assert requests.get(api_url("/staff"), headers=hb).json() == []
        assert requests.get(api_url(f"/staff/{k['id']}"), headers=hb).status_code == 404
        assert requests.put(api_url(f"/staff/{k['id']}/items/{items[0]['id']}"), headers=hb, json={"checked": False}).status_code == 404
        assert requests.delete(api_url(f"/staff/{k['id']}"), headers=hb).status_code == 404
        ovb = requests.get(api_url("/overview"), headers=hb).json()
        assert ovb["total_staff"] == 0 and ovb["overall_percent"] == 0
        # B creating staff then trying A's item id on own staff -> 404
        bs = requests.post(api_url("/staff"), headers=hb, json={"name": "TEST_BKok", "department": "keuken"}).json()
        assert requests.put(api_url(f"/staff/{bs['id']}/items/{items[0]['id']}"), headers=hb, json={"checked": True}).status_code == 404
        # A still intact
        assert requests.get(api_url(f"/staff/{k['id']}"), headers=h).json()["completed"] == 2

        # delete -> 404
        for sid, hh in [(k["id"], h), (b["id"], h), (bs["id"], hb)]:
            assert requests.delete(api_url(f"/staff/{sid}"), headers=hh).status_code == 200
            assert requests.get(api_url(f"/staff/{sid}"), headers=hh).status_code == 404
        assert requests.get(api_url("/staff/notanid"), headers=h).status_code == 404
