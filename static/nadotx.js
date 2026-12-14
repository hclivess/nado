// nadotx.js — NADO transaction signing + crypto primitives, shared and HEADLESS-TESTABLE.
// Byte-identical to the node: canonical_bytes (sorted keys, ensure_ascii, no spaces) -> create_txid
// (blake2b over the body minus public_key) -> ML-DSA-44 sign(unhex(txid)). canonicalize handles BigInt so a
// 256-bit contract-call argument (e.g. a commit hash) rides as a bare JSON integer, exactly as the node parses it.
// Usable in the browser (window.crypto) and in Node (globalThis.crypto) so the signing can be unit-tested.

// Crypto primitives are STATICALLY imported. The vendor bundle is ~50KB of PURE JS (no wasm), so there is no
// reason to defer it — and deferring it was an active bug: blake2b is a pure, SYNCHRONOUS hash that
// deterministic game logic calls at MODULE-LOAD time (e.g. Scrapline's solo-offer render paints before init()
// runs). Gating it behind the async loadCrypto() made that logic throw "blake2b is not a function" before the
// bundle finished loading, which aborted the whole module (so sign-in return handling never ran). Binding it
// eagerly removes that entire class of races. (Node's ESM loader rejects a version query on the specifier, and
// merkle.js / messaging.js / the crosscheck tests already import this bundle by its bare path — so we match.)
import { blake2b, shake256, ml_dsa44, ml_dsa65, ml_dsa87, slh_dsa_sha2_128s, slh_dsa_sha2_128f, bytesToHex, hexToBytes }
  from "./vendor/nado-crypto.js";

// Kept as an awaited no-op so every existing call site (nadodapp.init, the .mjs tests, interface.js) is
// unchanged — the primitives are already bound by the static import above.
export async function loadCrypto() { return; }

// ---- canonical encoding (matches the node's canonical_bytes) --------------------------------------
function jsonEscapeAscii(s) {
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    switch (c) {
      case 0x22: out += '\\"'; continue;
      case 0x5c: out += "\\\\"; continue;
      case 0x08: out += "\\b"; continue;
      case 0x09: out += "\\t"; continue;
      case 0x0a: out += "\\n"; continue;
      case 0x0c: out += "\\f"; continue;
      case 0x0d: out += "\\r"; continue;
    }
    out += (c < 0x20 || c > 0x7e) ? "\\u" + c.toString(16).padStart(4, "0") : s[i];
  }
  return out + '"';
}

export function canonicalize(data) {
  if (data === null || data === undefined) return "null";
  const t = typeof data;
  if (t === "boolean") return data ? "true" : "false";
  if (t === "bigint") return data.toString();
  if (t === "number") {
    if (!Number.isFinite(data) || !Number.isInteger(data)) throw new Error("canonical: floats forbidden: " + data);
    if (!Number.isSafeInteger(data)) throw new Error("integer > 2^53; pass a BigInt");
    return String(data);
  }
  if (t === "string") return jsonEscapeAscii(data);
  if (Array.isArray(data)) {
    let out = "[";
    for (let i = 0; i < data.length; i++) { if (i) out += ","; out += canonicalize(data[i]); }
    return out + "]";
  }
  if (t === "object") {
    const keys = Object.keys(data).sort();
    let out = "{";
    for (let i = 0; i < keys.length; i++) { if (i) out += ","; out += jsonEscapeAscii(keys[i]) + ":" + canonicalize(data[keys[i]]); }
    return out + "}";
  }
  throw new Error("canonical: unsupported type " + t);
}

const _enc = new TextEncoder();
export function canonicalBytes(data) { return _enc.encode(canonicalize(data)); }
export function blake2bHash(data, size = 32) { return bytesToHex(blake2b(canonicalBytes(data), { dkLen: size })); }

