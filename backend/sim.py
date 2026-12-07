"""Demo seed data (7 days of history) + live telemetry simulator (SIMULATOR_MODE=true).
All live simulated packets go through engine.process_record (same alert engine as hardware)."""
import asyncio
import random
from datetime import datetime, timedelta

from core import db, now, sha256, phone_tail, sim_enabled
from geo import LocalProjection, Serpentine
from engine import process_record
from reports import IST, ist_day_start

ORG_A, ORG_B = "org_vrd_demo", "org_greenfield"
ORIGIN = (18.4410, 74.1830)  # farmland east of Uruli Kanchan, Pune district, Maharashtra
PR = LocalProjection(*ORIGIN)
W, H = 180.0, 112.41  # 20,234 m2 = 5.00 acres
PATH = Serpentine(2.0, W - 2.0, 0.0, H, 1.8)
SPEED = 5.4
SHED = {"t1": (-20.0, 12.0), "t2": (-28.0, 40.0), "t3": (-28.0, 85.0)}


def ll(x, y):
    lat, lng = PR.inv(x, y)
    return [round(lat, 7), round(lng, 7)]


PLOT_COORDS = [ll(0, 0), ll(W, 0), ll(W, H), ll(0, H)]

CAP_KEYS = ["gps", "ignition", "aux_voltage", "backup_battery", "power_disconnect", "vibration", "tilt", "audio",
            "immobilization", "bms_can", "implement_sensor"]


def _caps(**kw):
    return {k: kw.get(k, "unsupported") for k in CAP_KEYS}


PROFILES = [
    {"id": "ajjas_lite_4g", "name": "VRD Lite 4G", "vendor": "VRD Hardware", "wired": True,
     "capabilities": _caps(gps="supported", ignition="pending", aux_voltage="pending", power_disconnect="pending", vibration="pending")},
    {"id": "ajjas_pro_max", "name": "VRD Pro Max", "vendor": "VRD Hardware", "wired": True,
     "capabilities": _caps(gps="supported", ignition="pending", aux_voltage="pending", backup_battery="pending", power_disconnect="pending",
                           vibration="pending", tilt="pending", audio="pending", immobilization="pending")},
    {"id": "ajjas_go", "name": "VRD GO", "vendor": "VRD Hardware", "wired": False,
     "capabilities": _caps(gps="supported", backup_battery="pending", vibration="pending")},
    {"id": "generic_gps", "name": "Generic GPS tracker", "vendor": "Generic", "wired": True,
     "capabilities": _caps(gps="supported", ignition="pending", aux_voltage="pending")},
    {"id": "vrd_simulator", "name": "VRD Telemetry Simulator", "vendor": "VRD.ai (simulated)", "wired": False,
     "capabilities": {k: ("unsupported" if k == "audio" else "simulated") for k in CAP_KEYS}},
]


def rec(ts, x, y, **kw):
    lat, lng = PR.inv(x + random.uniform(-0.3, 0.3), y + random.uniform(-0.3, 0.3))
    base = {"timestamp": ts, "latitude": lat, "longitude": lng, "speed_kmh": 0.0, "heading": 0.0,
            "gps_accuracy_m": round(random.uniform(1.4, 2.4), 1), "ignition_12v_status": False,
            "aux_voltage": round(random.uniform(12.5, 12.8), 2), "motor_running": False, "implement_engaged": False,
            "ev_soc_percent": None, "charging_status": "not_charging", "gsm_signal": random.randint(60, 95),
            "tamper_alert": "none", "power_connected": True}
    base.update(kw)
    return base


def _hist_doc(tr, dev, r):
    return {"org_id": tr["org_id"], "tractor_id": tr["id"], "device_id": dev, "ts": r["timestamp"], "lat": r["latitude"],
            "lng": r["longitude"], "telemetry_source": "simulator", "received_at": r["timestamp"],
            **{k: v for k, v in r.items() if k not in ("timestamp", "latitude", "longitude")}}


