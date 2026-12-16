# Iteration 6: standard tasks seeding/re-adding, company isolation, faded logo data-uri
import base64
import io
import time
import uuid

import pytest
import requests
from PIL import Image

from tests.conftest import api_url

PW = "Test1234!"
T = 60


def _register(prefix: str):
    email = f"test_{prefix}_{int(time.time())}_{uuid.uuid4().hex[:6]}@example.com"
    r = requests.post(api_url("/auth/register"), json={"company_name": f"TEST_{prefix}", "email": email, "password": PW}, timeout=T)
    assert r.status_code == 200, r.text
    return {"email": email, "h": {"Authorization": f"Bearer {r.json()['token']}"}}


def _delete(acc):
    try:
        requests.delete(api_url("/account"), json={"password": PW}, headers=acc["h"], timeout=T)
    except Exception:
        pass


@pytest.fixture(scope="module")
def acc():
    a = _register("std")
    yield a
    _delete(a)


@pytest.fixture(scope="module")
def other():
    a = _register("std_other")
    yield a
    _delete(a)


def _depts(acc):
    r = requests.get(api_url("/departments"), headers=acc["h"], timeout=T)
    assert r.status_code == 200
    return {d["name"]: d for d in r.json()}


def _items(acc, did):
    r = requests.get(api_url(f"/departments/{did}/items"), headers=acc["h"], timeout=T)
    assert r.status_code == 200
    return r.json()


def _png(color=(200, 30, 30, 255), size=(120, 80)):
    b = io.BytesIO()
    Image.new("RGBA", size, color).save(b, "PNG")
    return b.getvalue()


def _jpg():
    b = io.BytesIO()
    Image.new("RGB", (100, 100), (10, 60, 200)).save(b, "JPEG")
    return b.getvalue()


class TestStandardTasks:
    def test_register_seeds_12_and_12(self, acc):
        d = _depts(acc)
        assert d["Keuken"]["item_count"] == 12 and d["Keuken"]["has_standard"] is True
        assert d["Bediening"]["item_count"] == 12 and d["Bediening"]["has_standard"] is True
        titles = [i["title"] for i in _items(acc, d["Keuken"]["id"])]
        assert len(set(t.lower() for t in titles)) == 12

    def test_custom_dept_has_standard_false_and_400(self, acc):
        r = requests.post(api_url("/departments"), json={"name": "TEST_Bar"}, headers=acc["h"], timeout=T)
        assert r.status_code == 200
        assert r.json()["has_standard"] is False
        r2 = requests.post(api_url(f"/departments/{r.json()['id']}/items/standard"), headers=acc["h"], timeout=T)
        assert r2.status_code == 400
        assert "Keuken" in r2.json()["detail"]

    def test_added_zero_when_all_present(self, acc):
        d = _depts(acc)
        for name in ("Keuken", "Bediening"):
            r = requests.post(api_url(f"/departments/{d[name]['id']}/items/standard"), headers=acc["h"], timeout=T)
            assert r.status_code == 200 and r.json() == {"added": 0}

    def test_readds_only_missing_no_dupes(self, acc):
        did = _depts(acc)["Keuken"]["id"]
        items = _items(acc, did)
        # delete two, rename one (case change only should still count as present), rename one fully
        for it in items[:2]:
            assert requests.delete(api_url(f"/items/{it['id']}"), headers=acc["h"], timeout=T).status_code == 200
        r = requests.patch(api_url(f"/items/{items[2]['id']}"), json={"title": items[2]["title"].upper()}, headers=acc["h"], timeout=T)
        assert r.status_code == 200
        r = requests.patch(api_url(f"/items/{items[3]['id']}"), json={"title": "TEST_Eigen taak"}, headers=acc["h"], timeout=T)
        assert r.status_code == 200
        r = requests.post(api_url(f"/departments/{did}/items/standard"), headers=acc["h"], timeout=T)
        assert r.status_code == 200 and r.json() == {"added": 3}
        after = _items(acc, did)
        lower = [i["title"].lower() for i in after]
        assert len(after) == 13
        assert len(lower) == len(set(lower))
        assert "test_eigen taak" in lower
        # orders unique
        assert len({i["order"] for i in after}) == len(after)
        r = requests.post(api_url(f"/departments/{did}/items/standard"), headers=acc["h"], timeout=T)
        assert r.json() == {"added": 0}

    def test_empty_dept_gets_all_12(self, acc):
        did = _depts(acc)["Bediening"]["id"]
        for it in _items(acc, did):
            requests.delete(api_url(f"/items/{it['id']}"), headers=acc["h"], timeout=T)
        assert _items(acc, did) == []
        r = requests.post(api_url(f"/departments/{did}/items/standard"), headers=acc["h"], timeout=T)
        assert r.json() == {"added": 12}
        assert len(_items(acc, did)) == 12

    def test_isolation_404(self, acc, other):
        did = _depts(acc)["Keuken"]["id"]
        r = requests.post(api_url(f"/departments/{did}/items/standard"), headers=other["h"], timeout=T)
        assert r.status_code == 404
        r = requests.post(api_url("/departments/notanid/items/standard"), headers=other["h"], timeout=T)
        assert r.status_code == 404

    def test_unauth_401(self, acc):
        did = _depts(acc)["Keuken"]["id"]
        r = requests.post(api_url(f"/departments/{did}/items/standard"), timeout=T)
        assert r.status_code in (401, 403)


