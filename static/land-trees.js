// land-trees.js — the forest's drawn models (imported by the mesher worker, static/land-mesher.js). Pure geometry: no
// three.js, no DOM.
//
// THE CELLS ARE THE TREE; THIS IS ITS PICTURE ("overall not impressive", operator 2026-11-06; fidelity bar: a custom-
// engine forest showcase). A tree's cells (land-world treeAt/treeCell) stay the data — what is gathered, what blocks a
// walker, what the server and the commitment see. While every one of a tree's cells is untouched the mesher draws THIS
// model in their place: a tapered trunk that forks into limbs and twigs, carrying alpha-cut leaf cards from a painted
// atlas (static/land.js paintLeaves), every vertex weighted for the wind. A tree someone has cut into is drawn as its
// cells again, so the picture never shows wood that is no longer there.
//
// GROWN, NOT HAND-PLACED (2026-11-08, #138): broadleaf, birch, conifer and bush grow from Solstice's species recipes —
// an oak, a silver birch, a fir, a bush — by its growth (static/land-species.js, MIT), fitted here to Land's cells,
// footprint and budget; only the palm, which Solstice has no recipe for, is still built by hand below.
//
// A model is a function of (kind, height, seed, lod) — the same tree on every screen. Local axes: x east, y north, z up,
// metres from the root at ground level. Every model stays inside its tree's cells' footprint (2 columns around the root,
// TREE_REACH above), so no tree is drawn over a neighbouring plot.
//
// Leaf atlas: 2 x 2 tiles, (t & 1, t >> 1) — 0 broadleaf cluster, 1 birch cluster, 2 needle spray (twig along v),
// 3 palm frond (rachis along v). Bark: tile 0 bark, 1 birch (static/land.js picks the texture).
import { growPlant, ADAPT, at, drawnTop, REACH_SCALE, CARD_SCALE } from "./land-species.js";
export const LEAF_TILE = { broadleaf: 0, birch: 1, conifer: 2, palm: 3, bush: 0 };
export const REACH = 2.45;                     // no vertex further than this from the trunk's axis (the cells reach 2.5)

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dirAt = (az, el) => [Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)];
// keep a point inside the footprint: pull it toward the axis when it strays past REACH
// (a grown tree's crown reaches REACH x its kind's REACH_SCALE — drawn taller than its cells, #210 — set while it grows)
let reachNow = REACH;
const clampR = (p) => { const r = Math.hypot(p[0], p[1]); return r <= reachNow ? p : [p[0] * reachNow / r, p[1] * reachNow / r, p[2]]; };

function part() { return { pos: [], nor: [], uv: [], tile: [], col: [], wind: [], n: 0, idx: [] }; }

/** ROOTS (#211, 2026-12-23, photographed at the shore): below 1.5 m a trunk was ONE straight cone with a round foot, a post
 *  stood on the ground. A real one runs out into a few uneven ridges that go down into the soil. Three and five waves round
 *  the stem, so no two ridges match; `turn` sets where they stand. Returns the share the girth grows by at angle `ang`. */
const ROOT_RINGS = [-0.45, -0.2, 0, 0.12, 0.26, 0.45, 0.7, 1.0], ROOT_TOP = 1.1, ROOT_SPREAD = 0.42, ROOT_SIDES = 12, ROOT_DEEP = 0.7;
const ridge = (ang, turn) => Math.max(0, 0.6 * Math.cos(3 * ang + turn) + 0.4 * Math.cos(5 * ang + 2.3 * turn));
/** The trunk's rings with the ones its roots need added between them, the girth between two rings on their straight line. */
function rootRings(pts, rad) {
  const P = [pts[0]], Q = [rad[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], c = pts[i];
    for (const z of ROOT_RINGS) if (z > a[2] + 0.05 && z < c[2] - 0.05) {
      const t = (z - a[2]) / (c[2] - a[2]);
      P.push(add(a, mul(sub(c, a), t))); Q.push(rad[i - 1] + (rad[i] - rad[i - 1]) * t);
    }
    P.push(c); Q.push(rad[i]);
  }
  return [P, Q];
}

/** A tapered tube along `pts` ([[x,y,z], ...]) with radii `rad`; sway(i) is the wind weight of ring i. `swell(i, ang)`: the
 *  share ring i's girth grows by at that angle (a trunk's roots). */
function tube(b, pts, rad, sides, sway, tile, tint, swell = null) {
  const base = b.n;
  // ONE count of bark pictures round the whole stem, and a whole one (#211, photographed 2026-12-23): counted ring by ring,
  // it changed where the girth did and dragged the bark sideways between those two rings; a half picture left a seam. The
  // girth read is the one 1.8 m along, above a trunk's roots; a shorter stem's is its foot
  let along = 0, k = 0;
  while (k + 1 < pts.length && along < 1.8) { k++; along += Math.hypot(...sub(pts[k], pts[k - 1])); }
  const round = tile === 1 ? 2 : Math.max(1, Math.round(rad[along < 1.8 ? 0 : k] * 4));
  let len = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i) len += Math.hypot(...sub(pts[i], pts[i - 1]));
    const d = norm(sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]));
    let a = norm(cross(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), c = cross(d, a);
    for (let s = 0; s <= sides; s++) {
      const ang = (s / sides) * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
      const out = add(mul(a, ca), mul(c, sa)), g = swell ? 1 + swell(i, ang) : 1;
      const p = add(pts[i], mul(out, rad[i] * g));
      // a ridge's flanks face sideways: without this the roots are lit as the round trunk is and do not show
      const nrm = swell ? norm(sub(out, mul(add(mul(a, -sa), mul(c, ca)), (swell(i, ang + 0.05) - swell(i, ang - 0.05)) / (0.1 * g)))) : out;
      b.pos.push(p[0], p[1], p[2]); b.nor.push(nrm[0], nrm[1], nrm[2]);
      // bark at about its true scale. A birch's own (tile 1, 2026-12-23): two pictures round the stem and one every 0.8 m, so
      // its slits are a hand long and its patches meet at the seam — at the oak's half picture a slit ran half round the trunk
      b.uv.push((s / sides) * round, len / (tile === 1 ? 0.8 : 1.6));
      b.tile.push(tile); b.col.push(tint[0], tint[1], tint[2]);
      b.wind.push(sway(i), 0, 0, 0);
      b.n++;
    }
  }
  for (let i = 0; i + 1 < pts.length; i++) for (let s = 0; s < sides; s++) {
    const r0 = base + i * (sides + 1) + s, r1 = r0 + sides + 1;
    b.idx.push(r0, r0 + 1, r1 + 1, r0, r1 + 1, r1);
  }
}

