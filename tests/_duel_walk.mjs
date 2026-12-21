/* The walk every staked 1v1 duel owes (static/duelgame.js and chess.js share its button ids: btnNew, btnDraw, btnResign,
 * btnCancel, btnJoinGame, btnAbort): chess, pool, stormhold, scrapline. Not a test itself — each page has its own
 * test_<page>_walk_*.mjs that passes the page's own move gesture, so a page that drifts fails under its own name.
 *
 * Every action is a real click on the page, signed by the walk's wallet and judged by the REAL contract
 * (tests/_dapp_node.py); the opponent is a second address whose actions are applied straight to the contract.
 *   game 1: New game (stake) -> the opponent joins -> my move by the page's own gesture -> Offer draw -> Resign
 *   game 2: New game -> Cancel (refund)
 *   game 3: the opponent opens -> I open the shared link -> Join -> they stall past the move clock -> claim the refund
 *
 * o.myMove(w)          clicks the page's gesture for one move when the page says "YOUR MOVE"
 * o.theirFirst         enc the opponent plays at ply 0 if the rack/seed gave THEM the first turn (else unused)
 * o.openArgs / joinArgs extra args the OPPONENT's open/join carry (stormhold's kingdom cfg + commit)
 * o.moveClock          blocks past the last action before the refund opens
 * o.after(w)           more journeys on the same page (dailies), run before game 3's long clock advance
 */
import { startWalk, realAddress, REFUSED } from "./_dapp_walk.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function duelWalk(o) {
  const w = await startWalk({ page: o.page, game: o.game || o.page, name: o.name });
  if (!w) process.exit(0);
  w.covers("open", "join", "move", "agree", "resign", "cancel", "abort", ...(o.covers || []));
  const visible = (id) => `(() => { const b = document.getElementById(${JSON.stringify(id)}); return !!b && !b.classList.contains("hidden") && !b.disabled; })()`;
  const status = () => w.evl(`(document.getElementById("gStatus") || {}).textContent || ""`);
  try {
    const B = realAddress("cd");
    await w.fund(B, 100n * 10n ** 10n);
    await w.signIn(o.slug);
    await w.load(visible("btnNew"));

    // ---- game 1 ----
    await w.set("stakeAmt", "1");
    await w.click("btnNew");
    const op = await w.signed("open");
    w.check("New game sends a staked open the contract accepts", op.ok, op.result);
    const g1 = Number(op.args[0]);
    const j = await w.apply({ method: "join", args: [g1, ...(o.joinArgs ? o.joinArgs(g1) : [])], value: op.value }, B);
    w.check("(setup) the opponent joins game 1", !REFUSED.test(j.result), j.result);
    await w.advance(4);                                      // the join-time seed block (GAP) exists
    await w.until("the page names whose move it is", `/YOUR MOVE|waiting for/i.test(document.getElementById("gStatus").textContent)`, 40000);
    if (!/YOUR MOVE/i.test(await status())) {
      const t = await w.apply({ method: "move", args: [g1, o.theirFirst, 0] }, B);
      w.check("(setup) the opponent takes the first turn the seed gave them", !REFUSED.test(t.result), t.result);
      await w.until("my move", `/YOUR MOVE/i.test(document.getElementById("gStatus").textContent)`, 40000);
    }
    await o.myMove(w);
    const m = await w.signed("move");
    w.check("my move from the page's own gesture is accepted by the contract", m.ok, m.result);
    await w.until("Offer draw", visible("btnDraw"), 30000);
    await w.click("btnDraw");
    const ag = await w.signed("agree");
    w.check("Offer draw sends agree(draw) the contract accepts", ag.ok && Number(ag.args[1]) === 3, ag.result + " " + JSON.stringify(ag.args));
    await w.until("Resign", visible("btnResign"), 30000);
    await w.click("btnResign");
    const r = await w.signed("resign");
    w.check("Resign sends a resign the contract accepts", r.ok, r.result);

    // ---- game 2 ----
    await w.until("New game", visible("btnNew"), 30000);
    await w.click("btnNew");
    const o2 = await w.signed("open");
    w.check("a second New game is accepted too", o2.ok, o2.result);
    await w.until("Cancel", visible("btnCancel"), 30000);
    await w.click("btnCancel");
    const c = await w.signed("cancel");
    w.check("Cancel refunds an unjoined game (the contract accepts it)", c.ok, c.result);

    // the page's own extra journeys (a daily) run HERE, before game 3's long advance: the chain clock follows the
    // blocks (7 s each), so 14,400 blocks later it is a different UTC day and a today-only anchor reverts.
    if (o.after) await o.after(w, { B, sleep });

    // ---- game 3 ----
    const g3 = 4242;
    const ob = await w.apply({ method: "open", args: [g3, ...(o.openArgs ? o.openArgs(g3) : [])], value: op.value }, B);
    w.check("(setup) the opponent opens game 3", !REFUSED.test(ob.result), ob.result);
    await w.load(visible("btnJoinGame"), 30000, "/?game=" + g3);
    if (o.beforeJoin) await o.beforeJoin(w, g3);             // what the page shows a player before they stake
    await w.click("btnJoinGame");
    const jn = await w.signed("join");
    w.check("Join from a shared game link sends a join the contract accepts", jn.ok, jn.result);
    await w.advance(o.moveClock + 10);
    await w.until("the stalled-game refund", visible("btnAbort"), 40000);
    await w.click("btnAbort");
    const ab = await w.signed("abort");
    w.check("past the move clock, the refund the page offers is accepted", ab.ok, ab.result);

  } catch (e) { return w.abort(e); }
  return w.finish();
}
