# Iteration 9 UI setup: inspect Limiet Zaak (plan/trash) and create a fresh TEST company (owner + manager) for the owner-transfer UI test
import json
import sys
import uuid

import requests

sys.path.insert(0, "/app/backend")
from tests.conftest import api_url  # noqa: E402

PW = "Test1234!"
H = lambda t: {"Authorization": f"Bearer {t}"}


def login(e):
    r = requests.post(api_url("/auth/login"), json={"email": e, "password": PW}, timeout=60)
    r.raise_for_status()
    return r.json()["token"]


mode = sys.argv[1]
if mode == "inspect":
    t = login("test_limit_mgr@example.com")
    print("me", requests.get(api_url("/auth/me"), headers=H(t), timeout=60).json())
    print("plan", requests.get(api_url("/plan"), headers=H(t), timeout=60).json())
    tr = requests.get(api_url("/trash"), headers=H(t), timeout=60).json()
    print("trash staff", [(s["id"], s["name"]) for s in tr["staff"]])
elif mode == "delete_one":
    t = login("test_limit_mgr@example.com")
    s = requests.get(api_url("/staff"), headers=H(t), timeout=60).json()[-1]
    print("deleting", s["id"], s["name"], requests.delete(api_url(f"/staff/{s['id']}"), headers=H(t), timeout=60).status_code)
elif mode == "create":
    oe, me = f"test_xfer_own_{uuid.uuid4().hex[:6]}@example.com", f"test_xfer_mgr_{uuid.uuid4().hex[:6]}@example.com"
    r = requests.post(api_url("/auth/register"), json={"company_name": "TEST_XferZaak", "email": oe, "password": PW, "name": "TEST_Oscar"}, timeout=60)
    r.raise_for_status()
    code = requests.get(api_url("/team"), headers=H(r.json()["token"]), timeout=60).json()["invite_code"]
    r2 = requests.post(api_url("/auth/join"), json={"name": "TEST_Nina", "email": me, "password": PW, "code": code}, timeout=60)
    r2.raise_for_status()
    print(json.dumps({"owner": oe, "mgr": me, "mgr_id": r2.json()["user"]["id"]}))
elif mode == "cleanup":
    for e in sys.argv[2:]:
        try:
            print(e, requests.delete(api_url("/account"), json={"password": PW}, headers=H(login(e)), timeout=60).status_code)
        except Exception as ex:
            print(e, "err", ex)
