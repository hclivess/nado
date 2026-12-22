// Driven by tests/test_sixfold_page_and_contract_score_every_run_alike.py: vectors from execnode/games/sixfold.py on stdin.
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
const R = await import(new URL("../static/sixfoldrules.js", import.meta.url).href);
const { algHashn } = await import(new URL("../static/nadodapp.js", import.meta.url).href);

const v = JSON.parse(readFileSync(0, "utf8")), out = [];
const ck = (name, ok, d) => { out.push([name, !!ok, d === undefined ? "" : String(d)]); };
ck("the page's tag and run size are the contract's", R.TAG === BigInt(v.tag) && R.RUN_BITS === v.run_bits && R.THROWS === v.throws);
ck("the page deals the contract's dice", v.deals.every(([g, d]) => JSON.stringify(R.deal(g)) === JSON.stringify(d)));
let bad = v.runs.find(([g, r, s]) => R.score(g, BigInt(r)) !== s);
ck(`the page gives ${v.runs.length} runs the contract's score or its refusal`, !bad, bad && bad + " page says " + R.score(bad[0], BigInt(bad[1])));
ck("a run survives the sheet: read into a plan and back, same run, same total",
  v.runs.every(([g, r, s]) => { if (s === null) return true; const e = R.evaluate(g, R.planOf(BigInt(r))); return e.total === s && R.score(g, e.run) === s; }));
ck("the seal is the contract's hash", v.seals.every(([g, x, c]) => algHashn([R.TAG, g, BigInt(x)]) === BigInt(c)));
// a plan edited in any order: random taps, then what the sheet offers to seal is what it says it scores
let rnd = 7; const next = (n) => { rnd ^= rnd << 13; rnd ^= rnd >>> 17; rnd ^= rnd << 5; return (rnd >>> 0) % n; };
let sealed = 0, wrong = 0;
for (let t = 0; t < 3000; t++) {
  const g = 1 + next(500), p = R.emptyPlan();
  for (let i = 0; i < R.THROWS; i++) { const o = R.deal(g)[i]; for (let j = 0; j < 6; j++) if ((o[j] === 1 || o[j] === 5) && next(3) || !next(40)) p.m[i] |= 1 << j; p.b[i] = next(3) ? 0 : 1; }
  const e = R.evaluate(g, p);
  if (e.run != null) { sealed++; if (R.score(g, e.run) !== e.total) wrong++; }
}
ck("whatever the player taps, a run the sheet offers scores what the sheet says", sealed > 500 && !wrong, sealed + " runs, " + wrong + " wrong");
const bests = v.deals.map(([g]) => [g, R.best(g)]);
ck("the best run is legal and scores what the page claims", bests.every(([g, b]) => R.score(g, b.run) === b.score));
ck("no tested run beats the best run", v.runs.every(([g, r, s]) => s === null || s <= R.best(g).score));
process.stdout.write(JSON.stringify({ out, bests: bests.map(([g, b]) => [g, String(b.run), b.score]) }), () => process.exit(0));   // nadodapp.js keeps timers alive: leave explicitly
