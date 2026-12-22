// #249: Wheelwright walked from a click to the contract's verdict — see tests/_sealed_walk.mjs for the journey.
import { sealedWalk } from "./_sealed_walk.mjs";

// a player's simplest route: always the step that brings the most now
const plan = async (w) => {
  await w.until("the steps", `document.querySelectorAll("#planView .go").length === 24`, 20000);
  await w.evl(`(() => {
    for (let n = 0; n < 12; n++) [...document.querySelectorAll("#planView .go")].sort((a, b) => +b.querySelector("span").textContent - +a.querySelector("span").textContent)[0].click();
  })()`);
};
await sealedWalk({ page: "wheelwright", slug: "wheelwright", name: "wheelwright walk", plan, run: 0 });
