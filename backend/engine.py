"""Telemetry ingestion pipeline + alert engine + notification providers + WebSocket hub.
Simulator and live hardware both go through process_record()."""
import asyncio
from datetime import timedelta
from fastapi import WebSocket
from pymongo.errors import DuplicateKeyError

from core import db, now, new_id, org_settings
from geo import point_status

ALERT_META = {
    "geofence_breach": ("critical", "Unauthorized geofence breach"),
    "wire_cut": ("critical", "Wire-cut / power disconnect"),
    "unauthorized_vibration": ("critical", "Unauthorized vibration"),
    "tow_detected": ("critical", "Tow detected"),
    "tilt_detected": ("critical", "Tilt detected"),
    "sos": ("critical", "Operator SOS"),
    "overspeed": ("warning", "Overspeed"),
    "low_aux_voltage": ("warning", "Low auxiliary voltage"),
    "low_soc": ("warning", "Low traction battery SoC"),
    "device_offline": ("warning", "Device offline"),
    "geofence_entry": ("info", "Entered farm plot"),
    "shift_start": ("info", "Operator shift started"),
    "shift_end": ("info", "Operator shift ended"),
    "charging_complete": ("info", "Charging complete"),
    "immobilization": ("info", "Simulated immobilization command"),
}
DEDUP_WINDOW = timedelta(minutes=10)


# ---------------- Notification providers ----------------
class NotificationProvider:
    channel = "base"

    async def send(self, alert: dict) -> dict:
        raise NotImplementedError


class InAppProvider(NotificationProvider):
    channel = "in_app"

    async def send(self, alert):
        await hub.broadcast(alert["org_id"], {"type": "alert", "alert": alert})
        return {"channel": self.channel, "status": "delivered"}


class UnconfiguredProvider(NotificationProvider):
    """Placeholder for FCM / SMS / WhatsApp. Never reports delivery until a real provider is configured."""

    def __init__(self, channel):
        self.channel = channel

    async def send(self, alert):
        return {"channel": self.channel, "status": "not_configured"}


PROVIDERS = [InAppProvider(), UnconfiguredProvider("sms"), UnconfiguredProvider("whatsapp")]


# ---------------- WebSocket hub ----------------
class Hub:
    def __init__(self):
        self.conns: dict[str, set[WebSocket]] = {}

    def add(self, org_id, ws):
        self.conns.setdefault(org_id, set()).add(ws)

    def remove(self, org_id, ws):
        self.conns.get(org_id, set()).discard(ws)

    async def broadcast(self, org_id, msg):
        for ws in list(self.conns.get(org_id, set())):
            try:
                await ws.send_json(msg)
            except Exception:
                self.remove(org_id, ws)


hub = Hub()


def _jsonable(d):
    return {k: (v.isoformat() if hasattr(v, "isoformat") else v) for k, v in d.items() if k != "_id"}


async def raise_alert(org_id, tractor, atype, message, lat=None, lng=None, source="live", extra=None):
    severity, title = ALERT_META[atype]
    t = now()
    tid = tractor["id"] if tractor else None
    existing = await db.alerts.find_one(
        {"org_id": org_id, "tractor_id": tid, "type": atype, "acknowledged": False, "last_seen": {"$gte": t - DEDUP_WINDOW}}
    )
    if existing:  # deduplicate repeated alerts
        await db.alerts.update_one(
            {"id": existing["id"]}, {"$inc": {"count": 1}, "$set": {"last_seen": t, "lat": lat, "lng": lng, "read": False}}
        )
        return existing["id"]
    alert = {
        "id": new_id("alr_"), "org_id": org_id, "tractor_id": tid, "tractor_name": tractor["name"] if tractor else None,
        "type": atype, "title": title, "severity": severity,
        "category": "critical" if severity == "critical" else "operational",
        "message": message, "lat": lat, "lng": lng, "created_at": t, "last_seen": t, "count": 1,
        "read": False, "acknowledged": False, "acknowledged_by": None, "source": source, **(extra or {}),
    }
    alert["deliveries"] = [await p.send(_jsonable(alert)) for p in PROVIDERS]
    await db.alerts.insert_one(dict(alert))
    import push  # local import keeps engine importable without the push module
    asyncio.create_task(push.notify_alert(dict(alert)))
    return alert["id"]


async def _plots_for(tractor):
    return await db.plots.find({"org_id": tractor["org_id"], "assigned_tractor_id": tractor["id"]}, {"_id": 0}).to_list(50)


