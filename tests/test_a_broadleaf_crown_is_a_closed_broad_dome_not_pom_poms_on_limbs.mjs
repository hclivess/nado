/*
 * test_a_broadleaf_crown_is_a_closed_broad_dome_not_pom_poms_on_limbs.mjs — the Chlorophyll bar (operator 2026-11-29:
 * "Trees still" the worst of the picture). Photographed beside the reference's meadow oaks on 2026-11-30, our oak was
 * pom-poms of leaf cards on its shoot tips, the bare trunk and limbs showing through sky holes, one tuft floating free, a
 * column 0.78 as wide as tall with its leaves from 0.42 of its height up; and every leaf card wore a white sheen that read
 * as dry paper. Pinned from the models themselves (static/land-trees.js, land-species.js) and the page (static/land.js):
 *   1. A CLOSED CROWN: a share of the broadleaf's cards is laid over its crown's envelope (A.shell), so its side view has
 *      no holes — every row of the silhouette covered from edge to edge, in 0.5 m cells;
 *   2. BROAD AND LOW: an oak's crown at least 0.8 as wide as it is tall, its leaves from no higher than 0.3 of the tree up;
 *   3. NO STRAY TUFT: every leaf card touches or all but touches another — its nearest neighbour's centre no further off
 *      than 1.25 times their two half-widths (the shell's widest ring, spread over the biggest oaks, sits at ~1.16; the
 *      floating tuft photographed was metres clear);
 *   4. the far pictures still hold the whole crown (an atlas cell at least as wide as the widest crown);
 *   5. MATTE LEAVES: the near crowns' leaves are diffuse only, as the far crowns are — no specular sheen on a leaf card;
 *   6. ONE LEAF, ONE COLOUR: the light through a leaf warmed as the light off it is.
 * Run: node tests/test_a_broadleaf_crown_is_a_closed_broad_dome_not_pom_poms_on_limbs.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const T = await import(join(ROOT, "static", "land-trees.js")), Sp = await import(join(ROOT, "static", "land-species.js"));
const F = await import(join(ROOT, "static", "land-forest.js"));
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

const stats = [];
for (const H of [4, 5]) for (const seed of [11, 222, 3333, 44444]) {
  const { leaves, bark } = T.treeModel("broadleaf", H, seed, 0), P = leaves.pos, n = leaves.n;
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9, top = 0;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, P[i * 3]); x1 = Math.max(x1, P[i * 3]); y0 = Math.min(y0, P[i * 3 + 1]); y1 = Math.max(y1, P[i * 3 + 1]); z0 = Math.min(z0, P[i * 3 + 2]); z1 = Math.max(z1, P[i * 3 + 2]); }
  for (let i = 0; i < bark.n; i++) top = Math.max(top, bark.pos[i * 3 + 2]);
  top = Math.max(top, z1);
  // the side view in 0.5 m cells: covered cells over the cells between each row's outermost covered ones
  const c = 0.5, W = Math.ceil((x1 - x0) / c) + 1, Hh = Math.ceil((z1 - z0) / c) + 1, g = new Uint8Array(W * Hh);
  for (let q = 0; q < n; q += 4) {
    let a = 1e9, b = -1e9, d = 1e9, e = -1e9;
    for (let k = 0; k < 4; k++) { const i = q + k; a = Math.min(a, P[i * 3]); b = Math.max(b, P[i * 3]); d = Math.min(d, P[i * 3 + 2]); e = Math.max(e, P[i * 3 + 2]); }
    for (let u = Math.floor((a - x0) / c); u <= Math.floor((b - x0) / c); u++) for (let v = Math.floor((d - z0) / c); v <= Math.floor((e - z0) / c); v++) g[v * W + u] = 1;
  }
  let cov = 0, span = 0;
  for (let v = 0; v < Hh; v++) { let l = -1, r = -1; for (let u = 0; u < W; u++) if (g[v * W + u]) { if (l < 0) l = u; r = u; cov++; } if (l >= 0) span += r - l + 1; }
  // a floating tuft is a leaf card that touches no other: its nearest neighbour's centre further off than their two
  // half-widths together (a card's half-width: half its diagonal over the square root of 2)
  const ctr = [], half = [];
  for (let q = 0; q < n; q += 4) {
    ctr.push([0, 1, 2].map((d) => (P[q * 3 + d] + P[(q + 2) * 3 + d]) / 2));
    half.push(Math.hypot(P[q * 3] - P[(q + 2) * 3], P[q * 3 + 1] - P[(q + 2) * 3 + 1], P[q * 3 + 2] - P[(q + 2) * 3 + 2]) / 2 / Math.SQRT2);
  }
  let far = 0;
  for (let i = 0; i < ctr.length; i++) {
    let best = 1e9;
    for (let j = 0; j < ctr.length; j++) if (j !== i) best = Math.min(best, Math.hypot(ctr[i][0] - ctr[j][0], ctr[i][1] - ctr[j][1], ctr[i][2] - ctr[j][2]) / (half[i] + half[j]));
    far = Math.max(far, best);
  }
  stats.push({ wh: Math.max(x1 - x0, y1 - y0) / (z1 - z0), base: z0 / top, fill: cov / span, far });
}
const min = (k) => Math.min(...stats.map((s) => s[k])), max = (k) => Math.max(...stats.map((s) => s[k]));
ok(min("fill") >= 0.95, `1. the crown's side view is closed: ${(min("fill") * 100).toFixed(0)} % of every silhouette row covered at the least (0.5 m cells)`);
ok(min("wh") >= 0.8, `2. an oak's crown is broad: at least ${min("wh").toFixed(2)} as wide as tall (the shoots alone gave 0.69)`);
ok(max("base") <= 0.3, `2. …and low: its leaves from ${max("base").toFixed(2)} of the tree's height up at the highest (0.42 before)`);
ok(max("far") <= 1.25, `3. no stray tuft: every leaf card touches or all but touches another (the loneliest ${max("far").toFixed(2)} of their two half-widths apart; 1.25 at most)`);
const widest = 2 * T.REACH * Math.max(...Object.values(Sp.REACH_SCALE));
ok(F.ATLAS.wide >= widest, `4. a far picture holds the broadest crown whole (cell ${F.ATLAS.wide} m, crown ${widest.toFixed(1)} m)`);
const page = readFileSync(join(ROOT, "static", "land.js"), "utf8"), tm = page.slice(page.indexOf("function treeMaterials"), page.indexOf("return [bark, leaves];", page.indexOf("function treeMaterials")));
ok(/const leaves = new THREE\.MeshLambertNodeMaterial\(/.test(tm), "5. the near crowns' leaves are matte (diffuse only), as the far crowns are");
// 6. ONE LEAF, ONE COLOUR: the light through a leaf is warmed as the light off it is — unwarmed, the crown read as yellow
// front-lit flakes on an emerald backlit body (hue spread 18 degrees against the shot's oaks' 9-11; 11 warmed alike)
ok(/leaves\.emissiveNode = shadeByClouds\(s\.rgb\.mul\(TSL\.attribute\("color", "vec3"\)\)\.mul\(TSL\.vec3\(\.\.\.LEAF_WARM\)\)/.test(tm),
   "6. the light through a leaf is warmed as the light off it is (one colour whichever side the sun is on)");
// 8. A CROWN BODY (2026-12-01): through the gaps between its cards a crown showed sky or a black interior — the grain
// (8 px light step 15.4 against the shot's 9.5); a closed olive shell inside the near crown takes it to 14.0. It stays
// INSIDE the leaves (at 0.72 of the envelope it poked out as a dark polygon) and is not on the far model (its baked
// pictures darkened the far woods, p50 45 -> 34)
{ const near = T.treeModel("broadleaf", 4, 11, 0), far = T.treeModel("broadleaf", 4, 11, 2), tint = T.HULL_TINT;
  const isHull = (b, i) => Math.abs(b.col[i * 3] - tint[0]) < 1e-6 && Math.abs(b.col[i * 3 + 1] - tint[1]) < 1e-6 && Math.abs(b.col[i * 3 + 2] - tint[2]) < 1e-6;
  const hv = [...Array(near.bark.n).keys()].filter((i) => isHull(near.bark, i)), fv = [...Array(far.bark.n).keys()].filter((i) => isHull(far.bark, i));
  const L = near.leaves.pos, cx = [0, 1, 2].map((d) => { let t = 0; for (let i = 0; i < near.leaves.n; i++) t += L[i * 3 + d]; return t / near.leaves.n; });
  const rLeaf = Math.max(...[...Array(near.leaves.n).keys()].map((i) => Math.hypot(L[i * 3] - cx[0], L[i * 3 + 1] - cx[1])));
  const rHull = Math.max(...hv.map((i) => Math.hypot(near.bark.pos[i * 3] - cx[0], near.bark.pos[i * 3 + 1] - cx[1])));
  ok(hv.length === 77 && fv.length === 0 && rHull < 0.75 * rLeaf,
     `8. the near crown carries a closed olive body (${hv.length} vertices; the far model ${fv.length}), inside its leaves (${rHull.toFixed(1)} of ${rLeaf.toFixed(1)} m out)`); }
// 7. AS LIGHT AS THE SHOT'S: with the meadow's grass at the shot's exposure the near oak read darker than its meadow oaks
// (light p50 43 against 66, p90 88 against 105); lit 1.5 and warmed red 3.8 it reads p90 96, red/green 0.79 (shot 0.83)
{ const m = /const LEAF_LIT = ([\d.]+), LEAF_WARM = \[([\d.]+), ([\d.]+), ([\d.]+)\];/.exec(page);
  ok(!!m && +m[1] >= 1.45 && +m[2] / +m[3] >= 3.3, `7. the near leaves lit ${m && m[1]}x and warmed red ${m && (m[2] / m[3]).toFixed(2)}x green (at least 1.45 and 3.3: the shot's olive, not the darker emerald)`); }
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
