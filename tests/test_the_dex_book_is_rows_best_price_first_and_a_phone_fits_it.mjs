/*
 * test_the_dex_book_is_rows_best_price_first_and_a_phone_fits_it.mjs — #234, operator 2026-12-14: "why is the text so fucking
 * huge taking 80% of the screen", then "the spacing, the sizing, neither are optimal... focus on general ux, make it better
 * than uniswap". Measured on a 390-px phone before this: each open cross-chain order was eight lines of prose (50 orders
 * filled 1,500 px and no two prices could be compared), a person with no wallet saw no button on any order, the recent
 * trades table showed only TIME, ten stats stood 368 px between the chart and the trade form, and a seven-line extension
 * notice sat inside the chart card. This pins:
 *   - the open book is one row per order: price, NADO, coin, time left, one button; each side best price first;
 *   - every row has its button with no wallet open (taking one starts at the wallet), the prose is the row's details;
 *   - the phone header, stats, trades table and the notice's place, as the CSS/markup that fixed them;
 *   - language as a setting in the ··· menu, and stats that never repeat the header's three figures.
 * Run: node tests/test_the_dex_book_is_rows_best_price_first_and_a_phone_fits_it.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "static", "dex.js"), "utf8"), html = readFileSync(join(root, "static", "dex.html"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i); if (i < 0 || j < 0) throw new Error("slice " + a); return js.slice(i, j); };

// 1. the book's rows, run on the page's own functions
const OTC_ASK = 1, OTC_BID = 2;
const ord = (o, kind, nado, wamt, maker = "m" + o) => ({ o, kind, namtRaw: BigInt(nado) * 10000000000n, wamt: String(wamt), maker, taken: 0n });
const env = { dapp: { me: null }, OTC_ASK, fmtShort: (v) => String(v), otcRem: (od) => od.namtRaw - od.taken, otcPartF: (od, n) => (n === od.namtRaw ? od.wamt : "part"), LT: (k, d) => d, esc: (s) => String(s), otcLeft: () => 2700, blocksToTime: () => "1d 21h",
  rawToNado: (r) => String(Number(r) / 1e10), fmtPrice: (v) => v.toPrecision(6), xpx: (v) => (v > 0 ? 1 / v : 0), coinOf: () => "ETH", otcRow: (od) => `<div class="loan">#${od.o} prose</div>`,
  otcPrice: (od) => { const f = Number(od.wamt), n = Number(od.namtRaw) / 1e10; return f > 0 && n > 0 ? n / f : 0; } };
const F = new Function(...Object.keys(env), cut("function otcBookRow(", "function renderOtc(") + "return { otcBookHtml };")(...Object.values(env));
const open = [ord(1, OTC_ASK, 50, 0.05), ord(2, OTC_ASK, 50, 0.0335), ord(3, OTC_BID, 10, 0.01), ord(4, OTC_BID, 10, 0.005), ord(5, OTC_ASK, 50, 0.04)];
const h = F.otcBookHtml(open);
const pxs = [...h.matchAll(/class="bk-px [a-z]+">([\d.]+)</g)].map((m) => Number(m[1]));
// 2026-12-20: a cross-chain price reads as the coin per 1 NADO (NADO / ETH, rising with NADO); the order is unchanged:
// sellers of NADO cheapest first, then buyers paying the most first
const want = [1492.54, 1250, 1000, 1000, 2000].map((x) => 1 / x);
ok(pxs.length === 5 && pxs.every((v, i) => Math.abs(v - want[i]) / want[i] < 1e-4),
  `NADO on sale cheapest first, then NADO wanted best-paying first, each in ETH per NADO: ${pxs}`);
ok((h.match(/<details class="bk-row bk-[sb]">/g) || []).length === 5 && (h.match(/class="loan">/g) || []).length === 5,
  "one row per order, each order's full prose one tap away in its details");
ok((h.match(/data-otc="fillask"/g) || []).length === 5, "with no wallet open every order still has its button");
ok((h.match(/bs-row bk-act buy/g) || []).length === 3 && (h.match(/bs-row bk-act sell/g) || []).length === 2, "Buy on an ask, Sell on a bid");
env.dapp.me = "m2";
const h2 = new Function(...Object.keys(env), cut("function otcBookRow(", "function renderOtc(") + "return { otcBookHtml };")(...Object.values(env)).otcBookHtml(open);
ok(/data-otc="cancel" data-o="2"/.test(h2) && !/data-otc="fillask" data-o="2"/.test(h2), "your own order offers Cancel, not Buy");
ok(/!dapp\.me && el\.getAttribute\("data-otc"\) === "fillask" && \$\("hdrWallet"\)\) return \$\("hdrWallet"\)\.click\(\)/.test(js),
  "taking an order with no wallet opens the wallet instead of failing");
ok(/book\.innerHTML = open\.length \? otcBookHtml\(open\)/.test(js), "the open book renders through the rows");

// 2. the phone's layout
const phone = html.slice(html.indexOf("A PHONE'S HEADER AT LAUNCHY'S SCALE"));
const px = (re) => { const m = phone.match(re); return m ? Number(m[1]) : 99; };
ok(px(/#mktHead \.pickbtn\{font-size:(\d+)px/) <= 16 && px(/#mktHead \.mkt \.price\{font-size:(\d+)px/) <= 20
  && px(/#mktHead \.mkt-figs \.v\{font-size:(\d+)px/) <= 15, "a phone's header: name ≤ 16 px, price ≤ 20 px, figures ≤ 15 px");
ok(/#marketCard #mktStats\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/.test(phone), "a phone's stats sit three across");
ok(/\.mt-table\.trades\{min-width:0;width:100%;table-layout:auto\}/.test(html) && /\.mt-table\.trades :is\(th,td\):nth-child\(4\)\{display:table-cell\}/.test(html),
  "a phone's trades table keeps time, side, price and amount within the screen");
ok(/@media \(max-width:520px\)\{ #otcBook \.bk-head,#otcBook \.bk-row>summary\{grid-template-columns:/.test(html), "the book's columns fit a phone");
const post = html.slice(html.indexOf('id="otcPostCard"')), mkt = html.slice(html.indexOf('id="marketCard"'), html.indexOf('id="otcPostCard"'));
ok(!/id="xReq"/.test(mkt) && /id="btnOtcPost"[\s\S]*?id="xReq"/.test(post), "the wallet notice sits under the order button, not between the chart and the form");

ok(/\.bs-head\{background:var\(--bg\)!important;border-top:1px solid var\(--border\)/.test(html),
  "the phone's Buy / Sell bar is solid with a hairline, not buttons floating over the page");

// 3. a light top bar, and stats that add to the header rather than repeat it (#234)
const menu = html.slice(html.indexOf('<div class="hd-menu">'), html.indexOf("</details>", html.indexOf('<div class="hd-menu">')));
ok(/id="langMount"/.test(menu), "the language picker is a setting in the ··· menu, not a box in the top bar");
// The title takes the free space (theme.css), so ··· and Connect end the row; the menu hangs from its own right edge, and
// ··· is 266 px in on a 390 px phone (measured 2026-12-23: menu 69-259, Connect 266-378).
const theme = readFileSync(join(root, "static", "theme.css"), "utf8");
ok(/^header h1 \{[^}]*margin-inline-end:\s*auto/m.test(theme) && !/#hdrWallet\s*\{[^}]*margin/.test(html), "a phone's Connect sits at the right edge of the row");
ok(/\.hd-menu\{position:absolute;inset-inline-end:0;[^}]*min-width:190px/.test(html) && /\.hd-more\{order:4\}/.test(html), "a phone's ··· menu opens over the title, onto the screen");
const figsOf = (fn) => { const b = js.slice(js.indexOf(fn)); const f = b.slice(b.indexOf("setFigs(["), b.indexOf('$("mktStats").innerHTML')); const st = b.slice(b.indexOf('$("mktStats").innerHTML'), b.indexOf('.join("")', b.indexOf('$("mktStats").innerHTML')));
  const keys = (t) => [...t.matchAll(/LT\("(\w+)"|\["(FDV)"/g)].map((m) => m[1] || m[2]); return { figs: keys(f), stats: keys(st) }; };
for (const [name, fn] of [["cross-chain", "const mine = otcOrders().filter((x) => mktKeyOf(x) === xsel"], ["pool", "const tvlNado = live"]]) {
  const { figs, stats } = figsOf(fn), rep = figs.filter((k) => stats.includes(k));
  ok(figs.length === 3 && stats.length >= 6 && !rep.length, `${name}: no stat repeats a header figure (header ${figs}; repeated ${rep})`);
}

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
