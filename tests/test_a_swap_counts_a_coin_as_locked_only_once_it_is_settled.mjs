// Property: nobody locks NADO or shows a swap's secret against a coin the other chain can still take back.
// 2026-12-31: the page read a payment at the tip of its chain and called it locked. A payment replaced a block later had by
// then already bought the NADO lock or the secret. The Bitcoin claim also capped its fee at 2 %, too little for a small coin,
// and its open question for an address held up every other swap.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(process.env.DEX_JS || join(root, "static", "dex.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error("slice " + a); return js.slice(i, j); };
const fill = (en, v) => en.replace(/\{(\w+)\}/g, (_, k) => (v && k in v ? v[k] : "{" + k + "}"));
const LT = (k, en, v) => fill(en, v), OTC_ASK = 1, OTC_BID = 2;
const consts = cut("const SETTLED =", "\n/** Why a claim") + "\n" + cut("const SETTLE_MIN =", "\n/** ") + "\n";
const later = String(Math.floor(Date.now() / 1000) + 2 * 86400);
const od = { o: 7, kind: OTC_BID, st: 2, maker: "buyer", taker: "seller", wamt: "0.0006", expf: later, hsha: "ab".repeat(32), hid: "", namtRaw: 10000000000n, parent: 0, fillh: 90 };

// ---- reading the coin on its own chain
const read = async (chain, net) => {
  const env = {
    LT, OTC_ASK, OTC_BID, od, esc: (x) => String(x), coinOf: () => chain.toUpperCase(), chainOf: () => chain, dapp: { me: "seller" },
    $: () => null, explorerOf: () => "x", btcInfo: () => ({ addr: "addr" }), btcFoundSecret: async () => null, short: (x) => x, netOf: () => ({ rpc: "rpc", htlc: "0xh", label: "n" }),
    tokAddrOf: () => null, ethHtlcFor: () => "0xh", htlcAbi: { locks: () => "0x", lockKey: () => "0xk" }, htlcErc20Abi: {}, ethAmount: () => 600n, ethDeadline: () => Number(later),
    lockKeyEth: () => "0xk", ethKeyOf: () => "0xk", ethBlockNumber: net.tip, fetch: net.fetch, secretIsPublic: async () => false,
  };
  // names the reader uses that this test has no opinion on answer with something harmless
  const box = new Proxy(env, { has: (t, k) => typeof k === "string" && !(k in globalThis && !(k in t)), get: (t, k) => (k === Symbol.unscopables ? undefined : k in t ? t[k] : () => 600n) });
  const src = consts + cut("async function foreignLockState(", "\nasync function ethRevealed");
  return (await new Function("box", "with (box) {" + src + "; return foreignLockState(od); }")(box)).state;
};
const btcNet = (block, tip) => ({ fetch: async (u) => {
  const u1 = { value: 60000, status: { confirmed: !!block, block_height: block || undefined } };
  const body = /tip\/height/.test(u) ? tip : /utxo/.test(u) ? [u1] : { chain_stats: { funded_txo_sum: 60000, spent_txo_sum: 0 }, mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0 } };
  if (body === null) throw new Error("down");
  return { ok: true, json: async () => body, text: async () => String(body) };
} });
ok(await read("btc", btcNet(0, 100)) === "pending", "bitcoin: a payment no block holds yet is on its way");
ok(await read("btc", btcNet(100, 100)) === "pending", "bitcoin: one confirmation is still on its way");
ok(await read("btc", btcNet(99, 100)) === "funded", "bitcoin: two confirmations count as locked");
ok(await read("btc", btcNet(99, null)) !== "funded", "bitcoin: a depth nobody could read never counts as locked");

const word = (n) => n.toString(16).padStart(64, "0");
const ethNet = (tip, atTip, deep) => ({ tip: async () => { if (!tip) throw new Error("down"); return tip; }, fetch: async (u, q) => {
  const at = JSON.parse(q.body).params[1], v = at === "latest" ? atTip : deep;
  return { json: async () => (v === null ? { error: { message: "down" } } : { result: "0x" + [0n, 0n, v, v].map(word).join("") }) };
} });
const RICH = 10n ** 30n;
ok(await read("eth", ethNet(1000, RICH, RICH)) === "funded", "ethereum: held now and twelve blocks ago counts as locked");
ok(await read("eth", ethNet(1000, RICH, 0n)) === "pending", "ethereum: only at the tip is still on its way");
ok(await read("eth", ethNet(1000, RICH, null)) === "pending" && await read("eth", ethNet(0, RICH, RICH)) === "pending", "ethereum: a depth nobody could read never counts as locked");
ok(await read("eth", ethNet(1000, null, null)) === "error", "ethereum: no answer at all stays an error");

