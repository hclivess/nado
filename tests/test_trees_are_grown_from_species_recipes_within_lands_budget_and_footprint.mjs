/*
 * test_trees_are_grown_from_species_recipes_within_lands_budget_and_footprint.mjs — Land's trees are GROWN from species
 * recipes (static/land-species.js: Solstice's recipes and growth, MIT, adapted to Land — operator 2026-11-08, "adapt the
 * tree builder to our needs", #138):
 *   1. the recipes are Solstice's, read by the same format (heights, trunks, crowns, levels with spans and whorls), and
 *      its MIT notice travels with them;
 *   2. a species' shape survives the adaptation: a fir is a cone (its crown far narrower at the top than at the bottom),
 *      an oak's crown spreads wider for its height than a birch's;
 *   3. every model fits Land: DRAWN taller than its cells (#210: the species' DRAWN scale times the cells' top, its crown
 *      within REACH x REACH_SCALE — the cells stay as they were, 3 m and more up), and within the frame
 *      budget near and far (vertices per model, measured against the builder it replaced);
 *   4. the same seed grows the same tree, another seed another;
 *   5. the mesher still caches a few variants per kind and height, so a forest costs its distinct models only.
 *
 * Run: node tests/test_trees_are_grown_from_species_recipes_within_lands_budget_and_footprint.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const S = await import(join(ROOT, "static", "land-species.js")), T = await import(join(ROOT, "static", "land-trees.js"));
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS  " : "FAIL  ") + m); if (!c) fails++; };

// 1
const oak = S.parseSpecies(S.RECIPES.oak), fir = S.parseSpecies(S.RECIPES.fir);
ok(oak.height === 11 && oak.trunk.radius === 0.24 && oak.crown === "round" && oak.levels.length === 3 && oak.levels[0].angle[0] === 72 && oak.levels[0].span[1] === 0.97,
   "the oak recipe reads as Solstice wrote it");
ok(fir.crown === "cone" && fir.levels[0].whorl === 5 && fir.levels[1].perMetre === 10, "the fir's whorls and cone read as written");
const src = readFileSync(join(ROOT, "static", "land-species.js"), "utf8");
ok(/MIT licence/.test(src) && /Copyright \(c\) 2026 SamG-Coder/.test(src) && /github\.com\/SamG-Coder\/solstice/.test(src), "Solstice's MIT notice travels with the recipes");
ok(["broadleaf", "birch", "conifer", "bush"].every((k) => S.RECIPES[S.ADAPT[k].recipe]), "every grown Land kind names a recipe");

// 2 + 3
const stats = (m) => {
  let top = 0, reach = 0; const pts = [];
  for (const b of [m.bark, m.leaves]) for (let i = 0; i < b.n; i++) { const x = b.pos[i * 3], y = b.pos[i * 3 + 1], z = b.pos[i * 3 + 2]; top = Math.max(top, z); reach = Math.max(reach, Math.hypot(x, y)); pts.push([x, y, z]); }
  return { top, reach, verts: m.bark.n + m.leaves.n, pts };
};
// a fir's taper as Solstice's own test measures it (tree.rs): its leaves' width in their top third over their bottom third
const taper = (m) => {
  const L = m.leaves; let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < L.n; i++) { lo = Math.min(lo, L.pos[i * 3 + 2]); hi = Math.max(hi, L.pos[i * 3 + 2]); }
  const third = (a, b) => { let mn = Infinity, mx = -Infinity; for (let i = 0; i < L.n; i++) { const y = (L.pos[i * 3 + 2] - lo) / (hi - lo); if (y >= a && y < b) { mn = Math.min(mn, L.pos[i * 3]); mx = Math.max(mx, L.pos[i * 3]); } } return mx - mn; };
  return third(0.67, 1) / third(0, 0.33);
};
// Solstice requires taper < 0.6 of its fir at one seed; Land's random stream differs from Solstice's, so a seed number
// names a different tree here — the species' shape is the average over many trees, and no single one may be top-heavy
const tapers = [2, 7, 11, 23, 99, 4242, 31337, 65537].map((sd) => taper(T.treeModel("conifer", 9, sd, 0)));
const mean = tapers.reduce((a, b) => a + b, 0) / tapers.length;
ok(mean < 0.6 && Math.max(...tapers) < 0.7,
   `a fir is a narrow cone, as Solstice requires of its own (top third / bottom third: ${mean.toFixed(2)} on average over 8 trees < 0.6, none above 0.7: ${tapers.map((t) => t.toFixed(2)).join(" ")})`);
const o = stats(T.treeModel("broadleaf", 5, 7, 0)), bi = stats(T.treeModel("birch", 7, 7, 0));
ok(o.reach / o.top > bi.reach / bi.top, `an oak spreads wider for its height than a birch (${(o.reach / o.top).toFixed(2)} vs ${(bi.reach / bi.top).toFixed(2)})`);
// DRAWN TALLER THAN THE CELLS (#210, the Chlorophyll bar): the drawn heights within the sourced ranges' reach (Wikipedia:
// beech typically 25-35 m, ~20 m in the open; silver birch 15-25 m; Norway spruce 35-55 m — ours stay under the spruce, a
// design choice so the town is not dwarfed), and no taller than DRAWN times the cells allow
{ const tops = { broadleaf: S.drawnTop("broadleaf", 4), birch: S.drawnTop("birch", 6), conifer: S.drawnTop("conifer", 7) };
  ok(tops.broadleaf >= 15 && tops.birch >= 15 && tops.conifer >= 15 && tops.conifer <= 55,
     `the smallest of each kind is drawn tree-sized: broadleaf ${tops.broadleaf.toFixed(1)} m, birch ${tops.birch.toFixed(1)} m, conifer ${tops.conifer.toFixed(1)} m (cells: 4-7 m)`); }
// near 4,400 (was 2,800 — 2026-11-25, operator: crowns of a few hundred large cards read as "2002 garbage"; the broadleaf now
// 760 smaller cards, the birch 600 — the frame-rate cost the operator accepted, near trees only); far unchanged
const BUDGET = { 0: 4400, 2: 520 };                    // the builder it replaced: 2,196 near (its fir) and 381 far at most
for (const [k, h] of [["broadleaf", 4], ["broadleaf", 5], ["birch", 6], ["birch", 7], ["conifer", 6], ["conifer", 10], ["bush", 1]]) for (const lod of [0, 2]) {
  const m = stats(T.treeModel(k, h, 4242, lod)), top = S.drawnTop(k, h), reach = T.REACH * (S.REACH_SCALE[k] || 1), d = S.DRAWN[k] || 1;
  ok(m.reach <= reach + 1e-9 && m.verts <= BUDGET[lod] && Math.abs(m.top - top) < 0.9 * d,
     `${k} ${h} m (lod ${lod}): within its drawn reach (${m.reach.toFixed(2)} of ${reach.toFixed(2)} m), its top at its drawn height (${m.top.toFixed(1)} of ${top.toFixed(1)} m), ${m.verts} vertices within ${BUDGET[lod]}`);
}
// 4
const a = T.treeModel("broadleaf", 5, 11, 0), a2 = T.treeModel("broadleaf", 5, 11, 0), b = T.treeModel("broadleaf", 5, 12, 0);
ok(JSON.stringify(a.leaves.pos) === JSON.stringify(a2.leaves.pos) && JSON.stringify(a.leaves.pos) !== JSON.stringify(b.leaves.pos), "the same seed grows the same tree, another seed another");
// 5
const mesher = readFileSync(join(ROOT, "static", "land-mesher.js"), "utf8");
ok(/const key = t\.kind \+ ":" \+ t\.height \+ ":" \+ variant \+ ":" \+ far;/.test(mesher) && /models\.get\(key\)/.test(mesher), "the mesher caches a few variants per kind and height");

// A ROOT FLARE (#181, playtest 2026-11-11: trunks ended in a flat faceted cut standing on the grass): in every kind's
// LOD0 model the trunk's lowest ring is at least a third wider than the trunk a tenth of the height up, and its first
// ring sits under the ground (z < 0), so no cut face rests on the surface
for (const kind of ["broadleaf", "birch", "conifer"]) {                 // (a bush has no trunk to flare)
  const b = T.treeModel(kind, 12, 7, 0).bark, sp = S.parseSpecies(S.RECIPES[S.ADAPT[kind].recipe]);
  // the first ring is the one under the ground (no limb goes there): its width in x against the recipe's own trunk
  // diameter at this height — the flare is half as much again on top of the tube's base taper
  let lo = Infinity, hi = -Infinity, zmin = Infinity;
  for (let i = 0; i < b.n; i++) { const z = b.pos[i * 3 + 2]; zmin = Math.min(zmin, z); if (z < 0) { lo = Math.min(lo, b.pos[i * 3]); hi = Math.max(hi, b.pos[i * 3]); } }
  const base = hi - lo, plain = 2 * sp.trunk.radius * (12 / sp.height);
  ok(zmin < 0 && base >= 1.3 * plain && base <= 3 * plain, `${kind}: the trunk's first ring is under the ground (${zmin.toFixed(2)} m) and flared — ${base.toFixed(2)} m wide against the recipe's ${plain.toFixed(2)} m trunk`);
}


// ROOTS (#211, 2026-12-23): below 1.5 m a trunk was one straight round cone, a post stood on the ground. At ground level the
// near trunk is uneven round the stem (ridges and hollows), above the roots it is round, and the middle model has the same tree
for (const kind of ["broadleaf", "birch", "conifer"]) {
  const near = T.treeModel(kind, 12, 7, 0).bark, mid = T.treeModel(kind, 12, 7, 1).bark, per = 13;   // 12 sides and the seam
  const round = (r) => { const p = [...Array(per - 1).keys()].map((s) => near.pos.slice((r * per + s) * 3, (r * per + s) * 3 + 3));
    const c = [0, 1, 2].map((k) => p.reduce((n, q) => n + q[k], 0) / p.length), d = p.map((q) => Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]));
    return { z: c[2], wide: Math.max(...d), ratio: Math.max(...d) / Math.min(...d) }; };
  const rings = [...Array(12).keys()].map(round), foot = rings.filter((r) => Math.abs(r.z) < 0.1), above = rings.filter((r) => r.z > 1.2);
  ok(foot.length === 1 && foot[0].ratio > 1.2, `${kind}: at the ground the trunk runs out into roots (widest over narrowest ${foot[0]?.ratio.toFixed(2)})`);
  // on a river bank the ground falls away beside a tree and showed the foot's cut end: it goes deep and closes inward
  ok(rings[0].z <= -0.6 && rings[0].wide < 0.5 * foot[0]?.wide, `${kind}: the trunk's foot closes inward under the ground (${rings[0].z.toFixed(2)} m, ${(rings[0].wide / foot[0]?.wide).toFixed(2)} of its width at the ground)`);
  ok(above.length > 0 && above.every((r) => r.ratio < 1.02), `${kind}: above its roots the trunk is round (${above.map((r) => r.ratio.toFixed(2)).join(" ")})`);
  // counted ring by ring, the bark pictures round the stem changed with the girth and the bark was dragged sideways there
  const turns = rings.map((_, r) => near.uv[(r * per + per - 1) * 2] - near.uv[r * per * 2]);
  ok(turns.every((u) => u === turns[0] && Number.isInteger(u)), `${kind}: the bark goes round the trunk the same whole number of times at every ring (${[...new Set(turns)]})`);
  const tip = (b) => { let t = -Infinity; for (let i = 0; i < b.n; i++) t = Math.max(t, b.pos[i * 3 + 2]); return t; };
  ok(Math.abs(tip(near) - tip(mid)) < 0.5, `${kind}: the roots take nothing from the seed's random stream, so near and middle are one tree`);
}


// A MIDDLE LEVEL OF DETAIL (#150): a tree at LOD1 (a chunk 48–64 m off) is lighter than the near model and heavier than
// the far one, in bark and in leaves alike — every trunked kind, the same seed
for (const kind of ["broadleaf", "birch", "conifer"]) {
  const v = [0, 1, 2].map((lod) => { const m = T.treeModel(kind, 12, 7, lod); return [m.bark.n, m.leaves.n]; });
  ok(v[0][0] > v[1][0] && v[1][0] > v[2][0] && v[0][1] > v[1][1] && v[1][1] > v[2][1], `${kind}: LOD1 sits between LOD0 and LOD2 (bark ${v.map((x) => x[0]).join(" > ")}, leaves ${v.map((x) => x[1]).join(" > ")})`);
}

// #150: the middle level of a broadleaf and a birch drops the twig level (the far limb depth), a conifer's and a bush's
// keep theirs (their far depth is a bare trunk or nothing, and on Low level 1 is drawn beside the player)
{
  const T2 = await import(join(ROOT, "static", "land-trees.js"));
  const bark = (kind, h, lod) => { let b = 0; for (let s = 1; s <= 6; s++) b += T2.treeModel(kind, h, s * 7919, lod).bark.idx.length / 3; return b / 6; };
  const bl = [bark("broadleaf", 5, 0), bark("broadleaf", 5, 1)], bi = [bark("birch", 6, 0), bark("birch", 6, 1)];
  const co = [bark("conifer", 8, 0), bark("conifer", 8, 1)], bu = [bark("bush", 1, 0), bark("bush", 1, 1)];
  ok(bl[1] < bl[0] * 0.45 && bi[1] < bi[0] * 0.8, `#150: the middle broadleaf and birch drop their twigs (bark ${Math.round(bl[0])} → ${Math.round(bl[1])}, ${Math.round(bi[0])} → ${Math.round(bi[1])})`);
  ok(bu[1] > bu[0] * 0.8, `…the middle bush keeps its stems (bark ${Math.round(bu[0])} → ${Math.round(bu[1])})`);
  // the conifer's middle level has a budget of its own: 70 of its 100 limbs and 110 of its 120 needle sprays — its far
  // depth (the bare trunk) would stand beside a player on Low; photographed beside the near and far models
  const leaves = (kind, h, lod) => { let l = 0; for (let s = 1; s <= 6; s++) l += T2.treeModel(kind, h, s * 7919, lod).leaves.idx.length / 3; return l / 6; };
  const cl = [leaves("conifer", 8, 1), leaves("conifer", 8, 2)];
  ok(co[1] > co[0] * 0.35 && co[1] < co[0] * 0.6, `…the middle conifer keeps most of its limbs on a budget of its own (bark ${Math.round(co[0])} → ${Math.round(co[1])}, against 1,260 with every limb)`);
  ok(cl[0] > cl[1] * 1.6, `…and a full crown of needles (${Math.round(cl[0])} triangles, against ${Math.round(cl[1])} at the far level)`);
}
// #150: the meadow's field plants have a lite build from the middle level on — of the 51k bark in the landing's 45
// middle chunks the planet's six trees made 2.6k, the rest was wheat, flax and berry bushes drawn as if near
{
  const T3 = await import(join(ROOT, "static", "land-trees.js"));
  const b = (m) => m.bark.idx.length / 3;
  const pairs = [["wheat", b(T3.wheatModel(500, true)), b(T3.wheatModel(500, true, true))], ["flax", b(T3.flaxModel(500)), b(T3.flaxModel(500, true))], ["berry bush", b(T3.berryBushModel(500)), b(T3.berryBushModel(500, true))]];
  ok(pairs.every(([, f, l]) => l > 0 && l < f * 0.5), "the lite wheat, flax and berry bush carry under half the full build's triangles: " + pairs.map(([n, f, l]) => `${n} ${f} → ${l}`).join(", "));
  const mesher = readFileSync(join(ROOT, "static", "land-mesher.js"), "utf8");
  ok(/flaxModel\([^\n]*, lod >= 1\)/.test(mesher) && /wheatModel\([^\n]*b === B\.wheat, lod >= 1\)/.test(mesher) && /berryBushModel\([^\n]*, lod >= 1\)/.test(mesher), "…and the mesher draws the lite build from the middle level on");
}
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
