import os
import sys
"""Horeca Checklijst API regression tests (phase 2: departments, items, staff, overview, settings/background, isolation)."""
import io
import struct
import uuid
import zlib

import pytest
import requests

from tests.conftest import api_url

T = 60
LEGACY = {"email": "manager@dehaven.nl", "password": "Test1234!"}


def _png() -> bytes:
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    raw = b"\x00\xff\x00\x00"
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def _register():
    email = f"test_{uuid.uuid4().hex[:10]}@example.com"
    r = requests.post(api_url("/auth/register"), json={"company_name": f"TEST_Co {email}", "email": email, "password": "Test1234!"}, timeout=T)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}, r.json()["token"], email


def _delete(acct):
    r = requests.delete(api_url("/account"), json={"password": "Test1234!"}, headers=acct[0], timeout=T)
    if r.status_code != 200:
        sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts"))
        from cleanup_test_accounts import purge_test_email

        purge_test_email(acct[2])


@pytest.fixture(scope="module")
def a():
    acct = _register()
    yield acct
    _delete(acct)


@pytest.fixture(scope="module")
def b():
    acct = _register()
    yield acct
    _delete(acct)


# --- Registration: default departments, empty lists
class TestNewCompany:
    def test_defaults_empty(self, a):
        r = requests.get(api_url("/departments"), headers=a[0], timeout=T)
        assert r.status_code == 200
        d = r.json()
        assert [x["name"] for x in d] == ["Keuken", "Bediening"]
        assert all(x["item_count"] == 0 and x["staff_count"] == 0 for x in d)
        assert "_id" not in d[0]

    def test_overview_shape(self, a):
        r = requests.get(api_url("/overview"), headers=a[0], timeout=T)
        assert r.status_code == 200
        j = r.json()
        assert j["total_staff"] == 0 and j["overall_percent"] == 0
        assert len(j["departments"]) == 2


# --- Legacy migration
class TestLegacy:
    def test_legacy_items(self):
        r = requests.post(api_url("/auth/login"), json=LEGACY, timeout=T)
        assert r.status_code == 200
        h = {"Authorization": f"Bearer {r.json()['token']}"}
        d = {x["name"]: x for x in requests.get(api_url("/departments"), headers=h, timeout=T).json()}
        assert d["Keuken"]["item_count"] == 12
        assert d["Bediening"]["item_count"] == 12


