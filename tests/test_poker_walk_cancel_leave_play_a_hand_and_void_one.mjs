// A hold'em player, in a browser, against the real holdem contract. Our side is all clicks; the opponent (another
// address) acts through w.apply. Journeys: open a table and cancel it alone; sit down at the opponent's table and
// leave it before the deal; host a hand — deal, bet, the opponent calls, fast-forward every street, show our cards,
// the opponent shows, pay the pot; host another hand nobody shows down and void it once the showdown lapses.
// fund / close are not walked: poker.js imports bankedgame.js as a reader only; the contract has no such methods.
import { startWalk } from "./_dapp_walk.mjs";
import { byText, autoCollectOff } from "./_banked_walk.mjs";
const w = await startWalk({ page: "poker", game: "holdem", name: import.meta.url });
if (!w) process.exit(0);
w.covers("open", "cancel", "leave", "start", "bet", "close_street", "reveal", "settle", "reclaim");
const OPP = "ndoOPPONENTpokerwalk", N = 10n ** 10n;
const signedOk = async (m, what) => { const r = await w.signed(m); w.check(what, r.ok, r.result); return r; };
const shown = (id) => `(() => { const b = document.getElementById(${JSON.stringify(id)}); return !!b && !b.classList.contains("hidden") && !b.disabled; })()`;
const acts = `((document.getElementById("myActions") || {}).textContent || "")`;
const onTable = (t) => `document.getElementById("gameId").textContent === "#${t}"`;
// the opponent's commitment H(x), computed with the page's own hash (the same module the page signs with)
const commitOf = async (x) => BigInt(await w.evl(`import([...document.scripts].map(s=>s.src).find(u=>/nadodapp/.test(u)) || new URL("/static/nadodapp.js", location.href).href).then(m => m.algHashn([${x}n]).toString())`));
const opp = async (blob, what) => { const r = await w.apply(blob, OPP); w.check(what + " (other party)", /-> ok$/.test(r.result), r.result); return r; };
async function goTo(t) { await w.set("joinId", String(t)); await w.click("btnGoTable"); await w.until("table #" + t, onTable(t), 30000); }
async function hostAHand(buyin) {                            // open as host, the opponent sits down; returns ids
  await w.set("anteAmt", "1"); await w.set("buyinAmt", buyin);
  await w.click("btnNewTable");
  const o = await signedOk("open", "Open table seats the host with a buy-in");
  const t = o.args[0], x = 4242n + BigInt(t % 1000), g = 700000 + (t % 100000);
  await opp({ method: "join", args: [t, g, await commitOf(x)], value: Number(5n * N) }, "the opponent sits down");
  await w.until("Deal now (2 players)", `${onTable(t)} && /Deal now — start the hand/.test(${acts})`, 40000);
  await byText(w, "Deal now", "#myActions", /Deal now/);
  await w.click("walkPick");
  await signedOk("start", "Deal now starts the hand");
  return { t, g, x };
}
// advance until the page offers `re` in #myActions (or the reclaim button); returns what it found
async function advanceUntil(re, ms = 240000, step = 10) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const found = await w.evl(`${re}.test(${acts}) || (${shown("btnReclaim")} && ${re}.test("Void"))`);
    if (found) return true;
    await w.advance(step);
    await w.until("the page to catch up", `true`, 100); await new Promise((r) => setTimeout(r, 3500));
  }
  throw new Error("never offered " + re);
}
try {
  await w.fund(OPP, 100n * N);
  await w.signIn("holdem");                     // the session key is the app name "Hold'em" -> "holdem"
  await w.load(`!document.getElementById("btnNewTable").disabled`);
  await autoCollectOff(w);                                  // every settle below is the walk's own click

  // 1) open alone, cancel
  await w.set("anteAmt", "1"); await w.set("buyinAmt", "5");
  await w.click("btnNewTable");
  const o1 = await signedOk("open", "Open table");
  await w.until("Cancel (alone at the table)", `${onTable(o1.args[0])} && ${shown("btnCancel")}`, 40000);
  await w.click("btnCancel");
  await signedOk("cancel", "Cancel refunds a table nobody joined");

  // 2) the opponent hosts; sit down, then leave before the deal
  const TB = 31337, xB = 99n;
  await opp({ method: "open", args: [TB, 31338, await commitOf(xB), Number(N)], value: Number(5n * N) }, "the opponent opens a table");
  await goTo(TB);
  await byText(w, "Sit down", "#myActions", /Sit down/, 40000);
  await w.click("walkPick");
  await signedOk("join", "Sit down");
  await byText(w, "Leave the table", "#myActions", /Leave the table/, 40000);
  await w.click("walkPick");
  await signedOk("leave", "Leave the table refunds ante and stack before the deal");

  // 3) a full hand: deal, bet, opponent calls, every street fast-forwarded, both show, pay the pot
  const h = await hostAHand("5");
  await advanceUntil(/Bet \/ raise/);
  await w.set("betAmt", "1");
  await byText(w, "Bet / raise", "#myActions", /Bet \/ raise/);
  await w.click("walkPick");
  await signedOk("bet", "Bet puts chips on the street");
  await opp({ method: "bet", args: [h.g, Number(N)], value: 0 }, "the opponent calls");
  // fast-forward each street the page offers to close; the last one may simply run out to the showdown
  for (let street = 1; street <= 4; street++) {
    await advanceUntil(/deal the next card NOW|Show your cards/);
    if (await w.evl(`/Show your cards/.test(${acts})`)) break;
    await byText(w, "deal the next card NOW", "#myActions", /deal the next card NOW/);
    await w.click("walkPick");
    await signedOk("close_street", `Close street ${street} once everyone is in`);
    // the felt re-renders from the next poll; never click the previous street's button again
    await w.until(`street ${street} closed on the felt`, `!/deal the next card NOW|Fast-forwarding/.test(${acts})`, 60000);
  }
  await advanceUntil(/Show your cards/);
  await byText(w, "Show your cards", "#myActions", /Show your cards/);
  await w.click("walkPick");
  await signedOk("reveal", "Show your cards reveals the committed hand");
  await opp({ method: "reveal", args: [h.g, h.x], value: 0 }, "the opponent shows");
  await advanceUntil(/Pay the pot/, 240000, 2);
  await byText(w, "Pay the pot", "#myActions", /Pay the pot/);
  await w.click("walkPick");
  await signedOk("settle", "Pay the pot settles the hand");

  // 4) a hand nobody shows down: once the showdown window lapses, void it and refund every seat
  const v = await hostAHand("2");
  await advanceUntil(/Void/, 300000, 20);
  await w.until("Void the hand", shown("btnReclaim"), 30000);
  await w.click("btnReclaim");
  await signedOk("reclaim", "Void the hand refunds every seat");
  void v;
} catch (e) { await w.abort(e); }
await w.finish();
