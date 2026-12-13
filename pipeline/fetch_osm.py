"""Download one metro line's route relations (both directions) from OpenStreetMap.

Saves the raw Overpass response, dated, so every later step can be re-run offline
and the source of the geometry is on record.

    python3 pipeline/fetch_osm.py --ref 1 --route subway
"""
import argparse
import datetime as dt
import json
import pathlib
import time
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent
RAW = ROOT / "raw"
# Greater Mumbai plus the near suburbs; wide enough for every line in v1.
BBOX = (18.85, 72.75, 19.50, 73.25)
SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
UA = "mumbai-rail-3d/0.1 (unofficial transit map; data pipeline)"


def overpass(query: str) -> dict:
    last = None
    for url in SERVERS:
        for attempt in range(2):
            try:
                req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": query}).encode(), headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=180) as r:
                    body = r.read()
                if body[:1] == b"{":
                    return json.loads(body)
                last = body[:200]
            except Exception as e:  # network errors: try again, then the next server
                last = e
            time.sleep(5 * (attempt + 1))
    raise SystemExit(f"Overpass failed on every server: {last!r}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ref", required=True, help="route ref tag, e.g. 1, 2, 7, 3")
    ap.add_argument("--route", default="subway", help="route tag: subway, train, light_rail")
    a = ap.parse_args()
    s, w, n, e = BBOX
    q = f"""[out:json][timeout:170];
(
  relation["type"="route"]["route"="{a.route}"]["ref"="{a.ref}"]({s},{w},{n},{e});
)->.r;
.r out body geom;
node(r.r)->.stops;
.stops out body;
(nwr(around.stops:350)["railway"="station"];nwr(around.stops:350)["public_transport"="station"];)->.st;
.st out tags center;
"""
    data = overpass(q)
    rels = [el for el in data["elements"] if el["type"] == "relation"]
    if not rels:
        raise SystemExit(f"No route relations found for ref={a.ref} route={a.route}")
    RAW.mkdir(parents=True, exist_ok=True)
    stamp = dt.date.today().isoformat()
    out = RAW / f"osm_{a.route}_{a.ref}_{stamp}.json"
    data["_meta"] = {"fetched": dt.datetime.now(dt.timezone.utc).isoformat(), "query": q, "source": "OpenStreetMap contributors (ODbL) via Overpass API"}
    out.write_text(json.dumps(data))
    print(f"saved {out.relative_to(ROOT.parent)}")
    for r in rels:
        t = r["tags"]
        stops = sum(1 for m in r["members"] if m["type"] == "node" and m["role"].startswith("stop"))
        ways = sum(1 for m in r["members"] if m["type"] == "way" and m["role"] in ("", "forward", "backward"))
        print(f"  relation {r['id']}: {t.get('name')} | colour={t.get('colour')} | {stops} stops, {ways} track ways")


if __name__ == "__main__":
    main()
