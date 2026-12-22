/* #249: Minelayer walked from a click to the contract's verdict.
 *   practice: a scattered field cleared in four turns — nothing signed
 *   game 1: lay 7 mines -> stake -> the opponent takes the seat -> four turns each, the page answering from the seal ->
 *           both fields open -> the pot is paid; and in the middle a browser that lost the seal takes the code back
 *   game 2: a rematch, cancelled before anyone joins (the stake comes back)
 *   game 3: the opponent opens -> I follow the shared link, lay, pick, take the seat -> they stay away -> claim
 *   game 4: the same way in, and I resign
 */
import { startWalk, realAddress, REFUSED } from "./_dapp_walk.mjs";
import { hashWords } from "../static/blake2s.js";
import * as R from "../static/minelayerrules.js";

const w = await startWalk({ page: "minelayer", game: "minelayer", name: "minelayer walk" });
if (!w) process.exit(0);
w.covers("open", "join", "move", "reveal", "timeout", "cancel", "resign");
const visible = (id) => `(() => { const b = document.getElementById(${JSON.stringify(id)}); return !!b && !!b.offsetParent && !b.disabled; })()`;
const text = (id) => w.evl(`(document.getElementById(${JSON.stringify(id)}) || {}).textContent || ""`);
const tap = async (box, cells) => { for (const i of cells) await w.evl(`document.querySelector('#${box}View .sq[data-i="${i}"]').click()`); };
const wide = `document.documentElement.scrollWidth <= innerWidth + 1`;
const sealOf = (g, x) => hashWords([R.TAG, BigInt(g), x]);

