/* Pets, walked against the REAL contract: adopt an egg (it hatches in the same approval), then raise the building the pet's
 * trade allows. tests/_dapp_walk.mjs runs the page in Chromium with tests/_dapp_node.py executing every click.
 * Run: node tests/test_pets_walk_adopt_and_raise_a_building.mjs
 */
import { startWalk } from "./_dapp_walk.mjs";
const w = await startWalk({ page: "pets", game: "pets", name: import.meta.url });
if (!w) process.exit(0);
try {
  w.covers("mint", "hatch", "build");
  await w.signIn();
  await w.load(`!!document.getElementById("btnMint") && !document.getElementById("btnMint").disabled`);
  await w.click("btnMint");
  const m = await w.signed("mint");
  w.check("Adopt mints an egg the contract accepts", m.ok, m.result);
  await w.load(`!!document.getElementById("btnMint")`);
  await w.advance(2);
  const pet = await w.until("the hatched pet in the homestead", `(() => { const p = document.getElementById("buildPet"); return p && p.options.length && p.value ? p.value : null; })()`, 40000);
  w.check("the hatched pet is offered as a builder", !!pet, pet);
  await w.click("btnBuild");
  const b = await w.signed("build");
  w.check("Raise sends a build the contract accepts", b.ok, b.result);
  await w.load(`!!document.getElementById("btnMint")`);
  const has = await w.until("the building listed", `(() => { const l = document.getElementById("baseList"); return l && l.querySelector(".bColl, .bUp") ? true : null; })()`, 30000).catch(() => false);
  w.check("...and the building shows in the homestead afterwards", has, "");
} catch (e) { await w.abort(e); }
await w.finish();
