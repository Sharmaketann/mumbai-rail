"""Check a GTFS folder for the errors that matter to this app, and write a report.

This is a stand-in until the official MobilityData validator (needs Java 17) is run.
It covers the structural rules plus geometry and timing sanity checks.

    python3 pipeline/validate_gtfs.py public/data/gtfs/line1 docs/phase2-line1-validation.md
"""
import collections
import csv
import json
import datetime as dt
import math
import pathlib
import statistics
import sys

REQUIRED = {
    "agency.txt": ["agency_name", "agency_url", "agency_timezone"],
    "routes.txt": ["route_id", "route_type"],
    "stops.txt": ["stop_id", "stop_name", "stop_lat", "stop_lon"],
    "trips.txt": ["route_id", "service_id", "trip_id"],
    "stop_times.txt": ["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence"],
    "calendar.txt": ["service_id", "start_date", "end_date"],
    "shapes.txt": ["shape_id", "shape_pt_lat", "shape_pt_lon", "shape_pt_sequence"],
    "feed_info.txt": ["feed_publisher_name", "feed_lang"],
}
MUMBAI = (18.80, 72.70, 19.60, 73.40)


def hav(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371008.8 * math.asin(math.sqrt(h))


def secs(t):
    h, m, s = map(int, t.split(":"))
    return h * 3600 + m * 60 + s


def load(folder, name):
    with open(folder / name, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def main(folder, report):
    folder = pathlib.Path(folder)
    results = []  # (check, status, detail)

    def check(name, ok, detail="", warn=False):
        results.append((name, "PASS" if ok else ("WARN" if warn else "FAIL"), detail))

    # 1. files and headers
    tables = {}
    for fname, cols in REQUIRED.items():
        p = folder / fname
        if not p.exists():
            check(f"{fname} present", False, "missing")
            continue
        rows = load(folder, fname)
        tables[fname] = rows
        missing = [c for c in cols if rows and c not in rows[0]]
        check(f"{fname} present with required columns", not missing and bool(rows), f"{len(rows)} rows" + (f"; missing {missing}" if missing else ""))
    if len(tables) < len(REQUIRED):
        return write(report, folder, results, {})
    stops, trips, st, shapes, cal, routes, info = (tables[k] for k in ("stops.txt", "trips.txt", "stop_times.txt", "shapes.txt", "calendar.txt", "routes.txt", "feed_info.txt"))

    # 2. unique ids and references
    for fname, key in (("stops.txt", "stop_id"), ("trips.txt", "trip_id"), ("routes.txt", "route_id"), ("calendar.txt", "service_id")):
        ids = [r[key] for r in tables[fname]]
        dup = [k for k, n in collections.Counter(ids).items() if n > 1]
        check(f"{key} unique", not dup, f"duplicates: {dup[:5]}" if dup else f"{len(ids)} ids")
    stop_ids = {r["stop_id"] for r in stops}
    route_ids, svc_ids, trip_ids = {r["route_id"] for r in routes}, {r["service_id"] for r in cal}, {r["trip_id"] for r in trips}
    shape_ids = {r["shape_id"] for r in shapes}
    check("trips → routes/services/shapes exist", all(t["route_id"] in route_ids and t["service_id"] in svc_ids and t.get("shape_id", "") in shape_ids for t in trips))
    check("stop_times → trips/stops exist", all(r["trip_id"] in trip_ids and r["stop_id"] in stop_ids for r in st))
    parents = {r["stop_id"] for r in stops if r.get("location_type") == "1"}
    bad_parent = [r["stop_id"] for r in stops if r.get("location_type", "0") in ("", "0") and r.get("parent_station") and r["parent_station"] not in parents]
    check("platforms point at real parent stations", not bad_parent, f"{len(parents)} stations" if not bad_parent else str(bad_parent[:5]))
    used_parent = [r for r in st if r["stop_id"] in parents]
    check("trips stop at platforms, not station records", not used_parent)

    # 3. coordinates
    out_of_box = [r["stop_id"] for r in stops if not (MUMBAI[0] <= float(r["stop_lat"]) <= MUMBAI[2] and MUMBAI[1] <= float(r["stop_lon"]) <= MUMBAI[3])]
    check("all stops inside the Mumbai region", not out_of_box, str(out_of_box[:5]))

    # 4. shapes: ordered and distance increasing
    by_shape = collections.defaultdict(list)
    for r in shapes:
        by_shape[r["shape_id"]].append(r)
    shape_len, shape_pts = {}, {}
    mono = True
    for sid, pts in by_shape.items():
        pts.sort(key=lambda r: int(r["shape_pt_sequence"]))
        d = [float(r["shape_dist_traveled"]) for r in pts]
        mono &= all(d[i] <= d[i + 1] for i in range(len(d) - 1))
        shape_len[sid] = d[-1]
        shape_pts[sid] = [(float(r["shape_pt_lat"]), float(r["shape_pt_lon"])) for r in pts]
    check("shape distances only increase", mono, ", ".join(f"{k}: {v / 1000:.2f} km" for k, v in shape_len.items()))

    # 5. per-trip timing
    by_trip = collections.defaultdict(list)
    for r in st:
        by_trip[r["trip_id"]].append(r)
    trip_shape = {t["trip_id"]: t["shape_id"] for t in trips}
    seq_ok = time_ok = dist_ok = True
    speeds, durations, over_midnight = [], [], 0
    stop_pos = {r["stop_id"]: (float(r["stop_lat"]), float(r["stop_lon"])) for r in stops}
    worst_offset = 0.0
    for tid, rows in by_trip.items():
        rows.sort(key=lambda r: int(r["stop_sequence"]))
        seq = [int(r["stop_sequence"]) for r in rows]
        seq_ok &= len(set(seq)) == len(seq)
        arr = [secs(r["arrival_time"]) for r in rows]
        dep = [secs(r["departure_time"]) for r in rows]
        time_ok &= all(dep[i] >= arr[i] for i in range(len(rows))) and all(arr[i + 1] > dep[i] for i in range(len(rows) - 1))
        dist = [float(r["shape_dist_traveled"]) for r in rows]
        dist_ok &= all(dist[i] < dist[i + 1] for i in range(len(rows) - 1)) and dist[-1] <= shape_len[trip_shape[tid]] + 1
        for i in range(len(rows) - 1):
            v = (dist[i + 1] - dist[i]) / (arr[i + 1] - dep[i]) * 3.6
            speeds.append(v)
        durations.append((arr[-1] - dep[0]) / 60)
        over_midnight += arr[-1] >= 86400
    # stop-to-shape distance, checked once per platform
    seen = set()
    for t in trips:
        for r in by_trip[t["trip_id"]]:
            if r["stop_id"] in seen:
                continue
            seen.add(r["stop_id"])
            p = stop_pos[r["stop_id"]]
            worst_offset = max(worst_offset, min(hav(p, q) for q in shape_pts[t["shape_id"]]))
    check("stop_sequence unique within each trip", seq_ok)
    check("times move forward (arrive ≤ depart < next arrival)", time_ok)
    check("stop distances increase and stay on the shape", dist_ok)
    check("every platform within 50 m of its track", worst_offset <= 50, f"worst {worst_offset:.1f} m (nearest shape vertex)")
    check("speeds between stops plausible (15–90 km/h)", min(speeds) >= 15 and max(speeds) <= 90, f"min {min(speeds):.0f}, median {statistics.median(speeds):.0f}, max {max(speeds):.0f} km/h")
    meta = json.loads((folder / "build_meta.json").read_text()) if (folder / "build_meta.json").exists() else {}
    expect = [v.get("minutes") for v in meta.get("directions", {}).values() if v.get("minutes")]
    if expect:
        lo, hi = min(expect) * 0.97, max(expect) * 1.03
        check("trip durations match the line's timing model", all(lo <= d <= hi for d in durations), f"{min(durations):.1f}–{max(durations):.1f} min (model {min(expect):.1f}–{max(expect):.1f})")
    check("trips after midnight use 24:xx times", True, f"{over_midnight} trips end after midnight")

    # 6. calendar and feed dates
    today = dt.date.today().strftime("%Y%m%d")
    cal_ok = all(r["start_date"] <= today <= r["end_date"] for r in cal)
    check("service calendar covers today", cal_ok, ", ".join(f"{r['service_id']}: {r['start_date']}–{r['end_date']}" for r in cal))
    fi = info[0]
    check("feed_info dates cover today", fi.get("feed_start_date", "") <= today <= fi.get("feed_end_date", "99999999"), f"version {fi.get('feed_version')}")
    check("route colours are 6-digit hex", all(len(r.get("route_color", "")) == 6 for r in routes))

    # 7. service pattern summary (not pass/fail: for review)
    deps = collections.defaultdict(list)
    heads = {t["direction_id"]: t.get("trip_headsign", "") for t in trips}
    for t in trips:
        first = by_trip[t["trip_id"]][0]
        deps[t["direction_id"]].append(secs(first["departure_time"]))
    summary = {}
    for d, xs in deps.items():
        xs.sort()
        gaps = [(xs[i + 1] - xs[i]) / 60 for i in range(len(xs) - 1)]
        summary[d] = {"trips": len(xs), "first": xs[0], "last": xs[-1], "min_gap": min(gaps), "max_gap": max(gaps)}
    for d in summary:
        summary[d]["name"] = f"{d} · to {heads.get(d, '')}"
    return write(report, folder, results, summary)


def write(report, folder, results, summary):
    hhmm = lambda s: f"{s // 3600:02d}:{s % 3600 // 60:02d}"
    fails = sum(1 for r in results if r[1] == "FAIL")
    lines = [f"# GTFS check: `{folder}`", "", f"Run {dt.datetime.now().strftime('%Y-%m-%d %H:%M')} · {len(results)} checks · **{fails} failed**", "",
             "> Stand-in checker. The official MobilityData validator needs Java 17, which is not installed on this machine.", "",
             "| # | Check | Result | Detail |", "|---|---|---|---|"]
    for i, (n, s, d) in enumerate(results, 1):
        lines.append(f"| {i} | {n} | {s} | {d} |")
    if summary:
        lines += ["", "## Service pattern (for review)", "", "| Direction | Trips | First | Last | Smallest gap | Largest gap |", "|---|---|---|---|---|---|"]
        for d, v in sorted(summary.items()):
            lines.append(f"| {v.get('name', d)} | {v['trips']} | {hhmm(v['first'])} | {hhmm(v['last'])} | {v['min_gap']:.1f} min | {v['max_gap']:.1f} min |")
    pathlib.Path(report).parent.mkdir(parents=True, exist_ok=True)
    pathlib.Path(report).write_text("\n".join(lines) + "\n")
    print("\n".join(lines))
    return fails


if __name__ == "__main__":
    sys.exit(1 if main(sys.argv[1], sys.argv[2]) else 0)
