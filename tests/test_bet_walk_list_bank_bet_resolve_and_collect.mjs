// A player lists a match on the Bet page, banks it and prices it, bets on the tote, posts the result, collects and
// sweeps the book; voids a second match; and backs a third match at another player's posted price and collects from
// that bank. Every click is executed by the real bet contract (tests/_dapp_node.py), so a button that sends nothing,
// or sends something the contract refuses, fails here (tests/test_every_dapp_action_is_walked_in_a_browser.py).
import { startWalk, realAddress } from "./_dapp_walk.mjs";

const w = await startWalk({ page: "bet", game: "bet", name: import.meta.url });
if (!w) process.exit(0);
w.covers("create_market", "book", "quote", "bet", "resolve", "claim", "bsweep", "void", "back", "bclaim");
const OTHER = realAddress("cd");
const NADO = 10n ** 10n;
const sto = async () => (await w.state()).storage;
const mkIds = async () => Object.keys((await sto()).mk || {}).map(Number);
const now = async () => (await (await fetch(w.ORIGIN + "/exec/root")).json()).block_ts;
const pick = (id) => w.click(`#marketsList .mkt[data-m="${id}"]`);
const visible = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && !e.disabled; })()`;

async function create(title, labels) {
  const before = await mkIds();
  await w.set("cmTitle", title);
  await w.set("cmLabels", labels);
  await w.set("cmCloseMin", "1");
  await w.set("cmVoidHrs", "1");
  await w.click("btnCreate");
  const s = await w.signed("create_market");
  w.check(`"Create market" lists “${title}”`, s.ok, s.result);
  const id = (await mkIds()).find((x) => !before.includes(x));
  await w.until("the new match in the list", visible(`#marketsList .mkt[data-m="${id}"]`));
  return id;
}

try {
  await w.signIn("bet");
  await w.load(visible("#btnCreate"));

  // 1. list, bank and price a match; bet on it on the tote
  const M1 = await create("Walkers vs Runners", "Walkers, Draw, Runners");
  await pick(M1);
  await w.until("the bank panel", visible("#btnBook"));
  await w.set("bookAmt", "20");
  await w.click("btnBook");
  let s = await w.signed("book");
  w.check("\"Become the bank\" posts the bankroll", s.ok && BigInt(s.value.$big || s.value) === 20n * NADO, s.result);
  await w.until("the price rows", visible('#bookBody .bkSet[data-o="2"]'));
  await w.evl(`(() => { const e = document.querySelector('#bookBody .bkPrice[data-o="2"]'); e.value = "3.00"; return true; })()`);
  await w.click('#bookBody .bkSet[data-o="2"]');
  s = await w.signed("quote");
  w.check("\"Set\" publishes the price the player typed", s.ok && s.args[1] === 2 && s.args[2] === 300, JSON.stringify(s.args) + " " + s.result);
  // another punter takes that price (they lose: the bank sweeps their stake)
  await w.fund(OTHER, 100n * NADO);
  const r = await w.apply({ method: "back", args: [M1, 2], value: 2n * NADO }, OTHER);
  w.check("(setup) another punter backs Runners at the bank's price", !/^(revert|skip)/.test(r.result), r.result);

  await w.click(`#mOutcomes .out[data-o="0"]`);
  await w.set("stakeAmt", "3");
  await w.until("Place bet armed", visible("#btnBet"));
  await w.click("btnBet");
  s = await w.signed("bet");
  w.check("\"Place bet\" stakes on the picked outcome", s.ok && s.args[1] === 0, JSON.stringify(s.args) + " " + s.result);

  // 2. betting closes; the creator (its own resolver) posts the result
  await w.advance(3, 180);
  await w.until("the result buttons", visible('#resolveOutcomes button[data-o="0"]'), 30000);
  await w.click('#resolveOutcomes button[data-o="0"]');
  s = await w.signed("resolve");
  w.check("\"Walkers won\" posts the result", s.ok && s.args[1] === 0, s.result);
  await w.until("the collect button", visible("#claimRow button"), 30000);
  await w.click("#claimRow button");
  s = await w.signed("claim");
  w.check("\"Collect\" pays the winning tote bet", s.ok, s.result);
  await w.until("the sweep button", visible("#btnSweep"), 30000);
  await w.click("btnSweep");
  s = await w.signed("bsweep");
  w.check("\"Sweep the book\" returns the bank's roll and the losing stake", s.ok, s.result);

  // 3. a second match is called off: its resolver voids it
  const M2 = await create("Postponed derby", "Home, Away");
  await pick(M2);
  await w.until("the void button", `(() => { const b = document.getElementById("btnVoid"); return !!b && !b.closest(".hidden"); })()`, 30000);
  await w.click("btnVoid");
  s = await w.signed("void");
  w.check("\"Void & refund\" voids the match", s.ok, s.result);

  // 4. another player lists and banks a match; this player backs their price and collects from the bank
  const t0 = await now();
  const M3 = 777001;
  const desc = "Cup final\nReds\nBlues";
  for (const [blob, what] of [
    [{ method: "create_market", args: [M3, 2, t0 + 600, t0 + 7200, desc, "", "", 0, 0, 0, 0] }, "lists a match"],
    [{ method: "book", args: [M3], value: 30n * NADO }, "banks it"],
    [{ method: "quote", args: [M3, 0, 250] }, "prices Reds at 2.50x"]]) {
    const x = await w.apply(blob, OTHER);
    w.check("(setup) another player " + what, !/^(revert|skip)/.test(x.result), x.result);
  }
  await w.until("their match in the list", visible(`#marketsList .mkt[data-m="${M3}"]`), 30000);
  await pick(M3);
  await w.until("the Back button", visible('#bookBody .bkBack[data-o="0"]'), 30000);
  await w.evl(`(() => { const e = document.querySelector('#bookBody .bkStake[data-o="0"]'); e.value = "2"; return true; })()`);
  await w.click('#bookBody .bkBack[data-o="0"]');
  s = await w.signed("back");
  w.check("\"Back\" takes the bank's price", s.ok && s.args[1] === 0, s.result);
  await w.advance(2, 700);
  const x = await w.apply({ method: "resolve", args: [M3, 0] }, OTHER);
  w.check("(setup) their resolver posts Reds won", !/^(revert|skip)/.test(x.result), x.result);
  await w.until("collect from the bank", visible("#btnBclaim"), 30000);
  await w.click("btnBclaim");
  s = await w.signed("bclaim");
  w.check("\"Collect from the bank\" pays the backed price", s.ok, s.result);
} catch (e) { await w.abort(e); }
await w.finish();
