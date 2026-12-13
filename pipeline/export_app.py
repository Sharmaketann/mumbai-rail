"""Turn a line's GTFS folder into the compact JSON the web app loads.

    python3 pipeline/export_app.py public/data/gtfs/line1 public/data/app/line1.json
"""
import collections
import csv
import json
import pathlib
import sys


def load(folder, name):
    with open(folder / name, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def secs(t):
    h, m, s = map(int, t.split(":"))
    return h * 3600 + m * 60 + s


def main(folder, out):
    folder = pathlib.Path(folder)
    route = load(folder, "routes.txt")[0]
    feed = load(folder, "feed_info.txt")[0]
    meta = json.loads((folder / "build_meta.json").read_text())
    trips = load(folder, "trips.txt")
    st = load(folder, "stop_times.txt")
    stops = load(folder, "stops.txt")

    shapes = collections.defaultdict(list)
    for r in load(folder, "shapes.txt"):
        shapes[r["shape_id"]].append(r)
    shape_out = {}
    for sid, pts in shapes.items():
        pts.sort(key=lambda r: int(r["shape_pt_sequence"]))
        shape_out[sid] = {"coords": [[round(float(r["shape_pt_lon"]), 7), round(float(r["shape_pt_lat"]), 7)] for r in pts],
                          "cum": [round(float(r["shape_dist_traveled"]), 1) for r in pts]}

    trip_dir = {t["trip_id"]: (t["direction_id"], t["shape_id"], t["trip_headsign"]) for t in trips}
    by_trip = collections.defaultdict(list)
    for r in st:
        by_trip[r["trip_id"]].append(r)

    # platform -> (direction, distance along that direction's shape)
    plat = {}
    for tid, rows in by_trip.items():
        d = trip_dir[tid][0]
        for r in rows:
            plat.setdefault(r["stop_id"], (d, float(r["shape_dist_traveled"])))

    parents = [s for s in stops if s["location_type"] == "1"]
    children = collections.defaultdict(dict)
    for s in stops:
        if s["location_type"] in ("", "0") and s["stop_id"] in plat:
            d, dist = plat[s["stop_id"]]
            children[s["parent_station"]][d] = {"id": s["stop_id"], "dist": round(dist, 1)}

    patterns = {}  # direction -> ordered platform ids (same for every trip on this line)
    trip_out = []
    for tid, rows in sorted(by_trip.items(), key=lambda kv: secs(kv[1][0]["departure_time"])):
        rows.sort(key=lambda r: int(r["stop_sequence"]))
        d, sid, head = trip_dir[tid]
        pat = [r["stop_id"] for r in rows]
        if patterns.setdefault(d, pat) != pat:
            raise SystemExit(f"trip {tid} has a different stop pattern; extend the export format first")
        times = []
        for r in rows:
            times += [secs(r["arrival_time"]), secs(r["departure_time"])]
        trip_out.append({"id": tid, "d": int(d), "t": times})

    disp = meta.get("display") or {"form": "elevated", "deck": 12}
    data = {
        "line": {"id": route["route_id"], "short": route["route_short_name"], "name": route["route_long_name"], "color": "#" + route["route_color"],
                 "textColor": "#" + route.get("route_text_color", "FFFFFF"), "form": disp.get("form", "elevated"), "deck": disp.get("deck", 12)},
        "status": meta["timing_status"],
        "sources": meta["sources"],
        "valid": [feed["feed_start_date"], feed["feed_end_date"]],
        "version": feed["feed_version"],
        "shapes": shape_out,
        "directions": {d: {"shape": next(v[1] for v in trip_dir.values() if v[0] == d), "headsign": next(v[2] for v in trip_dir.values() if v[0] == d),
                           "stops": pat, "dist": [plat[p][1] for p in pat]} for d, pat in patterns.items()},
        "stations": [{"id": p["stop_id"], "code": p["stop_code"], "name": p["stop_name"], "mr": p.get("stop_name_mr", ""), "hi": p.get("stop_name_hi", ""),
                      "lon": round(float(p["stop_lon"]), 7), "lat": round(float(p["stop_lat"]), 7), "platforms": children[p["stop_id"]]} for p in parents],
        "trips": trip_out,
    }
    out = pathlib.Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    print(f"wrote {out} ({out.stat().st_size / 1024:.0f} KB): {len(data['stations'])} stations, {len(trip_out)} trips")
    return {"file": out.name, **data["line"], "version": data["version"]}


def export_all(root):
    """Export every built line and write the index the app starts from."""
    root = pathlib.Path(root)
    index = []
    for folder in sorted((root / "gtfs").iterdir()):
        if (folder / "build_meta.json").exists():
            index.append(main(folder, root / "app" / f"{folder.name}.json"))
    order = {"L1": 0, "L2A": 1, "L7": 2, "L3": 3}
    index.sort(key=lambda x: order.get(x["id"], 99))
    (root / "app" / "lines.json").write_text(json.dumps(index, ensure_ascii=False, indent=1))
    print(f"index: {[x['id'] for x in index]}")


if __name__ == "__main__":
    if sys.argv[1] == "--all":
        export_all(sys.argv[2] if len(sys.argv) > 2 else pathlib.Path(__file__).resolve().parent.parent / "public/data")
    else:
        main(sys.argv[1], sys.argv[2])
