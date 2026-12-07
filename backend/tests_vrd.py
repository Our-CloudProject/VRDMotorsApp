"""Focused Stage 1 backend tests for VRDMotors critical workflows.
Run: cd /app/backend && python -m pytest tests_vrd.py -q   (backend must be running on :8001)"""
import os
from datetime import datetime, timedelta, timezone

import requests

B = os.environ.get("VRD_API", "http://localhost:8001/api")
ING = B.replace("/api", "") + "/api/v1/telemetry/ingest"
LIVE_KEY = "vrd_demo_key_AJJ-L4G-0004"


def tok(acct):
    r = requests.post(f"{B}/auth/demo-login", json={"account": acct})
    assert r.status_code == 200
    return {"Authorization": f"Bearer {r.json()['token']}"}


def test_demo_login_roles():
    for a, role in (("owner", "owner"), ("operator", "operator"), ("customer", "customer")):
        assert requests.get(f"{B}/me", headers=tok(a)).json()["user"]["role"] == role


def test_dashboard_three_demo_tractors():
    d = requests.get(f"{B}/dashboard", headers=tok("owner")).json()
    names = {t["name"] for t in d["tractors"]}
    assert {"VRD-EV-001", "VRD-EV-002", "VRD-EV-003"} <= names


def test_tenant_isolation():
    h = tok("owner_b")
    trs = requests.get(f"{B}/tractors", headers=h).json()
    assert all(t["org_id"] == "org_greenfield" for t in trs)
    assert requests.get(f"{B}/playback?tractor_id=trk_001", headers=h).status_code == 404
    assert requests.post(f"{B}/tractors/trk_002/immobilize", headers=h, json={"action": "lock", "confirm": True}).status_code == 404


def test_role_permissions_enforced():
    op = tok("operator")
    assert requests.get(f"{B}/rentals", headers=op).status_code == 403
    assert requests.post(f"{B}/plots", headers=op, json={}).status_code in (403, 422)
    assert requests.post(f"{B}/tractors/trk_001/immobilize", headers=op, json={"action": "lock", "confirm": True}).status_code == 403
    assert requests.get(f"{B}/tractors", headers=tok("customer")).status_code == 403


def test_plot_create_edit_delete_area():
    h = tok("owner")
    sq = [[18.45, 74.19], [18.45, 74.1909], [18.4509, 74.1909], [18.4509, 74.19]]
    p = requests.post(f"{B}/plots", headers=h, json={"name": "Test plot", "coords": sq}).json()
    assert 2.2 < p["area_acres"] < 2.5  # ~100 m x 100 m
    p2 = requests.put(f"{B}/plots/{p['id']}", headers=h, json={"name": "Test plot 2", "coords": sq[:3]}).json()
    assert p2["name"] == "Test plot 2" and p2["area_acres"] < p["area_acres"]
    assert requests.delete(f"{B}/plots/{p['id']}", headers=h).status_code == 200


def test_coverage_no_double_count_and_playback():
    h = tok("owner")
    day = (datetime.now(timezone(timedelta(hours=5, minutes=30))) - timedelta(days=3)).strftime("%Y-%m-%d")
    d = requests.get(f"{B}/playback?tractor_id=trk_001&date={day}", headers=h).json()
    c = d["coverage"]
    assert len(d["points"]) > 100
    assert c["raw_swath_acres"] > c["covered_acres"] > 0  # rework session overlap excluded
    assert c["covered_acres"] <= c["plot_acres"]


def test_hours_from_timestamps_gap_not_work():
    h = tok("owner")
    found = False
    for i in range(1, 9):  # find the seeded day containing the 5-minute telemetry gap
        day = (datetime.now(timezone(timedelta(hours=5, minutes=30))) - timedelta(days=i)).strftime("%Y-%m-%d")
        st = requests.get(f"{B}/playback?tractor_id=trk_001&date={day}", headers=h).json()["stats"]
        if 0 < st["working_h"] < 1.5 and st["offline_h"] > 0:
            found = True
    assert found


