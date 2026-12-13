// Phase 7 measurements: frame rate (normal and with a slow-phone CPU), per-frame script cost,
// memory growth while the clock runs fast, and an automated accessibility scan (axe-core).
//   node scripts/polish-check.mjs [url]
import { launch, sleep } from "./cdp.mjs";

const base = process.argv[2] ?? "http://127.0.0.1:5181/";
const c = await launch({ gpu: true });
const out = {};
try {
  await c.send("Page.enable");
  await c.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await c.send("Page.navigate", { url: `${base}?t=08:30:30&z=16.2&b=-24` });
  await sleep(10000);

  const fps = (secs) => c.evaluate(`new Promise((done) => {
    let n = 0, worst = 0, last = performance.now(); const t0 = last;
    const f = (t) => { n++; worst = Math.max(worst, t - last); last = t; if (t - t0 < ${secs * 1000}) requestAnimationFrame(f); else done({ fps: Math.round(n / ((t - t0) / 1000)), worstFrameMs: Math.round(worst) }); };
    requestAnimationFrame(f);
  })`);
  // script time spent in our per-frame work (train positions + labels), measured inside the page
  const frameCost = () => c.evaluate(`new Promise((done) => {
    const r = window.__mr.rails[0]; const orig = r.onFrame; const samples = [];
    r.onFrame = () => { const t = performance.now(); orig(); samples.push(performance.now() - t); };
    setTimeout(() => { r.onFrame = orig; samples.sort((a, b) => a - b); done({ labelsAndCameraMsMedian: +samples[samples.length >> 1].toFixed(2), labelsAndCameraMsP95: +samples[Math.floor(samples.length * 0.95)].toFixed(2), frames: samples.length }); }, 3000);
  })`);

  out.trains = await c.evaluate("window.__mr.rails.reduce((a, r) => a + r.activeTrains, 0)");
  out.desktop = { ...(await fps(5)), ...(await frameCost()) };
  await c.send("Emulation.setCPUThrottlingRate", { rate: 4 }); // roughly a mid-range Android phone
  out.slowCpu4x = { ...(await fps(5)), ...(await frameCost()) };
  await c.send("Emulation.setCPUThrottlingRate", { rate: 1 });

  // memory: run the clock 60x for a minute (an hour of service) and compare the JS heap
  await c.send("Page.navigate", { url: `${base}?t=07:00&speed=60&z=14.5&b=-24` });
  await sleep(10000);
  await c.send("HeapProfiler.collectGarbage");
  const h0 = (await c.send("Runtime.getHeapUsage")).usedSize;
  await sleep(60000);
  await c.send("HeapProfiler.collectGarbage");
  const h1 = (await c.send("Runtime.getHeapUsage")).usedSize;
  out.memory = { startMB: +(h0 / 1048576).toFixed(1), afterOneServiceHourMB: +(h1 / 1048576).toFixed(1), growthMB: +((h1 - h0) / 1048576).toFixed(1) };

  // accessibility scan
  await c.send("Page.navigate", { url: `${base}?t=08:30:30&z=15.6` });
  await sleep(9000);
  await c.evaluate(`new Promise((ok, fail) => { const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/axe-core/4.10.2/axe.min.js"; s.onload = ok; s.onerror = () => fail(new Error("axe failed to load")); document.head.append(s); })`);
  const scan = async (label, prep) => {
    if (prep) { await c.evaluate(prep); await sleep(1500); }
    const r = await c.evaluate(`axe.run(document, { resultTypes: ["violations"] }).then((r) => r.violations.map((v) => ({ id: v.id, impact: v.impact, count: v.nodes.length, help: v.help, example: v.nodes[0]?.target?.join(" ") })))`);
    out[`a11y_${label}`] = r;
  };
  await scan("main");
  await scan("stationList", `document.getElementById("listBtn").click()`);
  await scan("routePanel", `document.getElementById("listClose").click(); window.__mr.plan("Versova", "Cuffe Parade")`);
  await scan("night", `document.getElementById("routeClose").click(); document.getElementById("theme").click()`);
  await scan("aboutPanel", `document.getElementById("theme").click(); window.__mr.select("SIT"); document.getElementById("aboutBtn").click()`);
  await scan("onBoardShare", `document.getElementById("aboutClose").click(); document.getElementById("boardBtn").click(); document.querySelector("#boardPick button")?.click()`);
} catch (e) {
  out.error = String(e);
} finally {
  await c.close();
  console.log(JSON.stringify(out, null, 1));
}
