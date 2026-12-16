# Iteration 9: plan + staff limit (GET /plan, 402 on add/restore, set_plan script, /plan/verify 501) and owner transfer (make-owner)
import subprocess
import uuid

import pytest
import requests

from tests.conftest import api_url

PW = "Test1234!"


def uniq(p):
    return f"test_{p}_{uuid.uuid4().hex[:8]}@example.com"


def H(tok):
    return {"Authorization": f"Bearer {tok}"}


def register(name, company):
    email = uniq("own")
    r = requests.post(api_url("/auth/register"), json={"company_name": company, "email": email, "password": PW, "name": name}, timeout=60)
    assert r.status_code == 200, r.text
    return {"email": email, "token": r.json()["token"], "user": r.json()["user"]}


def join(code, name):
    email = uniq("mgr")
    r = requests.post(api_url("/auth/join"), json={"name": name, "email": email, "password": PW, "code": code}, timeout=60)
    assert r.status_code == 200, r.text
    return {"email": email, "token": r.json()["token"], "user": r.json()["user"]}


def set_plan(email, plan):
    out = subprocess.run(["python", "scripts/set_plan.py", "--email", email, "--plan", plan, "--apply"], cwd="/app/backend",
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    return out.stdout


def dept_id(tok):
    deps = requests.get(api_url("/departments"), headers=H(tok), timeout=60).json()
    if deps:
        return deps[0]["id"]
    r = requests.post(api_url("/departments"), json={"name": "TEST_Bar"}, headers=H(tok), timeout=60)
    assert r.status_code == 200, r.text
    return r.json()["id"]


def add_staff(tok, did, name):
    return requests.post(api_url("/staff"), json={"name": name, "department_id": did}, headers=H(tok), timeout=60)


@pytest.fixture(scope="module")
def world():
    o = register("TEST_Olga", "TEST_PlanZaak")
    code = requests.get(api_url("/team"), headers=H(o["token"]), timeout=60).json()["invite_code"]
    m = join(code, "TEST_Mart")
    other = register("TEST_Other", "TEST_OtherZaak")
    w = {"owner": o, "mgr": m, "other": other}
    yield w
    for acc in (w["mgr"], w["owner"], w["other"]):  # manager first (own login), then owners delete companies
        try:
            # after transfer roles may be swapped; whoever is owner deletes the company, the other only their login
            requests.delete(api_url("/account"), json={"password": PW}, headers=H(acc["token"]), timeout=60)
        except Exception:
            pass


# --- Plan ---
class TestPlan:
    def test_free_plan_owner_and_manager(self, world):
        for who in ("owner", "mgr"):
            r = requests.get(api_url("/plan"), headers=H(world[who]["token"]), timeout=60)
            assert r.status_code == 200, r.text
            d = r.json()
            assert d["plan"] == "free" and d["limit"] == 39 and d["can_purchase"] is True
            prods = {p["id"]: p["price"] for p in d["products"]}
            assert prods == {"plan75": "€10", "unlimited": "€15"}

    def test_verify_501(self, world):
        for who in ("owner", "mgr"):
            r = requests.post(api_url("/plan/verify"), headers=H(world[who]["token"]), timeout=60)
            assert r.status_code == 501
            assert "binnenkort beschikbaar" in r.json()["detail"]

    def test_limit_flow(self, world):
        tok = world["owner"]["token"]
        did = dept_id(tok)
        ids = []
        for i in range(39):
            r = add_staff(tok, did, f"TEST_S{i}")
            assert r.status_code == 200, f"{i}: {r.text}"
            ids.append(r.json()["id"])
        assert requests.get(api_url("/plan"), headers=H(tok), timeout=60).json()["active_staff"] == 39
        r = add_staff(tok, did, "TEST_over")
        assert r.status_code == 402, r.text
        print("402 msg:", r.json()["detail"])
        # manager also blocked
        assert add_staff(world["mgr"]["token"], did, "TEST_over2").status_code == 402
        # soft delete frees a slot
        assert requests.delete(api_url(f"/staff/{ids[0]}"), headers=H(tok), timeout=60).status_code == 200
        r = add_staff(tok, did, "TEST_fill")
        assert r.status_code == 200, r.text
        # restore at limit -> 402
        r = requests.post(api_url(f"/staff/{ids[0]}/restore"), json={}, headers=H(tok), timeout=60)
        assert r.status_code == 402, r.text
        # plan75
        set_plan(world["owner"]["email"], "plan75")
        d = requests.get(api_url("/plan"), headers=H(tok), timeout=60).json()
        assert d["plan"] == "plan75" and d["limit"] == 74
        assert [(p["id"], p["price"]) for p in d["products"]] == [("upgrade_unlimited", "€5")]
        r = requests.post(api_url(f"/staff/{ids[0]}/restore"), json={}, headers=H(tok), timeout=60)
        assert r.status_code == 200, r.text
        assert requests.get(api_url("/plan"), headers=H(tok), timeout=60).json()["active_staff"] == 40
        # unlimited
        set_plan(world["owner"]["email"], "unlimited")
        d = requests.get(api_url("/plan"), headers=H(world["mgr"]["token"]), timeout=60).json()
        assert d["plan"] == "unlimited" and d["limit"] is None and d["products"] == []

    def test_unauth(self):
        assert requests.get(api_url("/plan"), timeout=60).status_code == 401
        assert requests.post(api_url("/plan/verify"), timeout=60).status_code == 401


# --- Owner transfer ---
class TestMakeOwner:
    def test_transfer(self, world):
        o, m, other = world["owner"], world["mgr"], world["other"]
        url = lambda mid: api_url(f"/team/{mid}/make-owner")
        # manager -> 403
        assert requests.post(url(o["user"]["id"]), json={"password": PW}, headers=H(m["token"]), timeout=60).status_code == 403
        # wrong password -> 400
        assert requests.post(url(m["user"]["id"]), json={"password": "wrong!!"}, headers=H(o["token"]), timeout=60).status_code == 400
        # self -> 404
        assert requests.post(url(o["user"]["id"]), json={"password": PW}, headers=H(o["token"]), timeout=60).status_code == 404
        # other company user -> 404
        assert requests.post(url(other["user"]["id"]), json={"password": PW}, headers=H(o["token"]), timeout=60).status_code == 404
        # invalid id -> 404
        assert requests.post(url("abc"), json={"password": PW}, headers=H(o["token"]), timeout=60).status_code == 404
        # empty password -> 422
        assert requests.post(url(m["user"]["id"]), json={"password": ""}, headers=H(o["token"]), timeout=60).status_code == 422
        # success
        r = requests.post(url(m["user"]["id"]), json={"password": PW}, headers=H(o["token"]), timeout=60)
        assert r.status_code == 200, r.text
        print("team after transfer:", r.json())
        assert requests.get(api_url("/auth/me"), headers=H(m["token"]), timeout=60).json()["role"] == "owner"
        assert requests.get(api_url("/auth/me"), headers=H(o["token"]), timeout=60).json()["role"] == "manager"
        assert requests.post(api_url("/team/code"), headers=H(o["token"]), timeout=60).status_code == 403
        assert requests.post(api_url("/team/code"), headers=H(m["token"]), timeout=60).status_code == 200
        # other company's owner unaffected
        assert requests.get(api_url("/auth/me"), headers=H(other["token"]), timeout=60).json()["role"] == "owner"
        # old owner can no longer transfer
        assert requests.post(url(m["user"]["id"]), json={"password": PW}, headers=H(o["token"]), timeout=60).status_code == 403
        # swap tokens order for teardown: manager (old owner) deletes own login first, then new owner deletes company
        world["mgr"], world["owner"] = o, m
