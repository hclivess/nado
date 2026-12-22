// A player lists a match on the Bet page, picks an outcome, posts the result and sees 10 points in the ranking; calls
// off a second match; and picks on another player's match, whose result goes the other way. Every click is executed by
// the real bet contract (tests/_dapp_node.py), so a button that sends nothing, or sends something the contract refuses,
// fails here (tests/test_every_dapp_action_is_walked_in_a_browser.py).
// INVARIANT (#249): no call of this page carries NADO. Every signed action below is checked for a zero value.
import { startWalk, realAddress } from "./_dapp_walk.mjs";

const w = await startWalk({ page: "bet", game: "bet", name: import.meta.url });
if (!w) process.exit(0);
w.covers("create_market", "pick", "resolve", "void");
const OTHER = realAddress("cd");
const sto = async () => (await w.state()).storage;
const mkIds = async () => Object.keys((await sto()).mk || {}).map(Number);
const now = async () => (await (await fetch(w.ORIGIN + "/exec/root")).json()).block_ts;
const open = (id) => w.click(`#marketsList .mkt[data-m="${id}"]`);
const visible = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && !e.disabled && !e.closest(".hidden"); })()`;
const has = (sel, text) => `(document.querySelector(${JSON.stringify(sel)}) || {}).textContent?.includes(${JSON.stringify(text)})`;
const free = (s) => BigInt((s.value && s.value.$big) || s.value || 0) === 0n;

async function create(title, labels) {
  const before = await mkIds();
  await w.set("cmTitle", title);
  await w.set("cmLabels", labels);
  await w.set("cmCloseMin", "1");
  await w.set("cmVoidHrs", "1");
  await w.click("btnCreate");
  const s = await w.signed("create_market");
  w.check(`"List this match" lists “${title}” and sends no NADO`, s.ok && free(s), s.result);
  const id = (await mkIds()).find((x) => !before.includes(x));
  await w.until("the new match in the list", visible(`#marketsList .mkt[data-m="${id}"]`));
  return id;
}

async function pick(outcome) {
  await w.click(`#mOutcomes .out[data-o="${outcome}"]`);
  await w.until("the pick button armed", visible("#btnBet"));
  await w.click("btnBet");
  return w.signed("pick");
}

try {
  await w.signIn("bet");
  await w.load(visible("#btnCreate"));
  w.check("the page has no stake, deposit or bankroll field",
    await w.evl(`!document.querySelector("#stakeAmt, #bankAmt, #cmBankroll, #btnDeposit, #btnWithdraw, #bookPanel")`));

  // 1. list a match and pick its outcome
  const M1 = await create("Walkers vs Runners", "Walkers, Draw, Runners");
  await open(M1);
  let s = await pick(0);
  w.check("the pick is sent for the outcome the player chose, with no NADO", s.ok && s.args[0] === M1 && s.args[1] === 0 && free(s), JSON.stringify(s.args) + " " + s.result);
  await w.until("the pick shown as mine", has("#myPositions", "Walkers"), 30000);
  w.check("a second pick is not offered: one per match", await w.evl(`document.getElementById("betBuilder").classList.contains("hidden")`));
  await w.until("the match in My picks", has("#myBetsList", "Walkers vs Runners"), 30000);
  const r = await w.apply({ method: "pick", args: [M1, 2] }, OTHER);
  w.check("(setup) another player picks Runners", !/^(revert|skip)/.test(r.result), r.result);

  await w.until("who posts the result", `document.getElementById("mSource").textContent.trim().length > 3`, 30000);
  await w.shot("bet-picked");

  // 2. picks close; the creator (its own resolver) posts the result; the ranking counts it
  await w.advance(3, 180);
  await w.until("the result buttons", visible('#resolveOutcomes button[data-o="0"]'), 30000);
  await w.click('#resolveOutcomes button[data-o="0"]');
  s = await w.signed("resolve");
  w.check("\"Walkers won\" posts the result", s.ok && s.args[1] === 0 && free(s), s.result);
  await w.until("10 points in the ranking", has("#rankList .pos.me", "10 points"), 30000);
  w.check("the ranking puts the right pick first and the wrong one at 0 points",
    await w.evl(`(() => { const r = [...document.querySelectorAll("#rankList .pos")].map((e) => e.textContent); return r.length === 2 && r[0].includes("10 points") && r[1].includes("0 points") && r[1].includes("0 of 1"); })()`));
  w.check("My picks says it was right", await w.evl(has("#myBetsList", "+10")));

  // 3. a second match is called off: it scores for nobody
  const M2 = await create("Postponed derby", "Home, Away");
  await open(M2);
  s = await pick(1);
  w.check("a pick on the second match", s.ok, s.result);
  await w.until("the call-off button", visible("#btnVoid"), 30000);
  await w.click("btnVoid");
  s = await w.signed("void");
  w.check("\"Call the match off\" does it", s.ok && free(s), s.result);
  await w.until("My picks says it was called off", has("#myBetsList", "called off"), 30000);
  w.check("a match called off leaves the ranking alone", await w.evl(has("#rankList .pos.me", "10 points")) && await w.evl(has("#rankList .pos.me", "1 of 1")));

  // 4. another player's match: this player's pick there is wrong
  const t0 = await now();
  const M3 = 777001;
  let x = await w.apply({ method: "create_market", args: [M3, 2, t0 + 600, t0 + 7200, "Cup final\nReds\nBlues", "", "", 0, 0, 0, 0] }, OTHER);
  w.check("(setup) another player lists a match", !/^(revert|skip)/.test(x.result), x.result);
  await w.until("their match in the list", visible(`#marketsList .mkt[data-m="${M3}"]`), 30000);
  await open(M3);
  await w.until("their match opened", has("#mTitle", "Cup final"), 30000);
  s = await pick(1);
  w.check("a pick on another player's match", s.ok && s.args[0] === M3 && s.args[1] === 1, s.result);
  w.check("only a named resolver sees the result controls", await w.evl(`document.getElementById("oracleControls").classList.contains("hidden")`));
  await w.advance(2, 700);
  x = await w.apply({ method: "resolve", args: [M3, 0] }, OTHER);
  w.check("(setup) their resolver posts Reds won", !/^(revert|skip)/.test(x.result), x.result);
  await w.until("a wrong pick counts as played, with no points", has("#rankList .pos.me", "1 of 2"), 30000);
  w.check("the points stay at 10", await w.evl(has("#rankList .pos.me", "10 points")));
  await w.shot("bet-ranking");
} catch (e) { await w.abort(e); }
await w.finish();
