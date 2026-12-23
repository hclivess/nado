/* The DEX opens on one trade panel, like the leaders (#234 — the operator, 2026-12-13: "when will you address the exchange
 * look and approximate it to industry leaders?"). Held side by side against Uniswap v4 and Launchy, the structure is:
 *   - the views as plain nav tabs IN THE HEADER (Uniswap's Trade · Explore · Pool …), Trade first and by default, with a
 *     search that opens Explore filtered, and a "···" menu for the rest;
 *   - Trade = the chart beside ONE panel whose tabs are Swap | Limit (limit orders live in that column);
 *     an empty market (nothing to chart) is the leaders' landing: the panel centred, the market's name above it;
 *   - Explore = the figures, Trending cards with sparklines, a token table (# · token · price · 1H · 1D · FDV · volume ·
 *     liquidity · 1D chart) that becomes token · price · 1D on a phone;
 *   - Pool = supplying liquidity, out of the trade view; the wallet card only once connected (the header has Connect);
 *   - proportional type with tabular figures; the help text behind "How this works".
 * The SDK's mode bar keeps its default spot for every other app; only a caller that names a host moves it.
 * Run: node tests/test_the_dex_opens_on_one_trade_panel_like_the_leaders.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(ROOT, "static", "dex.html"), "utf8"), js = readFileSync(join(ROOT, "static", "dex.js"), "utf8");
const sdk = readFileSync(join(ROOT, "static", "nadodapp.js"), "utf8");
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };
const cut = (s, a, b) => { const i = s.indexOf(a); return i < 0 ? "" : s.slice(i, s.indexOf(b, i + a.length)); };

const header = cut(html, "<header>", "</header>");
check("the views sit in the header as nav tabs, beside a search and a ··· menu",
  /<nav id="dexNav"/.test(header) && /id="hdSearch"/.test(header) && /class="hd-more"/.test(header) && /class="hub apihub"/.test(header));
check("no help sentence stands between the header and the trade", !/class="sub"/.test(html));
const modes = cut(js, "installModes(dapp, {", "onChange:");
const keys = [...modes.matchAll(/key: "(\w+)"/g)].map((m) => m[1]);
check("Trade first (the default for a new visitor), then Explore, Pool, Cross-chain, Launch",
  keys.join() === "swap,markets,pool,cross,launch" && /host: "dexNav"/.test(modes), keys.join());
check("...named as the leaders name them", /LT\("navTrade", "Trade"\)/.test(modes) && /LT\("navExplore", "Explore"\)/.test(modes) && /LT\("navPool", "Pool"\)/.test(modes));
const trade = cut(modes, 'key: "swap"', "},"), pool = cut(modes, 'key: "pool"', "},");
check("Trade holds the chart and the one panel (swap, limit); liquidity and pools moved to Pool",
  /cards: \["mktHead", "marketCard", "swapCard", "otcLimitCard"\]/.test(trade) && /cards: \["poolsCard", "openCard"\], keep: \["liqCard"\]/.test(pool));
const row = cut(html, '<div class="traderow" id="tradeRow">', "<!-- /traderow -->");
check("the limit-order card is in the trade column, both cards carry Swap | Limit tabs",
  /id="otcLimitCard"/.test(row) && (row.match(/class="tp-mode"/g) || []).length === 2 && !/orderCards\(\[[^\]]*"otcLimitCard"/.test(js));
check("the tabs switch the column (one panel at a time) and are remembered",
  /\.traderow\.lim>#swapCard,\.traderow:not\(\.lim\)>#otcLimitCard\{display:none!important\}/.test(html) && /function setTpMode/.test(js) && /nado_dex_tpm/.test(js));
check("on a phone the market comes first, then the panel (Launchy's phone token page), the sticky Buy / Sell reaching it",
  !/\.traderow>#swapCard,\.traderow>#otcLimitCard,\.traderow>#otcPostCard\{order:-1\}/.test(html) && /body\.panel-in-view \.bs-head\{display:none!important\}/.test(html));
check("Trade is Launchy's token page: the market's header above both columns, the chart column kept when there are no trades",
  /function mountMarketHeader/.test(js) && /cards: \["mktHead", "marketCard", "swapCard", "otcLimitCard"\]/.test(js)
  && !/\.traderow:has\(#mktEmpty:not\(\.hidden\)\)/.test(html) && /#mktHead\{display:flex/.test(html));
check("the header search is one pill: no inner box, ring or native clear button",
  /\.wrap \.hd-search input,\.wrap \.hd-search input:focus\{border:0!important;background:none!important/.test(html) && /::-webkit-search-cancel-button/.test(html));
check("the amount box says 0, as theirs, the token on its pill", /amtIn\.placeholder = "0"/.test(js));
check("the rate is one quiet line under the panel", cut(html, '<div class="card hidden" id="swapCard">', "<!-- the cross-chain order form").includes('id="nadoPrice"'));
check("the wallet card waits for Connect", /#walletcard\{display:none!important\}/.test(html));   // and on every other page: test_there_is_one_place_to_sign_in.mjs
check("the header search opens Explore filtered to it", /function wireHdSearch/.test(js) && /modesRef\.set\("markets"\)/.test(cut(js, "function wireHdSearch", "\n}\n")));

const ex = cut(html, '<div class="card hidden" id="marketsCard">', "</table>");
check("Explore: figures, then Trending, then the token table", ex.indexOf('id="dexTicker"') < ex.indexOf('id="mtTrending"') && ex.indexOf('id="mtTrending"') < ex.indexOf("mt-table"));
const colsSrc = cut(js, "const MT_COLS = () => mtAll ? [", "\nconst MT_NOSORT");
const [allSrc, baseSrc] = colsSrc.split("] : [");
const keysOf = (t) => [...(t || "").matchAll(/\["(\w+)"/g)].map((m) => m[1]);
check("the token table's columns are Uniswap's (with liquidity) by default", keysOf(baseSrc).join() === "idx,name,price,h1,h24,fdv,vol,liq,spark", keysOf(baseSrc).join());
check("...and 'All columns' brings back the Dexscreener board (operator 2026-11-07), remembered",
  keysOf(allSrc).join() === "idx,name,price,age,txns,vol,makers,m5,h1,h6,h24,liq,fdv,spark" && /id="mtAll"/.test(html) && /nado_dex_mtall/.test(js), keysOf(allSrc).join());
check("every cell is keyed by its column, so either set reads right and the phone keys its list on it",
  /class="c-\$\{k\}/.test(js) && /:not\(\.c-name,\.c-price,\.c-h24\)\{display:none\}/.test(html));
check("each row draws its last 24 h as a sparkline, rising or falling coloured", /function sparkSvg/.test(js) && /function spark24/.test(js) && /\.spark\.up\{color:var\(--accent2\)\}\s*\.spark\.dn\{color:var\(--danger\)\}/.test(html));
check("money is in dollars when NADO has a dollar price", /const moneyCell = \(v\) => \(v > 0 \? `<td>\$\{esc\(usdOrNado\(v\)\)\}/.test(js) && /usdFmt\(r\.price \* u\)/.test(js));
check("...and the phone's list keeps its 1D column over the old board's nth-child(n+4) rule, the dollar price alone",
  /:is\(th,td\)\.c-h24\{width:64px;display:table-cell!important\}/.test(html) && /td\.c-price \.small\{display:none\}/.test(html));
const theme = readFileSync(join(ROOT, "static", "theme.css"), "utf8");
check("type: proportional with tabular figures, sentence-case titles", /font-variant-numeric:tabular-nums/.test(html)
  && /^\.card h2 \{/m.test(theme) && ![theme, html].some((t) => [...t.matchAll(/([^{}]*)\{([^{}]*)\}/g)].some(([, sel, body]) => /\bh[12]\b/.test(sel) && /text-transform:\s*uppercase/.test(body))));

// THE FINISH (v5 — "nowhere near the sleekness of those two leading exchanges", "this takes so much fucking space")
const sans = (t) => (t.match(/--sans:\s*[^;]+;/g) || []).length, page = (n) => readFileSync(join(ROOT, "static", n), "utf8");
check("the wallet's own type (the operator: stay consistent with the wallet) — both pages take it from theme.css, neither sets its own",
  sans(theme) === 1 && !sans(html) && !sans(page("interface.css"))
  && [html, page("interface.html")].every((t) => t.includes("theme.css") && !/@font-face/.test(t)));
check("the wallet is a dropdown from its header button, never a card across the page",
  /#walletcard\{display:none!important\}/.test(html) && /body\.wallet-open #walletcard\.signed\{display:block!important;position:fixed/.test(html)
  && /function wireWalletDrop/.test(js) && /classList\.toggle\("wallet-open"\)/.test(js));
check("the header chip names the account; its balance is in the dropdown", /header #hdrWallet\.in \.bal\{display:none\}/.test(html));
check("typing an amount never brings the liquidity form into the trade view", /liqCard: curMode === "pool" && !!sel/.test(js));
check("the slippage gear sits in the tab row, and the trade's details appear once there is an amount",
  /<div class="tp-mode"[^]*?id="slipChip"[^]*?<\/div>\s*<div class="tp-top">/.test(html) && /#swapCard:has\(#swapAmt:placeholder-shown\) \.sum\{display:none\}/.test(html));
check("Explore reads in a centred column", /#marketsCard\{max-width:1080px;margin-inline:auto!important\}/.test(html));
check("the cross-chain order form is a trade panel: You pay / You receive boxes, a token and the expiry one disclosure away",
  /id="otcNadoLbl"/.test(html) && /id="otcCoinLbl"/.test(html) && /<details class="otc-tok">[^]*id="otcTokenRow"/.test(html)
  && /<details class="more otc-adv">[^]*id="otcExpiry"/.test(html) && /#otcPostCard \.otc-tok:has\(#otcTokenRow\.hidden\)\{display:none\}/.test(html));
check("a price that never moved draws no chart, only words; no depth curve under the chart",
  /const isFlat = \(d\) => d\.length >= 2 && d\.every/.test(js) && /const flat = isFlat\(data\)/.test(js) && /#marketCard \.depthwrap,#marketCard #depthCap\{display:none!important\}/.test(html));
const host = cut(sdk, "function host() {", "\n  }\n");
check("the SDK seats the bar in a named host only when asked; the default spot is unchanged",
  /const h = o\.host && document\.getElementById\(o\.host\);/.test(host) && /const ref = document\.getElementById\("status"\);/.test(host));
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
