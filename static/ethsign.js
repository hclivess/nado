// ethsign.js — in-browser Ethereum leg for the OTC swap (doc/dex-bridge.md §6.5, HtlcEth.sol).
// Legacy (EIP-155) transaction signing with the SAME vendored secp256k1 the Bitcoin leg uses, keccak from
// the vendored @noble/hashes. Talks to a public RPC; per-swap keys are page-generated like the BTC leg.
import * as secp from "./vendor/noble-secp256k1.js";
import { keccak_256 } from "./vendor/noble-sha3.js";

const hexToBytes = (h) => new Uint8Array(((h.startsWith("0x") ? h.slice(2) : h).match(/../g) || []).map((x) => parseInt(x, 16)));
const bytesToHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const strip = (b) => { let i = 0; while (i < b.length && b[i] === 0) i++; return b.slice(i); };
const numBytes = (n) => strip(hexToBytes(BigInt(n).toString(16).padStart(64, "0")));

// ---- minimal RLP ---------------------------------------------------------------------------------------
function rlpItem(b) {
  if (b.length === 1 && b[0] < 0x80) return b;
  if (b.length <= 55) return new Uint8Array([0x80 + b.length, ...b]);
  const l = numBytes(b.length);
  return new Uint8Array([0xb7 + l.length, ...l, ...b]);
}
function rlpList(items) {
  const body = items.reduce((a, x) => { const e = rlpItem(x); const r = new Uint8Array(a.length + e.length); r.set(a); r.set(e, a.length); return r; }, new Uint8Array(0));
  if (body.length <= 55) return new Uint8Array([0xc0 + body.length, ...body]);
  const l = numBytes(body.length);
  return new Uint8Array([0xf7 + l.length, ...l, ...body]);
}

// ---- keys / addresses ----------------------------------------------------------------------------------
export function ethKeypair() {
  const k = secp.utils.randomPrivateKey();
  return { k: bytesToHex(k), addr: ethAddress(bytesToHex(k)) };
}
export function ethAddress(privHex) {
  const pub = secp.getPublicKey(hexToBytes(privHex), false).slice(1);
  return "0x" + bytesToHex(keccak_256(pub).slice(12));
}

// ---- EIP-155 legacy tx ---------------------------------------------------------------------------------
secp.etc.hmacSha256Async = secp.etc.hmacSha256Async || (async (key, ...msgs) => {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, secp.etc.concatBytes(...msgs)));
});
export async function signTx({ privHex, nonce, gasPriceWei, gasLimit, to, valueWei, dataHex, chainId }) {
  const base = [numBytes(nonce), numBytes(gasPriceWei), numBytes(gasLimit),
                hexToBytes(to || ""), numBytes(valueWei || 0), hexToBytes(dataHex || "")];
  const digest = keccak_256(rlpList([...base, numBytes(chainId), new Uint8Array(0), new Uint8Array(0)]));
  const sig = await secp.signAsync(digest, hexToBytes(privHex));
  const s2 = sig.hasHighS() ? sig.normalizeS() : sig;
  const rec = sig.hasHighS() ? 1 - sig.recovery : sig.recovery;      // normalizing S flips the recovery bit
  const v = BigInt(chainId) * 2n + 35n + BigInt(rec);
  return "0x" + bytesToHex(rlpList([...base, numBytes(v), strip(secp.etc.numberToBytesBE(s2.r, 32)), strip(secp.etc.numberToBytesBE(s2.s, 32))]));
}

