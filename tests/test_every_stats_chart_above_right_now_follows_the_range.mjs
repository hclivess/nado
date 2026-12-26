/*
 * Every Stats chart above "Right now" follows the range (#243 — the operator, 2026-12-15: "why the fuck is this separate and
 * not subject to configurable timeframe... take a look at the stats overall and make sure it is unified and nice to work
 * with"). The block interval, block reward and transactions-per-block charts were the last 16 blocks, fetched one by one on
 * every refresh, and ignored the range. Pinned:
 *   - the range buttons come first, then Blocks and transactions / Network size / Consensus health — every time chart —
 *     and the point-in-time charts (balances, devices, map, nodes) sit under "Right now", after them;
 *   - the three block charts are daily series from /daily_stats on the range (renderBlockDays), and the page fetches no
 *     block by number for them;
 *   - a day's interval is its span over the blocks it covers; a past day without a span is 86400 / blocks only when the
 *     sampler ran the day before (its first day began mid-day); today without a span, and an unmeasured day, are null;
 *   - the longest gap is a mark; rewards draw in NADO, null before they were recorded; transactions per block is txs / blocks;
 *   - no caption says "30 days" or "this month" — the window is the range.
 * Run: node tests/test_every_stats_chart_above_right_now_follows_the_range.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "static", "interface.js"), "utf8"), html = readFileSync(join(root, "static", "interface.html"), "utf8");
const en = JSON.parse(readFileSync(join(root, "static", "i18n", "stats.json"), "utf8")).en;
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const at = (s) => html.indexOf(s);

// 1. the layout: range first, the time charts, then "Right now"
const order = ['id="statsRange"', 'data-i18n="stats.secBlocks"', 'id="chartBlockTime"', 'id="chartReward"', 'id="chartTxCount"', 'id="chartFeesDay"',
  'data-i18n="stats.secSize"', 'id="chartSupplyLT"', 'id="chartDiskLT"', 'data-i18n="stats.secHealth"', 'id="chartRollbacks"', 'id="chartAgreeDay"',
  'data-i18n="stats.secNow"', 'id="chartWealth"', 'id="chartDevices"', 'id="chartGeo"', 'id="nodesTable"'];
const pos = order.map(at);
ok(pos.every((p, i) => p > 0 && (i === 0 || p > pos[i - 1])), `range first, then every time chart, then "Right now" ${order.filter((_, i) => pos[i] < 0 || (i && pos[i] < pos[i - 1]))}`);
const timeIds = [...html.slice(at('id="statsRange"'), at('data-i18n="stats.secNow"')).matchAll(/<svg id="(chart\w+)"/g)].map((m) => m[1]);
const drawn = timeIds.filter((id) => new RegExp(`dailyTrendChart\\("${id}"`).test(js));
ok(timeIds.length >= 16 && drawn.length === timeIds.length, `every chart above "Right now" is a daily chart on the range (${drawn.length}/${timeIds.length})`);
ok(!/stats\.note"/.test(html) && !/most recent blocks/.test(html), "the note no longer says the time series cover the most recent blocks");

// 2. the block charts: daily, from the sampler, no per-block fetch
const rs = js.slice(js.indexOf("async function renderStats()"), js.indexOf("hbarChart(\"chartWealth\""));
ok(!/get_block\?number=/.test(rs) && !/barChart\("chart(BlockTime|Reward|TxCount)"/.test(js), "renderStats fetches no block by number and draws no recent-block bars");
ok(/renderLongTerm\(rows\)\.catch\(\(\) => \{\}\);\n  renderBlockDays\(rows\);/.test(js), "renderBlockDays draws from the same /daily_stats rows as every daily chart");

const charts = {}, subs = {};
const env = { $: (id) => (subs[id] = subs[id] || { textContent: "" }), _CACC: "a", _CGOLD: "g", _CMUT: "m", _CPUR: "p",
  i18: (k, d, v) => String(en[k] || d).replace(/\{(\w+)\|[^}]*\}/g, (_, n) => (v && v[n] === 1 ? "block" : "blocks")).replace(/\{(\w+)\}/g, (_, n) => (v && n in v ? v[n] : "")),
  _nadoNum: (raw) => Number(BigInt(raw)) / 1e10, dailyTrendChart: (id, dates, series, opts) => { charts[id] = { dates, values: series[0].values, marks: opts && opts.marks && opts.marks.values, opts }; } };
const fn = js.slice(js.indexOf("function renderBlockDays(rows)"), js.indexOf("function _sizeFmt("));
const renderBlockDays = new Function(...Object.keys(env), fn + "return renderBlockDays;")(...Object.values(env));
const R = 192300000;
renderBlockDays([
  { date: "d1", blocks: null, txs: null },                                                     // not measured
  { date: "d2", blocks: 11137, txs: 7000 },                                                    // the sampler's first day: began mid-day
  { date: "d3", blocks: 13950, txs: 8991 },                                                    // a whole day, before the span shipped
  { date: "d4", blocks: 5171, txs: 3322, rewards: String(3000 * R), span_blocks: 3000, ts_first: 1000, ts_last: 1000 + 2999 * 6, gap_max: 41 },
]);
const iv = charts.chartBlockTime.values;
ok(iv[0] === null && iv[1] === null, "an unmeasured day and the sampler's first (part) day draw no interval");
ok(Math.abs(iv[2] - 86400 / 13950) < 1e-9, "a whole day before the span: 86400 / blocks");
ok(iv[3] === 6, "a day with its span: (last - first) / (blocks it covers - 1) — 6 s");
ok(JSON.stringify(charts.chartBlockTime.marks) === "[null,null,null,41]", "the longest gap is a mark over its day");
const rw = charts.chartReward.values;
ok(rw[0] === null && rw[2] === null && Math.abs(rw[3] - 3000 * 0.01923) < 1e-9, "rewards draw in NADO, null on a day walked before they were recorded");
ok(charts.chartTxCount.values[0] === null && Math.abs(charts.chartTxCount.values[2] - 8991 / 13950) < 1e-12, "transactions per block is txs / blocks, null unmeasured");
ok(["chartBlockTime", "chartReward", "chartTxCount"].every((id) => charts[id].opts.floor === 0), "each scales to its values (floor 0), as the fee chart");
ok(/30,258 blocks over the range|30258 blocks over the range/.test(subs.blockTimeSub.textContent) && /6 s a block/.test(subs.blockTimeSub.textContent)
  && /longest gap 41 s/.test(subs.blockTimeSub.textContent), `the interval caption: blocks over the range, the average, the longest gap — "${subs.blockTimeSub.textContent}"`);
ok(/58 NADO over the range · 0\.0192 NADO a block/.test(subs.rewardSub.textContent), `the reward caption — "${subs.rewardSub.textContent}"`);

// 3. no caption pins a window the range overrides
const shown = Object.entries(en).filter(([k, v]) => /30 days|this month/.test(v) && js.includes(`"${k}"`)).map(([k]) => k);
ok(!shown.length, `no caption the page uses says "30 days" or "this month" ${shown}`);

// An Arabic page: charts keep their left-to-right coordinates (legends ran over the rings), and a legend's label is isolated.
const css = readFileSync(join(root, "static", "interface.css"), "utf8");
ok(/svg\[id\^="chart"\], \.mine-chart svg \{ direction: ltr; \}/.test(css), "charts are drawn left to right on a right-to-left page");
ok(js.includes("`\\u2068${sl.label}\\u2069 — ${"), "a legend's label is isolated from its number");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
