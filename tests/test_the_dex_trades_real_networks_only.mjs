/* THE DEX TRADES REAL NETWORKS ONLY (the operator, 2026-12-24: "completely remove all testnets from the dex").
 *
 * Every order on the page locks real NADO, so a test coin on the other side is a real loss with a play-money face. No
 * test network is in the page's table, its token list, its switch, its URL or its words — and an order that names a
 * network the page does not know (a contract takes any string) neither lists as a market nor breaks the page.
 */
import { readFileSync } from "node:fs";
const root = new URL("../", import.meta.url), read = (p) => readFileSync(new URL(p, root), "utf8");
let bad = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };
const js = read("static/dex.js"), html = read("static/dex.html");
const TEST = /testnet|devnet|sepolia|holesky|signet|regtest/i;

const nets = new Function(js.slice(js.indexOf("const NETS = {"), js.indexOf("\n};", js.indexOf("const NETS = {")) + 3) + "\nreturn NETS;")();
ok(Object.keys(nets).sort().join() === "btc,eth,sol", "the networks are Bitcoin, Ethereum and Solana: " + Object.keys(nets));
ok(!TEST.test(JSON.stringify(nets)), "none of them points at a test network's RPC or explorer");
const seed = js.slice(js.indexOf("const SEED_TOKENS"), js.indexOf("const tokensAll"));
const seeded = [...seed.matchAll(/^  (\w+): \{/gm)].map((m) => m[1]);
ok(seeded.length > 0 && seeded.every((k) => nets[k]), "tokens are seeded only for networks in the table: " + seeded);

const code = (s) => s.replace(/^\s*\/\/.*$/gm, "").replace(/([;,{}])\s*\/\/ .*$/gm, "$1");
ok(!TEST.test(code(js)) && !TEST.test(html), "no test network is left in the page's code or markup");
ok(!/envSeg|data-env|xEnv/.test(js + html) && !/get\("net"\)/.test(js), "there is no Mainnet / Testnet switch, on the page or in its address");

const strings = JSON.parse(read("static/i18n_games/dex.json"));
const TESTWORD = /testnet|тестнет|测试网|テストネット|테스트넷|टेस्टनेट|شبكة الاختبار|devnet|sepolia/i;
const said = Object.entries(strings).flatMap(([l, d]) => Object.entries(d).filter(([, v]) => TESTWORD.test(v)).map(([k]) => l + ":" + k));
ok(Object.keys(strings).length === 17 && !said.length, "no language's DEX text sends anyone to a testnet " + said.join(" "));

// an order on a network the page does not know
const cut = (a, b) => js.slice(js.indexOf(a), js.indexOf(b, js.indexOf(a)));
const lib = new Function("NETS", "otcOrders", "SEED", `const LT=(k,d)=>d, tokensFor=(n)=>Object.assign({},SEED[n]||{});
  ${cut("const netKeyOf =", "const LS_FADDR")}
  ${cut("function xMarkets(", "/** Why a market")}
  return { xMarkets, xMarket, netOf, chainOf, coinOf, explorerOf };`);
const odd = { wch: "eths|0x" + "a".repeat(40) }, p = lib(nets, () => [odd, { wch: "btct" }, { wch: "eth" }], {});
ok(p.xMarkets().map((m) => m.key).join() === "btc,eth,sol", "an order naming an unknown network opens no market");
ok(p.netOf(odd) === null && p.xMarket("btct") === null && typeof p.coinOf({ wch: "btct" }) === "string" && !!p.explorerOf(odd),
   "and reading it does not throw");
ok(!/label: "[^"]*mainnet/i.test(js), "a network goes by its name alone: with no test network, \"mainnet\" says nothing");
process.exit(bad ? 1 : 0);
