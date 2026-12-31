/*
 * A swap never locks its NADO twice. The lock is an L1 transaction the order does not name until bind() lands, and it lands
 * exactly at its target block, up to half an hour away. Until 2026-12-24 the page dropped the txid the wallet handed back and
 * showed "Lock" again the whole time, so a second press escrowed the same NADO again.
 * Pinned: the returned txid is kept with the order; while it is on its way the page waits; on chain it is recorded on the
 * order by itself; a lock whose answer was lost is found in the mempool or on the chain; only a lock that never landed, or
 * one made for an earlier counterparty of a released order, lets the page offer it again.
 * Run: node tests/test_a_swap_never_locks_its_nado_twice.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "dex.js"), "utf8");
const sdk = readFileSync(join(ROOT, "static", "nadodapp.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const between = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i); return i < 0 || j < 0 ? "" : js.slice(i, j); };

const code = between("const nadoTo = ", "/** The swap secret from wherever it is known");
ok(!!code, "dex.js keeps the viewer's own lock");
const plan = (js.match(/  const lockNado = [\s\S]*?;\n(?=  if \(od\.st === 5\))/) || [""])[0];
const sentLine = between("function lockOnItsWay(", "const utcMinute = ");
ok(!!plan, "the plan decides about the lock in one place");
if (code && plan) {
  const T = "ab".repeat(16), H = "cd".repeat(32);
  const order = (x = {}) => Object.assign({ o: 7, kind: 1, maker: "me", taker: "you", hid: "", hsha: H, fillh: 900 }, x);
  const world = (w) => {
    const recs = {};
    const fetchFn = async (url) => {
      if (w.down) throw new TypeError("Failed to fetch");
      if (url.startsWith("/get_htlc")) return { ok: true, status: 200, json: async () => ({ htlc: w.htlc || null }) };
      if (url.startsWith("/transaction_pool")) return { ok: true, status: 200, json: async () => ({ transaction_pool: w.pool || [] }) };
      return { ok: !!w.mine, status: w.mine ? 200 : 404, json: async () => ({ transactions: w.mine }) };
    };
    const api = new Function("fetch", "base", "dapp", "otcRec", "otcSaveRec", "OTC_ASK", "LT", "nado",
      code + sentLine + `\nconst planOf = (od, S) => { const P = (o) => Object.assign({ step: 0 }, o);\n${plan}\nreturn lockNado(2); };\nreturn { ownLock, findOwnLock, keptLock, otcKeepLock, planOf };`)(
      fetchFn, () => "", w.dapp, (o) => recs[o] || {}, (o, p) => { recs[o] = Object.assign(recs[o] || {}, p); }, 1, (k, d, v) => d.replace(/\{(\w)\}/g, (_, x) => v[x]), "5 NADO");
    api.state = async (od) => { const h = await api.ownLock(od); return api.planOf(od, { own: h ? h.status : "" }); };
    return api;
  };
  const w = { dapp: { me: "me", cursor: 1000 } }, a = world(w), od = order();
  ok((await a.state(od)).act === "nadolock", "no lock yet: Lock is offered");
  a.otcKeepLock(7, T, "you");
  let p = await a.state(od);
  ok(!p.act && !!p.wait, "locked, not on chain yet: the page waits and offers nothing");
  w.dapp.cursor = 1300;
  ok(!(await a.state(od)).act, "300 blocks later it still waits: the lock may land in the last of them");
  w.down = true; w.dapp.cursor = 2000;
  ok(!(await a.state(od)).act, "the chain cannot be asked: it waits, never offers a second lock");
  w.down = false; w.dapp.cursor = 1301; w.htlc = { status: "open" };
  p = await a.state(od);
  ok(p.act === "nadobind" && p.auto === true, "on chain: recorded on the order by itself");
  ok(!!a.keptLock(od) && !a.keptLock(order({ taker: "third" })), "a lock made for an earlier taker does not stand for the next one");
  w.htlc = null; w.dapp.cursor = 1361;
  ok((await a.state(od)).act === "nadolock", "past its last block and not on chain: Lock is offered again");

  const lock = { recipient: "htlc_lock", sender: "me", txid: T, data: { claimant: "you", hashlock: H.toUpperCase() } };
  for (const [name, x, want] of [["in the mempool", { pool: [lock] }, true], ["on the chain", { mine: [lock] }, true], ["nowhere", {}, false],
    ["for another order", { mine: [{ ...lock, data: { claimant: "you", hashlock: "00" } }] }, false], ["unknown, no answer", { down: true }, null]]) {
    const b = world({ dapp: { me: "me", cursor: 1000 }, ...x });
    ok((await b.findOwnLock(order())) === want && !!b.keptLock(order()) === (want === true), `a lock whose answer was lost, ${name}: ${want}`);
  }
}
if (code && plan) {
  // the lookup nobody has to press for (report 2026-12-30: half an hour of silence read as a lost payment)
  const lock = { recipient: "htlc_lock", sender: "me", txid: "ab".repeat(16), max_block: 1250, data: { claimant: "you", hashlock: "cd".repeat(32) } };
  const od = { o: 7, kind: 1, maker: "me", taker: "you", hid: "", hsha: "cd".repeat(32), fillh: 900 };
  const mk = (w) => new Function("fetch", "base", "dapp", "otcRec", "otcSaveRec", "OTC_ASK", "LT", code + sentLine + "return { lookForOwnLock, keptLock, lockOnItsWay, otcKeepLock };")(
    async (u) => { w.asked++; if (w.down) throw new TypeError("down"); return { ok: true, status: 200, json: async () => ({ transaction_pool: w.pool, transactions: [] }) }; },
    () => "", { me: "me", cursor: 1000 }, (o) => w.recs[o] || {}, (o, p) => { w.recs[o] = Object.assign(w.recs[o] || {}, p); }, 1,
    (k, d, v) => d.replace(/\{(\w)\}/g, (_, x) => v[x]));
  let w = { asked: 0, recs: {}, pool: [lock] }, a = mk(w);
  await a.lookForOwnLock(od);
  ok(!!a.keptLock(od), "a lock made in another browser is found with no button pressed");
  ok(a.lockOnItsWay(od, "5 NADO") === "Your 5 NADO lock is on its way: it lands in block 1250, in about 25 min", "and the page says which block takes it and when");
  const n = w.asked; await a.lookForOwnLock(od);
  ok(w.asked === n, "an answered question is not asked again");
  w = { asked: 0, recs: {}, pool: [lock] }; a = mk(w);
  a.otcKeepLock(7, lock.txid, "you");
  ok(/on its way into a block/.test(a.lockOnItsWay(od, "5 NADO")), "a lock just handed back has no block yet, and says so");
  await a.lookForOwnLock(od);
  ok(/block 1250/.test(a.lockOnItsWay(od, "5 NADO")), "its block is looked up");
}
const act = between('if (what === "nadolock") {', 'if (what === "nadorefund") {');
ok(act.indexOf("findOwnLock(od)") > 0 && act.indexOf("findOwnLock(od)") < act.indexOf("dapp.htlcLock("), "the Lock press looks for an earlier lock before it asks the wallet");
ok(/if \(known === null\) return/.test(act), "and stops when it could not look");
ok(/phase: "htlc_lock", to \}/.test(act) && /otcKeepLock\(pend\.otc, txid, pend\.to\)/.test(js), "the txid the wallet hands back is kept with the order");
ok(/phase: "bind" \}/.test(js), "the record step names itself, so a declined one is offered again");
ok((js.match(/act: "nadolock"/g) || []).length === 1, "no other place in the plan offers the lock");
ok(/_onReturn\(pend, ok, err, err2, txid\)/.test(sdk) && /txid: p\.get\("txid"\)/.test(sdk) && /p\.delete\("txid"\)/.test(sdk) && /d\.txid \? String\(d\.txid\)/.test(sdk), "both ways back from the wallet hand the page the txid");
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