class TestLogoDataUri:
    def test_null_without_logo(self, acc):
        r = requests.get(api_url("/settings/logo/data-uri"), headers=acc["h"], timeout=T)
        assert r.status_code == 200 and r.json() == {"data_uri": None}

    @pytest.mark.parametrize("kind", ["png", "jpg"])
    def test_faded_after_upload(self, acc, kind):
        data, ct, name = (_png(), "image/png", "l.png") if kind == "png" else (_jpg(), "image/jpeg", "l.jpg")
        r = requests.post(api_url("/settings/logo"), files={"file": (name, data, ct)}, headers=acc["h"], timeout=T)
        assert r.status_code == 200, r.text
        r = requests.get(api_url("/settings/logo/data-uri"), headers=acc["h"], timeout=T)
        assert r.status_code == 200
        uri = r.json()["data_uri"]
        assert uri.startswith("data:image/jpeg;base64,")
        img = Image.open(io.BytesIO(base64.b64decode(uri.split(",", 1)[1])))
        assert img.format == "JPEG"
        px = img.convert("RGB").getpixel((img.width // 2, img.height // 2))
        assert min(px) >= 200, f"not faded: {px}"

    def test_transparent_png_flattened_white(self, acc):
        r = requests.post(api_url("/settings/logo"), files={"file": ("t.png", _png((0, 0, 0, 0)), "image/png")}, headers=acc["h"], timeout=T)
        assert r.status_code == 200
        uri = requests.get(api_url("/settings/logo/data-uri"), headers=acc["h"], timeout=T).json()["data_uri"]
        img = Image.open(io.BytesIO(base64.b64decode(uri.split(",", 1)[1]))).convert("RGB")
        assert min(img.getpixel((5, 5))) >= 250

    def test_other_company_null_and_null_after_delete(self, acc, other):
        r = requests.get(api_url("/settings/logo/data-uri"), headers=other["h"], timeout=T)
        assert r.json() == {"data_uri": None}
        assert requests.delete(api_url("/settings/logo"), headers=acc["h"], timeout=T).status_code == 200
        r = requests.get(api_url("/settings/logo/data-uri"), headers=acc["h"], timeout=T)
        assert r.json() == {"data_uri": None}

    def test_unauth(self):
        assert requests.get(api_url("/settings/logo/data-uri"), timeout=T).status_code in (401, 403)
