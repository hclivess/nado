// #249: Sixfold walked from a click to the contract's verdict — see tests/_sealed_walk.mjs for the journey.
import { sealedWalk } from "./_sealed_walk.mjs";

// a player's simplest plan: every 1 and 5 on the first throw that has one, banked there and then
const plan = async (w) => {
  await w.until("the sheet", `document.querySelectorAll("#planView .throw").length === 12`, 20000);
  await w.evl(`(() => {
    const rows = () => [...document.querySelectorAll("#planView .throw")];
    const i = rows().findIndex((r) => [...r.querySelectorAll(".die")].some((d) => /^[15]$/.test(d.getAttribute("aria-label"))));
    const js = [...rows()[i].querySelectorAll(".die")].map((d, j) => /^[15]$/.test(d.getAttribute("aria-label")) ? j : -1).filter((j) => j >= 0);
    for (const j of js) rows()[i].querySelectorAll(".die")[j].click();
    const b = rows()[i].querySelector(".bank"); if (b) b.click();
  })()`);
};
await sealedWalk({ page: "sixfold", slug: "sixfold", name: "sixfold walk", plan, run: 0 });
