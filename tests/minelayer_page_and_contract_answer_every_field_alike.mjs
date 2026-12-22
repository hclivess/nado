// Driven by tests/test_minelayer_page_and_contract_answer_every_field_alike.py: vectors from execnode/games/minelayer.py on stdin.
import "./protocol_hook.mjs";
import { readFileSync } from "node:fs";
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.location = { search: "", pathname: "/", hash: "", href: "http://x/", origin: "http://x" };
globalThis.history = { replaceState() {} };
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, remove() {}, setAttribute() {} }),
  body: { appendChild() {} }, documentElement: { appendChild() {} }, addEventListener() {}, querySelectorAll: () => [] };
globalThis.window = globalThis; globalThis.addEventListener = () => {};
globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
const R = await import(new URL("../static/minelayerrules.js", import.meta.url).href);
const { algHashn } = await import(new URL("../static/nadodapp.js", import.meta.url).href);

const v = JSON.parse(readFileSync(0, "utf8")), out = [];
const ck = (name, ok, d) => { out.push([name, !!ok, d === undefined ? "" : String(d)]); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
ck("the page's tag and numbers are the contract's", R.TAG === BigInt(v.tag) && same([R.SIZE, R.CELLS, R.MINES, R.TURNS, R.MAX_PICKS, R.LAST, R.SAFE, R.MINE_COST, R.MINE], v.consts));
ck("a field survives the page: cells to bits and back", v.rows.every(([c, l]) => R.layoutOf(c) === BigInt(l) && same(R.cellsOf(BigInt(l)), [...c].sort((a, b) => a - b)) && R.isField(c)));
ck(`the page counts the mines around every cell of ${v.rows.length} fields as the contract does`, v.rows.every(([, l, , t]) => same(R.truths(BigInt(l)), t)));
ck("the page answers what was asked as the contract does, and nothing else", v.rows.every(([, l, p, , a, , w]) => R.answersWord(BigInt(l), BigInt(p)) === BigInt(a)
  && R.answersWord(BigInt(l), R.picksWord([...Array(R.CELLS).keys()])) === BigInt(w)));
ck("both score the answers alike", v.rows.every(([, , , , a, s, w, sw]) => R.score(BigInt(a)) === s && R.score(BigInt(w)) === sw));
ck("the seal is the contract's hash", v.seals.every(([g, x, c]) => algHashn([R.TAG, g, BigInt(x)]) === BigInt(c)));
ck("six or eight mines, a cell twice or off the board are no field; none or eight cells are no pick",
  !R.isField([0, 1, 2, 3, 4, 5]) && !R.isField([0, 1, 2, 3, 4, 5, 6, 7]) && !R.isField([0, 0, 1, 2, 3, 4, 5]) && !R.isField([0, 1, 2, 3, 4, 5, 36]) && !R.isPick([]) && !R.isPick([0, 1, 2, 3, 4, 5, 6, 7]) && R.isPick([3]));
ck("the opener steps on odd plies and the challenger on even ones, up to the two openings", same([0, 1, 2, 7, 8, 9, 10].map(R.dueAt), [null, 0, 1, 0, 1, 0, null]));
process.stdout.write(JSON.stringify(out), () => process.exit(0));   // nadodapp.js keeps timers alive: leave explicitly
