// Property: nobody is asked to pay, and no secret leaves, unless the NADO lock on the order is the one agreed: amount, secret,
// receiver and time. 2026-12-30: the page trusted "the order names a lock and it is open", and the counterparty writes that.
// The wallet reads the lock itself too, and it can read it: it used to look for the answer one level too high.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(process.env.DEX_JS || join(root, "static", "dex.js"), "utf8");
const wallet = readFileSync(process.env.WALLET_JS || join(root, "static", "interface.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const cutOf = (src) => (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error("slice " + a); return src.slice(i, j); };
const cut = cutOf(js), wcut = cutOf(wallet);
const run = async (name, f) => { try { await f(); } catch (e) { ok(false, name + ": " + String(e.message || e).slice(0, 120)); } };

const OTC_ASK = 1, OTC_BID = 2, H = "ab".repeat(32), secretHex = "cd".repeat(32), tip = 1000;
const now = Math.floor(Date.now() / 1000);
const fill = (en, v) => en.replace(/\{(\w+)\}/g, (_, k) => (v && k in v ? v[k] : "{" + k + "}"));
const order = (kind) => ({ o: 7, st: 2, kind, maker: "maker", taker: "taker", namtRaw: 100n, wamt: "0.5", hid: "h1", hsha: H, parent: 0, fillh: 990,
  expn: tip + 20000, expf: String(kind === OTC_ASK ? now + 30000 : now + 400000) });
const claimant = { [OTC_ASK]: "taker", [OTC_BID]: "maker" };
const good = (od) => ({ status: "open", amount: "100", hashlock: H, claimant: claimant[od.kind], expiry: od.expn + 5 });
const page = (me, od, lock, { foreign = "none", others = [], chain = "eth", secret = null } = {}) => {
  const alerts = [], env = {
    dapp: { me, cursor: tip }, OTC_ASK, OTC_BID, LT: (k, en, v) => fill(en, v), coinOf: () => "ETH", chainOf: () => chain, SWAP: {},
    rawToNado: String, otcLeft: (o) => o.expn - tip, blocksToTime: (n) => n + " blocks", otcArmed: () => true, otcPartFair: () => true,
    otcOrders: () => [od, ...others], alertBar: (m) => { alerts.push(m); }, htlcStatus: String, otcRec: () => ({}),
    nadoHtlc: async () => lock, ownLock: async () => null, otcKnownSecret: async () => secret, btcFoundSecret: async () => null, solFoundSecret: async () => null,
    foreignLockState: async () => ({ state: foreign, html: "", secret: null }),
  };
  const src = cut("const HEX64", ";") + ";" + "const OTC_MARGIN = 7200;" + cut("const otcTimely", "\nfunction ") + "\n"
    + cut("const nadoClaimantOf", "\nasync function nadoHtlcCheck(") + "\n" + cut("async function probeSwap(", "const STEPS")
    + "\nreturn { swapPlan, probeSwap, nadoLockReady };";
  return { ...new Function(...Object.keys(env), src)(...Object.values(env)), alerts };
};
const FAULTS = {
  "short": { amount: "99" }, "payable to somebody else": { claimant: "someone" }, "under another secret": { hashlock: "ef".repeat(32) },
  "spelled so that no secret opens it": { hashlock: H.toUpperCase() }, "ending long before the order": { expiry: tip + 900 },
};
await run("page", async () => {
  // a sell order: the taker pays the other chain after the maker's NADO lock
  const ask = order(OTC_ASK), bid = order(OTC_BID);
  for (const [chain, act] of [["eth", "ethfund"], ["sol", "solfund"], ["btc", "btcsend"]]) {
    let p = page("taker", ask, good(ask), { chain }), r = p.swapPlan(ask, await p.probeSwap(ask));
    ok(r.act === act, `${chain}: against the agreed lock the buyer is offered to pay (${r.act || r.wait || r.done})`);
    ok(await p.nadoLockReady(ask, true), `${chain}: and the check at the button passes`);
    for (const [what, f] of Object.entries(FAULTS)) {
      p = page("taker", ask, { ...good(ask), ...f }, { chain }); r = p.swapPlan(ask, await p.probeSwap(ask));
      ok(r.act !== act && !r.auto, `${chain}: a lock ${what} is never answered with a payment (${r.act || "waits"})`);
      ok(!(await p.nadoLockReady(ask, true)) && p.alerts.length === 1, "...nor at the button, which says why");
    }
  }
  // a buy order: the maker holds the secret and the NADO claim publishes it
  let p = page("maker", bid, good(bid), { foreign: "funded", secret: secretHex }), r = p.swapPlan(bid, await p.probeSwap(bid));
  ok(r.act === "nadoclaim", `the maker of a buy order claims against the agreed lock (${r.act || r.wait || r.done})`);
  for (const [what, f] of Object.entries(FAULTS)) {
    p = page("maker", bid, { ...good(bid), ...f }, { foreign: "funded", secret: secretHex }); r = p.swapPlan(bid, await p.probeSwap(bid));
    ok(r.act !== "nadoclaim", `a lock ${what} never draws the secret out (${r.act || "waits"})`);
    ok(!(await p.nadoLockReady(bid, false)), "...nor at the button");
  }
  p = page("taker", ask, null);
  ok(!(await p.nadoLockReady(ask, true)), "a lock that cannot be read is a reason to stop");
  p = page("taker", ask, good(ask), { others: [{ ...ask, o: 8 }] });
  ok(!(await p.nadoLockReady(ask, true)), "an order that shares its secret with another is not paid");
  p = page("taker", ask, { ...good(ask), status: "claimed" });
  ok(!(await p.nadoLockReady(ask, true)), "a lock already claimed is not paid for");
});
for (const a of ["ethfund", "solfund"]) ok(new RegExp(`${a}[\\s\\S]{0,400}nadoLockReady\\(od, true\\)`).test(js), `${a} reads the lock again before the wallet is asked`);
ok(/what === "btcsend"\) \{[^\n]*\n[^\n]*nadoLockReady\(od, true\)/.test(js), "so does the Bitcoin address");

// the wallet, answering a page
const askWallet = async (which, body, lock, height = tip) => {
  let sent = null, reply = null, asked = 0;
  const env = {
    call: { [which]: body }, req: { app: "dex" }, bg: false, claimSilently: false, signing: () => {}, signer: { address: "me" }, i18: (k, en) => en,
    back: (q) => { reply = q; }, uiConfirm: async () => { asked++; return true; }, rawToNado: String, nowSeconds: () => now, TX_TARGET_MARGIN: 300,
    rpcJSON: async () => ({ ok: true, status: 200, data: { htlc: lock } }), getLatestBlock: async () => ({ block_number: height }),
    _sha256hex: async (u) => createHash("sha256").update(u).digest("hex"), submitResilient: async (f) => ({ tx: await f(), res: { data: { result: true } } }),
    buildTransferTx: (s, to, a, fee, target, data) => { sent = { to, target, data }; return { txid: "t" }; },
  };
  const helper = wallet.includes("async function readSwapLock(") ? wcut("async function readSwapLock(", "\nfunction ") : "";
  const src = helper + "\nreturn (async () => {" + wcut("if (call.htlc_refund) {", "// decode {$big}") + "})();";
  await new Function(...Object.keys(env), src)(...Object.values(env));
  return { sent, reply: decodeURIComponent(reply || ""), asked };
};
await run("wallet", async () => {
  const hash = createHash("sha256").update(Buffer.from(secretHex, "hex")).digest("hex"), id = "a".repeat(64);
  const L = { status: "open", amount: "100", hashlock: hash, claimant: "me", sender: "me", expiry: tip + 5000 };
  const body = { htlc_id: id, preimage: secretHex, min_amount: "100" };
  let r = await askWallet("htlc_claim", body, L);
  ok(r.sent && r.sent.to === "htlc_claim" && /ok=1/.test(r.reply), "the wallet reads the lock from the node's real answer and claims it: " + r.reply.slice(0, 60));
  r = await askWallet("htlc_refund", { htlc_id: id }, L);
  ok(r.sent && r.sent.to === "htlc_refund", "and reclaims one: " + r.reply.slice(0, 60));
  for (const [what, lock, b] of [["holds less than agreed", { ...L, amount: "99" }, body], ["is spelled so no secret opens it", { ...L, hashlock: hash.toUpperCase() }, body],
    ["is already claimed", { ...L, status: "claimed" }, body], ["is about to expire", { ...L, expiry: tip + 20 }, body], ["names a nonsense amount", L, { ...body, min_amount: "1e3" }]]) {
    r = await askWallet("htlc_claim", b, lock);
    ok(!r.sent && !r.asked && /ok=0/.test(r.reply) && !/no such/.test(r.reply), `a lock that ${what} keeps the secret in: ${r.reply.slice(0, 70)}`);
  }
  r = await askWallet("htlc_claim", { htlc_id: id, preimage: secretHex }, { ...L, expiry: tip + 100 });
  ok(r.sent && r.sent.target < tip + 100, "a claim is aimed below the lock's end, where the chain takes it");
});
console.log(fails ? `${fails} FAILURES` : "ALL PASS — only the agreed lock is paid for, and only it draws the secret out");
process.exit(fails ? 1 : 0);
