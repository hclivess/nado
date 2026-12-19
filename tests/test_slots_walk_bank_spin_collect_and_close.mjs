// A slots player and banker, in a browser, against the real slots contract: bank a machine, top it up, pull the lever,
// settle the spin from its row once the beacon is out, release a spin that timed out to the bank, and close the
// machine. Real clicks only; the contract judges each signed call (tests/_dapp_walk.mjs).
import { startWalk } from "./_dapp_walk.mjs";
import { bankAndFund, settleAndRelease, closeTable } from "./_banked_walk.mjs";
const w = await startWalk({ page: "slots", game: "slots", name: import.meta.url });
if (!w) process.exit(0);
w.covers("open", "fund", "spin", "settle", "claim", "close");
try {
  await w.signIn();
  await w.load(`!document.getElementById("btnNewMachine").disabled`);
  await bankAndFund(w, { bank: "500", top: "10", openBtn: "btnNewMachine" });   // every spin reserves a 150x cover
  await w.set("stakeAmt", "1");
  await settleAndRelease(w, async () => {
    await w.until("Spin is live", `!document.getElementById("btnSpin").disabled`);
    await w.click("btnSpin");
    return "spin";
  }, { settleIn: "#mySpins", settleRe: /settle|Collect/, releaseIn: "#releaseRow", releaseRe: /Release/, releaseMethod: "claim" });
  await closeTable(w);
} catch (e) { await w.abort(e); }
await w.finish();
