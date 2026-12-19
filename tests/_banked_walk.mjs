/* The bank half of every peer-banked table (static/bankedgame.js: open / fund / close), walked the same way on each
 * banked page, plus the seat lifecycle the dice-shaped games share (place, settle once the beacon is out, release a seat
 * that timed out). Not a test itself: each page's test_<page>_walk_*.mjs calls these with its own bet step, so a page
 * whose bank buttons break fails its own walk. See tests/_dapp_walk.mjs.
 */
export const HORIZON = 18000;   // the banked contracts' seat time-out (gh + 18000 < cursor), as each page states it

// a button in a container chosen by its text: tag it with an id so w.click() reaches it as a player would
export const byText = (w, what, container, re, ms = 30000) => w.until(what, `(() => {
  const b = [...document.querySelectorAll(${JSON.stringify(container + " button")})].find((x) => ${re}.test(x.textContent) && !x.disabled);
  if (!b) return null;
  // one tag at a time: a button tagged by an earlier pick in the same render would win getElementById over this one
  document.querySelectorAll("#walkPick").forEach((x) => x.removeAttribute("id"));
  b.id = "walkPick"; return b.textContent || "button"; })()`, ms);

// the "Auto-collect" switch is ON by default and settles a ready seat with no click; the walk turns it off as a player
// would, so the settle it checks is the one its click sent (otherwise w.signed("settle") may pick up the auto one).
export async function autoCollectOff(w) {
  if (await w.evl(`(() => { const e = document.getElementById("autoCollect"); return !!(e && e.checked); })()`)) await w.click("autoCollect");
  w.check("Auto-collect is switched off for a hand-driven walk", !(await w.evl(`!!(document.getElementById("autoCollect") || {}).checked`)));
}

export async function bankAndFund(w, { bank = "50", top = "10", openBtn = "btnNewTable" } = {}) {
  await autoCollectOff(w);
  await w.set("bankrollAmt", bank);
  await w.click(openBtn);
  const o = await w.signed("open");
  w.check("Bank a table opens one the contract accepts", o.ok, o.result);
  await w.until("the table's top-up row", `!document.getElementById("fundRow").classList.contains("hidden")`);
  await w.set("fundAmt", top);
  await w.click("btnFund");
  const f = await w.signed("fund");
  w.check("Top up adds to the bankroll", f.ok, f.result);
}

export async function closeTable(w) {
  await w.until("Close table", `(() => { const b = document.getElementById("btnClose"); return b && !b.classList.contains("hidden") && !b.disabled; })()`, 30000);
  await w.click("btnClose");
  const c = await w.signed("close");
  w.check("Close table reclaims the bankroll", c.ok, c.result);
}

// place(): clicks whatever seats a bet on this page and returns the method it signs. Settle and release are the seat
// buttons in #myActions, as dice / roulette / slots render them.
// slots lists its spins in #mySpins and its release buttons in #releaseRow, and names the time-out op "claim".
export async function settleAndRelease(w, place, { settleMethod = "settle", settleRe = /seat #/, releaseRe = /Release/,
  settleIn = "#myActions", releaseIn = "#myActions", releaseMethod = "reclaim" } = {}) {
  const m = await place();
  const b = await w.signed(m);
  w.check(`a ${m} seats`, b.ok, b.result);
  await w.advance(200);                                   // past the seat's beacon epoch
  const label = await byText(w, "a Collect / Close out button for the seat", settleIn, new RegExp(`^(?!.*(${releaseRe.source})).*(${settleRe.source})`));
  await w.click("walkPick");
  const s = await w.signed(settleMethod);
  w.check(`"${label.trim()}" settles the seat`, s.ok, s.result);
  const m2 = await place();
  const b2 = await w.signed(m2);
  w.check(`a second ${m2} seats`, b2.ok, b2.result);
  await w.advance(HORIZON + 200);
  await byText(w, "the Release button", releaseIn, releaseRe);
  await w.click("walkPick");
  const r = await w.signed(releaseMethod);
  w.check("Release hands a timed-out seat to the bank", r.ok, r.result);
}
