// crossweaverules.js — the rules of Crossweave, the page's copy of execnode/games/crossweave.py (tile, line_points, score).
// INVARIANT: this file, the Python reference and the contract's SCORE fragment give the same score or the same refusal
// for every run. An opener who seals a run the contract refuses can never open it and loses the pot.
// tests/test_twentyfold_crossweave_eightbox_pages_and_contracts_score_every_run_alike.py
import { algHashn } from "./nadodapp.js";
import { emptySlots, packSlots, unpackSlots, seeded } from "./planpieces.js";

export const TAG = BigInt("0x" + [..."nado.crossweave.1"].map((c) => c.charCodeAt(0).toString(16)).join(""));   // crossweave.py TAG
export const TILES = 20, SIDE = 4, CELLS = 16, RUN_BITS = 80;
export const LINES = [0, 1, 2, 3].map((k) => [0, 1, 2, 3].map((j) => SIDE * k + j)).concat([0, 1, 2, 3].map((k) => [0, 1, 2, 3].map((j) => SIDE * j + k)));

const _deals = new Map();
// the twenty tiles of table g: [number 1..9, mark 0..3]
export function deal(g) {
  const k = String(g);
  if (!_deals.has(k)) {
    if (_deals.size > 50) _deals.clear();
    _deals.set(k, Array.from({ length: TILES }, (_, i) => { const v = Number((algHashn([TAG, g, i]) & 0xFFFFFFFFn) % 36n); return [v % 9 + 1, Math.floor(v / 9)]; }));
  }
  return _deals.get(k);
}
export function linePoints(t) {
  const n = t.map((x) => x[0]).sort((a, b) => a - b);
  let p = 0;
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) if (n[i] === n[j]) p++;
  return 5 * p * (p + 1) + (n.every((x, i) => x === n[0] + i) ? 80 : 0) + (t.every((x) => x[1] === t[0][1]) ? 70 : 0);
}
// A PLAN: v[cell] = tile + 1, 0 = empty (planpieces.js)
export const emptyPlan = () => emptySlots(CELLS);
export const planOf = (run) => ({ v: unpackSlots(run, CELLS, 5) || Array(CELLS).fill(0), sel: -1 });

export function evaluate(g, plan) {
  const d = deal(g), lines = LINES.map((l) => (l.every((c) => plan.v[c]) ? linePoints(l.map((c) => d[plan.v[c] - 1])) : null));
  return { lines, total: lines.reduce((a, p) => a + (p || 0), 0), run: packSlots(plan.v, 5) };
}
// exactly the contract's verdict on a run: its score, or null when the contract refuses it
export function score(g, run) {
  const v = unpackSlots(run, CELLS, 5), laid = v && v.filter((c) => c);
  return !v || laid.some((c) => c > TILES) || new Set(laid).size !== laid.length ? null : evaluate(g, { v }).total;
}
// best(g): a strong run, found by swapping tiles and keeping what helps, more strictly as it goes on. Not a proof that
// nothing beats it, and the page does not say so.
export function best(g) {
  const d = deal(g), rnd = seeded(g), at = LINES.map((l) => l.map(Number));
  const through = Array.from({ length: CELLS }, (_, c) => [Math.floor(c / SIDE), SIDE + c % SIDE]);
  let top = { score: -1, v: null };
  for (let round = 0; round < 6; round++) {
    const v = Array.from({ length: TILES }, (_, i) => i);                  // cells 0..15, then the four tiles left over
    for (let i = TILES - 1; i > 0; i--) { const j = rnd(i + 1); [v[i], v[j]] = [v[j], v[i]]; }
    const pts = (l) => linePoints(at[l].map((c) => d[v[c]]));
    const now = LINES.map((_, l) => pts(l));
    let sum = now.reduce((a, b) => a + b, 0);
    const STEPS = 25000;
    for (let s = 0; s < STEPS; s++) {
      const a = rnd(CELLS), b = rnd(TILES);
      if (a === b) continue;
      const ls = [...new Set(through[a].concat(b < CELLS ? through[b] : []))], old = ls.map((l) => now[l]);
      [v[a], v[b]] = [v[b], v[a]];
      let gain = 0; ls.forEach((l, k) => { now[l] = pts(l); gain += now[l] - old[k]; });
      const heat = 25 * (1 - s / STEPS) + .5;
      if (gain >= 0 || rnd(1000000) < 1000000 * Math.exp(gain / heat)) { sum += gain; if (sum > top.score) top = { score: sum, v: v.slice(0, CELLS) }; }
      else { [v[a], v[b]] = [v[b], v[a]]; ls.forEach((l, k) => { now[l] = old[k]; }); }
    }
  }
  return { score: top.score, run: packSlots(top.v.map((t) => t + 1), 5) };
}
