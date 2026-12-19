// Stormhold, every escrow action clicked as a player against the real contract: open a kingdom, end a turn by the
// two-tap button, offer a draw, resign, cancel an unjoined game, join from a shared link, and the stalled-game refund
// (tests/_duel_walk.mjs has the journey). Why: tests/test_every_dapp_action_is_walked_in_a_browser.py.
import { duelWalk } from "./_duel_walk.mjs";
await duelWalk({ page: "stormhold", slug: "stormhold", name: import.meta.url, moveClock: 14400, theirFirst: 4,
  openArgs: () => [0, 0], joinArgs: () => [],
  async myMove(w) { await w.clickText(/End turn/); await w.clickText(/Tap again/); } });
