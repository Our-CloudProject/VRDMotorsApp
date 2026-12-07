"""VRDMotors Agri-EV Fleet Telemetry API (Stage 1)."""
import asyncio
import csv
import io
import secrets
import sys
import time
from contextlib import suppress
from datetime import datetime, timedelta
from pathlib import Path
from typing import List, Literal, Optional, Union

sys.path.insert(0, str(Path(__file__).parent))

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Query, WebSocket, WebSocketDisconnect  # noqa: E402
from fastapi.responses import Response  # noqa: E402
from pydantic import BaseModel, Field  # noqa: E402
from pymongo import ASCENDING, DESCENDING, IndexModel  # noqa: E402
from starlette.middleware.cors import CORSMiddleware  # noqa: E402

from core import (DEFAULT_SETTINGS, clean, client, db, demo_enabled, get_org_user, get_user, make_token, new_id, now,  # noqa: E402
                  org_settings, phone_tail, roles, sha256, sim_enabled, tractor_scope, user_from_token)
from clerk_auth import clerk_router  # noqa: E402
import engine  # noqa: E402
from engine import hub, process_record, raise_alert  # noqa: E402
from geo import area_stats, coverage  # noqa: E402
from reports import IST, fetch_points, ist_day_start, summarize, tractor_day, tractor_plot  # noqa: E402
from billing import invoice_pdf, totals  # noqa: E402
from sim import PROFILES, seed, simulator  # noqa: E402
import push  # noqa: E402
from sustain import DEFAULTS as SUSTAIN_DEFAULTS, KEYS as SUSTAIN_KEYS, assumptions_for, save_assumptions  # noqa: E402

INDEXES = {
    "telemetry": [IndexModel([("device_id", ASCENDING), ("ts", ASCENDING)], name="dev_ts", unique=True),
                  IndexModel([("tractor_id", ASCENDING), ("ts", ASCENDING)], name="trk_ts"),
                  IndexModel([("org_id", ASCENDING), ("ts", DESCENDING)], name="org_ts")],
    "tractors": [IndexModel([("id", ASCENDING)], unique=True, name="id"), IndexModel([("org_id", ASCENDING)], name="org")],
    "devices": [IndexModel([("id", ASCENDING)], unique=True, name="id"), IndexModel([("api_key_hash", ASCENDING)], name="key"),
                IndexModel([("device_code", ASCENDING)], unique=True, name="code")],
    "alerts": [IndexModel([("org_id", ASCENDING), ("created_at", DESCENDING)], name="org_time"),
               IndexModel([("org_id", ASCENDING), ("tractor_id", ASCENDING), ("type", ASCENDING), ("acknowledged", ASCENDING)], name="dedup")],
    "users": [IndexModel([("id", ASCENDING)], unique=True, name="id"), IndexModel([("external_id", ASCENDING)], name="ext"),
              IndexModel([("phone_tail", ASCENDING)], name="phone")],
    "plots": [IndexModel([("org_id", ASCENDING)], name="org")],
    "rentals": [IndexModel([("org_id", ASCENDING)], name="org")],
    "shifts": [IndexModel([("org_id", ASCENDING), ("start", DESCENDING)], name="org_start")],
    "commands": [IndexModel([("org_id", ASCENDING), ("created_at", DESCENDING)], name="org_time")],
    "guest_links": [IndexModel([("token", ASCENDING)], unique=True, name="token")],
}

app = FastAPI(title="VRD.ai Fleet Telemetry API", version="1.0.0-stage1",
              description="Agri-EV fleet telemetry. Hardware devices post to POST /api/v1/telemetry/ingest with X-Device-API-Key.")
api = APIRouter(prefix="/api")


@app.get("/health", include_in_schema=False)
async def health():
    return {"status": "ok"}


# ---------------- Auth ----------------
@api.get("/auth/config")
async def auth_config():
    return {"demo_mode": demo_enabled(), "simulator_mode": sim_enabled(), "country_code": "+91"}


class DemoLogin(BaseModel):
    account: Literal["owner", "operator", "customer", "owner_b"]


@api.post("/auth/demo-login")
async def demo_login(body: DemoLogin):
    if not demo_enabled():
        raise HTTPException(403, "Demo login is disabled in production mode")
    uid = {"owner": "usr_owner", "operator": "usr_operator", "customer": "usr_customer", "owner_b": "usr_ownerb"}[body.account]
    u = await db.users.find_one({"id": uid}, {"_id": 0})
    return {"token": make_token(u), "user": u}


@api.get("/me")
async def me(u=Depends(get_user)):
    org = await db.orgs.find_one({"id": u.get("org_id")}, {"_id": 0}) if u.get("org_id") else None
    return {"user": u, "org": org, "settings": await org_settings(u["org_id"]) if org else DEFAULT_SETTINGS}


# ---------------- Org, farms, users ----------------
class SettingsIn(BaseModel):
    name: Optional[str] = None
    settings: dict = {}


@api.patch("/org/settings")
async def update_settings(body: SettingsIn, u=Depends(roles("owner"))):
    allowed = {k: float(v) for k, v in body.settings.items() if k in DEFAULT_SETTINGS}
    upd = {f"settings.{k}": v for k, v in allowed.items()}
    if body.name:
        upd["name"] = body.name
    if upd:
        await db.orgs.update_one({"id": u["org_id"]}, {"$set": upd})
    return {"settings": await org_settings(u["org_id"])}


@api.get("/farms")
async def farms(u=Depends(get_org_user)):
    return await db.farms.find({"org_id": u["org_id"]}, {"_id": 0}).to_list(100)


class FarmIn(BaseModel):
    name: str = Field(min_length=2)
    location: str = ""


@api.post("/farms")
async def create_farm(body: FarmIn, u=Depends(roles("owner"))):
    f = {"id": new_id("farm_"), "org_id": u["org_id"], **body.model_dump(), "created_at": now()}
    await db.farms.insert_one(dict(f))
    return clean(f)


@api.get("/users")
async def users(u=Depends(roles("owner"))):
    return await db.users.find({"org_id": u["org_id"]}, {"_id": 0}).to_list(500)