# --- Departments + items + staff full flow
class TestDepartmentsItems:
    def test_full_flow(self, a):
        h = a[0]
        r = requests.post(api_url("/departments"), json={"name": "TEST_Bar", "icon": "wine"}, headers=h, timeout=T)
        assert r.status_code == 200, r.text
        dept = r.json()
        assert dept["icon"] == "wine" and dept["item_count"] == 0
        did = dept["id"]
        # duplicate (case-insensitive)
        assert requests.post(api_url("/departments"), json={"name": "test_bar"}, headers=h, timeout=T).status_code == 400
        # bad icon
        assert requests.post(api_url("/departments"), json={"name": "TEST_X", "icon": "nope"}, headers=h, timeout=T).status_code == 422
        # patch
        r = requests.patch(api_url(f"/departments/{did}"), json={"name": "TEST_Bar2", "note": "  Uitleg  ", "icon": "beer"}, headers=h, timeout=T)
        assert r.status_code == 200 and r.json()["name"] == "TEST_Bar2" and r.json()["note"] == "Uitleg" and r.json()["icon"] == "beer"
        # rename to existing
        assert requests.patch(api_url(f"/departments/{did}"), json={"name": "Keuken"}, headers=h, timeout=T).status_code == 400
        # items
        ids = []
        for t in ["A", "B", "C"]:
            r = requests.post(api_url(f"/departments/{did}/items"), json={"title": f"TEST_{t}"}, headers=h, timeout=T)
            assert r.status_code == 200
            ids.append(r.json()["id"])
        assert requests.post(api_url(f"/departments/{did}/items"), json={"title": "   "}, headers=h, timeout=T).status_code == 422
        r = requests.patch(api_url(f"/items/{ids[0]}"), json={"title": "TEST_A2"}, headers=h, timeout=T)
        assert r.status_code == 200 and r.json()["title"] == "TEST_A2"
        # reorder
        new = [ids[2], ids[0], ids[1]]
        r = requests.put(api_url(f"/departments/{did}/items/order"), json={"item_ids": new}, headers=h, timeout=T)
        assert r.status_code == 200 and [i["id"] for i in r.json()] == new
        got = requests.get(api_url(f"/departments/{did}/items"), headers=h, timeout=T).json()
        assert [i["id"] for i in got] == new and got[1]["title"] == "TEST_A2"
        for bad in ([ids[0], ids[1]], [ids[0], ids[0], ids[1]], new + [ids[0]]):
            assert requests.put(api_url(f"/departments/{did}/items/order"), json={"item_ids": bad}, headers=h, timeout=T).status_code == 400
        # staff
        r = requests.post(api_url("/staff"), json={"name": "TEST_Jan", "department_id": did}, headers=h, timeout=T)
        assert r.status_code == 200 and r.json()["total"] == 3
        sid = r.json()["id"]
        r = requests.put(api_url(f"/staff/{sid}/items/{ids[0]}"), json={"checked": True}, headers=h, timeout=T)
        assert r.status_code == 200 and r.json()["percent"] == 33
        requests.put(api_url(f"/staff/{sid}/items/{ids[1]}"), json={"checked": True}, headers=h, timeout=T)
        det = requests.get(api_url(f"/staff/{sid}"), headers=h, timeout=T).json()
        assert det["percent"] == 67 and det["department"]["note"] == "Uitleg" and det["department"]["name"] == "TEST_Bar2"
        assert len(det["items"]) == 3
        # adding item lowers %
        r = requests.post(api_url(f"/departments/{did}/items"), json={"title": "TEST_D"}, headers=h, timeout=T)
        ids.append(r.json()["id"])
        st = {s["id"]: s for s in requests.get(api_url("/staff"), headers=h, timeout=T).json()}
        assert st[sid]["percent"] == 50 and st[sid]["total"] == 4
        # deleting signed item removes signoff
        assert requests.delete(api_url(f"/items/{ids[0]}"), headers=h, timeout=T).status_code == 200
        det = requests.get(api_url(f"/staff/{sid}"), headers=h, timeout=T).json()
        assert det["completed"] == 1 and det["total"] == 3 and det["percent"] == 33
        assert requests.patch(api_url(f"/items/{ids[0]}"), json={"title": "x"}, headers=h, timeout=T).status_code == 404
        # overview contains custom department
        ov = requests.get(api_url("/overview"), headers=h, timeout=T).json()
        od = {d["id"]: d for d in ov["departments"]}
        assert od[did]["staff_count"] == 1 and od[did]["item_count"] == 3 and od[did]["percent"] == 33
        # delete blocked
        r = requests.delete(api_url(f"/departments/{did}"), headers=h, timeout=T)
        assert r.status_code == 409 and "medewerker" in r.json()["detail"]
        # move staff to Keuken (empty) then delete
        keuken = [d for d in requests.get(api_url("/departments"), headers=h, timeout=T).json() if d["name"] == "Keuken"][0]
        r = requests.patch(api_url(f"/staff/{sid}"), json={"department_id": keuken["id"]}, headers=h, timeout=T)
        assert r.status_code == 200 and r.json()["department_id"] == keuken["id"] and r.json()["total"] == 0 and r.json()["percent"] == 0
        assert requests.delete(api_url(f"/departments/{did}"), headers=h, timeout=T).status_code == 200
        assert requests.get(api_url(f"/departments/{did}"), headers=h, timeout=T).status_code == 404
        assert requests.get(api_url(f"/items/{ids[1]}"), headers=h, timeout=T).status_code in (404, 405)
        assert requests.delete(api_url(f"/staff/{sid}"), headers=h, timeout=T).status_code == 200

    def test_staff_invalid_department(self, a):
        assert requests.post(api_url("/staff"), json={"name": "TEST_X", "department_id": "bad"}, headers=a[0], timeout=T).status_code == 404