// ---- tiny ABI for HtlcEth (fixed 32-byte args only — no dynamic types anywhere in it) ------------------
const pad32 = (b) => { const r = new Uint8Array(32); r.set(b, 32 - b.length); return r; };
const selector = (sig) => bytesToHex(keccak_256(new TextEncoder().encode(sig)).slice(0, 4));
export const htlcAbi = {
  fund: (claimant, refundee, Hhex, deadline) => "0x" + selector("fund(address,address,bytes32,uint256)")
    + bytesToHex(pad32(hexToBytes(claimant))) + bytesToHex(pad32(hexToBytes(refundee)))
    + bytesToHex(pad32(hexToBytes(Hhex))) + bytesToHex(pad32(numBytes(deadline))),
  claim: (keyHex, sHex) => "0x" + selector("claim(bytes32,bytes32)")
    + bytesToHex(pad32(hexToBytes(keyHex))) + bytesToHex(pad32(hexToBytes(sHex))),
  refund: (keyHex) => "0x" + selector("refund(bytes32)") + bytesToHex(pad32(hexToBytes(keyHex))),
  locks: (keyHex) => "0x" + selector("locks(bytes32)") + bytesToHex(pad32(hexToBytes(keyHex))),
  revealed: (keyHex) => "0x" + selector("revealed(bytes32)") + bytesToHex(pad32(hexToBytes(keyHex))),   // the preimage once claimed, by eth_call — no logs needed
  withdraw: () => "0x" + selector("withdraw()"),
  // key = keccak256(abi.encode(H, claimant, refundee, deadline, amount)) — the AMOUNT is bound, so an
  // underfunded lock lands elsewhere and can never trick a claimant into revealing the preimage.
  lockKey: (Hhex, claimant, refundee, deadline, amountWei) => bytesToHex(keccak_256(new Uint8Array([
    ...pad32(hexToBytes(Hhex)), ...pad32(hexToBytes(claimant)), ...pad32(hexToBytes(refundee)),
    ...pad32(numBytes(deadline)), ...pad32(numBytes(amountWei))]))),
};

// BEFORE revealing a preimage, read the lock back and check it is the one that was agreed. A claim that
// reverts still publishes the secret in its calldata, so "try it and see" is not an option.
export async function verifyLock(url, htlc, key, want) {
  const raw = await rpc(url, "eth_call", [{ to: htlc, data: htlcAbi.locks(key) }, "latest"]);
  const b = raw.replace(/^0x/, "");
  if (b.length < 64 * 5) return { ok: false, why: "no lock at that key" };
  const word = (i) => BigInt("0x" + b.slice(i * 64, (i + 1) * 64));
  const got = { claimant: "0x" + b.slice(24, 64), refundee: "0x" + b.slice(64 + 24, 128),
                amount: word(2), H: "0x" + b.slice(3 * 64, 4 * 64), deadline: word(4) };
  if (got.amount === 0n) return { ok: false, why: "no lock at that key" };
  if (want.amount != null && got.amount < BigInt(want.amount))
    return { ok: false, why: `the lock holds ${got.amount} wei, less than the agreed ${want.amount}` };
  if (want.claimant && got.claimant.toLowerCase() !== want.claimant.toLowerCase())
    return { ok: false, why: "the lock pays a different address" };
  if (want.deadline != null && got.deadline !== BigInt(want.deadline))
    return { ok: false, why: "the lock has a different deadline" };
  return { ok: true, lock: got };
}

