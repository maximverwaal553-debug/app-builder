# Creates a TEST_ company for the 'Recent verwijderd' UI test; prints ids/credentials as JSON.
import json
import sys
import uuid
import requests
sys.path.insert(0, "/app/backend")
from tests.conftest import api_url

PW = "Test1234!"
h = lambda t: {"Authorization": f"Bearer {t}"}
sfx = uuid.uuid4().hex[:5]
owner = f"test_trashui_owner_{sfx}@example.com"
r = requests.post(api_url("/auth/register"), json={"company_name": "TEST_TrashUI", "email": owner, "password": PW, "name": "TEST_Olga"}, timeout=60).json()
ot = r["token"]
code = requests.get(api_url("/team"), headers=h(ot), timeout=60).json()["invite_code"]
mgr = f"test_trashui_mgr_{sfx}@example.com"
j = requests.post(api_url("/auth/join"), json={"name": "TEST_Mark", "email": mgr, "password": PW, "code": code}, timeout=60).json()
mgr2 = f"test_trashui_mgr2_{sfx}@example.com"
j2 = requests.post(api_url("/auth/join"), json={"name": "TEST_Kees", "email": mgr2, "password": PW, "code": code}, timeout=60).json()
d = requests.post(api_url("/departments"), headers=h(ot), json={"name": "TEST_Keuken"}, timeout=60).json()
items = [requests.post(api_url(f"/departments/{d['id']}/items"), headers=h(ot), json={"title": f"TEST_Taak {i}"}, timeout=60).json() for i in range(2)]
staff = [requests.post(api_url("/staff"), headers=h(ot), json={"name": n, "department_id": d["id"]}, timeout=60).json() for n in ("TEST_Anna", "TEST_Bram", "TEST_Cor")]
requests.put(api_url(f"/staff/{staff[0]['id']}/items/{items[0]['id']}"), headers=h(ot), json={"checked": True}, timeout=60)
# staff whose department will be deleted
tmp = requests.post(api_url("/departments"), headers=h(ot), json={"name": "TEST_Tijdelijk"}, timeout=60).json()
orphan = requests.post(api_url("/staff"), headers=h(ot), json={"name": "TEST_Dirk", "department_id": tmp["id"]}, timeout=60).json()
requests.delete(api_url(f"/staff/{orphan['id']}"), headers=h(ot), timeout=60)
requests.delete(api_url(f"/departments/{tmp['id']}"), headers=h(ot), timeout=60)
# removed manager in trash
requests.delete(api_url(f"/team/{j2['user']['id']}"), headers=h(ot), timeout=60)
print(json.dumps({"owner": owner, "mgr": mgr, "mgr_id": j["user"]["id"], "mgr2": mgr2, "mgr2_id": j2["user"]["id"], "dept": d["id"],
                  "items": [i["id"] for i in items], "staff": [s["id"] for s in staff], "orphan": orphan["id"]}))