# --- Company isolation
class TestIsolation:
    def test_cross_company(self, a, b):
        ha, hb = a[0], b[0]
        did = requests.post(api_url("/departments"), json={"name": "TEST_Iso"}, headers=ha, timeout=T).json()["id"]
        iid = requests.post(api_url(f"/departments/{did}/items"), json={"title": "TEST_i"}, headers=ha, timeout=T).json()["id"]
        sid = requests.post(api_url("/staff"), json={"name": "TEST_S", "department_id": did}, headers=ha, timeout=T).json()["id"]
        assert requests.get(api_url(f"/departments/{did}"), headers=hb, timeout=T).status_code == 404
        assert requests.patch(api_url(f"/departments/{did}"), json={"name": "hack"}, headers=hb, timeout=T).status_code == 404
        assert requests.delete(api_url(f"/departments/{did}"), headers=hb, timeout=T).status_code == 404
        assert requests.get(api_url(f"/departments/{did}/items"), headers=hb, timeout=T).status_code == 404
        assert requests.post(api_url(f"/departments/{did}/items"), json={"title": "x"}, headers=hb, timeout=T).status_code == 404
        assert requests.patch(api_url(f"/items/{iid}"), json={"title": "x"}, headers=hb, timeout=T).status_code == 404
        assert requests.delete(api_url(f"/items/{iid}"), headers=hb, timeout=T).status_code == 404
        assert requests.get(api_url(f"/staff/{sid}"), headers=hb, timeout=T).status_code == 404
        assert requests.patch(api_url(f"/staff/{sid}"), json={"name": "x"}, headers=hb, timeout=T).status_code == 404
        # B cannot attach own staff to A's department
        assert requests.post(api_url("/staff"), json={"name": "TEST_x", "department_id": did}, headers=hb, timeout=T).status_code == 404
        # cleanup
        requests.delete(api_url(f"/staff/{sid}"), headers=ha, timeout=T)
        assert requests.delete(api_url(f"/departments/{did}"), headers=ha, timeout=T).status_code == 200


# --- Settings / background photo (object storage)
class TestBackground:
    def test_upload_download_remove(self, a, b):
        h, tok, _ = a
        s = requests.get(api_url("/settings"), headers=h, timeout=T).json()
        assert s["background_url"] is None
        png = _png()
        r = requests.post(api_url("/settings/background"), files={"file": ("bg.png", io.BytesIO(png), "image/png")}, headers=h, timeout=120)
        assert r.status_code == 200, r.text
        url = r.json()["background_url"]
        assert url.startswith("/api/files/horeca-checklijst/backgrounds/")
        assert "key" not in r.text.lower()
        path = url[len("/api"):]
        d = requests.get(api_url(path), params={"auth": tok}, timeout=T)
        assert d.status_code == 200 and d.content == png and d.headers["content-type"].startswith("image/png")
        assert requests.get(api_url(path), headers=h, timeout=T).status_code == 200
        assert requests.get(api_url(path), timeout=T).status_code == 401
        assert requests.get(api_url(path), params={"auth": b[1]}, timeout=T).status_code == 404
        assert requests.get(api_url(path), params={"auth": "garbage"}, timeout=T).status_code == 401
        assert requests.get(api_url("/settings"), headers=h, timeout=T).json()["background_url"] == url
        # wrong type
        r = requests.post(api_url("/settings/background"), files={"file": ("x.pdf", b"%PDF-1.4", "application/pdf")}, headers=h, timeout=T)
        assert r.status_code == 415
        # replace -> old soft-deleted
        r2 = requests.post(api_url("/settings/background"), files={"file": ("bg2.png", io.BytesIO(png), "image/png")}, headers=h, timeout=120)
        assert r2.status_code == 200
        assert requests.get(api_url(path), headers=h, timeout=T).status_code == 404
        # remove
        r = requests.delete(api_url("/settings/background"), headers=h, timeout=T)
        assert r.status_code == 200 and r.json()["background_url"] is None
        assert requests.get(api_url(r2.json()["background_url"][len("/api"):]), headers=h, timeout=T).status_code == 404

    def test_upload_requires_auth(self):
        r = requests.post(api_url("/settings/background"), files={"file": ("bg.png", _png(), "image/png")}, timeout=T)
        assert r.status_code == 401