// ---- what the page then offers
const plan = (me, chain, o, S) => {
  const env = { dapp: { me, cursor: 100 }, OTC_ASK, OTC_BID, LT, coinOf: () => chain.toUpperCase(), chainOf: () => chain, rawToNado: (r) => String(Number(r) / 1e10),
    otcLeft: () => 500, blocksToTime: (n) => n + " blocks", otcArmed: () => true, otcOrders: () => [], otcPartFair: () => true };
  return new Function(...Object.keys(env), cut("const utcMinute", "const STEPS") + "return swapPlan;")(...Object.values(env))(o, { at: Date.now(), nado: "none", secret: null, ...S });
};
const ask = { ...od, kind: OTC_ASK, maker: "seller", taker: "buyer" };
for (const chain of ["btc", "eth"]) {
  let r = plan("seller", chain, od, { foreign: "pending" });
  ok(!r.act && /confirming/.test(r.wait || ""), `${chain}: the taker of a buy order waits, and is told why, before locking NADO`);
  r = plan("seller", chain, od, { foreign: "funded" });
  ok(r.act === "nadolock", `${chain}: once settled, locking NADO is the next step`);
  r = plan("seller", chain, { ...ask, hid: "h1" }, { nado: "open", foreign: "pending", secret: "ab".repeat(32) });
  ok(!r.act && /confirming/.test(r.wait || ""), `${chain}: the seller of NADO does not show the secret for a coin still settling`);
  r = plan("buyer", chain, { ...od, expf: String(Math.floor(Date.now() / 1000) - 60) }, { foreign: "pending" });
  ok(/refund$/.test(r.act || ""), `${chain}: after the deadline the payer can reclaim even when the depth could not be read`);
}
let r = plan("seller", "btc", { ...od, st: 3, hid: "h1" }, { nado: "claimed", foreign: "funded", secret: "ab".repeat(32) });
ok(r.act === "btcclaim" && !r.auto, "a bitcoin claim is a button, so its question never holds up another swap");
r = plan("seller", "eth", { ...od, st: 3, hid: "h1" }, { nado: "claimed", foreign: "funded", secret: "ab".repeat(32) });
ok(r.act === "ethclaim" && r.auto, "an ethereum claim still goes on its own");

// ---- the claim itself
const early = (pub, state) => new Function("LT", "secretIsPublic", "foreignLockState", "return " + cut("async function claimTooEarly", "\n/** The FOREIGN"))(LT, async () => pub, async () => ({ state }))({});
ok(await early(false, "pending") && await early(false, "error"), "a private secret waits for a settled coin");
ok(!await early(false, "funded") && !await early(true, "pending"), "a settled coin, or a secret already public, is claimed at once");
ok((js.match(/await claimTooEarly\(od\)/g) || []).length === 4, "every claim asks: bitcoin, both ethereum ways, solana");
const flow = cut("async function btcSpendFlow(", "\nasync function btcFoundSecret");
const m = flow.match(/const want = [^;]*?;/)[0];
const fee = (feeRate, value) => new Function("feeRate", "utxo", m + "return feeSat;")(feeRate, { value });
ok(fee(20, 60000) === 3200, "a small coin pays the fee the network asks for");
ok(fee(500, 60000) === 15000 && fee(5000, 1e9) === 200000, "never more than a quarter of the coin, nor more than 200000 sat");
ok(/if \(!feeRate && mode === "claim"\) return/.test(flow), "a claim never goes out on a guessed fee");
ok(/warn: feeNote/.test(flow), "a high or low fee is said before anything is signed");
ok(/theirs !== "funded"/.test(cut("  if (what === \"nadolock\") {", "one lock per order")), "locking NADO on a buy order reads the coin once more");
console.log(fails ? `${fails} FAILED` : "ALL PASS"); process.exit(fails ? 1 : 0);