def _history(day0, d):
    t1, t2, t3 = [], [], []
    at = lambda h, m=0: day0 + timedelta(hours=h, minutes=m)  # noqa: E731
    soc = 92.0
    for i in range(0, 18):
        t1.append(rec(at(6, i * 10), *SHED["t1"], ev_soc_percent=soc))
    dist = ((7 - d) * 2300.0) % PATH.total
    sessions = [(at(9), 270)]
    if d == 3:
        sessions.append((at(11), 90))  # rework session repeats passes -> overlap must not double count
    for start, n in sessions:
        dd = dist if start == at(9) else ((7 - d) * 2300.0) % PATH.total
        for i in range(n):
            ts = start + timedelta(seconds=20 * i)
            if d == 2 and at(9, 40) <= ts < at(9, 45):
                continue  # 5-minute telemetry gap: never bridged as work
            x, y, hd, work = PATH.at(dd)
            soc -= 0.012
            t1.append(rec(ts, x, y, speed_kmh=SPEED if work else 3.0, heading=hd, ignition_12v_status=True,
                          motor_running=True, implement_engaged=work, ev_soc_percent=round(soc, 1),
                          aux_voltage=round(random.uniform(12.9, 13.4), 2)))
            dd += SPEED / 3.6 * 20
        dist = dd
    x, y, _, _ = PATH.at(dist)
    for i in range(45):
        t1.append(rec(at(10, 30) + timedelta(seconds=20 * i), x, y, ignition_12v_status=True, ev_soc_percent=round(soc, 1)))
    for i in range(0, 44):
        t1.append(rec(at(11, 45) + timedelta(minutes=10 * i), *SHED["t1"], ev_soc_percent=round(soc, 1)))
    for i in range(72):
        t2.append(rec(at(6, i * 10), *SHED["t2"], ev_soc_percent=64.0))
    if d % 2:
        for i in range(60):
            t2.append(rec(at(14) + timedelta(minutes=i), *SHED["t2"], ignition_12v_status=True, ev_soc_percent=63.0))
    s3 = 30.0
    for i in range(0, 72):
        ts = at(6, i * 10)
        if at(12) <= ts < at(16):
            s3 = min(s3 + 2.7, 100.0)
            t3.append(rec(ts, *SHED["t3"], ev_soc_percent=round(s3, 1), charging_status="charging"))
        else:
            t3.append(rec(ts, *SHED["t3"], ev_soc_percent=round(s3, 1), charging_status="complete" if ts >= at(16) else "not_charging"))
    dedup = lambda rs: sorted({r["timestamp"]: r for r in rs}.values(), key=lambda r: r["timestamp"])  # noqa: E731
    return dedup(t1), dedup(t2), dedup(t3)