class UserIn(BaseModel):
    name: str = Field(min_length=2)
    phone: str = Field(min_length=10)
    role: Literal["owner", "operator", "customer"]
    assigned_tractor_ids: List[str] = []


@api.post("/users")
async def create_user(body: UserIn, u=Depends(roles("owner"))):
    phone = body.phone if body.phone.startswith("+") else "+91" + phone_tail(body.phone)
    if await db.users.find_one({"phone_tail": phone_tail(phone), "org_id": u["org_id"]}):
        raise HTTPException(409, "A user with this phone already exists")
    nu = {"id": new_id("usr_"), "org_id": u["org_id"], "name": body.name, "phone": phone, "phone_tail": phone_tail(phone),
          "role": body.role, "assigned_tractor_ids": body.assigned_tractor_ids, "auth_provider": "clerk_phone_pending",
          "active": True, "created_at": now()}
    await db.users.insert_one(dict(nu))
    return clean(nu)


class UserPatch(BaseModel):
    role: Optional[Literal["owner", "operator", "customer"]] = None
    assigned_tractor_ids: Optional[List[str]] = None
    active: Optional[bool] = None


@api.patch("/users/{uid}")
async def patch_user(uid: str, body: UserPatch, u=Depends(roles("owner"))):
    upd = {k: v for k, v in body.model_dump().items() if v is not None}
    r = await db.users.update_one({"id": uid, "org_id": u["org_id"]}, {"$set": upd})
    if not r.matched_count:
        raise HTTPException(404, "User not found")
    return clean(await db.users.find_one({"id": uid}))


# ---------------- Tractors & dashboard ----------------
_day_cache: dict = {}


async def cached_today(tr):
    key = tr["id"]
    hit = _day_cache.get(key)
    if hit and time.time() - hit[0] < 20:
        return hit[1]
    res = await tractor_day(tr, ist_day_start(now()))
    _day_cache[key] = (time.time(), res)
    return res


async def enrich(tr, crit_ids, settings, profiles):
    l = tr.get("latest")
    dev = await db.devices.find_one({"id": tr.get("device_id")}, {"_id": 0, "api_key_hash": 0}) if tr.get("device_id") else None
    age = (now() - tr["last_ts"]).total_seconds() if tr.get("last_ts") else None
    if not l:
        status = "unknown"
    elif age > settings["offline_after_s"]:
        status = "offline"
    elif tr["id"] in crit_ids:
        status = "critical"
    elif l.get("charging_status") == "charging":
        status = "charging"
    elif (l.get("speed_kmh") or 0) > 0.5 and l.get("ignition_12v_status"):
        status = "working"
    elif l.get("ignition_12v_status"):
        status = "idle"
    else:
        status = "parked"
    tr["status"], tr["age_s"] = status, age
    tr["stale"] = age is not None and age > settings["offline_after_s"]
    tr["device"] = dev
    tr["capabilities"] = (profiles.get(dev["profile_id"], {}) or {}).get("capabilities", {}) if dev else {}
    tr["data_source"] = (l or {}).get("telemetry_source") or ("simulator" if tr.get("sim") else "live")
    tr.pop("geo_state", None)
    return tr


async def list_tractors(u):
    s = await org_settings(u["org_id"])
    trs = await db.tractors.find(tractor_scope(u), {"_id": 0}).to_list(500)
    crit = await db.alerts.distinct("tractor_id", {"org_id": u["org_id"], "severity": "critical", "acknowledged": False,
                                                    "last_seen": {"$gte": now() - timedelta(minutes=30)}})
    profiles = {p["id"]: p for p in await db.device_profiles.find({}, {"_id": 0}).to_list(50)}
    return [await enrich(t, set(crit), s, profiles) for t in trs]


@api.get("/tractors")
async def tractors(u=Depends(get_org_user)):
    out = await list_tractors(u)
    for t in out:
        t["today"] = await cached_today(t)
    return out


class TractorIn(BaseModel):
    name: str = Field(min_length=2)
    registration: str = ""
    model: str = "VRD e-Trac 25"
    farm_id: Optional[str] = None


@api.post("/tractors")
async def create_tractor(body: TractorIn, u=Depends(roles("owner"))):
    t = {"id": new_id("trk_"), "org_id": u["org_id"], **body.model_dump(), "sim": False, "device_id": None, "latest": None,
         "last_ts": None, "geo_state": {}, "immobilized_sim": False, "created_at": now()}
    await db.tractors.insert_one(dict(t))
    return clean(t)


@api.get("/dashboard")
async def dashboard(u=Depends(get_org_user)):
    trs = await tractors(u)
    alerts = await db.alerts.find({"org_id": u["org_id"], **({"tractor_id": {"$in": u.get("assigned_tractor_ids", [])}} if u["role"] == "operator" else {})},
                                  {"_id": 0}).sort("last_seen", -1).limit(5).to_list(5)
    plots = await db.plots.find({"org_id": u["org_id"]}, {"_id": 0}).to_list(100)
    st = [t["status"] for t in trs]
    crit = await db.alerts.count_documents({"org_id": u["org_id"], "severity": "critical", "acknowledged": False})
    tot = lambda k, d=2: _sum([(t.get("today") or {}).get(k) for t in trs], d)  # noqa: E731
    return {
        "summary": {"total": len(trs), "working": st.count("working"), "idle": st.count("idle"),
                    "charging_parked": st.count("charging") + st.count("parked"), "offline": st.count("offline") + st.count("unknown"),
                    "critical_alerts": crit},
        "tractors": trs, "alerts": alerts, "plots": plots,
        "today": {"working_h": tot("working_h"), "idle_h": tot("idle_h"), "distance_km": tot("distance_km"), "acres": tot("acres"),
                  "co2_saved_t": tot("co2_saved_t", 4), "fuel_savings_inr": tot("fuel_savings_inr")},
        "simulator": await simulator.get() if sim_enabled() else None, "server_time": now(),
    }


def _sum(vals, d=2):
    v = [x for x in vals if x is not None]
    return round(sum(v), d) if v else None


# ---------------- Sustainability ----------------
class SustainIn(BaseModel):
    values: dict


