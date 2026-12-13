"""Station and line photos from Wikimedia Commons, with credits.

Matches every station in public/data/app/line*.json to its Wikidata item (by name and distance), then collects
freely licensed photos: the item's main image (P18), files tagged on Commons as depicting it (P180), and its
Commons category. Only CC0 / CC BY / CC BY-SA / public-domain photos are kept, each with author, licence and a
link to its Commons page. Images are NOT downloaded: the app shows Wikimedia's own thumbnails.

Also records facts from Wikidata (CC0): opening date and the English Wikipedia article, for a "read more" link.

Usage: python3 pipeline/fetch_photos.py   ->  public/data/app/photos.json
"""
import html
import json
import math
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "public" / "data" / "app"
UA = {"User-Agent": "mumbai-rail-3d/1.0 (unofficial open-data transit map)"}
MAX_PHOTOS = 6
OK_LICENCE = re.compile(r"^(cc0|cc[ -]by([ -]sa)?([ -][\d.]+)?|public domain|pd\b)", re.I)
SKIP_TITLE = re.compile(r"map|logo|route|diagram|schematic|plan\b|\.svg$|\.pdf$|\.tif", re.I)
# The lines themselves (trains, viaducts): Wikidata items, for the slideshow when a station has few photos
LINE_ITEMS = {"L1": "Line 1 (Mumbai Metro)", "L2A": "Line 2 (Mumbai Metro)", "L7": "Line 7 (Mumbai Metro)", "L3": "Line 3 (Mumbai Metro)"}  # English Wikipedia titles (redirects are followed)


CACHE_FILE = ROOT / "pipeline" / ".cache" / "photos_api.json"
_cache = json.loads(CACHE_FILE.read_text()) if CACHE_FILE.exists() else {}


# Train photos found by hand on Commons (licence still checked below), for lines whose categories aren't linked
EXTRA_LINE_FILES = {
    "L1": ["File:Mumbai Line 1 metro rake.jpg", "File:Metro arriving at Sakinaka.jpg"],
    "L2A": ["File:Mumbai Metro at Gundavali Station.jpg"],
    "L7": ["File:Mumbai Metro at Gundavali Station.jpg"],
    "L3": ["File:Metro Line 3 Rake at Aarey Metro Station.jpg", "File:Line 3 - Alstom Metropolis 251105.jpg"],
}


def get(url, params, tries=6):
    """GET JSON politely: answers are cached on disk, calls are spaced out, and 429s wait as asked."""
    u = url + "?" + urllib.parse.urlencode(params)
    if u in _cache:
        return _cache[u]
    for k in range(tries):
        try:
            time.sleep(1.0)
            with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=90) as r:
                data = json.load(r)
            _cache[u] = data
            CACHE_FILE.parent.mkdir(exist_ok=True)
            CACHE_FILE.write_text(json.dumps(_cache))
            return data
        except urllib.error.HTTPError as e:
            if k == tries - 1:
                raise
            wait = int(e.headers.get("Retry-After") or 0) or 15 * (k + 1)
            print(f"  HTTP {e.code}, waiting {wait}s")
            time.sleep(wait)
        except Exception as e:  # noqa: BLE001 - network hiccups: back off and retry
            if k == tries - 1:
                raise
            print("  retry:", e)
            time.sleep(5 * (k + 1))


def sparql(q):
    return get("https://query.wikidata.org/sparql", {"query": q, "format": "json"})["results"]["bindings"]


def commons(params):
    return get("https://commons.wikimedia.org/w/api.php", {"format": "json", "formatversion": 2, **params})


def norm(name):
    s = name.lower()
    s = re.sub(r"\b(metro|station|railway|stn)\b", " ", s)
    s = re.sub(r"[^a-z0-9 ]", " ", s)
    return set(s.split())


def dist_m(a, b):
    k = math.pi / 180
    x = (b[1] - a[1]) * k * math.cos((a[0] + b[0]) * k / 2)
    y = (b[0] - a[0]) * k
    return math.hypot(x, y) * 6371000


