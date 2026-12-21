// Scrapline, every action clicked as a player against the real contract: open, scrap an offer by the two-tap button,
// offer a draw, resign, cancel an unjoined game, join from a shared link, the stalled-game refund
// (tests/_duel_walk.mjs has that journey), then the free daily gauntlet: "Daily gauntlet" seeds the day on-chain by
// itself (anchor: pin, then resolve), the run is played by taps to the end, and the score is posted.
// Why: tests/test_every_dapp_action_is_walked_in_a_browser.py.
import { duelWalk } from "./_duel_walk.mjs";
await duelWalk({ page: "scrapline", slug: "scrapline", name: import.meta.url, moveClock: 14400, theirFirst: 2,
  covers: ["anchor", "post"],
  // #249: before staking, the joiner reads all nine rounds of offers, the ones the engine will deal to both players
  async beforeJoin(w, g) {
    const E = await import("../static/scrapline-engine.js");
    await w.until("the rounds list", `document.querySelectorAll("#roundsPane .small").length`, 20000).catch(() => 0);
    const rows = JSON.parse(await w.evl(`JSON.stringify([...document.querySelectorAll("#roundsPane .small")].map((e) => e.textContent))`));
    w.check("the page lists all nine rounds before the join, as the engine deals them", rows.length === E.ROUNDS
      && E.openOffers(g).every((o, i) => o.every((id) => rows[i].includes(E.ITEMS[id].n))), rows);
    await w.shot("scrap_join");
  },
  async myMove(w) { await w.shot("scrap_play"); await w.clickText(/Scrap this offer/, "#offerZone"); await w.clickText(/Tap again/, "#offerZone"); },
  async after(w, { sleep }) {
    await w.load(`!!document.querySelector("#soloTop button")`, 30000, "/?mode=solo");
    await w.clickText(/Daily gauntlet/, "#soloTop");
    const a1 = await w.signed("anchor", 30000);
    w.check("Daily gauntlet pins today's anchor (accepted)", a1.ok, a1.result);
    await w.advance(5);
    const a2 = await w.signed("anchor", 60000);
    w.check("...and resolves it once the pinned block exists (accepted)", a2.ok, a2.result);
    await w.until("the daily run", `/daily gauntlet/i.test(document.getElementById("soloHud").textContent)`, 40000);
    // play as a player would: take each offer's first item into the next gear slot, then fight, until the run ends
    let k = 0;
    for (let i = 0; i < 400; i++) {
      const st = await w.evl(`(() => { if (/RUN OVER/.test(document.getElementById("soloHud").textContent)) return "over";
        if (document.querySelector("#soloOffer [data-soff]")) return "offer";
        const f = document.getElementById("btnSoloFight"); return f && !f.disabled && !f.classList.contains("hidden") ? "fight" : "wait"; })()`);
      if (st === "over") break;
      if (st === "offer") {
        await w.click("#soloOffer [data-soff]");
        const n = await w.evl(`document.querySelectorAll("#soloGear [data-sslot]").length`);
        await w.click(`#soloGear [data-sslot="${(k++) % Math.max(1, n)}"]`);
      } else if (st === "fight") await w.click("btnSoloFight");
      else await sleep(200);
    }
    await w.clickText(/Post my score/, "#soloBtns");
    const p = await w.signed("post");
    w.check("posting the finished daily run sends a claim the contract accepts", p.ok, p.result);
  } });
