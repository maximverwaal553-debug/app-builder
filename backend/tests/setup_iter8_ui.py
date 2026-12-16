# Iteration 8 UI setup: staff in the TEST_UI Zaak2 company, 11/12 items signed off by the manager (via API)
import sys
import requests
from conftest import api_url

email = sys.argv[1]
tok = requests.post(api_url("/auth/login"), json={"email": email, "password": "Test1234!"}, timeout=60).json()["token"]
h = {"Authorization": f"Bearer {tok}"}
dep = next(d for d in requests.get(api_url("/departments"), headers=h, timeout=60).json() if d["name"] == "Keuken")
s = requests.post(api_url("/staff"), json={"name": "TEST_Piet Kok", "department_id": dep["id"]}, headers=h, timeout=60).json()
d = requests.get(api_url(f"/staff/{s['id']}"), headers=h, timeout=60).json()
for it in d["items"][:11]:
    requests.put(api_url(f"/staff/{s['id']}/items/{it['id']}"), json={"checked": True}, headers=h, timeout=60)
print(s["id"], d["items"][11]["id"])