def wikidata_stations():
    q = """SELECT ?item ?itemLabel ?coord ?image ?cat ?opened ?article WHERE {
      SERVICE wikibase:box { ?item wdt:P625 ?coord .
        bd:serviceParam wikibase:cornerSouthWest "Point(72.75 18.85)"^^geo:wktLiteral .
        bd:serviceParam wikibase:cornerNorthEast "Point(73.05 19.35)"^^geo:wktLiteral . }
      ?item wdt:P31/wdt:P279* wd:Q928830 .
      OPTIONAL { ?item wdt:P18 ?image } OPTIONAL { ?item wdt:P373 ?cat } OPTIONAL { ?item wdt:P1619 ?opened }
      OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> }
      OPTIONAL { ?cpage schema:about ?item ; schema:isPartOf <https://commons.wikimedia.org/> }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } }"""
    items = {}
    for r in sparql(q):
        qid = r["item"]["value"].rsplit("/", 1)[1]
        lon, lat = map(float, re.findall(r"[-\d.]+", r["coord"]["value"]))
        it = items.setdefault(qid, {"qid": qid, "label": r["itemLabel"]["value"], "lat": lat, "lon": lon, "images": set(), "cat": None, "opened": None, "article": None})
        if "image" in r:
            it["images"].add("File:" + urllib.parse.unquote(r["image"]["value"].rsplit("/", 1)[1]))
        cp = r.get("cpage", {}).get("value", "")
        it["cat"] = it["cat"] or r.get("cat", {}).get("value") or (urllib.parse.unquote(cp.rsplit("/Category:", 1)[1]).replace("_", " ") if "/Category:" in cp else None)
        it["opened"] = it["opened"] or r.get("opened", {}).get("value", "")[:10] or None
        it["article"] = it["article"] or r.get("article", {}).get("value")
    return list(items.values())


def match(stations, items):
    """Best Wikidata item per station: shared name words first, then distance (within 600 m)."""
    out = {}
    for s in stations:
        best, best_score = None, -1.0
        for it in items:
            d = dist_m((s["lat"], s["lon"]), (it["lat"], it["lon"]))
            if d > 600:
                continue
            a, b = norm(s["name"]), norm(it["label"])
            overlap = len(a & b) / max(1, len(a | b))
            score = overlap * 2 + (1 - d / 600)
            if overlap == 0 and d > 150:
                continue
            if score > best_score:
                best, best_score = it, score
        if best:
            out[s["id"]] = best
    return out


def depicted_files(qid, limit=12):
    r = commons({"action": "query", "list": "search", "srsearch": f"haswbstatement:P180={qid}", "srnamespace": 6, "srlimit": limit})
    return [x["title"] for x in r.get("query", {}).get("search", [])]


def category_files(cat, limit=12):
    r = commons({"action": "query", "list": "categorymembers", "cmtitle": "Category:" + cat, "cmtype": "file", "cmlimit": limit})
    return [x["title"] for x in r.get("query", {}).get("categorymembers", [])]


def strip_html(s):
    s = re.sub(r"<[^>]+>", "", s or "")
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def file_info(titles):
    """Thumbnail URL, size, licence and author for each Commons file (50 per request)."""
    out = {}
    titles = list(dict.fromkeys(titles))
    for i in range(0, len(titles), 50):
        r = commons({"action": "query", "titles": "|".join(titles[i:i + 50]), "prop": "imageinfo",
                     "iiprop": "url|size|mime|extmetadata", "iiurlwidth": 960})
        for p in r.get("query", {}).get("pages", []):
            ii = (p.get("imageinfo") or [None])[0]
            if not ii:
                continue
            md = ii.get("extmetadata", {})
            lic = strip_html(md.get("LicenseShortName", {}).get("value", ""))
            out[p["title"]] = {
                "src": (ii.get("thumburl") or ii.get("url") or "").split("?")[0],
                "page": ii.get("descriptionurl"),
                "w": ii.get("width", 0), "h": ii.get("height", 0), "mime": ii.get("mime", ""),
                "license": lic,
                "licenseUrl": md.get("LicenseUrl", {}).get("value", ""),
                "author": strip_html(md.get("Artist", {}).get("value", ""))[:80] or "Unknown author",
                "title": re.sub(r"\.(jpe?g|png|webp)$", "", p["title"][5:], flags=re.I).replace("_", " "),
            }
        time.sleep(0.3)
    return out