try {
  const B = realAddress("cd");
  await w.fund(B, 100n * 10n ** 10n);
  const said = async (what, method, args, value) => { const r = await w.apply({ method, args, ...(value == null ? {} : { value }) }, B); w.check("(setup) " + what, !REFUSED.test(r.result), r.result); };

  // ---- practice, before any wallet ----
  await w.load(visible("btnSolo"));
  // the lobby offers "open one above" only to somebody who has the control above (duelgame.js renderLobby)
  const lobby = `(document.getElementById("lobbyList")||{}).textContent`;
  await w.until("the empty lobby reads plainly to a visitor", `${lobby} === "No games yet."`, 20000);
  w.check("the whole page fits a phone's width", await w.evl(wide));
  await w.click("btnSolo");
  await w.until("the practice field", `document.querySelectorAll("#foeView .sq").length === 36`);
  w.check("nothing can be asked before a cell is picked", !(await w.evl(visible("btnSend"))));
  await tap("foe", [0, 1, 2, 3, 4, 5, 6, 7]);
  w.check("a turn takes seven cells at most", await w.evl(`document.querySelectorAll("#foeView .sq.on").length`) === 7);
  await w.shot("minelayer-practice");
  for (let t = 0; t < 4; t++) {
    if (t) await tap("foe", [7 * t, 7 * t + 1, 7 * t + 2]);
    await w.click("btnSend");
    await w.until("the answers", `document.querySelectorAll("#foeView .sq.safe, #foeView .sq.hit").length === ${7 + 3 * t}`);
  }
  w.check("after four turns the whole field is open", await w.evl(`document.querySelectorAll("#foeView .sq.mine, #foeView .sq.hit").length`) === 7);
  w.check("practice counts what the field shows", Number(await text("foeScore")) === await w.evl(`document.querySelectorAll("#foeView .sq.safe").length - 4 * document.querySelectorAll("#foeView .sq.hit").length`));
  await w.shot("minelayer-practice-done");

  // ---- game 1 ----
  await w.signIn("minelayer");
  await w.load(visible("btnNew"));
  await w.until("the empty lobby points a signed-in player at the button above", `/open one above/.test(${lobby})`, 20000);
  await w.click("btnNew");
  await w.until("the stake box", visible("stakeAmt"));
  const lay = [0, 1, 2, 3, 4, 5, 6];
  await tap("own", lay.slice(0, 6));
  w.check("six mines are not a field yet", !(await w.evl(visible("btnSend"))));
  await tap("own", lay.slice(6));
  await w.set("stakeAmt", "1");
  await w.shot("minelayer-lay");
  await w.click("btnSend");
  const op = await w.signed("open");
  w.check("sealing sends a staked open the contract accepts", op.ok, op.result);
  const g = Number(op.args[0]);
  await w.until("the invite", visible("shareLink"), 40000);
  w.check("my field stays in view while I wait", await w.evl(`document.querySelectorAll("#ownView .sq.mine").length`) === 7);
  await w.shot("minelayer-sealed");

  const foeLay = R.layoutOf([29, 30, 31, 32, 33, 34, 35]), foeX = foeLay + (987654321n << 36n);
  const foePicks = [[0, 10], [11, 12], [13], [14]], myPicks = [[0, 1, 2, 28], [6, 7, 8], [12, 13], [18]];
  let asked = R.picksWord(foePicks[0]), foeScore = 0;
  await said("the opponent lays a field, picks and takes the seat", "join", [g, sealOf(g, foeX), asked], op.value);
  for (let t = 0; t < 4; t++) {
    await w.until("my turn " + (t + 1), `!!document.querySelector("#foeView .sq:not([disabled])")`, 60000);
    if (t === 1) {
      // the seal is all that answers and opens my field: a browser that lost it takes the code back
      const LS = `Object.keys(localStorage).find((k) => k.endsWith("_seals"))`;
      const code = await w.evl(`BigInt(JSON.parse(localStorage.getItem(${LS}))["${g}:0"][0]).toString(16)`);
      await w.evl(`localStorage.setItem(${LS}, "{}")`);
      await w.load(visible("sealIn"), 40000, "/?game=" + g);
      w.check("without the seal nothing can be asked or opened", !(await w.evl(visible("btnSend"))) && !(await w.evl(visible("btnReveal"))));
      await w.set("sealIn", "12ab"); await w.click("btnUseCode");
      await w.until("the refusal of a wrong code", `/does not open/.test((document.getElementById("alertBar") || {}).textContent || "")`);
      await w.clearAlert();
      await w.set("sealIn", code); await w.click("btnUseCode");
      await w.until("the field is back", visible("btnCopySeal"));
    }
    await tap("foe", myPicks[t]);
    if (t === 2) await w.shot("minelayer-midgame");
    await w.click("btnSend");
    const mv = await w.signed("move");
    w.check(`turn ${t + 1}: the page's answers and picks are accepted`, mv.ok, mv.result);
    w.check(`turn ${t + 1}: it answered the truth about my field`, BigInt(mv.args[1]) === R.answersWord(R.layoutOf(lay), asked));
    foeScore += R.score(BigInt(mv.args[1]));
    const ans = R.answersWord(foeLay, BigInt(mv.args[2]));
    if (t < 3) { asked = R.picksWord(foePicks[t + 1]); await said("the opponent answers and asks", "move", [g, ans, asked, 2 * t + 2]); }
    else await said("the opponent opens their field", "reveal", [g, foeX, ans]);
  }
  await w.until("Open my field", visible("btnReveal"), 60000);
  await w.click("btnReveal");
  const rv = await w.signed("reveal");
  w.check("opening my field is accepted by the contract", rv.ok, rv.result);
  await w.until("the finished table", `/won/i.test(document.getElementById("gStatus").textContent)`, 60000);
  w.check("ten cells cleared are ten points; the opponent's score is theirs", (await text("foeScore")) === "10" && Number(await text("ownScore")) === foeScore, (await text("foeScore")) + " : " + (await text("ownScore")));
  w.check("both fields lie open at the end", await w.evl(`["foe", "own"].every((b) => document.querySelectorAll("#" + b + "View .sq.mine, #" + b + "View .sq.hit").length === 7)`));
  w.check("two boards still fit a phone's width", await w.evl(wide));
  await w.shot("minelayer-finished");

  // ---- game 2: a rematch keeps the stake; cancelled before anyone joined ----
  await w.click("btnRematch");
  await w.until("the rematch field", visible("btnScatter"), 30000);
  await w.click("btnScatter");
  w.check("scatter lays seven mines", await w.evl(`document.querySelectorAll("#ownView .sq.mine").length`) === 7);
  await w.click("btnSend");
  const o2 = await w.signed("open");
  w.check("a rematch opens at the same stake", o2.ok && String(o2.value) === String(op.value), o2.result + " " + o2.value);
  await w.until("Cancel", visible("btnCancel"), 40000);
  await w.click("btnCancel");
  const c = await w.signed("cancel");
  w.check("cancelling before anyone joined is accepted", c.ok, c.result);

  // ---- games 3 and 4: in through the shared link ----
  const takeSeat = async (id) => {
    await said("the opponent opens game " + id, "open", [id, sealOf(id, foeX)], op.value);
    await w.load(visible("btnScatter"), 40000, "/?game=" + id);
    w.check("the shared link shows the stake before I pay", /1/.test(await text("gPot")), await text("gPot"));
    await w.click("btnScatter");
    w.check("a laid field alone does not take the seat: the first cells come with it", !(await w.evl(visible("btnSend"))));
    await tap("foe", [4, 9]);
    if (id === 4242) await w.shot("minelayer-join");
    await w.click("btnSend");
    const j = await w.signed("join");
    w.check("taking the seat sends a join the contract accepts", j.ok, j.result);
    await w.until("Resign", visible("btnResign"), 60000);
  };
  await takeSeat(4242);
  await w.advance(14410);
  await w.until("the claim", visible("btnTimeout"), 60000);
  await w.click("btnTimeout");
  const t = await w.signed("timeout");
  w.check("after the opener's day, claiming the pot is accepted", t.ok, t.result);
  await takeSeat(4343);
  await w.click("btnResign");
  await w.until("the second tap is asked for", `/again/i.test(document.getElementById("btnResign").textContent)`);
  await w.click("btnResign");
  const r = await w.signed("resign");
  w.check("resigning is accepted", r.ok, r.result);
  await w.until("the table says who has the pot", `/other player takes the pot/i.test(document.getElementById("gStatus").textContent)`, 60000);
  w.finish();
} catch (e) { w.abort(e); }
