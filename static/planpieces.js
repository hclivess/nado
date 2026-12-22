// planpieces.js — the pieces a sealed duel is planned with (sixfold, twentyfold, crossweave, eightbox): the die, the
// numbered tile with its mark, and picking a piece up and putting it down. The rules live in each game's *rules.js.
const PIPS = { 1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[28, 28], [50, 50], [72, 72]], 4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]], 6: [[28, 26], [72, 26], [28, 50], [72, 50], [28, 74], [72, 74]] };
export const dieFace = (f) => '<svg class="dieface" viewBox="0 0 100 100" aria-hidden="true"><rect x="6" y="6" width="88" height="88" rx="20"/>'
  + PIPS[f].map(([x, y]) => '<circle cx="' + x + '" cy="' + y + '" r="9"/>').join("") + "</svg>";

// four marks, told apart by shape as well as by colour
const MARKS = [["#e5533d", '<circle cx="50" cy="75" r="13"/>'], ["#2f7fd6", '<path d="M50 60 66 88H34z"/>'],
  ["#1f9d63", '<rect x="38" y="63" width="24" height="24" rx="2"/>'], ["#9a5bd0", '<path d="M50 58 66 75 50 92 34 75z"/>']];
export const tileFace = ([n, m]) => '<svg class="tileface" viewBox="0 0 100 100" aria-hidden="true"><rect x="4" y="4" width="92" height="92" rx="16" fill="#f4f6f8" stroke="' + MARKS[m][0]
  + '" stroke-width="5"/><text x="50" y="51" text-anchor="middle" font-size="50" font-weight="800" font-family="system-ui,sans-serif" fill="#1b2129">' + n + '</text><g fill="' + MARKS[m][0] + '">' + MARKS[m][1] + "</g></svg>";

// A plan of slots: v[slot] = piece + 1 (0 = empty), sel = the piece in hand (-1 = none).
export const emptySlots = (slots) => ({ v: Array(slots).fill(0), sel: 0 });
export const inHand = (plan, pieces) => (plan.sel >= 0 && plan.sel < pieces && !plan.v.includes(plan.sel + 1) ? plan.sel : nextFree(plan.v, pieces, 0));
export function nextFree(v, pieces, from) {
  for (let k = 0; k < pieces; k++) { const i = (from + k) % pieces; if (!v.includes(i + 1)) return i; }
  return -1;
}
// a tap on a slot: a filled one gives its piece back to the hand, an empty one takes the piece in hand
export function tapSlot(plan, slot, pieces) {
  const v = plan.v.slice();
  if (v[slot]) { const sel = v[slot] - 1; v[slot] = 0; return { v, sel }; }
  const p = inHand(plan, pieces);
  if (p < 0) return plan;
  v[slot] = p + 1;
  return { v, sel: nextFree(v, pieces, p + 1) };
}
export const packSlots = (v, bits) => v.reduce((r, x, i) => r | BigInt(x) << BigInt(bits * i), 0n);
export function unpackSlots(run, slots, bits) {
  const r = BigInt(run), v = Array.from({ length: slots }, (_, i) => Number(r >> BigInt(bits * i) & ((1n << BigInt(bits)) - 1n)));
  return r >> BigInt(bits * slots) ? null : v;                              // null: more run than the slots hold
}
// the same deal always gives the same computer run, on every device
export const seeded = (g) => { let s = (Number(BigInt(g) % 4294967291n) ^ 0x9e3779b9) >>> 0 || 1; return (n) => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; }; };
