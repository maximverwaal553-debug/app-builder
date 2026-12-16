# Tests for 'Recent verwijderd' (30-day soft delete + restore) of staff and leidinggevenden.
import uuid
import pytest
import requests
from tests.conftest import api_url

PW = "Test1234!"
T = 60


def _h(tok):
    return {"Authorization": f"Bearer {tok}"}


def _register(prefix):
    email = f"test_{prefix}_{uuid.uuid4().hex[:6]}@example.com"
    r = requests.post(api_url("/auth/register"), json={"company_name": f"TEST_{prefix}", "email": email, "password": PW, "name": "TEST_Owner"}, timeout=T)
    assert r.status_code == 200, r.text
    return email, r.json()["token"]


def _join(code, name):
    email = f"test_{name.lower()}_{uuid.uuid4().hex[:6]}@example.com"
    r = requests.post(api_url("/auth/join"), json={"name": name, "email": email, "password": PW, "code": code}, timeout=T)
    assert r.status_code == 200, r.text
    return email, r.json()["token"], r.json()["user"]["id"]


@pytest.fixture(scope="module")
def ctx():
    owner_email, otok = _register("trashqa")
    code = requests.get(api_url("/team"), headers=_h(otok), timeout=T).json()["invite_code"]
    m1_email, m1tok, m1id = _join(code, "TEST_MgrA")
    m2_email, m2tok, m2id = _join(code, "TEST_MgrB")
    # department + 2 items
    d = requests.post(api_url("/departments"), headers=_h(otok), json={"name": "TEST_Dept"}, timeout=T).json()
    items = [requests.post(api_url(f"/departments/{d['id']}/items"), headers=_h(otok), json={"title": f"TEST_item{i}"}, timeout=T).json() for i in range(2)]
    other_email, other_tok = _register("trashqa_other")
    c = dict(otok=otok, owner_email=owner_email, code=code, m1=(m1_email, m1tok, m1id), m2=(m2_email, m2tok, m2id),
             dept=d, items=items, other_tok=other_tok)
    yield c
    requests.delete(api_url("/account"), headers=_h(other_tok), json={"password": PW}, timeout=T)
    requests.delete(api_url("/account"), headers=_h(c["otok"]), json={"password": PW}, timeout=T)


def _staff(tok, dept_id, name):
    r = requests.post(api_url("/staff"), headers=_h(tok), json={"name": name, "department_id": dept_id}, timeout=T)
    assert r.status_code == 200, r.text
    return r.json()


class TestStaffTrash:
    def test_delete_restore_staff_keeps_data(self, ctx):
        tok, d, items = ctx["otok"], ctx["dept"], ctx["items"]
        s = _staff(tok, d["id"], "TEST_Anna")
        r = requests.put(api_url(f"/staff/{s['id']}/items/{items[0]['id']}"), headers=_h(tok), json={"checked": True}, timeout=T)
        assert r.status_code == 200
        r = requests.put(api_url(f"/staff/{s['id']}/items/{items[0]['id']}/note"), headers=_h(tok), json={"note": "TEST_note"}, timeout=T)
        assert r.status_code == 200
        before = requests.get(api_url(f"/staff/{s['id']}"), headers=_h(tok), timeout=T).json()
        ov_before = requests.get(api_url("/overview"), headers=_h(tok), timeout=T).json()

        mtok = ctx["m1"][1]
        assert requests.delete(api_url(f"/staff/{s['id']}"), headers=_h(mtok), timeout=T).status_code == 200
        ids = [x["id"] for x in requests.get(api_url("/staff"), headers=_h(tok), timeout=T).json()]
        assert s["id"] not in ids
        assert requests.get(api_url(f"/staff/{s['id']}"), headers=_h(tok), timeout=T).status_code == 404
        ov = requests.get(api_url("/overview"), headers=_h(tok), timeout=T).json()
        assert ov["total_staff"] == ov_before["total_staff"] - 1
        trash = requests.get(api_url("/trash"), headers=_h(tok), timeout=T).json()
        entry = next(x for x in trash["staff"] if x["id"] == s["id"])
        assert entry["days_left"] == 30
        assert entry["deleted_by"] == "TEST_MgrA"
        assert entry["department_name"] == "TEST_Dept"

        # other company cannot restore
        assert requests.post(api_url(f"/staff/{s['id']}/restore"), headers=_h(ctx["other_tok"]), json={}, timeout=T).status_code == 404
        # manager can restore
        r = requests.post(api_url(f"/staff/{s['id']}/restore"), headers=_h(mtok), json={}, timeout=T)
        assert r.status_code == 200, r.text
        assert r.json()["completed"] == 1
        after = requests.get(api_url(f"/staff/{s['id']}"), headers=_h(tok), timeout=T).json()
        it = next(i for i in after["items"] if i["id"] == items[0]["id"])
        bit = next(i for i in before["items"] if i["id"] == items[0]["id"])
        assert it["note"] == "TEST_note" and it["signed_by_name"] == bit["signed_by_name"] and it["signed_at"] == bit["signed_at"]
        assert after["department_id"] == d["id"]
        assert requests.post(api_url(f"/staff/{s['id']}/restore"), headers=_h(tok), json={}, timeout=T).status_code == 404
        trash = requests.get(api_url("/trash"), headers=_h(tok), timeout=T).json()
        assert s["id"] not in [x["id"] for x in trash["staff"]]

    def test_restore_invalid_id(self, ctx):
        assert requests.post(api_url("/staff/notanid/restore"), headers=_h(ctx["otok"]), json={}, timeout=T).status_code == 404

    def test_deleted_department_restore_409_then_choose(self, ctx):
        tok = ctx["otok"]
        d2 = requests.post(api_url("/departments"), headers=_h(tok), json={"name": "TEST_Tmp"}, timeout=T).json()
        s = _staff(tok, d2["id"], "TEST_Bob")
        assert requests.delete(api_url(f"/departments/{d2['id']}"), headers=_h(tok), timeout=T).status_code == 409
        requests.delete(api_url(f"/staff/{s['id']}"), headers=_h(tok), timeout=T)
        # department deletion allowed with only soft-deleted staff
        r = requests.delete(api_url(f"/departments/{d2['id']}"), headers=_h(tok), timeout=T)
        assert r.status_code == 200, r.text
        trash = requests.get(api_url("/trash"), headers=_h(tok), timeout=T).json()
        entry = next(x for x in trash["staff"] if x["id"] == s["id"])
        assert entry["department_name"] is None
        r = requests.post(api_url(f"/staff/{s['id']}/restore"), headers=_h(tok), json={}, timeout=T)
        assert r.status_code == 409
        # foreign/invalid dept id -> 404
        assert requests.post(api_url(f"/staff/{s['id']}/restore"), headers=_h(tok), json={"department_id": "x"}, timeout=T).status_code == 404
        r = requests.post(api_url(f"/staff/{s['id']}/restore"), headers=_h(tok), json={"department_id": ctx["dept"]["id"]}, timeout=T)
        assert r.status_code == 200, r.text
        assert r.json()["department_id"] == ctx["dept"]["id"]
        assert s["id"] in [x["id"] for x in requests.get(api_url("/staff"), headers=_h(tok), timeout=T).json()]