async def evaluate(tractor, rec, prev, source):
    s = await org_settings(tractor["org_id"])
    org, lat, lng = tractor["org_id"], rec["lat"], rec["lng"]
    plots = await _plots_for(tractor)
    speed = rec.get("speed_kmh") or 0
    limit = min([p.get("speed_limit_kmh") or s["overspeed_kmh"] for p in plots] or [s["overspeed_kmh"]])
    A = lambda t, m: raise_alert(org, tractor, t, m, lat, lng, source)  # noqa: E731
    if speed > limit:
        await A("overspeed", f"{tractor['name']} at {speed:.1f} km/h (limit {limit:.0f} km/h)")
    if rec.get("aux_voltage") is not None and rec["aux_voltage"] < s["low_aux_voltage"] and rec.get("power_connected") is not False:
        await A("low_aux_voltage", f"Auxiliary 12V at {rec['aux_voltage']:.1f} V")
    if rec.get("ev_soc_percent") is not None and rec["ev_soc_percent"] < s["low_soc_percent"] and rec.get("charging_status") != "charging":
        await A("low_soc", f"Traction battery SoC {rec['ev_soc_percent']:.0f}%")
    if rec.get("power_connected") is False and (prev or {}).get("power_connected") is not False:
        await A("wire_cut", "Tracker main power disconnected — possible wire-cut")
    tamper = rec.get("tamper_alert")
    if tamper == "vibration" and not rec.get("ignition_12v_status"):
        await A("unauthorized_vibration", "Vibration detected while parked")
    if tamper == "tilt":
        await A("tilt_detected", "Tilt detected by device")
    if (tamper == "tow" or (rec.get("ignition_12v_status") is False and speed > 3)):
        await A("tow_detected", f"Movement at {speed:.1f} km/h with ignition OFF")
    if (prev or {}).get("charging_status") == "charging" and rec.get("charging_status") == "complete":
        await A("charging_complete", "Charging complete (simulated BMS signal)" if source == "simulator" else "Charging complete")
    # Geofence with tolerance + N-point breach confirmation (reduces GPS drift false alerts)
    geo = dict(tractor.get("geo_state") or {})
    for p in plots:
        st = geo.get(p["id"], {"inside": True, "out": 0})
        inside = point_status(lat, lng, p["coords"], s["geofence_tolerance_m"]) == "inside"
        if inside:
            if not st["inside"] and p.get("alert_on_entry", True):
                await A("geofence_entry", f"Re-entered {p['name']}")
            st = {"inside": True, "out": 0}
        else:
            st["out"] = st.get("out", 0) + 1
            if st["inside"] and st["out"] >= int(s["breach_confirm_points"]):
                st["inside"] = False
                if p.get("alert_on_exit", True):
                    await A("geofence_breach", f"Left {p['name']} boundary (confirmed by {st['out']} points)")
        geo[p["id"]] = st
    return geo


TELEMETRY_FIELDS = (
    "speed_kmh", "heading", "gps_accuracy_m", "ignition_12v_status", "aux_voltage", "motor_running",
    "implement_engaged", "ev_soc_percent", "charging_status", "gsm_signal", "tamper_alert", "power_connected",
)


async def process_record(device: dict, tractor: dict, data: dict, source: str) -> str:
    """data: normalized telemetry (timestamp datetime, latitude, longitude + optional fields)."""
    ts = data["timestamp"]
    rec = {
        "org_id": tractor["org_id"], "tractor_id": tractor["id"], "device_id": device["id"], "ts": ts,
        "lat": data["latitude"], "lng": data["longitude"], "telemetry_source": source, "received_at": now(),
        **{k: data.get(k) for k in TELEMETRY_FIELDS},
    }
    try:
        await db.telemetry.insert_one(dict(rec))
    except DuplicateKeyError:
        return "duplicate"
    last = tractor.get("last_ts")
    if last is not None and ts <= last:
        return "accepted_out_of_order"  # stored for history; does not overwrite latest state or fire live alerts
    upd = {"latest": {k: v for k, v in rec.items() if k not in ("org_id",)}, "last_ts": ts, "offline_alerted": False}
    if ts > now() - timedelta(minutes=10):
        upd["geo_state"] = await evaluate(tractor, rec, tractor.get("latest"), source)
    await db.tractors.update_one({"id": tractor["id"]}, {"$set": upd})
    await db.devices.update_one({"id": device["id"]}, {"$set": {"last_seen": now(), "status": "active"}})
    await hub.broadcast(tractor["org_id"], {"type": "telemetry", "tractor_id": tractor["id"], "latest": _jsonable(upd["latest"])})
    return "accepted"


async def offline_watch():
    while True:
        try:
            t = now()
            async for tr in db.tractors.find({"last_ts": {"$ne": None}, "offline_alerted": {"$ne": True}}, {"_id": 0}):
                s = await org_settings(tr["org_id"])
                if tr["last_ts"] < t - timedelta(seconds=s["offline_after_s"]) and tr["last_ts"] > t - timedelta(days=1):
                    lt = tr.get("latest") or {}
                    await raise_alert(tr["org_id"], tr, "device_offline",
                                      f"No telemetry since {tr['last_ts'].strftime('%H:%M:%S')} UTC",
                                      lt.get("lat"), lt.get("lng"), lt.get("telemetry_source", "live"))
                    await db.tractors.update_one({"id": tr["id"]}, {"$set": {"offline_alerted": True}})
        except Exception as e:  # keep the watcher alive
            print("offline_watch error", e)
        await asyncio.sleep(15)
