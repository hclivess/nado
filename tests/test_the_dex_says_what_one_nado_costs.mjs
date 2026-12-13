/* The DEX says what one NADO costs (static/dex.js "WHAT 1 NADO COSTS", static/dex.html #nadoPrice) — #226, a user on
 * Discord: "my brain looks at the DEX too and still can't figure out what NADO actually costs right now ... it would be
 * cool if the DEX showed the price per NADO and the USD equivalent". The page's own code (the block lifted from dex.js, its
 * styles from dex.html), the order books and trades stubbed, in headless Chromium:
 *   - NADO first: "1 NADO = x ETH ≈ $y", from the DEEPEST main-net market (by NADO on offer), its dollars = the coin's
 *     dollar price (the sampler's ref) ÷ NADO a coin;
 *   - it says what the figure is: the last trade, else the cheapest offer — and how thin: trades, NADO on offer;
 *   - the dollar figure names its sources and age; a stablecoin market is dollars already; no ref = no dollar figure;
 *   - ⇄ flips to "1 ETH = n NADO", remembered;
 *   - no market with anything on it: no card.
 * SHOTS=<dir> saves nado-price.png.
 * Run: node tests/test_the_dex_says_what_one_nado_costs.mjs
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "dex.js"), "utf8"), html = readFileSync(join(ROOT, "static", "dex.html"), "utf8");
const block = js.slice(js.indexOf("// ===== WHAT 1 NADO COSTS"), js.indexOf("// ---- the Markets tab: one table"));
const css = [...html.matchAll(/^\.nadoprice[^\n]*$/gm)].map((m) => m[0]).join("\n");
const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b));
if (!BROWSER) { console.log("SKIP  no Chromium"); process.exit(0); }
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>:root{--accent-rgb:0,173,147}body{background:#0b0f14;color:#e6edf3;font-family:sans-serif;padding:16px;width:420px}${css}</style></head>
<body><div class="nadoprice" id="nadoPrice" hidden></div><script>
const $ = (id) => document.getElementById(id), esc = (s) => String(s).replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";");
const group = (s) => String(s).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ",");
const LT = (k, en, v) => String(en).replace(/\\{(\\w+)\\|one:([^|]*)\\|other:([^}]*)\\}/g, (_, n, a, b) => (v[n] == 1 ? a : b)).replace(/\\{(\\w+)\\}/g, (_, n) => (v && n in v ? v[n] : ""));
// a stub market world: markets, books (NADO per coin; size in coin), settled trades
let W = {};
const xMarkets = () => W.markets || [];
const bookOf = (k) => { const b = (W.books || {})[k] || { bids: [], asks: [] }; const bb = b.bids[0] ? b.bids[0].px : 0, ba = b.asks[0] ? b.asks[0].px : 0; return { bids: b.bids, asks: b.asks, bb, ba, mid: bb && ba ? (bb + ba) / 2 : (bb || ba) }; };
const xTrades = (k) => (W.trades || {})[k] || [];
const otcPrice = (od) => od.px;
${block}
window.set = (w, ref) => { W = w; refUsd = ref; renderNadoPrice(); return $("nadoPrice").hidden ? null : $("nadoPrice").innerText; };
window.ready = true;
</script></body></html>`;
const server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(PAGE); });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const PORT = 9419, PROFILE = "/tmp/cdp-nadoprice-" + process.pid;
const chrome = spawn(BROWSER, ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, sid, fails = 0; const pend = new Map();
const send = (m, p, s = sid) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });
const evl = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };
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
  await evl(`localStorage.removeItem("nado_dex_npflip"); npFlip = false; true`);
  const REF = { usd: { ETH: 1500, BTC: 48000, SOL: 60 }, src: ["CoinGecko", "Coinbase"], at: Math.floor(Date.now() / 1000) - 120 };
  // the measured live state: an ETH book of asks at 1492.54 NADO an ETH (0.00067 ETH a NADO), three trades; an empty BTC book
  const live = { markets: [{ key: "eth", coin: "ETH" }, { key: "btc", coin: "BTC" }],
    books: { eth: { bids: [], asks: [{ px: 1492.54, size: 0.268 }] }, btc: { bids: [], asks: [] } },
    trades: { eth: [{ px: 1492.54 }, { px: 1500 }, { px: 1480 }] } };
  const a = await evl(`set(${JSON.stringify(live)}, ${JSON.stringify(REF)})`);
  check("NADO first, from the deepest market: 1 NADO = 0.00067 ETH ≈ $1.00", /1 NADO = 0\.00067 ETH/.test(a) && /≈ \$1\.00/.test(a), a);
  check("...it says what the figure is and how thin it is: the last trade, 3 trades, NADO on offer", /last trade · 3 trades · 400 NADO on offer · ETH market/.test(a), a);
  check("...and the dollar figure names its sources and age", /ETH ≈ \$1,500\.00 on CoinGecko, Coinbase, 2 min ago/.test(a), a);
  const noTrade = await evl(`set(${JSON.stringify({ ...live, trades: {} })}, ${JSON.stringify(REF)})`);
  check("no trade yet: the cheapest offer, said as such (never a mid of a one-sided book)", /no trade yet — cheapest offer · 0 trades/.test(noTrade), noTrade);
  const deeper = { markets: [{ key: "eth", coin: "ETH" }, { key: "sol", coin: "SOL" }],
    books: { eth: live.books.eth, sol: { bids: [{ px: 25, size: 100 }], asks: [{ px: 26, size: 100 }] } }, trades: {} };
  const b = await evl(`set(${JSON.stringify(deeper)}, ${JSON.stringify(REF)})`);
  check("the deepest market wins (SOL with 5,100 NADO on offer over ETH with 400)", /SOL/.test(b) && /5,100 NADO on offer/.test(b), b);
  const stable = await evl(`set(${JSON.stringify({ markets: [{ key: "u", coin: "USDC" }], books: { u: { bids: [], asks: [{ px: 2, size: 50 }] } }, trades: {} })}, null)`);
  check("a stablecoin market is dollars already, with no exchange label needed", /1 NADO = 0\.5 USDC/.test(stable) && /≈ \$0\.5/.test(stable) && !/min ago/.test(stable), stable);
  const noref = await evl(`set(${JSON.stringify(live)}, null)`);
  check("no dollar reference: no dollar figure (never a made-up one)", !/\$/.test(noref) && /1 NADO = 0\.00067 ETH/.test(noref), noref);
  if (process.env.SHOTS) { await evl(`set(${JSON.stringify(live)}, ${JSON.stringify(REF)})`); const s = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 460, height: 150, scale: 2 } }); writeFileSync(join(process.env.SHOTS, "nado-price.png"), Buffer.from(s.result.data, "base64")); }
  const flipped = await evl(`(() => { set(${JSON.stringify(live)}, ${JSON.stringify(REF)}); $("npFlip").click(); return { t: $("nadoPrice").innerText, kept: localStorage.getItem("nado_dex_npflip") }; })()`);
  check("⇄ flips it to 1 ETH = n NADO (and remembers)", /1 ETH = 1,493 NADO/.test(flipped.t) && /≈ \$1,500\.00/.test(flipped.t) && flipped.kept === "1", JSON.stringify(flipped));
  await evl(`$("npFlip").click(); true`);
  const none = await evl(`set(${JSON.stringify({ markets: [{ key: "btc", coin: "BTC" }], books: { btc: { bids: [], asks: [] } }, trades: {} })}, ${JSON.stringify(REF)})`);
  check("no market with anything on it: no card", none === null, String(none));
} catch (e) { if (e === "skip") {} else fails++; if (e !== "skip") console.log("FAIL  harness: " + (e.message || e)); }
finally { try { process.kill(-chrome.pid, "SIGKILL"); } catch {} server.close(); await sleep(300); rmSync(PROFILE, { recursive: true, force: true }); }
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
