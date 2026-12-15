// An order taken in parts settles each part on Ethereum under its own secret (#236), against a real EVM (a private
// anvil) and the real HtlcEth bytecode, with the page's own code: dex.js otcPartF states each part's ETH amount and
// ethsign.js pageLeg locks and claims it. The VM half (fill_part / arm / bind / settle) is
// tests/test_an_order_fills_in_parts_each_under_its_own_secret.py. Pinned here:
//   - two parts of one 50 NADO ask (10 + 40) lock exactly what the page states for each, and the two parts' amounts add up
//     to the whole order's price to the wei;
//   - claiming part 1 reveals ONLY part 1's secret: that secret claims nothing of part 2's lock, which stays whole and is
//     claimed by its own secret;
//   - a part whose price does not divide rounds UP for an ask, so the maker of an order taken in three parts receives at
//     least the posted price — never a wei under it;
//   - a part's lock that is not claimed returns, after its deadline, to the taker who made it.
// Run: node tests/test_an_order_taken_in_parts_settles_each_part_on_ethereum_under_its_own_secret.mjs   (starts its own anvil; SKIPs without one)
import { readFileSync, existsSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { spawn } from "child_process";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, "..", "static", "ethsign.js"));
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? "  ok   " : "  FAIL ") + m); };

// the page's own part arithmetic, as dex.js runs it
const js = readFileSync(join(HERE, "..", "static", "dex.js"), "utf8");
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i); if (i < 0 || j < 0) throw new Error("slice " + a); return js.slice(i, j); };
const OTC_ASK = 1, R = 10000000000n;
const P = new Function("OTC_ASK", "toUnitsDec", "fromUnitsDec", "tokAddrOf", "erc20Names", cut("const PART_MIN = ", "// ---- the ETHEREUM leg")
  + "return { otcPartF, otcPartFair, otcPartSize };")(OTC_ASK, E.toUnitsDec, E.fromUnitsDec, () => null, {});
const wei = (s) => E.toUnitsDec(s, 18);

const ANVIL = process.env.ANVIL || "/root/tools/anvil";
let URL_ = process.env.RPC || "";
if (!URL_) {
  if (!existsSync(ANVIL)) { console.log(`SKIP  no anvil at ${ANVIL} and no RPC given — this test needs an EVM`); process.exit(0); }
  const port = 20000 + ((process.pid * 11) % 20000);
  const an = spawn(ANVIL, ["--port", String(port), "--silent"], { stdio: "ignore" });
  process.on("exit", () => { try { an.kill(); } catch (e) {} });
  URL_ = `http://127.0.0.1:${port}`;
  let up = false;
  for (let i = 0; i < 100 && !up; i++) { try { up = (await fetch(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) })).ok; } catch (e) { await new Promise((z) => setTimeout(z, 100)); } }
  if (!up) { console.log("FAIL  the private anvil did not come up"); process.exit(1); }
}
const K0 = "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";   // anvil's well-known dev account
const send = async (to, w) => E.waitReceipt(URL_, await E.sendTx(URL_, { privHex: K0, to, valueWei: w, gasLimit: 21000n }));
const bal = (a) => E.ethBalance(URL_, a);
const now = async () => Number(BigInt((await E.rpc(URL_, "eth_getBlockByNumber", ["latest", false])).timestamp));
const warp = async (s) => { await E.rpc(URL_, "evm_increaseTime", [s]); await E.rpc(URL_, "evm_mine", []); };
const sha = async (hex) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(hex.match(/../g).map((x) => parseInt(x, 16))))), (x) => x.toString(16).padStart(2, "0")).join("");
const rnd = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => x.toString(16).padStart(2, "0")).join("");
const HTLC = (await E.deployHtlc(URL_, K0, "0x" + readFileSync(join(HERE, "..", "scripts", "HtlcEth.bin"), "utf8").trim())).address;

