// A player starts a hamster race, banks and prices it, puts a pool bet on every hamster, settles the photo finish,
// collects and sweeps the book; backs every hamster at another player's bank on a second race and collects from that
// bank; then plays the free Daily Derby and posts the score (the page seeds the day's anchor on its own). Every
// action is executed by the real hamster contract (tests/_dapp_node.py), so a button that sends nothing, or sends
// something the contract refuses, fails here (tests/test_every_dapp_action_is_walked_in_a_browser.py).
import { startWalk, realAddress } from "./_dapp_walk.mjs";

const w = await startWalk({ page: "hamster", game: "hamster", name: import.meta.url });
if (!w) process.exit(0);
w.covers("open", "book", "quote", "bet", "settle", "claim", "bsweep", "back", "bclaim", "anchor", "post");
const OTHER = realAddress("cd");
const NADO = 10n ** 10n;
const NH = 6, BET_BLOCKS = 50, RACE_LEN = 10;
const enabled = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && !e.disabled && !e.closest(".hidden"); })()`;
const other = async (blob, what) => {
  const r = await w.apply(blob, OTHER);
  w.check("(setup) another player " + what, !/^(revert|skip)/.test(r.result), r.result);
};

try {
  await w.signIn("hamster");
  await w.load(enabled("#btnNewRace"));
  // the page keeps today's Daily Derby anchor seeded by itself once a player is signed in: pin, then resolve
  let s = await w.signed("anchor", 30000);
  w.check("the page pins today's derby anchor", s.ok, s.result);
  await w.advance(3);
  s = await w.signed("anchor", 60000);
  w.check("the page resolves today's derby anchor", s.ok, s.result);

  // 1. my race: start it, bank it, price a hamster, back every hamster in the pool
  await w.click("btnNewRace");
  s = await w.signed("open");
  w.check("\"Start a new race\" opens a race", s.ok, s.result);
  const R1 = s.args[0];
  await w.advance(3);                                         // the gene block
  await w.until("the bank card", enabled("#btnBook"), 30000);
  await w.set("bookAmt", "10");
  await w.click("btnBook");
  s = await w.signed("book");
  w.check("\"Bank this race\" posts the roll", s.ok, s.result);
  await w.until("the bank desk", enabled('#betPanel [data-setq="0"]'), 30000);
  await w.evl(`(() => { document.querySelector('#betPanel [data-q="0"]').value = "2.00"; return true; })()`);
  await w.click('#betPanel [data-setq="0"]');
  s = await w.signed("quote");
  w.check("\"Set\" prices hamster 1 at 2.00×", s.ok && s.args[1] === 0 && s.args[2] === 200, JSON.stringify(s.args) + " " + s.result);
  await w.set("stakeAmt", "1");
  for (let l = 0; l < NH; l++) {
    await w.until(`the Pool button on lane ${l + 1}`, enabled(`#betPanel [data-back="${l}"]`), 30000);
    await w.click(`#betPanel [data-back="${l}"]`);
    s = await w.signed("bet");
    w.check(`"Pool" backs hamster ${l + 1}`, s.ok && s.args[1] === l, s.result);
    // the click guard holds every Pool button until MY position has grown on-chain (a second click while the
    // first is in the mempool would escrow a second stake); a player waits for the lane to say "yours"
    await w.until(`hamster ${l + 1} marked yours`, `!!(document.querySelectorAll("#betPanel .betrow")[${l}] || document).querySelector(".b.ok")`, 30000);
  }
  // a second player joins the tote and takes the bank's price: the countdown starts
  await w.fund(OTHER, 200n * NADO);
  await other({ method: "bet", args: [R1, 0], value: 1n * NADO }, "pools on hamster 1");
  await other({ method: "back", args: [R1, 0], value: 1n * NADO }, "takes my 2.00× on hamster 1");
  await w.advance(BET_BLOCKS + RACE_LEN + 2);
  await w.until("Settle the finish now", enabled("#btnSettle"), 30000);
  await w.click("btnSettle");
  s = await w.signed("settle");
  w.check("\"Settle the finish now\" records the result", s.ok, s.result);
  await w.until("the Collect button", enabled("#btnClaim"), 30000);
  await w.click("btnClaim");
  s = await w.signed("claim");
  w.check("\"Collect\" pays my winning pool bet", s.ok, s.result);
  await w.until("Sweep the book", enabled("#btnSweep"), 30000);
  await w.click("btnSweep");
  s = await w.signed("bsweep");
  w.check("\"Sweep the book\" returns the bank's roll", s.ok, s.result);

  // 2. another player's race and bank: back every hamster at their price, then collect from the bank
  const R2 = 424242;
  await other({ method: "open", args: [R2] }, "starts a race");
  await w.advance(3);
  await other({ method: "book", args: [R2], value: 30n * NADO }, "banks it");
  for (let l = 0; l < NH; l++) await other({ method: "quote", args: [R2, l, 200] }, `prices hamster ${l + 1} at 2.00×`);
  await w.until("their race in the lobby", enabled(`#lobby .chip[data-r="${R2}"]`), 30000);
  await w.click(`#lobby .chip[data-r="${R2}"]`);
  for (let l = 0; l < NH; l++) {
    await w.until(`the bank's price on lane ${l + 1}`, `(() => { const e = document.querySelector('#betPanel [data-bookback="${l}"]'); return !!e && !e.disabled && !e._walked; })()`, 30000);
    // tag the rendered buttons: the click guard holds the bank's prices until this stake is seen on-chain, and
    // only a button from a LATER render that is enabled again proves the guard let go
    await w.evl(`(() => { document.querySelectorAll("#betPanel button").forEach((b) => b._walked = 1); return true; })()`);
    await w.click(`#betPanel [data-bookback="${l}"]`);
    s = await w.signed("back");
    w.check(`"2.00×" backs hamster ${l + 1} at the bank's price`, s.ok && s.args[1] === l, s.result);
  }
  await w.advance(BET_BLOCKS + RACE_LEN + 2);
  await other({ method: "settle", args: [R2] }, "settles the finish");
  await w.until("Collect book winnings", enabled("#btnBclaim"), 30000);
  await w.click("btnBclaim");
  s = await w.signed("bclaim");
  w.check("\"Collect book winnings\" pays the backed price", s.ok, s.result);

  // 3. the free Daily Derby: pick a hamster in each race and post the score
  await w.click('#modeBar [data-mode="daily"]');
  await w.until("today's first derby race", `!!document.querySelector('#derby [data-pick="0"]')`, 30000);
  for (let i = 0; i < 20; i++) {
    const more = await w.evl(`!!document.querySelector('#derby [data-pick="0"]')`);
    if (!more) break;
    await w.click('#derby [data-pick="0"]');
  }
  await w.until("Post my points", enabled("#sdkDailyPost"), 30000);
  await w.click("sdkDailyPost");
  s = await w.signed("post");
  w.check("\"Post my points to the board\" posts a replay-valid score", s.ok, s.result);
} catch (e) { await w.abort(e); }
await w.finish();
