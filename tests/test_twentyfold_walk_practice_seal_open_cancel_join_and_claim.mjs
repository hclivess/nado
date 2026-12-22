// #249: Twentyfold walked from a click to the contract's verdict — see tests/_sealed_walk.mjs for the journey.
import { sealedWalk } from "./_sealed_walk.mjs";

// a player's simplest plan: lay each tile on the first stack it fits under twenty, leave it out when none takes it
const plan = async (w) => {
  await w.until("the tiles", `document.querySelectorAll("#planView .deal .piece").length === 20`, 20000);
  await w.evl(`(() => {
    for (let i = 0; i < 20; i++) {
      const hand = document.querySelector("#planView .deal .piece.hand"), n = parseInt(hand.getAttribute("aria-label"), 10);
      const s = [...document.querySelectorAll("#planView .stack")].find((b) => parseInt(b.getAttribute("aria-label").split(": ")[1], 10) + n <= 20);
      (s || document.querySelector("#planView .skip")).click();
    }
  })()`);
};
await sealedWalk({ page: "twentyfold", slug: "twentyfold", name: "twentyfold walk", plan, run: 0 });
