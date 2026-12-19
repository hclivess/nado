/* The DEX's cross-chain order book from BOTH seats, walked against the REAL order-book contract (execnode/games/otc.py,
 * deployed beside the dex under the page's OTC_CID).
 *   taker: another player's sell orders are on the book; the walker takes one whole (fill) and a part of another
 *          (fill_part) from the book's Buy buttons.
 *   maker: the walker posts a sell order; another player takes a part of it; the walker's page gives that part a secret
 *          of its own by itself (arm); the walker records their NADO lock on it ("I already locked it" -> bind); a second
 *          part nobody locks against goes back to the order after the fill window (release); once the bound lock is
 *          claimed on L1 (the counterparty's act, set up through the node's /get_htlc), the page settles the part (settle).
 * The foreign legs (ETH here) never touch this contract, so nothing in this walk needs a foreign chain.
 * tests/_dapp_walk.mjs runs the page in Chromium with tests/_dapp_node.py executing every click.
 * Run: node tests/test_dex_walk_a_cross_chain_order_is_taken_whole_and_in_parts_armed_bound_and_released.mjs
 */
import { startWalk } from "./_dapp_walk.mjs";
const w = await startWalk({ page: "dex", game: "dex", also: ["otc=OTC_CID"], name: import.meta.url });
if (!w) process.exit(0);
const NADO = 10n ** 10n;                               // raw units in one NADO
const OTC = w.CIDS.otc;
const B = w.realAddress("cd");                        // the other player
const modal = `document.querySelector(".sdk-modal-bg:not(.hidden)")`;
const answer = async (what, value) => {                 // the page's own prompt / confirm, answered as a user answers it
  await w.until(what, `!!document.querySelector(".sdk-modal-bg:not(.hidden) .ok")`);
  if (value != null) await w.set(".sdk-modal-bg:not(.hidden) input", value);
  await w.click(".sdk-modal-bg:not(.hidden) .ok");
};
const why = async (e) => { throw new Error(e.message + " | alert: " + await w.alert() + " | modal: " + await w.evl(`(${modal}||{}).textContent||""`)); };
const sto = async () => (await w.state(OTC)).storage || {};
const stOf = async (o) => Number(((await sto()).st || {})[o] || 0);
const big = (v) => ({ $big: String(v) });
try {
  w.covers("fill", "fill_part", "arm", "bind", "release", "settle");
  w.check("setup: the order-book contract is deployed under the page's OTC_CID", !!OTC, JSON.stringify(w.CIDS));
  await w.signIn();
  await w.load(`!!document.querySelector('[data-mode="cross"]')`);
  await w.click('[data-mode="cross"]');
  await w.until("the order form", `!!document.getElementById("btnOtcPost") && !document.getElementById("otcPostCard").classList.contains("hidden")`);
  const net = await w.until("an ETH network offered", `(() => { const s = document.getElementById("otcNet"); const o = s && [...s.options].find((x) => /ETH/.test(x.textContent)); return o ? o.value : null; })()`);
  await w.set("otcNet", net);
  // the walker's own sell order: 3 NADO for 0.003 ETH (the maker seat, below)
  await w.set("otcNado", "3");
  await w.set("otcFAmt", "0.003");
  await w.set("otcFAddr", "0x" + "1".repeat(40));
  await w.set("otcExpiry", "9000");
  await w.until("Post enabled", `!document.getElementById("btnOtcPost").disabled`);
  await w.click("btnOtcPost");
  await answer("the post confirm");
  const p = await w.signed("post").catch(why);
  w.check("setup: the walker's sell order posts", p.ok, p.result);
  const o1 = Number(p.args[0]);

  // ---- the taker seat: two sell orders by the other player, posted with the same terms a page posts ----
  const bo1 = 5101, bo2 = 5102;
  for (const id of [bo1, bo2]) {
    const r = await w.apply({ contract: OTC, method: "post", args: [id, ...p.args.slice(1)] }, B);
    w.check(`setup: the other player's sell order #${id} is on the book`, (await stOf(id)) === 1, JSON.stringify(r));
  }
  await w.until("their order's Buy button", `!!document.querySelector('[data-otc="fillask"][data-o="${bo1}"]')`, 30000);
  await w.click(`[data-otc="fillask"][data-o="${bo1}"]`);
  await answer("how much to buy (all of it)");
  await answer("where the ETH is paid", "0x" + "2".repeat(40));
  const f = await w.signed("fill").catch(why);
  w.check("Buy (all of it) sends a fill the contract accepts", f.ok, f.result);
  w.check("...and the order is taken by the walker", (await stOf(bo1)) === 2 && String(((await sto()).taker || {})[bo1]) === w.ADDR, String(await stOf(bo1)));

  await w.until("the other order's Buy button", `!!document.querySelector('[data-otc="fillask"][data-o="${bo2}"]')`, 30000);
  await w.click(`[data-otc="fillask"][data-o="${bo2}"]`);
  await answer("how much to buy (a part)", "1");
  await answer("where the ETH is paid", "0x" + "2".repeat(40));
  const fp = await w.signed("fill_part").catch(why);
  w.check("Buy (a part) sends a fill_part the contract accepts", fp.ok, fp.result);
  const k0 = Number(fp.args[1]);
  w.check("...and a part of 1 NADO is the walker's, 2 NADO left on the order",
    Number(((await sto()).parent || {})[k0]) === bo2 && BigInt(((await sto()).taken || {})[bo2] || 0) === NADO, JSON.stringify(fp.args));

  // ---- the maker seat: the other player takes a part of the walker's order, with the args a page sends ----
  const k1 = 6201, k2 = 6202;
  const part = (k) => [o1, k, big(NADO), ...fp.args.slice(3, 5), "0.001"];
  const r1 = await w.apply({ contract: OTC, method: "fill_part", args: part(k1) }, B);
  w.check("setup: the other player took 1 NADO of the walker's order", (await stOf(k1)) === 2, JSON.stringify(r1));
  const a = await w.signed("arm", 60000).catch(why);
  w.check("the walker's page arms the part by itself (arm accepted)", a.ok, a.result);
  w.check("...and the part has its own hashlock", String(((await sto()).hvm || {})[k1] || "0") !== "0", "");

  await w.until("the part's 'I already locked it'", `!!document.querySelector('[data-otc="nadobind"][data-o="${k1}"]')`, 30000);
  await w.click(`[data-otc="nadobind"][data-o="${k1}"]`);
  await answer("the lock's transaction id", "ab".repeat(32));
  const bd = await w.signed("bind").catch(why);
  w.check("I already locked it sends a bind the contract accepts", bd.ok, bd.result);
  w.check("...and the lock is recorded on the part", String(((await sto()).hid || {})[k1] || "") !== "", "");

  const r2 = await w.apply({ contract: OTC, method: "fill_part", args: part(k2) }, B);
  w.check("setup: the other player took another 1 NADO", (await stOf(k2)) === 2, JSON.stringify(r2));
  const a2 = await w.signed("arm", 60000).catch(why);
  w.check("...which the walker's page arms too", a2.ok && Number(a2.args[0]) === k2, JSON.stringify(a2.args));
  await w.advance(605);                                // the fill window (otc.py FILL_WINDOW = 600) passes with no lock
  await w.until("the part's Release button", `!!document.querySelector('[data-otc="release"][data-o="${k2}"]')`, 40000);
  await w.click(`[data-otc="release"][data-o="${k2}"]`);
  await answer("the release confirm");
  const rl = await w.signed("release").catch(why);
  w.check("Release sends a release the contract accepts", rl.ok, rl.result);
  w.check("...and the part's NADO is back on the walker's order", BigInt(((await sto()).taken || {})[o1] || 0) === NADO, String(((await sto()).taken || {})[o1]));

  // the swap completes on L1: the counterparty claims the bound NADO lock, which makes the secret public — and the
  // walker's page then settles the part on the book by itself (value-free, signed in the background)
  const hid = String(((await sto()).hid || {})[k1] || "");
  await w.htlc(hid, { id: hid, status: "claimed" });
  const se = await w.signed("settle", 60000).catch(why);
  w.check("once the lock is claimed, the walker's page settles the part (settle accepted)", se.ok && Number(se.args[0]) === k1, se.result);
  w.check("...and the part is settled on the contract", (await stOf(k1)) === 3, String(await stOf(k1)));
} catch (e) { await w.abort(e); }
await w.finish();
