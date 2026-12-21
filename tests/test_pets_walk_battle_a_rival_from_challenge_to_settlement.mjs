/* Pets, walked against the REAL contract: the arena journey — challenge a rival's pet and withdraw it, then see a rival's
 * challenge with its whole result shown BEFORE staking, accept it, and find it settled by that one accept.
 * #249: battles are open — the duel is HASH(0 + 0 + bid) over the two pets' stats, so the page computes the result before
 * anyone stakes and accept passes it as its commit; the contract settles inline (or refunds both stakes if a pet's stats
 * moved in between). No secret, no reveal, no separate settle, no reclaim.
 * tests/_dapp_walk.mjs runs the page in Chromium with tests/_dapp_node.py executing every click. The RIVAL's moves (their
 * pets, their challenge) are w.apply setup.
 * Run: node tests/test_pets_walk_battle_a_rival_from_challenge_to_settlement.mjs
 */
import { startWalk, realAddress, eggPrice } from "./_dapp_walk.mjs";
const w = await startWalk({ page: "pets", game: "pets", name: import.meta.url });
if (!w) process.exit(0);
const NADO = 10 ** 10;
const ok = (r) => !/^(revert|skip|error)/i.test(r.result || "");
const RIVAL = realAddress("cd");
try {
  w.covers("challenge", "cancel_battle", "accept");
  await w.fund(RIVAL, 100 * NADO);
  for (const pid of [401, 402]) w.check(`setup: my egg #${pid}`, ok(await w.apply({ method: "mint", args: [pid], value: eggPrice(pid) })));
  for (const pid of [501, 502]) w.check(`setup: the rival's egg #${pid}`, ok(await w.apply({ method: "mint", args: [pid], value: eggPrice(pid) }, RIVAL)));
  await w.advance(3);
  for (const pid of [401, 402, 501, 502]) w.check(`setup: #${pid} hatched`, ok(await w.apply({ method: "hatch", args: [pid] })));
  await w.signIn();

  // ---- challenge the rival's #501 with my #401, then withdraw it
  await w.load(`!!document.getElementById("btnChallenge")`, 30000, "/?pet=501");
  await w.until("my fighters offered", `(() => { const s = document.getElementById("myPetSel"); return s && s.offsetParent !== null && [...s.options].some((o) => o.value === "401"); })()`);
  await w.set("myPetSel", "401");
  await w.press("btnChallenge");
  const ch = await w.signed("challenge");
  w.check("Challenge sends an open challenge (no secret) the contract accepts", ch.ok && JSON.stringify(ch.args[3]) === "0", ch.result + " " + JSON.stringify(ch.args));
  await w.load(`!!document.getElementById("btnMint")`);
  await w.press(`#battleList [data-cxl]`);
  const cx = await w.signed("cancel_battle");
  w.check("Withdraw cancels the open challenge, accepted", cx.ok, cx.result);

  // ---- the rival challenges my #402 staking 1 NADO: the arena shows who wins BEFORE I stake; one accept settles it
  w.check("setup: the rival challenges #402 with #502, staking 1 NADO",
    ok(await w.apply({ method: "challenge", args: [7001, 502, 402, 0], value: NADO }, RIVAL)));
  await w.load(`!!document.getElementById("btnMint")`, 30000, "/?battle=7001");
  await w.until("the arena's verdict", `/\\S/.test((document.getElementById("arenaVerdict") || {}).textContent || "")`);
  const before = await w.evl(`document.getElementById("arenaVerdict").textContent`);
  w.check("the arena names the winner before anyone accepts", /beats/.test(before), before);
  await w.load(`!!document.getElementById("btnMint")`);
  await w.press(`#battleList [data-acc="7001"]`);
  const ac = await w.signed("accept");
  w.check("Accept passes the shown result and the contract settles it in the same call", ac.ok && JSON.stringify(ac.args[1]) !== "0", ac.result + " " + JSON.stringify(ac.args));
  await w.load(`!!document.getElementById("btnMint")`);
  await w.until("the settled row", `/won/.test((document.getElementById("battleList") || {}).textContent || "")`);
  const row = await w.evl(`document.getElementById("battleList").textContent`);
  const winner = before.match(/^If accepted: (.+?) beats/);
  w.check("...and the battle list shows the winner the arena named", !!winner && row.includes(winner[1] + " won"), before + " | " + row);
} catch (e) { await w.abort(e); }
await w.finish();