@api.get("/sustainability")
async def get_sustain(u=Depends(get_org_user)):
    hist = await db.sustain_assumptions.find({"org_id": u["org_id"]}, {"_id": 0}).sort("effective_from", -1).limit(20).to_list(20)
    trs = await db.tractors.find(tractor_scope(u) if u["role"] != "customer" else {"id": None}, {"_id": 0, "id": 1, "name": 1, "sustain_overrides": 1}).to_list(100)
    return {"current": await assumptions_for(u["org_id"], None, now()), "defaults": SUSTAIN_DEFAULTS, "history": hist, "tractors": trs,
            "note": "Illustrative, editable assumptions. CO2 = avoided diesel tailpipe emissions, not lifecycle savings."}


@api.put("/sustainability")
async def put_sustain(body: SustainIn, u=Depends(roles("owner"))):
    if any(float(v) < 0 for v in body.values.values()):
        raise HTTPException(422, "Values must be non-negative")
    d = await save_assumptions(u["org_id"], body.values, u["name"])
    _day_cache.clear()
    return clean(d)


@api.patch("/tractors/{tid}/sustainability")
async def tractor_sustain(tid: str, body: SustainIn, u=Depends(roles("owner"))):
    ov = {k: (float(v) if v not in (None, "") else None) for k, v in body.values.items() if k in SUSTAIN_KEYS}
    r = await db.tractors.update_one({"id": tid, "org_id": u["org_id"]}, {"$set": {"sustain_overrides": ov}})
    if not r.matched_count:
        raise HTTPException(404, "Tractor not found")
    _day_cache.clear()
    return {"ok": True, "sustain_overrides": ov}


# ---------------- Push registration ----------------
class PushReg(BaseModel):
    platform: Literal["android", "ios"]
    device_token: str = Field(min_length=10)
    install_id: str = Field(min_length=6)
    user_id: Optional[str] = None  # ignored: the authenticated user is always used


@api.post("/register-push", status_code=201)
async def register_push(body: PushReg, u=Depends(get_org_user)):
    try:
        st = await push.register(u, body.platform, body.device_token, body.install_id)
    except Exception as e:
        raise HTTPException(502, f"Push provider unavailable: {e}")
    return {"status": st}


class PushUnreg(BaseModel):
    install_id: str


@api.post("/unregister-push")
async def unregister_push(body: PushUnreg, u=Depends(get_user)):
    await push.unregister(u, body.install_id)
    return {"ok": True}


@api.get("/push-logs")
async def push_logs(u=Depends(roles("owner"))):
    return {"configured": push.push_configured(),
            "logs": await db.push_logs.find({"org_id": u["org_id"]}, {"_id": 0}).sort("at", -1).limit(50).to_list(50),
            "registrations": await db.push_registrations.find({"org_id": u["org_id"]}, {"_id": 0, "token_hash": 0}).to_list(100)}


# ---------------- Plots / geofences ----------------
class PlotIn(BaseModel):
    name: str = Field(min_length=2)
    crop_type: str = ""
    farm_id: Optional[str] = None
    coords: List[List[float]] = Field(min_length=3)
    assigned_tractor_id: Optional[str] = None
    speed_limit_kmh: float = 12.0
    alert_on_entry: bool = True
    alert_on_exit: bool = True
    implement_width_m: float = Field(1.8, gt=0.2, lt=30)


@api.get("/plots")
async def plots(u=Depends(get_org_user)):
    if u["role"] == "customer":
        raise HTTPException(403, "Not allowed")
    return await db.plots.find({"org_id": u["org_id"]}, {"_id": 0}).to_list(200)


async def _plot_doc(body: PlotIn, u):
    if any(len(c) != 2 or not (-90 <= c[0] <= 90 and -180 <= c[1] <= 180) for c in body.coords):
        raise HTTPException(422, "coords must be [lat, lng] pairs")
    if body.assigned_tractor_id and not await db.tractors.find_one({"id": body.assigned_tractor_id, "org_id": u["org_id"]}):
        raise HTTPException(404, "Tractor not found in your fleet")
    st = area_stats(body.coords)
    if st["area_m2"] < 10:
        raise HTTPException(422, "Polygon area too small")
    return {**body.model_dump(), **st, "updated_at": now().isoformat()}


@api.post("/plots")
async def create_plot(body: PlotIn, u=Depends(roles("owner"))):
    p = {"id": new_id("plot_"), "org_id": u["org_id"], **await _plot_doc(body, u), "created_at": now()}
    await db.plots.insert_one(dict(p))
    return clean(p)


@api.put("/plots/{pid}")
async def update_plot(pid: str, body: PlotIn, u=Depends(roles("owner"))):
    r = await db.plots.update_one({"id": pid, "org_id": u["org_id"]}, {"$set": await _plot_doc(body, u)})
    if not r.matched_count:
        raise HTTPException(404, "Plot not found")
    return clean(await db.plots.find_one({"id": pid}))


@api.delete("/plots/{pid}")
async def delete_plot(pid: str, u=Depends(roles("owner"))):
    r = await db.plots.delete_one({"id": pid, "org_id": u["org_id"]})
    if not r.deleted_count:
        raise HTTPException(404, "Plot not found")
    return {"ok": True}


# ---------------- Alerts ----------------
def _alert_filter(u, severity=None, tractor_id=None, unread=None):
    f = {"org_id": u["org_id"]}
    if u["role"] == "customer":
        raise HTTPException(403, "Not allowed")
    if u["role"] == "operator":
        f["tractor_id"] = {"$in": u.get("assigned_tractor_ids", [])}
    if tractor_id:
        f["tractor_id"] = tractor_id if u["role"] != "operator" or tractor_id in u.get("assigned_tractor_ids", []) else "__none__"
    if severity:
        f["severity"] = severity
    if unread:
        f["read"] = False
    return f


@api.get("/alerts")
async def alerts(severity: Optional[str] = None, tractor_id: Optional[str] = None, unread: bool = False,
                 limit: int = Query(100, le=500), u=Depends(get_org_user)):
    return await db.alerts.find(_alert_filter(u, severity, tractor_id, unread), {"_id": 0}).sort("last_seen", -1).limit(limit).to_list(limit)


