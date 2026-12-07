# Stage 2: assumption versioning - change affects today only, history unchanged
import os
import requests
from dotenv import load_dotenv

load_dotenv('/app/frontend/.env')
BASE = os.environ.get('EXPO_PUBLIC_BACKEND_URL').rstrip('/') + '/api'


def test_assumption_change_affects_today_only():
    h = {"Authorization": f"Bearer {requests.post(f'{BASE}/auth/demo-login', json={'account': 'owner'}).json()['token']}"}
    before = requests.get(f"{BASE}/reports/utilization", headers=h, params={"period": "weekly"}).json()["rows"]
    try:
        requests.put(f"{BASE}/sustainability", headers=h, json={"values": {"diesel_price_inr": 150}})
        after = requests.get(f"{BASE}/reports/utilization", headers=h, params={"period": "weekly"}).json()["rows"]
    finally:
        requests.put(f"{BASE}/sustainability", headers=h, json={"values": {"diesel_price_inr": 90}})
    today = max(r["date"] for r in before)
    b = {(r["tractor"], r["date"]): r for r in before}
    changed_past = [(k, b[k]["fuel_savings_inr"], r["fuel_savings_inr"]) for r in after
                    for k in [(r["tractor"], r["date"])] if k in b and k[1] != today and b[k]["fuel_savings_inr"] != r["fuel_savings_inr"]]
    assert not changed_past, changed_past
    today_changed = [r for r in after if r["date"] == today and (r.get("working_h") or 0) > 0
                     and r["fuel_savings_inr"] != b[(r["tractor"], r["date"])]["fuel_savings_inr"]]
    assert today_changed or not any((r.get("working_h") or 0) > 0 for r in after if r["date"] == today)
