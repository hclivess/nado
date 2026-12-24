// An Ethereum swap leg completes without a wallet extension (#235), against a real EVM (a private anvil) and the
// real HtlcEth / HtlcErc20 bytecode. The page makes a key for the swap; the person funds that address from
// any wallet or exchange; the page signs every step itself. Pinned:
//   - an empty swap address signs NOTHING: the step answers what to send (lock amount + gas, or gas only, or the
//     token), and the address's nonce stays 0;
//   - once funded, the lock lands under the exact terms the counterparty derives, and the person's OWN address is
//     the refundee/claimant: a claim pays their wallet directly, a reclaim returns to it — the page key only pays;
//   - a claim against a lock short of the agreed amount is never sent (it would publish the secret for nothing);
//   - a reclaim before the deadline is refused before any gas is spent; after it, it returns the coins;
//   - the same for an ERC-20 token (approve mined before the lock), and "send what's left" empties the address
//     to the wei, token first;
//   - dex.js routes every ETH step without an extension through this code and names the person's own address
//     in the order instead of the page key.
// Run: node tests/test_an_eth_swap_completes_without_a_wallet_extension.mjs   (starts its own anvil; SKIPs without one)
import { readFileSync, existsSync, mkdtempSync, rmSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { spawn, execFileSync } from "child_process";
import { tmpdir } from "os";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, "..", "static", "ethsign.js"));
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? "  ok   " : "  FAIL ") + m); };

// the page wiring is checked first, so it is pinned even where no EVM is installed
const dex = readFileSync(join(HERE, "..", "static", "dex.js"), "utf8");
ok(/async function ethLeg\(od, mode\) \{\n\s*if \(!ethProv\(\)\) return ethLegPage\(od, mode\);/.test(dex), "dex: without an extension every ETH step goes through the page's own key");
ok(/pageLeg\(\{ url: net\.rpc, htlc, token, privHex: k, mode, claimant: claimAddr, refundee: senderAddr,/.test(dex), "dex: the page step is ethsign's pageLeg, the code this test runs");
ok(/else if \(chain === "eth" && !ethProv\(\)\) \{ const ek = ethKeypair\(\); kp = \{ k: ek\.k \}; \}/.test(dex) && !/packed = faddr \+ "\|" \+ ek\.addr/.test(dex), "dex: a maker without an extension publishes their own address; the page key only pays");
ok(/what === "ethsweep"/.test(dex) && /sweepAll\(net\.rpc, rec\.k, to, token \|\| undefined\)/.test(dex), "dex: \"send what's left\" empties the swap address to an address the person names");
ok((dex.match(/t: String\(r?\.?txid\)\.slice\(0, 20\) \}\), null, null, \{ tone: "ok" \}\);/g) || []).length === 2 && /\{ tone: txs\.length \? "ok" : "info" \}/.test(dex), "dex: a lock, claim, reclaim or sweep that went through reads as a success (green), not as a warning");

const ANVIL = process.env.ANVIL || "/root/tools/anvil", SOLC = process.env.SOLC || "/root/tools/solc";
let URL_ = process.env.RPC || "";
if (!URL_) {
  if (!existsSync(ANVIL)) { console.log(`SKIP  no anvil at ${ANVIL} and no RPC given — the chain half needs an EVM`); process.exit(fail ? 1 : 0); }
  const port = 20000 + ((process.pid * 7) % 20000);
  const an = spawn(ANVIL, ["--port", String(port), "--silent"], { stdio: "ignore" });
  process.on("exit", () => { try { an.kill(); } catch (e) {} });
  URL_ = `http://127.0.0.1:${port}`;
  let up = false;
  for (let i = 0; i < 100 && !up; i++) { try { up = (await fetch(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) })).ok; } catch (e) { await new Promise((z) => setTimeout(z, 100)); } }
  if (!up) { console.log("FAIL  the private anvil did not come up"); process.exit(1); }
}
const K0 = "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";   // anvil's well-known dev account: "any wallet or exchange"
const send = async (to, wei) => E.waitReceipt(URL_, await E.sendTx(URL_, { privHex: K0, to, valueWei: wei, gasLimit: 21000n }));
const bal = (a) => E.ethBalance(URL_, a);
const nonce = async (a) => Number(BigInt(await E.rpc(URL_, "eth_getTransactionCount", [a, "latest"])));
const now = async () => Number(BigInt((await E.rpc(URL_, "eth_getBlockByNumber", ["latest", false])).timestamp));
const warp = async (s) => { await E.rpc(URL_, "evm_increaseTime", [s]); await E.rpc(URL_, "evm_mine", []); };
const sha = async (hex) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(hex.match(/../g).map((x) => parseInt(x, 16))))), (x) => x.toString(16).padStart(2, "0")).join("");
const rnd = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => x.toString(16).padStart(2, "0")).join("");
const HTLC = (await E.deployHtlc(URL_, K0, "0x" + readFileSync(join(HERE, "..", "scripts", "HtlcEth.bin"), "utf8").trim())).address;
const HTLC20 = (await E.deployHtlc(URL_, K0, "0x" + readFileSync(join(HERE, "..", "scripts", "HtlcErc20.bin"), "utf8").trim())).address;

