// Pool, every escrow action clicked as a player against the real contract: open a frame, break by the two-tap shot,
// offer a draw, concede, cancel an unjoined frame, join from a shared link, and the stalled-frame refund
// (tests/_duel_walk.mjs has the journey). Why: tests/test_every_dapp_action_is_walked_in_a_browser.py.
import { duelWalk } from "./_duel_walk.mjs";
await duelWalk({ page: "pool", slug: "pool", name: import.meta.url, moveClock: 14400, openArgs: () => [0],
  // #249: the joiner sees the rack before staking: the balls the page draws are the ones the engine will rack
  async beforeJoin(w, g) {
    const E = await import("../static/pool-engine.js");
    await w.until("the rack before the join", `!document.getElementById("tableZone").classList.contains("hidden")`, 20000).catch(() => 0);
    const drawn = JSON.parse(await w.evl(`JSON.stringify(window.__pool.preview())`));
    w.check("the page shows this frame's own rack before the join", JSON.stringify(drawn) === JSON.stringify(E.init(g, E.openSeed(g)).b.map((b) => [b.x, b.y])), drawn);
    w.check("...with its caption, and no shot bar yet", await w.evl(`!document.getElementById("rackLine").classList.contains("hidden") && document.getElementById("shotBar").classList.contains("hidden")`));
    await w.shot("pool_join");
  },
  async myMove(w) { await w.until("the cue", `!document.getElementById("btnShoot").disabled`, 30000);
    await w.click("btnShoot"); await w.click("btnShoot"); } });
