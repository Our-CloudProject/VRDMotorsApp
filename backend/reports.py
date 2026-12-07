"""Work-hour / utilization calculations from telemetry timestamps, and coverage summaries."""
from datetime import datetime, timedelta, timezone

from core import db, now, org_settings
from geo import coverage, haversine_m
from sustain import assumptions_for, calc

IST = timezone(timedelta(hours=5, minutes=30))
GAP_ACTIVE_S = 120  # max credited interval while ignition ON; longer gaps => offline/unknown
GAP_PARKED_S = 900  # parked trackers send sparse heartbeats


def classify(r):
    if r.get("charging_status") == "charging":
        return "charging"
    moving = (r.get("speed_kmh") or 0) > 0.5
    if r.get("ignition_12v_status"):
        if moving and (r.get("implement_engaged") or (r.get("implement_engaged") is None and r.get("motor_running"))):
            return "working"
        if moving:
            return "travel"
        return "idle"
    return "parked"


def summarize(records, motor_verified=False):
    out = {k: 0.0 for k in ("ignition_on_s", "motor_run_s", "working_s", "travel_s", "idle_s", "charging_s", "parked_s", "offline_s")}
    dist = 0.0
    motor_known = False
    for a, b in zip(records, records[1:]):
        dt = (b["ts"] - a["ts"]).total_seconds()
        if dt <= 0:
            continue
        state = classify(a)
        cap = GAP_PARKED_S if state in ("parked", "charging") else GAP_ACTIVE_S
        credited = min(dt, cap)
        out["offline_s"] += dt - credited  # missing telemetry is never counted as work
        out[f"{state}_s" if state != "travel" else "travel_s"] += credited
        if a.get("ignition_12v_status"):
            out["ignition_on_s"] += credited
        if a.get("motor_running") is not None:
            motor_known = True
            if a["motor_running"]:
                out["motor_run_s"] += credited
        if dt <= GAP_ACTIVE_S:
            d = haversine_m(a["lat"], a["lng"], b["lat"], b["lng"])
            if d < 300:
                dist += d
    h = {k.replace("_s", "_h"): round(v / 3600, 2) for k, v in out.items()}
    h["distance_km"] = round(dist / 1000, 2)
    src = records[0].get("telemetry_source") if records else None
    h["motor_hours_basis"] = (
        "not_available" if not motor_known else ("verified" if motor_verified and src == "live" else ("simulated" if src == "simulator" else "unverified"))
    )
    h["working_hours_basis"] = "estimated"
    h["records"] = len(records)
    return h


async def fetch_points(tractor_id, start, end):
    return await db.telemetry.find(
        {"tractor_id": tractor_id, "ts": {"$gte": start, "$lt": end}}, {"_id": 0, "received_at": 0}
    ).sort("ts", 1).to_list(200000)


async def tractor_plot(tractor):
    return await db.plots.find_one({"org_id": tractor["org_id"], "assigned_tractor_id": tractor["id"]}, {"_id": 0})


async def day_coverage(tractor, plot, day_start, points=None):
    """Coverage for one IST day; past days cached in coverage_summaries."""
    if not plot:
        return None
    day_key = day_start.astimezone(IST).strftime("%Y-%m-%d")
    s = await org_settings(tractor["org_id"])
    width = float(plot.get("implement_width_m") or s["implement_width_m"])
    is_past = day_start + timedelta(days=1) < now()
    key = {"tractor_id": tractor["id"], "plot_id": plot["id"], "date": day_key, "width": width, "plot_v": plot.get("updated_at")}
    if is_past:
        c = await db.coverage_summaries.find_one(key, {"_id": 0})
        if c:
            return c["result"]
    pts = points if points is not None else await fetch_points(tractor["id"], day_start, day_start + timedelta(days=1))
    res = coverage(pts, plot["coords"], width)
    res.pop("geometry", None)
    if is_past:
        await db.coverage_summaries.update_one(key, {"$set": {**key, "org_id": tractor["org_id"], "result": res}}, upsert=True)
    return res


def ist_day_start(d: datetime) -> datetime:
    loc = d.astimezone(IST)
    return datetime(loc.year, loc.month, loc.day, tzinfo=IST).astimezone(timezone.utc)


async def tractor_day(tractor, day_start):
    pts = await fetch_points(tractor["id"], day_start, day_start + timedelta(days=1))
    summ = summarize(pts)
    plot = await tractor_plot(tractor)
    cov = await day_coverage(tractor, plot, day_start, pts)
    summ["acres"] = cov["covered_acres"] if cov else 0
    a = await assumptions_for(tractor["org_id"], tractor, day_start)
    summ.update(calc(summ["working_h"] if pts else None, a, pts[0]["telemetry_source"] if pts else None))
    return summ
