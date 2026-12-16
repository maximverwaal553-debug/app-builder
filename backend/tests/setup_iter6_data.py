# Helper: registers a TEST_ account with a department, 3 tasks and 1 staff member for UI testing (iteration 6)
import json, os, time, requests
from dotenv import load_dotenv

load_dotenv('/app/frontend/.env')
BASE = os.environ['EXPO_PUBLIC_BACKEND_URL'].rstrip('/') + '/api'
email = f"test_iter6_{int(time.time())}@example.com"
r = requests.post(f"{BASE}/auth/register", json={"company_name": "TEST_Iter6 Bistro", "email": email, "password": "Test1234!"}, timeout=30)
r.raise_for_status()
tok = r.json()["token"]
h = {"Authorization": f"Bearer {tok}"}
deps = requests.get(f"{BASE}/departments", headers=h, timeout=30).json()
dept = requests.post(f"{BASE}/departments", json={"name": "TEST_Bar"}, headers=h, timeout=30).json()
items = [requests.post(f"{BASE}/departments/{dept['id']}/items", json={"title": f"TEST_Taak {i}"}, headers=h, timeout=30).json() for i in range(1, 4)]
staff = requests.post(f"{BASE}/staff", json={"name": "TEST_Jan", "department_id": dept["id"]}, headers=h, timeout=30).json()
print(json.dumps({"email": email, "dept": dept["id"], "items": [i["id"] for i in items], "staff": staff["id"], "existing_depts": len(deps)}))
