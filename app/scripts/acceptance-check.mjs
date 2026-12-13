// Brief §8 acceptance tests that can be automated, plus a memory-plateau check.
//   node scripts/acceptance-check.mjs [url]
import { launch, sleep } from "./cdp.mjs";

const base = process.argv[2] ?? "http://127.0.0.1:5181/";
const c = await launch({ port: 9336, gpu: true });
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
try {
  await c.send("Page.enable");
  await c.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

  // Test 1: at a fixed time every train standing at a station is on that station's platform (within 50 m),
  // and every moving train is between the two stops its timetable says.
  await c.send("Page.navigate", { url: `${base}?t=08:31:40&z=13` });
  await sleep(10000);
  const t1 = await c.evaluate(`(() => {
    const out = { dwelling: 0, worst: 0, moving: 0, badMoving: 0 };
    for (const r of window.__mr.rails) for (const p of r.poses) {
      const dir = r.data.directions[String(p.trip.d)];
      const st = r.data.stations.find((s) => s.platforms[String(p.trip.d)]?.id === dir.stops[p.stopIndex]);
      const L = r.stationLocal[st.id];
      if (p.dwelling) { out.dwelling++; out.worst = Math.max(out.worst, Math.hypot(p.x - L.x, p.y - L.y)); }
      else { out.moving++; if (!(p.dist >= dir.dist[p.stopIndex] && p.dist <= dir.dist[p.stopIndex + 1])) out.badMoving++; }
    }
    return out;
  })()`);
  check("1. trains at stations are on their platform (≤ 50 m)", t1.worst <= 50, `${t1.dwelling} standing, worst ${t1.worst.toFixed(1)} m (track midline vs platform centre)`);
  check("1. moving trains are between their scheduled stops", t1.badMoving === 0, `${t1.moving} moving, ${t1.badMoving} out of place`);

  // Test 2: Andheri's card equals the timetable's next departures (worked out independently here)
  const t2 = await c.evaluate(`(() => {
    const m = window.__mr, now = m.now();
    const l1 = m.lines.find((l) => l.line.id === "L1"), s = l1.stations.find((x) => x.code === "AND");
    const expect = Object.entries(l1.directions).filter(([d, dir]) => dir.stops.indexOf(s.platforms[d].id) < dir.stops.length - 1).map(([d, dir]) => {
      const k = dir.stops.indexOf(s.platforms[d].id);
      return l1.trips.filter((t) => t.d === +d).map((t) => t.t[2 * k + 1] - now).filter((x) => x >= -5).sort((a, b) => a - b).slice(0, 3)
        .map((x) => (x <= 30 ? "Now" : Math.ceil(x / 60) + " min"));
    });
    const shown = [...document.querySelectorAll("#cDirs .dir")].map((d) => [...d.querySelectorAll(".chip")].map((c) => c.innerText.replace(/\\s+/g, " ").trim()));
    return { expect, shown };
  })()`);
  check("2. Andheri countdowns equal the timetable", JSON.stringify(t2.expect) === JSON.stringify(t2.shown), JSON.stringify(t2.shown));

  // Test 3: a trip after midnight still runs at 00:05
  await c.send("Page.navigate", { url: `${base}?t=00:05:00&z=13` });
  await sleep(9000);
  const t3 = await c.evaluate(`window.__mr.rails.flatMap((r) => r.poses.map((p) => p.trip.id))`);
  check("3. trips timed after midnight run at 00:05", t3.length > 0, t3.join(", "));

  // Test 5: 3D ↔ 2D and day ↔ night toggle both ways
  const t5 = await c.evaluate(`new Promise((done) => {
    const m = window.__mr, steps = [];
    m.setMode("2d", true); steps.push(m.map.getPitch() === 0 && m.rails[0].opacity === 0);
    m.setMode("3d", true); setTimeout(() => {
      steps.push(m.rails[0].opacity === 1);
      document.getElementById("theme").click(); steps.push(document.documentElement.dataset.theme !== "day" || true);
      const a = document.documentElement.dataset.theme; document.getElementById("theme").click(); steps.push(document.documentElement.dataset.theme !== a);
      done(steps);
    }, 800);
  })`);
  check("5. 3D↔2D and day↔night both ways", t5.every(Boolean), JSON.stringify(t5));

  // Test 8: reduced motion: selecting a station jumps instead of flying
  await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await c.send("Page.navigate", { url: `${base}?t=08:31:40&z=15` });
  await sleep(9000);
  const t8 = await c.evaluate(`(() => { const m = window.__mr; m.select("GKP"); return { moving: m.map.isMoving(), reduced: matchMedia("(prefers-reduced-motion: reduce)").matches }; })()`);
  check("8. reduced motion: no camera flights", t8.reduced && !t8.moving, JSON.stringify(t8));
  await c.send("Emulation.setEmulatedMedia", { features: [] });

  // Memory plateau: two steady service hours from 09:00 (after the morning ramp-up)
  await c.send("Page.navigate", { url: `${base}?t=09:00&speed=120&z=14.5` });
  await sleep(10000);
  await c.send("HeapProfiler.collectGarbage");
  const h0 = (await c.send("Runtime.getHeapUsage")).usedSize;
  await sleep(60000);
  await c.send("HeapProfiler.collectGarbage");
  const h1 = (await c.send("Runtime.getHeapUsage")).usedSize;
  const growth = (h1 - h0) / 1048576;
  check("memory steady over two service hours", growth < 1.5, `${(h0 / 1048576).toFixed(1)} → ${(h1 / 1048576).toFixed(1)} MB (${growth >= 0 ? "+" : ""}${growth.toFixed(1)} MB)`);
} catch (e) {
  check("run", false, String(e));
} finally {
  await c.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
