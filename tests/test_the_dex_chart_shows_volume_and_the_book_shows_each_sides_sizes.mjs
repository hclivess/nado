/*
 * The DEX chart shows volume on a cross-chain market, and the order book shows each side with its sizes.
 * Operator 2026-12-20: "add display of volume to the chart and visualize sell bid and ask sides with their sizes".
 * A NADO / ETH chart was drawn from the book's price series alone, which carries no volume, so no bar ever drew; the book's
 * rows gave sizes only as numbers, side by side with nothing to compare them by eye.
 * Run: node tests/test_the_dex_chart_shows_volume_and_the_book_shows_each_sides_sizes.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "static", "dex.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error("slice " + a); return js.slice(i, j); };

// 1. a trade point carries its NADO into its candle as volume, and counts as a buy or a sell
const SC = new Function(cut("const XTF = ", "function renderChart(") + "; return seriesCandles;")();
const T = 1_800_000_000_000;
const cs = SC([[T, 0.0005], [T + 1000, 0.0006, 50, true], [T + 2000, 0.0004, 10, false], [T + 3600_000, 0.0005]]);
const vol = cs.reduce((a, c) => a + c[5], 0), buys = cs.reduce((a, c) => a + c[6], 0), sells = cs.reduce((a, c) => a + c[7], 0);
ok(vol === 60 && buys === 1 && sells === 1, `two trades of 50 and 10 NADO: volume 60, one buy, one sell (got ${vol}, ${buys}, ${sells})`);
ok(cs[0][2] === 0.0006 && cs[0][3] === 0.0004, "a trade's price is part of its candle's high and low");
ok(SC([[T, 1], [T + 3600_000, 2]]).every((c) => c[5] === 0 && c[6] === 0 && c[7] === 0), "a plain price series still has no volume");

// 2. xFills folds this market's SETTLED swaps into the series, at their fill, inside the drawn range only
const now = Date.now();
const orders = [
  { st: 3, fillh: 990, mk: "eth", kind: 1, namtRaw: 50n * 10n ** 10n, wamt: "0.005", px: 10000 },    // settled ask, 60 s ago: a buy
  { st: 3, fillh: 995, mk: "eth", kind: 2, namtRaw: 10n * 10n ** 10n, wamt: "0.001", px: 10000 },    // settled bid: a sell
  { st: 1, fillh: 0, mk: "eth", kind: 1, namtRaw: 10n ** 10n, wamt: "0.0001", px: 10000 },           // open: not a trade
  { st: 3, fillh: 996, mk: "btc", kind: 1, namtRaw: 10n ** 10n, wamt: "0.0001", px: 10000 },         // another market
  { st: 3, fillh: 10, mk: "eth", kind: 1, namtRaw: 10n ** 10n, wamt: "0.0001", px: 10000 },          // before the range
];
const XF = new Function("otcOrders", "dapp", "mktKeyOf", "xpx", "otcPrice", "OTC_ASK", "OTC_INTRA",
  cut("function xFills(", "// the order book as cumulative depth") + "return xFills;")(
  () => orders, { cursor: 1000 }, (od) => od.mk, (n) => (n > 0 ? 1 / n : 0), (od) => od.px, 1, 3);
const pts = XF("eth", [[now - 3600_000, 0.0001], [now - 1000, 0.0001]]);
const tr = pts.filter((p) => p[2] > 0);
ok(tr.length === 2 && tr.map((p) => p[2]).sort((a, b) => a - b).join() === "10,50", `the two settled ETH swaps in range become volume points (got ${JSON.stringify(tr)})`);
ok(tr.every((p) => p[1] === 0.0001), "a trade's price is read NADO / coin (xpx), like every other point");
ok(tr.find((p) => p[2] === 50)[3] === true && tr.find((p) => p[2] === 10)[3] === false, "a taken ask is a buy of NADO, a taken bid a sell");
ok(XF("eth", [], true).length === 3 && XF("eth", []).length === 0 && /xFills\(String\(key\)\.slice\(2\), data, true\)/.test(js),
  "a book that never moved draws every swap settled in it, not an empty chart above its own trades (#258)");
ok(pts.every((p, i) => !i || pts[i - 1][0] <= p[0]), "the series stays in time order");
ok(/data = xFills\(String\(key\)\.slice\(2\), data\.map/.test(js), "renderChart folds the swaps into every cross-chain chart");
ok(/rows\.some\(\(c\) => c\[5\] > 0\)/.test(js) && /LT\("cVol"/.test(js), "the chart draws volume bars and the legend names the volume when a candle has any");

// 3. the order book: each row a bar as wide as its NADO against the book's largest, coloured by side, and each side's
// total in its title (the depth curve stays hidden by design: "#marketCard .depthwrap ... display:none")
const OB = new Function("dapp", "OTC_ASK", "otcLeft", "otcPrice", "rawToNado", "otcRem", "esc", "LT", "fmtPrice", "xpx", "otcPartF",
  "blocksToTime", "otcRow", "coinOf", "otcNice",
  cut("function otcBookRow(", "\n}\n") + "\n}\n" + cut("function otcBookHtml(", "\n}\n") + "\n}\nreturn otcBookHtml;")(
  { me: "me" }, 1, () => 100, (od) => od.px, (r) => String(Number(r) / 1e10), (od) => od.rem, (x) => String(x),
  (_k, d, v) => d.replace("{c}", (v || {}).c || ""), (v) => String(v), (n) => 1 / n, () => "x", () => "1h", () => "", () => "ETH",
  (v) => String(+v.toFixed(6)));
const R = (n) => BigInt(n) * 10n ** 10n;
const book = Array.from({ length: 50 }, (_, i) => ({ o: i, kind: 1, px: 10000, rem: R(1), maker: "mm" }))
  .concat([{ o: 90, kind: 1, px: 1492, rem: R(50), maker: "mm" }, { o: 91, kind: 2, px: 20000, rem: R(25), maker: "x" }]);
const html = OB(book);
const szs = [...html.matchAll(/bk-row (bk-[sb])"><summary style="--sz:(\d+)%"/g)].map((m) => [m[1], +m[2]]);
ok(szs.length === 52, `every row carries its size (got ${szs.length})`);
ok(szs.filter(([c, z]) => c === "bk-s" && z === 2).length === 50 && szs.some(([c, z]) => c === "bk-s" && z === 100)
   && szs.some(([c, z]) => c === "bk-b" && z === 50), "a 1-NADO row is 2 % of the 50-NADO row, a 25-NADO bid 50 %; sides by class");
ok(html.includes("Sell orders <span class=\"dim\">51 · 100 NADO</span>") && html.includes("Buy orders <span class=\"dim\">1 · 25 NADO</span>"),
  "each side's title says how many orders and how much NADO it holds");
const css = readFileSync(join(root, "static", "dex.html"), "utf8");
ok(/#otcBook \.bk-row>summary::before\{[^}]*width:var\(--sz/.test(css) && /#otcBook \.bk-row>summary::before\{[^}]*background:var\(--dn/.test(css)
   && /\.bk-row\.bk-b>summary::before\{background:var\(--up/.test(css),
  "the page draws the bar from --sz: a sell order's red, a buy order's green (2026-12-21: the sell wall was green)");
// operator 2026-12-21: the size bar fills from the left (the row's start), never from the right
ok(/#otcBook \.bk-row>summary::before\{[^}]*inset-inline-start:0/.test(css) && !/#otcBook \.bk-row>summary::before\{[^}]*inset-inline-end/.test(css),
   "each row's size bar grows from the left, the side its price is on");
ok(/<span class="bk-px \$\{sells \? "dn" : "up"\}">/.test(js), "a sell order's price is red, a buy order's green, the same side as its bar");
ok(/\[LT\("stBuyOrders", "Buy orders"\), String\(b\.asks\.length\)\]/.test(js) && /\[LT\("stSellOrders", "Sell orders"\), String\(b\.bids\.length\)\]/.test(js),
  "the stats count orders selling NADO as sell orders on NADO / coin (the flip's sides)");

if (fails) { console.log(`${fails} FAILED`); process.exit(1); }
console.log("ALL PASS");
