/* Pets, walked against the REAL contract: the care journey of one player's own animals — hatch an egg left in the nest
 * for weeks, feed a pet, train a stat and see its progress recorded, name it for life, and release a spare.
 * tests/_dapp_walk.mjs runs the page in Chromium with tests/_dapp_node.py executing every click.
 * Setup (mint/hatch) goes through w.apply: adopting is walked by test_pets_walk_adopt_and_raise_a_building.mjs, and the
 * pets here need chosen ids so the deep link (?pet=) a player shares lands on each.
 * Run: node tests/test_pets_walk_care_for_a_pet_from_egg_to_release.mjs
 */
import { startWalk, eggPrice } from "./_dapp_walk.mjs";
const w = await startWalk({ page: "pets", game: "pets", name: import.meta.url });
if (!w) process.exit(0);
const NADO = 10 ** 10;
const ok = (r) => !/^(revert|skip|error)/i.test(r.result || "");
try {
  w.covers("hatch", "feed", "train", "train_resolve", "name", "release");
  // two eggs of mine: 101 hatches, 102 is left in the nest for 18,001 blocks — #249: its animal is H(its id), so it
  // still hatches as itself (no re-roll, no fee; there was a paid "rebirth" while the gene came from block hashes)
  for (const pid of [101, 102]) w.check(`setup: egg #${pid} adopted`, ok(await w.apply({ method: "mint", args: [pid], value: eggPrice(pid) })));
  await w.advance(3);
  w.check("setup: #101 hatched", ok(await w.apply({ method: "hatch", args: [101] })));
  await w.advance(18001);
  await w.signIn();

  // ---- the long-left egg says what is inside and hatches from its button
  await w.load(`!!document.getElementById("btnMint")`, 30000, "/?pet=102");
  await w.until("the egg's contents", `/Inside:/.test((document.getElementById("hatchHint") || {}).textContent || "")`);
  w.check("a long-left egg offers no paid re-roll", await w.evl(`!document.getElementById("btnRebirth")`));
  await w.press("btnHatch");
  const hb = await w.signed("hatch");
  w.check("...and hatches as the animal it showed, accepted", hb.ok, hb.result);

  // ---- feed: the belly starts full (START_BELLY == BELLY_CAP), so time passes first, as it would for a real pet
  await w.advance(120000);
  await w.load(`!!document.getElementById("btnFeed")`, 30000, "/?pet=101");
  await w.until("the feed row", `(() => { const e = document.getElementById("btnFeed"); return e && e.offsetParent !== null; })()`);
  await w.set("feedAmt", "0.05");                // a small meal: #101 is H(101)'s animal now, whose belly 1 NADO overfills
  await w.press("btnFeed");
  const fd = await w.signed("feed");
  w.check("Feed sends a meal the contract accepts", fd.ok, fd.result);

  // ---- train a stat; the result reveals itself once its blocks exist
  await w.load(`!!document.querySelector("#statList [data-train]")`, 30000, "/?pet=101");
  await w.press(`#statList [data-train="0"]`);
  const tr = await w.signed("train");
  w.check("Train sends a session the contract accepts", tr.ok, tr.result);
  await w.load(`!!document.getElementById("btnFeed")`, 30000, "/?pet=101");
  await w.advance(4);
  const res = await w.signed("train_resolve", 40000);
  w.check("...and the session's progress is recorded without a second tap, accepted", res.ok, res.result);
  await w.until("the session closed on the page", `!document.querySelector("#trainPending:not(.hidden) .waitpulse")`, 20000).catch(() => null);

  // ---- name it (permanent: the wallet confirms)
  await w.load(`!!document.getElementById("btnRename")`, 30000, "/?pet=101");
  await w.until("the name field", `(() => { const e = document.getElementById("nameInput"); return e && e.offsetParent !== null; })()`);
  await w.set("nameInput", "Biscuit");
  await w.press("btnRename");
  const nm = await w.signed("name");
  w.check("Name sends a name the contract accepts", nm.ok, nm.result);
  await w.load(`!!document.getElementById("btnRename")`, 30000, "/?pet=101");
  const named = await w.until("the name field gone (named for life)", `(() => { const e = document.getElementById("btnRename"); return e && e.offsetParent === null; })()`, 20000).catch(() => false);
  w.check("...and the page stops offering a second name", named);

  // ---- release the spare egg
  await w.load(`!!document.getElementById("btnRelease")`, 30000, "/?pet=102");
  await w.press("btnRelease");
  const rl = await w.signed("release");
  w.check("Release sends a release the contract accepts", rl.ok, rl.result);
} catch (e) { await w.abort(e); }
await w.finish();