// A CROWN BODY (2026-12-01, beside the Chlorophyll shot): what made our crowns coarse was not the leaves but the GAPS
// between the cards — through each one the sky or the crown's black interior, a speckle of lit cards on holes (the crown's
// 8 px light step 15.4 against the shot's 9.5, and no density of cards, atlas or shading closed it). Game crowns carry a
// body under their leaves: a closed shell inside the outer cards, in the crown's own dark olive, so a gap shows the crown,
// not a hole. HULL_TINT x the bark texture's mean (95, 86, 64) is that olive, ~(40, 52, 20); 77 vertices a crown, near and middle models.
export const HULL_TINT = [0.42, 0.6, 0.31];
function hull(b, c, rx, rz, tint, sway) {
  const base = b.n, LAT = 6, LON = 10;
  for (let i = 0; i <= LAT; i++) {
    const v = i / LAT, phi = Math.PI * (v - 0.5), cz = Math.sin(phi), cr = Math.cos(phi);
    for (let j = 0; j <= LON; j++) {
      const th = (j / LON) * Math.PI * 2, nx = Math.cos(th) * cr, ny = Math.sin(th) * cr;
      const p = clampR([c[0] + nx * rx, c[1] + ny * rx, c[2] + cz * rz]), n = norm([nx / rx, ny / rx, cz / rz]);
      b.pos.push(p[0], p[1], p[2]); b.nor.push(n[0], n[1], n[2]);
      b.uv.push(j / LON * 4, v * 3); b.tile.push(0); b.col.push(tint[0], tint[1], tint[2]);
      b.wind.push(sway, 0, 0, 0); b.n++;
    }
  }
  for (let i = 0; i < LAT; i++) for (let j = 0; j < LON; j++) {
    const a = base + i * (LON + 1) + j, d = a + LON + 1;
    b.idx.push(a, d, a + 1, a + 1, d, d + 1);
  }
}

// A CROWN IS A VOLUME IN ITS OWN SHADE (2026-11-29, operator: "Trees still", beside the Chlorophyll shot): its crowns are
// masses with sunlit tops and outer leaves over dark interiors and undersides; ours lit every card alike, interior and
// underside as bright as the top — an even green cluster of cards. Each leaf vertex now takes the light that reaches into
// the crown: its depth in the crown's ellipsoid (the leaves' own centre and spread; 0 at the heart, ~1 at the surface) and
// its height in it. Baked once into the model's colour, so it costs nothing a frame, and the far cards' pictures (baked from
// these models) carry it too. CROWN_SHADE: [the heart's light, the depth from which a leaf is fully lit, the underside's].
export const CROWN_SHADE = [0.42, 0.9, 0.72];
function crownShade(leaves) {
  const P = leaves.pos, n = leaves.n;
  if (n < 8) return;
  let cx = 0, cy = 0, cz = 0, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) { cx += P[i * 3]; cy += P[i * 3 + 1]; cz += P[i * 3 + 2]; z0 = Math.min(z0, P[i * 3 + 2]); z1 = Math.max(z1, P[i * 3 + 2]); }
  cx /= n; cy /= n; cz /= n;
  let rh = 1e-6, rz = 1e-6;
  for (let i = 0; i < n; i++) { rh = Math.max(rh, Math.hypot(P[i * 3] - cx, P[i * 3 + 1] - cy)); rz = Math.max(rz, Math.abs(P[i * 3 + 2] - cz)); }
  const [heart, full, under] = CROWN_SHADE, sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const K = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const dn = Math.hypot((P[i * 3] - cx) / rh, (P[i * 3 + 1] - cy) / rh, (P[i * 3 + 2] - cz) / rz), up = (P[i * 3 + 2] - z0) / Math.max(1e-6, z1 - z0);
    K[i] = (heart + (1 - heart) * sm(0.25, full, dn)) * (under + (1 - under) * sm(0, 0.7, up));
  }
  // (normalised to the crown's median: the light is moved from its heart to its sunlit surface, not taken away — darkened
  // alone, the crowns measured darker still beside the shot's bright meadow trees, 2026-11-29)
  const med = Float32Array.from(K).sort()[n >> 1] || 1;
  // (the sunlit surface capped at 1.25 x the median: uncapped, 1.43 washed a crown's top out to pale grey under the sun)
  for (let i = 0; i < n; i++) { const k = Math.min(1.25, K[i] / med); leaves.col[i * 3] *= k; leaves.col[i * 3 + 1] *= k; leaves.col[i * 3 + 2] *= k; }
}

/** A leaf card: centre c, its in-plane axes ax (along u, half-width) and ay (along v, half-height). The normal leans
 *  toward `out` (away from the crown's centre), which lights a crown as a soft volume instead of flat cards. */
function card(b, c, ax, ay, tile, out, sway, tint) {
  const base = b.n, tu = (tile & 1) * 0.5, tv = (tile >> 1) * 0.5, e = 0.004;
  // ...and toward the sky: a crown's underside and a bush's flank are lit by the open sky above them, and normals that
  // followed the cards alone rendered every bush and shaded crown nearly black (the first model render)
  const fn = norm(cross(ax, ay)), o = norm(out), n = norm(add(add(mul(dot(fn, o) < 0 ? mul(fn, -1) : fn, 0.3), mul(o, 0.6)), [0, 0, 0.4]));
  for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const p = clampR(add(c, add(mul(ax, s), mul(ay, t))));
    b.pos.push(p[0], p[1], p[2]); b.nor.push(n[0], n[1], n[2]);
    b.uv.push(tu + e + (s + 1) / 2 * (0.5 - 2 * e), tv + e + (t + 1) / 2 * (0.5 - 2 * e));
    b.tile.push(tile); b.col.push(tint[0], tint[1], tint[2]);
    b.wind.push(sway, 0, 0, 1);                                  // w = 1: a leaf (it flutters as well as sways)
    b.n++;
  }
  b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}