@api.get("/alerts/unread-count")
async def unread_count(u=Depends(get_org_user)):
    if u["role"] == "customer":
        return {"count": 0}
    return {"count": await db.alerts.count_documents(_alert_filter(u, unread=True))}


@api.get("/alerts/{aid}")
async def get_alert(aid: str, u=Depends(get_org_user)):
    a = await db.alerts.find_one({**_alert_filter(u), "id": aid}, {"_id": 0})
    if not a:
        raise HTTPException(404, "Alert not found or not accessible")
    return a


@api.post("/alerts/read-all")
async def read_all(u=Depends(get_org_user)):
    await db.alerts.update_many(_alert_filter(u), {"$set": {"read": True}})
    return {"ok": True}


@api.post("/alerts/{aid}/{action}")
async def alert_action(aid: str, action: Literal["read", "ack"], u=Depends(get_org_user)):
    upd = {"read": True} if action == "read" else {"read": True, "acknowledged": True, "acknowledged_by": u["name"], "acknowledged_at": now()}
    r = await db.alerts.update_one({**_alert_filter(u), "id": aid}, {"$set": upd})
    if not r.matched_count:
        raise HTTPException(404, "Alert not found")
    return {"ok": True}


# ---------------- Shifts & SOS ----------------
class ShiftStart(BaseModel):
    tractor_id: str
    plot_id: Optional[str] = None


async def _scoped_tractor(u, tid):
    tr = await db.tractors.find_one({**tractor_scope(u), "id": tid}, {"_id": 0})
    if not tr:
        raise HTTPException(404, "Tractor not found or not assigned to you")
    return tr


@api.get("/shifts")
async def shifts(tractor_id: Optional[str] = None, operator_id: Optional[str] = None, u=Depends(get_org_user)):
    f = tractor_scope(u)
    q = {"org_id": u["org_id"]}
    if u["role"] == "operator":
        q["operator_id"] = u["id"]
    if tractor_id:
        q["tractor_id"] = tractor_id
    elif "id" in f:
        q["tractor_id"] = f["id"]
    if operator_id and u["role"] == "owner":
        q["operator_id"] = operator_id
    return await db.shifts.find(q, {"_id": 0}).sort("start", -1).limit(100).to_list(100)


@api.post("/shifts/start")
async def start_shift(body: ShiftStart, u=Depends(roles("owner", "operator"))):
    tr = await _scoped_tractor(u, body.tractor_id)
    if await db.shifts.find_one({"tractor_id": tr["id"], "status": "active"}):
        raise HTTPException(409, "A shift is already active on this tractor")
    plot = await tractor_plot(tr)
    sh = {"id": new_id("sh_"), "org_id": u["org_id"], "tractor_id": tr["id"], "operator_id": u["id"], "operator_name": u["name"],
          "plot_id": body.plot_id or (plot or {}).get("id"), "start": now(), "end": None, "status": "active"}
    await db.shifts.insert_one(dict(sh))
    lt = tr.get("latest") or {}
    await raise_alert(u["org_id"], tr, "shift_start", f"{u['name']} started a shift", lt.get("lat"), lt.get("lng"))
    return clean(sh)


@api.post("/shifts/{sid}/end")
async def end_shift(sid: str, u=Depends(roles("owner", "operator"))):
    q = {"id": sid, "org_id": u["org_id"], "status": "active"}
    if u["role"] == "operator":
        q["operator_id"] = u["id"]
    sh = await db.shifts.find_one(q, {"_id": 0})
    if not sh:
        raise HTTPException(404, "Active shift not found")
    await db.shifts.update_one({"id": sid}, {"$set": {"end": now(), "status": "completed"}})
    tr = await db.tractors.find_one({"id": sh["tractor_id"]}, {"_id": 0})
    lt = tr.get("latest") or {}
    await raise_alert(u["org_id"], tr, "shift_end", f"{u['name']} ended the shift", lt.get("lat"), lt.get("lng"))
    return {"ok": True}


class SOSIn(BaseModel):
    tractor_id: str
    lat: Optional[float] = None
    lng: Optional[float] = None


@api.post("/sos")
async def sos(body: SOSIn, u=Depends(roles("owner", "operator"))):
    tr = await _scoped_tractor(u, body.tractor_id)
    lt = tr.get("latest") or {}
    aid = await raise_alert(u["org_id"], tr, "sos", f"SOS raised by {u['name']}", body.lat or lt.get("lat"), body.lng or lt.get("lng"))
    return {"ok": True, "alert_id": aid, "note": "In-app alert delivered. SMS/WhatsApp providers are not configured in Stage 1."}


