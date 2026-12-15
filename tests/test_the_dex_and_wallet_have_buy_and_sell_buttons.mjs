/* The DEX and the wallet have Buy and Sell buttons (static/dex.js "BUY / SELL", static/dex.html, static/interface.html
 * #walBuy / #walSell). Operator 2026-12-13: "there are no buy/sell buttons anywhere and that's very unfamiliar to users".
 * The page's own functions (paintSwapSide, setSwapSide, setOtcSide, tradeSide) and markup, in headless Chromium:
 *   - the swap card opens on Buy: a Buy / Sell toggle whose selected side is TINTED (green / red text on a dark tint, the
 *     other grey — Launchy's panel, #232: "the red green buttons look so … simple") and ONE main action in the DEX's own
 *     colour naming the token ("Buy TOKEN" / "Sell TOKEN") — never a solid green or red block; one value (#dir) behind
 *     both, so the quote can never disagree with the label;
 *   - the market header's Buy / Sell open the trade form on that side, the amount focused; on the cross-chain market they
 *     set the order's side (Buy NADO / Sell NADO) and its button ("Post buy order" green, "Post sell order" red);
 *   - a book row is "Buy n NADO…" (green) on an order that sells NADO and "Sell n NADO…" (red) on one that buys it;
 *   - the SDK draws no second switch for the hidden side values (data-enhanced), and a ?side=buy link lands on Buy;
 *   - the wallet shows Buy NADO / Sell NADO under the balance, each opening the DEX's cross-chain market on that side.
 * Run: node tests/test_the_dex_and_wallet_have_buy_and_sell_buttons.mjs
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "dex.js"), "utf8"), html = readFileSync(join(ROOT, "static", "dex.html"), "utf8");
const wal = readFileSync(join(ROOT, "static", "interface.html"), "utf8");
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };
const cut = (s, a, b) => { const i = s.indexOf(a); return i < 0 ? "" : s.slice(i, s.indexOf(b, i + a.length)); };
const block = cut(js, "function paintSwapSide(", "\nfunction renderSwap()");
const wiring = cut(js, '  const ss = $("swapSide");', "\n  const fl = $(\"btnFlip\");");     // the page's own click wiring
const head = cut(html, '<span class="bs-head">', "</span>\n") + "</span>";
const swap = cut(html, '<div class="bs-tabs" id="swapSide"', '<div class="amtbox">');
const post = cut(html, '<div class="bs-tabs" id="otcSide"', "</select>") + "</select>";
const css = cut(html, "/* ===== THE TRADE PANEL, v3", "/* the stats under the chart");
check("the page's click wiring was found", /mktBuy/.test(wiring) && /otcSide/.test(wiring));
check("the market header's Buy / Sell are gone on a desktop and Launchy's sticky bottom bar on a phone",
  /\.bs-head\{display:none\}/.test(css) && /@media \(max-width:900px\)\{\s*\.bs-head\{display:flex;position:fixed;[^}]*bottom:0/.test(css));
check("the trade panel opens on its controls: title hidden, every amount box carries its token pill and its dollar value",
  /#swapCard>h2\{display:none\}/.test(css) && (cut(html, '<div class="card hidden" id="swapCard">', '<!-- the cross-chain order form').match(/class="tokpill"/g) || []).length === 2 && /id="payUsd"/.test(html) && /id="getUsd"/.test(html));
check("the cross-chain order form sits beside the chart (in the trade row), not moved out by the card ordering",
  html.indexOf('id="otcPostCard"') > html.indexOf('id="tradeRow"') && html.indexOf('id="otcPostCard"') < html.indexOf("<!-- /traderow -->")
  && !/orderCards\(\[[^\]]*"otcPostCard"/.test(js));
check("the market header carries its key figures, large, in both venues (Launchy's market cap / 24h / volume)",
  /id="mktFigs"/.test(html) && (js.match(/setFigs\(\[/g) || []).length === 2 && /usdOrNado/.test(js));
check("cross-chain opens on the deepest book until the person or a link picks a market (never an empty book first)",
  /if \(!xChosen && !wantMarket\)/.test(js) && (js.match(/xChosen = true/g) || []).length >= 4);
check("a missing wallet extension is a calm info box, not bold red", /rq\.className = "small mt " \+ \(has (\|\| ch === "eth" )?\? "dim" : "reqnote"\)/.test(js) && /\.reqnote\{/.test(html));
check("the side values are hidden and marked so the SDK draws no second switch",
  /<select id="dir"[^>]*class="hidden"[^>]*data-enhanced="1"/.test(html) && /<select id="otcKind"[^>]*class="hidden"[^>]*data-enhanced="1"/.test(html));
const row = cut(js, "// the taker's side in exchange words", "\n  if (od.st === 1 && !expired && isMaker)");
check("a book row says Buy n NADO… (green) on a sell order and Sell n NADO… (red) on a buy order",
  /sells\s*\?\s*`<button class="bs-row buy"[^`]*LT\("bBuyN", "Buy \{n\} NADO…"/.test(row) && /`<button class="bs-row sell"[^`]*LT\("bSellN", "Sell \{n\} NADO…"/.test(row) && !/bTake/.test(js), row.slice(0, 200));
check("a ?side=buy|sell link lands on that side", /q\.get\("side"\)/.test(cut(js, "function readUrl()", "\n}")) && /setOtcSide\(side === "buy" \? 2 : 1\)/.test(js));
const wb = /<a class="bs-btn buy" id="walBuy" href="https:\/\/dex\.nadochain\.com\/\?mode=cross&amp;side=buy"[^>]*data-i18n="wallet\.buyNado">Buy NADO<\/a>/.test(wal),
  ws_ = /<a class="bs-btn sell" id="walSell" href="https:\/\/dex\.nadochain\.com\/\?mode=cross&amp;side=sell"[^>]*data-i18n="wallet\.sellNado">Sell NADO<\/a>/.test(wal);
const walCard = cut(wal, '<div id="wallet" class="card hidden"', 'id="walPendNote"');
check("the wallet shows Buy NADO / Sell NADO under the balance, opening the DEX's cross-chain market on that side",
  wb && ws_ && walCard.indexOf("walBuy") > walCard.indexOf("walTotal"));

const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b));
if (!BROWSER) { console.log("SKIP  no Chromium"); process.exit(fails ? 1 : 0); }
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>
<div id="marketCard">${head}</div><div id="tradeRow"></div>
<div id="swapCard">${swap}<input id="swapAmt"><button class="primary" id="btnSwap">Buy</button></div>
<div id="otcBookCard"><div id="otcBook"></div></div>
<div id="otcPostCard">${post}<input id="otcNado" value="10"><input id="otcFAmt" value="0.0067"><select id="otcNet"><option value="eth" selected>ETH</option></select><div id="otcKindHint"></div><button class="primary" id="btnOtcPost">Post order</button></div>
<script>
const $ = (id) => document.getElementById(id);
const LT = (k, en, v) => String(en).replace(/\\{(\\w+)\\}/g, (_, n) => (v && n in v ? v[n] : ""));
let curMode = "swap", hints = 0, swaps = 0;
const kindHint = () => { hints++; };
const renderSwap = () => { swaps++; paintSwapSide($("dir").value, "MEME"); };
Element.prototype.scrollIntoView = function () { window.scrolledTo = this.id; };
// the order form's own context (#234): the button names the chosen side once an amount and the address are in, so the
// form here carries both — an empty form names what is missing instead (test_the_cross_chain_order_form_…)
const NETS = { eth: { coin: "ETH" } }, bookOf = () => ({}), xTrades = () => [], otcPrice = () => 0; let xsel = "eth";
${block}
otcAddrOk = true;
window.T = { paintSwapSide, setSwapSide, setOtcSide, tradeSide, mode: (m) => { curMode = m; } };
${wiring}
renderSwap(); setOtcSide($("otcKind").value);
window.ready = true;
</script></body></html>`;
const server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(PAGE); });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const PORT = 9425, PROFILE = "/tmp/cdp-buysell-" + process.pid;
const chrome = spawn(BROWSER, ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, sid; const pend = new Map();
const send = (m, p, s = sid) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });
const evl = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
const S = `(() => { const c = (b) => getComputedStyle(b).backgroundColor, fg = (b) => getComputedStyle(b).color;
  return { tabs: [...document.querySelectorAll("#swapSide button")].map((b) => b.textContent + (b.classList.contains("on") ? "*" : "")),
    onFg: fg(document.querySelector("#swapSide .on")), offFg: fg(document.querySelector("#swapSide button:not(.on)")), onBg: c(document.querySelector("#swapSide .on")),
    btn: $("btnSwap").textContent, btnBg: c($("btnSwap")), dir: $("dir").value, amt: $("swapAmt").value, focus: document.activeElement && document.activeElement.id,
    side: [...document.querySelectorAll("#otcSide button")].map((b) => b.textContent + (b.classList.contains("on") ? "*" : "")), kind: $("otcKind").value,
    post: $("btnOtcPost").textContent, postBg: c($("btnOtcPost")), to: window.scrolledTo }; })()`;
const SOLID = new Set(["rgb(22, 163, 74)", "rgb(220, 38, 38)", "rgb(74, 222, 128)", "rgb(248, 113, 113)"]);   // the solid blocks the panel must not use
const TINT_G = "rgb(74, 222, 128)", TINT_R = "rgb(248, 113, 113)";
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
  const a = await evl(S);
  check("the swap opens on Buy: a Buy / Sell toggle, Buy selected by a green TINT (text), the other grey",
    a.tabs.join() === "Buy*,Sell" && a.onFg === TINT_G && a.offFg !== TINT_G && a.offFg !== TINT_R && !SOLID.has(a.onBg) && a.dir === "n2t", JSON.stringify(a));
  check("...and ONE main action naming the token, never a solid green or red block", a.btn === "Buy MEME" && !SOLID.has(a.btnBg), JSON.stringify(a));
  check("...a new cross-chain order is on Sell NADO, its button Post sell order (no solid red)", a.side.join() === "Buy NADO,Sell NADO*" && a.kind === "1" && a.post === "Post sell order" && !SOLID.has(a.postBg), JSON.stringify(a));
  // the tabs fade their colours (0.15 s): read them once the fade is over
  const b = await evl(`(async () => { $("swapAmt").value = "5"; document.querySelector('#swapSide [data-dir="t2n"]').click(); await new Promise((r) => setTimeout(r, 400)); return ${S}; })()`);
  check("the Sell tab sells the token: Sell tinted red, the main action Sell MEME (never a solid red block), the old amount cleared",
    b.tabs.join() === "Buy,Sell*" && b.onFg === TINT_R && b.btn === "Sell MEME" && !SOLID.has(b.btnBg) && b.dir === "t2n" && b.amt === "", JSON.stringify(b));
  const c = await evl(`(async () => { $("mktBuy").click(); await new Promise((r) => setTimeout(r, 450)); return ${S}; })()`);
  check("the market header's Buy opens the swap on Buy, the amount ready to type", c.dir === "n2t" && c.btn === "Buy MEME" && c.to === "swapCard" && c.focus === "swapAmt", JSON.stringify(c));
  const d = await evl(`(async () => { T.mode("cross"); $("mktBuy").click(); await new Promise((r) => setTimeout(r, 450)); return ${S}; })()`);
  check("on a cross-chain market with an empty book, Buy sets a buy order and opens its form",
    d.side.join() === "Buy NADO*,Sell NADO" && d.kind === "2" && d.post === "Post buy order" && d.to === "otcPostCard" && d.focus === "otcNado", JSON.stringify(d));
  const e = await evl(`(async () => { $("otcBook").innerHTML = '<button class="bs-row sell">Sell 5 NADO…</button>'; $("mktSell").click(); await new Promise((r) => setTimeout(r, 450)); return ${S}; })()`);
  check("...and with a row to sell into, Sell goes to the book", e.kind === "1" && e.post === "Post sell order" && e.to === "otcBookCard", JSON.stringify(e));
} catch (err) { if (err === "skip") {} else fails++; if (err !== "skip") console.log("FAIL  harness: " + (err.message || err)); }
finally { try { process.kill(-chrome.pid, "SIGKILL"); } catch {} server.close(); await sleep(300); rmSync(PROFILE, { recursive: true, force: true }); }
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
