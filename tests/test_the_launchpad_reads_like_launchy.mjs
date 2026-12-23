/* The launchpad reads like Launchy (static/dex.js / dex.html "THE LAUNCHPAD, v3") — #226 / #232, the operator: the DEX "not
 * even as good as … the two exchanges ive sent you" (Launchy and Uniswap v4). Pinned:
 *   - a coin's market cap comes from the curve's own units, so its decimals cancel: a new coin opens at EXACTLY its virtual
 *     NADO (graduation target / 4) — the figure the create form's preview shows — and grows as it sells;
 *   - the feed is a grid of coin cards (a drawn mark or the coin's image, market cap, progress to graduation), sortable
 *     Trending / Newest / Market cap, remembered;
 *   - "Launch a coin" is three numbered steps beside a live preview card (starting market cap, starting price) with preset
 *     chips, and the whole cost (the sealed launch fee) said before the button;
 *   - the coin page puts the trade panel beside the chart (two columns), its side a Buy / Sell toggle over a hidden value,
 *     an amount box with the token pill and "≈ $", and the coin's facts drawn (never ✓ / ⚠ characters), a mintable coin
 *     a calm caution, not bold red.
 * Run: node tests/test_the_launchpad_reads_like_launchy.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "dex.js"), "utf8"), html = readFileSync(join(ROOT, "static", "dex.html"), "utf8");
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };
const line = (re) => { const m = js.match(re); return m ? m[0] : ""; };
// the page's own formulas, run here
const src = [line(/^const lpSpot = .*$/m), line(/^const lpSupply = .*$/m), line(/^const lpMcap = .*$/m)].join("\n");
const fromUnits = (u) => (Number(u) / 100).toString();          // one contract unit = 0.01 NADO (dex.py UNIT)
const lpMcap = new Function("fromUnits", src + "\nreturn lpMcap;")(fromUnits);
const VN = 50000n;                                                // target 2,000 NADO -> VN = 500 NADO = 50,000 units
const fresh = { kind: 1, vn: VN, cn: 0n, ct: 1000000000n, grad: 200000000n, rn: 0n, rt: 0n };
check("the page's market-cap formula was found", src.split("\n").every(Boolean), src);
check("a new coin opens at exactly its virtual NADO (target / 4): 2,000 → 500 NADO", Math.abs(lpMcap(fresh) - 500) < 1e-6, lpMcap(fresh));
check("...whatever its supply (the decimals cancel): 100M coins open at 500 NADO too",
  Math.abs(lpMcap({ ...fresh, ct: 100000000n, grad: 20000000n }) - 500) < 1e-6);
const sold = { ...fresh, cn: 20000n, ct: 680000000n };
check("...and it grows as it sells (200 NADO raised, 32 % of supply sold → ≈ 1,029 NADO)", Math.abs(lpMcap(sold) - 1029.41) < 0.1, lpMcap(sold));
const prev = js.slice(js.indexOf("function renderLpPreview()"), js.indexOf("function wireLpCreate()"));
check("the preview's starting market cap is the same figure (target / 4)", /const start = target \/ 4;/.test(prev) && /lpStartMc/.test(prev) && /lpStartPx/.test(prev));
check("the feed is a grid of coin cards: mark or image, market cap, progress, sortable and remembered",
  /class="lpc/.test(js) && /usdOrNado\(mcap\(c\)\)/.test(js) && /lpToGrad/.test(js) && /#lpFeed\{display:grid/.test(html)
  && /data-sort="trend"/.test(html) && /data-sort="new"/.test(html) && /data-sort="mc"/.test(html) && /nado_dex_lpsort/.test(js));
check("create: three numbered steps beside a live preview, preset chips, the sealed fee said before the button",
  (html.match(/class="lp-n">0[123] /g) || []).length === 3 && /class="lp-prev"/.test(html) && /class="lp-chips" data-for="lpSupply"/.test(html)
  && /class="lp-chips" data-for="lpTarget"/.test(html) && /lpRevFee/.test(prev) && html.indexOf('id="lpReview"') < html.indexOf('id="lpCreate"'));
const coin = js.slice(js.indexOf("function renderLpCoin()"), js.indexOf("async function lpOrder()"));
check("the coin page: the trade panel beside the chart (two columns), a Buy / Sell toggle over the hidden side value",
  /class="lp-cgrid"/.test(coin) && /class="lp-cside"/.test(coin) && /id="lpSideTabs"/.test(coin) && /<select id="lpSide" class="hidden" data-enhanced="1"/.test(coin) && /\.lp-cgrid\{display:grid/.test(html));
check("...an amount box with the token pill and the dollar line", /id="lpPill"/.test(coin) && /id="lpUsd"/.test(coin) && /tokPill\(ps\)/.test(coin));
check("...the coin's facts drawn, never ✓ / ⚠ characters; a mintable coin a calm caution",
  !/["'`]✓ |["'`]⚠ /.test(coin) && /lpFact\(true/.test(coin) && /lpFact\(false/.test(coin) && /lp-fact\$\{ok \? "" : " caution"\}/.test(js) && !/lp-fact\.warn/.test(html));
check("coin marks are solid discs (no gradient ids, which collide when a symbol repeats on the page)",
  !/linearGradient id="tg/.test(js) && /fill="hsl\(\$\{h\},62%,46%\)"/.test(js));
// 2026-12-23: in one column the sticky preview slid over the image and supply fields on every phone
check("the coin preview follows the page only where it stands beside the form, never over it on a phone",
  (html.match(/\.lp-prev\{position:sticky/g) || []).length === 1 && html.includes("@media (min-width:821px){.lp-prev{position:sticky"));
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
