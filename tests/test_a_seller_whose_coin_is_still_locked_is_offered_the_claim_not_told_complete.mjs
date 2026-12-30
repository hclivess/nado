// Property: whoever gave the NADO in a swap is told "complete" only when THEIR coin has been collected on its own chain.
// 2026-12-30: a seller's NADO was gone, their ETH still sat in the swap contract, and the page said "Swap complete" with no
// button, because it read "settled" plus a public secret as finished. At the deadline the ETH would have gone back to the buyer.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(process.env.DEX_JS || join(root, "static", "dex.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error("slice " + a); return js.slice(i, j); };

const OTC_ASK = 1, OTC_BID = 2;
const fill = (en, v) => en.replace(/\{(\w+)\}/g, (_, k) => (v && k in v ? v[k] : "{" + k + "}"));
const plan = (me, chain, coin, left) => {
  const env = {
    dapp: { me, cursor: 100 }, OTC_ASK, OTC_BID, LT: (k, en, v) => fill(en, v), coinOf: () => coin, chainOf: () => chain,
    rawToNado: (r) => String(Number(r) / 1e10), otcLeft: () => left, blocksToTime: (n) => n + " blocks",
    otcArmed: () => true, otcOrders: () => [], otcPartFair: () => true,
  };
  return new Function(...Object.keys(env), cut("function swapPlan(", "const STEPS") + "return swapPlan;")(...Object.values(env));
};
const now = Math.floor(Date.now() / 1000), later = String(now + 2 * 86400), past = String(now - 60);
const secret = "ab".repeat(32);
const base = { o: 7, st: 3, maker: "buyer", taker: "seller", namtRaw: 10000000000n, wamt: "0.0006", hid: "h1", expf: later, parent: 0, fillh: 90 };
const bid = { ...base, kind: OTC_BID };                                   // the taker sells the NADO
const ask = { ...base, kind: OTC_ASK, maker: "seller", taker: "buyer" };  // the maker sells the NADO
const S = (o) => ({ at: Date.now(), nado: "claimed", foreign: "funded", secret, ...o });

for (const [name, od] of [["the taker of a buy order", bid], ["the maker of a sell order", ask]]) {
  const p = plan("seller", "eth", "ETH", -1);                             // the NADO deadline is long past: it must not matter
  let r = p(od, S());
  ok(r.act === "ethclaim" && r.auto && !r.done, `${name}, settled with the ETH still locked, is offered the claim`);
  ok(/0\.0006/.test(r.label), "the button names the amount");
  ok(new RegExp(new Date(Number(later) * 1000).toISOString().slice(0, 10)).test(r.note || "") && /fee/.test(r.note || ""), "it says by when, and that the network fee is theirs to have ready");
  r = p({ ...od, st: 2 }, S());
  ok(r.act === "ethclaim", "the same before the order is marked settled");
  r = p(od, S({ foreign: "claimed" }));
  ok(/complete/i.test(r.done || "") && r.step === 6, "once their ETH is collected, it is complete");
  for (const [what, s] of [["the chain did not answer", S({ foreign: "error" })], ["nothing has been checked yet", { secret }], ["the secret has not been read yet", S({ secret: null })]]) {
    r = p(od, s);
    ok(!!r.wait && !r.done && !r.act, `${what}: it says it is checking, never complete`);
  }
  r = p(od, S({ foreign: "none" }));
  ok(!!r.done && !/complete/i.test(r.done) && !r.act, "nothing in the swap any more: said plainly, not called complete");
  r = p({ ...od, expf: past }, S());
  ok(!!r.done && !/complete/i.test(r.done) && !r.act, "after the coin's own deadline the claim is no longer offered, and it is not called complete");
}
ok(plan("seller", "btc", "BTC", -1)(bid, S()).act === "btcclaim", "a Bitcoin leg is offered the same way");
ok(plan("seller", "sol", "SOL", -1)(bid, S()).act === "solclaim", "and a Solana leg");
for (const od of [bid, ask]) ok(/complete/i.test(plan("buyer", "eth", "ETH", -1)(od, S()).done || ""), "the buyer, who has the NADO, is told complete");

// a chain that answers with an error has not said "nothing is locked"
const lock = cut("async function foreignLockState(", "\nfunction ");
ok(/if \(!r\.result\) throw/.test(lock), "an unanswered balance question is an error, not an empty lock");
ok(!/foreign: "none"/.test(js), "a swap whose coin has not been read yet starts as unread, never as nothing locked");
// the coin pays out whole, so a wallet without the fee is told before the wallet is asked to send
const leg = cut("async function ethLeg(", "\nasync function ");
ok(/eth_estimateGas/.test(leg) && /ethFeeLow/.test(leg) && /if \(bal < need\) return[\s\S]*eth_sendTransaction/.test(leg), "a claim checks the fee against the wallet's balance before sending");
ok(/plan\.note/.test(js), "the row shows the note");
console.log(fails ? `\n${fails} failed` : "\nall ok");
process.exit(fails ? 1 : 0);