/** A card facing a random way, `size` metres across, its texture's up roughly up. */
function cluster(b, R, c, size, tile, centre, sway, tint) {
  const az = R() * Math.PI * 2, tilt = (R() - 0.5) * 1.4;
  const ax = mul([Math.cos(az), Math.sin(az), 0], size / 2);
  const ay = mul(norm([-Math.sin(az) * Math.sin(tilt), Math.cos(az) * Math.sin(tilt), Math.cos(tilt)]), size / 2);
  card(b, c, ax, ay, tile, sub(c, centre), sway, tint);
}
/** A curved limb from p0 heading d for `len` m, bending by `bend` per m (toward +z if positive), as points. */
function limb(p0, d, len, bend, segs) {
  const pts = [p0];
  let p = p0, dir = norm(d);
  for (let i = 1; i <= segs; i++) {
    dir = norm(add(dir, [0, 0, bend * len / segs]));
    p = clampR(add(p, mul(dir, len / segs)));
    pts.push(p);
  }
  return pts;
}
const tintOf = (R, base, spread) => { const j = 1 - spread / 2 + R() * spread; return [base[0] * j, base[1] * j, base[2] * j]; };

/** A tree GROWN from its species recipe (land-species.js — Solstice's growth, adapted to Land): its stems as tubes (the
 *  finest twigs carried by their leaves alone; far away the trunk and limbs only), its leaves as alpha cards along its
 *  outermost shoots — a needle spray along each conifer shoot — to the level of detail's budget. */
