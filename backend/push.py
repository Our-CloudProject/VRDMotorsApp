"""Push notifications via the Emergent managed relay (SuprSend -> FCM v1 / APNs).
Tokens are relayed to the provider; we only keep registration metadata (no raw tokens) for
routing, logout removal and audit. Delivery attempts are logged in `push_logs`."""
import asyncio
import logging
import os

import httpx

from core import db, now, sha256

log = logging.getLogger("vrd.push")
PUSH_BASE_URL = "https://integrations.emergentagent.com"
PUSH_KEY = os.environ.get("EMERGENT_PUSH_KEY", "placeholder")
_client = httpx.AsyncClient(base_url=PUSH_BASE_URL, headers={"X-Push-Key": PUSH_KEY}, timeout=10.0)

CRITICAL_CHANNEL = {"channel_id": "critical_theft_alerts", "sound": "vrd_alarm.wav"}
OPERATIONAL_CHANNEL = {"channel_id": "operational_updates"}
CRITICAL_TYPES = {"geofence_breach", "wire_cut", "tow_detected", "unauthorized_vibration", "tilt_detected", "sos"}
PUSH_TYPES = CRITICAL_TYPES | {"overspeed", "shift_start", "shift_end", "charging_complete", "low_soc", "device_offline"}


def push_configured() -> bool:
    return bool(PUSH_KEY) and PUSH_KEY != "placeholder"


async def register(user: dict, platform: str, device_token: str, install_id: str):
    status = "mock_registered"
    if push_configured():
        resp = await _client.post("/api/v1/push/users/register", json={"user_id": user["id"], "platform": platform, "device_token": device_token})
        if resp.status_code >= 400:
            raise RuntimeError(f"push register failed {resp.status_code}")
        status = "registered"
    await db.push_registrations.update_one(
        {"user_id": user["id"], "install_id": install_id},
        {"$set": {"user_id": user["id"], "org_id": user["org_id"], "install_id": install_id, "platform": platform,
                  "token_hash": sha256(device_token), "active": True, "status": status, "updated_at": now()}},
        upsert=True,
    )
    return status


async def unregister(user: dict, install_id: str):
    await db.push_registrations.update_many({"user_id": user["id"], "install_id": install_id}, {"$set": {"active": False, "updated_at": now()}})


async def send_push(recipients: list[str], data: dict, idempotency_key: str | None = None, _attempt: int = 0) -> str:
    if not recipients:
        return "no_recipients"
    if not push_configured():
        return "mock_logged"  # credentials not available in preview: log only, never retry
    payload: dict = {"recipients": recipients[:100], "data": data}
    if idempotency_key:
        payload["$idempotency_key"] = idempotency_key
    resp = await _client.post("/api/v1/push/trigger", json=payload)
    code = resp.json().get("code", "") if resp.headers.get("content-type", "").startswith("application/json") else ""
    if code == "idempotency_key_in_progress" and idempotency_key and _attempt < 3:
        await asyncio.sleep(3)
        return await send_push(recipients, data, idempotency_key, _attempt + 1)
    if code in ("insufficient_credits", "integration_disabled", "daily_limit_reached"):
        log.warning("Push paused: %s", code)
        return f"paused_{code}"
    if resp.status_code == 401:
        return "error_invalid_key"
    if resp.status_code >= 400:
        return f"error_{resp.status_code}"
    return "sent"


async def _recipients(alert: dict) -> list[str]:
    users = await db.users.find({"org_id": alert["org_id"], "active": {"$ne": False}, "role": {"$in": ["owner", "operator"]}}, {"_id": 0}).to_list(500)
    out = []
    for u in users:
        if u["role"] == "operator" and alert.get("tractor_id") not in u.get("assigned_tractor_ids", []):
            continue  # only users with fleet access to this tractor
        prefs = await db.notification_prefs.find_one({"user_id": u["id"]}) or {}
        if prefs.get("in_app") is False and prefs.get("push") is False:
            continue
        if prefs.get("critical_only") and alert["severity"] != "critical":
            continue
        if not await db.push_registrations.find_one({"user_id": u["id"], "active": True}):
            continue
        out.append(u["id"])
    return out


async def notify_alert(alert: dict):
    """Called once per NEW (deduplicated) alert from the engine. Never raises."""
    if alert["type"] not in PUSH_TYPES:
        return
    try:
        sim = alert.get("source") == "simulator"
        title = f"{'[TEST · SIMULATED] ' if sim else ''}VRD.ai · {alert['title']}"
        url = f"/(tabs)/map?id={alert['tractor_id']}&alert={alert['id']}" if alert.get("tractor_id") else "/(tabs)/alerts"
        ch = CRITICAL_CHANNEL if alert["type"] in CRITICAL_TYPES else OPERATIONAL_CHANNEL
        recips = await _recipients(alert)
        data = {"title": title, "message": f"{alert.get('tractor_name') or ''}: {alert['message']}", "action_url": url, **ch}
        status = await send_push(recips, data, idempotency_key=f"alert-{alert['id']}") if recips else "no_registered_recipients"
    except Exception as e:  # provider errors never block the alert engine
        status, recips, ch = f"error_{type(e).__name__}", [], {}
    await db.push_logs.insert_one({"alert_id": alert["id"], "org_id": alert["org_id"], "type": alert["type"], "recipients": recips,
                                   "channel_id": ch.get("channel_id"), "status": status, "simulated": alert.get("source") == "simulator", "at": now()})
