"""Reusable sustainability / diesel comparison service. Assumptions are versioned with
effective dates so historical reports stay consistent. CO2 = avoided diesel tailpipe emissions."""
from datetime import timedelta

from core import db, now

DEFAULTS = {"diesel_lph": 3.0, "diesel_price_inr": 90.0, "co2_kg_per_l": 2.68, "ev_kwh_per_h": 5.0, "tariff_inr_per_kwh": 9.0}
KEYS = tuple(DEFAULTS)


async def assumptions_for(org_id: str, tractor: dict | None, day_start):
    doc = await db.sustain_assumptions.find_one(
        {"org_id": org_id, "effective_from": {"$lt": day_start + timedelta(days=1)}}, {"_id": 0}, sort=[("effective_from", -1)]
    )
    vals = {**DEFAULTS, **((doc or {}).get("values") or {})}
    vals.update({k: v for k, v in ((tractor or {}).get("sustain_overrides") or {}).items() if k in KEYS and v is not None})
    return vals


async def save_assumptions(org_id: str, values: dict, user: str):
    vals = {k: float(values[k]) for k in KEYS if k in values}
    cur = await assumptions_for(org_id, None, now())
    doc = {"org_id": org_id, "values": {**cur, **vals}, "effective_from": now(), "set_by": user}
    await db.sustain_assumptions.insert_one(dict(doc))
    return doc


def calc(working_h, a: dict, source: str | None, measured_kwh=None) -> dict:
    if working_h is None:
        return {"co2_saved_t": None, "fuel_savings_inr": None, "sustain_basis": "not_available"}
    diesel_l = working_h * a["diesel_lph"]
    diesel_cost = diesel_l * a["diesel_price_inr"]
    ev_kwh = measured_kwh if measured_kwh is not None else working_h * a["ev_kwh_per_h"]
    ev_cost = ev_kwh * a["tariff_inr_per_kwh"]
    return {
        "diesel_l_avoided": round(diesel_l, 2), "diesel_cost_inr": round(diesel_cost, 2), "ev_kwh": round(ev_kwh, 2),
        "ev_cost_inr": round(ev_cost, 2), "fuel_savings_inr": round(diesel_cost - ev_cost, 2),
        "co2_saved_t": round(diesel_l * a["co2_kg_per_l"] / 1000, 4),
        "sustain_basis": "simulated" if source == "simulator" else "estimated",
    }
