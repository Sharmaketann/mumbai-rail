// Screenshot the running app in a throwaway headless Chrome (real rendering, not paused).
//   node scripts/shot.mjs <url> <out.png> [width] [height] [mobile 0|1] [js to run first]
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [url, out, w = "1280", h = "800", mobile = "0", js = ""] = process.argv.slice(2);
const port = 9334;
const profile = mkdtempSync(join(tmpdir(), "mr3d-shot-"));
const proc = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--use-angle=swiftshader", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => { const m = { id: ++id, method, params }; pending.set(m.id, { resolve, reject }); ws.send(JSON.stringify(m)); });
try {
  let target;
  for (let i = 0; i < 50 && !target; i++) { await sleep(200); try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); } catch { /* starting */ } }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } });
  const mob = mobile === "1";
  await send("Emulation.setDeviceMetricsOverride", { width: +w, height: +h, deviceScaleFactor: mob ? 2 : 1, mobile: mob });
  if (mob) await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await send("Page.enable");
  await send("Page.navigate", { url });
  await sleep(10000);
  if (js) { await send("Runtime.evaluate", { expression: js, awaitPromise: true }); await sleep(4000); }
  const shot = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(out, Buffer.from(shot.data, "base64"));
  console.log("saved", out);
} finally {
  ws?.close();
  proc.kill();
  await sleep(400);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* Chrome still closing; the OS cleans temp files */ }
}
