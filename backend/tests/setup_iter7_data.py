# Helper (iteration 7): registers a test_ account, empties Bediening, adds TEST_Bar dept with 1 task and a staff member at 100% (no logo)
import json, os, sys, time, requests
from dotenv import load_dotenv

load_dotenv('/app/frontend/.env')
BASE = os.environ['EXPO_PUBLIC_BACKEND_URL'].rstrip('/') + '/api'
T = 60
if len(sys.argv) > 2 and sys.argv[1] == "delete":
    tok = requests.post(f"{BASE}/auth/login", json={"email": sys.argv[2], "password": "Test1234!"}, timeout=T).json()["token"]
    print(requests.delete(f"{BASE}/account", json={"password": "Test1234!"}, headers={"Authorization": f"Bearer {tok}"}, timeout=T).text)
    sys.exit()
email = f"test_iter7_{int(time.time())}@example.com"
r = requests.post(f"{BASE}/auth/register", json={"company_name": "TEST_Iter7 Bistro", "email": email, "password": "Test1234!"}, timeout=T)
r.raise_for_status()
h = {"Authorization": f"Bearer {r.json()['token']}"}
deps = {d["name"]: d for d in requests.get(f"{BASE}/departments", headers=h, timeout=T).json()}
bed = deps["Bediening"]["id"]
for it in requests.get(f"{BASE}/departments/{bed}/items", headers=h, timeout=T).json():
    requests.delete(f"{BASE}/items/{it['id']}", headers=h, timeout=T)
bar = requests.post(f"{BASE}/departments", json={"name": "TEST_Bar"}, headers=h, timeout=T).json()
item = requests.post(f"{BASE}/departments/{bar['id']}/items", json={"title": "TEST_Taak 1"}, headers=h, timeout=T).json()
staff = requests.post(f"{BASE}/staff", json={"name": "TEST_Jan Smit", "department_id": bar["id"]}, headers=h, timeout=T).json()
requests.put(f"{BASE}/staff/{staff['id']}/items/{item['id']}", json={"checked": True}, headers=h, timeout=T).raise_for_status()
print(json.dumps({"email": email, "keuken": deps["Keuken"]["id"], "bediening": bed, "bar": bar["id"], "staff": staff["id"]}))
