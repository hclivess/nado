/*
 * What the DEX page may refuse on a swap's foreign side (audit 2026-12-30).
 *  - A claim close to the deadline is held back only while the secret is still private. Once it is public the claim gives
 *    nothing away, and "too late" only kept people from money that was still there.
 *  - A refund needs something in the lock, not the full agreed amount: a lock that received less is refunded by its contract.
 *  - A token's decimals are read or the step stops; 18 is never assumed.
 *  - A token off the checked list always shows its address beside the name it gives itself.
 * Run: node tests/test_a_swap_claim_and_refund_are_never_refused_while_the_money_is_there.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "dex.js"), "utf8"), eth = readFileSync(join(ROOT, "static", "ethsign.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const cut = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); return i < 0 || j < 0 ? "" : src.slice(i, j); };

const until = cut(js, "async function secretIsPublic(", "/** The swap secret from wherever");
ok(!!until, "the page asks whether the secret is public");
if (until) {
  const mk = (h) => new Function("nadoHtlc", until + "return claimUntil;")(async () => h);
  const S = "ab".repeat(32), none = { limbs: ["0", "0"] };
  ok(await mk(null)(none, 10000, 900) === 9100, "a private secret keeps the whole safety margin");
  ok(await mk({ status: "open" })(none, 10000, 900) === 9100, "an open NADO lock has published nothing");
  ok(await mk({ status: "claimed", preimage: S })(none, 10000, 900) === 9940, "claimed on NADO: the claim is offered up to the deadline");
  ok(await mk(null)({ limbs: ["0", "5"] }, 10000, 900) === 9940, "settled on the order: the same");
}
ok((js.match(/await claimUntil\(od, /g) || []).length === 4, "Bitcoin, both Ethereum ways and Solana all use that one rule");
ok(!/> (dl|t\.deadline) - 900/.test(js), "no claim keeps a margin of its own");

const refuse = (eth.match(/if \((mode === "claim" \? held < amount[^)]*)\) return/) || [])[1];
ok(!!refuse, "pageLeg judges a claim and a refund apart");
if (refuse) {
  const f = new Function("mode", "held", "amount", "return " + refuse);
  ok(f("claim", 9n, 10n) === true && f("claim", 10n, 10n) === false, "a claim never reveals against a short lock");
  ok(f("refund", 9n, 10n) === false, "a short lock is refunded");
  ok(f("refund", 0n, 10n) === true, "an empty lock has nothing to refund");
}
const meta = cut(eth, "export async function erc20Meta(", "export const toUnitsDec").replace("export ", "");
const metaOf = (dec) => new Function("rpc", "erc20Abi", "hexToBytes", "bytesToHex", meta + "return erc20Meta;")(
  async (u, m, [c]) => { if (c.data === "d") { if (dec instanceof Error) throw dec; return dec; } return "0x"; },
  { decimals: () => "d", symbol: () => "s" }, () => new Uint8Array(0), () => "")("url", "0xt").then((r) => r.decimals, () => "stopped");
ok(await metaOf("0x6") === 6, "decimals come from the token");
for (const [n, d] of [["no answer", new Error("down")], ["an empty answer", "0x"], ["null", null], ["an absurd number", "0x" + "f".repeat(64)]])
  ok(await metaOf(d) === "stopped", `${n}: the step stops, 18 is never assumed`);

const name = cut(js, "const coinOf = ", "const explorerOf = ");
const USDC = "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", FAKE = "0x1111111111111111111111111111111111112222";
const coin = (t) => new Function("tokAddrOf", "tokNorm", "SEED_TOKENS", "netKeyOf", "erc20Names", "tokensFor", "NETS", name + "return coinOf;")(
  (od) => od.t, (a) => a.toLowerCase(), { eth: { [USDC]: { sym: "USDC" } } }, () => "eth", { [FAKE]: { symbol: "USDC" } }, () => ({}), { eth: { coin: "ETH" } })({ t });
ok(coin(USDC) === "USDC" && coin("") === "ETH", "a checked token and the network's own coin go by their name");
ok(coin(FAKE) === "USDC (0x1111…2222)", "a token that only calls itself USDC shows its address");
ok(!/sym: "stETH"/.test(js), "no token whose balance changes by itself is on the list");
ok((js.match(/toISOString\(\)/g) || []).length === 1, "one place prints a deadline, and it survives an impossible date");
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
