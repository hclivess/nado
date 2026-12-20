/*
 * The DEX chart shows volume on a cross-chain market, and the depth view shows each side's sizes.
 * Operator 2026-12-20: "add display of volume to the chart and visualize sell bid and ask sides with their sizes".
 * A NADO / ETH chart was drawn from the book's price series alone, which carries no volume, so no bar ever drew; the depth
 * view drew only the running total, so fifty 1-NADO asks at one price looked like one 50-NADO ask.
 * Run: node tests/test_the_dex_chart_shows_volume_and_the_depth_shows_each_sides_sizes.mjs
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
ok(pts.every((p, i) => !i || pts[i - 1][0] <= p[0]), "the series stays in time order");
ok(/data = xFills\(String\(key\)\.slice\(2\), data\.map/.test(js), "renderChart folds the swaps into every cross-chain chart");
ok(/rows\.some\(\(c\) => c\[5\] > 0\)/.test(js) && /LT\("cVol"/.test(js), "the chart draws volume bars and the legend names the volume when a candle has any");

// 3. the depth view: one bar per price, as tall as the size there, a hover naming it, and each side's total
const el = { innerHTML: "", setAttribute() {} };
const RD = new Function("$", "esc", "LT", "fmtShort", "fmtPrice", "DW", "DH",
  cut("function renderBookDepth(", "\n}\n") + "\n}\n" + "return renderBookDepth;")(
  () => el, (s) => String(s), (_k, d, v) => d.replace("{c}", (v || {}).c || ""), (v) => String(+v.toFixed(6)), (v) => String(+v.toPrecision(6)), 600, 110);
const asks = Array.from({ length: 50 }, () => ({ px: 0.0001, size: 1 })).concat([0.00067, 0.0007].map((px) => ({ px, size: 50 })));
RD({ bids: [{ px: 0.00005, size: 5 }], asks, mid: 0.0001 }, "NADO");
const rects = el.innerHTML.match(/<rect /g) || [];
ok(rects.length === 4, `one bar per price: 1 bid level + 3 ask levels (got ${rects.length})`);
ok(el.innerHTML.includes("<title>50 NADO @ 0.0001</title>"), "fifty 1-NADO asks at one price read as one 50 NADO level on hover");
ok(/selling NADO 150<\/text>/.test(el.innerHTML) && /buying NADO 5 ←<\/text>/.test(el.innerHTML), "each side's label carries its total (150 offered, 5 wanted)");
RD({ bids: [], asks: [{ px: 1, size: 2 }], mid: 1 }, "NADO");
ok(/buying NADO ←<\/text>/.test(el.innerHTML), "an empty side shows no total, not a 0");

if (fails) { console.log(`${fails} FAILED`); process.exit(1); }
console.log("ALL PASS");
