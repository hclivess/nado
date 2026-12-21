// Hexholm, every table action clicked as a player against the real contract (tests/_dapp_node.py):
//   table 1: New table (2 seats, stake) -> the opponent takes the other seat -> my founding placement, tapped on the
//            island (a corner, then its road) -> Resign
//   table 2: New table -> Dissolve (refund all)
//   daily:   "Daily island" seeds the day on-chain by itself (anchor: pin, then resolve), the 12-turn island is played
//            by taps to the end, and the score is posted
//   table 3: the opponent opens a 3-seat table -> I take a seat from the shared link -> Leave table (refund)
//   table 4: the opponent opens -> I join from the link -> they stall past the move clock -> Claim timeout refund
// agree and reveal are left in the guard's GAPS: the page offers them only once the engine has a 10-point winner.
// Why: tests/test_every_dapp_action_is_walked_in_a_browser.py.
import { startWalk, realAddress, REFUSED } from "./_dapp_walk.mjs";
import * as E from "../static/hexholm-engine.js";
import { prng, pickMove } from "../static/hexholm-bot.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOVE_CLOCK = 14400;
const w = await startWalk({ page: "hexholm", game: "hexholm", name: import.meta.url });
if (!w) process.exit(0);
w.covers("open", "join", "move", "resign", "cancel", "leave", "abort", "anchor", "post");
const visible = (id) => `(() => { const b = document.getElementById(${JSON.stringify(id)}); return !!b && !b.classList.contains("hidden") && !b.disabled; })()`;
const yourMove = `/YOUR MOVE/i.test(document.getElementById("gStatus").textContent)`;
try {
  const B = realAddress("cd");
  await w.fund(B, 100n * 10n ** 10n);
  await w.signIn("hexholm");
  await w.load(visible("btnNew"));

  // ---- table 1 ----
  await w.set("stakeAmt", "1");
  await w.evl(`(() => { const s = document.getElementById("capSel"); s.value = "2"; s.dispatchEvent(new Event("change")); })()`);
  await w.click("btnNew");
  const op = await w.signed("open");
  w.check("New table sends a staked 2-seat open the contract accepts", op.ok && Number(op.args[1]) === 2, op.result + " " + JSON.stringify(op.args));
  const g1 = Number(op.args[0]);
  const j = await w.apply({ method: "join", args: [g1, 12345], value: op.value }, B);
  w.check("(setup) the opponent takes the second seat", !REFUSED.test(j.result), j.result);
  await w.advance(6);                                      // the layout height KH and the first seed block exist
  // open rules (#249): the table id picks the first seat, and the page picks a random id — when the opponent founds
  // first, they place (stead + road, legal moves from the shared bot) until it is my turn, as a real opponent would
  {
    const recs = [], rnd = prng("walk-opponent");
    for (let i = 0; i < 6; i++) {
      const st = E.replay(0n, recs, { cap: 2, open: true, gid: g1 });
      if (!E.actorsNow(st).includes(2) || E.actorsNow(st).includes(1)) break;
      const enc = pickMove(st, 2, rnd);
      const mv = await w.apply({ method: "move", args: [g1, enc, recs.length] }, B);
      w.check("(setup) the opponent's founding placement is accepted", !REFUSED.test(mv.result), mv.result);
      recs.push({ enc, side: 2 });
    }
  }
  await w.until("my founding turn", yourMove, 40000);
  // the founding placement, as a player taps it: a corner of the island, then a road beside it
  await w.until("the island's legal corners", `!!document.querySelector("#board .tgt.legal[data-v]")`, 20000);
  await w.click("#board .tgt.legal[data-v]");
  await w.until("the roads beside that corner", `!!document.querySelector("#board .tgt.legal[data-e]")`, 20000);
  await w.click("#board .tgt.legal[data-e]");
  const m = await w.signed("move");
  w.check("the founding placement tapped on the island is accepted by the contract", m.ok, m.result);
  await w.until("Resign", visible("btnResign"), 30000);
  await w.click("btnResign");
  const r = await w.signed("resign");
  w.check("Resign sends a resign the contract accepts", r.ok, r.result);

  // ---- table 2 ----
  await w.until("New table", visible("btnNew"), 30000);
  await w.click("btnNew");
  const o2 = await w.signed("open");
  w.check("a second New table is accepted too", o2.ok, o2.result);
  await w.until("Dissolve", visible("btnCancel"), 30000);
  await w.click("btnCancel");
  const c = await w.signed("cancel");
  w.check("Dissolve refunds an unfilled table (the contract accepts it)", c.ok, c.result);

  // ---- the daily island (before the long clock advance: 14,400 blocks later the chain clock is another UTC day) ----
  await w.load(visible("btnDaily"));
  await w.click("btnDaily");
  const a1 = await w.signed("anchor", 30000);
  w.check("Daily island pins today's anchor (accepted)", a1.ok, a1.result);
  await w.advance(5);
  const a2 = await w.signed("anchor", 60000);
  w.check("...and resolves it once the pinned block exists (accepted)", a2.ok, a2.result);
  await w.until("the daily island", `!!document.getElementById("btnPracExit") && !document.getElementById("btnPracExit").classList.contains("hidden")`, 40000);
  // play as a player would: place the founding pieces, roll, move the Marauder / discard when a 7 asks, end the turn
  for (let i = 0; i < 600; i++) {
    const st = await w.evl(`(() => {
      const vis = (id) => { const b = document.getElementById(id); return !!b && !b.classList.contains("hidden") && !b.disabled; };
      if (vis("btnPracPost")) return "post";
      if (document.querySelector("#discardBar [data-d='1']:not([disabled])")) return "disc+";
      if (vis("bDisc")) return "disc";
      if (document.querySelector("[data-vic]")) return "vic";
      if (document.querySelector("#board .tgt.legal[data-v]")) return "v";
      if (document.querySelector("#board .tgt.legal[data-e]")) return "e";
      if (document.querySelector("#board .tgt.legal[data-h]")) return "h";
      if (vis("bRoll")) return "roll";
      if (vis("bEnd")) return "end";
      return "wait"; })()`);
    if (st === "post") break;
    else if (st === "disc+") await w.click("#discardBar [data-d='1']:not([disabled])");
    else if (st === "disc") await w.click("bDisc");
    else if (st === "vic") await w.click("[data-vic]");
    else if (st === "v") await w.click("#board .tgt.legal[data-v]");
    else if (st === "e") await w.click("#board .tgt.legal[data-e]");
    else if (st === "h") await w.click("#board .tgt.legal[data-h]");
    else if (st === "roll") await w.click("bRoll");
    else if (st === "end") await w.click("bEnd");
    else await sleep(200);
    await sleep(60);
  }
  await w.until("Post my score", visible("btnPracPost"), 20000);
  await w.click("btnPracPost");
  const p = await w.signed("post");
  w.check("posting the finished daily island sends a claim the contract accepts", p.ok, p.result);

  // ---- table 3: leave a seat ----
  const g3 = 4243;
  const ob3 = await w.apply({ method: "open", args: [g3, 3, 23456], value: op.value }, B);
  w.check("(setup) the opponent opens a 3-seat table", !REFUSED.test(ob3.result), ob3.result);
  await w.load(visible("btnJoinGame"), 30000, "/?game=" + g3);
  await w.click("btnJoinGame");
  const j3 = await w.signed("join");
  w.check("Take a seat from a shared table link sends a join the contract accepts", j3.ok, j3.result);
  await w.until("Leave table", visible("btnLeave"), 40000);
  await w.click("btnLeave");
  const lv = await w.signed("leave");
  w.check("Leave table (refund) before the table fills is accepted", lv.ok, lv.result);

  // ---- table 4: the stalled-game refund ----
  const g4 = 4242;
  const ob = await w.apply({ method: "open", args: [g4, 2, 34567], value: op.value }, B);
  w.check("(setup) the opponent opens table 4", !REFUSED.test(ob.result), ob.result);
  await w.load(visible("btnJoinGame"), 30000, "/?game=" + g4);
  await w.click("btnJoinGame");
  const jn = await w.signed("join");
  w.check("Join from a shared table link is accepted", jn.ok, jn.result);
  await w.advance(MOVE_CLOCK + 10);
  await w.until("Claim timeout refund", visible("btnAbort"), 40000);
  await w.click("btnAbort");
  const ab = await w.signed("abort");
  w.check("past the move clock, the refund the page offers is accepted", ab.ok, ab.result);
} catch (e) { await w.abort(e); process.exit(1); }
await w.finish();
