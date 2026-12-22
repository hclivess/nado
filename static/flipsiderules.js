// flipsiderules.js — the rules of Flipside, the page's copy of execnode/games/flipside.py (deal, swept, score).
// INVARIANT: this file, the Python reference and the contract's SCORE fragment give the same score or the same refusal
// for every run. An opener who seals a run the contract refuses can never open it and loses the pot.
// tests/test_the_sealed_duel_pages_and_contracts_score_every_run_alike.py
import { algHashn } from "./nadodapp.js";
import { packSlots, unpackSlots } from "./planpieces.js";

export const TAG = BigInt("0x" + [..."nado.flipside.1"].map((c) => c.charCodeAt(0).toString(16)).join(""));   // flipside.py TAG
export const SIDE = 5, DISCS = 25, TURNS = 8, RUN_BITS = 40;
const STEP = [[-1, 0], [0, 1], [1, 0], [0, -1]];                            // up, right, down, left

// the discs a turn of disc i turns over: itself and everything its arrow points at, to the edge
export function swept(i, arrow) {
  const out = [];
  for (let r = Math.floor(i / SIDE), c = i % SIDE; r >= 0 && r < SIDE && c >= 0 && c < SIDE; r += STEP[arrow][0], c += STEP[arrow][1]) out.push(r * SIDE + c);
  return out;
}
const mask = (cells) => cells.reduce((m, i) => m | 1 << i, 0);
const NEAR = Array.from({ length: DISCS }, (_, i) => mask([i - SIDE, i + SIDE, i % SIDE ? i - 1 : -1, i % SIDE < SIDE - 1 ? i + 1 : -1].filter((j) => j >= 0 && j < DISCS)));

const _deals = new Map();
// {face: a bit a disc, 1 = gold; arrows; turns: the mask each disc's turn turns over}
export function deal(g) {
  const k = String(g);
  if (!_deals.has(k)) {
    if (_deals.size > 50) _deals.clear();
    const lo = (i) => Number(algHashn([TAG, g, i]) & 0xFFFFFFFFn);
    const arrows = Array.from({ length: DISCS }, (_, i) => lo(i + 1) % 4);
    _deals.set(k, { face: lo(0) & (1 << DISCS) - 1, arrows, turns: arrows.map((a, i) => mask(swept(i, a))) });
  }
  return _deals.get(k);
}
// the groups of gold discs, as masks
function groups(gold) {
  const out = [];
  while (gold) {
    let all = 0, edge = gold & -gold;
    while (edge) {
      const i = 31 - Math.clz32(edge); edge ^= 1 << i; gold &= ~(1 << i); all |= 1 << i;
      edge |= NEAR[i] & gold;
    }
    out.push(all);
  }
  return out;
}
const size = (m) => { let n = 0; for (; m; m &= m - 1) n++; return n; };

// A PLAN: v[turn] = disc + 1, 0 = a turn still free
export const emptyPlan = () => ({ v: Array(TURNS).fill(0) });
export const planOf = (run) => ({ v: unpackSlots(run, TURNS, 5) || Array(TURNS).fill(0) });

export function evaluate(g, plan) {
  const { face, turns } = deal(g), gold = plan.v.reduce((m, d) => d ? m ^ turns[d - 1] : m, face);
  const sets = groups(gold), sizes = sets.map(size);
  return { gold, sets, sizes, total: sizes.reduce((a, n) => a + n * n, 0), run: packSlots(plan.v, 5) };
}
// exactly the contract's verdict on a run: its score, or null when the contract refuses it
export function score(g, run) {
  const v = unpackSlots(run, TURNS, 5), used = v && v.filter((d) => d);
  return !v || used.some((d) => d > DISCS) || new Set(used).size !== used.length ? null : evaluate(g, { v }).total;
}
// best(g): the highest score this deal allows, over every choice of up to eight discs. A board can only beat the top when
// its gold discs squared do, so few of them have to be grouped.
export function best(g) {
  const { face, turns } = deal(g), v = Array(TURNS).fill(0);
  let top = -1, pick = null;
  const go = (from, n, gold) => {
    const c = size(gold);
    if (c * c > top) { const s = groups(gold).reduce((a, m) => a + size(m) ** 2, 0); if (s > top) { top = s; pick = v.slice(); } }
    if (n < TURNS) for (let i = from; i < DISCS; i++) { v[n] = i + 1; go(i + 1, n + 1, gold ^ turns[i]); v[n] = 0; }
  };
  go(0, 0, face);
  return { score: top, run: packSlots(pick, 5) };
}
