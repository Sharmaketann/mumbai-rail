// Offline acceptance check (brief §8 test 7), driven over the Chrome DevTools Protocol.
// Loads the production preview once online, lets the service worker cache, then reloads
// with the network switched off and checks the app still starts with its timetables.
//
//   node scripts/offline-check.mjs [url]
// Needs Google Chrome installed and `npm run preview` running.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const url = process.argv[2] ?? "http://127.0.0.1:5181/?t=08:30:30&z=13";
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const port = 9333;
const profile = mkdtempSync(join(tmpdir(), "mr3d-chrome-")); // throwaway profile, never the user's
const proc = spawn(chrome, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--window-size=1280,800", "--use-angle=swiftshader", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws, id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const msg = { id: ++id, method, params };
  pending.set(msg.id, { resolve, reject });
  ws.send(JSON.stringify(msg));
});
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? "evaluate failed");
  return r.result.value;
};

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };

try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); } catch { /* not up yet */ }
  }
  if (!target) throw new Error("Chrome did not start");
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
  });
  await send("Page.enable");
  await send("Network.enable");

  // 1. online first visit
  await send("Page.navigate", { url });
  await sleep(9000);
  const online = await evaluate(`(async () => {
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 8000))]);
    // the page hands its already-loaded files to the worker, which caches them in the background: wait up to 10 s
    const app = await caches.open("mr3d-app-v2");
    let keys = [];
    for (let i = 0; i < 20; i++) {
      keys = (await app.keys()).map((k) => new URL(k.url).pathname);
      if (["line1", "line2a", "line7", "line3"].every((n) => keys.includes("/data/app/" + n + ".json"))) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    const tiles = (await (await caches.open("mr3d-tiles-v1")).keys()).length;
    return { sw: !!reg, scope: reg && reg.scope, keys, tiles, lines: window.__mr ? window.__mr.lines.length : 0 };
  })()`);
  check("app loads online", online.lines === 4, `${online.lines} lines`);
  check("service worker installed", online.sw, online.scope ?? "none");
  check("timetables cached", ["line1", "line2a", "line7", "line3"].every((n) => online.keys.includes(`/data/app/${n}.json`)), online.keys.filter((k) => k.startsWith("/data")).join(", "));
  check("app shell cached", online.keys.includes("/") && online.keys.some((k) => k.startsWith("/assets/") && k.endsWith(".js")), `${online.keys.length} entries`);
  check("map tiles cached as seen", online.tiles > 0, `${online.tiles} tile/style/font entries`);

  const inst = await send("Page.getInstallabilityErrors");
  const errs = (inst.installabilityErrors ?? []).map((e) => e.errorId);
  check("installable as an app (Chrome's own check)", errs.length === 0, errs.join(", ") || "no errors");
  const manifest = await send("Page.getAppManifest");
  check("manifest found", !!manifest.url && !(manifest.errors ?? []).length, manifest.url ?? "none");

  // 1b. an update must reach users on their next visit: plant an outdated page in the cache, reload online
  await evaluate(`caches.open("mr3d-app-v2").then((c) => c.put("/", new Response("<!doctype html><title>old build</title><p>OLD BUILD", { headers: { "content-type": "text/html" } })))`);
  await send("Page.reload", { ignoreCache: false });
  await sleep(9000);
  const upd = await evaluate(`({ old: document.body.innerText.includes("OLD BUILD"), lines: window.__mr ? window.__mr.lines.length : 0 })`);
  check("a new build shows on the next visit (not the cached one)", !upd.old && upd.lines === 4, upd.old ? "served the cached old page" : `${upd.lines} lines`);

  // 2. airplane mode: reload with the network off
  // only the service worker may answer now: no network, and the ordinary browser cache is off
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await send("Page.reload", { ignoreCache: false });
  await sleep(9000);
  const offline = await evaluate(`(() => ({
    lines: window.__mr ? window.__mr.lines.length : 0,
    trains: window.__mr ? window.__mr.rails.reduce((a, r) => a + r.activeTrains, 0) : 0,
    banner: (() => { const b = document.getElementById("offline"); return b && !b.hidden ? b.textContent : ""; })(),
    boot: document.getElementById("boot")?.textContent ?? "",
    card: document.getElementById("cDirs")?.innerText.replace(/\\n+/g, " ").slice(0, 80) ?? "",
  }))()`);
  check("app starts offline with all lines", offline.lines === 4, `${offline.lines} lines, ${offline.trains} trains moving`);
  check("offline notice shown", /Offline/.test(offline.banner), offline.banner.slice(0, 70));
  check("countdowns still work offline", /min|Now/.test(offline.card), offline.card);
} catch (e) {
  check("run", false, String(e));
} finally {
  ws?.close();
  proc.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
