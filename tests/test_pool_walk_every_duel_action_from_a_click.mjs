// Pool, every escrow action clicked as a player against the real contract: open a frame, break by the two-tap shot,
// offer a draw, concede, cancel an unjoined frame, join from a shared link, and the stalled-frame refund
// (tests/_duel_walk.mjs has the journey). Why: tests/test_every_dapp_action_is_walked_in_a_browser.py.
import { duelWalk } from "./_duel_walk.mjs";
await duelWalk({ page: "pool", slug: "pool", name: import.meta.url, moveClock: 14400, openArgs: () => [0],
  async myMove(w) { await w.until("the cue", `!document.getElementById("btnShoot").disabled`, 30000);
    await w.click("btnShoot"); await w.click("btnShoot"); } });
