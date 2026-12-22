/* The collecting button holds the presence lease as a fluid that lowers as the lease runs down (static/interface.js
 * fluidStart / fluidTick / fluidDraw, refreshLeasePanel; static/interface.html #leaseWrap; static/interface.css "VESSEL").
 *
 * Operator 2026-12-09, of the lease panel: "all of this should be a part of the 'collecting...' button - no separate
 * progress bar, the collecting button should be full (filled with fluid) and should empty with the fluid lowering towards
 * the end of lease.. all the remaining info should be close to one another, idk why it has a separate section", then
 * "there can be little waves and a physics simulation on the fluid". The page's own markup, CSS and functions in headless
 * Chromium at phone width, the fluid level READ FROM THE CANVAS PIXELS:
 *   - a fresh lease fills the button, half a lease half of it, the last fifth turns the fluid amber (never red);
 *   - the time left is the button's own line and in its accessible name; the panel's duplicate line hides while collecting;
 *   - there is no separate bar and no panel card: the notes sit right under the button, in one tight block;
 *   - the surface moves on its own, and a touch makes a wave that spreads to the neighbouring columns and dies out;
 *   - with reduced motion asked for there is no animation loop, and the fluid is still drawn at the lease's level;
 *   - A RENEWAL (operator 2026-12-10: "renewal doesnt renew the liquid bar... and there is no refill animation either"):
 *     sent, the log says it is on its way (never "renewed" before the chain applies it), the button's line says
 *     "renewing" and a thread trickles in; landed, a stream pours in and the level rises to full, and only then is it
 *     "renewed ✓" — once; under reduced motion the new level is drawn at once;
 *   - A REFRESH CHANGES NOTHING BUT THE WORDS (operator 2026-12-11: "the fluid animation gets stuck with every refresh,
 *     freezes for a bit"): every poll re-applies the collecting state, and the button used to be rebuilt each time —
 *     a new canvas (blank, re-allocated) and the logo's rings and dots restarted. Now the same canvas, logo and rings
 *     stay, the fluid stays drawn and the clock line updates in place; a language change still rebuilds it.
 * SHOTS=<dir> saves fluid-full.png / fluid-half.png / fluid-low.png.
 * Run: node tests/test_the_collecting_button_holds_the_lease_as_a_fluid_that_lowers_as_it_runs_down.mjs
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

const LEASE = 1680;                                       // a 7-day lease in 6-minute epochs
const PAGE = `<!doctype html><html data-theme="violet"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/static/interface.css"></head><body style="padding:16px">
${HEADER}
<div id="mining" class="card">${between('<div class="row" style="align-items:stretch">', "<!-- NO CEREMONY")}</div>
<script>
const $ = (id) => document.getElementById(id);
const show = (id, on) => { const e = $(id); if (e) e.classList.toggle("hidden", !on); };
const i18 = (k, d, v) => String(d).replace(/\\{(\\w+)\\}/g, (_, n) => (v && n in v ? v[n] : ""));
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const EPOCH_LENGTH = 60, FIDELITY_MIN_GAP_EPOCHS = 190, leaseEpochsOf = () => ${LEASE};
const _fmtClock = () => "18:12", bindDeviceName = () => "TPM chip", leaseText = () => "7 days", tpmHelperLinks = () => "", onAndroidPhone = () => false; const leaseWarnLine = () => {};   // (fcb778ba: refreshLeasePanel asks it)
const renderTrayApps = () => {}, renderAppUnder = () => {};   // the renewer apps beside the lease (#228) are their own test; this one is the button
let _renewSubmitted = null, _renewingLease = false;
const logs = [], log = (lvl, m) => logs.push(m);
const state = { latest: null, blockTime: 6, wallet: { address: "n1" }, devbind: null, leaseFrac: null, leaseLine: "", leaseAria: "" };
${fn("humanizeSeconds")}
${fn("brandMark")}
${fn("setStartBtnMining")}
${fn("clearCollecting")}
${fn("collectingAria")}
${fn("btnMorph")}
${js.match(/\nconst _fluid = [^;]*;\n/)[0]}
${js.match(/\nconst FLUID_POUR = .*\n/)[0]}
${["fluidRefill", "fluidStart", "fluidMeasure", "fluidPoke", "fluidTick", "fluidDraw", "refreshLeasePanel"].map(fn).join("\n")}
window.atReg = (reg, now) => refreshLeasePanel({ registered: 1, reg_epoch: reg, devbind: { mode: "perm", live: true, cls: "tpm" } },
  { epoch: now, block_time: 6, registered_present: true });
window.at = (used) => refreshLeasePanel({ registered: 1, reg_epoch: 10000, devbind: { mode: "perm", live: true, cls: "tpm" } },
  { epoch: 10000 + used, block_time: 6, registered_present: true });
// the fluid's height as the canvas draws it: the share of the column at x (0..1) that holds paint, over 30 frames' mean
window.level = async (x = 0.5) => { let sum = 0; for (let k = 0; k < 30; k++) { await new Promise((r) => requestAnimationFrame(r));
  const c = document.querySelector("canvas.col-fluid"), g = c.getContext("2d"), px = Math.round(c.width * x);
  const col = g.getImageData(px, 0, 1, c.height).data; let top = c.height;
  for (let y = 0; y < c.height; y++) if (col[y * 4 + 3] > 200) { top = y; break; }
  sum += 1 - top / c.height; } return sum / 30; };
window.pixel = (x, y) => { const c = document.querySelector("canvas.col-fluid"); return Array.from(c.getContext("2d").getImageData(Math.round(c.width * x), Math.round(c.height * y), 1, 1).data); };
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
const PORT = 9383, PROFILE = "/tmp/cdp-lease-" + process.pid;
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

  await open(true);
  await evl(`at(0); setStartBtnMining()`);
  await sleep(1500);
  const full = await evl(`(async () => { const b = $("btnMine"), n = $("leaseWrap"), rn = n.getBoundingClientRect(), au = $("appUnder");
    // the NADO app's block sits between the button and the notes since 2026-12-17 (operator: "under Collecting"): measure
    // from the last block above the notes
    const rb = au && au.offsetHeight ? au.getBoundingClientRect() : b.getBoundingClientRect();
    return { lvl: await level(), text: b.textContent, aria: b.getAttribute("aria-label"), rowShown: getComputedStyle($("leaseLeftRow")).display !== "none",
      bars: document.querySelectorAll(".lease-bar, #leaseBar, [role=progressbar]").length, gap: rn.top - rb.bottom, card: getComputedStyle(n).borderTopWidth,
      notes: n.textContent, over: document.documentElement.scrollWidth > 390 }; })()`);
  check("a fresh lease fills the button with fluid", full.lvl > 0.9, JSON.stringify(full.lvl));
  check("...its time left is the button's own line and in its accessible name",
    /7d 0h · ≈ 18:12/.test(full.text) && /Collecting — tap to pause · Presence lease expires in about/.test(full.aria), full.text + " | " + full.aria);
  check("...and the panel's duplicate line hides while the button carries it", !full.rowShown);
  check("there is no separate bar, and the notes sit right under the button with no card of their own",
    full.bars === 0 && full.gap >= 0 && full.gap < 14 && full.card === "0px" && /Bound for life to a TPM chip/.test(full.notes), JSON.stringify(full));
  check("...and it fits a 390 px phone", !full.over);
  await shot("fluid-full");

  await evl(`at(${LEASE / 2})`);
  await sleep(4000);                                            // the level eases down, sloshing
  const half = await evl(`level()`);
  check("half a lease leaves the button half full", Math.abs(half - 0.5) < 0.1, String(half));
  await shot("fluid-half");

  await evl(`at(${Math.round(LEASE * 0.9)})`);
  await sleep(5000);
  const low = await evl(`(async () => ({ lvl: await level(), px: pixel(0.5, 0.97) }))()`);
  const [r, g, bl] = low.px;
  check("the last fifth: the fluid is low and amber (renewal takes over), never red",
    Math.abs(low.lvl - 0.1) < 0.08 && r > 180 && g > 120 && bl < 90 && !(r > 230 && g < 100), JSON.stringify(low));
  await shot("fluid-low");

  // the surface is alive: it moves by itself, and a touch makes a wave that spreads and dies out
  await evl(`at(${LEASE / 2})`); await sleep(4000);
  const moving = await evl(`(async () => { const a = pixel(0.3, 0.5).join(); await new Promise((r) => setTimeout(r, 0));
    const shots = []; for (let k = 0; k < 20; k++) { await new Promise((r) => requestAnimationFrame(r)); shots.push(document.querySelector("canvas.col-fluid").toDataURL()); }
    return new Set(shots).size; })()`);
  check("the surface moves on its own (swells and drips)", moving > 5, String(moving));
  const wave = await evl(`(async () => { _fluid.h.fill(0); _fluid.v.fill(0); fluidPoke(0.5, 8);
    const raf = () => new Promise((r) => requestAnimationFrame(r)), n = _fluid.h.length, mid = Math.round((n - 1) / 2);
    const early = { centre: 0, far: 0 };          // the largest swing in the first 40 frames (one sample can catch a zero crossing)
    for (let k = 0; k < 40; k++) { await raf(); early.centre = Math.max(early.centre, Math.abs(_fluid.h[mid])); early.far = Math.max(early.far, Math.abs(_fluid.h[mid + 8])); }
    for (let k = 0; k < 600; k++) await raf();
    return { early, late: Math.max(..._fluid.h.map(Math.abs)) }; })()`);
  check("a touch makes a wave that reaches the neighbouring columns", wave.early.centre > 0.5 && wave.early.far > 0.05, JSON.stringify(wave));
  check("...and dies out (damped, the level returns)", wave.late < 1.5, JSON.stringify(wave));

  // A RENEWAL: sent (on its way), then landed (the chain's recert epoch moves)
  await evl(`at(${Math.round(LEASE * 0.9)})`); await sleep(4000);
  const sent = await evl(`(async () => { _renewSubmitted = { targetBlock: 1030, atEpoch: 10000 }; state.latest = 1000; at(${Math.round(LEASE * 0.9)});
    await new Promise((r) => setTimeout(r, 600));
    // the thread is ~2 px and wobbles: the most opaque pixel across the middle of the row, against one well to the side
    const c = document.querySelector("canvas.col-fluid"), row = c.getContext("2d").getImageData(Math.round(c.width * 0.45), Math.round(c.height * 0.2), Math.round(c.width * 0.1), 1).data;
    let top = 0; for (let i = 3; i < row.length; i += 4) top = Math.max(top, row[i]);
    const side = pixel(0.2, 0.2)[3];
    return { line: $("colLease").textContent, pending: _fluid.pending, top, side, logs: logs.slice() }; })()`);
  check("a renewal on its way: the button says renewing (and when it lands) and a thread trickles in — and nothing says renewed yet",
    /renewing — lands in about 3m/.test(sent.line) && sent.pending && sent.top > 100 && sent.side === 0 && !sent.logs.some((l) => /renewed/.test(l)), JSON.stringify(sent));
  const land = await evl(`(async () => { const now = 10000 + ${Math.round(LEASE * 0.9)}; _renewSubmitted = null; atReg(now, now);
    const raf = () => new Promise((r) => requestAnimationFrame(r)), lv = []; let stream = 0;
    for (let k = 0; k < 150; k++) { await raf(); if (k % 10 === 0) lv.push(+_fluid.level.toFixed(2)); if (k === 16) stream = pixel(0.5, 0.06)[3]; }
    const after = logs.filter((l) => /renewed/.test(l)).length;
    atReg(now, now); await raf();
    return { lv, stream, pour: _fluid.pour, logged: after, again: logs.filter((l) => /renewed/.test(l)).length, line: $("colLease").textContent }; })()`);
  if (process.env.SHOTS) {                     // the pour itself, half a second in
    await evl(`at(${Math.round(LEASE * 0.9)})`); await sleep(4000);
    await evl(`(() => { const now = 10000 + ${Math.round(LEASE * 0.9)} + 1; state._leaseSeen = { addr: "n1", epoch: 10000 }; atReg(now, now); })()`);
    await sleep(500); await shot("fluid-pouring");
  }
  check("landed: a stream pours in from the top and the level rises from a tenth to full within a few seconds",
    land.stream > 100 && land.lv[0] < 0.4 && land.lv[land.lv.length - 1] > 0.9 && land.lv.some((v) => v > 0.4 && v < 0.9), JSON.stringify(land));
  check("...and only now does the log say renewed ✓ — once, not on the next poll; the button shows the new time left",
    land.logged === 1 && land.again === 1 && /7d 0h/.test(land.line), JSON.stringify(land));
  await shot("fluid-refilled");

  // A REFRESH (pollOnce -> markMiningActive -> setStartBtnMining, every few seconds) keeps every node
  await evl(`at(${LEASE / 2})`); await sleep(3000);
  const refresh = await evl(`(async () => { const b = $("btnMine"), c0 = b.querySelector("canvas.col-fluid"), ring0 = b.querySelector(".col-ring"), logo0 = b.querySelector(".col-logo");
    const lv0 = await level(); let blank = 0;
    for (let k = 0; k < 5; k++) { setStartBtnMining(); if (pixel(0.5, 0.9)[3] === 0) blank++; await new Promise((r) => requestAnimationFrame(r)); }
    state.leaseLine = "3d 12h · ≈ 18:12"; setStartBtnMining();
    const same = b.querySelector("canvas.col-fluid") === c0 && b.querySelector(".col-ring") === ring0 && b.querySelector(".col-logo") === logo0;
    const lv1 = await level(), line = $("colLease").textContent;
    setStartBtnMining(true);
    return { same, blank, lv0, lv1, line, rebuilt: b.querySelector("canvas.col-fluid") !== c0, loop: !!_fluid.raf }; })()`);
  check("a refresh keeps the same canvas, logo and rings (no restarted animation), and the fluid never blanks",
    refresh.same && refresh.blank === 0 && Math.abs(refresh.lv1 - 0.5) < 0.1, JSON.stringify(refresh));   // half a lease: half full (the surface ripples)
  check("...the clock line updates in place; a language change still rebuilds the button, and the fluid keeps running",
    refresh.line === "3d 12h · ≈ 18:12" && refresh.rebuilt && refresh.loop, JSON.stringify(refresh));

  await evl(`clearCollecting($("btnMine")); $("btnMine").textContent = "Start collecting"`);
  check("not collecting, the time left is back on the notes' first line", await evl(`getComputedStyle($("leaseLeftRow")).display !== "none"`));

  await open(false);
  await evl(`at(${LEASE / 2}); setStartBtnMining()`);
  await sleep(300);
  const still = await evl(`(async () => ({ raf: _fluid.raf, lvl: await level() }))()`);
  check("with reduced motion: no animation loop, and the fluid is still drawn at the lease's level", still.raf === 0 && Math.abs(still.lvl - 0.5) < 0.06, JSON.stringify(still));
  const rm = await evl(`(async () => { const now = 10000 + ${LEASE / 2}; atReg(now, now); return { raf: _fluid.raf, lvl: await level() }; })()`);
  check("...and a renewal landing redraws it full at once (the level used to stay where collecting started)", rm.raf === 0 && rm.lvl > 0.9, JSON.stringify(rm));
} catch (e) {
  fails++; console.log("FAIL  harness: " + (e.message || e));
} finally {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server.close();
  await sleep(300); rmSync(PROFILE, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