// ---- keys / address ------------------------------------------------------------------------------
// ADDRESS FORMAT — mirrors protocol.py ADDRESS_PREFIX/BODY/CHECKSUM (the one-constant rebrand point).
// THE ONE PINNED COPY (2026-10-10). Every other client imports these from the relay's /protocol.js; this file does not,
// because it is the environment-free crypto SDK: the game engines and their contract cross-checks load it in plain
// Node (tests, vector generators) where there is no relay to import from. tests/test_constant_mirrors.py names exactly
// these four as the exemption and pins each one's VALUE to protocol.py, so the copy cannot drift silently.
export const ADDR_PREFIX = ""    // removed at betanet-14; NO backwards compatibility;
// ADDRESS FORMAT 2 (gen 28; protocol.py "ADDRESS FORMAT 2"): the body is a hash of the WHOLE public key — format 1's
// first 21 bytes are the key's rho, which a forger chooses. Byte-identical to ops/address_ops.make_address
// (tests/test_address_format_v2.py derives both and compares).
export const DOMAIN_ADDRESS_V2 = "nado-address-v2";
// a 4-byte checksum (protocol.ADDRESS_CHECKSUM; format 1 had 2): a format-1 address is REJECTED by shape — 46
// characters is not an address
export const ADDR_CK = 4;
export const ADDR_BODY = 42;                                   // hex chars of the address body
export const ADDR_LEN = ADDR_PREFIX.length + ADDR_BODY + ADDR_CK * 2;    // 50
export const ADDR_RE = new RegExp("^" + ADDR_PREFIX + "[0-9a-f]{" + (ADDR_BODY + ADDR_CK * 2) + "}$");
export const isAddress = (a) => typeof a === "string" && ADDR_RE.test(a);
export function addressBodyV2(pubHex) { return blake2bHash([DOMAIN_ADDRESS_V2, String(pubHex).toLowerCase()], ADDR_BODY / 2); }
// `alg`: absent / "mldsa44" = the address exactly as before; any other scheme's address commits to it,
// [domain, alg, key] — ops/address_ops.address_body_v2 and interface.js makeAddress, byte for byte.
export function makeAddress(pubHex, alg = SIG_ML44) {
  const pk = String(pubHex).toLowerCase();
  const body = ADDR_PREFIX + (alg && alg !== SIG_ML44
    ? blake2bHash([DOMAIN_ADDRESS_V2, alg, pk], ADDR_BODY / 2) : addressBodyV2(pk));
  return body + blake2bHash(body, ADDR_CK);
}
// the FORMAT-1 name of a key, for recognising a format-1 account in the legacy-claim flow — never authorisation
export function legacyAddress(pubHex) { const body = ADDR_PREFIX + pubHex.slice(0, ADDR_BODY); return body + blake2bHash(body, 2); }
// The seed MUST be exactly 32 bytes (64 hex). noble zero-PADS a short seed into the SHAKE preimage while the
// node's dilithium builds a different-length preimage, so a 63-hex seed (e.g. a dropped leading-zero byte)
// derives a DIFFERENT address in the browser than on the node -> the node rejects the tx as pubkey!=sender.
function reqSeed(seedHex) {
  if (typeof seedHex !== "string" || !/^[0-9a-fA-F]{64}$/.test(seedHex))
    throw new Error("seed must be exactly 32 bytes (64 hex chars)");
  return seedHex.toLowerCase();
}
// ---- every signature scheme (CLAUDE.md rule 12: every transaction type supports every scheme) -------------------
// A key of any scheme is ONE 32-byte seed, expanded exactly as native/pqsig/src/lib.rs and the wallet's
// schemeKeygenInput do: ML-DSA takes the seed as FIPS 204's xi; SLH-DSA takes 48 bytes of
// SHAKE256(domain tag || seed). Before 2026-12-14 this file signed ML-DSA-44 only, so a bot handed the seed of a
// 128f account silently traded as some OTHER (ML-DSA-44) address — tests/test_every_sdk_signer_speaks_every_scheme.mjs.
export const SIG_ML44 = "mldsa44";
export const SCHEMES = ["mldsa44", "mldsa65", "mldsa87", "slhdsa128s", "slhdsa128f"];
const LIBS = { mldsa44: ml_dsa44, mldsa65: ml_dsa65, mldsa87: ml_dsa87, slhdsa128s: slh_dsa_sha2_128s, slhdsa128f: slh_dsa_sha2_128f };
const SLH_DST = { slhdsa128s: "NADO/sig/slh-dsa-sha2-128s/keygen", slhdsa128f: "NADO/sig/slh-dsa-sha2-128f/keygen" };
// protocol.SIG_SCHEME_SIZES[alg][2] — a PAYING tx's fee floor is MIN_TX_FEE x this (the test pins both to protocol.py)
export const SIG_FEE_UNITS = { mldsa44: 1, mldsa65: 2, mldsa87: 2, slhdsa128s: 3, slhdsa128f: 7 };
export const MIN_TX_FEE = 1000;
function lib(alg) { const l = LIBS[alg || SIG_ML44]; if (!l) throw new Error("unknown signature scheme " + alg); return l; }
function keygenInput(alg, seed) {
  if (!SLH_DST[alg]) return seed;
  const dst = _enc.encode(SLH_DST[alg]), buf = new Uint8Array(dst.length + seed.length);
  buf.set(dst); buf.set(seed, dst.length);
  return shake256(buf, { dkLen: 48 });
}
// noble's SLH-DSA keygen ZEROES the buffer it is given: keygenInput builds a fresh one per call, never reuse it
function schemeKeys(alg, seedHex) { return lib(alg).keygen(keygenInput(alg || SIG_ML44, hexToBytes(reqSeed(seedHex)))); }
export function feeFor(alg, fee) { return fee ? Math.max(Number(fee), MIN_TX_FEE * (SIG_FEE_UNITS[alg || SIG_ML44] || 1)) : fee; }

