"""Shared infrastructure: DB, settings, auth (demo JWT + Clerk phone), role guards."""
import os
import re
import uuid
import hashlib
import logging
from datetime import datetime, timezone, timedelta
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")

import jwt  # noqa: E402
import requests  # noqa: E402
from fastapi import HTTPException, Request  # noqa: E402
from motor.motor_asyncio import AsyncIOMotorClient  # noqa: E402
from starlette.concurrency import run_in_threadpool  # noqa: E402

try:
    from backend.clerk_auth import verify_session_token, _secret_key
except ModuleNotFoundError:
    from clerk_auth import verify_session_token, _secret_key

log = logging.getLogger("vrd")
client = AsyncIOMotorClient(os.environ["MONGO_URL"], tz_aware=True)
db = client[os.environ["DB_NAME"]]
JWT_SECRET = os.environ["JWT_SECRET"]

ROLES = ("owner", "operator", "customer")
DEFAULT_SETTINGS = {
    "overspeed_kmh": 15.0,
    "low_aux_voltage": 11.5,
    "low_soc_percent": 20.0,
    "implement_width_m": 1.8,
    "hourly_rate": 800.0,
    "per_acre_rate": 1500.0,
    "geofence_tolerance_m": 5.0,
    "breach_confirm_points": 2,
    "offline_after_s": 60,
}


def now() -> datetime:
    return datetime.now(timezone.utc)


def new_id(prefix: str = "") -> str:
    return f"{prefix}{uuid.uuid4().hex[:12]}"


def sha256(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def demo_enabled() -> bool:
    return os.environ.get("DEMO_MODE", "false").lower() == "true" and os.environ.get("APP_ENV", "preview") != "production"


def sim_enabled() -> bool:
    return os.environ.get("SIMULATOR_MODE", "false").lower() == "true"


def clean(doc):
    if doc is None:
        return None
    doc.pop("_id", None)
    doc.pop("api_key_hash", None)
    return doc


def phone_tail(p: str | None) -> str:
    return re.sub(r"\D", "", p or "")[-10:]


def make_token(user: dict) -> str:
    return jwt.encode(
        {"sub": user["id"], "typ": "app", "exp": now() + timedelta(days=7)}, JWT_SECRET, algorithm="HS256"
    )


async def org_settings(org_id: str) -> dict:
    org = await db.orgs.find_one({"id": org_id}, {"_id": 0, "settings": 1}) or {}
    return {**DEFAULT_SETTINGS, **(org.get("settings") or {})}


def _clerk_phone(clerk_id: str) -> str | None:
    r = requests.get(
        f"https://api.clerk.com/v1/users/{clerk_id}",
        headers={"Authorization": f"Bearer {_secret_key()}", "User-Agent": "vrdmotors"},
        timeout=10,
    )
    if r.status_code != 200:
        return None
    for p in r.json().get("phone_numbers", []):
        if (p.get("verification") or {}).get("status") == "verified":
            return p.get("phone_number")
    return None


async def user_from_token(token: str) -> dict:
    try:
        claims = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        u = await db.users.find_one({"id": claims["sub"]}, {"_id": 0})
        if not u or not u.get("active", True):
            raise HTTPException(401, "User not found or disabled")
        if u.get("auth_provider") == "demo" and not demo_enabled():
            raise HTTPException(401, "Demo accounts are disabled in production")
        return u
    except jwt.InvalidTokenError:
        pass
    if not _secret_key():
        raise HTTPException(401, "Invalid session")
    claims = await run_in_threadpool(verify_session_token, token)
    cid = claims["sub"]
    u = await db.users.find_one({"external_id": cid}, {"_id": 0})
    if u:
        if not u.get("active", True):
            raise HTTPException(401, "User disabled")
        return u
    phone = await run_in_threadpool(_clerk_phone, cid)
    tail = phone_tail(phone)
    if tail:
        existing = await db.users.find_one({"phone_tail": tail, "auth_provider": {"$ne": "demo"}}, {"_id": 0})
        if existing:
            await db.users.update_one({"id": existing["id"]}, {"$set": {"external_id": cid, "auth_provider": "clerk_phone"}})
            existing["external_id"] = cid
            return existing
    admin_tails = {phone_tail(p) for p in os.environ.get("ADMIN_PHONE", "").split(",") if p.strip()}
    is_admin = bool(tail) and tail in admin_tails
    u = {
        "id": new_id("usr_"),
        "name": phone or "Phone user",
        "phone": phone,
        "phone_tail": tail,
        "role": "owner" if is_admin else "customer",
        "org_id": "org_vrd_demo" if is_admin else None,
        "auth_provider": "clerk_phone",
        "external_id": cid,
        "assigned_tractor_ids": [],
        "active": True,
        "created_at": now(),
    }
    await db.users.insert_one(dict(u))
    return u


def _token(request: Request) -> str:
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:]
    return request.query_params.get("token", "")


async def get_user(request: Request) -> dict:
    tok = _token(request)
    if not tok:
        raise HTTPException(401, "Not signed in")
    return await user_from_token(tok)


async def get_org_user(request: Request) -> dict:
    u = await get_user(request)
    if not u.get("org_id"):
        raise HTTPException(403, "Your number is not yet linked to a fleet. Ask your fleet admin to add you.")
    return u


def roles(*allowed):
    async def dep(request: Request) -> dict:
        u = await get_org_user(request)
        if u["role"] not in allowed:
            raise HTTPException(403, f"Role '{u['role']}' is not allowed to perform this action")
        return u

    return dep


def tractor_scope(u: dict) -> dict:
    if u["role"] == "customer":
        raise HTTPException(403, "Rental customers can only view rental summaries")
    f = {"org_id": u["org_id"], "archived": {"$ne": True}}
    if u["role"] == "operator":
        f["id"] = {"$in": u.get("assigned_tractor_ids", [])}
    return f
