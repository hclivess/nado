// A roulette player and banker, in a browser, against the real roulette contract: bank a table, top it up, pick numbers
// on the felt and bet, collect once the beacon is out, release a timed-out seat, close the table. Real clicks only; the
// contract judges each signed call (tests/_dapp_walk.mjs).
import { startWalk } from "./_dapp_walk.mjs";
import { bankAndFund, settleAndRelease, closeTable } from "./_banked_walk.mjs";
const w = await startWalk({ page: "roulette", game: "roulette", name: import.meta.url });
if (!w) process.exit(0);
w.covers("open", "fund", "bet", "settle", "reclaim", "close");
try {
  await w.signIn();
  await w.load(`!document.getElementById("btnNewTable").disabled`);
  await bankAndFund(w);
  await w.set("stakeAmt", "1");
  let n = 0;
  await settleAndRelease(w, async () => {
    if (n++ === 0) await w.click(`[data-grp="C1"]`);       // a column: twelve numbers at 3x, the felt's own button
    await w.until("Place bet is live", `!document.getElementById("btnBet").disabled`);
    await w.click("btnBet");
    return "bet";
  });
  await closeTable(w);
} catch (e) { await w.abort(e); }
await w.finish();
