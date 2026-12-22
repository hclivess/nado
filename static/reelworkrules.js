// reelworkrules.js — the rules of Reelwork, the page's copy of execnode/games/reelwork.py (deal, score).
// INVARIANT: this file, the Python reference and the contract's SCORE fragment give the same score or the same refusal
// for every run. An opener who seals a run the contract refuses can never open it and loses the pot.
// tests/test_the_sealed_duel_pages_and_contracts_score_every_run_alike.py
import { algHashn } from "./nadodapp.js";
import { packSlots, unpackSlots } from "./planpieces.js";

export const TAG = BigInt("0x" + [..."nado.reelwork.1"].map((c) => c.charCodeAt(0).toString(16)).join(""));   // reelwork.py TAG
export const REELS = 5, LENGTH = 12, ROWS = 3, PULLS = 10, RUN_BITS = 30;

const _deals = new Map();
// five reels of twelve pictures 0..4; the window starts on pictures 0, 1, 2, counted from its bottom row
export function deal(g) {
  const k = String(g);
  if (!_deals.has(k)) {
    if (_deals.size > 50) _deals.clear();
    _deals.set(k, Array.from({ length: REELS }, (_, r) => {
      let v = Number(algHashn([TAG, g, r]) & 0xFFFFFFFFn);
      return Array.from({ length: LENGTH }, () => { const p = v % 5; v = Math.floor(v / 5); return p; });
    }));
  }
  return _deals.get(k);
}
// what pulling reel k brings once the reels stand at `at` (the pull included): {points, lines: [[row, from, to]]}
export function pulled(reels, at, k) {
  const lines = []; let points = 0;
  for (let row = 0; row < ROWS; row++) {
    const pic = (j) => reels[j][(at[j] + row) % LENGTH];
    let a = k, b = k;
    while (a > 0 && pic(a - 1) === pic(k)) a--;
    while (b < REELS - 1 && pic(b + 1) === pic(k)) b++;
    if (b > a) { points += (b - a + 1) ** 2; lines.push([row, a, b]); }
  }
  return { points, lines };
}
// A PLAN: v[pull] = reel + 1, 0 = no pull
export const emptyPlan = () => ({ v: Array(PULLS).fill(0) });
export const planOf = (run) => ({ v: unpackSlots(run, PULLS, 3) || Array(PULLS).fill(0) });

export function evaluate(g, plan) {
  const reels = deal(g), at = Array(REELS).fill(0), pulls = [];
  plan.v.forEach((r, slot) => { if (r) { at[r - 1]++; pulls.push({ slot, reel: r - 1, ...pulled(reels, at, r - 1) }); } });
  return { at, pulls, total: pulls.reduce((a, p) => a + p.points, 0), run: packSlots(plan.v, 3) };
}
// exactly the contract's verdict on a run: its score, or null when the contract refuses it
export function score(g, run) {
  const v = unpackSlots(run, PULLS, 3);
  return !v || v.some((r) => r > REELS) ? null : evaluate(g, { v }).total;
}
// best(g): the highest score this deal allows: what the remaining pulls can still bring follows from where the reels stand
export function best(g) {
  const reels = deal(g), memo = new Map();
  const go = (at, left) => {
    if (!left) return [0, 0];
    const key = at.join();
    if (memo.has(key)) return memo.get(key);
    let top = [0, 0];
    for (let k = 0; k < REELS; k++) {
      const to = at.slice(); to[k]++;
      const s = pulled(reels, to, k).points + go(to, left - 1)[0];
      if (s > top[0]) top = [s, k + 1];
    }
    memo.set(key, top); return top;
  };
  const at = Array(REELS).fill(0), v = [], all = go(at, PULLS)[0];
  for (let n = 0; n < PULLS; n++) { const r = go(at, PULLS - n)[1]; v.push(r); if (r) at[r - 1]++; }
  return { score: all, run: packSlots(v, 3) };
}
