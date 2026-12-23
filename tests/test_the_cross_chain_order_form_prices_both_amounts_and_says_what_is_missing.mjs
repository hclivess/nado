/*
 * test_the_cross_chain_order_form_prices_both_amounts_and_says_what_is_missing.mjs — #234, operator 2026-12-13, a screenshot
 * of the ETH/NADO order form marked in red: "You pay 10 ETH" for "You receive 10 NADO" (the two boxes were independent, any
 * pair was accepted as typed), and a greyed "Post sell order" under the Buy NADO tab (the label was refreshed only while
 * the button was enabled). The form now:
 *   - links the two amounts through an editable price that opens at the market (the book's mid, or the last trade);
 *   - names the SELECTED side on the button, or the one thing still missing ("Enter an amount", "Enter your ETH address");
 *   - puts the box you pay from first;
 *   - shrinks a long amount to fit instead of cutting it mid-digit;
 * The form also takes the book first (operator 2026-12-14, "You pay 10 NADO - is there no automatching?"): an amount at a
 * price that crosses open orders takes the best of them, whole, and the line under the button says what it takes and what
 * is left to post; when no order fits inside the amount, it names the best one with its own size and offers to take it.
 * And the chart shows the whole record, lighting ALL, when the chosen range has nothing in it, with no axis label below 0.
 * Run: node tests/test_the_cross_chain_order_form_prices_both_amounts_and_says_what_is_missing.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { toUnitsDec, fromUnitsDec } from "../static/ethsign.js";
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
  "otcCoinLbl", "otcNadoBox", "otcCoinBox", "otcPxRow", "otcMatch"].map((id) => [id, el(id)]));
order.push(E.otcNadoBox, E.otcPxRow, E.otcCoinBox);
E.otcNet.value = "eth";
const LT = (k, d, v) => d.replace(/\{(\w+)\}/g, (m, n) => (v || {})[n] ?? m);
let mid = 1492.5373134328;
// the book the form matches against: kind 1 = an ask (someone sells NADO), 2 = a bid; namtRaw in raw units (1e10 per NADO)
let book = [];
const ord = (o, kind, nado, wamt, maker = "m" + o) => ({ o, kind, st: 1, namtRaw: BigInt(Math.round(nado * 1e10)), taken: 0n, wamt: String(wamt), maker, net: "eth" });
const env = { $: (id) => E[id], LT, NETS: { eth: { coin: "ETH" } }, bookOf: () => ({ mid }), xTrades: () => [], xsel: "eth",
  otcPrice: (od) => { const f = Number(od.wamt), n = Number(od.namtRaw) / 1e10; return f > 0 && n > 0 ? n / f : 0; },
  otcOrders: () => book, mktKeyOf: (x) => x.net, otcLeft: () => 100, OTC_ASK: 1, OTC_INTRA: 3, dapp: { me: "me" }, esc: (x) => String(x),
  runAction: (b, f) => f(), otcAction: (...a) => { taken.push(a); }, tokAddrOf: () => null, erc20Names: {}, toUnitsDec, fromUnitsDec,
  // nadodapp.js's nadoToRaw for the plain "10" / "120.5" this test types (the SDK imports /protocol.js, which node cannot)
  nadoToRaw: (v) => { const [w, f = ""] = String(v).split("."); return String(BigInt(w || "0") * 10n ** 10n + BigInt((f + "0000000000").slice(0, 10))); }, };
const taken = [];
Object.assign(env, {
  kindHint: () => {}, getComputedStyle: () => ({ fontSize: "28px", fontWeight: "500", fontFamily: "sans-serif" }),
  // a canvas whose text measures 17 px a character: "0.00669999" is 170 px in a 140 px box at 28 px
  document: { createElement: () => ({ getContext: () => ({ font: "", measureText: (s) => ({ width: s.length * 17 }) }) }) } });
// the order-in-parts helpers (#236) the matcher reads (otcRem, otcPartF), from dex.js itself, not re-typed here: the form
// broke this test the day it started reading them and the mock had none (2026-12-19, "otcRem is not defined")
const src = cut("const PART_MIN", "// a part's stated foreign amount holds")
  + cut("function setOtcSide(", "function otcPxMarket(") + cut("function otcPxMarket(", "\n}\n") + "\n}\n"
  + "return { setOtcSide, otcBtn, otcPxSync, otcPxMarket, otcFmt, otcMatch, otcTakeFromForm, setAddr: (v) => { otcAddrOk = v; } };";
const F = new Function(...Object.keys(env), src)(...Object.values(env));

// 1. the price opens at the market, and the coin amount follows the NADO amount at that price
F.setOtcSide(2);
F.otcPxMarket(false);
ok(E.otcPx.value === "0.00067", `the price opens at the market, as the page states prices: ETH for 1 NADO (${E.otcPx.value})`);
E.otcNado.value = "10"; F.otcPxSync("nado");
ok(Math.abs(Number(E.otcFAmt.value) - 0.0067) < 1e-9, `10 NADO at 0.00067 asks ${E.otcFAmt.value} ETH, not 10 ETH`);
E.otcFAmt.value = "0.5"; F.otcPxSync("coin");
ok(E.otcNado.value === "746.268657", `0.5 ETH at 0.00067 fills 746.268657 NADO (${E.otcNado.value})`);
ok(E.otcPxMkt.classList.contains("on"), "the Market pill is lit while the price is the market's");
E.otcPx.value = "0.0005"; E.otcPx.dataset.touched = "1"; F.otcPxSync("coin");
ok(E.otcNado.value === "1000" && !E.otcPxMkt.classList.contains("on"), "a typed price reprices the other box and unlights Market");
mid = 1600; F.otcPxMarket(false);
ok(E.otcPx.value === "0.0005", "a refresh never overwrites a price the person typed");
F.otcPxMarket(true);
ok(E.otcPx.value === "0.000625" && !E.otcPx.dataset.touched, "Market puts the market price back");
ok(/id="otcPxRow"[^]{0,120}1 NADO =[^]{0,160}id="otcPx"[^]{0,140}id="otcPxCoin"/.test(html), "the row reads 1 NADO = [price] COIN, the direction of the chart and the book (#258)");
ok(/class="buy on" data-kind="2"/.test(html) && /setOtcSide\(\(kindSel \|\| \{\}\)\.value \|\| "2"\)/.test(js) && html.indexOf('<option value="2" data-i18n="dex.otcBuyNado"') < html.indexOf('<option value="1" data-i18n="dex.otcSellNado"'),
  "the form opens on Buy NADO, what a newcomer comes for");
{ const mk = new Function("$", "otcMarketPx", "otcFmt", "otcPxSync", "xsel", cut("function otcPxMarket(", "\n}\n") + "\n}\nreturn otcPxMarket;");
  const px = { value: "0.0005", dataset: { touched: "1", mk: "eth" } };
  mk(() => px, () => 0, String, () => {}, "btc")(false);
  ok(px.value === "" && !px.dataset.touched, "a price typed on one market does not stand on the next one"); }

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

// 3b. the form takes the book first: best price first, and (#236) the last order only in PART — so 10 NADO under a
// 50 NADO order takes a 10 NADO part of it, as an exchange's order would, instead of naming the order whole
E.btnOtcPost.title = ""; F.setAddr(false); F.setOtcSide(2);           // buying NADO, no address typed yet
book = [ord(1, 1, 50, 0.0335), ord(2, 1, 50, 0.035175), ord(3, 1, 50, 0.05), ord(4, 2, 10, 0.006), ord(5, 1, 30, 0.0201, "me")];
E.otcPx.value = "0.000714285"; E.otcPx.dataset.touched = "1";
E.otcNado.value = "10"; F.otcBtn();
{ const t = F.otcMatch().take;
  ok(t.length === 1 && t[0].o === 1 && t[0].takeRaw === 10n * 10n ** 10n && /^Takes 1 /.test(E.otcMatch.innerHTML)
    && E.btnOtcPost.textContent === "Buy 10 NADO…" && E.btnOtcPost.dataset.takeRaw === String(10n * 10n ** 10n),
    `10 NADO under the smallest order takes a 10 NADO part of the best one: "${E.otcMatch.innerHTML.replace(/<[^>]+>/g, "")}"`); }
// below the smallest part (PART_MIN, 0.1 NADO) nothing can be taken: the line names the best order, with a Take
E.otcNado.value = "0.05"; F.otcBtn();
ok(!F.otcMatch().take.length && /50 NADO for 0\.0335 ETH/.test(E.otcMatch.innerHTML) && /Take this order/.test(E.otcMatch.innerHTML),
  `0.05 NADO (under the 0.1 NADO smallest part) names the best order with a Take: "${E.otcMatch.innerHTML.replace(/<[^>]+>/g, "")}"`);
E.otcNado.value = "10"; F.otcBtn();
E.otcNado.value = "120"; F.otcBtn();
let m = F.otcMatch();
ok(m.take.map((x) => x.o).join() === "1,2", `120 NADO at 1400 takes orders 1 then 2, the best two that fit (${m.take.map((x) => x.o)})`);
ok(!m.take.some((x) => x.o === 3 || x.o === 4 || x.o === 5), "never an order worse than the price, a bid when buying, or your own");
ok(E.btnOtcPost.textContent === "Buy 50 NADO…" && !E.btnOtcPost.disabled && E.btnOtcPost.dataset.take === "1",
  `the button starts the first swap, enabled with no address (the take asks for it): "${E.btnOtcPost.textContent}"`);
ok(/Takes 2 /.test(E.otcMatch.innerHTML) && /one after another/.test(E.otcMatch.innerHTML) && /other 20 NADO/.test(E.otcMatch.innerHTML),
  `the line says what is taken and what is left to post: "${E.otcMatch.innerHTML}"`);
F.otcTakeFromForm(E.btnOtcPost, 1);
ok(taken.length === 1 && taken[0][0] === "fillask" && taken[0][1] === 1, "pressing it runs the book's own Take on the best order");
E.otcPx.value = "0.00067"; F.otcBtn();
ok(F.otcMatch().take.map((x) => x.o).join() === "1", "the price shown to six figures still matches the order it was read from (0.00067 for 1492.537… a coin)");
F.setOtcSide(1); E.otcNado.value = "10"; E.otcPx.value = "0.000588235"; F.otcBtn();
ok(F.otcMatch().take.map((x) => x.o).join() === "4" && E.btnOtcPost.textContent === "Sell 10 NADO…", "selling takes a bid that pays at least the price (10 NADO for 0.006)");
E.otcPx.value = "0.000625"; F.otcBtn();
ok(!F.otcMatch().take.length && !F.otcMatch().best && E.btnOtcPost.textContent === "Enter your ETH address", "nothing crosses: the form posts, as before");
book = []; E.otcNado.value = ""; delete E.otcPx.dataset.touched;
const mt = (() => { const i = js.indexOf("function otcMatch("); return js.slice(i - 900, i); })();
ok(/one secret per swap/i.test(mt) && /fresh secret/i.test(mt), "why each part is its own swap under a fresh secret is written where the matching is");

// 4. a long amount shrinks to fit its box instead of being cut mid-digit
E.btnOtcPost.title = ""; F.setOtcSide(2); E.otcPx.value = "0.000671234"; E.otcNado.value = "10"; F.otcPxSync("nado");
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
ok(langs.every((l) => ["mtTakes", "mtOneByOne", "mtRest", "mtBest", "bBuyN", "bSellN", "pTake"].every((k) => src18[l]["dex." + k]))
  && langs.every((l) => /\{n\}/.test(src18[l]["dex.mtBest"]) && /\{f\}/.test(src18[l]["dex.mtBest"]) && /\{r\}/.test(src18[l]["dex.mtRest"])),
  "the matching line and its buttons in all 17 languages, placeholders kept");
ok(/<span class="otc-fixed">NADO<\/span>/.test(html) && !/<span class="tokpill">NADO<\/span>/.test(html),
  "NADO in the order form is plain text beside the amount, not a lopsided pill (nothing to pick there)");

// 6. the chart: an empty range falls back to the whole record and says so; the axis never labels a price below zero
const rc = cut("function renderChart(", "\n}\n");
ok(/priceHistory\(key, Infinity\)/.test(rc) && /whole = true/.test(rc), "an empty or flat range draws the whole record");
ok(/data-range"\) === "0"/.test(rc), "and lights ALL, not the range that had nothing in it");
ok(/const axis = \(x\) => \{[^\n]*x < 0 \? ""/.test(js) && /priceFormatter: axis/.test(js), "the price axis labels nothing below zero, through the library's one formatter");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
