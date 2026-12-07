# Stage 2 regression: sustainability assumptions, utilization totals/CSV, push registration, alert isolation, immobilize safety
import os
import time
import pytest
import requests
from dotenv import load_dotenv

load_dotenv('/app/frontend/.env')
BASE = os.environ.get('EXPO_PUBLIC_BACKEND_URL').rstrip('/') + '/api'
DAYS = {"daily": 1, "weekly": 7, "monthly": 30}


def tok(acct):
    r = requests.post(f"{BASE}/auth/demo-login", json={"account": acct}, timeout=20)
    if r.status_code != 200:
        pytest.skip(f"demo-login {acct} failed {r.status_code}")
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="module")
def owner():
    return tok("owner")


# Sustainability: GET structure
def test_get_sustainability(owner):
    r = requests.get(f"{BASE}/sustainability", headers=owner)
    assert r.status_code == 200
    d = r.json()
    for k in ("diesel_lph", "diesel_price_inr", "co2_kg_per_l", "ev_kwh_per_h", "tariff_inr_per_kwh"):
        assert isinstance(d["current"][k], (int, float))
    assert d["defaults"]["diesel_price_inr"] == 90.0
    assert isinstance(d["tractors"], list) and isinstance(d["history"], list)
    assert not any(t["id"] == "trk_004" for t in d["tractors"]), "archived trk_004 listed in sustainability tractors"


# Sustainability: PUT changes today's fuel savings in dashboard, then restore 90
def test_put_sustain_affects_today(owner):
    before = requests.get(f"{BASE}/dashboard", headers=owner).json()["today"]
    try:
        r = requests.put(f"{BASE}/sustainability", headers=owner, json={"values": {"diesel_price_inr": 120}})
        assert r.status_code == 200
        after = requests.get(f"{BASE}/dashboard", headers=owner).json()["today"]
        cur = requests.get(f"{BASE}/sustainability", headers=owner).json()["current"]
        assert cur["diesel_price_inr"] == 120.0
        if before["working_h"]:
            assert after["fuel_savings_inr"] > before["fuel_savings_inr"], (before, after)
    finally:
        r = requests.put(f"{BASE}/sustainability", headers=owner, json={"values": {"diesel_price_inr": 90}})
        assert r.status_code == 200
    assert requests.get(f"{BASE}/sustainability", headers=owner).json()["current"]["diesel_price_inr"] == 90.0


def test_put_sustain_validation(owner):
    assert requests.put(f"{BASE}/sustainability", headers=owner, json={"values": {"diesel_price_inr": -1}}).status_code == 422
    r = requests.put(f"{BASE}/sustainability", headers=owner, json={"values": {"diesel_price_inr": "abc"}})
    assert r.status_code in (400, 422), f"non-numeric value returned {r.status_code}"


def test_put_sustain_operator_forbidden():
    op = tok("operator")
    assert requests.put(f"{BASE}/sustainability", headers=op, json={"values": {"diesel_price_inr": 1}}).status_code == 403


# Per-tractor override then clear with empty strings
def test_tractor_override_and_clear(owner):
    r = requests.patch(f"{BASE}/tractors/trk_001/sustainability", headers=owner, json={"values": {"diesel_lph": 6}})
    assert r.status_code == 200 and r.json()["sustain_overrides"]["diesel_lph"] == 6.0
    trs = requests.get(f"{BASE}/sustainability", headers=owner).json()["tractors"]
    assert next(t for t in trs if t["id"] == "trk_001")["sustain_overrides"]["diesel_lph"] == 6.0
    r = requests.patch(f"{BASE}/tractors/trk_001/sustainability", headers=owner,
                       json={"values": {"diesel_lph": "", "diesel_price_inr": "", "co2_kg_per_l": "", "ev_kwh_per_h": "", "tariff_inr_per_kwh": ""}})
    assert r.status_code == 200
    assert all(v is None for v in r.json()["sustain_overrides"].values())
    assert requests.patch(f"{BASE}/tractors/trk_bogus/sustainability", headers=owner, json={"values": {}}).status_code == 404


# Utilization totals == sum of rows; rows per tractor == period days
@pytest.mark.parametrize("period", ["daily", "weekly", "monthly"])
def test_utilization_totals(owner, period):
    r = requests.get(f"{BASE}/reports/utilization", headers=owner, params={"period": period})
    assert r.status_code == 200
    d = r.json()
    rows, tot = d["rows"], d["total"]
    for k, nd in (("co2_saved_t", 4), ("fuel_savings_inr", 2)):
        s = sum((x.get(k) or 0) for x in rows)
        assert abs(round(s, nd) - (tot[k] or 0)) < (0.001 if nd == 4 else 0.05), (k, s, tot[k])
    per = {}
    for x in rows:
        per.setdefault(x["tractor"], set()).add(x["date"])
    assert per, "no rows"
    for t, dates in per.items():
        assert len(dates) == DAYS[period], (t, len(dates))
    assert not any("004" in t for t in per), "archived tractor in report"


def test_utilization_csv(owner):
    r = requests.get(f"{BASE}/reports/utilization.csv", headers=owner, params={"period": "weekly"})
    assert r.status_code == 200 and "text/csv" in r.headers["content-type"]
    header = [l for l in r.text.splitlines() if not l.startswith("#")][0].split(",")
    assert "co2_saved_t" in header and "fuel_savings_inr" in header
    assert "VRDMotors" not in r.text and "Ajjas" not in r.text


# Push registration
def test_register_push(owner):
    body = {"platform": "android", "device_token": "TEST_token_abcdefghij", "install_id": "TEST_install_1"}
    r = requests.post(f"{BASE}/register-push", headers=owner, json=body)
    assert r.status_code == 201 and r.json()["status"] == "mock_registered", r.text
    assert requests.post(f"{BASE}/register-push", json=body).status_code == 401
    requests.post(f"{BASE}/unregister-push", headers=owner, json={"install_id": "TEST_install_1"})


# Cross-tenant alert access
def test_alert_isolation(owner):
    alerts = requests.get(f"{BASE}/alerts", headers=owner).json()
    assert alerts
    aid = alerts[0]["id"]
    assert requests.get(f"{BASE}/alerts/{aid}", headers=owner).status_code == 200
    assert requests.get(f"{BASE}/alerts/{aid}", headers=tok("owner_b")).status_code == 404


# Overspeed -> push log mock_logged
def test_overspeed_push_logs(owner):
    t0 = time.time()
    try:
        assert requests.post(f"{BASE}/simulator/overspeed", headers=owner).status_code == 200
        found = False
        for _ in range(8):
            time.sleep(2.5)
            logs = requests.get(f"{BASE}/push-logs", headers=owner).json()
            if any(l.get("status") == "mock_logged" for l in logs["logs"]):
                found = True
                break
        assert found, logs["logs"][:3]
        assert logs["configured"] is False
    finally:
        requests.post(f"{BASE}/simulator/restore", headers=owner)


# Immobilize moving tractor rejected with reasons
def test_immobilize_moving_rejected(owner):
    r = requests.post(f"{BASE}/tractors/trk_001/immobilize", headers=owner, json={"action": "lock", "confirm": True})
    assert r.status_code == 200
    d = r.json()
    assert d["result"] == "rejected" and d.get("reasons"), d