// ---- ETH: fund, claim, a short lock, reclaim, sweep -------------------------------------------------------
const maker = E.ethKeypair().addr, taker = E.ethKeypair().addr;      // the people's own wallets: never signed with here
const F = E.ethKeypair(), C = E.ethKeypair();                         // the taker's and the maker's page-made swap keys
const s = rnd(), H = await sha(s), amount = 3n * 10n ** 16n;
let dl = (await now()) + 3600;
const terms = { url: URL_, htlc: HTLC, claimant: maker, refundee: taker, H, deadline: dl, amount };
let r = await E.pageLeg({ ...terms, privHex: F.k, mode: "fund" });
ok(r.need && r.need.eth > amount && r.need.token === 0n && r.address === F.addr && (await nonce(F.addr)) === 0, `an empty swap address signs nothing and asks for the lock plus gas (${r.need && r.need.eth} wei)`);
await send(F.addr, r.need.eth);                                       // the person sends exactly what the page asked for
r = await E.pageLeg({ ...terms, privHex: F.k, mode: "fund" });
ok(!!r.txid && (await E.waitReceipt(URL_, r.txid)).status === "0x1", "funded with exactly the quoted amount, the page signs the lock");
const v = await E.verifyLock(URL_, HTLC, r.key, { amount, claimant: maker, deadline: dl });
ok(v.ok && v.lock.refundee.toLowerCase() === taker.toLowerCase(), "the lock holds the agreed amount under the counterparty's terms, refundable to the person's own address");
ok((await E.pageLeg({ ...terms, privHex: F.k, mode: "fund" })).already === true, "pressing Lock again on a funded swap sends nothing");
r = await E.pageLeg({ ...terms, privHex: C.k, mode: "claim", secret: s });
ok(r.need && r.need.eth > 0n && r.need.token === 0n && (await nonce(C.addr)) === 0, "the claimant's empty address asks only for gas, and signs nothing");
await send(C.addr, r.need.eth);
const m0 = await bal(maker);
r = await E.pageLeg({ ...terms, privHex: C.k, mode: "claim", secret: s });
await E.waitReceipt(URL_, r.txid);
ok((await bal(maker)) - m0 === amount, "the claim pays the maker's own wallet the agreed amount directly");
ok((await E.rpc(URL_, "eth_call", [{ to: HTLC, data: E.htlcAbi.revealed(r.key) }, "latest"])).slice(-64) === s, "the secret is on-chain for the other side");
// a lock short of the agreed amount: the claim is never sent
const s2 = rnd(), H2 = await sha(s2), F2 = E.ethKeypair(); dl = (await now()) + 3600;
await send(F2.addr, 10n ** 17n);
await E.waitReceipt(URL_, (await E.pageLeg({ url: URL_, htlc: HTLC, claimant: maker, refundee: taker, H: H2, deadline: dl, amount: amount - 1n, privHex: F2.k, mode: "fund" })).txid);
const n0 = await nonce(C.addr);
r = await E.pageLeg({ url: URL_, htlc: HTLC, claimant: maker, refundee: taker, H: H2, deadline: dl, amount, privHex: C.k, mode: "claim", secret: s2 });
ok(r.error === "short" && (await nonce(C.addr)) === n0, "a lock one wei short of the agreed amount is never claimed — the secret stays private");
// reclaim: refused before the deadline, returns to the person's address after it
const s3 = rnd(), H3 = await sha(s3), F3 = E.ethKeypair(); dl = (await now()) + 700;
const t3 = { url: URL_, htlc: HTLC, claimant: maker, refundee: taker, H: H3, deadline: dl, amount };
await send(F3.addr, (await E.pageLeg({ ...t3, privHex: F3.k, mode: "fund" })).need.eth);
await E.waitReceipt(URL_, (await E.pageLeg({ ...t3, privHex: F3.k, mode: "fund" })).txid);
let early = null; const n3 = await nonce(F3.addr);
const g3 = await E.pageLeg({ ...t3, privHex: F3.k, mode: "refund" });
if (g3.need) await send(F3.addr, g3.need.eth);
try { await E.pageLeg({ ...t3, privHex: F3.k, mode: "refund" }); } catch (e) { early = String(e.message || e); }
ok(/not yet/.test(early || "") && (await nonce(F3.addr)) === n3, `a reclaim before the deadline is refused before any gas is spent (${early})`);
await warp(800);
const tk0 = await bal(taker);
r = await E.pageLeg({ ...t3, privHex: F3.k, mode: "refund" });
await E.waitReceipt(URL_, r.txid);
ok((await bal(taker)) - tk0 === amount, "after the deadline the reclaim returns the coins to the person's own address");
const sweepTo = E.ethKeypair().addr, left = await bal(F3.addr), st0 = await bal(sweepTo);
for (const t of await E.sweepAll(URL_, F3.k, sweepTo)) await E.waitReceipt(URL_, t);
ok(left > 0n && (await bal(F3.addr)) === 0n && (await bal(sweepTo)) - st0 > 0n, "\"send what's left\" empties the swap address to the wei");
const dust = E.ethKeypair(); await send(dust.addr, 1000n);
ok((await E.sweepAll(URL_, dust.k, sweepTo)).length === 0, "an address holding less than its own fee sends nothing");

