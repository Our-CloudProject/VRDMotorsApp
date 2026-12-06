"""Spatial calculation abstraction (stands in for PostGIS): local metric projection,
area, point-in-polygon with tolerance, swath coverage via buffer + union + intersection."""
import math
from shapely.geometry import Polygon, Point, LineString, MultiPolygon
from shapely.ops import unary_union

R = 6371008.8
SQM_PER_ACRE = 4046.8564224


class LocalProjection:
    """Equirectangular projection around an origin; sub-centimetre error over a few km."""

    def __init__(self, lat0: float, lng0: float):
        self.lat0, self.lng0 = lat0, lng0
        self.k = math.cos(math.radians(lat0))

    def fwd(self, lat, lng):
        return (math.radians(lng - self.lng0) * R * self.k, math.radians(lat - self.lat0) * R)

    def inv(self, x, y):
        return (self.lat0 + math.degrees(y / R), self.lng0 + math.degrees(x / (R * self.k)))


def haversine_m(lat1, lng1, lat2, lng2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def _proj_for(coords):
    lat0 = sum(c[0] for c in coords) / len(coords)
    lng0 = sum(c[1] for c in coords) / len(coords)
    return LocalProjection(lat0, lng0)


def polygon_metric(coords):
    pr = _proj_for(coords)
    return pr, Polygon([pr.fwd(lat, lng) for lat, lng in coords]).buffer(0)


def area_stats(coords):
    if not coords or len(coords) < 3:
        return {"area_m2": 0, "area_acres": 0, "area_hectares": 0}
    _, poly = polygon_metric(coords)
    a = poly.area
    return {"area_m2": round(a, 1), "area_acres": round(a / SQM_PER_ACRE, 3), "area_hectares": round(a / 10000, 3)}


def point_status(lat, lng, coords, tolerance_m=0.0):
    """'inside' if within polygon expanded by tolerance (absorbs GPS drift), else 'outside'."""
    pr, poly = polygon_metric(coords)
    pt = Point(pr.fwd(lat, lng))
    return "inside" if poly.buffer(tolerance_m).contains(pt) else "outside"


def coverage(points, plot_coords, width_m=1.8, max_gap_s=60, max_jump_m=60):
    """Unique covered area. points: dicts with ts, lat, lng, implement_engaged, motor_running,
    gps_accuracy_m, speed_kmh. Only engaged pairs within gap/jump limits become swath segments;
    segments are unioned (no double counting) and clipped to the plot (excludes outside travel)."""
    pr, plot = polygon_metric(plot_coords)
    lines, raw_len, estimated = [], 0.0, False
    for a, b in zip(points, points[1:]):
        eng_a, eng_b = a.get("implement_engaged"), b.get("implement_engaged")
        if eng_a is None:
            estimated = True
            eng_a = bool(a.get("motor_running") or a.get("ignition_12v_status")) and (a.get("speed_kmh") or 0) > 1
            eng_b = bool(b.get("motor_running") or b.get("ignition_12v_status")) and (b.get("speed_kmh") or 0) > 1
        if not (eng_a and eng_b):
            continue
        if (b["ts"] - a["ts"]).total_seconds() > max_gap_s:
            continue  # never bridge telemetry gaps as confirmed work
        pa, pb = pr.fwd(a["lat"], a["lng"]), pr.fwd(b["lat"], b["lng"])
        seg = LineString([pa, pb])
        if seg.length == 0 or seg.length > max_jump_m:
            continue
        if (a.get("gps_accuracy_m") or 99) > 2.5:
            estimated = True
        lines.append(seg)
        raw_len += seg.length
    plot_area = plot.area
    if not lines:
        return {
            "covered_m2": 0, "covered_acres": 0, "plot_acres": round(plot_area / SQM_PER_ACRE, 3),
            "remaining_acres": round(plot_area / SQM_PER_ACRE, 3), "coverage_percent": 0,
            "raw_swath_acres": 0, "overlap_acres": 0, "estimated": True, "geometry": [],
        }
    swath = unary_union(lines).buffer(width_m / 2, cap_style=2, join_style=2)
    covered = swath.intersection(plot)
    cov = covered.area
    raw = raw_len * width_m
    geoms = covered.geoms if isinstance(covered, MultiPolygon) else [covered]
    out = []
    for g in geoms:
        if g.is_empty or not hasattr(g, "exterior"):
            continue
        s = g.simplify(0.6)
        out.append([list(pr.inv(x, y)) for x, y in s.exterior.coords])
    return {
        "covered_m2": round(cov, 1),
        "covered_acres": round(cov / SQM_PER_ACRE, 3),
        "plot_acres": round(plot_area / SQM_PER_ACRE, 3),
        "remaining_acres": round(max(plot_area - cov, 0) / SQM_PER_ACRE, 3),
        "coverage_percent": round(100 * cov / plot_area, 1) if plot_area else 0,
        "raw_swath_acres": round(raw / SQM_PER_ACRE, 3),
        "overlap_acres": round(max(raw - swath.area, 0) / SQM_PER_ACRE, 3),
        # Stage 1 has no RTK GPS and no verified implement sensor, so coverage is always labelled estimated.
        "estimated": True,
        "low_accuracy_or_inferred": estimated,
        "geometry": out[:200],
    }


class Serpentine:
    """Back-and-forth passes inside a local rectangle (x0..x1, y0..y1) spaced by `spacing`."""

    def __init__(self, x0, x1, y0, y1, spacing):
        self.legs = []  # (start(x,y), end(x,y), working)
        y, i = y0 + spacing / 2, 0
        while y <= y1 - spacing / 2:
            a, b = ((x0, y), (x1, y)) if i % 2 == 0 else ((x1, y), (x0, y))
            self.legs.append((a, b, True))
            if y + spacing <= y1 - spacing / 2:
                self.legs.append((b, (b[0], y + spacing), False))  # headland turn, implement lifted
            y += spacing
            i += 1
        self.lengths = [math.dist(a, b) for a, b, _ in self.legs]
        self.total = sum(self.lengths)

    def at(self, d):
        d = d % self.total
        for (a, b, working), ln in zip(self.legs, self.lengths):
            if d <= ln:
                f = d / ln if ln else 0
                x, y = a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f
                heading = (math.degrees(math.atan2(b[0] - a[0], b[1] - a[1])) + 360) % 360
                return x, y, heading, working
            d -= ln
        a, b, w = self.legs[-1]
        return b[0], b[1], 0.0, w
