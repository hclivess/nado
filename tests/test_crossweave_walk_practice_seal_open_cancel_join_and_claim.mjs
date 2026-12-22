// #249: Crossweave walked from a click to the contract's verdict — see tests/_sealed_walk.mjs for the journey.
import { sealedWalk } from "./_sealed_walk.mjs";

// a player's simplest plan: the tiles in the order they were dealt, cell by cell
const plan = async (w) => {
  await w.until("the tiles", `document.querySelectorAll("#planView .deal .piece").length === 20`, 20000);
  await w.evl(`(() => { for (let c = 0; c < 16; c++) document.querySelectorAll("#planView .cell")[c].click(); })()`);
};
await sealedWalk({ page: "crossweave", slug: "crossweave", name: "crossweave walk", plan, run: 0 });
