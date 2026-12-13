// Offline support for Mumbai Rail 3D.
// - The page and timetables: network first (so a fix or new timetable shows on the next visit), cache when offline.
// - Hashed app code (/assets/*): never changes once built, so cache-first.
// - Map tiles, fonts and the map style: kept once seen (cache-first), capped so storage stays bounded.
const APP = "mr3d-app-v2";
const TILES = "mr3d-tiles-v1";
const MAX_TILES = 3000;
const SHELL = ["/", "/manifest.webmanifest", "/icons/icon-192.png", "/data/app/lines.json"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== APP && k !== TILES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// The first visit loads before this worker takes control, so the page sends the files it
// already fetched (hashed app code, timetables) to be cached here.
self.addEventListener("message", (e) => {
  if (e.data?.type !== "cache" || !Array.isArray(e.data.urls)) return;
  e.waitUntil(caches.open(APP).then((c) => Promise.all(e.data.urls.map((u) => c.add(u).catch(() => null)))));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) e.respondWith(url.pathname.startsWith("/assets/") ? cacheFirst(req, APP) : networkFirst(req));
  else if (url.hostname.endsWith("openfreemap.org")) e.respondWith(cacheFirst(req));
});

// A slow network shouldn't hold the app hostage: after 4 s the cached copy is used (and the network copy still lands in the cache).
async function networkFirst(req) {
  const cache = await caches.open(APP);
  const key = req.mode === "navigate" ? "/" : req;
  const fresh = fetch(req).then((res) => { if (res.ok) cache.put(key, res.clone()); return res; });
  const timeout = new Promise((r) => setTimeout(() => r(null), 4000));
  try {
    const res = await Promise.race([fresh, timeout]);
    if (res) return res;
  } catch { /* offline: fall through to the cache */ }
  return (await cache.match(key)) || (await fresh.catch(() => null)) || new Response("Offline and not cached yet.", { status: 503 });
}

async function cacheFirst(req, name = TILES) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) { cache.put(req, res.clone()); if (name === TILES) trim(cache); }
    return res;
  } catch {
    return new Response("", { status: 504 });
  }
}

let trimming = false;
async function trim(cache) {
  if (trimming) return;
  trimming = true;
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await cache.delete(keys[i]);
  trimming = false;
}
