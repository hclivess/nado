// A dice player and banker, in a browser, against the real dice contract: bank a table, top it up, place a roll, collect
// it once its beacon is out, release a seat that timed out, and close the table. Every button is a real click; the
// contract (tests/_dapp_node.py) judges each signed call. See tests/_dapp_walk.mjs for why every action is walked.
import { startWalk } from "./_dapp_walk.mjs";
import { bankAndFund, settleAndRelease, closeTable } from "./_banked_walk.mjs";
const w = await startWalk({ page: "dice", game: "dice", name: import.meta.url });
if (!w) process.exit(0);
w.covers("open", "fund", "bet", "settle", "reclaim", "close");
try {
  await w.signIn();
  await w.load(`!document.getElementById("btnNewTable").disabled`);
  await bankAndFund(w);
  await w.set("stakeAmt", "1");
  await settleAndRelease(w, async () => {
    await w.until("Place roll is live", `!document.getElementById("btnBet").disabled`);
    await w.click("btnBet");
    return "bet";
  });
  await closeTable(w);
} catch (e) { await w.abort(e); }
await w.finish();
