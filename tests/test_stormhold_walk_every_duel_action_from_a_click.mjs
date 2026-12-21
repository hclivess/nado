// Stormhold, every escrow action clicked as a player against the real contract: open a kingdom, end a turn by the
// two-tap button, offer a draw, resign, cancel an unjoined game, join from a shared link, and the stalled-game refund
// (tests/_duel_walk.mjs has the journey). Why: tests/test_every_dapp_action_is_walked_in_a_browser.py.
import { duelWalk } from "./_duel_walk.mjs";
await duelWalk({ page: "stormhold", slug: "stormhold", name: import.meta.url, moveClock: 14400, theirFirst: 4,
  openArgs: () => [0, 0], joinArgs: () => [],
  // #249: before staking, the joiner sees the kingdom and the opening cards the contract's own open rules fix
  async beforeJoin(w, g) {
    await w.until("the opening cards", `document.getElementById("myNext").textContent.length > 20`, 20000).catch(() => 0);
    const t = await w.evl(`document.getElementById("myNext").textContent`);
    const S = await import("../static/stormhold-engine.js"), z = S.init(g, null, 0, null, g).ps[0];
    const names = [...z.hand, ...z.deck.slice().reverse()].map((id) => S.CARDS[id].n);
    w.check("the page lists the opening ten cards before the join, in the engine's order", names.length === 10
      && t.endsWith(names.join(" · ")), [t, names]);
    await w.shot("storm_join");
  },
  async myMove(w) {
    const t = await w.evl(`document.getElementById("myNext").textContent + "|" + document.getElementById("oppNext").textContent`);
    w.check("both players' next cards are listed during play", t.split("|").every((x) => x.length > 10), t);
    await w.shot("storm_play");
    await w.clickText(/End turn/); await w.clickText(/Tap again/); } });