async def seed():
    if await db.meta.find_one({"id": "seed_v1", "done": True}):
        return
    if await db.orgs.find_one({"id": ORG_A}):  # partial seed from an interrupted start
        for c in ("orgs", "device_profiles", "users", "farms", "plots", "tractors", "devices", "telemetry", "shifts", "alerts", "rentals", "sim_state"):
            await db[c].delete_many({"org_id": {"$in": [ORG_A, ORG_B]}} if c not in ("orgs", "device_profiles", "sim_state") else {})
    t = now()
    await db.orgs.insert_many([
        {"id": ORG_A, "name": "Patil Agro Fleet", "settings": {}, "created_at": t},
        {"id": ORG_B, "name": "Greenfield Rentals (Tenant B)", "settings": {}, "created_at": t},
    ])
    await db.device_profiles.insert_many([dict(p) for p in PROFILES])
    users = [
        ("usr_owner", ORG_A, "Rahul Patil", "+919800000001", "owner", []),
        ("usr_operator", ORG_A, "Suresh Jadhav", "+919800000002", "operator", ["trk_001"]),
        ("usr_customer", ORG_A, "Anil Shinde", "+919800000003", "customer", []),
        ("usr_ownerb", ORG_B, "Meera Kulkarni", "+919800000004", "owner", []),
    ]
    await db.users.insert_many([
        {"id": i, "org_id": o, "name": n, "phone": p, "phone_tail": phone_tail(p), "role": r, "assigned_tractor_ids": a,
         "auth_provider": "demo", "active": True, "created_at": t} for i, o, n, p, r, a in users
    ])
    await db.farms.insert_many([
        {"id": "farm_pune", "org_id": ORG_A, "name": "Patil Farm, Uruli Kanchan (Pune)", "location": "Pune, Maharashtra", "created_at": t},
        {"id": "farm_nashik", "org_id": ORG_B, "name": "Greenfield Farm, Nashik", "location": "Nashik, Maharashtra", "created_at": t},
    ])
    await db.plots.insert_one({
        "id": "plot_a1", "org_id": ORG_A, "farm_id": "farm_pune", "name": "Plot A1 – Onion (5 acre demo)", "crop_type": "Onion",
        "coords": PLOT_COORDS, "assigned_tractor_id": "trk_001", "speed_limit_kmh": 12.0, "alert_on_entry": True,
        "alert_on_exit": True, "implement_width_m": 1.8, "created_at": t, "updated_at": t.isoformat(),
        **__import__("geo").area_stats(PLOT_COORDS),
    })
    tr = [
        ("trk_001", ORG_A, "VRD-EV-001", "MH-12-EV-0001", "dev_sim_001", "VRD-SIM-001", "vrd_simulator", True),
        ("trk_002", ORG_A, "VRD-EV-002", "MH-12-EV-0002", "dev_sim_002", "VRD-SIM-002", "vrd_simulator", True),
        ("trk_003", ORG_A, "VRD-EV-003", "MH-12-EV-0003", "dev_sim_003", "VRD-SIM-003", "vrd_simulator", True),
        ("trk_004", ORG_A, "VRD-EV-004 (live test)", "MH-12-EV-0004", "dev_live_004", "AJJ-L4G-0004", "ajjas_lite_4g", False),
        ("trk_b01", ORG_B, "GF-EV-101", "MH-15-EV-0101", "dev_b01", "GF-GEN-0101", "generic_gps", False),
    ]
    for tid, org, name, reg, did, code, prof, sim in tr:
        await db.tractors.insert_one({"id": tid, "org_id": org, "farm_id": "farm_pune" if org == ORG_A else "farm_nashik",
                                      "name": name, "registration": reg, "model": "VRD e-Trac 25", "sim": sim,
                                      "device_id": did, "latest": None, "last_ts": None, "geo_state": {},
                                      "immobilized_sim": False, "created_at": t})
        await db.devices.insert_one({"id": did, "org_id": org, "device_code": code, "imei": f"86{abs(hash(code)) % 10**13:013d}",
                                     "profile_id": prof, "tractor_id": tid, "installation_date": (t - timedelta(days=30)).date().isoformat(),
                                     "firmware": "sim-1.0" if sim else None, "sim_network": None if sim else "Jio 4G",
                                     "status": "active" if sim else "pending", "api_key_hash": sha256(f"vrd_demo_key_{code}"),
                                     "last_seen": None, "created_at": t})
    today = ist_day_start(t)
    docs, shifts = [], []
    tmap = {"t1": ("trk_001", "dev_sim_001"), "t2": ("trk_002", "dev_sim_002"), "t3": ("trk_003", "dev_sim_003")}
    for d in range(1, 8):
        day0 = today - timedelta(days=d)
        for key, recs in zip(("t1", "t2", "t3"), _history(day0, d)):
            tid, dev = tmap[key]
            docs += [_hist_doc({"org_id": ORG_A, "id": tid}, dev, r) for r in recs]
        shifts.append({"id": f"sh_hist_{d}", "org_id": ORG_A, "tractor_id": "trk_001", "operator_id": "usr_operator",
                       "operator_name": "Suresh Jadhav", "plot_id": "plot_a1", "start": day0 + timedelta(hours=8, minutes=55),
                       "end": day0 + timedelta(hours=10, minutes=50), "status": "completed"})
    b = rec(t - timedelta(minutes=5), 0, 0, ignition_12v_status=None, aux_voltage=None, ev_soc_percent=None, charging_status=None)
    b["latitude"], b["longitude"] = 20.0110, 73.7900
    docs.append(_hist_doc({"org_id": ORG_B, "id": "trk_b01"}, "dev_b01", b))
    await db.telemetry.insert_many(docs)
    await db.tractors.update_one({"id": "trk_b01"}, {"$set": {"latest": {**_hist_doc({"org_id": ORG_B, "id": "trk_b01"}, "dev_b01", b)},
                                                              "last_ts": b["timestamp"], "offline_alerted": True}})
    await db.shifts.insert_many(shifts)
    await db.alerts.insert_many([
        {"id": f"alr_hist_{i}", "org_id": ORG_A, "tractor_id": tid, "tractor_name": tn, "type": ty, "title": ti, "severity": sv,
         "category": "critical" if sv == "critical" else "operational", "message": m, "lat": PLOT_COORDS[0][0], "lng": PLOT_COORDS[0][1],
         "created_at": t - timedelta(days=dd), "last_seen": t - timedelta(days=dd), "count": 1, "read": True, "acknowledged": True,
         "acknowledged_by": "Rahul Patil", "source": "simulator", "deliveries": [{"channel": "in_app", "status": "delivered"}]}
        for i, (tid, tn, ty, ti, sv, m, dd) in enumerate([
            ("trk_001", "VRD-EV-001", "overspeed", "Overspeed", "warning", "VRD-EV-001 at 17.2 km/h (limit 12 km/h)", 2),
            ("trk_002", "VRD-EV-002", "low_aux_voltage", "Low auxiliary voltage", "warning", "Auxiliary 12V at 11.2 V", 4),
            ("trk_003", "VRD-EV-003", "charging_complete", "Charging complete", "info", "Charging complete (simulated BMS signal)", 1),
        ])
    ])
    await db.rentals.insert_one({
        "id": "rent_demo1", "org_id": ORG_A, "customer_name": "Anil Shinde", "customer_phone": "+919800000003",
        "customer_user_id": "usr_customer", "tractor_id": "trk_001", "operator_id": "usr_operator", "operator_name": "Suresh Jadhav",
        "start_date": (today - timedelta(days=3)).astimezone(IST).date().isoformat(),
        "end_date": (today - timedelta(days=1)).astimezone(IST).date().isoformat(), "billing_method": "hourly",
        "hourly_rate": 800.0, "per_acre_rate": 1500.0, "billable_quantity": 0, "quantity_basis": "manual", "discount": 0,
        "additional_charges": 0, "payment_status": "pending", "status": "draft", "invoice_no": None, "work_summary": None,
        "created_at": t,
    })
    await db.sim_state.insert_one(_fresh_state())
    await db.meta.insert_one({"id": "seed_v1", "done": True, "at": now()})


