/* Savings shows its APY and a chart without a button (the operator, 2026-12-17, on /stake: "there should be a [c]hart here
 * too and maybe an animation, and surely not an "estimate" button, that looks cheap"):
 *   - the Savings card has no Estimate button; opening the tab computes the APY on its own (and at most once a minute),
 *     and the figure counts up into place;
 *   - "Your savings, per day" draws /mining_history's savings-lane series, one bar per day, growing in from the axis;
 *   - a wallet with bonded coins but no savings day yet sees the chart with its note, a pure holder sees no chart.
 * The wallet's own markup, styles and chart code in headless Chromium at phone width. SHOTS=<dir> saves savings.png.
 * Run: node tests/test_savings_shows_its_apy_and_a_chart_without_a_button.mjs
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "interface.js"), "utf8"), html = readFileSync(join(ROOT, "static", "interface.html"), "utf8");
const cut = (s, a, b) => { const i = s.indexOf(a); return i < 0 ? "" : s.slice(i, s.indexOf(b, i + a.length)); };
const card = cut(html, '<div id="stakeCard"', '<div class="warnbox mt" data-i18n-html="stake.warn">');
const charts = cut(js, "function _barPath(", "\n/** headline amount");
const apy = cut(js, "let _apyAt = 0;", "\n/* EARNING PER DAY");
const save = cut(js, "let _saveAt = 0;", "\n// geometry is derived from the container width");
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };
check("the card, the APY and the chart code were found", card.length > 500 && apy.includes("async function estimateSavingsApy") && save.includes("function drawSavingsChart"));
check("there is no Estimate button anywhere in the wallet", !/btnApy|stake\.apyBtn|Tap Estimate/.test(html + js));
const tab = js.match(/else if \(name === "stake"\) \{[^\n]*/)?.[0] || "";
check("opening Savings computes the APY and draws the chart on its own", tab.includes("estimateSavingsApy()") && tab.includes("refreshSavingsChart()"), tab);
const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b));
if (!BROWSER) { console.log("SKIP  no Chromium"); process.exit(fails ? 1 : 0); }
const day = (i) => "2026-12-" + String(11 + i).padStart(2, "0");
const HIST = { series: [0, 3, 0, 5, 8, 2, 6].map((n, i) => ({ date: day(i), open: 0, bonded: n * 1e9, dividend: 0, total: n * 1e9 })), bonded: 24e9 };
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/static/interface.css"><script src="/static/i18n.js"></script></head><body>
${card}</div></div>
<script type="module">
const $ = (id) => document.getElementById(id); window.$ = $;
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";");
const i18 = (k, d, v) => (window.t ? window.t(k, d, v) : String(d).replace(/\\{(\\w+)\\}/g, (_, n) => (v && n in v ? v[n] : "")));
const num = (x) => Number(x) || 0, rawToNado = (r) => (Number(r) / 1e10).toFixed(4);
const P = { B_MIN: "100000000000", BASE_SUBSIDY: "1000000000" }, B_MIN_RAW = 100000000000n, BASE_SUBSIDY_RAW = 1000000000n;
const TREASURY_BPS = 1000, BONDED_DIVIDEND_BPS = 4000, EPOCH_LENGTH = 30, MINE_DAYS = 7;
let _mineData = null, _mineAt = 0;
const state = { wallet: { address: "ndoX" } };
window.calls = 0; window.hist = ${JSON.stringify(HIST)}; window.bonded = "500000000000";
async function rpcJSON(p) {
  calls++;
  if (p.startsWith("/mining_status")) return { ok: true, data: { total_bonded_shares: 40000, my_bonded_shares: 5, block_time: 7, epoch_length: 30, k_open: 9, open_registry_size: 100 } };
  if (p.startsWith("/get_latest_block")) return { ok: true, data: { block_number: 1000 } };
  if (p.startsWith("/get_block")) return { ok: true, data: { block_reward: "1000000000" } };
  if (p.startsWith("/get_account")) return { ok: true, data: { bonded: window.bonded } };
  if (p.startsWith("/mining_history")) return { ok: true, data: window.hist };
  return { ok: false };
}
${charts}
${apy}
${save}
$("stakeCard").classList.remove("hidden");
window.S = { estimateSavingsApy, refreshSavingsChart, reset: () => { _mineData = null; _apyAt = 0; _saveAt = 0; } };
window.ready = true;
</script></body></html>`;
const server = createServer((req, res) => {
  const u = req.url.split("?")[0];
  if (u.startsWith("/static/")) { const f = join(ROOT, u); if (existsSync(f)) { res.writeHead(200, { "content-type": u.endsWith(".css") ? "text/css" : "text/javascript" }); return res.end(readFileSync(f)); } }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(PAGE);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const PORT = 9447, PROFILE = "/tmp/cdp-savings-" + process.pid;
const chrome = spawn(BROWSER, ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, sid; const pend = new Map();
const send = (m, p, s = sid) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });
const evl = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
try {
  let v; for (let i = 0; i < 30 && !v; i++) { await sleep(500); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
  if (!v || typeof WebSocket === "undefined") { console.log("SKIP  no browser served CDP, or no WebSocket in this node"); throw "skip"; }
  ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
  sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined)).result.sessionId;
  await send("Runtime.enable", {}); await send("Page.enable", {});
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  for (let i = 0; i < 40; i++) { await sleep(150); if (await evl("window.ready === true").catch(() => false)) break; }
  const before = await evl(`$("apyResult").textContent`);
  check("before it is computed the card says it is estimating, never 'Tap Estimate'", /estimating/.test(before), before);
  const mid = await evl(`(async () => { await S.estimateSavingsApy(); await new Promise((r) => setTimeout(r, 150)); return { n: $("apyResult").querySelector(".apy-num")?.textContent, to: Number($("apyResult").querySelector(".apy-num")?.dataset.to) }; })()`);
  await sleep(1000);
  const end = await evl(`({ n: $("apyResult").querySelector(".apy-num").textContent, txt: $("apyResult").textContent })`);
  check("the APY is computed on its own and counts up into place", mid.to > 0 && Number(mid.n) < mid.to && Number(end.n) === Number(mid.to.toFixed(1)), JSON.stringify({ mid, end }));
  const c0 = await evl(`calls`); await evl(`S.estimateSavingsApy()`); const c1 = await evl(`calls`);
  check("...and is not recomputed within the minute (30 block reads each time)", c1 === c0, c0 + " -> " + c1);
  const ch = await evl(`(async () => { await S.refreshSavingsChart(); await new Promise((r) => setTimeout(r, 100));
    const bars = [...document.querySelectorAll("#saveChart .bar")];
    return { shown: !$("saveChartBox").classList.contains("hidden"), cols: document.querySelectorAll("#saveChart g.col").length, bars: bars.length,
      grow: bars.every((b) => b.classList.contains("grow") && getComputedStyle(b).animationName === "barGrow"),
      note: !$("saveChartNote").classList.contains("hidden"), label: $("saveChartBox").querySelector(".label").textContent }; })()`);
  check("a saver sees one column per day, a bar for each day the savings lane paid, growing in", ch.shown && ch.cols === 7 && ch.bars === 5 && ch.grow && !ch.note && ch.label === "Your savings, per day", JSON.stringify(ch));
  if (process.env.SHOTS) { await sleep(900); const s = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(process.env.SHOTS, "savings.png"), Buffer.from(s.result.data, "base64")); }
  const none = await evl(`(async () => { S.reset(); window.hist = { series: hist.series.map((r) => ({ ...r, bonded: 0, total: 0 })), bonded: 0 }; await S.refreshSavingsChart();
    return { shown: !$("saveChartBox").classList.contains("hidden"), note: !$("saveChartBox").querySelector("#saveChartNote").classList.contains("hidden"), bars: document.querySelectorAll("#saveChart .bar").length }; })()`);
  check("bonded coins with no savings day yet: the chart with its note, no bars", none.shown && none.note && none.bars === 0, JSON.stringify(none));
  const holder = await evl(`(async () => { S.reset(); window.bonded = "0"; await S.refreshSavingsChart(); return $("saveChartBox").classList.contains("hidden"); })()`);
  check("a pure holder (nothing bonded, nothing earned) is not shown an empty chart", holder === true);
} catch (e) { if (e !== "skip") { fails++; console.log("FAIL  harness: " + (e.message || e)); } }
finally { try { process.kill(-chrome.pid, "SIGKILL"); } catch {} server.close(); await sleep(300); rmSync(PROFILE, { recursive: true, force: true }); }
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
