// #249: Eightbox walked from a click to the contract's verdict — see tests/_sealed_walk.mjs for the journey.
import { sealedWalk } from "./_sealed_walk.mjs";

// a player's simplest plan: the throws in the order they were dealt, box by box
const plan = async (w) => {
  await w.until("the throws", `document.querySelectorAll("#planView .throws .throw").length === 10`, 20000);
  await w.evl(`(() => { for (let b = 0; b < 8; b++) document.querySelectorAll("#planView .box")[b].click(); })()`);
};
await sealedWalk({ page: "eightbox", slug: "eightbox", name: "eightbox walk", plan, run: 0 });