def test_immobilization_safety():
    h = tok("owner")
    r = requests.post(f"{B}/tractors/trk_001/immobilize", headers=h, json={"action": "lock", "confirm": True}).json()
    assert r["result"] == "rejected" and r["reasons"]
    assert requests.post(f"{B}/tractors/trk_002/immobilize", headers=h, json={"action": "lock"}).status_code == 400
    r = requests.post(f"{B}/tractors/trk_004/immobilize", headers=h, json={"action": "lock", "confirm": True}).json()
    assert r["result"] in ("rejected", "expired")  # real hardware immobilization disabled


def test_ingest_auth_dedupe_and_no_invented_fields():
    ts = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    pkt = {"device_id": "AJJ-L4G-0004", "timestamp": ts, "latitude": 18.4412, "longitude": 74.1832, "speed_kmh": 0, "ev_soc_percent": 80, "motor_running": True}
    assert requests.post(ING, json=pkt, headers={"X-Device-API-Key": "wrong"}).status_code == 401
    r = requests.post(ING, json=pkt, headers={"X-Device-API-Key": LIVE_KEY})
    assert r.status_code == 200 and r.json()["summary"].get("accepted") == 1
    r = requests.post(ING, json={"records": [pkt]}, headers={"X-Device-API-Key": LIVE_KEY}).json()
    assert r["summary"].get("duplicate") == 1
    bad = dict(pkt, timestamp=(datetime.now(timezone.utc) + timedelta(hours=1)).isoformat())
    assert requests.post(ING, json=bad, headers={"X-Device-API-Key": LIVE_KEY}).status_code == 422
    from pymongo import MongoClient  # trk_004 is archived (hidden from fleet lists), so check storage directly
    rec = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")].telemetry.find_one({"device_id": "dev_live_004"}, sort=[("ts", -1)])
    assert rec["ev_soc_percent"] is None and rec["motor_running"] is None  # unsupported by profile


def test_device_registration():
    h = tok("owner")
    code = f"AJJ-PM-T{int(datetime.now().timestamp())}"
    r = requests.post(f"{B}/devices", headers=h, json={"device_code": code, "imei": "861234567890123", "profile_id": "ajjas_pro_max"}).json()
    assert r["api_key"].startswith("vrd_")


def test_rental_invoice_flow():
    h = tok("owner")
    rid = "rent_demo1"
    r = requests.post(f"{B}/rentals/{rid}/compute", headers=h)
    if r.status_code == 409:
        return  # already finalized in a previous run
    assert r.json()["quantity_basis"] == "estimated"
    assert requests.post(f"{B}/rentals/{rid}/finalize", headers=h).status_code == 409  # review required first
    requests.post(f"{B}/rentals/{rid}/review", headers=h)
    f = requests.post(f"{B}/rentals/{rid}/finalize", headers=h).json()
    assert f["invoice_no"].startswith("VRD-INV-")
    pdf = requests.get(f"{B}/rentals/{rid}/invoice.pdf", headers=h)
    assert pdf.headers["content-type"] == "application/pdf" and pdf.content[:4] == b"%PDF"


def test_sustainability_and_push_routing():
    h = tok("owner")
    t = requests.get(f"{B}/reports/utilization?period=weekly", headers=h).json()["total"]
    assert t["co2_saved_t"] is not None and abs(t["co2_saved_t"] - t["diesel_l_avoided"] * 2.68 / 1000) < 0.01
    rows = requests.get(f"{B}/reports/utilization?period=weekly", headers=h).json()["rows"]
    assert abs(sum(r["fuel_savings_inr"] or 0 for r in rows) - t["fuel_savings_inr"]) < 1
    r = requests.post(f"{B}/register-push", headers=h, json={"platform": "android", "device_token": "tok-test-123456", "install_id": "inst-pytest"})
    assert r.status_code == 201
    assert requests.post(f"{B}/register-push", json={"platform": "android", "device_token": "x" * 12, "install_id": "inst-x"}).status_code == 401
    assert requests.get(f"{B}/alerts/alr_hist_0", headers=tok("owner_b")).status_code == 404  # deep link cannot bypass tenant
    requests.post(f"{B}/unregister-push", headers=h, json={"install_id": "inst-pytest"})
