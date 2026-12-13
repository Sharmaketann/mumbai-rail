"""Build a GTFS feed for one line from its OSM extract and its line config.

    python3 pipeline/build_line.py pipeline/lines/line1.json

Writes public/data/gtfs/<line>/*.txt plus a GeoJSON preview (shape + stations)
that can be dropped onto geojson.io to eyeball the geometry.
"""
import csv
import datetime as dt
import glob
import json
import math
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
R_EARTH = 6371008.8


# ---------- geometry ----------
def hav(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R_EARTH * math.asin(math.sqrt(h))


def stitch(ways):
    """Join a relation's ordered track ways into one polyline, flipping ways as needed."""
    line = []
    for g in ways:
        pts = [(p["lat"], p["lon"]) for p in g]
        if not line:
            line = pts
            continue
        # pick the orientation whose start is nearest the current end
        if hav(line[-1], pts[-1]) < hav(line[-1], pts[0]):
            pts.reverse()
        if hav(line[-1], pts[0]) > 30:
            raise ValueError(f"gap of {hav(line[-1], pts[0]):.0f} m between track ways")
        line += pts[1:] if pts[0] == line[-1] else pts
    # first way may itself be backwards relative to the rest
    return line


def cumulative(line):
    d = [0.0]
    for i in range(1, len(line)):
        d.append(d[-1] + hav(line[i - 1], line[i]))
    return d


def project(line, cum, p):
    """Nearest point on the polyline to p: (distance along line, offset in metres)."""
    best = (None, 1e18)
    lat0 = math.radians(p[0])
    kx = math.cos(lat0) * math.pi / 180 * R_EARTH
    ky = math.pi / 180 * R_EARTH
    px, py = p[1] * kx, p[0] * ky
    for i in range(len(line) - 1):
        ax, ay = line[i][1] * kx, line[i][0] * ky
        bx, by = line[i + 1][1] * kx, line[i + 1][0] * ky
        vx, vy = bx - ax, by - ay
        L2 = vx * vx + vy * vy or 1e-9
        t = max(0.0, min(1.0, ((px - ax) * vx + (py - ay) * vy) / L2))
        cx, cy = ax + t * vx, ay + t * vy
        off = math.hypot(px - cx, py - cy)
        if off < best[1]:
            best = (cum[i] + t * (cum[i + 1] - cum[i]), off)
    return best


def norm(name):
    """'Western Express Highway (eastbound)' / 'Andheri L1' -> the plain station name."""
    name = re.sub(r"\s*\[[^\]]*\]\s*$", "", name or "").strip()  # "[Line 7]"
    name = re.sub(r"\s*\((?:east|west|north|south)bound\)\s*$|\s*\(line \w+\)\s*$", "", name, flags=re.I).strip()
    return re.sub(r"\s+[LM]\d+$", "", name)


def make_code(name, used):
    """Three-letter station code from a name, kept unique within the line."""
    words = [w for w in re.split(r"[^A-Za-z]+", name) if w]
    base = ("".join(w[0] for w in words[:3]) if len(words) >= 3 else (words[0][:2] + words[1][0] if len(words) == 2 else words[0][:3])).upper()
    code, i = base, 2
    while code in used:
        code = f"{base[:2]}{i}"
        i += 1
    return code


# ---------- timing ----------
def hm(s):
    h, m = s.split(":")
    return int(h) * 3600 + int(m) * 60


def fmt(sec):
    sec = int(round(sec))
    return f"{sec // 3600:02d}:{sec % 3600 // 60:02d}:{sec % 60:02d}"


def run_time(dist, vmax=22.2, acc=1.0):
    """Trapezoid speed profile between two stops (seconds)."""
    d_acc = vmax * vmax / acc
    if dist <= d_acc:
        return 2 * math.sqrt(dist / acc)
    return 2 * vmax / acc + (dist - d_acc) / vmax


def departures(t, direction):
    first, last = hm(t["first_departure"][direction]), hm(t["last_departure"][direction])
    bands = [(hm(b["from"]), hm(b["to"]), b["minutes"] * 60) for b in t["headway_bands"]]
    out, x = [], first
    while x <= last:
        out.append(x)
        hw = next((h for a, b, h in bands if a <= x < b), bands[-1][2])
        x += hw
    if out[-1] != last:
        out.append(last)  # always run the published last train
    return out


# ---------- main ----------
def main(cfg_path):
    cfg = json.loads(pathlib.Path(cfg_path).read_text())
    els, raw_names, seen = [], [], set()
    for ref in cfg.get("osm_refs") or [cfg["osm_ref"]]:
        raws = sorted(glob.glob(str(ROOT / f"pipeline/raw/osm_{cfg['osm_route']}_{ref}_*.json")))
        if not raws:
            raise SystemExit(f"run fetch_osm.py --ref {ref} first")
        raw_names.append(pathlib.Path(raws[-1]).name)
        for e in json.loads(pathlib.Path(raws[-1]).read_text())["elements"]:
            if (e["type"], e["id"]) not in seen:
                seen.add((e["type"], e["id"]))
                els.append(e)
    nodes = {e["id"]: e for e in els if e["type"] == "node"}
    stations = [e for e in els if e["type"] != "relation" and (e.get("tags") or {}).get("subway") == "yes" and (e.get("tags") or {}).get("name")
                and ((e.get("tags") or {}).get("railway") == "station" or (e.get("tags") or {}).get("public_transport") == "station")]
    codes, fixes, t = dict(cfg.get("station_codes", {})), cfg.get("name_fixes", {}), cfg["timing"]
    line_id = cfg["line"]
    out = ROOT / "public/data/gtfs" / line_id.lower().replace("l", "line", 1)
    out.mkdir(parents=True, exist_ok=True)

    stops_rows, parents, shapes_rows, trips_rows, st_rows, geo = [], {}, [], [], [], []
    per_dir = {}
    for did, dcfg in cfg["directions"].items():
        wanted = dcfg["osm_name_contains"]
        line, stop_nodes = [], []
        for part in [wanted] if isinstance(wanted, str) else wanted:
            rel = next((r for r in els if r["type"] == "relation" and part in r["tags"].get("name", "")), None)
            if rel is None:
                raise SystemExit(f"no OSM relation named like {part!r}")
            seg = stitch([m["geometry"] for m in rel["members"] if m["type"] == "way" and m["role"] in ("", "forward", "backward")])
            sn = [nodes[m["ref"]] for m in rel["members"] if m["type"] == "node" and m["role"].startswith("stop")]
            # orient each piece so it starts at its first stop
            if hav(seg[-1], (sn[0]["lat"], sn[0]["lon"])) < hav(seg[0], (sn[0]["lat"], sn[0]["lon"])):
                seg.reverse()
            if line:
                gap = hav(line[-1], seg[0])
                if gap > 600:
                    raise SystemExit(f"{part!r} starts {gap:.0f} m from the previous piece")
            line += seg
            # the shared station where two pieces meet appears once
            for n in sn:
                if stop_nodes and norm(stop_nodes[-1].get("tags", {}).get("name", "")) == norm(n.get("tags", {}).get("name", "")):
                    continue
                stop_nodes.append(n)
        cum = cumulative(line)
        shape_id = f"{line_id}-{dcfg['suffix']}"
        for i, (p, dd) in enumerate(zip(line, cum)):
            shapes_rows.append([shape_id, f"{p[0]:.7f}", f"{p[1]:.7f}", i + 1, f"{dd:.1f}"])
        geo.append({"type": "Feature", "properties": {"shape_id": shape_id, "length_m": round(cum[-1])}, "geometry": {"type": "LineString", "coordinates": [[p[1], p[0]] for p in line]}})

        seq = []
        for n in stop_nodes:
            name = norm((n.get("tags") or {}).get("name", ""))
            if name not in codes:
                codes[name] = make_code(name, set(codes.values()))
            code = codes[name]
            # the station area with the same name (several lines' stations sit close together)
            near = lambda s: hav((n["lat"], n["lon"]), ((s.get("center") or s)["lat"], (s.get("center") or s)["lon"]))
            same = [s for s in stations if norm(s["tags"]["name"]) == name]
            st = min(same, key=near) if same else min(stations, key=near)
            stt = dict(st.get("tags") or {})
            stt.update({k: v for k, v in fixes.get(name, {}).items()})
            if code not in parents:
                c = st.get("center") or st
                parents[code] = [f"{line_id}-{code}", code, name, stt.get("name:mr", ""), stt.get("name:hi", ""), f"{c['lat']:.7f}", f"{c['lon']:.7f}", 1, ""]
            dist, off = project(line, cum, (n["lat"], n["lon"]))
            pid = f"{line_id}-{code}-{dcfg['suffix']}"
            stops_rows.append([pid, code, f"{name} (to {dcfg['headsign']})", "", "", f"{n['lat']:.7f}", f"{n['lon']:.7f}", 0, f"{line_id}-{code}"])
            seq.append({"stop_id": pid, "code": code, "name": name, "dist": dist, "offset": off})
        per_dir[did] = {"shape_id": shape_id, "length": cum[-1], "stops": seq}

        # running times: physics profile, scaled to the published end-to-end time
        raw_run = [run_time(seq[i + 1]["dist"] - seq[i]["dist"]) for i in range(len(seq) - 1)]
        dwell = t["dwell_seconds"]
        if "end_to_end_minutes" in t:
            k = (t["end_to_end_minutes"] * 60 - dwell * (len(seq) - 2)) / sum(raw_run)
        else:
            k = t.get("runtime_factor", 1.3)  # real trains rarely hit the ideal profile
        run = [r * k for r in raw_run]
        per_dir[did]["run"] = run
        per_dir[did]["scale"] = k
        per_dir[did]["minutes"] = (sum(run) + dwell * (len(seq) - 2)) / 60

        for dep in departures(t, did):
            trip_id = f"{line_id}-{dcfg['suffix']}-{fmt(dep).replace(':', '')[:4]}"
            trips_rows.append([line_id, "DAILY", trip_id, dcfg["headsign"], did, shape_id])
            clock = dep
            for i, s in enumerate(seq):
                arr = clock
                depart = arr + (dwell if 0 < i < len(seq) - 1 else 0)
                st_rows.append([trip_id, fmt(arr), fmt(depart), s["stop_id"], i + 1, f"{s['dist']:.1f}", 0])  # 0 = approximate time
                if i < len(seq) - 1:
                    clock = depart + run[i]

    for p in parents.values():
        geo.append({"type": "Feature", "properties": {"station": p[2], "code": p[1], "name_mr": p[3]}, "geometry": {"type": "Point", "coordinates": [float(p[6]), float(p[5])]}})

    vf, vt = t["valid_from"].replace("-", ""), t["valid_to"].replace("-", "")

    def write(name, header, rows):
        with open(out / name, "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(header)
            w.writerows(rows)

    a = cfg["agency"]
    write("agency.txt", list(a.keys()), [list(a.values())])
    r = cfg["route"]
    write("routes.txt", ["agency_id"] + list(r.keys()), [[a["agency_id"]] + list(r.values())])
    write("stops.txt", ["stop_id", "stop_code", "stop_name", "stop_name_mr", "stop_name_hi", "stop_lat", "stop_lon", "location_type", "parent_station"],
          list(parents.values()) + stops_rows)
    write("calendar.txt", ["service_id", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "start_date", "end_date"],
          [["DAILY", 1, 1, 1, 1, 1, 1, 1, vf, vt]])
    write("shapes.txt", ["shape_id", "shape_pt_lat", "shape_pt_lon", "shape_pt_sequence", "shape_dist_traveled"], shapes_rows)
    write("trips.txt", ["route_id", "service_id", "trip_id", "trip_headsign", "direction_id", "shape_id"], trips_rows)
    write("stop_times.txt", ["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence", "shape_dist_traveled", "timepoint"], st_rows)
    write("feed_info.txt", ["feed_publisher_name", "feed_publisher_url", "feed_lang", "feed_start_date", "feed_end_date", "feed_version", "feed_contact_email"],
          [["Mumbai Rail 3D (unofficial; approximate times)", "https://github.com/", "en", vf, vt, f"{line_id.lower()}-approx-{dt.date.today().isoformat()}", ""]])
    (out / "preview.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": geo}))
    (out / "build_meta.json").write_text(json.dumps({"osm_extract": raw_names, "timing_status": t["_status"], "sources": t["sources"], "display": cfg.get("display", {}),
                                                     "directions": {d: {"shape_id": v["shape_id"], "length_m": round(v["length"]), "runtime_scale": round(v["scale"], 3), "minutes": round(v["minutes"], 1),
                                                                        "stops": [{**s, "dist": round(s["dist"], 1), "offset": round(s["offset"], 1)} for s in v["stops"]]} for d, v in per_dir.items()}},
                                                    ensure_ascii=False, indent=1))
    print(f"wrote {out.relative_to(ROOT)}: {len(parents)} stations, {len(stops_rows)} platforms, {len(trips_rows)} trips, {len(st_rows)} stop times")
    for d, v in per_dir.items():
        print(f"  direction {d}: {v['length'] / 1000:.2f} km, {len(v['stops'])} stops, {v['minutes']:.1f} min, worst stop offset {max(s['offset'] for s in v['stops']):.1f} m")


if __name__ == "__main__":
    main(sys.argv[1])
