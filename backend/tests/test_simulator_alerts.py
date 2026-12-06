# Simulator scenario -> alert generation tests (breach, overspeed, wire_cut)
import os, time, pytest, requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")


@pytest.fixture(scope="module")
def owner():
    r = requests.post(f"{BASE_URL}/api/auth/demo-login", json={"account": "owner"})
    assert r.status_code == 200, r.text
    d = r.json()
    tok = d.get("token") or d.get("access_token")
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {tok}"})
    yield s
    s.post(f"{BASE_URL}/api/simulator/restore")


def _alerts(s):
    r = s.get(f"{BASE_URL}/api/alerts")
    assert r.status_code == 200
    d = r.json()
    return d if isinstance(d, list) else d.get("alerts", d.get("items", []))


def _wait_for(s, types, since_ids, timeout=25):
    end = time.time() + timeout
    while time.time() < end:
        for a in _alerts(s):
            if a.get("id") not in since_ids and a.get("type") in types:
                return a
        time.sleep(3)
    return None


@pytest.mark.parametrize("action,types", [
    ("breach", {"geofence_breach"}),
    ("overspeed", {"overspeed"}),
    ("wire_cut", {"wire_cut", "power_cut", "tamper", "main_power_cut"}),
])
def test_scenario_generates_alert(owner, action, types):
    before = {a.get("id") for a in _alerts(owner)}
    r = owner.post(f"{BASE_URL}/api/simulator/{action}")
    assert r.status_code == 200, r.text
    a = _wait_for(owner, types, before)
    owner.post(f"{BASE_URL}/api/simulator/restore")
    if a is None:
        new = [(x.get("type"), x.get("severity")) for x in _alerts(owner) if x.get("id") not in before]
        pytest.fail(f"No {types} alert for {action}; new alerts: {new}")
    if action == "breach":
        assert a.get("severity") == "critical"
    time.sleep(6)
