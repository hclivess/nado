// wheelwrightrules.js — the rules of Wheelwright, the page's copy of execnode/games/wheelwright.py (deal, score).
// INVARIANT: this file, the Python reference and the contract's SCORE fragment give the same score or the same refusal
// for every run. An opener who seals a run the contract refuses can never open it and loses the pot.
// tests/test_the_sealed_duel_pages_and_contracts_score_every_run_alike.py
import { algHashn } from "./nadodapp.js";
import { packSlots, unpackSlots } from "./planpieces.js";

export const TAG = BigInt("0x" + [..."nado.wheelwright.1"].map((c) => c.charCodeAt(0).toString(16)).join(""));   // wheelwright.py TAG
export const POCKETS = 24, STEPS = 12, RUN_BITS = 60;

const _deals = new Map();
// {pockets: [[number, colour]], steps: [length]}
export function deal(g) {
  const k = String(g);
  if (!_deals.has(k)) {
    if (_deals.size > 50) _deals.clear();
    const lo = (i) => Number(algHashn([TAG, g, i]) & 0xFFFFFFFFn);
    _deals.set(k, { pockets: Array.from({ length: POCKETS }, (_, i) => { const v = lo(i); return [v % 9 + 1, Math.floor(v / 9) % 3]; }),
      steps: Array.from({ length: STEPS }, (_, j) => lo(POCKETS + j) % 11 + 1) });
  }
  return _deals.get(k);
}
// where move c (1 + 2 x step + backwards) takes the marker from pocket `at`
export const landing = (d, at, c) => (at + (c - 1 & 1 ? POCKETS - d.steps[c - 1 >> 1] : d.steps[c - 1 >> 1])) % POCKETS;
export const pays = (d, at, to, seen) => (seen.has(to) ? 0 : d.pockets[to][0] * (d.pockets[to][1] === d.pockets[at][1] ? 2 : 1));

// A PLAN: v[slot] = the move, 0 = unused; sel = the step in hand
export const emptyPlan = () => ({ v: Array(STEPS).fill(0), sel: 0 });
export const planOf = (run) => ({ v: unpackSlots(run, STEPS, 5) || Array(STEPS).fill(0), sel: -1 });

export function evaluate(g, plan) {
  const d = deal(g), seen = new Set(), stops = [];
  let at = 0;
  plan.v.forEach((c, slot) => {
    if (!c) return;
    const to = landing(d, at, c), points = pays(d, at, to, seen);
    stops.push({ slot, c, from: at, to, points, twice: points > d.pockets[to][0] });
    seen.add(to); at = to;
  });
  return { stops, seen, at, total: stops.reduce((a, s) => a + s.points, 0), run: packSlots(plan.v, 5) };
}
// exactly the contract's verdict on a run: its score, or null when the contract refuses it
export function score(g, run) {
  const v = unpackSlots(run, STEPS, 5), used = v && v.filter((c) => c).map((c) => c - 1 >> 1);
  return !v || used.some((j) => j >= STEPS) || new Set(used).size !== used.length ? null : evaluate(g, { v }).total;
}
// best(g): a strong route, not a proof that none is better: step by step it keeps the routes with the most points
export function best(g) {
  const d = deal(g), WIDTH = 1500;
  let beam = [{ at: 0, used: 0, seen: 0, total: 0, v: [] }], top = beam[0];
  for (let n = 0; n < STEPS; n++) {
    const next = new Map();
    for (const s of beam) for (let c = 1; c <= 2 * STEPS; c++) {
      const j = c - 1 >> 1;
      if (s.used >> j & 1) continue;
      const to = landing(d, s.at, c), [num, col] = d.pockets[to], fresh = !(s.seen >> to & 1);
      const total = s.total + (fresh ? num * (col === d.pockets[s.at][1] ? 2 : 1) : 0), used = s.used | 1 << j, seen = s.seen | 1 << to;
      const k = to + "," + used + "," + seen, was = next.get(k);
      if (!was || was.total < total) next.set(k, { at: to, used, seen, total, v: [...s.v, c] });
    }
    beam = [...next.values()].sort((a, b) => b.total - a.total).slice(0, WIDTH);
    if (beam[0].total > top.total) top = beam[0];
  }
  return { score: top.total, run: packSlots(top.v, 5) };
}
