/* The DEX's order book, walked against the REAL order-book contract (execnode/games/otc.py, deployed beside the dex
 * under the page's OTC_CID): post a cross-chain sell order from the Cross-chain form, tip it, cancel it; post one more,
 * let it run out and reclaim it; then on the Trade view post a limit order and fill another player's.
 * tests/_dapp_walk.mjs runs the page in Chromium with tests/_dapp_node.py executing every click.
 * Run: node tests/test_dex_walk_a_cross_chain_order_is_posted_tipped_cancelled_and_reclaimed.mjs
 */
import { startWalk } from "./_dapp_walk.mjs";
const w = await startWalk({ page: "dex", game: "dex", also: ["otc=OTC_CID"], name: import.meta.url });
if (!w) process.exit(0);
const UNIT = 10n ** 8n;                               // one whole token at dec 8 (and 0.01 NADO)
const OTC = w.CIDS.otc;
const modalOk = async () => {
  await w.until("the page's own confirm", `!!document.querySelector(".sdk-modal-bg:not(.hidden) .ok")`);
  await w.click(".sdk-modal-bg:not(.hidden) .ok");
};
const why = async (e) => { throw new Error(e.message + " | alert: " + await w.alert() + " | modal: " + await w.evl(`(document.querySelector(".sdk-modal-bg:not(.hidden)")||{}).textContent||""`)); };
const orders = async () => Object.keys(((await w.state(OTC)).storage || {}).mk || {}).map(Number);
const stOf = async (o) => Number((((await w.state(OTC)).storage || {}).st || {})[o] || 0);
try {
  w.covers("post", "boost", "cancel", "expire", "post_intra", "fill_intra");
  w.check("setup: the order-book contract is deployed under the page's OTC_CID", !!OTC, JSON.stringify(w.CIDS));
  await w.signIn();
  await w.load(`!!document.querySelector('[data-mode="cross"]')`);
  await w.click('[data-mode="cross"]');
  await w.until("the order form", `!!document.getElementById("btnOtcPost") && !document.getElementById("otcPostCard").classList.contains("hidden")`);
  // an ETH network, picked the way a user picks it (the form's own network list)
  const net = await w.until("an ETH network offered", `(() => { const s = document.getElementById("otcNet"); const o = s && [...s.options].find((x) => /ETH/.test(x.textContent)); return o ? o.value : null; })()`);
  await w.set("otcNet", net);
  await w.set("otcNado", "2");
  await w.set("otcFAmt", "0.001");
  await w.set("otcFAddr", "0x" + "1".repeat(40));
  await w.set("otcExpiry", "2200");
  await w.until("Post enabled", `!document.getElementById("btnOtcPost").disabled`);
  await w.click("btnOtcPost");
  await modalOk();
  const p = await w.signed("post").catch(why);
  w.check("Post order sends a post the contract accepts", p.ok, p.result);
  const o1 = Number(p.args[0]);
  w.check("...and the order is on the contract's book, open", (await stOf(o1)) === 1, String(await stOf(o1)));

  await w.until("my order's Tip button", `!!document.querySelector('[data-otc="boost"][data-o="${o1}"]')`, 30000);
  await w.click(`[data-otc="boost"][data-o="${o1}"]`);
  await w.until("the tip prompt", `!!document.querySelector(".sdk-modal-bg:not(.hidden) input")`);
  await w.set(".sdk-modal-bg:not(.hidden) input", "0.5");
  await w.click(".sdk-modal-bg:not(.hidden) .ok");
  const b = await w.signed("boost").catch(why);
  w.check("Tip sends a boost the contract accepts", b.ok, b.result);
  const bn = BigInt((((await w.state(OTC)).storage || {}).bnty || {})[o1] || 0);
  w.check("...and the tip sits on the order", bn === 5n * 10n ** 9n, String(bn));

  await w.until("my order's Cancel button", `!!document.querySelector('[data-otc="cancel"][data-o="${o1}"]')`, 30000);
  await w.click(`[data-otc="cancel"][data-o="${o1}"]`);
  await modalOk();
  const c = await w.signed("cancel").catch(why);
  w.check("Cancel sends a cancel the contract accepts", c.ok, c.result);
  w.check("...and the order is cancelled on the contract", (await stOf(o1)) === 5, String(await stOf(o1)));

  // a second order, left to run out, then reclaimed from its row
  await w.set("otcNado", "1");
  await w.set("otcFAmt", "0.001");
  await w.until("Post enabled", `!document.getElementById("btnOtcPost").disabled`);
  await w.click("btnOtcPost");
  await modalOk();
  const p2 = await w.signed("post").catch(why);
  const o2 = Number(p2.args[0]);
  w.check("a second order posts", p2.ok && o2 !== o1, p2.result);
  await w.advance(2300);
  await w.until("the expired order's Reclaim button", `!!document.querySelector('[data-otc="expire"][data-o="${o2}"]')`, 40000);
  await w.click(`[data-otc="expire"][data-o="${o2}"]`);
  const x = await w.signed("expire").catch(why);
  w.check("Reclaim sends an expire the contract accepts", x.ok, x.result);
  w.check("...and the order is closed on the contract", (await stOf(o2)) !== 1, String(await stOf(o2)));

  // LIMIT ORDERS (SWAP_INTRA, the same contract): another player gives a token for NADO; the walker posts one too
  const B = w.realAddress("cd");
  const iss = await w.apply({ op: "asset_create", seed: 777, name: "Limit Token", sym: "LIM", dec: 8, supply: { $big: String(1000n * UNIT) }, mintable: false }, B);
  const abal = (await w.state()).abal || {};
  const tok = Object.keys(abal).find((k) => (abal[k] || {})[B]);
  w.check("setup: the other player issued a token", !!tok, JSON.stringify(iss));
  const cur = (await w.state()).cursor;
  const bo = 424242;
  const bp = await w.apply({ contract: OTC, method: "post_intra", args: [bo, { $big: tok }, { $big: String(10n * UNIT) }, 0, { $big: String(3n * 10n ** 10n) }, cur + 3000],
                             value: { $big: String(10n * UNIT) }, asset: tok }, B);
  w.check("setup: the other player's limit order is on the book", (await stOf(bo)) === 1, JSON.stringify(bp));

  await w.click('[data-mode="swap"]');
  await w.until("their limit order's Fill button", `!!document.querySelector('[data-otc="fillintra"][data-o="${bo}"]')`, 30000);
  await w.click(`[data-otc="fillintra"][data-o="${bo}"]`);
  await modalOk();
  const fi = await w.signed("fill_intra").catch(why);
  w.check("Fill sends a fill_intra the contract accepts", fi.ok, fi.result);
  const got = BigInt(((await w.state()).abal[tok] || {})[w.ADDR] || 0);
  w.check("...and the walker holds the token it bought", got === 10n * UNIT, String(got));

  await w.until("the limit form offers that token", `(() => { const s = document.getElementById("limWantAsset"); return !!s && [...s.options].some((o) => o.value === ${JSON.stringify(tok)}); })()`);
  await w.set("limGiveAsset", "0");
  await w.set("limGiveAmt", "1");
  await w.set("limWantAsset", tok);
  await w.set("limWantAmt", "4");
  await w.click("btnLimPost");
  await modalOk();
  const pi = await w.signed("post_intra").catch(why);
  w.check("Post (limit) sends a post_intra the contract accepts", pi.ok, pi.result);
  w.check("...and it is open on the book", (await stOf(Number(pi.args[0]))) === 1, String(await orders()));
} catch (e) { await w.abort(e); }
await w.finish();
