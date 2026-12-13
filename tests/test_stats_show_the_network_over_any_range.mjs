/* Stats show the network over any range (static/interface.js "OVER TIME", #227 "Long-term stats"). The wallet's own code
 * (statsDays, wireStatsRange, _ltSub, renderLongTerm) and the Stats markup, in headless Chromium, the relay stubbed:
 *   - one range for every daily chart — 30 days, 90 days, a year, all 400 kept — asked of /daily_stats and
 *     /rollback_stats, remembered on this device, the pressed button shown;
 *   - the long-term charts draw the sampler's levels (supply in NADO, wallets, identities) over the range, a day not yet
 *     measured as empty (null, never 0), with "now … · ±x% over the range";
 *   - the price of 1 NADO is the DEX's deepest MAIN-NET cross-chain market's daily close, in its coin (a test net is
 *     never picked), and a relay without history says so.
 * Run: node tests/test_stats_show_the_network_over_any_range.mjs
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "interface.js"), "utf8"), html = readFileSync(join(ROOT, "static", "interface.html"), "utf8");
const block = js.slice(js.indexOf("\nconst STATS_RANGES"), js.indexOf("\n// DAILY NETWORK TELEMETRY panels"));
const markup = html.slice(html.indexOf('<div class="settings-sect" data-i18n="stats.overTime"'), html.indexOf('<div class="mt"><div class="label" data-i18n="stats.rollbacksR"'));
const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b));
if (!BROWSER) { console.log("SKIP  no Chromium"); process.exit(0); }
const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body>${markup}<script>
const $ = (id) => document.getElementById(id), state = {}, relayBase = () => "";
const i18 = (k, d, v) => String(d).replace(/\\{(\\w+)\\}/g, (_, n) => (v && n in v ? v[n] : ""));
const _nadoNum = (raw) => Number(BigInt(raw) / 10000000000n);
const _CACC = "a", _CGOLD = "g", _CGRN = "n", _CPUR = "p";
window.charts = {}; window.asked = [];
const dailyTrendChart = (id, dates, series, opts) => { window.charts[id] = { dates, values: series[0].values }; };
let renderStatsCalls = 0; const renderStats = async () => { renderStatsCalls++; };
let HIST = null;
window.fetch = async (u) => { window.asked.push(u); return { json: async () => (/history\\.json/.test(u) ? HIST : {}) }; };
${block}
window.T = { statsDays, wireStatsRange, renderLongTerm, setHist: (h) => { HIST = h; _histDoc = null; }, calls: () => renderStatsCalls };
window.ready = true;
</script></body></html>`;
const server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(PAGE); });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const PORT = 9421, PROFILE = "/tmp/cdp-ltstats-" + process.pid;
const chrome = spawn(BROWSER, ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, sid, fails = 0; const pend = new Map();
const send = (m, p, s = sid) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });
const evl = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };
try {
  let v; for (let i = 0; i < 30 && !v; i++) { await sleep(500); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
  if (!v || typeof WebSocket === "undefined") { console.log("SKIP  no browser served CDP, or no WebSocket in this node (a CI runner without a working Chromium)"); throw "skip"; }
  ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
  sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined)).result.sessionId;
  await send("Runtime.enable", {}); await send("Page.enable", {});
  await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  for (let i = 0; i < 40; i++) { await sleep(150); if (await evl("window.ready === true").catch(() => false)) break; }
  await evl(`localStorage.removeItem("nado_stats_days"); true`);
  const r0 = await evl(`(() => { T.wireStatsRange(); return { d: T.statsDays(), pressed: [...document.querySelectorAll("#statsRange button")].map((b) => b.dataset.days + ":" + b.getAttribute("aria-pressed")) }; })()`);
  check("30 days by default, its button pressed", r0.d === 30 && r0.pressed.join() === "30:true,90:false,365:false,400:false", JSON.stringify(r0));
  const r1 = await evl(`(() => { document.querySelector('#statsRange [data-days="365"]').click(); return { d: T.statsDays(), kept: localStorage.getItem("nado_stats_days"), calls: T.calls(),
    pressed: document.querySelector('#statsRange [aria-pressed="true"]').dataset.days }; })()`);
  check("a range click re-draws every daily chart over a year, and is remembered", r1.d === 365 && r1.kept === "365" && r1.calls === 1 && r1.pressed === "365", JSON.stringify(r1));
  const daily = js.slice(js.indexOf("async function renderDailyStats()"), js.indexOf("async function renderDailyStats()") + 400);
  check("the daily charts and the reorg charts ask the relay for that range", /daily_stats\?days=" \+ statsDays\(\)/.test(daily)
    && (js.match(/rollback_stats\?days=" \+ statsDays\(\)/g) || []).length === 2 && !/rollback_stats\?days=30/.test(js));
  // levels over four days: two not yet measured, then supply 1,000 -> 1,100 NADO, wallets 10 -> 12, identities 5 -> 4
  const rows = [{ date: "2026-12-10" }, { date: "2026-12-11" }, { date: "2026-12-12", supply: String(1000n * 10n ** 10n), accounts: 10, identities: 5 },
                { date: "2026-12-13", supply: String(1100n * 10n ** 10n), accounts: 12, identities: 4 }];
  const hist = { tf: 3600, pools: {
    "x:eth": [[Date.UTC(2026, 11, 12, 10) / 1000, 1500, 1500, 1500, 1500, 10], [Date.UTC(2026, 11, 12, 20) / 1000, 1490, 1490, 1490, 1492.5, 5],
              [Date.UTC(2026, 11, 13, 9) / 1000, 1480, 1480, 1480, 1480, 3]],
    "x:eth-sepolia": [[Date.UTC(2026, 11, 13, 9) / 1000, 2, 2, 2, 2, 999]], "pool1": [[Date.UTC(2026, 11, 13, 9) / 1000, 7, 7, 7, 7, 50]] } };
  const lt = await evl(`(async () => { T.setHist(${JSON.stringify(hist)}); await T.renderLongTerm(${JSON.stringify(rows.map((r) => ({ supply: null, accounts: null, identities: null, ...r })))});
    return { charts, subs: ["supplyLTSub", "walletsLTSub", "idsLTSub", "priceLTSub"].map((i) => $(i).textContent) }; })()`);
  check("supply draws in NADO, unmeasured days empty (null, never 0)", JSON.stringify(lt.charts.chartSupplyLT.values) === "[null,null,1000,1100]", JSON.stringify(lt.charts.chartSupplyLT));
  check("...wallets and identities likewise", JSON.stringify(lt.charts.chartWalletsLT.values) === "[null,null,10,12]" && JSON.stringify(lt.charts.chartIdsLT.values) === "[null,null,5,4]");
  check("...each with its level now and its change over the range", /now 1\.1k NADO · \+10\.0%/.test(lt.subs[0]) && /now 12 · \+20\.0%/.test(lt.subs[1]) && /now 4 · -20\.0%/.test(lt.subs[2]), JSON.stringify(lt.subs));
  const p = lt.charts.chartPriceLT.values;
  check("the price is 1 NADO in the main-net market's coin, each day's last close (a test net never picked)",
    p[0] === null && p[1] === null && Math.abs(p[2] - 1 / 1492.5) < 1e-12 && Math.abs(p[3] - 1 / 1480) < 1e-12 && / ETH/.test(lt.subs[3]), JSON.stringify({ p, s: lt.subs[3] }));
  const nohist = await evl(`(async () => { T.setHist({ pools: {} }); await T.renderLongTerm(${JSON.stringify(rows)}); return { s: $("priceLTSub").textContent, sub: $("supplyLTSub").textContent }; })()`);
  check("a relay with no DEX history says so", /no DEX trade history/.test(nohist.s), JSON.stringify(nohist));
  const empty = await evl(`(async () => { await T.renderLongTerm([{ date: "2026-12-13", supply: null, accounts: null, identities: null }]); return $("walletsLTSub").textContent; })()`);
  check("a series never measured says it fills from today, not '0'", /measured from today on/.test(empty), empty);
} catch (e) { if (e === "skip") {} else fails++; if (e !== "skip") console.log("FAIL  harness: " + (e.message || e)); }
finally { try { process.kill(-chrome.pid, "SIGKILL"); } catch {} server.close(); await sleep(300); rmSync(PROFILE, { recursive: true, force: true }); }
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