// one part, end to end on the EVM: the maker armed it with a fresh secret; the taker's page locks the stated amount under it
async function lockPart(order, nRaw, deadline) {
  const part = { kind: OTC_ASK, namtRaw: nRaw, wamt: P.otcPartF(order, nRaw) };
  const s = rnd(), H = await sha(s), amount = wei(part.wamt), F = E.ethKeypair();
  const terms = { url: URL_, htlc: HTLC, claimant: maker, refundee: taker, H, deadline, amount };
  await send(F.addr, (await E.pageLeg({ ...terms, privHex: F.k, mode: "fund" })).need.eth);
  const r = await E.pageLeg({ ...terms, privHex: F.k, mode: "fund" });
  await E.waitReceipt(URL_, r.txid);
  return { part, s, H, amount, terms, F, key: r.key };
}
async function claim(p, secret) {
  const C = E.ethKeypair(), t = { ...p.terms, privHex: C.k, mode: "claim", secret };
  const g = await E.pageLeg(t);
  if (g.need) await send(C.addr, g.need.eth);
  try { const r = await E.pageLeg(t); if (!r.txid) return { refused: r.error || "nothing sent" }; return { receipt: await E.waitReceipt(URL_, r.txid) }; }
  catch (e) { return { refused: String(e.message || e) }; }
}

const maker = E.ethKeypair().addr, taker = E.ethKeypair().addr;
const order = { kind: OTC_ASK, namtRaw: 50n * R, wamt: "0.0335", taken: 0n };
const dl = (await now()) + 3600;
const p1 = await lockPart(order, 10n * R, dl), p2 = await lockPart(order, 40n * R, dl);
ok(p1.part.wamt === "0.0067" && p2.part.wamt === "0.0268" && p1.amount + p2.amount === wei(order.wamt),
  `10 + 40 of a 50 NADO ask lock ${p1.part.wamt} + ${p2.part.wamt} ETH: the whole order's price to the wei`);
ok(p1.H !== p2.H, "each part is locked under its own hashlock");
for (const p of [p1, p2]) {
  const v = await E.verifyLock(URL_, HTLC, p.key, { amount: p.amount, claimant: maker, deadline: dl });
  ok(v.ok, `the ${p.part.wamt} ETH lock holds what the maker's page checks before it locks the NADO leg`);
  ok(P.otcPartFair(p.part, order), `...and the part holds the order's price, so the maker's page arms it`);
}
const m0 = await bal(maker);
const c1 = await claim(p1, p1.s);
ok(c1.receipt && c1.receipt.status === "0x1" && (await bal(maker)) - m0 === p1.amount, "part 1's secret claims part 1: the maker is paid its 0.0067 ETH");
const leak = await claim(p2, p1.s);
ok(!leak.receipt || leak.receipt.status !== "0x1", `part 1's revealed secret claims nothing of part 2 (${leak.refused || leak.receipt && leak.receipt.status})`);
const v2 = await E.verifyLock(URL_, HTLC, p2.key, { amount: p2.amount, claimant: maker, deadline: dl });
ok(v2.ok, "part 2's lock is still whole after part 1's secret is public");
const m1 = await bal(maker);
const c2 = await claim(p2, p2.s);
ok(c2.receipt && c2.receipt.status === "0x1" && (await bal(maker)) - m1 === p2.amount, "part 2 is claimed by its own secret");

// a price that does not divide: three parts of 3 NADO at 0.00000001 ETH each round UP, never under the price
const odd = { kind: OTC_ASK, namtRaw: 3n * R, wamt: "0.00000001", taken: 0n };
const amts = [R, R, R].map((n) => wei(P.otcPartF(odd, n)));
ok(amts.reduce((a, b) => a + b, 0n) >= wei(odd.wamt), `three parts of an order that does not divide pay at least its price (${amts.map(String)} wei vs ${wei(odd.wamt)})`);

// a part's lock that is never claimed goes back to its taker after the deadline
const short = (await now()) + 700, p3 = await lockPart(order, 5n * R, short);
await warp(800);
const t3 = { ...p3.terms, privHex: p3.F.k, mode: "refund" };
const tk0 = await bal(taker);
let g3 = await E.pageLeg(t3);                                        // the lock's change may already pay the reclaim's gas
if (g3.need) { await send(p3.F.addr, g3.need.eth); g3 = await E.pageLeg(t3); }
await E.waitReceipt(URL_, g3.txid);
ok((await bal(taker)) - tk0 === p3.amount, "an unclaimed part's lock returns to its taker after the deadline");
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