class TestMemberTrash:
    def test_remove_and_restore_manager(self, ctx):
        otok = ctx["otok"]
        m1_email, m1tok, m1id = ctx["m1"]
        m2tok = ctx["m2"][1]
        r = requests.delete(api_url(f"/team/{m1id}"), headers=_h(otok), timeout=T)
        assert r.status_code == 200
        assert m1id not in [m["id"] for m in r.json()["members"]]
        assert requests.get(api_url("/auth/me"), headers=_h(m1tok), timeout=T).status_code == 401
        assert requests.post(api_url("/auth/login"), json={"email": m1_email, "password": PW}, timeout=T).status_code == 401
        t = requests.get(api_url("/trash"), headers=_h(otok), timeout=T).json()
        mem = next(x for x in t["members"] if x["id"] == m1id)
        assert mem["days_left"] == 30 and mem["email"] == m1_email
        assert requests.get(api_url("/trash"), headers=_h(m2tok), timeout=T).json()["members"] == []
        assert requests.post(api_url(f"/team/{m1id}/restore"), headers=_h(m2tok), timeout=T).status_code == 403
        r = requests.post(api_url(f"/team/{m1id}/restore"), headers=_h(otok), timeout=T)
        assert r.status_code == 200
        assert m1id in [m["id"] for m in r.json()["members"]]
        assert requests.get(api_url("/auth/me"), headers=_h(m1tok), timeout=T).status_code == 401
        lr = requests.post(api_url("/auth/login"), json={"email": m1_email, "password": PW}, timeout=T)
        assert lr.status_code == 200
        ctx["m1"] = (m1_email, lr.json()["token"], m1id)
        assert requests.get(api_url("/auth/me"), headers=_h(lr.json()["token"]), timeout=T).status_code == 200
        assert requests.post(api_url(f"/team/{m1id}/restore"), headers=_h(otok), timeout=T).status_code == 404

    def test_rejoin_restores_same_user(self, ctx):
        otok = ctx["otok"]
        m2_email, m2tok, m2id = ctx["m2"]
        assert requests.delete(api_url(f"/team/{m2id}"), headers=_h(otok), timeout=T).status_code == 200
        r = requests.post(api_url("/auth/join"), json={"name": "TEST_MgrB2", "email": m2_email, "password": "Nieuw1234!", "code": ctx["code"]}, timeout=T)
        assert r.status_code == 200, r.text
        assert r.json()["user"]["id"] == m2id
        t = requests.get(api_url("/trash"), headers=_h(otok), timeout=T).json()
        assert m2id not in [x["id"] for x in t["members"]]
        team = requests.get(api_url("/team"), headers=_h(otok), timeout=T).json()["members"]
        assert sum(1 for m in team if m["email"] == m2_email) == 1
        ctx["m2"] = (m2_email, r.json()["token"], m2id)
        # new password works
        assert requests.post(api_url("/auth/login"), json={"email": m2_email, "password": "Nieuw1234!"}, timeout=T).status_code == 200

    def test_manager_self_delete_not_in_trash(self, ctx):
        otok = ctx["otok"]
        m2_email, m2tok, m2id = ctx["m2"]
        r = requests.delete(api_url("/account"), headers=_h(m2tok), json={"password": "Nieuw1234!"}, timeout=T)
        assert r.status_code == 200
        t = requests.get(api_url("/trash"), headers=_h(otok), timeout=T).json()
        assert m2id not in [x["id"] for x in t["members"]]
        assert requests.post(api_url("/auth/login"), json={"email": m2_email, "password": "Nieuw1234!"}, timeout=T).status_code == 401


class TestOwnerDelete:
    def test_owner_delete_company_gone(self):
        email, tok = _register("trashqa_del")
        r = requests.delete(api_url("/account"), headers=_h(tok), json={"password": PW}, timeout=T)
        assert r.status_code == 200
        assert requests.get(api_url("/auth/me"), headers=_h(tok), timeout=T).status_code == 401
        assert requests.post(api_url("/auth/login"), json={"email": email, "password": PW}, timeout=T).status_code == 401
