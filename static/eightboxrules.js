// eightboxrules.js — the rules of Eightbox, the page's copy of execnode/games/eightbox.py (throw, box_points, score).
// INVARIANT: this file, the Python reference and the contract's SCORE fragment give the same score or the same refusal
// for every run. An opener who seals a run the contract refuses can never open it and loses the pot.
// tests/test_twentyfold_crossweave_eightbox_pages_and_contracts_score_every_run_alike.py
import { algHashn } from "./nadodapp.js";
import { emptySlots, packSlots, unpackSlots } from "./planpieces.js";

export const TAG = BigInt("0x" + [..."nado.eightbox.1"].map((c) => c.charCodeAt(0).toString(16)).join(""));   // eightbox.py TAG
export const THROWS = 10, DICE = 5, BOXES = 8, RUN_BITS = 32;
const WEIGHTS = [[1, 2, 3, 4, 5, 6], [0, 6, 0, 6, 0, 6], [6, 0, 6, 0, 6, 0], [8, 8, 0, 0, 0, 0], [0, 0, 0, 0, 8, 8]];

const _deals = new Map();
// the ten throws of table g, five dice each
export function deal(g) {
  const k = String(g);
  if (!_deals.has(k)) {
    if (_deals.size > 50) _deals.clear();
    _deals.set(k, Array.from({ length: THROWS }, (_, i) => {
      let v = Number((algHashn([TAG, g, i]) & 0xFFFFFFFFn) % 7776n);        // 6^5
      return Array.from({ length: DICE }, () => { const f = v % 6 + 1; v = Math.floor(v / 6); return f; });
    }));
  }
  return _deals.get(k);
}
// what box b scores for these dice, before any doubling
export function boxPoints(b, dice) {
  if (b < WEIGHTS.length) return dice.reduce((a, f) => a + WEIGHTS[b][f - 1], 0);
  const c = [0, 0, 0, 0, 0, 0];
  for (const f of dice) c[f - 1]++;
  if (b === 5) return 10 * c.reduce((a, k) => a + k * (k - 1) / 2, 0);
  if (b === 7) return 8 * c.filter((k) => k).length;
  let long = 0, run = 0;
  for (const k of c) { run = k ? run + 1 : 0; long = Math.max(long, run); }
  return 12 * long;
}
// A PLAN: v[box] = throw + 1, 0 = empty (planpieces.js)
export const emptyPlan = () => emptySlots(BOXES);
export const planOf = (run) => ({ v: unpackSlots(run, BOXES, 4) || Array(BOXES).fill(0), sel: -1 });

export function evaluate(g, plan) {
  const d = deal(g);
  const boxes = plan.v.map((t, b) => {
    const twice = !!(t && b && plan.v[b - 1] && t === plan.v[b - 1] + 1);
    return { twice, points: t ? boxPoints(b, d[t - 1]) * (twice ? 2 : 1) : 0 };
  });
  return { boxes, total: boxes.reduce((a, x) => a + x.points, 0), run: packSlots(plan.v, 4) };
}
// exactly the contract's verdict on a run: its score, or null when the contract refuses it
export function score(g, run) {
  const v = unpackSlots(run, BOXES, 4), used = v && v.filter((t) => t);
  return !v || used.some((t) => t > THROWS) || new Set(used).size !== used.length ? null : evaluate(g, { v }).total;
}
// best(g): the highest score this deal allows, and a run that reaches it: every choice of throws, box by box
export function best(g) {
  const d = deal(g), pts = Array.from({ length: BOXES }, (_, b) => d.map((t) => boxPoints(b, t))), memo = new Map();
  const go = (b, used, above) => {                                         // above: the throw in the box above + 1, 0 = none
    if (b === BOXES) return [0, 0, null];
    const k = (used * 16 + above) * 8 + b;
    if (memo.has(k)) return memo.get(k);
    let top = [go(b + 1, used, 0)[0], 0, null];
    for (let t = 1; t <= THROWS; t++) {
      if (used >> t - 1 & 1) continue;
      const p = pts[b][t - 1] * (above && t === above + 1 ? 2 : 1) + go(b + 1, used | 1 << t - 1, t)[0];
      if (p > top[0]) top = [p, t];
    }
    memo.set(k, top); return top;
  };
  const v = []; let used = 0, above = 0;
  const all = go(0, 0, 0)[0];
  for (let b = 0; b < BOXES; b++) { const t = go(b, used, above)[1]; v.push(t); if (t) used |= 1 << t - 1; above = t; }
  return { score: all, run: packSlots(v, 4) };
}