// ---- an ERC-20 token: the token and the gas both come from anywhere --------------------------------------
if (!existsSync(SOLC)) console.log(`SKIP  no solc at ${SOLC} — the token half compiles its test token`);
else {
  const TOK = mkdtempSync(join(tmpdir(), "erc20p-"));
  process.on("exit", () => rmSync(TOK, { recursive: true, force: true }));
  execFileSync(SOLC, ["--bin", "--optimize", "-o", TOK, "--overwrite", join(HERE, "fixtures", "erc20_test_tokens.sol")], { stdio: "ignore" });
  const token = (await E.deployHtlc(URL_, K0, "0x" + readFileSync(join(TOK, "Good.bin"), "utf8").trim())).address;
  const tbal = (a) => E.tokenBalance(URL_, token, a);
  const TF = E.ethKeypair(), TC = E.ethKeypair(), ts = rnd(), TH = await sha(ts), tamt = 5000n;
  const tt = { url: URL_, htlc: HTLC20, token, claimant: maker, refundee: taker, H: TH, deadline: (await now()) + 3600, amount: tamt };
  r = await E.pageLeg({ ...tt, privHex: TF.k, mode: "fund" });
  ok(r.need && r.need.token === tamt && r.need.eth > 0n, "an empty swap address asks for the token and the gas for approve + lock");
  await E.waitReceipt(URL_, await E.sendTx(URL_, { privHex: K0, to: token, dataHex: E.erc20Abi.transfer(TF.addr, tamt) }));
  r = await E.pageLeg({ ...tt, privHex: TF.k, mode: "fund" });
  ok(r.need && r.need.token === 0n && r.need.eth > 0n, "with the token in, it asks only for the gas");
  await send(TF.addr, r.need.eth);
  r = await E.pageLeg({ ...tt, privHex: TF.k, mode: "fund" });
  await E.waitReceipt(URL_, r.txid);
  ok((await tbal(HTLC20)) >= tamt && (await tbal(TF.addr)) === 0n, "the page approves, waits for it to be mined, and locks the token");
  r = await E.pageLeg({ ...tt, privHex: TC.k, mode: "claim", secret: ts });
  await send(TC.addr, r.need.eth);
  await E.waitReceipt(URL_, (await E.pageLeg({ ...tt, privHex: TC.k, mode: "claim", secret: ts })).txid);
  ok((await tbal(maker)) === tamt, "the token claim pays the maker's own wallet");
  const TR = E.ethKeypair(), rs = rnd();
  const tr = { ...tt, H: await sha(rs), deadline: (await now()) + 700, amount: 700n };
  await E.waitReceipt(URL_, await E.sendTx(URL_, { privHex: K0, to: token, dataHex: E.erc20Abi.transfer(TR.addr, 900n) }));
  await send(TR.addr, (await E.pageLeg({ ...tr, privHex: TR.k, mode: "fund" })).need.eth + 10n ** 15n);   // the quote, plus change to sweep
  await E.waitReceipt(URL_, (await E.pageLeg({ ...tr, privHex: TR.k, mode: "fund" })).txid);
  await warp(800);
  await E.waitReceipt(URL_, (await E.pageLeg({ ...tr, privHex: TR.k, mode: "refund" })).txid);
  ok((await tbal(taker)) === 700n, "a token reclaim after the deadline returns it to the person's own address");
  const to2 = E.ethKeypair().addr;
  for (const t of await E.sweepAll(URL_, TR.k, to2, token)) await E.waitReceipt(URL_, t);
  ok((await tbal(to2)) === 200n && (await tbal(TR.addr)) === 0n && (await bal(TR.addr)) === 0n, "\"send what's left\" sends the token first, then the ETH, to the wei");
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
