// land-forest.js — THE FOREST BEYOND THE CHUNKS (#183; operator 2026-11-11, beside a concept picture of a meadow under a
// tree line with the sea behind it: "compared to this our game looks like from 1996"). Measured on the live page at
// Ultra from a meadow with a wood 144 m ahead: not one tree was drawn. Trees existed only in meshed chunks (128 m at
// most, 48 m on a phone) and the land beyond was bare ground to the horizon — no tree line, anywhere, ever.
//
// Here every tree the world grows (land-world treeAt: the very trees the chunks draw once the player is near, at the
// very same places) stands out to the far-tree range as an IMPOSTOR: two crossed upright cards carrying a picture of
// its own species' model at its own height, four triangles a tree — each drawn from both sides (eight in the index), the
// back with the front's own normal: a card lit as a crown is, not as a wall that turns dark seen from behind. The page bakes the pictures once, at start, from the
// land-trees.js models themselves (SLOTS below, one slot of the atlas each), so a far tree is the near tree's own
// picture — its colours cannot drift from the model's. A tile is TILE columns square, built in a mesher worker.
//
// The page hides a far tree whose chunk it has meshed (the model stands there): each vertex carries its root's chunk
// (`root`) and its offset from the root (`off`), and the material collapses the card onto its root inside the meshed
// disc. Felled trees still stand in the far forest until the player is near enough to mesh their chunk: the far view
// knows the planet as it was generated, not its edits — the same as the far ground, which shows no building either.
import { CHUNK, SEA, posOf, frameOf, treeRoots, column, wrap } from "./land-world.js";
import { ADAPT, drawnTop } from "./land-species.js";

export const TILE = 256;                         // columns along a forest tile's edge (16 chunks)
/** The atlas: one slot per (kind, height) treeAt can name, left to right then UP — uv (0, 0) is slot 0's bottom-left. A
 *  slot is `wide` x `tall` metres of the model seen from its side, its root's ground `foot` above the slot's bottom. */
export const SLOTS = [["broadleaf", 4], ["broadleaf", 5], ["birch", 6], ["birch", 7], ["conifer", 6], ["conifer", 7],
  ["conifer", 8], ["conifer", 9], ["conifer", 10], ["palm", 6], ["palm", 7]];
// wide 13 (2026-11-25, was 9.2): a broadleaf's drawn crown reaches 2 x REACH x REACH_SCALE = 12.7 m across (land-trees clampR),
// so a 9.2 m cell cut every far broadleaf to a column 2.5 times taller than wide — the vale's woods a wall of narrow crowns
// beside the Chlorophyll shot's round ones, where the near model is 1.4 to 1. The cell now holds the widest crown drawn.
// wide 14.6 (2026-11-30, was 13): the oak spreads to REACH_SCALE 2.95 (land-species.js, an open-grown oak about as wide
// as tall), 14.5 m across — the cell holds it whole, or every far broadleaf is cut to a column again
export const ATLAS = { cols: 6, rows: 2, wide: 14.6, tall: 22, foot: 0.4 };   // (5.2 x 13 until the trees were drawn taller than their cells, #210)
/** The far tiles' vertical card that turns to the eye (forestTile `bill`): how a crown's light normal leans, sideways and up
 *  (at its foot, at its top) — the crossed cards' own numbers, read by the page's material too. */
export const CROWN_LIGHT = { side: 0.75, foot: 0.35, top: 0.8 };
export const slotOf = (kind, height) => SLOTS.findIndex((s) => s[0] === kind && s[1] === height);

/** The mesher's place hash, in [0, 1): a tree's turn, size and phase are read from it (land-mesher placeTree), and the
 *  far tree reads the same numbers so it is the model's own picture at the model's own turn and size. */
