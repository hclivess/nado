// trailpawsrules.js — the rules of Trailpaws, the page's copy of execnode/games/trailpaws.py (hamster, leg, score).
// INVARIANT: this file, the Python reference and the contract's SCORE fragment give the same score or the same refusal
// for every run. An opener who seals a run the contract refuses can never open it and loses the pot.
// tests/test_the_sealed_duel_pages_and_contracts_score_every_run_alike.py
import { algHashn } from "./nadodapp.js";
import { packSlots, unpackSlots, seeded } from "./planpieces.js";

export const TAG = BigInt("0x" + [..."nado.trailpaws.1"].map((c) => c.charCodeAt(0).toString(16)).join(""));   // trailpaws.py TAG
export const TEAM = 6, GROUNDS = 4, LEGS = 12, RUN_BITS = 54, TRAINED = 3, TIRED = 2, KEPT = 5;
const CHOICES = TEAM + LEGS;

const _deals = new Map();
// table g: the team's skills (run, climb, dig, swim) and the trail's legs [ground, length]
export function deal(g) {
  const k = String(g);
  if (!_deals.has(k)) {
    if (_deals.size > 50) _deals.clear();
    const draw = (i, n) => Number((algHashn([TAG, g, i]) & 0xFFFFFFFFn) % BigInt(n));
    _deals.set(k, {
      team: Array.from({ length: TEAM }, (_, h) => { const v = draw(h, 6561); return [1, 9, 81, 729].map((p) => Math.floor(v / p) % 9 + 1); }),
      legs: Array.from({ length: LEGS }, (_, i) => { const v = draw(TEAM + i, 12); return [v % 4, Math.floor(v / 4) + 1]; }),
    });
  }
  return _deals.get(k);
}
// A PLAN: v[0..5] = the skill each hamster trains + 1, v[6..17] = who runs each leg + 1 (0 = nothing yet); sel = the
// hamster in hand
export const emptyPlan = () => ({ v: Array(CHOICES).fill(0), sel: 0 });
export const planOf = (run) => ({ v: unpackSlots(run, CHOICES, 3) || Array(CHOICES).fill(0), sel: -1 });

export function evaluate(g, plan) {
  const { team, legs } = deal(g), ran = Array(TEAM).fill(0);
  const skill = team.map((s, h) => s.map((x, k) => x + (plan.v[h] === k + 1 ? TRAINED : 0)));
  const rows = legs.map(([ground, length], i) => {
    const who = plan.v[TEAM + i];
    if (!who) return { points: 0, kept: false };
    const kept = i > 0 && plan.v[TEAM + i - 1] === who;
    return { kept, points: Math.max(0, skill[who - 1][ground] - TIRED * ran[who - 1]++) * length + (kept ? KEPT : 0) };
  });
  return { skill, ran, rows, total: rows.reduce((a, r) => a + r.points, 0), run: packSlots(plan.v, 3) };
}
// exactly the contract's verdict on a run: its score, or null when the contract refuses it
export function score(g, run) {
  const v = unpackSlots(run, CHOICES, 3);
  return !v || v.some((c, i) => c > (i < TEAM ? GROUNDS : TEAM)) ? null : evaluate(g, { v }).total;
}

// best(g): a strong run, the same one on every device: many climbs from seeded starts, one or two legs changed at a
// time, each hamster training whatever suits the legs it has. Not proven the highest, so the page never says it is.
export function best(g) {
  const { team, legs } = deal(g), rnd = seeded(g);
  const value = (a) => {                                                     // a[leg] = who, 0..5
    let sum = 0; const train = [];
    for (let i = 1; i < LEGS; i++) if (a[i] === a[i - 1]) sum += KEPT;
    for (let h = 0; h < TEAM; h++) {
      let top = -1, pick = 0;
      for (let k = 0; k < GROUNDS; k++) {
        let s = 0, tired = 0;
        for (let i = 0; i < LEGS; i++) if (a[i] === h) { s += Math.max(0, team[h][legs[i][0]] + (legs[i][0] === k ? TRAINED : 0) - tired) * legs[i][1]; tired += TIRED; }
        if (s > top) { top = s; pick = k; }
      }
      sum += top; train.push(pick + 1);
    }
    return [sum, train];
  };
  let top = [-1];
  for (let start = 0; start < 12; start++) {
    const a = legs.map(() => rnd(TEAM));
    let cur = value(a);
    for (let better = true; better;) {
      better = false;
      for (let i = 0; i < LEGS; i++) for (let j = i; j < LEGS; j++) for (let x = 0; x < TEAM; x++) for (let y = 0; y < (j > i ? TEAM : 1); y++) {
        const [p, q] = [a[i], a[j]];
        a[i] = x; if (j > i) a[j] = y;
        const v = value(a);
        if (v[0] > cur[0]) { cur = v; better = true; } else { a[i] = p; a[j] = q; }
      }
    }
    if (cur[0] > top[0]) top = [cur[0], cur[1], a.slice()];
  }
  return { score: top[0], run: packSlots([...top[1], ...top[2].map((h) => h + 1)], 3) };
}
