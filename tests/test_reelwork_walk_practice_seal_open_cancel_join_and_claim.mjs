// #249: Reelwork walked from a click to the contract's verdict — see tests/_sealed_walk.mjs for the journey.
import { sealedWalk } from "./_sealed_walk.mjs";

// a player's simplest run: always the reel that brings the most now
const plan = async (w) => {
  await w.until("the reels", `document.querySelectorAll("#planView .pull").length === 5`, 20000);
  await w.evl(`(() => {
    for (let n = 0; n < 10; n++) [...document.querySelectorAll("#planView .pull")].sort((a, b) => +b.textContent - +a.textContent)[0].click();
  })()`);
};
await sealedWalk({ page: "reelwork", slug: "reelwork", name: "reelwork walk", plan, run: 0 });
