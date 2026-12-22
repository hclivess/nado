// minelayerrules.js — the rules of Minelayer (#249), the same ones execnode/games/minelayer.py runs. A field is 36 bits,
// cell i = row*6+col. Picks and answers are 36 nibbles: a pick 0/1; an answer 0 = not asked, 1..9 = a safe cell with that
// many minus one mines around it, 10 = a mine. INVARIANT: the contract opens a field only when every answer it gave is
// the one answersWord() computes from the sealed layout, so nothing on the page may send an answer from anywhere else.
export const TAG = BigInt("0x" + [..."nado.minelayer.1"].map((c) => c.charCodeAt(0).toString(16)).join(""));
export const SIZE = 6, CELLS = 36, MINES = 7, TURNS = 4, MAX_PICKS = 7, LAST = 2 * TURNS, SAFE = 1, MINE_COST = 4, MINE = 10;

export const nib = (word, i) => Number((word >> BigInt(4 * i)) & 15n);
export const layoutOf = (cells) => cells.reduce((w, i) => w | (1n << BigInt(i)), 0n);
export const cellsOf = (layout) => [...Array(CELLS).keys()].filter((i) => (layout >> BigInt(i)) & 1n);
export const picksWord = (cells) => cells.reduce((w, i) => w | (1n << BigInt(4 * i)), 0n);
export const isField = (cells) => cells.length === MINES && new Set(cells).size === MINES && cells.every((i) => i >= 0 && i < CELLS);
export const isPick = (cells) => cells.length >= 1 && cells.length <= MAX_PICKS;

export function truths(layout) {
  const on = new Set(cellsOf(layout));
  return [...Array(CELLS).keys()].map((i) => {
    if (on.has(i)) return MINE;
    const r = Math.floor(i / SIZE), c = i % SIZE;
    let n = 1;
    for (let y = Math.max(0, r - 1); y <= Math.min(SIZE - 1, r + 1); y++)
      for (let x = Math.max(0, c - 1); x <= Math.min(SIZE - 1, c + 1); x++) if (on.has(y * SIZE + x)) n++;
    return n;
  });
}
export const answersWord = (layout, picks) => truths(layout).reduce((w, t, i) => nib(picks, i) ? w | (BigInt(t) << BigInt(4 * i)) : w, 0n);
export function score(answers) {
  let s = 0;
  for (let i = 0; i < CELLS; i++) { const a = nib(answers, i); if (a) s += a === MINE ? -MINE_COST : SAFE; }
  return s;
}
// whose step it is at half-move count mc: 0 the opener, 1 the challenger, null when nothing is due
export const dueAt = (mc) => mc < 1 || mc > LAST + 1 ? null : mc % 2 ? 0 : 1;
