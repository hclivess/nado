/* The main button keeps one size and changes state smoothly (static/interface.js btnMorph, setStartBtnIdle / Busy /
 * Mining / WaitingReg; static/interface.css "ONE BUTTON, ONE SIZE").
 *
 * Operator 2026-12-09: "between pause and start collecting there should be a clean transition, and the button should be
 * one size... smooth maybe an animation too". The wallet's own functions and stylesheet in headless Chromium:
 *   - Start, Starting…, Collecting (with its lease line) and Pause are one box, at phone and desktop width;
 *   - a state change cross-fades the colours (the start gradient is a fading layer) and the new label rises in;
 *   - re-applying the SAME state (every poll does) does not replay the animation;
 *   - entering Collecting the fluid starts full, like the gradient it replaces, and settles to the lease's level;
 *   - with reduced motion asked for, nothing animates or transitions.
 * SHOTS=<dir> saves morph-<state>.png.
 * Run: node tests/test_the_main_button_keeps_one_size_and_changes_state_smoothly.mjs
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "interface.js"), "utf8");
const html = readFileSync(join(ROOT, "static", "interface.html"), "utf8");
function fn(name) {
  const a = js.search(new RegExp("\\n(async )?function " + name + "\\("));
  if (a < 0) throw new Error("no function " + name);
  let i = js.indexOf("{", js.indexOf(")", a)), d = 0;
  for (; i < js.length; i++) { if (js[i] === "{") d++; else if (js[i] === "}" && --d === 0) break; }
  return js.slice(a + 1, i + 1);
}
const between = (a, b) => { const i = html.indexOf(a); return html.slice(i, html.indexOf(b, i)); };
const HEADER = between('<header class="app">', "</svg>") + "</svg></header>";
const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => { try { return existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b); } catch { return false; } });
if (!BROWSER) { console.log("SKIP  no Chromium on this host"); process.exit(0); }

const LEASE = 1680;
const PAGE = `<!doctype html><html data-theme="violet"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/static/interface.css"></head><body style="padding:16px">
${HEADER}
<div id="mining" class="card"><div class="row" style="align-items:stretch"><button id="btnMine" class="big primary">Start collecting</button></div><div id="mineState"></div></div>
<script>
const $ = (id) => document.getElementById(id);
const i18 = (k, d) => d, escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const state = { lastMs: null, leaseFrac: 0.5, leaseLine: "⏳ 3d 12h · ≈ 18:12", leaseAria: "" };
${js.match(/\nconst _fluid = [^;]*;\n/)[0]}
${["brandMark", "btnMorph", "clearCollecting", "collectingAria", "setStartBtnMining", "setStartBtnIdle", "setStartBtnBusy",
   "setStartBtnWaitingReg", "fluidStart", "fluidMeasure", "fluidPoke", "fluidTick", "fluidDraw"].map(fn).join("\n")}
window.go = { idle: () => setStartBtnIdle(), busy: () => setStartBtnBusy(), mining: () => setStartBtnMining(), waiting: () => setStartBtnWaitingReg() };
window.box = () => { const r = $("btnMine").getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
window.ready = true;
</script></body></html>`;
const server = createServer((req, res) => {
  if (req.url === "/" || req.url.startsWith("/?")) { res.writeHead(200, { "content-type": "text/html" }); return res.end(PAGE); }
  const f = join(ROOT, decodeURIComponent(req.url.split("?")[0]));
  if (!f.startsWith(join(ROOT, "static")) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": f.endsWith(".css") ? "text/css" : "application/octet-stream" });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URL0 = `http://127.0.0.1:${server.address().port}/`;
const PORT = 9385, PROFILE = "/tmp/cdp-morph-" + process.pid;
const chrome = spawn(BROWSER, ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT,
  "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, sid; const pend = new Map();
const send = (method, params, s = sid) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params, sessionId: s })); });
async function evl(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result.exceptionDetails) throw new Error("page threw: " + JSON.stringify(r.result.exceptionDetails.exception).slice(0, 300));
  return r.result.result.value;
}
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };
async function shot(name) {
  if (!process.env.SHOTS) return;
  const b = await evl(`(() => { const r = $("mining").getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const r = await send("Page.captureScreenshot", { format: "png", clip: { x: b.x, y: b.y, width: b.w, height: b.h, scale: 2 } });
  writeFileSync(join(process.env.SHOTS, name + ".png"), Buffer.from(r.result.data, "base64"));
}
async function open(motion) {
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: motion ? "no-preference" : "reduce" }] });
  await send("Page.navigate", { url: URL0 });
  for (let i = 0; i < 40; i++) { await sleep(150); if (await evl(`window.ready === true && document.readyState === "complete"`).catch(() => false)) break; }
}

try {
  let v = null;
  for (let i = 0; i < 30 && !v; i++) { await sleep(1000); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
  if (!v) {
    try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
    server.close(); rmSync(PROFILE, { recursive: true, force: true });
    console.log("SKIP  no browser served CDP on this host"); process.exit(0);
  }
  ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
  sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined)).result.sessionId;
  await send("Runtime.enable", {}); await send("Page.enable", {});
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 700, deviceScaleFactor: 1, mobile: true });

  for (const [w, label] of [[390, "phone"], [1000, "desktop"]]) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: 400, deviceScaleFactor: 1, mobile: w < 500 });
    await open(true);
    const sizes = {};
    for (const st of ["idle", "busy", "mining", "waiting", "idle"]) {
      await evl(`go.${st}()`); await sleep(700);
      sizes[st] = await evl(`box()`);
      if (w === 390) await shot("morph-" + st);
    }
    const all = Object.values(sizes), same = all.every(([a, b]) => Math.abs(a - all[0][0]) <= 1 && Math.abs(b - all[0][1]) <= 1);
    check(`${label}: Start, Starting, Collecting and Pause are one box`, same && all[0][1] >= 70, JSON.stringify(sizes));
  }

  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 400, deviceScaleFactor: 1, mobile: true });
  await open(true);
  await evl(`go.idle()`); await sleep(700);
  const into = await evl(`(async () => { go.mining(); const b = $("btnMine"), lbl = b.querySelector(".col-text");
    const r = { anim: getComputedStyle(lbl).animationName, fluid0: _fluid.level, fade: getComputedStyle(b, "::before").transitionDuration,
      bgT: getComputedStyle(b).transitionProperty };
    await new Promise((x) => setTimeout(x, 200)); r.mid = Number(getComputedStyle(b, "::before").opacity);
    await new Promise((x) => setTimeout(x, 3500)); r.end = Number(getComputedStyle(b, "::before").opacity); r.fluid = _fluid.level;
    return r; })()`);
  check("Start → Collecting: the new label rises in", into.anim === "btnIn", JSON.stringify(into));
  check("...the start gradient fades out (not a cut) and the base colour transitions",
    into.fade === "0.45s" && into.mid > 0.05 && into.mid < 0.95 && into.end === 0 && /background-color/.test(into.bgT), JSON.stringify(into));
  check("...and the fluid starts full, like the gradient, then settles to the lease's level", into.fluid0 === 1 && Math.abs(into.fluid - 0.5) < 0.08, JSON.stringify(into));
  const again = await evl(`(async () => { go.mining(); const r1 = getComputedStyle($("btnMine").querySelector(".col-text")).animationName;
    return { r1, level: _fluid.level }; })()`);
  check("re-applying the same state (every poll) replays nothing and keeps the fluid's level", again.r1 === "none" && Math.abs(again.level - 0.5) < 0.08, JSON.stringify(again));
  const out = await evl(`(async () => { go.idle(); const b = $("btnMine"); await new Promise((x) => setTimeout(x, 150));
    return { anim: getComputedStyle(b.querySelector(".btn-lbl")).animationName, mid: Number(getComputedStyle(b, "::before").opacity) }; })()`);
  check("Collecting → Start (paused): the label rises in and the gradient fades back", out.anim === "btnIn" && out.mid > 0.02 && out.mid < 1, JSON.stringify(out));

  await open(false);
  await evl(`go.idle()`); await sleep(300);
  const still = await evl(`(() => { go.mining(); const b = $("btnMine");
    return { anim: getComputedStyle(b.querySelector(".col-text")).animationName, t: getComputedStyle(b).transitionDuration, o: getComputedStyle(b, "::before").opacity }; })()`);
  check("with reduced motion: no rising label and no transitions", still.anim === "none" && /^0s(, 0s)*$/.test(still.t) && still.o === "0", JSON.stringify(still));
} catch (e) {
  fails++; console.log("FAIL  harness: " + (e.message || e));
} finally {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server.close();
  await sleep(300); rmSync(PROFILE, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
