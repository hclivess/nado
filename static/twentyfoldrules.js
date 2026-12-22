// twentyfoldrules.js — the rules of Twentyfold, the page's copy of execnode/games/twentyfold.py (tile, score).
// INVARIANT: this file, the Python reference and the contract's SCORE fragment give the same score or the same refusal
// for every run. An opener who seals a run the contract refuses can never open it and loses the pot.
// tests/test_twentyfold_crossweave_eightbox_pages_and_contracts_score_every_run_alike.py
import { algHashn } from "./nadodapp.js";
import { packSlots, unpackSlots } from "./planpieces.js";

export const TAG = BigInt("0x" + [..."nado.twentyfold.1"].map((c) => c.charCodeAt(0).toString(16)).join(""));   // twentyfold.py TAG
export const TILES = 20, STACKS = 5, RUN_BITS = 60;
const FULL = 20, FULL_BONUS = 20, MATCH = 5;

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
// A PLAN: v[i] = the stack of tile i (0 = left out), sel = the tile in hand; TILES = all of them dealt with.
export const emptyPlan = () => ({ v: Array(TILES).fill(0), sel: 0 });
export const planOf = (run) => ({ v: unpackSlots(run, TILES, 3) || Array(TILES).fill(0), sel: TILES });

export function evaluate(g, plan) {
  const d = deal(g), stacks = Array.from({ length: STACKS }, () => ({ tiles: [], sum: 0, matches: 0, points: 0 }));
  plan.v.forEach((s, i) => {
    if (!s) return;
    const st = stacks[s - 1], top = st.tiles[st.tiles.length - 1];
    if (top != null && d[top][1] === d[i][1]) st.matches++;
    st.tiles.push(i); st.sum += d[i][0];
  });
  for (const s of stacks) s.points = s.sum > FULL ? 0 : s.sum + MATCH * s.matches + (s.sum === FULL ? FULL_BONUS : 0);
  return { stacks, total: stacks.reduce((a, s) => a + s.points, 0), run: packSlots(plan.v, 3) };
}
// exactly the contract's verdict on a run: its score, or null when the contract refuses it
export function score(g, run) {
  const v = unpackSlots(run, TILES, 3);
  return !v || v.some((s) => s > STACKS) ? null : evaluate(g, { v }).total;
}
// best(g): a strong run, found by keeping the most promising few thousand positions after every tile. Not a proof that
// nothing beats it, and the page does not say so.
export function best(g) {
  const d = deal(g);
  let beam = [{ st: [], got: 0, how: null }];                              // st: [sum, last mark, stack number] sorted
  for (let i = 0; i < TILES; i++) {
    const [n, m] = d[i], next = new Map();
    const put = (st, got, how) => {
      const k = st.map((s) => s[0] * 4 + s[1]).join(), old = next.get(k);
      if (!old || got > old.got) next.set(k, { st, got, how });
    };
    for (const b of beam) {
      put(b.st, b.got, b.how);
      b.st.forEach((s, j) => {
        const sum = s[0] + n;
        if (sum > FULL) return;
        const st = b.st.slice(); st[j] = [sum, m, s[2]]; st.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
        put(st, b.got + n + (s[1] === m ? MATCH : 0) + (sum === FULL ? FULL_BONUS : 0), { i, s: s[2], up: b.how });
      });
      if (b.st.length < STACKS) {
        const s = b.st.length + 1, st = b.st.concat([[n, m, s]]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
        put(st, b.got + n, { i, s, up: b.how });
      }
    }
    beam = [...next.values()].sort((a, b) => b.got - a.got).slice(0, 4000);
  }
  const v = Array(TILES).fill(0);
  for (let h = beam[0].how; h; h = h.up) v[h.i] = h.s;
  return { score: beam[0].got, run: packSlots(v, 3) };
}
