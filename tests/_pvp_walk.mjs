/* The walk every staked 2-player board game on the PvP scaffold owes (static/pvpgame.js + board-daily-ui.js): tic-tac-toe,
 * connect four, reversi. Not a test itself — each page has its own test_<page>_walk_*.mjs that calls this with the page's
 * cell selectors, so a page that drifts from the scaffold fails under its own name.
 *
 * Every action is a real click on the page, signed by the walk's wallet and judged by the REAL contract
 * (tests/_dapp_node.py); the opponent is a second address whose moves are applied straight to the contract.
 *   game 1: Open (stake) -> the opponent joins -> my first move from a board tap -> Resign
 *   game 2: Open -> Cancel (refund)
 *   game 3: the opponent opens -> I open the shared link -> Join -> they stall past the move clock -> claim the pot
 *   daily:  ?mode=daily seeds the day on-chain by itself (anchor: pin, then resolve) -> play the run by taps -> Post
 */
import { startWalk, realAddress, REFUSED } from "./_dapp_walk.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function pvpWalk({ page, game, slug, name, myCell, theirMove, moveClock }) {
  const w = await startWalk({ page, game, name });
  if (!w) process.exit(0);
  w.covers("open", "join", "move", "resign", "cancel", "abort", "anchor", "post");
  const tryClickText = async (re, within, ms = 25000) => {
    const t0 = Date.now(); let last;
    while (Date.now() - t0 < ms) { try { await w.clickText(re, within); return; } catch (e) { last = e; } await sleep(300); }
    throw last;
  };
  try {
    const B = realAddress("cd");
    await w.fund(B, 100n * 10n ** 10n);
    await w.signIn(slug);
    await w.load(`(() => { const c = document.getElementById("opencard"); return c && !c.classList.contains("hidden"); })()`);

    // ---- game 1: open, they join, my move from the board, resign ----
    await w.set("stakeAmt", "1");
    await w.click("btnNewGame");
    const o = await w.signed("open");
    w.check("Open sends a staked open the contract accepts", o.ok, o.result);
    const g1 = Number(o.args[0]);
    const j = await w.apply({ method: "join", args: [g1], value: o.value }, B);
    w.check("(setup) the opponent joins game 1", !REFUSED.test(j.result), j.result);
    await w.until("my turn on the board", `!!document.querySelector(${JSON.stringify(myCell)}) && !!document.querySelector("#verdict .yourturn")`);
    await w.click(myCell);
    const m = await w.signed("move");
    w.check("a tap on the board sends a move the contract accepts", m.ok, m.result);
    w.check("...bound to the ply the board showed (0)", Number(m.args[m.args.length - 1]) === 0, JSON.stringify(m.args));
    const t = await w.apply({ method: "move", args: [g1, theirMove, 1] }, B);
    w.check("(setup) the opponent answers", !REFUSED.test(t.result), t.result);
    await tryClickText(/Resign/, "#gameActions");
    const r = await w.signed("resign");
    w.check("Resign sends a resign the contract accepts", r.ok, r.result);
    await w.until("the page shows game 1 settled", `/wins the pot/i.test(document.getElementById("verdict").textContent)`);

    // ---- game 2: open, then cancel before anyone joins ----
    await w.click("btnNewGame");
    const o2 = await w.signed("open");
    w.check("a second Open is accepted too", o2.ok, o2.result);
    await tryClickText(/Cancel/, "#gameActions");
    const c = await w.signed("cancel");
    w.check("Cancel refunds an unjoined game (the contract accepts it)", c.ok, c.result);

    // ---- game 3: their open, my join from the shared link, their stall, my timeout claim ----
    const g3 = 4242;
    const ob = await w.apply({ method: "open", args: [g3], value: o.value }, B);
    w.check("(setup) the opponent opens game 3", !REFUSED.test(ob.result), ob.result);
    await w.load(`!!document.getElementById("gameActions")`, 30000, "/?game=" + g3);
    await tryClickText(/Join/, "#gameActions");
    const jn = await w.signed("join");
    w.check("Join from a shared game link sends a join the contract accepts", jn.ok, jn.result);
    await w.until("game 3 running", `/Waiting for/i.test(document.getElementById("verdict").textContent)`);
    await w.advance(moveClock + 5);
    await tryClickText(/timed out/, "#gameActions");
    const ab = await w.signed("abort");
    w.check("an opponent past the move clock: the claim the page offers is accepted", ab.ok, ab.result);

    // ---- the free daily: seeding drives itself, the run is played by taps, the score is posted ----
    await w.load(null, 30000, "/?mode=daily");
    const a1 = await w.signed("anchor", 30000);
    w.check("opening the daily pins today's anchor (accepted)", a1.ok, a1.result);
    await w.advance(5);
    const a2 = await w.signed("anchor", 60000);
    w.check("...and resolves it once the pinned block exists (accepted)", a2.ok, a2.result);
    await w.until("the daily board", `!!document.querySelector("#dailyPlay [data-dmv]")`, 30000);
    for (let i = 0; i < 80; i++) {
      const done = await w.evl(`!!document.getElementById("sdkDailyPost")`);
      if (done) break;
      await w.click("#dailyPlay [data-dmv]");
      await sleep(150);
    }
    await w.click("sdkDailyPost");
    const p = await w.signed("post");
    w.check("posting the finished run sends a claim the contract accepts", p.ok, p.result);
  } catch (e) { return w.abort(e); }
  return w.finish();
}
