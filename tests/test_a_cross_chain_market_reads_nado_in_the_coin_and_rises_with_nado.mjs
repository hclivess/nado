/*
 * A cross-chain market reads NADO / ETH — the coin per 1 NADO — so NADO gaining value draws a RISING chart.
 * 2026-12-20, a tester: "it should be NADO/ETH not ETH/NADO because now when the NADO price is rising, on the chart it
 * looks like it's dropping". The book keeps the contract's ratio (NADO per coin, otcPrice); every figure a person reads
 * goes through xpx: the pair, the header price, the 24 h change, best bid/ask, the chart, the depth, the trades, the open
 * book's rows and the board row.
 * Run: node tests/test_a_cross_chain_market_reads_nado_in_the_coin_and_rises_with_nado.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "static", "dex.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error("slice " + a); return js.slice(i, j); };

// 1. the arithmetic: NADO gets dearer (fewer NADO buy 1 ETH) -> the quote and the 24 h change go UP
let series = [];
const stats24 = (_k, now) => { const pts = series.map((x) => x[1]); return pts.length ? { first: pts[0], hi: Math.max(...pts, now), lo: Math.min(...pts, now) } : null; };
const X = new Function("stats24", cut("const xpx = ", "// ---- the cross-chain market's trades") + "return { xpx, xStats24 };")(stats24);
ok(X.xpx(10000) === 0.0001 && X.xpx(0) === 0, "10,000 NADO per ETH reads 0.0001 ETH per NADO; no price reads 0, never Infinity");
series = [[0, 10000], [1, 8000]];
let s = X.xStats24("x:eth", 5000);
ok(s.pct > 99 && s.pct < 101, `NADO going from 10,000 to 5,000 per ETH is +100 % on the NADO / ETH market (got ${s.pct.toFixed(2)} %)`);
ok(Math.abs(s.hi - 1 / 5000) < 1e-12 && Math.abs(s.lo - 1 / 10000) < 1e-12, "the 24 h high is the dearest NADO, the low the cheapest");
series = [[0, 5000]];
ok(X.xStats24("x:eth", 10000).pct < 0, "NADO getting cheaper reads as a fall");

// 2. every place a person reads a cross-chain price goes through xpx
const xm = cut("function renderXMarket(", "// the order book as cumulative depth");
ok(/\$\("mktPair"\)\.textContent = `NADO \/ \$\{net\.coin\}`/.test(xm), "the market header names the pair NADO / ETH");
ok(/fmtPrice\(xpx\(b\.mid\)\) \+ " " \+ net\.coin/.test(xm), "the header price is the coin per 1 NADO, with its unit");
ok(/xStats24\(XKEY\(xsel\), b\.mid\)/.test(xm) && !/[^x]stats24\(XKEY\(xsel\)/.test(xm), "the header's 24 h change is the NADO / coin change");
ok(/option value=[^\n]*>NADO \/ \$\{esc\(m\.coin\)\}/.test(xm), "the market picker lists NADO / ETH");
ok(/renderBookDepth\(xb, "NADO"/.test(xm), "the depth chart is drawn in coin per NADO");
ok(/if \(String\(key\)\.startsWith\("x:"\)\) data = xFills\(String\(key\)\.slice\(2\), data\.map\(\(\[t, v\]\) => \[t, xpx\(v\)\]\)\)/.test(cut("function renderChart(", "// --- depth"))
   && /\[now - [^\]]*, xpx\(otcPrice\(od\)\)/.test(cut("function xFills(", "\n}\n")),
  "the price chart of a cross-chain market plots coin per NADO, its settled swaps (volume) too");
ok(/fmtPrice\(xpx\(otcPrice\(od\)\)\)/.test(cut("function renderXTrades(", "function renderXMarket(")), "the trades table prices each swap in coin per NADO");
ok(/fmtPrice\(xpx\(px\)\)/.test(cut("function otcBookRow(", "function otcBookHtml(")), "the open book's rows price in coin per NADO");
const rows = cut("for (const m of xMarkets(\"main\").concat(xMarkets(\"test\"))) {", "return rows;");
ok(/name: `NADO \/ \$\{m\.coin\}`/.test(rows) && /price: xpx\(b\.mid\)/.test(rows) && /xStats24\(/.test(rows), "the board row reads NADO / ETH with its price and change flipped");
ok(/if \(r\.unit\) return/.test(cut("const pxCell = ", "const moneyCell")), "the board's price cell gives a cross-chain row its coin unit, not NADO");

// 3. the new header label is in every language
const tab = JSON.parse(readFileSync(join(root, "static", "i18n_games", "dex.json"), "utf8"));
for (const [lang, t] of Object.entries(tab)) ok(/\{c\}/.test(t["dex.mtPriceIn"] || ""), `${lang}: "Price ({c})" is translated and keeps {c}`);
console.log(fails ? `\n${fails} FAIL` : "\nall ok");
process.exit(fails ? 1 : 0);
