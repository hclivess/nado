/*
 * The explorer's daily charts of small amounts scale to their values (operator 2026-12-15: "fees burned per day in the
 * explorer seems to have no scaling - it is a flat line because too low"). dailyTrendChart floors its axis at 1, which a
 * COUNT chart needs (a day of zeros stays a day of zeros); the fee chart measures ~0.0003 NADO a day and the long-term
 * price ~0.0007 coin a NADO, so under that floor every column was 0.03 % tall. Pinned, on the page's own function:
 *   - a chart of amounts passes floor: 0 and its tallest day fills the plot; the axis names that day's value;
 *   - a count chart keeps the floor of 1 (zeros draw no column, and 0..1 is its axis);
 *   - the fee and long-term price charts pass floor: 0.
 * Run: node tests/test_the_daily_charts_of_small_amounts_scale_to_their_values.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "static", "interface.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i); if (i < 0 || j < 0) throw new Error("slice " + a); return js.slice(i, j); };

let svg;
const env = { _svgClear: () => (svg = { kids: [], appendChild(c) { this.kids.push(c); } }),
  _mk: (tag, at, text) => ({ tag, at, text, appendChild() {} }), i18: (k, d) => d,
  _CMUT: "#m", _CGRID: "#g", _CGOLD: "#o" };
const chart = new Function(...Object.keys(env), cut("function dailyTrendChart(", "function hbarChart(") + "return dailyTrendChart;")(...Object.values(env));
const PLOT = 120 - 16 - 8;
const cols = () => svg.kids.filter((k) => k.tag === "rect" && k.at.fill === "#fee").map((k) => k.at.height);
const axis = () => svg.kids.filter((k) => k.tag === "text" && k.at["text-anchor"] === "end").map((k) => k.text);

// the relay's measured days (2026-12-11..14, raw / 1e10): 0.0003875, 0.0004015, 0.0004402, 0.0003616 NADO
const fees = [0.0003875010, 0.0004015003, 0.0004402005, 0.0003616001];
const dates = ["2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14"];
chart("f", dates, [{ values: fees, color: "#fee" }], { fmt: (v) => v.toPrecision(2), floor: 0 });
const h = cols();
ok(Math.abs(Math.max(...h) - PLOT) < 1e-6 && Math.min(...h) > PLOT * 0.8, `fees: the tallest day fills the plot, the others in proportion (${h.map((x) => x.toFixed(1))} of ${PLOT})`);
ok(axis().includes("0.00044"), `fees: the axis tops out at the tallest day (${axis()})`);
chart("f", dates, [{ values: fees, color: "#fee" }], { fmt: (v) => v.toPrecision(2) });
ok(Math.max(...cols()) < 0.05, "without floor: 0 the same days are a flat line (the reported defect, kept as the default for counts)");
chart("c", dates, [{ values: [0, 0, 0, 0], color: "#fee" }], {});
ok(cols().length === 0 && axis().includes("1"), "a count chart of zeros draws no column on a 0..1 axis");

ok(/dailyTrendChart\("chartFeesDay", [^\n]*floor: 0 \}\)/.test(js), "the fee chart scales to its values");
ok(/dailyTrendChart\("chartPriceLT", [^\n]*floor: 0 \}\)/.test(js), "the long-term price chart (coin per NADO) scales to its values");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
