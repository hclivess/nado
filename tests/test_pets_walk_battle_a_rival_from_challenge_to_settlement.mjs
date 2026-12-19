/* Pets, walked against the REAL contract: the arena journey — challenge a rival's pet and withdraw it, accept a rival's
 * challenge and see this browser reveal its secret on its own, settle the battle, and reclaim the stakes of a battle
 * nobody revealed in time.
 * tests/_dapp_walk.mjs runs the page in Chromium with tests/_dapp_node.py executing every click. The RIVAL's moves (their
 * pets, their challenge, their reveal) are w.apply setup; so is one accept made "from another browser" (w.apply as me),
 * which is exactly the battle this browser holds no secret for and the one that ends in a refund.
 * Run: node tests/test_pets_walk_battle_a_rival_from_challenge_to_settlement.mjs
 */
import { startWalk, realAddress } from "./_dapp_walk.mjs";
const w = await startWalk({ page: "pets", game: "pets", name: import.meta.url });
if (!w) process.exit(0);
const NADO = 10 ** 10;
const ok = (r) => !/^(revert|skip|error)/i.test(r.result || "");
const RIVAL = realAddress("cd");
// the rival's commitment: algHashn([secret]) (static/nadodapp.js) is hashWords over the word — the BLAKE2s word hash of
// static/blake2s.js, the same function the page commits with and the VM's HASH (execnode/zkvm2.hash_words)
const { hashWords } = await import("../static/blake2s.js");
const commitOf = (secret) => hashWords([BigInt(secret)]).toString();
const big = (v) => ({ $big: String(v) });
try {
  w.covers("challenge", "cancel_battle", "accept", "reveal_battle", "resolve_battle", "refund_battle");
  await w.fund(RIVAL, 100 * NADO);
  for (const pid of [401, 402]) w.check(`setup: my egg #${pid}`, ok(await w.apply({ method: "mint", args: [pid], value: NADO })));
  for (const pid of [501, 502, 503]) w.check(`setup: the rival's egg #${pid}`, ok(await w.apply({ method: "mint", args: [pid], value: NADO }, RIVAL)));
  await w.advance(3);
  for (const pid of [401, 402, 501, 502, 503]) w.check(`setup: #${pid} hatched`, ok(await w.apply({ method: "hatch", args: [pid] })));
  await w.signIn();

  // ---- challenge the rival's #501 with my #401, then withdraw it
  await w.load(`!!document.getElementById("btnChallenge")`, 30000, "/?pet=501");
  await w.until("my fighters offered", `(() => { const s = document.getElementById("myPetSel"); return s && s.offsetParent !== null && [...s.options].some((o) => o.value === "401"); })()`);
  await w.set("myPetSel", "401");
  await w.press("btnChallenge");
  const ch = await w.signed("challenge");
  w.check("Challenge sends a committed challenge the contract accepts", ch.ok && JSON.stringify(ch.args[3]) !== "0", ch.result);
  await w.load(`!!document.getElementById("btnMint")`);
  await w.press(`#battleList [data-cxl]`);
  const cx = await w.signed("cancel_battle");
  w.check("Withdraw cancels the open challenge, accepted", cx.ok, cx.result);

  // ---- the rival challenges my #402; I accept, my browser reveals by itself, the rival reveals, I settle
  const SR = 123456789;
  w.check("setup: the rival challenges #402 with #502",
    ok(await w.apply({ method: "challenge", args: [7001, 502, 402, big(commitOf(SR))] }, RIVAL)));
  await w.load(`!!document.getElementById("btnMint")`);
  await w.press(`#battleList [data-acc="7001"]`);
  const ac = await w.signed("accept");
  w.check("Accept the battle commits my secret, accepted", ac.ok && JSON.stringify(ac.args[1]) !== "0", ac.result);
  await w.load(`!!document.getElementById("btnMint")`);
  const rv = await w.signed("reveal_battle", 40000);
  w.check("...and this browser reveals its secret without a tap, accepted", rv.ok, rv.result);
  w.check("setup: the rival reveals theirs", ok(await w.apply({ method: "reveal_battle", args: [7001, big(SR)] }, RIVAL)));
  await w.load(`!!document.getElementById("btnMint")`, 30000, "/?battle=7001");
  await w.press("btnResolve");
  const rs = await w.signed("resolve_battle");
  w.check("Settle runs the duel on-chain, accepted", rs.ok, rs.result);

  // ---- a battle accepted from ANOTHER browser (no secret here) that nobody revealed: reclaim the stakes
  const SR2 = 987654321;
  w.check("setup: the rival challenges #401 with #503, staking 1 NADO",
    ok(await w.apply({ method: "challenge", args: [7002, 503, 401, big(commitOf(SR2))], value: NADO }, RIVAL)));
  w.check("setup: I accept it from another browser", ok(await w.apply({ method: "accept", args: [7002, big(commitOf(55555))], value: NADO })));
  await w.advance(1201);                         // REVEAL_WINDOW passes with neither secret on chain
  await w.load(`!!document.getElementById("btnMint")`);
  await w.press(`#battleList [data-view="7002"]`);
  await w.press("btnRefundBattle");
  const rf = await w.signed("refund_battle");
  w.check("Reclaim the stakes voids the unrevealed battle, accepted", rf.ok, rf.result);
} catch (e) { await w.abort(e); }
await w.finish();
