# Iteration 7: multiple leidinggevenden (owner/manager roles, invite code, join, rate limit, isolation, removal)
import io
import random
import time
import uuid

import pytest
import requests

from tests.conftest import api_url

PW = "Test1234!"
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def uniq(prefix):
    return f"test_{prefix}_{uuid.uuid4().hex[:8]}@example.com"


def fake_ip():
    return f"10.{random.randint(1, 250)}.{random.randint(1, 250)}.{random.randint(1, 250)}"


def H(tok, ip=None):
    h = {"Authorization": f"Bearer {tok}"}
    if ip:
        h["X-Forwarded-For"] = ip
    return h


def register(name="Eva", company="TEST_Zaak"):
    email = uniq("own")
    r = requests.post(api_url("/auth/register"), json={"company_name": company, "email": email, "password": PW, "name": name}, timeout=60)
    assert r.status_code == 200, r.text
    d = r.json()
    return {"email": email, "token": d["token"], "user": d["user"]}


def join(code, name="TEST_Mgr", email=None, ip=None):
    email = email or uniq("mgr")
    r = requests.post(api_url("/auth/join"), json={"name": name, "email": email, "password": PW, "code": code},
                      headers={"X-Forwarded-For": ip or fake_ip()}, timeout=60)
    return r, email


def delete_account(tok):
    try:
        requests.delete(api_url("/account"), json={"password": PW}, headers=H(tok), timeout=60)
    except Exception:
        pass


@pytest.fixture(scope="module")
def world():
    a = register("Eva", "TEST_A")
    b = register("Bram", "TEST_B")
    team_a = requests.get(api_url("/team"), headers=H(a["token"]), timeout=60).json()
    r, memail = join(team_a["invite_code"].lower(), name="TEST_Sanne")
    assert r.status_code == 200, r.text
    m = {"email": memail, "token": r.json()["token"], "user": r.json()["user"]}
    w = {"a": a, "b": b, "m": m, "code_a": team_a["invite_code"]}
    yield w
    delete_account(m["token"])
    delete_account(a["token"])
    delete_account(b["token"])


class TestRegisterJoin:
    def test_owner_role_and_team(self, world):
        a = world["a"]
        assert a["user"]["role"] == "owner" and a["user"]["name"] == "Eva"
        t = requests.get(api_url("/team"), headers=H(a["token"]), timeout=60).json()
        assert len(t["invite_code"]) == 8 and all(c in ALPHABET for c in t["invite_code"])
        assert t["members"][0]["role"] == "owner" and t["members"][0]["email"] == a["email"]
        assert any(x["role"] == "manager" and x["name"] == "TEST_Sanne" for x in t["members"])

    def test_standard_tasks_seeded(self, world):
        deps = requests.get(api_url("/departments"), headers=H(world["a"]["token"]), timeout=60).json()
        counts = {}
        for d in deps:
            items = requests.get(api_url(f"/departments/{d['id']}/items"), headers=H(world["a"]["token"]), timeout=60).json()
            counts[d["name"]] = len(items)
        assert counts.get("Keuken") == 12 and counts.get("Bediening") == 12, counts

    def test_join_lowercase_manager_same_company(self, world):
        assert world["m"]["user"]["role"] == "manager"
        assert world["m"]["user"]["company_id"] == world["a"]["user"]["company_id"]

    def test_join_invalid_code_400(self):
        r, _ = join("ZZZZZZZZ")
        assert r.status_code == 400 and "code" in r.json()["detail"].lower()

    def test_join_existing_email_400(self, world):
        r, _ = join(world["code_a"], email=world["a"]["email"])
        assert r.status_code == 400 and "geregistreerd" in r.json()["detail"]

    def test_login_manager(self, world):
        r = requests.post(api_url("/auth/login"), json={"email": world["m"]["email"], "password": PW}, timeout=60)
        assert r.status_code == 200 and r.json()["user"]["role"] == "manager"