function grownModel(kind, H0, R, lod) {
  // THREE LEVELS (#150, measured 2026-11-12 at the landing on Low: bark 70k triangles, the single biggest item — every
  // tree within 64 m was the full near model, a chunk at LOD1 (48–64 m) got no middle): lod 1 keeps the near stems and
  // limbs but a five-sided trunk, three-quarters of the cards grown a little, and no second needle card
  const bark = part(), leaves = part(), A = ADAPT[kind], far = lod >= 2, mid = lod === 1, top = drawnTop(kind, H0), brown = [1, 1, 1];
  reachNow = REACH * (REACH_SCALE[kind] || 1);
  const { stems, leafy, centre } = growPlant(kind, H0, R, lod);
  const barkTile = kind === "birch" ? 1 : 0;
  for (const s of stems) {
    // the finest stems are carried by their leaves alone (a twig thinner than a pencil is not seen as wood), and a
    // stem's sides follow its girth — a trunk is round, a branch three-sided
    // THE MIDDLE LEVEL TAKES THE FAR LIMB DEPTH where that still keeps the limbs (#150: bark was the measured frame's
    // biggest item, 58k of its 79k in the 45 near chunks at level 1, and the middle model saved almost no bark): a
    // broadleaf or a birch loses its twig level (bark 747 → 284, 407 → 299 triangles). NOT a conifer or a bush: their
    // far depth is the bare trunk or nothing, and on Low level 1 is the nearest level drawn — a pole of floating needles
    // or a stemless bush beside the player
    if (s.depth > A.wood[far || (mid && A.wood[1] >= 1) ? 1 : 0] || (s.depth === 2 && s.radii[0] < 0.012)) continue;
    const sides = s.depth === 0 ? (far || mid ? 5 : 7) : s.depth === 1 && s.radii[0] >= 0.05 && !far && !mid ? 5 : 3;
    const last = s.pts.length - 1;
    // A ROOT FLARE (#181, playtest 2026-11-11: "tree trunks end in a flat faceted cut standing on the grass — no root
    // flare, so trees look placed, not grown"): the trunk's girth swells toward the ground — half as wide again at the
    // root, fading out by a tenth of the tree's height — and its first ring sits a hand under the surface
    // (over a tenth of the DRAWN height, and no wider than at the ground: drawn taller than its cells (#210) the first
    // ring sits 0.47 m under the surface, and the unclamped term kept swelling below it — a 1 m trunk base)
    // the near model's trunk carries roots; the turn comes from the trunk's own shape, never from R: a draw here would grow
    // another tree than the middle and far models of the same seed
    const rooted = s.depth === 0 && !far && !mid && kind !== "bush";
    // a rooted trunk's foot goes ROOT_DEEP under the surface and closes inward on the way down, as a root ball does: on a
    // river bank the ground falls away beside a tree, and a foot that ended straight showed a sawn-off post (photographed)
    const deep = rooted && s.pts[0][2] > -ROOT_DEEP;
    const [line, girth] = rooted ? rootRings(deep ? [[s.pts[0][0], s.pts[0][1], -ROOT_DEEP], ...s.pts] : s.pts, deep ? [s.radii[0], ...s.radii] : s.radii) : [s.pts, s.radii];
    const under = (z) => (rooted && z < 0 ? Math.sqrt(1 - 0.85 * (z / line[0][2]) ** 2) : 1);
    const radii = s.depth === 0 ? girth.map((r, i) => r * under(line[i][2]) * (1 + 0.5 * Math.min(1, Math.max(0, 1 - line[i][2] / (0.1 * top))) ** 2)) : girth;
    const pts = s.depth === 0 && !rooted ? line.map((p, i) => (i === 0 ? [p[0], p[1], p[2] - 0.08] : p)) : line;
    const turn = rooted ? (s.pts[last][0] * 7 + s.pts[last][1] * 13) % (2 * Math.PI) : 0;
    const swell = rooted ? (i, ang) => ROOT_SPREAD * Math.min(1, Math.max(0, 1 - line[i][2] / ROOT_TOP)) ** 2 * ridge(ang, turn) : null;
    // the wind: a trunk sways from its crown, a limb more toward its tip, a twig most
    tube(bark, pts.map(clampR), radii, rooted ? ROOT_SIDES : sides, (i) => 0.02 * (line[i][2] / top) ** 2 + 0.035 * s.depth * (i / (line.length - 1)), barkTile, brown, swell);
  }
  // the tree's leaf cards shared out over its outermost shoots by their length
  const total = leafy.reduce((n, i) => n + stems[i].len, 0) || 1;
  const budget = far ? A.cards[2] : mid ? (A.cards[1] ?? Math.round((A.cards[0] + A.cards[2]) / 2)) : A.cards[0], grow = far ? 1.35 : mid ? 1.15 : 1;
  const longest = Math.max(...leafy.map((i) => stems[i].len), 1e-6);
  // A CLOSED CROWN (the Chlorophyll bar, operator 2026-11-29: "Trees still" the worst of the picture; photographed beside it
  // at the meadow, 2026-11-30: our oak was pom-poms of cards on its shoot tips with the bare trunk and limbs showing
  // through sky holes, one tuft floating free; its oaks are closed rounded masses). A share of the card budget (A.shell) is
  // taken off the shoots and laid over the crown's own envelope instead — an ellipsoid fitted to where the shoots put their
  // leaves, outliers aside — in its outer shell, facing out; and a shoot card far outside that envelope is not drawn.
  const shell = A.sprays ? 0 : A.shell || 0, shootBudget = Math.round(budget * (1 - shell)), pending = [];
  for (const i of leafy) {
    const s = stems[i], count = Math.max(1, Math.round((shootBudget * s.len) / total));
    for (let k = 0; k < count; k++) {
      // mostly toward the tip, where the newest growth is (tree.rs add_leaves)
      const t = A.sprays ? (k + 0.5) / count : 0.25 + 0.75 * Math.pow((k + R()) / count, 0.7), { p, d } = at(s, t);
      const size = (A.card[0] + R() * (A.card[1] - A.card[0])) * grow * (CARD_SCALE[kind] || 1), sway = 0.1 + 0.08 * (p[2] / top) + 0.05 * R();
      const tint = tintOf(R, [1, 1, 1], kind === "conifer" ? 0.2 : 0.3);
      if (A.sprays) {                                     // needle sprays along the branch, end to end: the twig along v
        // a spray as wide as its branch is long allows: short branches near the top carry narrow sprays, so the crown
        // narrows to a point as a fir's does (fixed-width sprays padded the top out and blunted the cone)
        const wide = size * (0.05 + 0.95 * s.len / longest);    // (0.3 + 0.7 until the sprays grew wider and the tree taller: the cone blunted, top 0.60-0.61 of the bottom's width)
        const side = norm(cross(d, [0, 0, 1])), along = mul(d, (s.len / count) * 0.62), out = add(sub(p, centre), [0, 0, 0.2]);
        // ONE CARD AWAY, TILTED UP (the conifer up close, 2026-11-22: every conifer read as a pole with a few sprays): the
        // middle and far models' one spray a shoot lay flat along its branch, edge on to anyone standing: the horizontal
        // part of its normal 0.48 on average, only the branches' droop turning it. Turned up about the branch as the near
        // model's second spray is, 0.86 — the upper crown, where the branches droop least, no longer a bare pole
        card(leaves, p, far || mid ? mul(norm(add(mul(side, 0.55), [0, 0, 0.85])), wide) : mul(side, wide), along, A.tile, out, sway, tint);
        if (!far && !mid) card(leaves, add(p, [0, 0, 0.04]), mul(norm(add(mul(side, 0.5), [0, 0, 0.85])), wide * 0.8), along, A.tile, out, sway, tint);
      } else {
        const hang = kind === "birch" ? [0, 0, -0.12 - R() * 0.2] : [0, 0, 0];   // a birch's leaves hang from its twigs
        pending.push([add(p, add(hang, [(R() - 0.5) * 0.3, (R() - 0.5) * 0.3, (R() - 0.5) * 0.25])), size, sway, tint]);
      }
    }
  }
  if (pending.length) {
    // the envelope: centred on the shoots' leaves, its radii their 85th percentile (so a few long shoots do not set it)
    const q = (a, f) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(f * a.length))];
    const cx = pending.reduce((t, c) => t + c[0][0], 0) / pending.length, cy = pending.reduce((t, c) => t + c[0][1], 0) / pending.length;
    // (and down to A.low of the drawn top: the shoots alone left the oak a lollipop, its leaves from 0.38 of its height
    // up over a long bare trunk — an oak in the open is leafy almost to the ground)
    const zs = pending.map((c) => c[0][2]), zlo = Math.min(q(zs, 0.06), (A.low ?? 1) * top), zhi = q(zs, 0.97), cz = (zlo + zhi) / 2;
    const rh = Math.max(0.5, q(pending.map((c) => Math.hypot(c[0][0] - cx, c[0][1] - cy)), 0.85)), rz = Math.max(0.5, (zhi - zlo) / 2);
    const inside = (p) => Math.hypot((p[0] - cx) / rh, (p[1] - cy) / rh, (p[2] - cz) / rz);
    for (const [p, size, sway, tint] of pending) if (inside(p) <= 1.2) cluster(leaves, R, p, size, A.tile, centre, sway, tint);
    // THE SHELL'S BREADTH (A.wide): an oak grown in the open is about as wide as its crown is tall — the shoots alone gave
    // 0.69 — so its shell is laid out to wide x the crown's height across, within the reach its cells allow
    const rs = Math.min(Math.max(rh, rz * (A.wide || 0)), 0.97 * reachNow);
    const nShell = budget - shootBudget, c0 = [cx, cy, cz];
    for (let k = 0; k < nShell; k++) {
      // a point in the outer shell (0.75-1 of the envelope), its card facing out from the crown's centre — laid EVENLY over
      // it on a golden-angle spiral, a little jittered: drawn at random (and the upper half favoured) the lower crown was a
      // scatter of lone cards up to 3.3 m from any other; crownShade darkens the underside, as a crown's shade does
      const up = Math.max(-1, Math.min(1, 1 - (2 * (k + 0.5)) / nShell + (R() - 0.5) * (1.2 / nShell))), az = k * 2.399963 + (R() - 0.5) * 0.5;
      const r = 0.75 + 0.25 * Math.sqrt(R()), sxy = Math.sqrt(1 - up * up);
      const p = [cx + Math.cos(az) * sxy * rs * r, cy + Math.sin(az) * sxy * rs * r, cz + up * rz * r];
      const size = (A.card[0] + R() * (A.card[1] - A.card[0])) * grow * (CARD_SCALE[kind] || 1);
      cluster(leaves, R, p, size, A.tile, c0, 0.1 + 0.08 * (p[2] / top) + 0.05 * R(), tintOf(R, [1, 1, 1], 0.3));
    }
    // the crown's body under its outer cards (A.hull of the envelope; "A CROWN BODY", above)
    // (not on the far model: its pictures are baked from it, and the body darkened the far woods, p50 45 -> 34 against the
    // shot's 44 — the far cards' gaps are the wood behind them, not a hole)
    if (A.hull && !far) hull(bark, c0, rs * A.hull, rz * A.hull, HULL_TINT, 0.12);
  }
  // a conifer's leader: the trunk's tip in needles, so no bare pole stands above the crown
  if (A.sprays) cluster(leaves, R, stems[0].pts[stems[0].pts.length - 1], 0.45, A.tile, add(stems[0].pts[stems[0].pts.length - 1], [0, 0, -1]), 0.1, [1, 1, 1]);
  reachNow = REACH;
  crownShade(leaves);
  return { bark, leaves };
}

