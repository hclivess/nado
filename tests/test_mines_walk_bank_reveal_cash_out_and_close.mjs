// A mines player and banker, in a browser, against the real mines contract: bank a field, top it up, start a round and
// take the stake back, start another, tap a tile and Reveal it, Resolve it once the beacon is out, let a third round sit
// until the bank may release it, and close the field. Real clicks only; the contract judges each signed call
// (tests/_dapp_walk.mjs).
import { startWalk } from "./_dapp_walk.mjs";
import { bankAndFund, closeTable, byText, HORIZON } from "./_banked_walk.mjs";
const w = await startWalk({ page: "mines", game: "mines", name: import.meta.url });
if (!w) process.exit(0);
w.covers("open", "fund", "bet", "cashout", "pick", "resolve", "reap", "close");
const signedOk = async (m, what) => { const r = await w.signed(m); w.check(what, r.ok, r.result); return r; };
try {
  await w.signIn();
  await w.load(`!document.getElementById("btnNewTable").disabled`);
  await bankAndFund(w);
  await w.set("stakeAmt", "1");
  await w.until("Start round is live", `!document.getElementById("btnStart").disabled`);
  await w.click("btnStart");
  await signedOk("bet", "Start round seats a round");
  await byText(w, "Take my stake back", "#roundActions", /stake back/);
  await w.click("walkPick");
  await signedOk("cashout", "Take my stake back cashes the untouched round out");
  await byText(w, "Play again", "#roundActions", /Play again/);
  await w.click("walkPick");
  await signedOk("bet", "Play again seats a second round");
  await w.until("the field's tiles are tappable", `!!document.querySelector("#mgrid .tile.live")`);
  await w.click(`#mgrid .tile[data-i="0"]`);
  await byText(w, "Reveal 1 tile", "#roundActions", /Reveal/);
  await w.click("walkPick");
  await signedOk("pick", "Reveal locks the tile to the next beacon");
  await w.advance(200);
  await byText(w, "Resolve now", "#roundActions", /Resolve/);
  await w.click("walkPick");
  await signedOk("resolve", "Resolve now lands the drawn tile");
  // the round is either busted or banked: start a fresh one from the builder or Play again, and let it time out
  await byText(w, "Play again", "#roundActions", /Play again|Cash out/);
  const lbl = await w.evl(`document.getElementById("walkPick").textContent`);
  if (/Cash out/.test(lbl)) { await w.click("walkPick"); await signedOk("cashout", "Cash out banks the revealed gem"); await byText(w, "Play again", "#roundActions", /Play again/); }
  await w.click("walkPick");
  await signedOk("bet", "a third round seats");
  await w.advance(HORIZON + 200);
  await byText(w, "the bank's release button", "#seats", /release/);
  await w.click("walkPick");
  await signedOk("reap", "release times an idle round out to the bank");
  await closeTable(w);
} catch (e) { await w.abort(e); }
await w.finish();