def _fresh_state():
    return {"id": "sim", "running": True, "scenario": None, "ticks": 0, "t1_dist": 0.0, "t1_soc": 82.0, "t3_soc": 55.0,
            "breach_y": H, "t2_x": SHED["t2"][0]}


class Simulator:
    async def get(self):
        return await db.sim_state.find_one({"id": "sim"}, {"_id": 0})

    async def control(self, action):
        st = await self.get()
        if action == "start":
            st["running"] = True
        elif action == "pause":
            st["running"] = False
        elif action == "restore":
            st.update({"scenario": None, "breach_y": H, "t2_x": SHED["t2"][0], "t1_soc": max(st["t1_soc"], 60.0)})
        elif action in ("breach", "overspeed", "wire_cut", "tow", "low_battery", "offline"):
            st.update({"scenario": action, "ticks": 0, "running": True})
        else:
            raise ValueError(action)
        await db.sim_state.update_one({"id": "sim"}, {"$set": st})
        return st

    async def tick(self):
        st = await self.get()
        if not st or not st["running"]:
            return
        t, sc = now(), st.get("scenario")
        trs = {x["id"]: x for x in await db.tractors.find({"org_id": ORG_A, "sim": True}, {"_id": 0}).to_list(10)}
        devs = {x["id"]: x for x in await db.devices.find({"org_id": ORG_A, "profile_id": "vrd_simulator"}, {"_id": 0}).to_list(10)}
        st["ticks"] += 1
        # VRD-EV-001: working serpentine passes inside Plot A1
        if sc != "offline" and "trk_001" in trs:
            speed = SPEED
            if sc == "breach":
                st["breach_y"] = min(st["breach_y"] + 6, H + 45)
                x, y, hd, work, speed = W / 2, st["breach_y"], 0.0, False, 6.0
            else:
                st["t1_dist"] += SPEED / 3.6 * 5
                x, y, hd, work = PATH.at(st["t1_dist"])
                speed = SPEED if work else 3.0
            if sc == "overspeed":
                speed, work = 24.0, False
                if st["ticks"] > 4:
                    st["scenario"] = None
            st["t1_soc"] = max(st["t1_soc"] - 0.004, 5.0)
            if sc == "low_battery":
                st["t1_soc"] = min(st["t1_soc"], 14.0)
            wire = sc == "wire_cut"
            r = rec(t, x, y, speed_kmh=speed, heading=hd, ignition_12v_status=True, motor_running=True, implement_engaged=work,
                    ev_soc_percent=round(st["t1_soc"], 1), aux_voltage=0.0 if wire else round(random.uniform(12.9, 13.4), 2),
                    power_connected=not wire, tamper_alert="none")
            await process_record(devs["dev_sim_001"], trs["trk_001"], r, "simulator")
        # VRD-EV-002: parked / idle (or towed)
        if "trk_002" in trs:
            if sc == "tow":
                st["t2_x"] -= 11.0
                r = rec(t, st["t2_x"], SHED["t2"][1], speed_kmh=8.0, heading=270.0, ev_soc_percent=64.0, tamper_alert="vibration")
            else:
                r = rec(t, *SHED["t2"], ev_soc_percent=64.0)
            await process_record(devs["dev_sim_002"], trs["trk_002"], r, "simulator")
        # VRD-EV-003: charging
        if "trk_003" in trs:
            st["t3_soc"] = min(st["t3_soc"] + 0.05, 100.0)
            cs = "charging" if st["t3_soc"] < 100 else "complete"
            r = rec(t, *SHED["t3"], ev_soc_percent=round(st["t3_soc"], 1), charging_status=cs)
            await process_record(devs["dev_sim_003"], trs["trk_003"], r, "simulator")
            if st["t3_soc"] >= 100 and st["ticks"] % 120 == 0:
                st["t3_soc"] = 40.0  # new charging cycle for continuous demo
        await db.sim_state.update_one({"id": "sim"}, {"$set": {k: v for k, v in st.items() if k != "id"}})

    async def loop(self):
        while True:
            try:
                if sim_enabled():
                    await self.tick()
            except Exception as e:
                print("simulator tick error", e)
            await asyncio.sleep(5)


simulator = Simulator()
_ = datetime
