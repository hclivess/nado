/* The presence lease bar empties as the lease runs down (static/interface.js refreshLeasePanel; static/interface.html
 * #leaseBar; static/interface.css #leaseWrap .lease-bar).
 *
 * Operator 2026-12-09, of "Presence lease ⓘ expires in about 6d 23h (≈ 18:12)": "we need a depleting bar so it is
 * obvious without reading". The page's own markup, CSS and refreshLeasePanel in headless Chromium at phone width:
 *   - a fresh lease fills the bar, half a lease fills half of it, in the accent colour;
 *   - the last fifth (where automatic renewal takes over) turns it amber — never red;
 *   - it is a progressbar with its value and a label for a screen reader;
 *   - right-to-left, it empties toward the start of the line (the right).
 * SHOTS=<dir> saves lease-full.png / lease-low.png.
 * Run: node tests/test_the_presence_lease_bar_empties_as_the_lease_runs_down.mjs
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
const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => { try { return existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b); } catch { return false; } });
if (!BROWSER) { console.log("SKIP  no Chromium on this host"); process.exit(0); }

const LEASE = 1680;                                       // a 7-day lease in 6-minute epochs
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/static/interface.css"></head><body style="padding:16px">
<div class="card">${between('<div id="leaseWrap"', '<!-- THE HELPER BELONGS')}</div></div>
<button id="btnRenewLease">Renew</button>
<script>
const $ = (id) => document.getElementById(id);
const show = (id, on) => { const e = $(id); if (e) e.classList.toggle("hidden", !on); };
const i18 = (k, d, v) => String(d).replace(/\\{(\\w+)\\}/g, (_, n) => (v && n in v ? v[n] : ""));
const EPOCH_LENGTH = 60, FIDELITY_MIN_GAP_EPOCHS = 190, leaseEpochsOf = () => ${LEASE};
const _fmtClock = () => "18:12", bindDeviceName = () => "PC", leaseText = () => "7 days", tpmHelperLinks = () => "";
let _renewSubmitted = null, _renewingLease = false;
const state = { latest: null, blockTime: 6, wallet: { address: "n1" }, devbind: null };
${fn("humanizeSeconds")}
${fn("refreshLeasePanel")}
window.at = (used) => refreshLeasePanel({ registered: 1, reg_epoch: 10000 }, { epoch: 10000 + used, block_time: 6, registered_present: true });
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
  const b = await evl(`(() => { const r = $("leaseWrap").getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const r = await send("Page.captureScreenshot", { format: "png", clip: { x: b.x, y: b.y, width: b.w, height: b.h, scale: 2 } });
  writeFileSync(join(process.env.SHOTS, name + ".png"), Buffer.from(r.result.data, "base64"));
}
// the fill's share of the track, its colour, the bar's a11y and where the fill sits — after the width transition settles
const read = `(async () => { await new Promise((r) => setTimeout(r, 800)); const b = $("leaseBar"), f = b.firstElementChild,
  rb = b.getBoundingClientRect(), rf = f.getBoundingClientRect();
  return { share: rf.width / rb.width, low: b.classList.contains("low"), bg: getComputedStyle(f).backgroundImage + "|" + getComputedStyle(f).backgroundColor,
    role: b.getAttribute("role"), now: b.getAttribute("aria-valuenow"), label: b.getAttribute("aria-label"),
    shown: !$("leaseWrap").classList.contains("hidden"), right: Math.abs(rf.right - rb.right) < 1, left: Math.abs(rf.left - rb.left) < 1,
    over: document.documentElement.scrollWidth > 390 }; })()`;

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
  await send("Page.navigate", { url: URL0 });
  for (let i = 0; i < 40; i++) { await sleep(150); if (await evl(`window.ready === true && document.readyState === "complete"`).catch(() => false)) break; }

  await evl(`at(0)`);
  const full = await evl(read);
  check("a fresh lease fills the bar, in the accent gradient", full.shown && full.share > 0.98 && !full.low && /gradient/.test(full.bg), JSON.stringify(full));
  check("...a progressbar with its value and a label", full.role === "progressbar" && full.now === "100" && full.label === "Presence lease remaining", JSON.stringify(full));
  check("...and it fits a 390 px phone", !full.over);
  await shot("lease-full");
  await evl(`at(${LEASE / 2})`);
  const half = await evl(read);
  check("half a lease fills half the bar", Math.abs(half.share - 0.5) < 0.02 && half.now === "50" && !half.low, JSON.stringify(half));
  await evl(`at(${Math.round(LEASE * 0.9)})`);
  const low = await evl(read);
  check("the last fifth turns it amber (renewal territory), never red", low.low && Math.abs(low.share - 0.1) < 0.02
    && /rgb\(210, 153, 34\)/.test(low.bg) && !/248, 81, 73/.test(low.bg), JSON.stringify(low));
  await shot("lease-low");
  check("left to right it empties toward the end of the line (the fill keeps the start)", low.left, JSON.stringify(low));
  await evl(`document.documentElement.setAttribute("dir", "rtl"); at(${LEASE / 2})`);
  const rtl = await evl(read);
  check("right to left the fill keeps the start of the line (the right)", rtl.right && Math.abs(rtl.share - 0.5) < 0.02, JSON.stringify(rtl));
} catch (e) {
  fails++; console.log("FAIL  harness: " + (e.message || e));
} finally {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server.close();
  await sleep(300); rmSync(PROFILE, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