export function hash3(a, b, c) { let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
/** A tree's turn (radians) and size, as land-mesher placeTree gives them to its model. */
export const treeTurn = (face, wu, wv) => hash3(wv, face, wu) * Math.PI * 2;
// WILD BROADLEAVES ARE DRAWN BIGGER (operator 2026-11-25, "bigger wild broadleaves", wilderness only): the Chlorophyll shot's
// woods are 25-35 m trees whose rounded crowns read as masses; ours, drawn 17-20 m and packed ~5 m apart, read as a wall of
// spiky tops. A broadleaf is drawn WILD_BIG x larger in the wild — times wildMask, 1 deep in the wild and fading to 1x toward
// any owned plot, so owned ground looks as it did. Drawing only: the tree's cells (treeCell) are unchanged.
// INVARIANT (#183): the near model (land-mesher placeTree) and the far card both read this, with the same kind and mask.
export const WILD_BIG = 0.5;
// A WILD WOOD IS TREES OF EVERY HEIGHT (2026-11-26, the vale beside the Chlorophyll shot): its woods' top line is a row of
// separate crowns at different heights; ours was a straight wall — every tree drawn within 10 % of its slot (0.9-1.0), so the
// skyline wiggled 5 % of the wood's height. A real stand mixes dominant trees with the suppressed under them, so in the wild a
// broadleaf, birch or conifer is drawn WILD_SPREAD of that again — 0.7 to 1.15 deep in the wild (most trees under the tallest),
// times wildMask: an owned plot keeps exactly the trees it had. Drawing only, as WILD_BIG: the cells are unchanged.
// INVARIANT (#183): near model and far card read this one function.
export const WILD_SPREAD = [0.7, 1.15];
const SPREAD_KINDS = ["broadleaf", "birch", "conifer"];
export const treeSize = (face, wu, wv, kind = "", wild = 0) => (0.9 + 0.1 * hash3(wu + 3, wv, face)) * (kind === "broadleaf" ? 1 + WILD_BIG * wild : 1)
  * (SPREAD_KINDS.includes(kind) ? 1 + wild * (WILD_SPREAD[0] - 1 + (WILD_SPREAD[1] - WILD_SPREAD[0]) * hash3(wv + 13, wu + 29, face + 5)) : 1);
// THE WOOD'S MANTLE (2026-11-26, the Chlorophyll shot beside the vale: its woods are foliage down to the meadow, ours a
// palisade — a thin strip of crowns over a band of bare trunks as tall again, every broadleaf's lower 45 % (ADAPT.span0,
// which ties the drawn crown to the crown cells and so cannot move). A real wood's edge is closed by its mantle: shrubs and
// low-branched young trees that the side light keeps leafy to the ground. A wild broadleaf or birch toward its wood's edge
// (the less inside, the likelier; none deep in, where the edge hides it) gets two more crossed cards: the CROWN of its own
// picture, from the ground to its crown's base, turned 45° from its own, mirrored the other way and in shade. Drawn as a
// far tree only, wilderness only (times wildMask, like WILD_BIG), and gone with the tree at the handover to the model.
export const MANTLE = { kinds: ["broadleaf", "birch"], shade: 0.72, over: 1.1 };
export const mantleChance = (kind, col) => {
  if (!MANTLE.kinds.includes(kind)) return 0;
  const w = col.wild === undefined ? 0 : col.wild, inside = Math.min(1, Math.max(0, (col.woods - 0.12) / 0.25));
  return w * (1 - inside) ** 3;
};

/** The far trees of tile (tu, tv) of `face` (columns tu*TILE .. in that face's own frame, past its edge the neighbour's):
 *  { n trees, anchor (world metres), pos (each vertex's ROOT, from the anchor), off (the vertex from its root), nor,
 *  uv (the atlas), root (the root's chunk: cu, cv in `face`'s frame), col (the tree's own shade), idx } — eight vertices
 *  a tree, its four triangles indexed from both sides (the material draws front faces only and never flips a normal) —
 *  or { n: 0 } where none grows.
 *  FROM A DISTANCE ONE CARD IS A TREE (`bill`, 2026-12-23, #150 "fps very bad"): counted with the real mesher, the far trees were
 *  1.78 of the 2.7 million triangles of a meadow on Medium — eight each, four of them facing away. A tile past the page's
 *  billFrom is asked for in this form: one card of four vertices and two triangles, which the material turns to the eye about
 *  the tree's own vertical. There `off` is (across, up, 0) in metres and `nor` the vertical at the root; everything else, the
 *  mantle too, is as above. INVARIANT: same trees, same places, sizes and pictures in both forms — a tile changes form as the
 *  player walks, and a tree must not jump when it does. */
export function forestTile(face, tu, tv, bill = false) {
  const u0 = tu * TILE, v0 = tv * TILE, anchor = posOf(face, u0 + TILE / 2, v0 + TILE / 2, SEA);
  const roots = treeRoots(face, u0, v0, TILE).filter((r) => slotOf(r.tree.kind, r.tree.height) >= 0), n = roots.length;
  if (!n) return { n: 0 };
  const mant = roots.map((r) => hash3(r.wv + 41, r.wu + 7, r.face) < mantleChance(r.tree.kind, r.col)), nm = mant.filter(Boolean).length, q8 = n + nm;
  const planes = bill ? 1 : 2, nv = q8 * planes * 4, ni = q8 * (bill ? 6 : 24);
  const pos = new Float32Array(nv * 3), off = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
  const uv = new Float32Array(nv * 2), root = new Float32Array(nv * 2), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const { cols, rows, wide, tall, foot } = ATLAS;
  // two crossed cards (8 vertices, both faces indexed) for card i: horizontal reach `half` along turn `a0`, from `lo` to `hi`
  // metres above the root, showing the slot's picture between rows v0 and v1 (fractions of the slot), lit as a crown
  const cards = (i, p, fr, a0, half, lo, hi, cx, cy, v0, v1, mir, shade, r) => {
    for (let q = 0; q < planes; q++) {
      // card 0 lies along the model's own x (the picture was taken across it), card 1 square to it
      const a = a0 + q * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a);
      const ax = [fr.east[0] * ca + fr.north[0] * sa, fr.east[1] * ca + fr.north[1] * sa, fr.east[2] * ca + fr.north[2] * sa];
      for (let c = 0; c < 4; c++) {
        const s = c & 1 ? 1 : -1, top = c >> 1, at = (i * planes + q) * 4 + c, k = at * 3, k2 = at * 2;
        const side = s * half, up = top ? hi : lo;
        for (let d = 0; d < 3; d++) {
          pos[k + d] = p[d] - anchor[d];
          off[k + d] = bill ? [side, up, 0][d] : ax[d] * side + fr.up[d] * up;
          col[k + d] = shade;
        }
        // a crown takes the light as a round thing does: its sides face outward, its top the sky
        const L = CROWN_LIGHT, ns = bill ? 0 : s * L.side, nu = bill ? 1 : top ? L.top : L.foot;
        const nx = ax[0] * ns + fr.up[0] * nu, ny = ax[1] * ns + fr.up[1] * nu, nz = ax[2] * ns + fr.up[2] * nu, nl = Math.hypot(nx, ny, nz);
        nor[k] = nx / nl; nor[k + 1] = ny / nl; nor[k + 2] = nz / nl;
        uv[k2] = (cx + (s * mir + 1) / 2) / cols; uv[k2 + 1] = (cy + (top ? v1 : v0)) / rows;
        root[k2] = Math.floor(r.u / CHUNK); root[k2 + 1] = Math.floor(r.v / CHUNK);
      }
      const b = (i * planes + q) * 4, o = (i * planes + q) * (bill ? 6 : 12);
      if (bill) { idx.set([b, b + 1, b + 3, b, b + 3, b + 2], o); continue; }   // (it always faces the eye: no back)
      idx.set([b, b + 1, b + 3, b, b + 3, b + 2, b, b + 3, b + 1, b, b + 2, b + 3], o);
    }
  };
  for (let i = 0, j = n; i < n; i++) {
    const r = roots[i], slot = slotOf(r.tree.kind, r.tree.height), cx = slot % cols, cy = Math.floor(slot / cols);
    const p = posOf(face, r.u + 0.5, r.v + 0.5, r.col.height), fr = frameOf(face, r.u + 0.5, r.v + 0.5);
    const turn = treeTurn(r.face, r.wu, r.wv), sc = treeSize(r.face, r.wu, r.wv, r.tree.kind, r.col.wild === undefined ? 0 : r.col.wild), shade = 0.86 + 0.24 * hash3(r.wu, r.wv, r.face + 11);
    // NOT ONE CUT-OUT REPEATED (the Chlorophyll shot, 2026-11-22: a row of far trees read as identical cards — 12 pictures,
    // each always the same way round, sizes within 10 %): half the trees show their picture mirrored, and each crown is
    // 0.85-1.15 its picture's width. The CARD's own: treeSize (shared with the near model) and the height are untouched,
    // so a tree is as tall as a card as it is as a model at the handover.
    const mir = hash3(r.wv + 5, r.wu, r.face + 19) < 0.5 ? -1 : 1, wid = 0.85 + 0.3 * hash3(r.wu + 9, r.wv + 2, r.face);
    cards(i, p, fr, turn, wide / 2 * sc * wid, -foot * sc, (tall - foot) * sc, cx, cy, 0, 1, mir, shade, r);
    if (mant[i]) {
      // the mantle: the crown's part of the picture (from its base, span0 of the drawn tree, to the slot's top), from the
      // ground to a little over the crown's base, so it closes the trunk band under this tree's own crown
      const base = ADAPT[r.tree.kind].span0 * drawnTop(r.tree.kind, r.tree.height), v0 = (foot + base) / tall;
      cards(j++, p, fr, turn + Math.PI / 4, wide / 2 * sc * wid, -foot * sc, base * MANTLE.over * sc, cx, cy, v0, 1, -mir, shade * MANTLE.shade, r);
    }
  }
  return { n, bill, mantle: nm, anchor, pos, off, nor, uv, root, col, idx };
}

