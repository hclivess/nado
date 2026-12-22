// #249: Flipside walked from a click to the contract's verdict — see tests/_sealed_walk.mjs for the journey.
import { sealedWalk } from "./_sealed_walk.mjs";

// a player's simplest plan: keep a turn whenever it brings points. The opponent's empty run scores the board as it was dealt.
const plan = async (w) => {
  await w.until("the board", `document.querySelectorAll("#planView .disc").length === 25`, 20000);
  await w.evl(`(() => {
    const total = () => +document.getElementById("planTotal").textContent, tap = (i) => document.querySelectorAll("#planView .disc")[i].click();
    for (let i = 0; i < 25 && document.querySelectorAll("#planView .turned").length < 8; i++) { const was = total(); tap(i); if (total() <= was) tap(i); }
  })()`);
};
await sealedWalk({ page: "flipside", slug: "flipside", name: "flipside walk", plan, run: 0 });