def usable(f):
    return (f and f["mime"] in ("image/jpeg", "image/png", "image/webp") and f["w"] >= 640 and OK_LICENCE.match(f["license"] or "")
            and not SKIP_TITLE.search(f["title"]) and f["w"] >= f["h"] * 0.6)


def line_items():
    """Each line's Wikidata item (via its Wikipedia article, which survives renames) and Commons category."""
    out = {}
    for lid, title in LINE_ITEMS.items():
        r = get("https://en.wikipedia.org/w/api.php", {"action": "query", "titles": title, "redirects": 1, "prop": "pageprops", "format": "json", "formatversion": 2})
        page = (r.get("query", {}).get("pages") or [{}])[0]
        qid = page.get("pageprops", {}).get("wikibase_item")
        if not qid:
            continue
        rows = sparql(f"""SELECT ?cat ?image ?cpage WHERE {{ OPTIONAL {{ wd:{qid} wdt:P373 ?cat }} OPTIONAL {{ wd:{qid} wdt:P18 ?image }}
          OPTIONAL {{ ?cpage schema:about wd:{qid} ; schema:isPartOf <https://commons.wikimedia.org/> }} }}""")
        it = {"qid": qid, "cat": None, "images": set()}
        for x in rows:
            cp = x.get("cpage", {}).get("value", "")
            it["cat"] = it["cat"] or x.get("cat", {}).get("value") or (urllib.parse.unquote(cp.rsplit("/Category:", 1)[1]).replace("_", " ") if "/Category:" in cp else None)
            if "image" in x:
                it["images"].add("File:" + urllib.parse.unquote(x["image"]["value"].rsplit("/", 1)[1]))
        out[lid] = it
        print(f"  {lid}: {page.get('title')} {qid} category={it['cat']}")
    return out


def main():
    stations = []
    for f in sorted(APP.glob("line[0-9]*.json")):
        d = json.loads(f.read_text())
        for s in d["stations"]:
            stations.append({"id": s["id"], "code": s["code"], "name": s["name"], "lat": s["lat"], "lon": s["lon"], "line": d["line"]["id"]})
    print(len(stations), "stations")
    items = wikidata_stations()
    print(len(items), "Wikidata metro stations in the Mumbai area")
    matched = match(stations, items)
    print(len(matched), "matched")

    wanted = {}
    for sid, it in matched.items():
        files = list(it["images"]) + depicted_files(it["qid"])
        if it["cat"]:
            files += category_files(it["cat"])
        wanted[sid] = files
        time.sleep(0.2)
    lines = line_items()
    for lid, it in lines.items():
        files = EXTRA_LINE_FILES.get(lid, []) + list(it["images"]) + depicted_files(it["qid"])
        if it["cat"]:
            files += category_files(it["cat"], 30)
        wanted["line:" + lid] = files

    info = file_info([t for fs in wanted.values() for t in fs])
    result = {"source": "Wikimedia Commons (photos) and Wikidata (facts)", "generated": time.strftime("%Y-%m-%d"), "stations": {}, "lines": {}}
    keep = lambda fs: [{k: info[t][k] for k in ("src", "page", "license", "licenseUrl", "author", "title")} for t in dict.fromkeys(fs) if usable(info.get(t))][:MAX_PHOTOS]
    for s in stations:
        it = matched.get(s["id"])
        if not it:
            continue
        result["stations"][s["id"]] = {"wikidata": it["qid"], "opened": it["opened"], "article": it["article"], "photos": keep(wanted[s["id"]])}
    for lid in LINE_ITEMS:
        result["lines"][lid] = {"wikidata": lines.get(lid, {}).get("qid"), "photos": keep(wanted.get("line:" + lid, []))}
    out = APP / "photos.json"
    out.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
    n = sum(1 for v in result["stations"].values() if v["photos"])
    print(f"stations with photos: {n}/{len(stations)}; photos total: {sum(len(v['photos']) for v in result['stations'].values())}")
    print("line photos:", {k: len(v["photos"]) for k, v in result["lines"].items()})
    unmatched = [s["name"] + " (" + s["line"] + ")" for s in stations if s["id"] not in matched]
    print("no Wikidata match:", ", ".join(unmatched) or "none")
    print("wrote", out.relative_to(ROOT), f"{out.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
