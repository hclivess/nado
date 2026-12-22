// sixfoldrules.js — the rules of Sixfold, the page's copy of execnode/games/sixfold.py (throw, keep_points, score).
// INVARIANT: the three implementations (this file, the Python reference, the contract's SCORE fragment) give the same
// score or the same refusal for every run. The page scores a run HERE before sealing it, and an opener who seals a run
// the contract refuses can never open it and loses the pot. tests/test_sixfold_page_and_contract_score_every_run_alike.py
import { algHashn } from "./nadodapp.js";

export const TAG = BigInt("0x" + [..."nado.sixfold.1"].map((c) => c.charCodeAt(0).toString(16)).join(""));   // sixfold.py TAG
export const THROWS = 12, DICE = 6, RUN_BITS = 84;

// the six dice of throw i at table g
export function throwDice(g, i) {
  let v = Number((algHashn([TAG, g, i]) & 0xFFFFFFFFn) % 46656n);   // 6^6
  const out = [];
  for (let k = 0; k < DICE; k++) { out.push(v % 6 + 1); v = Math.floor(v / 6); }
  return out;
}
const _deals = new Map();
export function deal(g) {
  const k = String(g);
  if (!_deals.has(k)) { if (_deals.size > 50) _deals.clear(); _deals.set(k, Array.from({ length: THROWS }, (_, i) => throwDice(g, i))); }
  return _deals.get(k);
}
// points of the dice set aside in one throw, null when one of them scores nothing
export function keepPoints(dice) {
  const c = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dice) c[d]++;
  if (dice.length === 6 && c.slice(1).every((k) => k === 1)) return 1500;
  let pts = 0;
  for (let f = 1; f <= 6; f++) {
    if (c[f] >= 3) pts += (f === 1 ? 1000 : 100 * f) * 2 ** (c[f] - 3);
    else if (c[f] && (f === 1 || f === 5)) pts += (f === 1 ? 100 : 50) * c[f];
    else if (c[f]) return null;
  }
  return pts;
}

// A PLAN is what the player edits: m[i] = the dice of throw i set aside (bit j = die j), b[i] = bank after throw i.
export const emptyPlan = () => ({ m: Array(THROWS).fill(0), b: Array(THROWS).fill(0) });

// evaluate(g, plan): every row as the table shows it, the total, and the run to seal (null while a row breaks a rule).
// Dice a changed earlier row took out of the hand are left out of the run, so a plan can be edited in any order.
export function evaluate(g, plan) {
  const rows = [], dice = deal(g);
  let n = DICE, pts = 0, len = 0, total = 0, ok = true, run = 0n;
  for (let i = 0; i < THROWS; i++) {
    const mask = (plan.m[i] || 0) & ((1 << n) - 1), last = i === THROWS - 1;
    const row = { dice: dice[i], n, mask, valid: true, got: 0, pts, len, bank: false, worth: 0, dropped: 0 };
    if (!mask) { row.dropped = len ? pts : 0; n = DICE; pts = 0; len = 0; rows.push(row); continue; }
    const kept = dice[i].filter((_, j) => mask >> j & 1), p = keepPoints(kept);
    if (p == null) { row.valid = false; ok = false; } else { row.got = p; pts += p; }
    len++;
    n = (n - kept.length) || DICE;
    row.pts = pts; row.len = len; row.bank = last || !!plan.b[i];
    run |= BigInt(mask + (plan.b[i] ? 64 : 0)) << BigInt(7 * i);
    if (row.bank) { row.worth = pts * len; total += row.worth; n = DICE; pts = 0; len = 0; }
    rows.push(row);
  }
  return { rows, total, run: ok ? run : null };
}
export function planOf(run) {
  const p = emptyPlan();
  let r = BigInt(run);
  for (let i = 0; i < THROWS; i++) { const s = Number(r & 127n); p.m[i] = s & 63; p.b[i] = s >> 6; r >>= 7n; }
  return p;
}
// score(g, run): exactly the contract's verdict on a run — its score, or null when the contract refuses it
export function score(g, run) {
  const dice = deal(g);
  let r = BigInt(run), n = DICE, pts = 0, len = 0, total = 0;
  for (let i = 0; i < THROWS; i++) {
    const s = Number(r & 127n), mask = s & 63, bank = s >> 6;
    r >>= 7n;
    if (mask >> n || (bank && !mask)) return null;
    if (!mask) { n = DICE; pts = 0; len = 0; continue; }
    const kept = dice[i].filter((_, j) => mask >> j & 1), p = keepPoints(kept);
    if (p == null) return null;
    pts += p; len++; n = (n - kept.length) || DICE;
    if (bank || i === THROWS - 1) { total += pts * len; n = DICE; pts = 0; len = 0; }
  }
  return r ? null : total;
}
// best(g): the highest score this deal allows, and a run that reaches it. Shown only after a duel or a practice run.
export function best(g) {
  const dice = deal(g), memo = {};
  const opts = (i, n) => {                              // dice taken -> [points, mask], the best of each count
    const k = i * 8 + n;
    if (memo[k]) return memo[k];
    const o = {};
    for (let m = 1; m < 1 << n; m++) {
      const kept = dice[i].filter((_, j) => m >> j & 1), p = keepPoints(kept);
      if (p != null && (!o[kept.length] || p > o[kept.length][0])) o[kept.length] = [p, m];
    }
    return (memo[k] = o);
  };
  const V = Array(THROWS + 1).fill(0), pick = Array(THROWS).fill(null);
  for (let s = THROWS - 1; s >= 0; s--) {
    V[s] = V[s + 1];
    let cur = { 6: [0, []] };                           // dice in hand -> [points so far, masks]
    for (let i = s; i < THROWS; i++) {
      const nx = {};
      for (const n in cur) {
        const o = opts(i, +n);
        for (const c in o) {
          const left = (n - c) || DICE, p = cur[n][0] + o[c][0];
          if (!nx[left] || p > nx[left][0]) nx[left] = [p, cur[n][1].concat(o[c][1])];
        }
      }
      const all = Object.values(nx);
      if (!all.length) break;
      const top = all.reduce((a, b) => (b[0] > a[0] ? b : a)), v = top[0] * (i - s + 1) + V[i + 1];
      if (v > V[s]) { V[s] = v; pick[s] = top[1]; }
      cur = nx;
    }
  }
  const plan = emptyPlan();
  for (let s = 0; s < THROWS;) {
    if (!pick[s]) { s++; continue; }
    pick[s].forEach((m, j) => { plan.m[s + j] = m; });
    s += pick[s].length;
    plan.b[s - 1] = 1;
  }
  return { score: V[0], run: evaluate(g, plan).run };
}
