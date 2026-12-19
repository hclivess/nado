// Chess, every escrow action clicked as a player against the real contract: open, my move from two board taps (e2-e4),
// offer a draw, resign, cancel an unjoined game, join from a shared link, and the stalled-game refund
// (tests/_duel_walk.mjs has the journey). Why: tests/test_every_dapp_action_is_walked_in_a_browser.py.
import { duelWalk } from "./_duel_walk.mjs";
await duelWalk({ page: "chess", slug: "chess", name: import.meta.url, moveClock: 14400, theirFirst: 2356,
  async myMove(w) { await w.click('#board .sq[data-sq="e2"]'); await w.click('#board .sq[data-sq="e4"]'); } });