/** { bark, leaves } for a tree: kind and height as land-world treeAt gives them, seed from its root, lod 0..2. */
export function treeModel(kind, height, seed, lod = 0) {
  const R = rng(seed), bark = part(), leaves = part();
  const far = lod >= 2, sides = far ? 4 : 7, keep = far ? 0.5 : 1, grow = far ? 1.35 : 1;   // far: half the cards, larger
  const takeCard = () => keep >= 1 || R() < keep;
  const brown = [1, 1, 1], H0 = height;
  if (ADAPT[kind]) return grownModel(kind, H0, R, lod);
  if (kind === "palm") {
    const top = H0 + 0.7, az0 = R() * Math.PI * 2, lean = 0.5 + R() * 0.5;
    const tr = [0, 0.2, 0.4, 0.6, 0.8, 1].map((f) => [Math.cos(az0) * lean * f * f, Math.sin(az0) * lean * f * f, -0.3 + f * (top + 0.3)]);
    tube(bark, tr, [0.26, 0.2, 0.18, 0.17, 0.16, 0.17], sides, (i) => 0.035 * (i / 5) ** 2, 0, [1.15, 1.05, 0.9]);
    const crown = tr[tr.length - 1], nf = far ? 7 : 10;
    for (let k = 0; k < nf; k++) {
      // a frond: a strip that rises out of the crown and arches down, the rachis along v, widest a third of the way
      const az = (k / nf) * Math.PI * 2 + R() * 0.3, ln = 2.2 + R() * 0.5, segs = far ? 3 : 6;
      const pts = [crown], dir0 = dirAt(az, 0.75 - R() * 0.2);
      let p = crown, d = dir0;
      for (let s = 1; s <= segs; s++) { d = norm(add(d, [0, 0, -0.32])); p = clampR(add(p, mul(d, ln / segs))); pts.push(p); }
      const side = norm(cross(dir0, [0, 0, 1])), tu = (3 & 1) * 0.5, tv = (3 >> 1) * 0.5, base = leaves.n;
      for (let s = 0; s <= segs; s++) {
        const f = s / segs, w = Math.sin(Math.min(1, f * 1.5 + 0.05) * Math.PI) * 0.55 + 0.05;
        const dn = norm(cross(side, sub(pts[Math.min(s + 1, segs)], pts[Math.max(s - 1, 0)])));
        const up = dn[2] < 0 ? mul(dn, -1) : dn;
        for (const sg of [-1, 1]) {
          const q = clampR(add(pts[s], add(mul(side, sg * w), [0, 0, -Math.abs(sg) * w * 0.25])));   // leaflets droop
          leaves.pos.push(q[0], q[1], q[2]); leaves.nor.push(up[0], up[1], up[2]);
          leaves.uv.push(tu + 0.004 + (sg + 1) / 2 * 0.492, tv + 0.004 + f * 0.492);
          leaves.tile.push(3); leaves.col.push(1, 1, 1); leaves.wind.push(0.06 + 0.22 * f, 0, 0, 1); leaves.n++;
        }
      }
      for (let s = 0; s < segs; s++) { const a = base + s * 2; leaves.idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    }
  }
  return { bark, leaves };
}

/** A placed leaf cell: a small cluster of cards in one cell (centred on it, inside it), in leaf tile `tile`. */
const cellModels = new Map();
export function leafCellModel(tile) {
  if (cellModels.has(tile)) return cellModels.get(tile);
  const R = rng(1000 + tile), bark = part(), leaves = part();
  for (let k = 0; k < 6; k++) {
    const c = [(R() - 0.5) * 0.4, (R() - 0.5) * 0.4, (R() - 0.5) * 0.4];
    cluster(leaves, R, c, 0.75 + R() * 0.2, tile, [0, 0, -0.3], 0.08, tintOf(R, [1, 1, 1], 0.2));
  }
  const m = { bark, leaves };
  cellModels.set(tile, m);
  return m;
}

/** A fallen stick on the ground (land-world LITTER): a crooked length of branch with a fork, lying flat. */
/** A clump of flax (land-world B.flax): thin upright stems, 55-85 cm, each topped with a small sky-blue flower — it grows
 *  in stands on the meadows and is pulled up by hand for its fibre ("adding additional recipes and materials ... in a
 *  sensible, realistic yet engaging manner", operator 2026-11-07). Stems in the bark part, tinted green; flowers too. */
// LITE (#150, measured 2026-11-13: of the 51k bark triangles in the 45 middle-level chunks round the landing, the
// planet's own six trees made 2.6k — the rest were the meadow's field plants, wheat at 304 triangles a plant, flax at
// 168, a berry bush at 360, drawn the same at every distance): from the middle level on, half the stalks (every other
// one, kept a little stouter so the tuft holds its mass), three-sided ears, flowers and berries, and no awns.
export function flaxModel(seed, lite = false) {
  const R = rng(seed), bark = part(), leaves = part(), n = 6 + Math.floor(R() * 4);
  for (let k = 0; k < n; k++) {
    const a = R() * Math.PI * 2, r = 0.05 + R() * 0.13, h = 0.55 + R() * 0.3, lean = (R() - 0.5) * 0.12;
    if (lite && k % 2) continue;
    const b0 = [Math.cos(a) * r, Math.sin(a) * r, 0], top = [b0[0] + Math.cos(a) * lean, b0[1] + Math.sin(a) * lean, h];
    const mid = [(b0[0] + top[0]) / 2, (b0[1] + top[1]) / 2, h * 0.5];
    // the tints LIFT the bark texture (a dark brown) to a fresh green stem and a sky-blue flower — at 1x they drew black
    const w = lite ? 1.4 : 1;
    tube(bark, [b0, mid, top], [0.009 * w, 0.007 * w, 0.005 * w], 3, (i) => i * 0.35, 0, [1.3, 2.9, 1.1]);
    tube(bark, [add(top, [0, 0, -0.01]), add(top, [0, 0, 0.035])], [0.03 * w, 0.016 * w], lite ? 3 : 6, () => 0.7, 0, [1.7, 2.7, 6.2]);   // the flower
  }
  return { bark, leaves };
}
/** WHEAT (land-world B.wheat, B.wheatyoung; #153, #154): a tuft of stems. Ripe (wild grain on the meadow, or a field's
 *  harvest) 70-100 cm, golden, each topped with a fat ear and its awns; sown and still growing, a short green tuft —
 *  the field is seen to ripen. Stems and ears in the bark part, tinted as flax's are (the tints lift the bark texture). */
export function wheatModel(seed, ripe, lite = false) {
  const R = rng(seed), bark = part(), leaves = part(), n = ripe ? 7 + Math.floor(R() * 4) : 5 + Math.floor(R() * 3);
  const stem = ripe ? [5.2, 4.3, 1.5] : [1.3, 3.1, 1.0], ear = [5.8, 4.6, 1.7];
  for (let k = 0; k < n; k++) {
    const a = R() * Math.PI * 2, r = 0.04 + R() * 0.13, h = ripe ? 0.7 + R() * 0.3 : 0.22 + R() * 0.14, lean = (R() - 0.5) * (ripe ? 0.16 : 0.08);
    const b0 = [Math.cos(a) * r, Math.sin(a) * r, 0], top = [b0[0] + Math.cos(a) * lean, b0[1] + Math.sin(a) * lean, h];
    if (lite && k % 2) continue;
    const w = lite ? 1.4 : 1;
    tube(bark, [b0, [(b0[0] + top[0]) / 2, (b0[1] + top[1]) / 2, h * 0.5], top], [0.008 * w, 0.006 * w, 0.004 * w], 3, (i) => i * 0.4, 0, stem);
    if (!ripe) continue;
    const nod = [Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0.09];                  // the ear nods a little under its weight
    tube(bark, [top, add(top, mul(nod, 0.5)), add(top, nod)], [0.012 * w, 0.016 * w, 0.006 * w], lite ? 3 : 5, () => 0.8, 0, ear);
    if (!lite) tube(bark, [add(top, nod), add(top, add(nod, [0, 0, 0.06]))], [0.002, 0.001], 3, () => 0.9, 0, ear);   // the awns
  }
  return { bark, leaves };
}
/** A BERRY BUSH (land-world B.berrybush; #153): a low round bush of leaves, half a metre to 80 cm, hung with red berries
 *  — what a forager looks for at the meadow's edge. Leaves as cards (the leaves part), berries small red beads. */
export function berryBushModel(seed, lite = false) {
  const R = rng(seed), bark = part(), leaves = part(), h = 0.5 + R() * 0.3, w = 0.35 + R() * 0.15;
  for (let k = 0; k < 5; k++) {
    const a = R() * Math.PI * 2;
    tube(bark, [[0, 0, 0], [Math.cos(a) * w * 0.5, Math.sin(a) * w * 0.5, h * 0.6]], [0.015, 0.008], 4, (i) => i * 0.3, 0, [1, 1, 1]);
  }
  for (let k = 0; k < 11; k++) {
    const a = R() * Math.PI * 2, z = h * (0.3 + R() * 0.7), d = w * (0.2 + R() * 0.7);
    cluster(leaves, R, [Math.cos(a) * d, Math.sin(a) * d, z], 0.3 + R() * 0.12, 0, [0, 0, h * 0.5], 0.3, [0.85, 1, 0.85]);
  }
  for (let k = 0; k < 16; k++) {
    const a = R() * Math.PI * 2, z = h * (0.25 + R() * 0.7), d = w * (0.55 + R() * 0.5), c = [Math.cos(a) * d, Math.sin(a) * d, z];
    if (lite && k % 2) continue;                                              // (the RNG drawn above all the same: the bush is the same bush)
    tube(bark, [add(c, [0, 0, -0.018]), c, add(c, [0, 0, 0.018])], [0.004, lite ? 0.026 : 0.02, 0.004], lite ? 3 : 5, () => 0.3, 0, [6.4, 0.5, 0.8]);
  }
  return { bark, leaves };
}
/** A wild flower (land-world FLOWERS): a few stems, 25-45 cm, each topped with its flower head — kind 0 a red poppy
 *  (a wide cup), 1 a blue cornflower, 2 a white daisy (a flat disc), 3 a yellow buttercup (a small cup). The tints LIFT
 *  the bark texture, as flax's do, so the colours read true. */
const FLOWER_TINT = [[6.2, 0.9, 0.7], [1.2, 1.7, 6.4], [5.8, 5.8, 5.5], [6.0, 4.9, 0.8]];
const EYE_TINT = [[0.6, 0.5, 0.5], [1.4, 1.6, 4.5], [6.0, 4.6, 0.7], [5.0, 3.6, 0.5]];
/** A flower head: two crossed quads at the stem's top, its petals' colour — a poppy's cup, a daisy's flat ray. Quads,
 *  not a ring of petal tubes: a tube per petal made a flower 450-840 triangles, and a meadow of them lagged a phone
 *  ("very laggy on a phone", 2026-11-08); a head is now 4. */
function head(b, c, r, lift, tint, sway) {
  for (const [ax, ay] of [[[r, 0, 0], [0, r, lift]], [[0, r, 0], [-r, 0, lift]]]) {
    const base = b.n;
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = add(c, add(mul(ax, s), mul(ay, t * 0.5)));
      b.pos.push(p[0], p[1], p[2]); b.nor.push(0, 0, 1);
      b.uv.push((s + 1) * 0.25, (t + 1) * 0.25); b.tile.push(0); b.col.push(tint[0], tint[1], tint[2]);
      b.wind.push(sway, 0, 0, 0); b.n++;
    }
    b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}
export function flowerModel(seed, kind) {
  const R = rng(seed), bark = part(), leaves = part(), n = 3 + Math.floor(R() * 3), tint = FLOWER_TINT[kind] || FLOWER_TINT[0];
  const r = [0.05, 0.035, 0.045, 0.03][kind] ?? 0.04, lift = [0.03, 0.012, 0.004, 0.02][kind] ?? 0.01;
  for (let k = 0; k < n; k++) {
    const a = R() * Math.PI * 2, rr = 0.04 + R() * 0.14, h = 0.3 + R() * 0.25, lean = (R() - 0.5) * 0.1;
    const b0 = [Math.cos(a) * rr, Math.sin(a) * rr, 0], top = [b0[0] + Math.cos(a) * lean, b0[1] + Math.sin(a) * lean, h];
    tube(bark, [b0, top], [0.008, 0.005], 3, (i) => i * 0.35, 0, [1.3, 2.9, 1.1]);
    head(bark, top, r, lift, tint, 0.35);
    head(bark, add(top, [0, 0, 0.004]), r * 0.3, 0, EYE_TINT[kind] || tint, 0.35);     // the eye
  }
  return { bark, leaves };
}
// DYE PLANTS (#128; land research dyes/notes.md, each size from the sources there). Stems and flowers in the bark part,
// tinted as flax's are (the tints lift the bark texture); leaves as cards. LITE as flax: half the stems from the middle
// level on, the RNG drawn all the same so the plant is the same plant.
/** WELD (B.weld): a few erect hairless stems 1-1.5 m (RHS; NZ flora 50-150 cm), the top half of each a dense slender spike
 *  of small yellow-green flowers (spikes up to 60-80 cm, weeds.org.au), from a low rosette of narrow leaves. */
export function weldModel(seed, lite = false) {
  const R = rng(seed), bark = part(), leaves = part(), n = 2 + Math.floor(R() * 3);
  for (let k = 0; k < n; k++) {
    const a = R() * Math.PI * 2, r = 0.03 + R() * 0.08, h = 1.0 + R() * 0.5, lean = (R() - 0.5) * 0.14, sp = 0.4 + R() * 0.15;
    if (lite && k % 2) continue;
    const b0 = [Math.cos(a) * r, Math.sin(a) * r, 0], top = [b0[0] + Math.cos(a) * lean, b0[1] + Math.sin(a) * lean, h];
    const s0 = [b0[0] + (top[0] - b0[0]) * (1 - sp), b0[1] + (top[1] - b0[1]) * (1 - sp), h * (1 - sp)];
    tube(bark, [b0, s0], [0.007, 0.006], 3, (i) => i * 0.3, 0, [1.3, 2.9, 1.1]);
    tube(bark, [s0, top], [lite ? 0.026 : 0.02, 0.006], lite ? 3 : 5, (i) => 0.3 + i * 0.4, 0, [4.4, 4.9, 1.0]);   // the spike
    // narrow wavy leaves all up the stem below the spike (photo: Wikipedia Reseda luteola; the first model had them at
    // the base only)
    if (!lite) for (let j = 1; j <= 3; j++) { const c = [b0[0] + (s0[0] - b0[0]) * j / 4, b0[1] + (s0[1] - b0[1]) * j / 4, s0[2] * j / 4];
      cluster(leaves, R, c, 0.13, 0, sub(c, [0, 0, 0.04]), 0.25, [0.9, 1.05, 0.8]); }
  }
  for (let k = 0; k < (lite ? 3 : 6); k++) {
    const a = R() * Math.PI * 2, d = 0.06 + R() * 0.05;
    cluster(leaves, R, [Math.cos(a) * d, Math.sin(a) * d, 0.04], 0.14, 0, [0, 0, 0.02], 0.1, [0.9, 1.05, 0.8]);
  }
  return { bark, leaves };
}
/** WOAD (B.woad): a rosette of blue-green (glaucous) leaves, and a stem 0.5-1.2 m (Ecoflora) branching at the top into
 *  a broad panicle of small yellow flowers (RHS; Ecoflora "a large terminal panicle") — a mass of yellow clusters, not
 *  lone heads (photo: Wikipedia Isatis tinctoria, land research dyes/photos; the first model's single heads read sparse). */
export function woadModel(seed, lite = false) {
  const R = rng(seed), bark = part(), leaves = part();
  // the stem to 1.05 m: the clusters stand up to a sixth over its top, so the plant stays within the sourced 1.2 m
  const a = R() * Math.PI * 2, h = 0.5 + R() * 0.55, lean = (R() - 0.5) * 0.1;
  const top = [Math.cos(a) * lean, Math.sin(a) * lean, h], fork = [top[0] * 0.75, top[1] * 0.75, h * 0.72];
  tube(bark, [[0, 0, 0], fork, top], [0.009, 0.007, 0.004], 3, (i) => i * 0.35, 0, [1.2, 2.6, 1.5]);
  for (let j = 0; j < 7; j++) {                                              // the panicle: branches, each tip a cluster
    const b = R() * Math.PI * 2, l = 0.08 + R() * 0.12, tip = add(fork, [Math.cos(b) * l, Math.sin(b) * l, (top[2] - fork[2]) * (0.5 + R() * 0.7)]);
    if (lite && j % 2) continue;
    tube(bark, [fork, tip], [0.004, 0.003], 3, () => 0.6, 0, [1.2, 2.6, 1.5]);
    for (let c = 0; c < (lite ? 2 : 3); c++) head(bark, add(tip, [(R() - 0.5) * 0.06, (R() - 0.5) * 0.06, R() * 0.03]), 0.045, 0.01, [6.0, 5.2, 0.9], 0.6);
  }
  for (let k = 0; k < (lite ? 4 : 8); k++) {
    const b = R() * Math.PI * 2, d = 0.07 + R() * 0.08;
    cluster(leaves, R, [Math.cos(b) * d, Math.sin(b) * d, 0.06 + R() * 0.06], 0.2, 0, [0, 0, 0.03], 0.15, [0.7, 0.95, 1.35]);
  }
  return { bark, leaves };
}
/** MADDER (B.madder): a scrambling perennial, its stems sprawling and leaning on one another to half a metre here (it
 *  climbs to 1.5 m with support), leaves in whorls of 4-7, 5-10 cm long, and red berries ripening black (Wikipedia Rubia
 *  tinctorum). Its dye is in the roots, under the ground: nothing of them is drawn. */
export function madderModel(seed, lite = false) {
  const R = rng(seed), bark = part(), leaves = part(), n = 4 + Math.floor(R() * 3);
  for (let k = 0; k < n; k++) {
    const a = R() * Math.PI * 2, l = 0.35 + R() * 0.3, h = 0.3 + R() * 0.25;
    const pts = [[0, 0, 0], [Math.cos(a) * l * 0.4, Math.sin(a) * l * 0.4, h * 0.8], [Math.cos(a) * l, Math.sin(a) * l, h]];
    if (lite && k % 2) continue;
    tube(bark, pts, [0.006, 0.005, 0.003], 3, (i) => i * 0.4, 0, [1.1, 2.4, 0.9]);
    for (let j = 1; j <= (lite ? 2 : 4); j++) {                              // a whorl of leaves every so often along it
      const t = j / 5, c = [Math.cos(a) * l * t, Math.sin(a) * l * t, h * Math.min(1, t * 1.6)];
      cluster(leaves, R, c, 0.12, 0, sub(c, [0, 0, 0.05]), 0.3, [0.8, 0.95, 0.75]);
    }
    if (R() < 0.5) tube(bark, [add(pts[2], [0, 0, -0.006]), add(pts[2], [0, 0, 0.006])], [0.003, 0.006, 0.003], 3, () => 0.4, 0, R() < 0.5 ? [5.6, 0.6, 0.7] : [0.5, 0.4, 0.5]);
  }
  return { bark, leaves };
}
/** CLUBMOSS (B.clubmoss): creeping stems along the ground with upright, flat-branched shoots 5-30 cm, some carrying
 *  long-stalked spore cones in groups of up to four (Wikipedia Diphasiastrum complanatum). */
export function clubmossModel(seed, lite = false) {
  const R = rng(seed), bark = part(), leaves = part();
  for (let k = 0; k < (lite ? 6 : 12); k++) {
    const a = R() * Math.PI * 2, d = R() * 0.35, h = 0.05 + R() * 0.25, b0 = [Math.cos(a) * d, Math.sin(a) * d, 0];
    tube(bark, [b0, add(b0, [0, 0, h])], [0.006, 0.003], 3, () => 0.2, 0, [1.4, 3.0, 1.0]);
    cluster(leaves, R, add(b0, [0, 0, h * 0.7]), 0.08 + h * 0.4, 0, b0, 0.15, [0.8, 1.05, 0.7]);
    if (k % 4 === 0) {                                                        // a stalk of spore cones, within the shoot's 30 cm
      const st = add(b0, [0, 0, Math.min(h + 0.08, 0.26)]);
      tube(bark, [b0, st], [0.003, 0.002], 3, () => 0.3, 0, [1.4, 3.0, 1.0]);
      tube(bark, [st, add(st, [0, 0, 0.035])], [0.006, 0.004], 3, () => 0.3, 0, [3.6, 3.9, 1.4]);
    }
  }
  return { bark, leaves };
}
/** A sapling (land-world B.sapling): a thin whip of a stem, half a metre, with a few young leaves near its top. */
export function saplingModel(seed) {
  const R = rng(seed), bark = part(), leaves = part(), h = 0.4 + R() * 0.15;
  tube(bark, [[0, 0, 0], [0.01, 0, h * 0.5], [(R() - 0.5) * 0.03, (R() - 0.5) * 0.03, h]], [0.012, 0.009, 0.005], 4, (i) => i * 0.3, 0, [1, 1, 1]);
  for (let k = 0; k < 7; k++) {
    const a = R() * Math.PI * 2, z = h * (0.45 + R() * 0.55), d = 0.04 + R() * 0.05;
    cluster(leaves, R, [Math.cos(a) * d, Math.sin(a) * d, z], 0.11 + R() * 0.05, 0, [0, 0, z], 0.5, [1, 1, 1]);
  }
  return { bark, leaves };
}
export function twigModel(seed) {
  const R = rng(seed), bark = part(), leaves = part(), ln = 0.55 + R() * 0.3;
  const pts = [0, 1, 2, 3].map((k) => [(k / 3 - 0.5) * ln, (R() - 0.5) * 0.08, 0.025 + (k === 1 || k === 2 ? 0.01 : 0)]);
  tube(bark, pts, [0.03, 0.026, 0.02, 0.014], 5, () => 0, 0, [1, 1, 1]);
  const f = pts[2], a = (R() < 0.5 ? 1 : -1) * (0.5 + R() * 0.4);
  tube(bark, [f, add(f, [Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0.005]), add(f, [Math.cos(a) * 0.32, Math.sin(a) * 0.34, 0.01])], [0.016, 0.012, 0.008], 4, () => 0, 0, [1, 1, 1]);
  return { bark, leaves };
}