# ---------------- Playback & coverage ----------------
@api.get("/playback")
async def playback(tractor_id: str, date: Optional[str] = None, shift_id: Optional[str] = None, plot_id: Optional[str] = None,
                   operator_id: Optional[str] = None, width_m: Optional[float] = None, u=Depends(roles("owner", "operator"))):
    tr = await _scoped_tractor(u, tractor_id)
    day = datetime.strptime(date, "%Y-%m-%d").replace(tzinfo=IST) if date else ist_day_start(now()).astimezone(IST)
    start, end = day, day + timedelta(days=1)
    windows = None
    if shift_id:
        sh = await db.shifts.find_one({"id": shift_id, "org_id": u["org_id"]}, {"_id": 0})
        if not sh:
            raise HTTPException(404, "Shift not found")
        start, end = sh["start"], sh["end"] or now()
    elif operator_id:
        shs = await db.shifts.find({"org_id": u["org_id"], "tractor_id": tractor_id, "operator_id": operator_id,
                                    "start": {"$gte": start, "$lt": end}}, {"_id": 0}).to_list(50)
        windows = [(s["start"], s["end"] or now()) for s in shs]
    pts = await fetch_points(tr["id"], start, end)
    if windows is not None:
        pts = [p for p in pts if any(a <= p["ts"] <= b for a, b in windows)]
    plot = (await db.plots.find_one({"id": plot_id, "org_id": u["org_id"]}, {"_id": 0}) if plot_id else await tractor_plot(tr))
    s = await org_settings(u["org_id"])
    width = width_m or (plot or {}).get("implement_width_m") or s["implement_width_m"]
    cov = coverage(pts, plot["coords"], width) if plot else None
    stats = summarize(pts)
    step = max(1, len(pts) // 1500)
    view = pts[::step] + ([pts[-1]] if pts and (len(pts) - 1) % step else [])
    return {
        "tractor": {"id": tr["id"], "name": tr["name"]}, "plot": plot, "width_m": width,
        "points": [{"t": p["ts"], "lat": p["lat"], "lng": p["lng"], "s": p.get("speed_kmh"), "h": p.get("heading"),
                    "w": bool(p.get("implement_engaged"))} for p in view],
        "stats": stats, "coverage": cov, "source": pts[0]["telemetry_source"] if pts else None,
        "duration_h": round((pts[-1]["ts"] - pts[0]["ts"]).total_seconds() / 3600, 2) if pts else 0,
    }


# ---------------- Utilization reports ----------------
async def _util(u, period, tractor_id):
    days = {"daily": 1, "weekly": 7, "monthly": 30}[period]
    trs = await list_tractors(u)
    if tractor_id:
        trs = [t for t in trs if t["id"] == tractor_id]
    today = ist_day_start(now())
    rows = []
    for t in trs:
        for i in range(days - 1, -1, -1):
            d0 = today - timedelta(days=i)
            r = await tractor_day(t, d0) if i else await cached_today(t)
            rows.append({"date": d0.astimezone(IST).date().isoformat(), "tractor_id": t["id"], "tractor": t["name"], **r})
    keys = ["ignition_on_h", "motor_run_h", "working_h", "idle_h", "travel_h", "charging_h", "parked_h", "offline_h", "distance_km", "acres",
            "diesel_l_avoided", "fuel_savings_inr", "co2_saved_t"]
    total = {k: _sum([r.get(k) for r in rows], 4 if k == "co2_saved_t" else 2) for k in keys}
    total["sustain_basis"] = "simulated" if any(r.get("sustain_basis") == "simulated" for r in rows) else "estimated"
    return rows, total


@api.get("/reports/utilization")
async def utilization(period: Literal["daily", "weekly", "monthly"] = "weekly", tractor_id: Optional[str] = None,
                      u=Depends(roles("owner", "operator"))):
    rows, total = await _util(u, period, tractor_id)
    return {"period": period, "rows": rows, "total": total,
            "notes": ["Durations computed from telemetry timestamps; gaps > 2 min (active) are counted as offline/unknown.",
                      "12V ignition is not treated as verified motor activity.",
                      "Working hours and acreage are estimates; simulator data is labelled 'simulated'."]}


@api.get("/reports/utilization.csv")
async def utilization_csv(period: Literal["daily", "weekly", "monthly"] = "weekly", tractor_id: Optional[str] = None,
                          u=Depends(roles("owner", "operator"))):
    rows, _ = await _util(u, period, tractor_id)
    buf = io.StringIO()
    cols = ["date", "tractor", "ignition_on_h", "motor_run_h", "motor_hours_basis", "working_h", "idle_h", "travel_h",
            "charging_h", "parked_h", "offline_h", "distance_km", "acres",
            "diesel_l_avoided", "ev_kwh", "co2_saved_t", "fuel_savings_inr", "sustain_basis", "records"]
    w = csv.DictWriter(buf, fieldnames=cols, extrasaction="ignore")
    buf.write("# VRD.ai utilization report - CO2 = avoided diesel tailpipe emissions (estimated, assumption-based)\n")
    w.writeheader()
    w.writerows(rows)
    return Response(buf.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": f"attachment; filename=vrd_ai_utilization_{period}.csv"})


# ---------------- Rentals & invoices ----------------
class RentalIn(BaseModel):
    customer_name: str = Field(min_length=2)
    customer_phone: str = Field(min_length=10)
    tractor_id: str
    operator_id: Optional[str] = None
    start_date: str
    end_date: str
    billing_method: Literal["hourly", "per_acre"] = "hourly"
    hourly_rate: float = Field(800.0, ge=0)
    per_acre_rate: float = Field(1500.0, ge=0)
    billable_quantity: float = Field(0, ge=0)
    quantity_basis: Literal["manual", "estimated", "verified"] = "manual"
    discount: float = Field(0, ge=0)
    additional_charges: float = Field(0, ge=0)
    payment_status: Literal["pending", "partial", "paid"] = "pending"


def _rental_out(r):
    r = clean(r)
    r.update(totals(r))
    return r


async def _rental_scope(u):
    if u["role"] == "customer":
        return {"org_id": u["org_id"], "$or": [{"customer_user_id": u["id"]}, {"customer_phone": {"$regex": phone_tail(u.get("phone")) + "$"}}]}
    if u["role"] == "operator":
        raise HTTPException(403, "Operators cannot access billing")
    return {"org_id": u["org_id"]}


@api.get("/rentals")
async def rentals(u=Depends(get_org_user)):
    return [_rental_out(r) for r in await db.rentals.find(await _rental_scope(u)).sort("created_at", -1).to_list(500)]


async def _validate_rental(body: RentalIn, u):
    if not await db.tractors.find_one({"id": body.tractor_id, "org_id": u["org_id"]}):
        raise HTTPException(404, "Tractor not found in your fleet")
    if body.end_date < body.start_date:
        raise HTTPException(422, "End date must be after start date")
    op = await db.users.find_one({"id": body.operator_id, "org_id": u["org_id"]}) if body.operator_id else None
    cust = await db.users.find_one({"org_id": u["org_id"], "phone_tail": phone_tail(body.customer_phone), "role": "customer"})
    return {**body.model_dump(), "operator_name": (op or {}).get("name"), "customer_user_id": (cust or {}).get("id")}


@api.post("/rentals")
async def create_rental(body: RentalIn, u=Depends(roles("owner"))):
    r = {"id": new_id("rent_"), "org_id": u["org_id"], **await _validate_rental(body, u), "status": "draft", "invoice_no": None,
         "work_summary": None, "created_at": now()}
    await db.rentals.insert_one(dict(r))
    return _rental_out(r)


async def _rental(u, rid):
    r = await db.rentals.find_one({**await _rental_scope(u), "id": rid})
    if not r:
        raise HTTPException(404, "Rental not found")
    return r


@api.put("/rentals/{rid}")
async def update_rental(rid: str, body: RentalIn, u=Depends(roles("owner"))):
    r = await _rental(u, rid)
    if r["status"] == "finalized":
        upd = {"payment_status": body.payment_status}  # finalized invoices are locked except payment status
    else:
        upd = {**await _validate_rental(body, u), "status": "draft"}
    await db.rentals.update_one({"id": rid}, {"$set": upd})
    return _rental_out(await db.rentals.find_one({"id": rid}))


async def _work_summary(r):
    tr = await db.tractors.find_one({"id": r["tractor_id"]}, {"_id": 0})
    d0 = datetime.strptime(r["start_date"], "%Y-%m-%d").replace(tzinfo=IST)
    d1 = datetime.strptime(r["end_date"], "%Y-%m-%d").replace(tzinfo=IST)
    wh = acres = 0.0
    d = d0
    while d <= d1 and (d1 - d0).days <= 62:
        s = await tractor_day(tr, d)
        wh += s["working_h"]
        acres += s["acres"]
        d += timedelta(days=1)
    return {"working_h": round(wh, 2), "acres": round(acres, 3), "basis": "estimated",
            "source": "simulator" if tr.get("sim") else "live"}


@api.post("/rentals/{rid}/compute")
async def compute_rental(rid: str, u=Depends(roles("owner"))):
    r = await _rental(u, rid)
    if r["status"] == "finalized":
        raise HTTPException(409, "Invoice already finalized")
    ws = await _work_summary(r)
    qty = ws["working_h"] if r["billing_method"] == "hourly" else ws["acres"]
    await db.rentals.update_one({"id": rid}, {"$set": {"work_summary": ws, "billable_quantity": round(qty, 2),
                                                       "quantity_basis": "estimated", "status": "draft"}})
    return _rental_out(await db.rentals.find_one({"id": rid}))


@api.post("/rentals/{rid}/review")
async def review_rental(rid: str, u=Depends(roles("owner"))):
    r = await _rental(u, rid)
    if r["status"] == "finalized":
        raise HTTPException(409, "Already finalized")
    await db.rentals.update_one({"id": rid}, {"$set": {"status": "reviewed", "reviewed_by": u["name"], "reviewed_at": now()}})
    return _rental_out(await db.rentals.find_one({"id": rid}))


@api.post("/rentals/{rid}/finalize")
async def finalize_rental(rid: str, u=Depends(roles("owner"))):
    r = await _rental(u, rid)
    if r["status"] != "reviewed":
        raise HTTPException(409, "Invoice must be reviewed by an administrator before finalizing")
    n = await db.invoices.count_documents({"org_id": u["org_id"]}) + 1
    inv_no = f"VRD-INV-{now().astimezone(IST).year}-{n:04d}"
    await db.rentals.update_one({"id": rid}, {"$set": {"status": "finalized", "invoice_no": inv_no, "finalized_at": now()}})
    r = await db.rentals.find_one({"id": rid}, {"_id": 0})
    await db.invoices.insert_one({"id": new_id("inv_"), "org_id": u["org_id"], "rental_id": rid, "invoice_no": inv_no,
                                  "snapshot": {**r, **totals(r)}, "created_at": now()})
    return _rental_out(r)


@api.get("/rentals/{rid}/invoice.pdf")
async def rental_pdf(rid: str, u=Depends(get_org_user)):
    r = await _rental(u, rid)
    tr = await db.tractors.find_one({"id": r["tractor_id"]}, {"_id": 0})
    return Response(invoice_pdf(r, tr), media_type="application/pdf",
                    headers={"Content-Disposition": f"inline; filename={r.get('invoice_no') or 'draft-' + rid}.pdf"})


class GuestIn(BaseModel):
    hours: int = Field(72, ge=1, le=24 * 30)


@api.post("/rentals/{rid}/guest-link")
async def guest_link(rid: str, body: GuestIn, u=Depends(roles("owner"))):
    await _rental(u, rid)
    g = {"token": secrets.token_urlsafe(16), "org_id": u["org_id"], "rental_id": rid, "expires_at": now() + timedelta(hours=body.hours),
         "revoked": False, "created_at": now()}
    await db.guest_links.insert_one(dict(g))
    return clean(g)


@api.get("/rentals/{rid}/guest-links")
async def guest_links(rid: str, u=Depends(roles("owner"))):
    return await db.guest_links.find({"rental_id": rid, "org_id": u["org_id"]}, {"_id": 0}).to_list(50)


@api.delete("/guest-links/{token}")
async def revoke_guest(token: str, u=Depends(roles("owner"))):
    await db.guest_links.update_one({"token": token, "org_id": u["org_id"]}, {"$set": {"revoked": True}})
    return {"ok": True}


@api.get("/guest/{token}")
async def guest_view(token: str):
    g = await db.guest_links.find_one({"token": token}, {"_id": 0})
    if not g or g["revoked"] or g["expires_at"] < now():
        raise HTTPException(404, "This link is invalid, expired or revoked")
    r = await db.rentals.find_one({"id": g["rental_id"]}, {"_id": 0})
    tr = await db.tractors.find_one({"id": r["tractor_id"]}, {"_id": 0, "name": 1, "registration": 1})
    keep = ["customer_name", "start_date", "end_date", "billing_method", "billable_quantity", "quantity_basis", "work_summary",
            "payment_status", "status", "invoice_no", "discount", "additional_charges"]
    return {"rental": {**{k: r.get(k) for k in keep}, **totals(r)}, "tractor": tr, "expires_at": g["expires_at"]}


# ---------------- Devices ----------------
@api.get("/device-profiles")
async def device_profiles(u=Depends(get_org_user)):
    return await db.device_profiles.find({}, {"_id": 0}).to_list(50)


@api.get("/devices")
async def devices(u=Depends(roles("owner"))):
    return await db.devices.find({"org_id": u["org_id"]}, {"_id": 0, "api_key_hash": 0}).to_list(500)


class DeviceIn(BaseModel):
    device_code: str = Field(min_length=3)
    imei: str = Field(min_length=6)
    profile_id: Literal["ajjas_lite_4g", "ajjas_pro_max", "ajjas_go", "generic_gps"]
    tractor_id: Optional[str] = None
    installation_date: Optional[str] = None
    firmware: Optional[str] = None
    sim_network: Optional[str] = None
    status: Literal["pending", "active", "inactive"] = "pending"


@api.post("/devices")
async def register_device(body: DeviceIn, u=Depends(roles("owner"))):
    if await db.devices.find_one({"device_code": body.device_code}):
        raise HTTPException(409, "Device ID already registered")
    if body.tractor_id:
        if not await db.tractors.find_one({"id": body.tractor_id, "org_id": u["org_id"]}):
            raise HTTPException(404, "Tractor not found in your fleet")
    key = "vrd_" + secrets.token_urlsafe(24)
    d = {"id": new_id("dev_"), "org_id": u["org_id"], **body.model_dump(), "api_key_hash": sha256(key), "last_seen": None, "created_at": now()}
    await db.devices.insert_one(dict(d))
    if body.tractor_id:
        await db.tractors.update_one({"id": body.tractor_id}, {"$set": {"device_id": d["id"]}})
    return {**clean(d), "api_key": key, "api_key_note": "Shown once. Store it in the device configuration."}


@api.post("/devices/{did}/rotate-key")
async def rotate_key(did: str, u=Depends(roles("owner"))):
    key = "vrd_" + secrets.token_urlsafe(24)
    r = await db.devices.update_one({"id": did, "org_id": u["org_id"]}, {"$set": {"api_key_hash": sha256(key)}})
    if not r.matched_count:
        raise HTTPException(404, "Device not found")
    return {"api_key": key}


# ---------------- Simulated immobilization ----------------
class ImmobIn(BaseModel):
    action: Literal["lock", "unlock"]
    confirm: bool = False


@api.post("/tractors/{tid}/immobilize")
async def immobilize(tid: str, body: ImmobIn, u=Depends(roles("owner"))):
    tr = await db.tractors.find_one({"id": tid, "org_id": u["org_id"]}, {"_id": 0})
    if not tr:
        raise HTTPException(404, "Tractor not found")
    if not body.confirm:
        raise HTTPException(400, "Explicit confirmation is required")
    t = now()
    states = [{"state": "requested", "at": t}, {"state": "validating", "at": t}]
    reasons, result = [], None
    l = tr.get("latest")
    dev = await db.devices.find_one({"id": tr.get("device_id")}) if tr.get("device_id") else None
    prof = await db.device_profiles.find_one({"id": (dev or {}).get("profile_id")}) if dev else None
    cap = ((prof or {}).get("capabilities") or {}).get("immobilization", "unsupported")
    if cap != "simulated":
        reasons.append("Hardware immobilization is disabled until OEM-approved integration and safety testing are complete")
    if body.action == "lock":
        if not l:
            reasons.append("No telemetry available — safety state unknown")
        else:
            age = (t - tr["last_ts"]).total_seconds()
            if age > 300:
                result = "expired"
                reasons.append(f"Telemetry is {int(age)}s old — device offline; command not queued")
            elif age > 60:
                reasons.append(f"Telemetry not fresh ({int(age)}s old, max 60s)")
            for f, label in (("speed_kmh", "Speed"), ("motor_running", "Motor status"), ("implement_engaged", "Implement status")):
                if l.get(f) is None:
                    reasons.append(f"{label} not available — cannot confirm safe state")
            if (l.get("speed_kmh") or 0) > 0.5:
                reasons.append(f"Tractor is moving ({l['speed_kmh']:.1f} km/h)")
            if l.get("motor_running"):
                reasons.append("Traction motor is ON")
            if l.get("implement_engaged"):
                reasons.append("Implement is engaged")
    result = result or ("rejected" if reasons else "acknowledged")
    states.append({"state": result, "at": now()})
    if result == "acknowledged":
        await db.tractors.update_one({"id": tid}, {"$set": {"immobilized_sim": body.action == "lock"}})
    cmd = {"id": new_id("cmd_"), "org_id": u["org_id"], "tractor_id": tid, "tractor_name": tr["name"], "action": body.action,
           "mode": "simulated", "behavior": "restart_inhibition", "requested_by": u["name"], "states": states, "result": result,
           "reasons": reasons, "created_at": t}
    await db.commands.insert_one(dict(cmd))
    lt = l or {}
    await raise_alert(u["org_id"], tr, "immobilization", f"Simulated {body.action}: {result.upper()}", lt.get("lat"), lt.get("lng"), "simulator")
    return clean(cmd)


@api.get("/commands")
async def commands(u=Depends(roles("owner"))):
    return await db.commands.find({"org_id": u["org_id"]}, {"_id": 0}).sort("created_at", -1).limit(100).to_list(100)


# ---------------- Notification prefs ----------------
class PrefsIn(BaseModel):
    in_app: bool = True
    critical_only: bool = False
    push: bool = False
    sms: bool = False
    whatsapp: bool = False


@api.get("/notification-prefs")
async def get_prefs(u=Depends(get_org_user)):
    p = await db.notification_prefs.find_one({"user_id": u["id"]}, {"_id": 0}) or {**PrefsIn().model_dump(), "user_id": u["id"]}
    p["provider_status"] = {"in_app": "active", "push": "not_configured", "sms": "not_configured", "whatsapp": "not_configured"}
    return p


@api.put("/notification-prefs")
async def put_prefs(body: PrefsIn, u=Depends(get_org_user)):
    await db.notification_prefs.update_one({"user_id": u["id"]}, {"$set": {**body.model_dump(), "user_id": u["id"]}}, upsert=True)
    return await get_prefs(u)


# ---------------- Simulator ----------------
@api.get("/simulator")
async def sim_state(u=Depends(roles("owner"))):
    return {"enabled": sim_enabled(), "state": await simulator.get()}


@api.post("/simulator/{action}")
async def sim_control(action: str, u=Depends(roles("owner"))):
    if not sim_enabled():
        raise HTTPException(409, "SIMULATOR_MODE is disabled")
    if u["org_id"] != "org_vrd_demo":
        raise HTTPException(403, "Simulator controls only the demo fleet")
    try:
        return {"state": await simulator.control(action)}
    except ValueError:
        raise HTTPException(400, "Unknown simulator action")


# ---------------- Live hardware ingestion ----------------
class TelemetryIn(BaseModel):
    device_id: str = Field(description="Device ID as registered (device_code)")
    timestamp: datetime = Field(description="ISO8601 with timezone, device GPS fix time")
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    speed_kmh: Optional[float] = Field(None, ge=0, le=200)
    heading: Optional[float] = Field(None, ge=0, le=360)
    gps_accuracy_m: Optional[float] = Field(None, ge=0, le=10000)
    ignition_12v_status: Optional[bool] = None
    aux_voltage: Optional[float] = Field(None, ge=0, le=60)
    motor_running: Optional[bool] = None
    implement_engaged: Optional[bool] = None
    ev_soc_percent: Optional[float] = Field(None, ge=0, le=100)
    charging_status: Optional[Literal["charging", "complete", "not_charging"]] = None
    gsm_signal: Optional[int] = Field(None, ge=0, le=100)
    tamper_alert: Optional[Literal["none", "vibration", "tilt", "tow"]] = None
    power_connected: Optional[bool] = None
    tractor_id: Optional[str] = None


class IngestBatch(BaseModel):
    records: List[TelemetryIn] = Field(min_length=1, max_length=500, description="Buffered/historical packets")


FIELD_CAP = {"ignition_12v_status": "ignition", "aux_voltage": "aux_voltage", "power_connected": "power_disconnect",
             "motor_running": "bms_can", "ev_soc_percent": "bms_can", "charging_status": "bms_can", "implement_engaged": "implement_sensor"}
_rate: dict = {}
RATE_LIMIT = 120  # requests per device per minute


@app.post("/api/v1/telemetry/ingest", tags=["Hardware ingestion"],
          summary="Ingest normalized telemetry (single packet or buffered batch)")
async def ingest(payload: Union[IngestBatch, TelemetryIn], x_device_api_key: str = Header(..., alias="X-Device-API-Key")):
    dev = await db.devices.find_one({"api_key_hash": sha256(x_device_api_key)}, {"_id": 0})
    if not dev:
        raise HTTPException(401, "Invalid device API key")
    if dev.get("status") == "inactive":
        raise HTTPException(403, "Device is inactive")
    win = int(time.time() // 60)
    k = (dev["id"], win)
    _rate[k] = _rate.get(k, 0) + 1
    if _rate[k] > RATE_LIMIT:
        raise HTTPException(429, "Rate limit exceeded (120 requests/minute per device)")
    tr = await db.tractors.find_one({"id": dev.get("tractor_id"), "org_id": dev["org_id"]}, {"_id": 0}) if dev.get("tractor_id") else None
    if not tr:
        raise HTTPException(409, "Device is not assigned to a tractor in its organization")
    prof = await db.device_profiles.find_one({"id": dev["profile_id"]}, {"_id": 0}) or {"capabilities": {}}
    caps = prof["capabilities"]
    batch = isinstance(payload, IngestBatch)
    recs = sorted(payload.records if batch else [payload], key=lambda r: r.timestamp)
    results, t = [], now()
    for r in recs:
        res = {"timestamp": r.timestamp.isoformat()}
        if r.device_id != dev["device_code"]:
            res["status"] = "rejected_device_mismatch"
        elif r.tractor_id and r.tractor_id != tr["id"]:
            res["status"] = "rejected_tractor_mismatch"
        elif r.timestamp.tzinfo is None:
            res["status"] = "rejected_timestamp_no_timezone"
        elif r.timestamp > t + timedelta(minutes=2):
            res["status"] = "rejected_timestamp_in_future"
        elif r.timestamp < t - timedelta(days=30):
            res["status"] = "rejected_timestamp_too_old"
        else:
            data = r.model_dump()
            for f, c in FIELD_CAP.items():
                if caps.get(c, "unsupported") == "unsupported":
                    data[f] = None  # never store readings the device cannot measure
            if data.get("tamper_alert") in ("vibration", "tilt") and caps.get(data["tamper_alert"], "unsupported") == "unsupported":
                data["tamper_alert"] = None
            res["status"] = await process_record(dev, tr, data, "live")
            tr = await db.tractors.find_one({"id": tr["id"]}, {"_id": 0})
        results.append(res)
    if not batch and results[0]["status"].startswith("rejected"):
        raise HTTPException(422 if "device" not in results[0]["status"] else 403, results[0]["status"])
    summary = {s: sum(1 for x in results if x["status"] == s) for s in {x["status"] for x in results}}
    return {"device_id": dev["device_code"], "tractor_id": tr["id"], "summary": summary, "results": results}


# ---------------- WebSocket ----------------
@app.websocket("/api/ws")
async def ws_endpoint(ws: WebSocket, token: str = ""):
    try:
        u = await user_from_token(token)
    except HTTPException:
        await ws.close(code=4401)
        return
    if not u.get("org_id"):
        await ws.close(code=4403)
        return
    await ws.accept()
    hub.add(u["org_id"], ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        hub.remove(u["org_id"], ws)


app.include_router(api)
app.include_router(clerk_router)
app.add_middleware(CORSMiddleware, allow_credentials=True, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


async def ensure_indexes():
    for coll, models in INDEXES.items():
        for m in models:
            with suppress(Exception):
                await db[coll].create_indexes([m])


@app.on_event("startup")
async def startup():
    await ensure_indexes()
    await seed()
    # Stage 2 non-destructive migrations: rebrand profile names, archive the temporary live-test tractor
    for p in PROFILES:
        await db.device_profiles.update_one({"id": p["id"]}, {"$set": {"name": p["name"], "vendor": p["vendor"]}})
    if not await db.meta.find_one({"id": "stage2_archive_004"}):
        await db.tractors.update_one({"id": "trk_004"}, {"$set": {"archived": True, "archived_reason": "temporary ingestion test record"}})
        await db.meta.insert_one({"id": "stage2_archive_004", "at": now()})
    app.state.tasks = [asyncio.create_task(simulator.loop()), asyncio.create_task(engine.offline_watch())]


@app.on_event("shutdown")
async def shutdown():
    for t in app.state.tasks:
        t.cancel()
    client.close()
