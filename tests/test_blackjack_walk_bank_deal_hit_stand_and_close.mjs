// A blackjack player and banker, in a browser, against the real blackjack contract: bank a table, top it up, deal a hand,
// Hit and Stand as the felt offers, land the cards once each beacon is out, let an idle hand time out for the bank to
// release, and close the table. Real clicks only; the contract judges each signed call (tests/_dapp_walk.mjs).
import { startWalk } from "./_dapp_walk.mjs";
import { bankAndFund, closeTable, byText, HORIZON } from "./_banked_walk.mjs";
const w = await startWalk({ page: "blackjack", game: "blackjack", name: import.meta.url });
if (!w) process.exit(0);
w.covers("open", "fund", "deal", "hit", "stand", "reap", "close");
const signedOk = async (m, what) => { const r = await w.signed(m); w.check(what, r.ok, r.result); return r; };
const seen = new Set();
const acts = `document.getElementById("handActions").textContent`;
// the felt redraws its last buttons for a moment after a call returns; act again only once they have changed, or a
// second tap lands on a button whose call is already in flight (dapp.busy swallows it and nothing is signed)
async function clickAndSettle() {
  const before = await w.evl(acts);
  await w.click("walkPick");
  await w.until("the felt to move on", `${acts} !== ${JSON.stringify(before)}`, 30000);
}
// play one hand to its end, clicking what the felt offers: Hit once (if offered and not yet hit this walk), else Stand;
// "Land the cards now" whenever a beacon has resolved the pending cards
async function playHand(first) {
  await w.until("Deal is live", `!document.getElementById("btnDeal").disabled`);
  await w.click("btnDeal");
  await signedOk("deal", (first ? "Deal" : "Deal again") + " seats a hand");
  await w.until("the new hand on the felt", `!/New hand/.test(${acts})`, 30000);   // not the last hand's button
  for (let step = 0; step < 16; step++) {
    await w.advance(200);
    const lbl = await byText(w, "a hand action", "#handActions", /Hit|Stand|Land the cards|New hand/);
    if (/New hand/.test(lbl)) { await w.click("walkPick"); return; }
    if (/Land the cards/.test(lbl)) { await clickAndSettle(); const r = await w.signed(); w.check(`Land the cards sends ${r.method}, accepted`, r.ok, r.result); continue; }
    const want = seen.has("hit") ? /Stand/ : /Hit/;
    const has = await w.evl(`[...document.querySelectorAll("#handActions button")].some((b) => ${want}.test(b.textContent))`);
    await byText(w, "Hit / Stand", "#handActions", has ? want : /Stand/);
    const m = /Hit/.test(await w.evl(`document.getElementById("walkPick").textContent`)) ? "hit" : "stand";
    await clickAndSettle();
    await signedOk(m, `${m === "hit" ? "Hit" : "Stand"} is accepted`);
    seen.add(m);
  }
  throw new Error("a hand did not finish in 16 steps");
}
try {
  await w.signIn();
  await w.load(`!document.getElementById("btnNewTable").disabled`);
  await bankAndFund(w);
  await w.set("stakeAmt", "1");
  for (let h = 0; h < 6 && !(seen.has("hit") && seen.has("stand")); h++) await playHand(h === 0);
  w.check("the hands walked offered both Hit and Stand", seen.has("hit") && seen.has("stand"), [...seen].join(","));
  await w.until("Deal is live", `!document.getElementById("btnDeal").disabled`);
  await w.click("btnDeal");
  await signedOk("deal", "a hand left idle seats");
  await w.advance(HORIZON + 400);
  await byText(w, "the bank's release button", "#seats", /release/);
  await w.click("walkPick");
  await signedOk("reap", "release times an idle hand out to the bank");
  await closeTable(w);
} catch (e) { await w.abort(e); }
await w.finish();
