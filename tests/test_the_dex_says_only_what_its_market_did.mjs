/*
 * The DEX page's figures agree with each other and with what happened (2026-12-22 visual review):
 *   - the dollars beside a cross-chain price are that price in dollars, and "1 NADO is worth" uses the same middle of the
 *     book (the page said 0.0006 ETH and "$0.148", a sixth of it, taken from an old swap);
 *   - a market with no swap in 24 hours shows no 24-hour change and is not "Trending" (orders alone read "+547.64%");
 *   - testnets and markets not open yet are listed last, and their orders are not added to the page's liquidity;
 *   - the bare address opens on a market that trades; a link or a tap wins over that;
 *   - an empty pool shows its empty state with the next step, never a chart frame and dashes.
 * Run: node tests/test_the_dex_says_only_what_its_market_did.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "static", "dex.js"), "utf8"), html = readFileSync(join(root, "static", "dex.html"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error("slice " + a); return js.slice(i, j); };

// 1. one price, one dollar figure
const price = (book, trades) => new Function("xMarkets", "bookOf", "xTrades", "otcPrice",
  cut("let refUsd = null;", "let npFlip") + cut("const coinUsd = ", "const sig3 = ") + "refUsd = { usd: { ETH: 1500 } }; return { p: nadoPriceNow(), coinUsd };")(
  () => [{ key: "eth", coin: "ETH" }], () => book, () => trades, (t) => t.px);
const two = price({ bids: [{ px: 1400, size: 1 }], asks: [{ px: 1600, size: 1 }], bb: 1400, ba: 1600, mid: 1500 }, [{ px: 10000 }]);
ok(two.p.basis === "mid" && Math.abs(two.p.usd - 1) < 1e-9, `a two-sided book prices NADO at its middle, not at an old swap ($${two.p.usd})`);
ok(price({ bids: [], asks: [{ px: 1600, size: 1 }], bb: 0, ba: 1600, mid: 1600 }, [{ px: 10000 }]).p.basis === "trade", "a one-sided book has no middle: the last swap");
ok(two.coinUsd("usdc") === 1 && two.coinUsd("ETH") === 1500 && two.coinUsd("tBTC") === 0, "a stablecoin is a dollar, ETH its reference price, a testnet coin unknown");
const xm = cut("function renderXMarket(", "\nfunction ");
ok(/usdFmt\(xpx\(b\.mid\) \* coinUsd\(net\.coin\)\)/.test(xm), "the header's dollars are the header's own price");

// 2. no swap, no change
ok(/const moved = !!st24 && !!b\.mid && trades24\(XKEY\(xsel\)\) > 0;\s+if \(moved\)/.test(xm), "the header's 24 h change needs a swap in 24 h");
ok(/moved \? fmtShort\(st24\.hi\)/.test(xm) && /moved \? fmtShort\(st24\.lo\)/.test(xm), "...and so do the 24 h high and low");
ok(/h24: st && b\.mid && trades24\(XKEY\(m\.key\)\) \? st\.pct : null/.test(js), "...and the board's change column");

ok(!/"—"/.test(cut("  setFigs([[LT(\"st24Vol\", \"24h volume\"), vol24", "noMarket(false)")) && (xm.match(/\.filter\(\(r\) => r\[1\]\)/g) || []).length === 2,
  "a cross-chain figure with nothing behind it is left out, never a dash (#258)");

// 3. Trending is what traded
const el = { hidden: false, innerHTML: "", querySelectorAll: () => [], previousElementSibling: { hidden: false, classList: { contains: () => true } } };
const trending = new Function("$", "esc", "rowMark", "sparkSvg", "spark24", "mtGo", cut("function renderTrending(", "function mtGo(") + "return renderTrending;")(
  () => el, String, () => "", () => "", () => [], () => {});
const row = (o) => ({ name: "NADO / ETH", key: "eth", venue: "cross", env: "main", price: 1, vol: null, txns: null, h24: null, ...o });
trending([row({}), row({ env: "test", vol: 9, txns: 2 })]);
ok(el.hidden && el.previousElementSibling.hidden, "nothing traded: no Trending row and no heading");
trending([row({}), row({ key: "sol", vol: 5, txns: 1 })]);
ok(!el.hidden && /data-key="sol"/.test(el.innerHTML) && !/data-key="eth"/.test(el.innerHTML), "a market that traded is the one shown");
ok(/\.trend\[hidden\],\.ex-h\[hidden\]\{display:none!important\}/.test(html), "...and a hidden row takes no space");

// 4. the board: usable markets first, testnets outside the totals
const rm = cut("function renderMarkets(", "\nfunction ");
ok(/if \(later\(a\) !== later\(b\)\) return later\(a\) - later\(b\);/.test(rm) && /r\.env === "test" \|\| r\.blocked/.test(rm), "testnet and coming-soon rows stay last under every sort");
const tk = cut("function renderTicker(", "\n}\n");
ok(/real = rows\.filter\(\(r\) => r\.env !== "test"\)/.test(tk) && /liq = real\.reduce/.test(tk) && /vol = real\.reduce/.test(tk), "testnet orders are not added to liquidity or volume");

// 5. where the bare address lands
const land = (search, { live = false, book = true, mode = "swap" } = {}) => { const went = [];
  new Function("location", "modesRef", "lastSto", "otcSto", "curMode", "poolIds", "poolOf", "livePool", "xMarkets", "bookOf",
    cut("let landing = ", "// ---- wiring / boot") + "landOnLive(); landOnLive();")({ search }, { set: (k) => went.push(k) }, {}, {}, mode,
    () => [1], () => ({}), () => live, () => [{ key: "eth" }], () => ({ bids: book ? [1] : [], asks: [] }));
  return went.join(); };
ok(land("") === "cross", "no pool holds anything and the ETH book does: opens there, once");
ok(land("?side=buy") === "cross", "a Buy link without a market opens on a market where buying works");
ok(land("?market=NFT") === "" && land("?mode=swap") === "" && land("", { live: true }) === "" && land("", { book: false }) === "" && land("", { mode: "pool" }) === "",
   "a link to a market or view, a live pool, an empty book or another remembered view stays where it is");
ok(/onChange: \(k\) => \{ landing = false; curMode = k; syncUrl\(!landingNow\)/.test(js), "a tap ends it, and the landing replaces the address instead of trapping Back");

// 6. an empty pool
ok(/if \(curMode !== "cross"\) noMarket\(!sel \|\| !lastSto \|\| !livePool\(poolOf\(lastSto, sel\)\)/.test(js), "a pool with nothing in it is the empty state");
ok(/\$\{live \? chg : ""\}/.test(js), "...and its row in the pool list says it is empty, without dashes for a price and a change");
ok(/noMarket\(false\)/.test(xm), "a cross-chain market always draws its book");
ok(/#marketCard\.nomarket #mktTradesWrap\{display:none\}/.test(html) && /#mktHead\.nomarket :is\(\.price/.test(html), "...with no dashes around it");
ok(/if \(rq\.dataset\.sig !== need\)/.test(js), "the 3-second refresh does not close a folded explanation");
process.exit(fails ? 1 : 0);