// THE CANOPY BEYOND THE TREES (the Chlorophyll bar, operator 2026-11-21: a meadow under hills covered in forest to the
// horizon; its engine draws a far tile "as one aggregate" once a tree is a few pixels). The card trees above reach
// FOREST_RANGE (1.15 km); past them the hills were bare ground to the fog (2.9 km) — the band where the reference's
// forests are. A canopy tile is ONE heightfield over a forest tile, CANOPY_STEP metres a cell: a vertex in forest stands
// at the crown tops its climate grows (the same species rule as treeAt: conifers cold or high, birch and conifer in the
// cool, broadleaf and birch in the mild), thinner toward the forest's edge, with a crown's bump; a vertex out of the
// forest sinks under the ground, so a forest's edge is a wall down to the meadow as a real tree line is. It is drawn from
// the planet's forest field, not tree by tree: at this distance a tree is a few pixels and the field is what reads.
export const CANOPY_STEP = 8;                    // metres a cell — a design choice (a crown is 3-5 m; a cell is ~2 px at 2 km)
// A CANOPY TILE IS 1,024 m (four forest tiles a side): at one forest tile (256 m) the band from the card trees' reach to the
// far ground's edge took ~75 meshes, a draw call each, and a page drawing in software slowed enough that a flown craft's
// engine reports (sent from the frame) fell behind (the pilot walk, 2026-11-22). Sixteen times the area a mesh: ~6-9 draws.
export const CANOPY_TILE = 1024;
/** Crown-top height over the ground (m) where `col` is forest, or 0: the mean of what treeAt grows there, times how far
 *  inside the forest it stands (its density), at least half — and a lone meadow tree is too sparse to make canopy. */
