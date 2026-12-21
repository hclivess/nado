/* Pets, walked against the REAL contract: the homestead and the bag — put pets to work in a building of each trade,
 * collect, raise a building a level with the timber and stone the others made, feed a hungry pet from the barn, then
 * the gear the buildings turn up: fuse one item into another, equip it, take it off, re-roll it (the paid pin, then the
 * value-free reveal the page sends by itself once the beacon exists), scrap another, and combine two pets of a species.
 * tests/_dapp_walk.mjs runs the page in Chromium with tests/_dapp_node.py executing every click.
 * SETUP by w.apply, not walked: the eggs (adopting is the pilot walk's job) and the many collects that grind out
 * materials and finds between the walked clicks. collect is PERMISSIONLESS and pays the base's OWNER, so these are a
 * neighbour settling my bases — the yield and the finds are mine either way.
 * Run: node tests/test_pets_walk_run_a_homestead_and_its_gear.mjs
 */
import { startWalk, realAddress, eggPrice } from "./_dapp_walk.mjs";
const w = await startWalk({ page: "pets", game: "pets", name: import.meta.url });
if (!w) process.exit(0);
const NADO = 10 ** 10;
const ok = (r) => !/^(revert|skip|error)/i.test(r.result || "");
const NEIGHBOUR = realAddress("ce");
const me = (v) => String(v || "").toLowerCase() === w.ADDR.toLowerCase();
const ROUND = 15000;            // < STALE (18000): a find pinned one round is still revealed by the next collect
const res = async () => Promise.all([0, 1, 2, 3, 4].map(async (k) => Number((await w.view("res_of", [w.ADDR, k])) || 0)));
// the storage view leaves zero values out (trade 0, gear slot 0, "not worn"), so every read defaults to 0
const g = (sto, map, k) => Number((sto[map] || {})[k] || 0);
const home = `!!document.getElementById("baseList")`;
try {
  w.covers("staff", "collect", "upgrade", "provision", "fuse", "equip", "unequip", "reroll", "scrap", "combine");

  // ---- eggs until there is a worker for every trade AND two pets of one species (to combine)
  let pid = 2000, sto, worker = {}, pair = null;
  for (let batch = 0; batch < 6 && !(Object.keys(worker).length === 5 && pair); batch++) {
    const ids = []; for (let i = 0; i < 20; i++) ids.push(++pid);
    for (const x of ids) await w.apply({ method: "mint", args: [x], value: eggPrice(x) });
    await w.advance(3);
    for (const x of ids) await w.apply({ method: "hatch", args: [x] });
    sto = (await w.state()).storage;
    const bySi = {};
    for (const [k, si] of Object.entries(sto.si || {})) (bySi[si] = bySi[si] || []).push(k);
    pair = Object.values(bySi).find((l) => l.length >= 2) || null;
    for (const [k, si] of Object.entries(sto.si || {})) {
      const t = Number(si) % 5;
      if (!worker[t] && !(pair && pair.includes(k))) worker[t] = k;
    }
  }
  w.check("setup: a worker of every trade and a same-species pair hatched", Object.keys(worker).length === 5 && !!pair,
    JSON.stringify({ worker, pair }));
  await w.signIn();

  // ---- raise a building of each trade (the walked Raise button), then put its pet to work from the base's own picker
  // ONE page load for the whole homestead, as a player stays on it: the page's 3 s refresh shows every effect. (A
  // reload drops the SDK's in-memory inflight record, and the click guard it leaves behind then holds the button at
  // "confirming…" until its 2-minute TTL even though the action landed — see the report of this walk.)
  await w.load(home);
  for (let t = 0; t < 5; t++) {
    await w.until("the builder picker", `!!document.getElementById("buildPet")`);
    await w.set("buildTrade", t);
    await w.set("buildPet", worker[t]);
    await w.press("btnBuild");
    const b = await w.signed("build");
    w.check(`setup: raised building of trade ${t}`, b.ok, b.result);
  }
  sto = (await w.state()).storage;
  const bases = Object.keys(sto.bo || {}).filter((b) => me(sto.bo[b]));
  const tradeOfBase = Object.fromEntries(bases.map((b) => [b, g(sto, "bt", b)]));
  w.check("five buildings of mine on chain", bases.length === 5, bases.join(","));
  let staffed = 0;
  for (const b of bases) {
    const sel = `.bStaff[data-b="${b}"]`;
    await w.until("the staff picker of " + b, `(() => { const s = document.querySelector(${JSON.stringify(sel)});
      return !!s && [...s.options].some((o) => o.value === ${JSON.stringify(worker[tradeOfBase[b]])}); })()`);
    await w.set(sel, worker[tradeOfBase[b]]);
    const s = await w.signed("staff");
    if (s.ok && JSON.stringify(s.args).includes(worker[tradeOfBase[b]])) staffed++;
  }
  w.check("Choosing a worker in each base's picker staffs it, accepted (5 of 5)", staffed === 5, staffed);

  // ---- one round of work, then the walked Collect on the farm
  await w.advance(ROUND);
  const farm = bases.find((b) => tradeOfBase[b] === 0);
  await w.press(`.bColl[data-b="${farm}"]`);
  const c = await w.signed("collect");
  w.check("Collect banks the farm's harvest, accepted", c.ok && JSON.stringify(c.args).includes(farm), c.result);
  w.check("...and the fodder is in my store afterwards", (await res())[0] > 0, JSON.stringify(await res()));

  // ---- grind: rounds of work, a neighbour settling every base, until there is enough for the walk below
  const items = () => Object.keys(sto.io || {}).filter((i) => me(sto.io[i]));
  const fusePair = () => {
    const mine = items().filter((i) => !g(sto, "ie", i) && !g(sto, "irp", i));
    for (const a of mine) for (const b of mine)
      if (a !== b && g(sto, "it", a) === g(sto, "it", b) && g(sto, "ir", a) < 4 && g(sto, "ir", b) >= g(sto, "ir", a)) return [a, b];
    return null;
  };
  let round = 0, R = [0, 0, 0, 0, 0], fp = null;
  const enough = (r, nt) => r[1] >= 80 + 20 * nt + 10 * nt && r[2] >= 60 + 20 * nt + 10 * nt && r[3] >= 20 * nt + 10 * nt
    && r[4] >= 25 * nt + 10 * nt && r[0] >= 1;
  for (; round < 22; round++) {
    sto = (await w.state()).storage; R = await res(); fp = fusePair();
    if (fp && items().length >= 3 && enough(R, g(sto, "ir", fp[0]) + 1)) break;
    await w.advance(ROUND);
    for (const b of bases) await w.apply({ method: "collect", args: [Number(b)] }, NEIGHBOUR);
  }
  w.check("setup: the bases turned up three finds (two of one slot) and the materials",
    !!fp && items().length >= 3, JSON.stringify({ round, R, items: items().length }));

  // ---- raise the farm a level with the sawmill's timber and the quarry's stone
  await w.press(`.bUp[data-b="${farm}"]`);
  const u = await w.signed("upgrade");
  w.check("Upgrade lifts the farm to level 2, paid in NADO + timber + stone, accepted",
    u.ok && g((await w.state()).storage, "bl", farm) === 2, u.result);

  // ---- the bag: fuse the food into the target
  const [tid, fid] = fp, r0 = g(sto, "ir", tid);
  // tapping a selected slot DESELECTS it (renderBag), so tap only when it is not already the open item
  const pickOpen = async (iid) => { await w.until("item " + iid + " in the bag", `!!document.querySelector('.slot[data-i="${iid}"]')`);
    if (!(await w.evl(`!!document.querySelector('.slot.sel[data-i="${iid}"]')`))) await w.click(`.slot[data-i="${iid}"]`); };
  await pickOpen(tid);
  await w.until("the fuse row", `!!document.getElementById("fuseFood")`);
  await w.set("fuseFood", fid);
  await w.press("btnFuse");
  const f = await w.signed("fuse");
  const sf = (await w.state()).storage;
  w.check("Fuse lifts the item a tier and consumes the food, accepted",
    f.ok && g(sf, "ir", tid) === r0 + 1 && !me((sf.io || {})[fid]), f.result);

  // ---- equip it, take it off
  await pickOpen(tid);
  await w.press("btnEquip");
  const e = await w.signed("equip");
  w.check("Equip puts the item on a pet, accepted", e.ok, e.result);
  await pickOpen(tid);
  await w.press("btnUnequip");
  const ue = await w.signed("unequip");
  w.check("Take off returns it to the bag, accepted", ue.ok, ue.result);

  // ---- re-roll: the paid pin, then (once its beacon exists) the page reveals it on its own
  await pickOpen(tid);
  await w.press("btnReroll");
  const rr = await w.signed("reroll");
  w.check("Re-roll pays and pins a later beacon, accepted", rr.ok && JSON.stringify(rr.value || "").includes("500000000"), rr.result);
  await w.advance(200);                          // past the pinned epoch (epoch(cursor) + 2)
  const rv = await w.signed("reroll", 40000);
  w.check("...and the page reveals the re-roll without a tap, value-free, accepted", rv.ok && !rv.value, JSON.stringify(rv.value) + " " + rv.result);

  // ---- scrap another find for essence
  sto = (await w.state()).storage;
  const junk = items().find((i) => i !== tid && !g(sto, "ie", i));
  const ess0 = (await res())[4];
  await pickOpen(junk);
  await w.press("btnScrap");
  const sc = await w.signed("scrap");
  w.check("Scrap turns an item into essence, accepted", sc.ok && (await res())[4] > ess0, sc.result);

  // ---- feed a hungry pet from the barn (bellies start full; wait until one is under half)
  sto = (await w.state()).storage;
  const cur = (await w.state()).cursor;
  const fullest = Math.max(...Object.keys(sto.fu || {}).filter((k) => me(sto.ow[k])).map((k) => g(sto, "fu", k)));
  const need = fullest - 216000 + 10 - cur;     // the page's own "hungry": life < BELLY_CAP / 2
  if (need > 0) await w.advance(need);
  await w.press("btnFeedAll");
  const pv = await w.signed("provision");
  w.check("Feed the barn feeds the hungriest pet from stored fodder, accepted", pv.ok, pv.result);

  // ---- combine the two pets of one species
  await w.load(`!!document.getElementById("btnMint")`, 30000, "/?pet=" + pair[0]);
  await w.press("btnCombine");
  const cb = await w.signed("combine");
  w.check("Combine merges a duplicate into the pet, accepted", cb.ok, cb.result);
} catch (e) { await w.abort(e); }
await w.finish();