class TestIsolationAndPermissions:
    def test_manager_sees_only_a(self, world):
        m, a, b = world["m"], world["a"], world["b"]
        dm = sorted(d["id"] for d in requests.get(api_url("/departments"), headers=H(m["token"]), timeout=60).json())
        da = sorted(d["id"] for d in requests.get(api_url("/departments"), headers=H(a["token"]), timeout=60).json())
        assert dm == da
        tb = requests.get(api_url("/team"), headers=H(b["token"]), timeout=60).json()
        assert tb["invite_code"] != world["code_a"]
        assert all(x["email"] != m["email"] for x in tb["members"])

    def test_manager_cannot_access_b_staff(self, world):
        b, m = world["b"], world["m"]
        dep_b = requests.get(api_url("/departments"), headers=H(b["token"]), timeout=60).json()[0]["id"]
        s = requests.post(api_url("/staff"), json={"name": "TEST_StaffB", "department_id": dep_b}, headers=H(b["token"]), timeout=60)
        assert s.status_code == 200, s.text
        sid = s.json()["id"]
        assert requests.get(api_url(f"/staff/{sid}"), headers=H(m["token"]), timeout=60).status_code == 404
        assert all(x["id"] != sid for x in requests.get(api_url("/staff"), headers=H(m["token"]), timeout=60).json())

    def test_manager_owner_only_403(self, world):
        tok = world["m"]["token"]
        owner_id = world["a"]["user"]["id"]
        assert requests.get(api_url("/team"), headers=H(tok), timeout=60).status_code == 200
        assert requests.post(api_url("/team/code"), headers=H(tok), timeout=60).status_code == 403
        assert requests.delete(api_url(f"/team/{owner_id}"), headers=H(tok), timeout=60).status_code == 403
        png = b"\x89PNG\r\n\x1a\n" + b"0" * 50
        for kind in ("logo", "background"):
            r = requests.post(api_url(f"/settings/{kind}"), files={"file": ("x.png", io.BytesIO(png), "image/png")}, headers=H(tok), timeout=60)
            assert r.status_code == 403, (kind, r.status_code)
            assert requests.delete(api_url(f"/settings/{kind}"), headers=H(tok), timeout=60).status_code == 403
        assert requests.get(api_url("/settings/logo/data-uri"), headers=H(tok), timeout=60).status_code == 200

    def test_signoff_by_manager_name_and_profile(self, world):
        m, a = world["m"], world["a"]
        dep = requests.get(api_url("/departments"), headers=H(m["token"]), timeout=60).json()[0]["id"]
        s = requests.post(api_url("/staff"), json={"name": "TEST_StaffA", "department_id": dep}, headers=H(m["token"]), timeout=60).json()
        item = s["items"][0]["id"] if s.get("items") else requests.get(api_url(f"/staff/{s['id']}"), headers=H(m["token"]), timeout=60).json()["items"][0]["id"]
        r = requests.put(api_url(f"/staff/{s['id']}/items/{item}"), json={"checked": True}, headers=H(m["token"]), timeout=60)
        assert r.status_code == 200
        d = requests.get(api_url(f"/staff/{s['id']}"), headers=H(a["token"]), timeout=60).json()
        it = next(x for x in d["items"] if x["id"] == item)
        assert it["signed_by_name"] == "TEST_Sanne"
        p = requests.patch(api_url("/auth/me"), json={"name": "TEST_Sanne2"}, headers=H(m["token"]), timeout=60)
        assert p.status_code == 200 and p.json()["name"] == "TEST_Sanne2"
        assert requests.get(api_url("/auth/me"), headers=H(m["token"]), timeout=60).json()["name"] == "TEST_Sanne2"

    def test_reminders_shared_company_wide(self, world):
        m, a = world["m"], world["a"]
        cur = requests.get(api_url("/settings"), headers=H(a["token"]), timeout=60).json()
        rem = cur.get("reminders") or {}
        r = requests.put(api_url("/settings/reminders"), json={**rem, "enabled": True}, headers=H(m["token"]), timeout=60)
        assert r.status_code in (200, 422), r.text
        if r.status_code == 200:
            assert requests.get(api_url("/settings"), headers=H(a["token"]), timeout=60).json()["reminders"]["enabled"] is True


class TestOwnerActions:
    def test_regenerate_code_invalidates_old(self):
        a = register("Own", "TEST_C")
        try:
            old = requests.get(api_url("/team"), headers=H(a["token"]), timeout=60).json()["invite_code"]
            new = requests.post(api_url("/team/code"), headers=H(a["token"]), timeout=60)
            assert new.status_code == 200 and new.json()["invite_code"] != old
            r, _ = join(old)
            assert r.status_code == 400
            r2, _ = join(new.json()["invite_code"])
            assert r2.status_code == 200
            delete_account(r2.json()["token"])
        finally:
            delete_account(a["token"])

    def test_remove_manager_and_self(self):
        a = register("Own", "TEST_D")
        try:
            code = requests.get(api_url("/team"), headers=H(a["token"]), timeout=60).json()["invite_code"]
            r, memail = join(code)
            mtok, mid = r.json()["token"], r.json()["user"]["id"]
            assert requests.delete(api_url(f"/team/{a['user']['id']}"), headers=H(a["token"]), timeout=60).status_code == 404
            d = requests.delete(api_url(f"/team/{mid}"), headers=H(a["token"]), timeout=60)
            assert d.status_code == 200 and all(x["id"] != mid for x in d.json()["members"])
            assert requests.get(api_url("/auth/me"), headers=H(mtok), timeout=60).status_code == 401
            assert requests.post(api_url("/auth/login"), json={"email": memail, "password": PW}, timeout=60).status_code == 401
        finally:
            delete_account(a["token"])

    def test_manager_delete_own_login_keeps_company(self):
        a = register("Own", "TEST_E")
        try:
            code = requests.get(api_url("/team"), headers=H(a["token"]), timeout=60).json()["invite_code"]
            r, memail = join(code)
            mtok = r.json()["token"]
            assert requests.delete(api_url("/account"), json={"password": PW}, headers=H(mtok), timeout=60).status_code == 200
            assert requests.get(api_url("/auth/me"), headers=H(a["token"]), timeout=60).status_code == 200
            assert len(requests.get(api_url("/departments"), headers=H(a["token"]), timeout=60).json()) >= 2
            t = requests.get(api_url("/team"), headers=H(a["token"]), timeout=60).json()
            assert len(t["members"]) == 1
        finally:
            r = requests.delete(api_url("/account"), json={"password": PW}, headers=H(a["token"]), timeout=60)
            assert r.status_code == 200
            assert requests.post(api_url("/auth/login"), json={"email": a["email"], "password": PW}, timeout=60).status_code == 401


class TestRateLimit:
    def test_sixth_wrong_attempt_429_per_ip(self):
        ip = fake_ip()
        codes = [join("WRONGCD" + str(i), ip=ip)[0].status_code for i in range(6)]
        assert codes[:5] == [400] * 5 and codes[5] == 429, codes

    def test_sixth_wrong_attempt_429_per_email(self):
        email = uniq("rl")
        codes = [join("WRONGCD" + str(i), email=email, ip=fake_ip())[0].status_code for i in range(6)]
        assert codes[5] == 429, codes
