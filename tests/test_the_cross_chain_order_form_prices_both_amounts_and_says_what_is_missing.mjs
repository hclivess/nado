/*
 * test_the_cross_chain_order_form_prices_both_amounts_and_says_what_is_missing.mjs — #234, operator 2026-12-13, a screenshot
 * of the ETH/NADO order form marked in red: "You pay 10 ETH" for "You receive 10 NADO" (the two boxes were independent, any
 * pair was accepted as typed), and a greyed "Post sell order" under the Buy NADO tab (the label was refreshed only while
 * the button was enabled). The form now:
 *   - links the two amounts through an editable price that opens at the market (the book's mid, or the last trade);
 *   - names the SELECTED side on the button, or the one thing still missing ("Enter an amount", "Enter your ETH address");
 *   - puts the box you pay from first;
 *   - shrinks a long amount to fit instead of cutting it mid-digit;
 * and the chart shows the whole record, lighting ALL, when the chosen range has nothing in it, with no axis label below 0.
 * Run: node tests/test_the_cross_chain_order_form_prices_both_amounts_and_says_what_is_missing.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "static", "dex.js"), "utf8"), html = readFileSync(join(root, "static", "dex.html"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i); if (i < 0 || j < 0) throw new Error("slice " + a); return js.slice(i, j); };

// a DOM just big enough for the form: elements with a value, a parent order, and the classes/datasets the code touches
const order = [];
const el = (id, value = "") => ({ id, value, textContent: "", title: "", disabled: false, dataset: {}, style: {}, clientWidth: 140,
  classList: { s: new Set(), toggle(c, on) { on ? this.s.add(c) : this.s.delete(c); }, contains(c) { return this.s.has(c); } },
  setAttribute() {}, querySelectorAll: () => [],
  after(x) { order.splice(order.indexOf(x), 1); order.splice(order.indexOf(this) + 1, 0, x); } });
const E = Object.fromEntries(["otcKind", "otcNet", "otcNado", "otcFAmt", "otcPx", "otcPxMkt", "btnOtcPost", "otcSide", "otcNadoLbl",
  "otcCoinLbl", "otcNadoBox", "otcCoinBox", "otcPxRow"].map((id) => [id, el(id)]));
order.push(E.otcNadoBox, E.otcPxRow, E.otcCoinBox);
E.otcNet.value = "eth";
const LT = (k, d, v) => d.replace(/\{(\w+)\}/g, (m, n) => (v || {})[n] ?? m);
let mid = 1492.5373134328;
const env = { $: (id) => E[id], LT, NETS: { eth: { coin: "ETH" } }, bookOf: () => ({ mid }), xTrades: () => [], otcPrice: () => 0, xsel: "eth",
  kindHint: () => {}, getComputedStyle: () => ({ fontSize: "28px", fontWeight: "500", fontFamily: "sans-serif" }),
  // a canvas whose text measures 17 px a character: "0.00669999" is 170 px in a 140 px box at 28 px
  document: { createElement: () => ({ getContext: () => ({ font: "", measureText: (s) => ({ width: s.length * 17 }) }) }) } };
const src = cut("function setOtcSide(", "function otcPxMarket(") + cut("function otcPxMarket(", "\n}\n") + "\n}\n"
  + "return { setOtcSide, otcBtn, otcPxSync, otcPxMarket, otcFmt, setAddr: (v) => { otcAddrOk = v; } };";
const F = new Function(...Object.keys(env), src)(...Object.values(env));

// 1. the price opens at the market, and the coin amount follows the NADO amount at that price
F.setOtcSide(2);
F.otcPxMarket(false);
ok(E.otcPx.value === "1492.54", `the price opens at the market, to six figures (${E.otcPx.value})`);
E.otcNado.value = "10"; F.otcPxSync("nado");
ok(Math.abs(Number(E.otcFAmt.value) * 1492.54 - 10) < 1e-4, `10 NADO at 1492.54 asks ${E.otcFAmt.value} ETH, not 10 ETH`);
E.otcFAmt.value = "0.5"; F.otcPxSync("coin");
ok(E.otcNado.value === "746.27", `0.5 ETH at 1492.54 fills 746.27 NADO (${E.otcNado.value})`);
ok(E.otcPxMkt.classList.contains("on"), "the Market pill is lit while the price is the market's");
E.otcPx.value = "2000"; E.otcPx.dataset.touched = "1"; F.otcPxSync("coin");
ok(E.otcNado.value === "1000" && !E.otcPxMkt.classList.contains("on"), "a typed price reprices the other box and unlights Market");
mid = 1600; F.otcPxMarket(false);
ok(E.otcPx.value === "2000", "a refresh never overwrites a price the person typed");
F.otcPxMarket(true);
ok(E.otcPx.value === "1600" && !E.otcPx.dataset.touched, "Market puts the market price back");

// 2. the box you pay from comes first
ok(order[0] === E.otcCoinBox && order[1] === E.otcPxRow && order[2] === E.otcNadoBox, "buying NADO: You pay (the coin) first, then the price, then You receive");
F.setOtcSide(1);
ok(order[0] === E.otcNadoBox && order[2] === E.otcCoinBox, "selling NADO: You pay (NADO) first");

// 3. the button names the selected side or the one thing missing, never the other side
F.setOtcSide(2); E.otcNado.value = ""; E.otcFAmt.value = ""; F.otcBtn();
ok(E.btnOtcPost.textContent === "Enter an amount" && E.btnOtcPost.disabled, `no amount: "${E.btnOtcPost.textContent}", disabled`);
E.otcNado.value = "10"; F.otcPxSync("nado");
ok(E.btnOtcPost.textContent === "Enter your ETH address" && E.btnOtcPost.disabled, `no address: "${E.btnOtcPost.textContent}", disabled`);
F.setAddr(true); F.otcBtn();
ok(E.btnOtcPost.textContent === "Post buy order" && !E.btnOtcPost.disabled, `Buy NADO, all filled: "${E.btnOtcPost.textContent}", enabled`);
F.setOtcSide(1);
ok(E.btnOtcPost.textContent === "Post sell order", "switching to Sell NADO relabels the button at once");
E.btnOtcPost.title = "trading opens when the swap contract is live"; E.btnOtcPost.disabled = true; F.otcBtn();
ok(E.btnOtcPost.disabled, "a market-level block keeps the button disabled");

// 4. a long amount shrinks to fit its box instead of being cut mid-digit
E.btnOtcPost.title = ""; F.setOtcSide(2); E.otcPx.value = "1492.54"; E.otcNado.value = "10"; F.otcPxSync("nado");
const fs = parseFloat(E.otcFAmt.style.fontSize);
ok(fs >= 16 && fs < 28 && E.otcFAmt.value.length * 17 * fs / 28 <= 140 + 1, `"${E.otcFAmt.value}" shrinks to ${fs}px and fits 140 px`);
ok(!/\.wrap #otcPostCard \.otc-box input\{[^}]*font:[^;}]*!important/.test(html), "no !important font on the amount boxes, so the fitted size wins");
ok(/@media \(max-width:620px\)\{\.wrap #otcPostCard \.otc-net,#otcPostCard \.otc-box \.pick\{max-width:104px\}\}/.test(html),
  "on a phone the coin picker yields room to the amount (150 px of a 284 px box left it 90 px, too narrow even at 16 px)");

// 5. the i18n keys exist in every language (the generated table is checked by i18n_coverage; this pins the source)
const src18 = JSON.parse(readFileSync(join(root, "static", "i18n_games", "dex.json"), "utf8"));
const langs = Object.keys(src18);
ok(langs.length === 17 && langs.every((l) => src18[l]["dex.otcEnterAmt"] && /\{c\}/.test(src18[l]["dex.otcEnterAddr"] || "")),
  "Enter an amount / Enter your {c} address in all 17 languages, the placeholder kept");

// 6. the chart: an empty range falls back to the whole record and says so; the axis never labels a price below zero
const rc = cut("function renderChart(", "\n}\n");
ok(/priceHistory\(key, Infinity\)/.test(rc) && /whole = true/.test(rc), "an empty or flat range draws the whole record");
ok(/data-range"\) === "0"/.test(rc), "and lights ALL, not the range that had nothing in it");
ok(/const axis = \(x\) => \{[^\n]*x < 0 \? ""/.test(js) && /priceFormatter: axis/.test(js), "the price axis labels nothing below zero, through the library's one formatter");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