export function keyFromSeed(seedHex, alg = SIG_ML44) {
  alg = alg || SIG_ML44;
  const pubHex = bytesToHex(schemeKeys(alg, seedHex).publicKey);
  return { privateKey: seedHex, publicKey: pubHex, address: makeAddress(pubHex, alg), ...(alg !== SIG_ML44 ? { alg } : {}) };
}
// a NEW key is SLH-DSA-128f unless a scheme is named (rule 12: new keys are 128f; a stored key keeps its scheme)
export function genKey(alg = "slhdsa128f") { return keyFromSeed(bytesToHex(globalThis.crypto.getRandomValues(new Uint8Array(32))), alg); }

// ---- transactions --------------------------------------------------------------------------------
function createTxid(body) { const pre = {}; for (const k of Object.keys(body)) if (k !== "public_key") pre[k] = body[k]; return blake2bHash(pre); }

// `alg` is the key's scheme: any scheme but ML-DSA-44 is NAMED in the signed body (the node verifies by it) and its fee
// meets that scheme's floor — exactly the wallet's finalizeTransaction.
export function finalizeTx(draft, privHex, fee, alg = SIG_ML44) {
  alg = alg || SIG_ML44;
  const body = alg !== SIG_ML44 ? { ...draft, alg, fee: feeFor(alg, fee) } : { ...draft, fee };
  const txid = createTxid(body);
  const L = lib(alg), { publicKey, secretKey } = schemeKeys(alg, privHex);
  const m = hexToBytes(txid);
  // signing is hedged (randomized) — a rare bad hedge yields a non-verifying sig; re-sign until ours verifies.
  let signature = null;
  for (let i = 0; i < 8; i++) {
    const sig = SLH_DST[alg] ? L.sign(secretKey, m, globalThis.crypto.getRandomValues(new Uint8Array(16))) : L.sign(secretKey, m);
    let ok = false; try { ok = L.verify(publicKey, m, sig) === true; } catch (e) { ok = false; }
    if (ok) { signature = bytesToHex(sig); break; }
  }
  if (!signature) throw new Error("could not produce a verifying signature — retry");
  return { ...body, txid, signature };
}

export function randNonce(len = 8) {
  const a = "abcdefghijklmnopqrstuvwxyz"; let s = "";
  const r = globalThis.crypto.getRandomValues(new Uint8Array(len));
  for (let i = 0; i < len; i++) s += a[r[i] % 26];
  return s;
}
export function nowSeconds() { return Math.floor(Date.now() / 1000); }

// build+sign a `blob` tx carrying an opaque exec-layer payload (deploy/call/…)
export function buildBlobTx(wallet, payload, targetBlock, fee, chainId) {
  const draft = { sender: wallet.address, recipient: "blob", amount: 0, timestamp: nowSeconds(), data: payload,
    nonce: randNonce(), public_key: wallet.publicKey, max_block: targetBlock, chain_id: chainId };
  return finalizeTx(draft, wallet.privateKey, fee, wallet.alg);
}

export async function submitTx(relayBase, tx) {
  const res = await fetch(relayBase + "/submit_transaction", {
    method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", body: canonicalize(tx) });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { result: false, message: (text || "").slice(0, 200) }; }
  return { ok: res.ok, status: res.status, data };
}
