/*
 * A pool swap's coins stay offered until the chain says they were collected. A swap is an order in its block's batch; its
 * coins are collected by a second call. Until 2026-12-30 the page wrote "claimed" before the wallet had signed and never
 * took it back, read a busy node as "no such order", gave up after 60 blocks although the wallet signs for 300, and hid
 * every order older than 400 blocks — each of which left a person's coins in the contract with nothing on the page.
 * Pinned: every one of those, for pool swaps and launchpad orders alike.
 * Run: node tests/test_a_pool_swaps_coins_stay_offered_until_the_chain_says_they_were_collected.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const js = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "static", "dex.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const from = js.indexOf('const LS_SW = "nado_dex_swaps"'), to = js.indexOf("// ================= LAUNCHPAD");
ok(from > 0 && to > from, "dex.js tracks the viewer's orders in one place");
const code = js.slice(from, to);
const answered = /orderAnswered\(pend, ok\)/.test(js.slice(js.indexOf("dapp.onReturn(")));
ok(answered, "the wallet's answer reaches the order it belongs to");

function world() {
  const w = { store: {}, chain: {}, busy: false, calls: [], box: { innerHTML: "", querySelectorAll: () => [] }, now: 1e6 };
  const dapp = { me: "me", cursor: 1000, ns: "default", call: (...a) => w.calls.push(a) };
  const fetchFn = async (url) => {
    const oid = JSON.parse(decodeURIComponent(url.split("args=")[1]))[0];
    return { json: async () => (w.busy ? { result: null, error: "busy" } : { result: String(w.chain[oid] || 0) }) };
  };
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const api = new Function("fetch", "base", "dapp", "CID", "lpRead", "lpWrite", "LT", "$", "lastSto", "tokSym", "fromUnits", "tokFromUnits", "esc", "Date", "LS_LPO",
    code + "\nreturn { swapClaims, renderSwPending, orderAnswered: typeof orderAnswered === 'function' ? orderAnswered : () => {} };")(
    fetchFn, () => "", dapp, "c", (k, d) => (w.store[k] ? clone(w.store[k]) : d), (k, v) => { w.store[k] = clone(v); },
    (k, d) => d, () => w.box, {}, () => "TOK", String, String, String, { now: () => w.now }, "lpo");
  w.dapp = dapp; w.api = api;
  w.put = (key, o) => { (w.store[key] = w.store[key] || []).push(Object.assign({ pid: 1, side: 1, units: "5", asset: "9", me: "me" }, o)); };
  w.tick = async (cursor) => { dapp.cursor = cursor; w.now += 120000; await api.swapClaims(); };
  w.get = (key, oid) => (w.store[key] || []).find((o) => o.oid === oid);
  w.html = () => w.box.innerHTML;
  return w;
}
const SW = "nado_dex_swaps", button = (w, oid) => w.html().includes(`data-swc="${oid}"`);

{ const w = world(); w.put(SW, { oid: 7, at: 1000 }); w.chain[7] = 1001;
  await w.tick(1001); ok(w.calls.length === 0, "nothing is claimed while the batch is still open");
  await w.tick(1002); ok(w.calls.length === 1 && w.calls[0][0] === "claim", "the first claim is asked for by itself");
  ok(!button(w, 7), "no second button while the wallet is being asked");
  w.api.orderAnswered({ phase: "swclaim", id: 7 }, false); await w.tick(1003);
  ok(button(w, 7), "a declined claim is offered again at once");
  ok(w.calls.length === 1, "and the wallet is not opened again by itself");
  await w.tick(9000); ok(button(w, 7), "coins that were never collected stay on the page, however old");
  delete w.chain[7]; await w.tick(9001); ok(!button(w, 7) && (!w.get(SW, 7) || w.get(SW, 7).done), "collected, once the chain no longer holds the order"); }

{ const w = world(); w.put(SW, { oid: 7, at: 1000 }); w.chain[7] = 1001;
  await w.tick(1002); await w.tick(1040); ok(button(w, 7), "a claim whose answer never came is offered again"); }

{ const w = world(); w.put(SW, { oid: 8, at: 1000 }); w.chain[8] = 1001; await w.tick(1001);
  w.busy = true; await w.tick(1500);
  const o = w.get(SW, 8); ok(o && !o.done && !o.refused, "a busy node's answer changes nothing"); }

{ const w = world(); w.put(SW, { oid: 9, at: 1000 });
  await w.tick(1200); ok(!w.get(SW, 9).refused, "an order can still land 200 blocks later, so it is not called refused");
  await w.tick(1330); ok(w.get(SW, 9).refused, "it is once its last possible block has passed");
  w.chain[9] = 1329; await w.tick(1335); ok(w.get(SW, 9) && !w.get(SW, 9).done && w.calls.length === 1, "one that landed after all comes back and is collected"); }

{ const w = world(); w.put(SW, { oid: 5, at: 1000, claimed: true, done: true, refused: true }); w.chain[5] = 1001;
  await w.tick(1500); ok(button(w, 5), "an order an earlier page closed too soon comes back"); }

{ const w = world(); w.put("lpo", { oid: 6, at: 1000 }); w.chain[6] = 1001; await w.tick(1002);
  ok(!w.get("lpo", 6).done, "a launchpad order is open while the chain holds it");
  delete w.chain[6]; await w.tick(1003); ok(w.get("lpo", 6).done, "and done when it no longer does");
  const claim = js.slice(js.indexOf("function lpClaim("), js.indexOf("// ---- create: three steps"));
  ok(!/done = true/.test(claim), "pressing Claim on the launchpad is not collecting"); }

// ---- another device, or a cleared browser: the contract knows whose an order or a position is (findMine)
{ const a = js.indexOf("let mineAt = 0"), b = js.indexOf('const LS_SW = "nado_dex_swaps"');
  ok(a > 0 && b > a && /await findMine\(\);/.test(js.slice(b)), "the page asks the chain what is yours whenever it refreshes");
  const device = async (answer, store = {}) => {
    const dapp = { me: "me", ns: "default" }, clone = (v) => JSON.parse(JSON.stringify(v));
    const find = new Function("fetch", "base", "dapp", "CID", "lpRead", "lpWrite", "LS_SW", "LS_LPO", "LS_POS", js.slice(a, b) + "\nreturn findMine;")(
      async () => { if (!answer) throw new Error("offline"); return { ok: !answer.error, json: async () => answer }; }, () => "", dapp, "c",
      (k, d) => (store[k] ? clone(store[k]) : d), (k, v) => { store[k] = clone(v); }, SW, "lpo", "pos");
    await find(); return store;
  };
  const order = { id: 7, pool: 1, side: "buy", amount_units: 5, batch_block: 1001, claimable: true, asset: "9", curve: false };
  const there = { orders: [order, { ...order, id: 8, side: "sell", curve: true }], positions: [{ id: 44, pool: 1, shares: 3 }, { id: 45, pool: 1, shares: 9 }] };
  const fresh = await device(there);
  ok(fresh[SW].length === 1 && fresh[SW][0].oid === 7 && fresh.lpo.length === 1 && fresh.lpo[0].side === 2, "an empty browser gets the pool swap and the launch order, each in its place");
  ok(fresh.pos["1:me"] === 45, "and its liquidity position, the larger of two");
  const w = world(); w.store = fresh; w.chain[7] = 1001; await w.tick(5000);
  ok(button(w, 7) && w.calls.length === 0, "the coins are offered with a button, and the wallet is not opened by itself");
  const kept = await device(there, { [SW]: [{ oid: 7, done: true, me: "me" }], pos: { 1: 44 } });
  ok(kept[SW].length === 1 && kept[SW][0].done && kept.pos["1:me"] === undefined, "what this browser already knows is left as it is");
  for (const bad of [null, { error: "busy" }]) {
    const s = await device(bad, { pos: { 1: 5 } });
    ok(!s[SW] && !s.lpo && s.pos[1] === 5, "a node that does not answer changes nothing"); }
  const none = await device({ orders: [], positions: [] }, { pos: { 1: 5 } });
  ok(none.pos[1] === 5, "nothing on the chain yet: this browser's number for the next deposit stays"); }

{ const w = world(); w.put(SW, { oid: 3, at: 1000 }); w.api.orderAnswered({ id: 3, poolId: 1 }, false); await w.tick(1001);
  ok(!w.html().includes("landing"), "an order the wallet did not send is not shown as landing"); }

console.log(fails ? `${fails} failed` : "RESULT: PASS");
process.exit(fails ? 1 : 0);