export function canopyHeight(col) {
  if (col.top <= SEA) return 0;
  if (col.biome === "snow") return col.wet > 0 ? 8.5 * 2.0 * 0.7 : 0;           // taiga where it is wet (treeAt: conifers 6-9, drawn x2)
  if (col.biome !== "forest") return 0;
  const cold = col.temp < -0.12 || col.top > SEA + 60, cool = col.temp < 0.05;
  // treeAt's species and heights averaged by their shares, times their DRAWN scale (land-species.js: the trees are drawn
  // taller than their cells, #210): cold 80 % conifer x2 + 20 % birch x2.2; cool 30/30/40 conifer/birch/broadleaf; mild
  // 18 % birch, 82 % broadleaf x3
  const mean = cold ? 8.0 * 2.04 : cool ? 6.6 * 2.46 : 5.0 * 2.86;
  const inside = Math.min(1, Math.max(0, (col.woods - 0.12) / 0.25));
  return mean * (0.55 + 0.45 * inside);
}
/** The canopy of CANOPY_TILE tile (tu, tv) of `face`: { n cells drawn, anchor, pos (from the anchor), col (shade), idx } or { n: 0 }. */
export function canopyTile(face, tu, tv) {
  const T = CANOPY_TILE, S = CANOPY_STEP, N = T / S, u0 = tu * T, v0 = tv * T, anchor = posOf(face, u0 + T / 2, v0 + T / 2, SEA);
  const H = new Float32Array((N + 1) * (N + 1)), G = new Float32Array((N + 1) * (N + 1));
  let any = false;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const u = u0 + i * S, v = v0 + j * S, w = wrap(face, u, v), c = column(w.face, w.u, w.v), k = j * (N + 1) + i;
    G[k] = c.height; H[k] = canopyHeight(c); if (H[k] > 0) any = true;
  }
  if (!any) return { n: 0 };
  const pos = new Float32Array((N + 1) * (N + 1) * 3), col = new Float32Array((N + 1) * (N + 1) * 3), idx = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const k = j * (N + 1) + i, u = u0 + i * S, v = v0 + j * S, r = hash3(u, v, face + 31);
    // a crown's bump: up to 40 % of the height up or down, so the top reads as many crowns, not a lawn
    const h = H[k] > 0 ? G[k] + H[k] * (0.8 + 0.4 * r) : G[k] - 3;
    const p = posOf(face, u, v, h);
    pos[k * 3] = p[0] - anchor[0]; pos[k * 3 + 1] = p[1] - anchor[1]; pos[k * 3 + 2] = p[2] - anchor[2];
    const sh = 0.8 + 0.35 * hash3(v, u, face + 7);                               // each crown its own shade
    col[k * 3] = sh; col[k * 3 + 1] = sh; col[k * 3 + 2] = sh;
  }
  let n = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
    if (!(H[a] > 0 || H[b] > 0 || H[c] > 0 || H[d] > 0)) continue;
    idx.push(a, b, d, a, d, c); n++;
  }
  return { n, anchor, pos, col, idx: (N + 1) * (N + 1) > 65535 ? new Uint32Array(idx) : new Uint16Array(idx) };
}

