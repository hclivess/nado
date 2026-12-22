// #249: Trailpaws walked from a click to the contract's verdict — see tests/_sealed_walk.mjs for the journey.
import { sealedWalk } from "./_sealed_walk.mjs";

// the page's own gesture: train one skill of each hamster, then hand every leg of the trail to somebody
const plan = async (w) => {
  await w.until("the trail", `document.querySelectorAll("#planView .leg").length === 12`, 20000);
  await w.evl(`(() => {
    const $$ = (q) => document.querySelectorAll("#planView " + q);
    const per = $$(".skill").length / 6;
    for (let h = 0; h < 6; h++) $$(".skill")[h * per + (h % per)].click();
    for (let l = 0; l < 12; l++) { $$(".who")[l >> 1].click(); $$(".leg")[l].click(); }
  })()`);
};
await sealedWalk({ page: "trailpaws", slug: "trailpaws", name: "trailpaws walk", plan, run: 0 });
