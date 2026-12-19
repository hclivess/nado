// Battleship, every action as a player against the real contract (tests/_dapp_node.py). The opponent is a second
// address applied straight to the contract; my side is only clicks — plus what the page signs ON ITS OWN by design:
// answering a shot fired at me (auto-answer) and revealing my fleet to collect a decided win (auto-claim) have no
// button, so the walk proves the page sends them and the contract accepts them.
//   daily:  the page seeds today's Daily Salvo by itself (anchor: pin, then resolve) -> Daily Salvo tab -> fire
//           until the fleet is sunk or the budget is spent -> Post
//   game A: the opponent opens -> I join from the shared link -> they fire first -> my page answers -> I aim and
//           Fire -> they never call my shot -> past the clock I claim the pot (timeout) -> the page claims it (claim)
//   game B: Open a battle -> the opponent joins -> I Resign -> they never reveal their fleet -> I take the pot (forfeit)
//   game C: Open a battle -> Cancel
// Why: tests/test_every_dapp_action_is_walked_in_a_browser.py.
import { startWalk, realAddress, REFUSED } from "./_dapp_walk.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WINDOW = 600;                                       // execnode/games/battleship.py: move clock + claim window
const w = await startWalk({ page: "battleship", game: "battleship", name: import.meta.url });
if (!w) process.exit(0);
w.covers("anchor", "post", "join", "answer", "fire", "timeout", "claim", "open", "resign", "forfeit", "cancel");
const visible = (id) => `(() => { const b = document.getElementById(${JSON.stringify(id)}); return !!b && !b.classList.contains("hidden") && !b.disabled; })()`;
const status = `(document.getElementById("gStatus") || {}).textContent || ""`;
try {
  const B = realAddress("cd");
  await w.fund(B, 100n * 10n ** 10n);
  await w.signIn("battleship");
  await w.load(visible("btnOpen"));

  // ---- the Daily Salvo (first: the long clock advances below move the chain clock to another UTC day) ----
  const a1 = await w.signed("anchor", 30000);
  w.check("the page pins today's Daily Salvo anchor by itself (accepted)", a1.ok, a1.result);
  await w.advance(5);
  const a2 = await w.signed("anchor", 60000);
  w.check("...and resolves it once the pinned block exists (accepted)", a2.ok, a2.result);
  await w.clickText(/Daily Salvo/, "#modeBar");
  await w.until("today's salvo grid", `!!document.querySelector("#dailyGrid [data-dfire]")`, 40000);
  for (let i = 0; i < 120; i++) {
    if (await w.evl(`!!document.getElementById("sdkDailyPost")`)) break;
    await w.click("#dailyGrid [data-dfire]");
    await sleep(40);
  }
  await w.click("sdkDailyPost");
  const p = await w.signed("post");
  w.check("posting the finished salvo sends a claim the contract accepts", p.ok, p.result);
  await w.clickText(/Play for stakes/, "#modeBar");

  // ---- game A: join a shared game, answer, fire, timeout, claim ----
  const gA = 4242;
  const oa = await w.apply({ method: "open", args: [gA, 777], value: 10000000000 }, B);
  w.check("(setup) the opponent opens a game", !REFUSED.test(oa.result), oa.result);
  await w.load(`/Open seat/.test(${status})`, 30000, "/?game=" + gA);
  await w.until("Join", `!document.getElementById("joinRow").classList.contains("hidden") && ${visible("btnJoinGame")}`, 20000);
  await w.click("btnJoinGame");
  const jn = await w.signed("join");
  w.check("Join from a shared game link (fleet placed) sends a join the contract accepts", jn.ok, jn.result);
  const f1 = await w.apply({ method: "fire", args: [gA, 0] }, B);
  w.check("(setup) the opponent, who opened, fires first", !REFUSED.test(f1.result), f1.result);
  const an = await w.signed("answer", 60000);
  w.check("my page answers the shot fired at me with a proof the contract accepts", an.ok, an.result);
  await w.until("my turn to fire", `/Your turn/i.test(${status})`, 40000);
  await w.click("#enemyGrid [data-fire]");
  await w.until("Fire", visible("btnFire"), 10000);
  await w.click("btnFire");
  const fr = await w.signed("fire");
  w.check("aiming at an enemy cell and pressing Fire is accepted", fr.ok, fr.result);
  await w.advance(WINDOW + 5);                            // they never call my shot
  await w.until("the stalled-game claim", visible("btnTimeout"), 40000);
  await w.click("btnTimeout");
  const to = await w.signed("timeout");
  w.check("past the clock, claiming the stalled pot is accepted", to.ok, to.result);
  const cl = await w.signed("claim", 60000);
  w.check("the page then reveals my fleet to collect, and the contract's tree rebuild accepts it", cl.ok, cl.result);

  // ---- game B: open, resign, forfeit ----
  await w.load(visible("btnOpen"));
  await w.set("stakeAmt", "1");
  await w.click("btnOpen");
  const ob = await w.signed("open");
  w.check("Open a battle sends a staked open the contract accepts", ob.ok, ob.result);
  const gB = Number(ob.args[0]);
  const jb = await w.apply({ method: "join", args: [gB, 888], value: ob.value }, B);
  w.check("(setup) the opponent joins", !REFUSED.test(jb.result), jb.result);
  await w.until("Resign", visible("btnResign"), 40000);
  await w.click("btnResign");
  const rs = await w.signed("resign");
  w.check("Resign sends a resign the contract accepts", rs.ok, rs.result);
  await w.advance(WINDOW + 5);                            // the winner never reveals a valid fleet
  await w.until("the unrevealed-pot claim", visible("btnForfeit"), 40000);
  await w.click("btnForfeit");
  const ff = await w.signed("forfeit");
  w.check("past the claim window, taking the unrevealed pot is accepted", ff.ok, ff.result);

  // ---- game C: open, cancel ----
  await w.load(visible("btnOpen"));
  await w.click("btnOpen");
  const oc = await w.signed("open");
  w.check("a second Open a battle is accepted too", oc.ok, oc.result);
  await w.until("Cancel", visible("btnCancel"), 40000);
  await w.click("btnCancel");
  const cc = await w.signed("cancel");
  w.check("Cancel refunds an unjoined game (the contract accepts it)", cc.ok, cc.result);
} catch (e) { await w.abort(e); process.exit(1); }
await w.finish();
