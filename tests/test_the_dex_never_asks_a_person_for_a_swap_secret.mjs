/*
 * The DEX never asks a person to type a swap secret, and a swap in flight shows one plain line or one button.
 * On 2026-12-20 a real buyer of the operator's cheap test orders pressed "Claim the NADO…" in the row's More section and
 * was asked to "Paste the swap secret" — a 64-character hex string they never had and never should have. The operator:
 * "why did you make it so complex", "the dex is a user interface not a robot interface". So:
 *   - the buyer's waiting line says what is happening in plain words (no "secret", "hashlock", "settle", "maker");
 *   - once the secret is public the page claims by itself (the plan's one button, automatic);
 *   - the claim and settle handlers never open a prompt for a secret: they find it on chain or say "not yet";
 *   - More keeps only the escape hatches (reclaim, tip, release, cancel, "I already locked it"), never copies of a step;
 *   - the hex secret is never printed in the row;
 *   - with a wallet extension, a refused whole-chain Ethereum log query falls back to the public RPC's chunked scan.
 * Run: node tests/test_the_dex_never_asks_a_person_for_a_swap_secret.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "static", "dex.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error("slice " + a); return js.slice(i, j); };

// 1. the plan, driven from the buyer's (ASK taker's) seat
const OTC_ASK = 1, OTC_BID = 2;
const fill = (en, v) => en.replace(/\{(\w+)\}/g, (_, k) => (v && k in v ? v[k] : "{" + k + "}"));
const env = {
  dapp: { me: "buyer", cursor: 100 }, OTC_ASK, LT: (k, en, v) => fill(en, v), coinOf: () => "ETH", chainOf: () => "eth",
  rawToNado: (r) => String(Number(r) / 1e10), otcLeft: () => 500, blocksToTime: (n) => n + " blocks",
  otcArmed: () => true, otcOrders: () => [], otcPartFair: () => true,
};
const swapPlan = new Function(...Object.keys(env), cut("function swapPlan(", "const STEPS") + "return swapPlan;")(...Object.values(env));
const ask = { o: 7, kind: OTC_ASK, st: 2, maker: "seller", taker: "buyer", namtRaw: 10000000000n, wamt: "0.0001", hid: "h1", expf: String(2e9), parent: 0, fillh: 90 };
const words = /secret|hashlock|settle|maker|taker|preimage|limb/i;
let p = swapPlan(ask, { nado: "open", foreign: "funded", secret: null });
ok(p.wait && !p.act, "the buyer waiting on the seller has nothing to press");
ok(!words.test(p.wait), `the buyer's waiting line is plain words: "${p.wait}"`);
ok(/1 NADO/.test(p.wait) && /by itself/.test(p.wait), "it says what they get and that it comes by itself");
p = swapPlan(ask, { nado: "open", foreign: "funded", secret: "ab".repeat(32) });
ok(p.act === "nadoclaim" && p.auto, "once the secret is public the one button claims, automatically");
const bid = Object.assign({}, ask, { kind: OTC_BID, maker: "seller", taker: "buyer" });
p = swapPlan(bid, { nado: "open", foreign: "funded", secret: null });
ok(p.wait && !words.test(p.wait), `a BID taker's waiting line is plain words too: "${p.wait}"`);

// 2. no prompt for a secret anywhere
ok(!/LT\("pasteSecret/.test(js), "no 'Paste the swap secret' prompt is left in the page");
const claimH = cut('if (what === "nadoclaim") {', 'if (what === "', ), settleH = cut('if (what === "settle") {', "})();");
ok(!/uiPrompt/.test(claimH) && !/uiPrompt/.test(settleH), "the claim and settle handlers never open a prompt");
ok(/swapNotYet/.test(claimH) && /swapNotYet/.test(settleH), "both say plainly that it is not time yet");

// 3. one button per swap; More is escape hatches only
const row = cut("function otcRow(", "// THE OPEN BOOK IS AN EXCHANGE'S BOOK");
const spare = (row.match(/const spare = acts\.filter\(\(a\) => \/(.*?)\/\.test\(a\)\)/) || [])[1] || "";
ok(spare && /\$\{spare\.join\(""\)\}/.test(row), "a party's More section renders only the filtered spare buttons");
for (const a of ["nadoclaim", "settle", "ethclaim", "solclaim", "btcclaim", "ethfund", "solfund", "nadolock"])
  ok(!spare.split(/[|()]/).includes(a), `More never carries a copy of the "${a}" step`);
for (const a of ["expire", "boost", "release", "nadobind", "ethrefund"]) ok(spare.includes(a), `More keeps the "${a}" escape hatch`);
ok(!/otcSecretFromLimbs\(od\.limbs\)/.test(row) && !/secretRevealed/.test(row), "the row never prints the hex secret");

// 4. a wallet extension's refused log query is not the end of the lookup
const efs = cut("async function ethFoundSecret(", "\n}\n");
ok(/ethFoundSecretRpc\(od, rpc, htlc\)/.test(efs.slice(efs.indexOf("catch"))), "after the extension's query, the public RPC's chunked scan runs");

// 5. both new lines are in every language
const tab = JSON.parse(readFileSync(join(root, "static", "i18n_games", "dex.json"), "utf8"));
for (const [lang, t] of Object.entries(tab)) {
  ok(/\{c\}/.test(t["dex.pWaitOther"] || "") && /\{a\}/.test(t["dex.pWaitOther"] || "") && /\{c\}/.test(t["dex.swapNotYet"] || ""), `${lang}: both lines present with their {c}/{a}`);
}
console.log(fails ? `\n${fails} FAIL` : "\nall ok");
process.exit(fails ? 1 : 0);