// ---- JSON-RPC ------------------------------------------------------------------------------------------
export async function rpc(url, method, params) {
  const r = await (await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json();
  if (r.error) throw new Error(r.error.message || JSON.stringify(r.error));
  return r.result;
}
export async function sendTx(url, opts) {
  const from = ethAddress(opts.privHex);
  if (opts.dataHex) {
    // PREFLIGHT: a contract call that would revert should fail HERE, with the revert reason, before any
    // gas is spent — not land on-chain as a silent failure.
    await rpc(url, "eth_call", [{ from, to: opts.to, data: "0x" + opts.dataHex.replace(/^0x/, ""),
      value: opts.valueWei ? "0x" + BigInt(opts.valueWei).toString(16) : undefined }, "latest"]);
  }
  const [nonce, gasPrice, chainId] = await Promise.all([
    rpc(url, "eth_getTransactionCount", [from, "pending"]),
    rpc(url, "eth_gasPrice", []),
    rpc(url, "eth_chainId", []),
  ]);
  // A caller that names no gas limit gets the node's estimate plus a margin (#235: the page signs each step
  // of a swap with the swap's own key, and every step has a different cost); GAS_FALLBACK when it cannot.
  let gasLimit = opts.gasLimit;
  if (gasLimit == null) {
    try { gasLimit = (BigInt(await rpc(url, "eth_estimateGas", [{ from, to: opts.to, data: opts.dataHex ? "0x" + opts.dataHex.replace(/^0x/, "") : undefined,
      value: opts.valueWei ? "0x" + BigInt(opts.valueWei).toString(16) : undefined }])) * 13n) / 10n; }
    catch (e) { gasLimit = opts.dataHex ? GAS_FALLBACK.fundToken : GAS_FALLBACK.transfer; }
  }
  const raw = await signTx(Object.assign({}, opts, { gasLimit, dataHex: (opts.dataHex || "").replace(/^0x/, ""),
    nonce: BigInt(nonce), gasPriceWei: opts.gasPriceWei || (BigInt(gasPrice) * 15n) / 10n, chainId: BigInt(chainId) }));
  return rpc(url, "eth_sendRawTransaction", [raw]);
}

// ---- a swap's own address, funded from anywhere (#235) ------------------------------------------------
// Without a wallet extension the page signs every Ethereum step with a key it made for this swap (like the
// Bitcoin leg). That key only ever pays: the lock names the person's OWN address as refundee or claimant,
// so a claim or a reclaim lands in their wallet directly, and the key needs just the lock amount and gas.
// The gas limit each step is SENT with, and so the gas a deposit is quoted for: measured on the real HtlcEth /
// HtlcErc20 bytecode (anvil, 2026-12-15: fund 137,330 · claim 85,356 · refund 44,556 · approve 44,215 · token
// fund 197,266 · token claim 91,220 · token transfer 49,743), plus room for a heavier real token (USDC's
// transferFrom) and the credit fallback a failed push takes. A first quote of 120,000 for fund was BELOW the
// measured cost, and a person who sent exactly what the page asked for could not lock — the limit is now the
// same number the quote uses, so the two can never disagree. Unused gas is refunded by the chain.
// A token claim or reclaim also MOVES the token, so it has its own limit: the first test sent a token reclaim at
// the ETH reclaim's 90,000 and it ran out of gas on-chain (the token claim measures 91,220).
export const GAS_FALLBACK = { transfer: 21000n, approve: 80000n, fund: 180000n, fundToken: 280000n, claim: 140000n, refund: 90000n,
  claimToken: 160000n, refundToken: 160000n, tokenTransfer: 100000n };
// the price sendTx pays (the node's price plus half), so a quote covers what is actually spent
export async function gasPriceWei(url) { return (BigInt(await rpc(url, "eth_gasPrice", [])) * 15n) / 10n; }
export async function tokenBalance(url, token, who) {
  return BigInt(await rpc(url, "eth_call", [{ to: token, data: erc20Abi.balanceOf(who) }, "latest"]) || "0x0");
}
// A step that the next one depends on (approve before fund) must be MINED first: fund's preflight
// eth_call would otherwise see no allowance and refuse.
export async function waitReceipt(url, txid, tries = 90) {
  for (let i = 0; i < tries; i++) {
    const r = await rpc(url, "eth_getTransactionReceipt", [txid]).catch(() => null);
    if (r && r.blockNumber) {
      if (r.status && BigInt(r.status) === 0n) throw new Error("the transaction failed on-chain (tx " + txid + ")");
      return r;
    }
    await new Promise((res) => setTimeout(res, 2000));
  }
  throw new Error("sent (" + txid + ") but not confirmed yet — check the explorer");
}
// Send everything the swap's address holds to `to`: the token first (it needs the gas), then the ETH
// minus exactly the fee of a plain transfer. Returns the txids; [] when nothing covers its own fee.
export async function sweepAll(url, privHex, to, token) {
  const from = ethAddress(privHex), out = [];
  if (token) {
    const tb = await tokenBalance(url, token, from);
    if (tb > 0n) { const t = await sendTx(url, { privHex, to: token, gasLimit: GAS_FALLBACK.tokenTransfer, dataHex: erc20Abi.transfer(to, tb) }); await waitReceipt(url, t); out.push(t); }
  }
  const [bal, gp, nonce, chainId] = await Promise.all([ethBalance(url, from), gasPriceWei(url),
    rpc(url, "eth_getTransactionCount", [from, "pending"]), rpc(url, "eth_chainId", [])]);
  const fee = gp * GAS_FALLBACK.transfer;
  if (bal > fee) {
    const raw = await signTx({ privHex, nonce: BigInt(nonce), gasPriceWei: gp, gasLimit: GAS_FALLBACK.transfer, to, valueWei: bal - fee, dataHex: "", chainId: BigInt(chainId) });
    out.push(await rpc(url, "eth_sendRawTransaction", [raw]));
  }
  return out;
}


// ---- deploy the (ownerless) HtlcEth — needed once per EVM chain; anyone may do it ----------------------
export async function deployHtlc(url, privHex, bytecodeHex) {
  const from = ethAddress(privHex);
  const [nonce, gasPrice, chainId] = await Promise.all([
    rpc(url, "eth_getTransactionCount", [from, "pending"]),
    rpc(url, "eth_gasPrice", []),
    rpc(url, "eth_chainId", []),
  ]);
  // ESTIMATE the gas — a hardcoded limit silently under-funds a bigger contract, and the out-of-gas
  // receipt carries no contractAddress, so the wait below would spin until it timed out with a
  // misleading "no receipt yet". Fall back to a generous limit only if the node cannot estimate.
  let gasLimit = 3_000_000n;
  try { gasLimit = (BigInt(await rpc(url, "eth_estimateGas", [{ from, data: bytecodeHex }])) * 13n) / 10n; }
  catch (e) { /* keep the fallback */ }
  const raw = await signTx({ privHex, nonce: BigInt(nonce), gasPriceWei: (BigInt(gasPrice) * 15n) / 10n,
    gasLimit, to: "", valueWei: 0n, dataHex: bytecodeHex.replace(/^0x/, ""), chainId: BigInt(chainId) });
  const txid = await rpc(url, "eth_sendRawTransaction", [raw]);
  for (let i = 0; i < 60; i++) {
    const r = await rpc(url, "eth_getTransactionReceipt", [txid]).catch(() => null);
    if (r && r.contractAddress) return { txid, address: r.contractAddress };
    if (r && r.status && BigInt(r.status) === 0n)          // mined and FAILED — say so instead of waiting
      throw new Error("deploy reverted or ran out of gas (tx " + txid + ", gas used " + BigInt(r.gasUsed || 0) + ")");
    await new Promise((res) => setTimeout(res, 2000));
  }
  throw new Error("deploy sent (" + txid + ") but no receipt yet — check the explorer");
}
export async function ethBalance(url, addr) { return BigInt(await rpc(url, "eth_getBalance", [addr, "latest"])); }


// ---- ERC-20: the token leg (HtlcErc20) plus the token calls a swap needs -------------------------------
const _pad32 = (b) => { const r = new Uint8Array(32); r.set(b, 32 - b.length); return r; };
const _sel = (sig) => bytesToHex(keccak_256(new TextEncoder().encode(sig)).slice(0, 4));
const _addr = (a) => bytesToHex(_pad32(hexToBytes(a)));
const _n = (v) => bytesToHex(_pad32(numBytes(v)));
export const erc20Abi = {
  approve: (spender, amount) => "0x" + _sel("approve(address,uint256)") + _addr(spender) + _n(amount),
  transfer: (to, amount) => "0x" + _sel("transfer(address,uint256)") + _addr(to) + _n(amount),
  allowance: (owner, spender) => "0x" + _sel("allowance(address,address)") + _addr(owner) + _addr(spender),
  balanceOf: (who) => "0x" + _sel("balanceOf(address)") + _addr(who),
  decimals: () => "0x" + _sel("decimals()"),
  symbol: () => "0x" + _sel("symbol()"),
};
export const htlcErc20Abi = {
  fund: (token, claimant, refundee, Hhex, deadline, amount) => "0x"
    + _sel("fund(address,address,address,bytes32,uint256,uint256)")
    + _addr(token) + _addr(claimant) + _addr(refundee) + bytesToHex(_pad32(hexToBytes(Hhex))) + _n(deadline) + _n(amount),
  claim: (keyHex, sHex) => "0x" + _sel("claim(bytes32,bytes32)")
    + bytesToHex(_pad32(hexToBytes(keyHex))) + bytesToHex(_pad32(hexToBytes(sHex))),
  refund: (keyHex) => "0x" + _sel("refund(bytes32)") + bytesToHex(_pad32(hexToBytes(keyHex))),
  locks: (keyHex) => "0x" + _sel("locks(bytes32)") + bytesToHex(_pad32(hexToBytes(keyHex))),
  revealed: (keyHex) => "0x" + _sel("revealed(bytes32)") + bytesToHex(_pad32(hexToBytes(keyHex))),
  // key = keccak256(abi.encode(token, H, claimant, refundee, deadline, amount)) — token AND amount bound
  lockKey: (token, Hhex, claimant, refundee, deadline, amount) => bytesToHex(keccak_256(new Uint8Array([
    ...hexToBytes(_addr(token)), ...hexToBytes(bytesToHex(_pad32(hexToBytes(Hhex)))),
    ...hexToBytes(_addr(claimant)), ...hexToBytes(_addr(refundee)), ...hexToBytes(_n(deadline)),
    ...hexToBytes(_n(amount))]))),
};
// A token's decimals/symbol, read straight from the contract (cached per url+token by the caller).
export async function erc20Meta(url, token) {
  // INVARIANT: decimals are read or the call fails. A guess of 18 for a token of 6 sizes a payment a million million times wrong.
  const dec = await rpc(url, "eth_call", [{ to: token, data: erc20Abi.decimals() }, "latest"]);
  if (!/^0x[0-9a-f]+$/i.test(dec || "") || BigInt(dec) > 77n) throw new Error("this token does not state its decimals");
  let sym = "TOKEN";
  try {                                              // symbol() is usually a dynamic string; some tokens use bytes32
    const raw = await rpc(url, "eth_call", [{ to: token, data: erc20Abi.symbol() }, "latest"]);
    const b = hexToBytes(raw);
    if (b.length === 32) sym = new TextDecoder().decode(b).replace(/\u0000+$/, "").trim() || "TOKEN";
    else if (b.length > 64) {
      const len = Number(BigInt("0x" + bytesToHex(b.slice(32, 64))));
      sym = new TextDecoder().decode(b.slice(64, 64 + len)) || "TOKEN";
    }
  } catch (e) { /* keep the fallback */ }
  return { decimals: Number(BigInt(dec)), symbol: sym };
}
export const toUnitsDec = (amountStr, decimals) => {   // "1.25", 6 -> 1250000n  (no float maths)
  const s = String(amountStr).trim();
  if (!/^\d*(\.\d*)?$/.test(s) || s === "" || s === ".") return 0n;
  const [w, f = ""] = s.split(".");
  return BigInt((w || "0") + (f + "0".repeat(decimals)).slice(0, decimals) || "0");
};
export const fromUnitsDec = (v, decimals) => {
  const s = BigInt(v).toString().padStart(decimals + 1, "0");
  const w = s.slice(0, s.length - decimals), f = s.slice(s.length - decimals).replace(/0+$/, "");
  return f ? `${w}.${f}` : w;
};

// One step of a swap signed by the swap's own key (#235) — the whole decision, so the page and its test run
// the same code. mode: fund | claim | refund. The lock is keyed on (token,) H, claimant, refundee, deadline
// and amount exactly as the counterparty derives it; the key that SIGNS is none of those parties.
// Returns { need: { eth, token } } when the address holds too little — the page shows what to send, and
// nothing is signed — or { txid } once the step is sent. A claim reads the lock back first: a claim that
// reverts still publishes the secret, so it is never sent against a lock short of the agreed amount.
export async function pageLeg({ url, htlc, token, privHex, mode, claimant, refundee, H, deadline, amount, secret, dryRun }) {
  const me = ethAddress(privHex), A = token ? htlcErc20Abi : htlcAbi;
  const key = token ? htlcErc20Abi.lockKey(token, H, claimant, refundee, deadline, amount) : htlcAbi.lockKey(H, claimant, refundee, deadline, amount);
  const raw = await rpc(url, "eth_call", [{ to: htlc, data: A.locks(key) }, "latest"]);
  const words = String(raw || "0x").replace(/^0x/, "").match(/.{64}/g) || [];
  const held = words.length ? BigInt("0x" + words[token ? 3 : 2]) : 0n;
  const base = BigInt(await rpc(url, "eth_gasPrice", [])), quote = (base * 15n) / 10n;
  let gas, needTok = 0n, value = 0n;
  if (mode === "fund") {
    if (held >= amount) return { already: true, key };
    if (token) {
      const allow = BigInt(await rpc(url, "eth_call", [{ to: token, data: erc20Abi.allowance(me, htlc) }, "latest"]) || "0x0");
      gas = GAS_FALLBACK.fundToken + (allow < amount ? GAS_FALLBACK.approve : 0n);   // both are sent at these limits below
      needTok = amount;
    } else { gas = GAS_FALLBACK.fund; value = amount; }
  } else {
    // INVARIANT: a refund needs only that something is there. A lock that received less than was sent is refunded in full by
    // its contract, and judged by the agreed amount it could never be taken back (audit 2026-12-30).
    if (mode === "claim" ? held < amount : held === 0n) return { error: mode === "claim" ? "short" : "nolock", key };
    gas = GAS_FALLBACK[mode + (token ? "Token" : "")];   // the same limit the send below uses
  }
  const [bal, tbal] = await Promise.all([ethBalance(url, me), token && needTok ? tokenBalance(url, token, me) : 0n]);
  // A deposit is quoted at half again the network's price, and the price moves while it is on its way (it
  // rose sixfold across one anvil block in the test). So the step goes ahead whenever the balance still
  // covers TODAY's price, paying up to the quoted one; it asks for more only when even today's does not fit.
  if (bal < value + gas * base || tbal < needTok) {
    const wantEth = value + gas * quote;
    return { need: { eth: bal < wantEth ? wantEth - bal : 0n, token: tbal < needTok ? needTok - tbal : 0n }, address: me, key };
  }
  const gp = (bal - value) / gas < quote ? (bal - value) / gas : quote;
  if (dryRun) return { ready: true, key };
  // every send below uses the limit and the price the quote above used: what the person was asked for is
  // exactly what the steps may spend
  const at = (gasLimit) => ({ privHex, gasLimit, gasPriceWei: gp });
  if (mode === "fund") {
    if (token) {
      const allow = BigInt(await rpc(url, "eth_call", [{ to: token, data: erc20Abi.allowance(me, htlc) }, "latest"]) || "0x0");
      if (allow < amount) await waitReceipt(url, await sendTx(url, { ...at(GAS_FALLBACK.approve), to: token, dataHex: erc20Abi.approve(htlc, amount) }));
      return { txid: await sendTx(url, { ...at(GAS_FALLBACK.fundToken), to: htlc, dataHex: htlcErc20Abi.fund(token, claimant, refundee, H, deadline, amount) }), key };
    }
    return { txid: await sendTx(url, { ...at(GAS_FALLBACK.fund), to: htlc, valueWei: amount, dataHex: htlcAbi.fund(claimant, refundee, H, deadline) }), key };
  }
  if (mode === "claim") return { txid: await sendTx(url, { ...at(gas), to: htlc, dataHex: A.claim(key, secret) }), key };
  return { txid: await sendTx(url, { ...at(gas), to: htlc, dataHex: A.refund(key) }), key };
}