const LIN = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const SRGB = Uint8Array.from({ length: 4097 }, (_, i) => { const v = i / 4096; return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255); });
/** THE SMALL PICTURES OF AN ALPHA-CUT ATLAS (2026-12-23): `px` (RGBA, w x h, powers of two not needed) and every mip level
 *  under it, as three.js takes them in DataTexture.mipmaps; the atlas is cols x rows tiles and the material cuts at `cut`.
 *  The GPU's own mips average coverage, so a sparse crown sinks under the cut a few levels down while its trunk stays: a
 *  far wood read as rows of dark posts. Here each tile keeps, at every level, the share of itself that is drawn at full size.
 *  Colour is averaged by coverage, and a clear texel takes the colour of the leaves about it (a canvas hands them back
 *  black), so no dark rim is blended into a leaf's edge. */
export function alphaMips(px, w, h, cols, rows, cut, srgb) {
  const lin = srgb ? LIN : LIN.map((_, i) => i / 255), back = srgb ? (v) => SRGB[(v * 4096 + 0.5) | 0] : (v) => (v * 255 + 0.5) | 0;
  const levels = [{ data: px, width: w, height: h }];
  while (w > 1 || h > 1) {
    const src = levels[levels.length - 1].data, W = w, H = h;
    w = Math.max(1, W >> 1); h = Math.max(1, H >> 1);
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const x1 = Math.min(W - 1, 2 * x + 1), y0 = 2 * y * W, y1 = Math.min(H - 1, 2 * y + 1) * W, o = (y * w + x) * 4;
      const q = [(y0 + 2 * x) * 4, (y0 + x1) * 4, (y1 + 2 * x) * 4, (y1 + x1) * 4];
      let r = 0, g = 0, b = 0, a = 0;
      for (const i of q) { const k = src[i + 3]; a += k; r += lin[src[i]] * k; g += lin[src[i + 1]] * k; b += lin[src[i + 2]] * k; }
      if (a) { out[o] = back(r / a); out[o + 1] = back(g / a); out[o + 2] = back(b / a); out[o + 3] = Math.max(1, (a / 4 + 0.5) | 0); }
    }
    levels.push({ data: out, width: w, height: h });
  }
  // the clear texels' colour, from the level below up
  for (let l = levels.length - 2; l >= 0; l--) {
    const { data, width, height } = levels[l], up = levels[l + 1];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3]) continue;
      const j = (Math.min(up.height - 1, y >> 1) * up.width + Math.min(up.width - 1, x >> 1)) * 4;
      data[i] = up.data[j]; data[i + 1] = up.data[j + 1]; data[i + 2] = up.data[j + 2];
    }
  }
  // each tile's coverage held: the alpha its full-size share is drawn at becomes the cut
  const line = Math.floor(cut * 255) + 1;                  // the least alpha drawn
  for (let t = 0; t < cols * rows; t++) {
    let share = 0;
    for (const [l, { data, width, height }] of levels.entries()) {
      const x0 = Math.floor((t % cols) * width / cols), x1 = Math.floor((t % cols + 1) * width / cols);
      const y0 = Math.floor(Math.floor(t / cols) * height / rows), y1 = Math.floor((Math.floor(t / cols) + 1) * height / rows), n = (x1 - x0) * (y1 - y0);
      if (n < 16) break;                                     // (a tile of a few texels has no share to hold)
      const count = new Uint32Array(256);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) count[data[(y * width + x) * 4 + 3]]++;
      if (!l) { for (let a = line; a < 256; a++) share += count[a] / n; continue; }
      let a = 255, sum = count[255];
      while (a > 1 && sum < share * n) sum += count[--a];
      if (a < 255 && sum - share * n > share * n - (sum - count[a])) do a++; while (a < 255 && !count[a]);   // (the nearer side of a step)
      if (!share || a === line) continue;
      const k = (line + 0.5) / a;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * width + x) * 4 + 3; data[i] = Math.min(255, data[i] * k); }
    }
  }
  return levels;
}
