// Driven by test_the_sealed_duel_pages_and_contracts_score_every_run_alike.py: vectors from the contracts' references on stdin.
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
const { algHashn } = await import(new URL("../static/nadodapp.js", import.meta.url).href);
const V = JSON.parse(readFileSync(0, "utf8")), out = [], bests = [];
const ck = (name, ok, d) => { out.push([name, !!ok, d === undefined ? "" : String(d)]); };
for (const n of Object.keys(V)) {
  const R = await import(new URL("../static/" + n + "rules.js", import.meta.url).href), v = V[n];
  ck(n + ": the page's tag and run size are the contract's", R.TAG === BigInt(v.tag) && R.RUN_BITS === v.bits);
  const bad = v.runs.find(([g, r, s]) => R.score(g, BigInt(r)) !== s);
  ck(`${n}: the page gives ${v.runs.length} runs the contract's score or its refusal`, !bad, bad && bad + " page says " + R.score(bad[0], BigInt(bad[1])));
  ck(n + ": a run read into a plan and back is the same run at the same total",
    v.runs.every(([g, r, s]) => { if (s === null) return true; const e = R.evaluate(g, R.planOf(BigInt(r))); return e.total === s && (e.run == null || R.score(g, e.run) === s); }));
  ck(n + ": the seal is the contract's hash", v.seals.every(([g, x, c]) => algHashn([R.TAG, g, BigInt(x)]) === BigInt(c)));
  const gs = [...new Set(v.runs.map((r) => r[0]))].slice(0, 6), best = new Map(gs.map((g) => [g, R.best(g)]));
  ck(n + ": the computer's run is legal and scores what the page claims", gs.every((g) => R.score(g, best.get(g).run) === best.get(g).score));
  ck(n + ": the computer's run is the same every time", gs.slice(0, 2).every((g) => R.best(g).run === best.get(g).run));
  ck(n + ": no random run beats the computer's", v.runs.every(([g, r, s]) => s === null || !best.has(g) || s <= best.get(g).score));
  for (const [g, b] of best) bests.push([n, g, String(b.run), b.score]);
}
// A contract replaced in place keeps the old game's storage: a banker or a race start sits where the player count is now.
const { SealedDuel } = await import(new URL("../static/sealedduel.js", import.meta.url).href);
const head = (sto) => SealedDuel.prototype.gameHead.call(Object.create(SealedDuel.prototype), sto, 706884657);
ck("a record the replaced game left is no table", head({ nn: { 706884657: 1 }, pt: { 706884657: 5 } }).exists === false);
ck("a table this contract opened is one", head({ nn: { 706884657: 1 }, rv: { 706884657: 2 }, pt: { 706884657: 5 } }).exists === true);
process.stdout.write(JSON.stringify({ out, bests }), () => process.exit(0));   // nadodapp.js keeps timers alive: leave explicitly
