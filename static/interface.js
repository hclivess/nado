/* NADO browser light-miner.
 *
 * Reproduces the node's Python consensus encoding EXACTLY so a phone can compute identical
 * addresses, txids and ML-DSA-44 (post-quantum) signatures without holding the chain or heavy crypto:
 *   - canonical_bytes  == json.dumps(data, sort_keys=True, separators=(",",":"), ensure_ascii=True)
 *   - blake2b_hash(d,n) == blake2b(canonical_bytes(d), digest_size=n).hexdigest()
 *   - make_address / registration PoW / tx bodies match ops/*.py
 * The canonical/crypto functions below are byte-verified against vectors generated from the live
 * repo (see the in-page Self-test). Do NOT change them without re-running the vectors.
 */

/* ----------------------------------------------------------------------------------------------
 * Protocol constants — IMPORTED from the relay's /protocol.js (protocol.CLIENT_EXPORTS, rendered by nado.py from the
 * protocol.py the relay runs; ops/client_protocol.py). They used to be hand-made copies here with "MUST match
 * protocol.py" comments, and they drifted (FINALITY_DEPTH 12 vs 45, TX_INCLUSION_DELAY 2 vs 8, the auto-bond default
 * 80 vs 99). NO NEW TRUST: this page is served by the same relay, which already supplies this code, every balance and
 * every fee target. tests/test_constant_mirrors.py refuses any of these names re-declared as a literal.
 * Values that can move under a running page (finality_depth, the lease, the fidelity gap, chain_id) are still
 * ADOPTED from /status by refreshNetIdentity(); the import is their starting value.
 * -------------------------------------------------------------------------------------------- */
import * as P from "/protocol.js";
import { EPOCH_LENGTH, POSW_T, POSW_S, POSW_K, POSW_ANCHOR_OFFSET, POSW_TARGET_MARGIN, MSIG_PREFIX, DOMAIN_ADDRESS_V2,
         DOMAIN_MSIG, DOMAIN_REGISTER, DOMAIN_RANDAO_COMMIT, MIN_TX_FEE, TX_INCLUSION_DELAY, TX_TARGET_MARGIN,
         BOND_UNLOCK_DELAY, ALIAS_REGISTRATION_FEE, FIDELITY_CAP, TREASURY_BPS, OPEN_TIP_BPS, BONDED_DIVIDEND_BPS,
         INVITE_MIN_TIMELOCK, INVITE_MAX_TIMELOCK } from "/protocol.js";
import { poswProveAsync, challengeBytes } from "./posw.js";
import { share as sdkShare, autoEnhanceSelects } from "./nadodapp.js";   // THE one share implementation (SDK) + the shared select picker
import { flagSvg, ccBadge } from "./flags.js";
import { APP_ADS, adScene, adIcon } from "./app-ads.js";   // picture ads for NADO's own apps (renderAppAds)   // drawn country flags (emoji flags do not render on Windows)
// THE WALLET IMPORTS NO RETIRED-POOL CODE (G6, doc/stwo-migration.md §9.5): alghash, alghash2, stark/joinsplit2|3,
// stark/stark|field|hashing|tree and the Goldilocks WASM served only the legacy, field and wide pools, all closed and
// empty. The Stwo prover (stark/stwo_js.js) is imported on demand. tests/test_the_wallet_builds_only_stwo_notes.mjs.
import { initBlake2bWasm } from "./vendor/blake2b-wasm.js";
import { seedToMnemonic, mnemonicToSeed, looksLikeMnemonic } from "./bip39.js";
import { makeCredential as tpmMakeCredential, credentialBlob as tpmCredentialBlob, hexToBytes as tpmHex, bytesToHex as tpmToHex } from "./tpmcred.js";   // TPM challenger duty (maybeTpmChallenge); the server versions it by content (ops/static_versions.py)
/* The chain this wallet signs for. ADOPTED DYNAMICALLY from the relay's /status at boot (initNetTag) so the
 * wallet self-resolves across chain upgrades — the literal below is only the pre-fetch fallback. Signing with
 * the relay's declared chain_id preserves replay protection (a tx binds to exactly the chain it lands on) and
 * adds no trust: the relay already supplies balances, fees and block targets. */
// The chain this browser LAST ADOPTED from a relay, if any. Read before the fallback literal so a returning
// browser boots straight onto the chain it actually uses; a fresh browser has nothing here and the tag shows
// "…" until the relay answers — never a literal that may be generations stale (a fresh install showed
// "betanet-2" on a betanet-5 chain because the /status fetch lost a race with an overloaded relay, and the
// literal had not been touched since betanet-2).
const LS_CHAIN_ID = "nado_chain_id";
const CHAIN_ID_SAVED = (() => { try { return localStorage.getItem(LS_CHAIN_ID) || ""; } catch (e) { return ""; } })();
// A STALE TAB IS REFUSED, NEVER CARRIED ACROSS A REROLL (G6, doc/stwo-migration.md §9.5). /protocol.js is the serving
// node's protocol module, and every rule this page applies comes with it: the gates, the VM hash a game commits with
// (nadodapp algHashn), the RANDAO secret's form (randaoSecretFor). A tab loaded before a reroll keeps the OLD module in
// memory, and adopting the new chain's id from its relay let it sign for the new chain under the old rules — a game
// commitment hashed with the gen-28 hash can never be revealed on gen 29, so its stake is lost. So the page signs only
// for PAGE_CHAIN: a relay on another chain is never adopted (relayOnPageChain), nothing is submitted while the current
// relay is on one (staleChain), and the page reloads by itself, when idle, once its own origin serves the new chain.
// INVARIANT: CHAIN_ID is PAGE_CHAIN or nothing; tests/test_a_stale_tab_never_signs_for_a_rerolled_chain.mjs.
const PAGE_CHAIN = P.CHAIN_ID;
let staleChain = "";                             // the chain the current relay reports when it is not PAGE_CHAIN
let CHAIN_ID = PAGE_CHAIN;                       // confirmed by refreshNetIdentity() at boot AND before every automated (auto-bond / epoch-duty) signing
let netAdopted = false;                          // true once a relay's /status has confirmed CHAIN_ID THIS session
let FINALITY_DEPTH = P.FINALITY_DEPTH;     // protocol.FINALITY_DEPTH (adopted from /status): reveal window for epoch E ends at E*EPOCH_LENGTH - FINALITY_DEPTH - 1 (block_ops.py:534)
// Registration Proof of Sequential Work (POSW_T/S/K/ANCHOR_OFFSET imported above). Non-parallelizable ~1 s chain; the
// registration is a renewable presence LEASE renewed once per its class's grant (36 h for a phone, 7 days otherwise).
let POSW_LEASE_EPOCHS = P.POSW_LEASE_EPOCHS;   // the historical / default grant (protocol.POSW_LEASE_EPOCHS); refreshNetIdentity() adopts the relay's value
// PER-CLASS LEASES (protocol.LEASE_V2_EPOCH, 2026-09-14): a phone keeps 36 h, a Windows PC, Ledger, Trezor or enrolled
// chip is present for 7 days per renewal. The relay tells the wallet the lease THIS identity's latest recert granted
// (`devbind.lease_epochs` on /get_account) and the class table (`lease_epochs_by_class` on /status); every countdown,
// renewal trigger and sentence below reads leaseEpochsOf(acc), never the constant, so no screen can name a stale number.
let LEASE_BY_CLASS = {};
function leaseEpochsOf(acc) {
  const db = acc && acc.devbind;
  if (db && Number.isInteger(db.lease_epochs) && db.lease_epochs > 0) return db.lease_epochs;
  if (db && db.cls && Number.isInteger(LEASE_BY_CLASS[db.cls]) && LEASE_BY_CLASS[db.cls] > 0) return LEASE_BY_CLASS[db.cls];
  return POSW_LEASE_EPOCHS;
}
function leaseText(acc, epochSecs) { return humanizeSeconds(leaseEpochsOf(acc) * (epochSecs || EPOCH_LENGTH * (state.blockTime || 8))); }
// Headroom (in blocks) between the current tip and the register/recert max_block, so the tx still lands
// BEFORE its target while the sequential PoW is computing. It is capped by POSW_ANCHOR_OFFSET: the anchor is
// block (target − POSW_ANCHOR_OFFSET), which the client must be able to FETCH now, so target ≤ tip + offset.
// This used to be pinned AT the offset (30 blocks, 180 s), which also made the anchor the live tip. Both
// were wrong: the budget has to cover the WORK the difficulty demands, and an entry registration owes up
// to 512 x POSW_T sequential hashes — unfinishable on a phone inside 180 s, which surfaced only as a
// rejected tx. protocol.py now separates the two: offset 150, target 90, so the anchor is tip-60 (deeper
// than FINALITY_DEPTH at prove time) and the budget is 90 blocks = 540 s. POSW_TARGET_MARGIN is imported above.
// The margin a PARTICULAR proof needs, rather than the worst case. `register` lands EXACTLY at max_block,
// so every block of margin is latency the user waits through — and the ceiling (90 = 9 min) is budgeted
// for the most expensive ENTRY proof at a flood multiplier, which a renewal never pays. Derived from the
// work actually owed and this device's MEASURED hash rate, with 3x headroom for a slow/throttled tab, a
// floor of 12 blocks so propagation always has time, and the protocol ceiling on top.
// MUST NOT exceed POSW_TARGET_MARGIN: the anchor is max_block-POSW_ANCHOR_OFFSET and has to already exist.
// gen 25: a registration's only wait is the device prompt (a Windows Hello PIN dialog can take a minute, a relay may
// be mid-restart), so the target sits a fixed 30 blocks (~3.5 min) ahead — well inside POSW_TARGET_MARGIN (90), which
// is what the nodes accept. The old 12-block minimum was a PoSW proving budget and tripped "tip passed the target".
const REG_TARGET_MARGIN = 30;
function poswTargetMarginFor(requiredT) {
  const secs = (Number(requiredT) || POSW_T) / Math.max(1, poswRate());
  const blocks = Math.ceil((secs * 3) / 6) + 12;          // 3x headroom + propagation floor
  return Math.max(12, Math.min(POSW_TARGET_MARGIN, blocks));
}
const DENOMINATION = BigInt(P.DENOMINATION); // 1 NADO in raw units (1e10)
// ADDRESS FORMAT — protocol.py ADDRESS_PREFIX/BODY/CHECKSUM (the one-constant rebrand point), served by the relay.
const ADDR_PREFIX = P.ADDRESS_PREFIX;    // "" since betanet-14; MSIG_PREFIX (imported) is the policy-account discriminator
// ADDRESS FORMAT 2 (gen 28): mirrors ops/address_ops.make_address and static/nadotx.js (tests/test_address_format_v2.py).
// A key-derived address commits to the WHOLE public key (format 1's first 21 bytes are the key's rho, which a forger
// chooses); a multisig address (its own prefix) keeps format 1's body rule — its descriptor hash's first 42 hex.
// (DOMAIN_ADDRESS_V2 is imported above.)
// a 4-byte checksum (protocol.ADDRESS_CHECKSUM; format 1 had 2): an old 46-char address is not an address here
const ADDR_CK = P.ADDRESS_CHECKSUM;
const ADDR_BODY = P.ADDRESS_BODY, ADDR_LEN = ADDR_PREFIX.length + ADDR_BODY + ADDR_CK * 2;          // 50
const ADDR_RE = new RegExp("^" + ADDR_PREFIX + "[0-9a-f]{" + (ADDR_BODY + ADDR_CK * 2) + "}$");    // strict (lowercase)
const ADDR_RE_I = new RegExp(ADDR_RE.source, "i");
const ADDR_RE_LOOSE = new RegExp("^" + ADDR_PREFIX + "[0-9a-f]{40,}$", "i");
const MSIG_RE = new RegExp("^" + MSIG_PREFIX + "[0-9a-f]{" + (ADDR_BODY + ADDR_CK * 2) + "}$");   // strict (lowercase)
const MSIG_RE_I = new RegExp("^" + MSIG_PREFIX + "[0-9a-f]{" + (ADDR_BODY + ADDR_CK * 2) + "}$", "i");   // policy accounts are payable
const ADDR_PRE_RE = new RegExp("^" + ADDR_PREFIX), ADDR_PRE_RE_I = new RegExp("^" + ADDR_PREFIX, "i");
// DOMAIN-SEPARATION TAGS — protocol.py DOMAIN_MSIG / DOMAIN_REGISTER / DOMAIN_RANDAO_COMMIT are imported above.
// DOMAIN_RANDAO_SECRET is NOT a protocol constant and stays here: the per-epoch secret derives from the USER'S SEED
// (randaoSecretFor), no node ever computes it, and a relay's answer must never be able to move it between a commit
// and its reveal.
const DOMAIN_RANDAO_SECRET = "randao-secret-v1";
// ⚠ KEY-DERIVED TAGS — these derive from the USER'S SEED, not the chain: a reroll does NOT reset
// them, and renaming them silently orphans every derived account / shielded note. FROZEN FOREVER
// (they are invisible to users); a rename would require explicit migration code, never a sed.
const DOMAIN_HD_ACCOUNT = "hd-account-v1";        // child-account key derivation
const DOMAIN_SHIELD_NSK = "shield-nsk-v1";        // RETIRED with the legacy pool (G6); kept so the tag is never reused
// THE WIDE POOL'S KEY COMES FROM ITS OWN DOMAIN, AND IS FOUR LANES (review 2026-09-24). Every legacy (non-ZK)
// proof published the v1 key; reusing it for the wide pool would hand anyone holding an old proof the new spend key.
const DOMAIN_SHIELD_NSK_WIDE = "shield-nsk-v2";   // RETIRED with the wide pool (G6); kept so the tag is never reused
// THE STWO POOL'S KEY COMES FROM ITS OWN DOMAIN TOO (review 2026-10-11). It was the v2 digest taken whole, i.e. the wide
// key's four lanes before reduction: any leak of a wide witness (the v1 precedent above) would have handed over every
// Stwo note of the same wallet. Set while the Stwo pool is dormant and empty, so no note was ever made under the old form.
const DOMAIN_SHIELD_NSK_STWO = "shield-nsk-stwo-v1";
const DOMAIN_FORUM_LOGIN = "forum-login-v1";      // forum login challenge (matches forum/server.py)
const DOMAIN_LAND_LOGIN = "land-login-v1";        // Land world login challenge (matches scripts/land_server.py DOMAIN)
// MIN_TX_FEE is imported above.
// Blocks to delay a flexibly-landing tx's earliest inclusion (min_block = tip + this) so it gossips to
// every producer before any may include it -> identical mempools -> byte-identical blocks -> the node
// fast-forward always hits (steady block_time). Mirror of protocol.TX_INCLUSION_DELAY.
// IMPORTED from /protocol.js (above). It was a hand-maintained mirror that sat at 2 while protocol.py moved to 8:
// the browser stamped min_block = tip + 2, producers that had not yet seen the tx rejected it as too early, and a
// send looked like an intermittent network fault rather than a constant mismatch.
// GENEROUS landing headroom for a FLEXIBLY-landing tx (value send, blob/collect, bridge, dividend_withdraw):
// max_block = tip + this, so the tx may be mined anywhere in [min_block, max_block] and does not expire (and
// re-gossip-flood "Target block too low") before a producer includes it. Kept below the tip+360 mempool cap.
// protocol.TX_TARGET_MARGIN, imported. (Exact-landing txs — bond/unbond/register/governance — do NOT use it.)
// BOND_UNLOCK_DELAY (imported): blocks a bond stays locked after an unbond request (= 1 day at 6s).
// No per-identity bond cap (protocol.py, removed 2026-08-25): bonded weight is linear in stake, so autoBond()
// below compounds without an upper stop. (The old BOND_CAP was per key and only ever idled honest miners' coins.)
// ALIAS_REGISTRATION_FEE (imported): the 0.001 NADO anti-squat fee for `alias` register.
const AUTO_BOND_MIN_RAW = BigInt(P.AUTO_BOND_MIN_RAW);  // protocol.py: dust floor for an auto-bond (0.001 NADO)

/* ----------------------------------------------------------------------------------------------
 * Dependency loading: @noble/hashes (blake2b) + @noble/post-quantum (ML-DSA-44) as ESM from a CDN.
 * -------------------------------------------------------------------------------------------- */
let blake2b, bytesToHex, hexToBytes, ml_dsa44, ml_kem768;
// the other user-selectable signature schemes (doc/signature-schemes.md); undefined on a stale cached bundle, which
// schemeLib() reports instead of signing with the wrong scheme
let ml_dsa65, ml_dsa87, slh_dsa_sha2_128s, slh_dsa_sha2_128f, shake256;

// Optional, locally-vendored QR generator (static/vendor/qrcode.js). Loaded best-effort: if it is
// missing the Receive tab degrades to showing the address text instead of failing (NO runtime CDN).
let qrEncode = null;
async function loadQR() {
  try { const m = await import('./vendor/qrcode.js'); qrEncode = m.qrMatrix || null; }
  catch (e) { qrEncode = null; }
}

async function loadDeps() {
  // 1) LOCAL self-contained bundle (no internet needed) — all symbols from one vendored module.
  //    This is what makes the wallet WORK on a phone / restricted network where the CDN is blocked.
  try {
    const m = await import('./vendor/nado-crypto.js');
    blake2b = m.blake2b; bytesToHex = m.bytesToHex; hexToBytes = m.hexToBytes; ml_dsa44 = m.ml_dsa44;
    ml_kem768 = m.ml_kem768;   // ML-KEM-768 for messaging E2E (may be undefined on a stale cached bundle)
    ml_dsa65 = m.ml_dsa65; ml_dsa87 = m.ml_dsa87; slh_dsa_sha2_128s = m.slh_dsa_sha2_128s; slh_dsa_sha2_128f = m.slh_dsa_sha2_128f; shake256 = m.shake256;
    if (blake2b && ml_dsa44) return;
  } catch (e) { /* fall through to CDN */ }
  // 2) CDN fallback (esm.sh, then jsdelivr) only if the local bundle isn't served.
  const cdns = [
    (pkg) => `https://esm.sh/${pkg}`,
    (pkg) => `https://cdn.jsdelivr.net/npm/${pkg}/+esm`,
  ];
  let lastErr;
  for (const build of cdns) {
    try {
      const [hb, hu, pq, pk, slh, h3] = await Promise.all([
        import(build("@noble/hashes@1.4.0/blake2b")),
        import(build("@noble/hashes@1.4.0/utils")),
        import(build("@noble/post-quantum@0.2.0/ml-dsa")),
        import(build("@noble/post-quantum@0.2.0/ml-kem")),
        import(build("@noble/post-quantum@0.2.0/slh-dsa")),
        import(build("@noble/hashes@1.4.0/sha3")),
      ]);
      ml_dsa65 = pq.ml_dsa65; ml_dsa87 = pq.ml_dsa87; slh_dsa_sha2_128s = slh.slh_dsa_sha2_128s; slh_dsa_sha2_128f = slh.slh_dsa_sha2_128f; shake256 = h3.shake256;
      blake2b = hb.blake2b;
      bytesToHex = hu.bytesToHex;
      hexToBytes = hu.hexToBytes;
      ml_kem768 = pk.ml_kem768;   // ML-KEM-768 (FIPS 203) for messaging E2E encryption
      // ML-DSA-44 (FIPS 204). @noble's DEFAULT sign/verify interoperate both ways with the node's
      // dilithium-py ML-DSA-44 *internal* mode (same 32-byte seed -> identical 1312-byte pubkey).
      ml_dsa44 = pq.ml_dsa44;
      return;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

/* ----------------------------------------------------------------------------------------------
 * Canonical encoding  (== Python json.dumps sort_keys, compact, ensure_ascii) — BigInt-safe.
 * -------------------------------------------------------------------------------------------- */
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
    if (c < 0x20 || c > 0x7e) {
      out += "\\u" + c.toString(16).padStart(4, "0");
    } else {
      out += s[i];
    }
  }
  return out + '"';
}

function canonicalize(data) {
  if (data === null || data === undefined) return "null";
  const t = typeof data;
  if (t === "boolean") return data ? "true" : "false";
  if (t === "bigint") return data.toString();
  if (t === "number") {
    if (!Number.isFinite(data) || !Number.isInteger(data))
      throw new Error("canonical encoding forbids floats / non-finite numbers: " + data);
    if (!Number.isSafeInteger(data))
      throw new Error("integer exceeds 2^53; pass it as a BigInt for an exact match");
    return String(data);
  }
  if (t === "string") return jsonEscapeAscii(data);
  if (Array.isArray(data)) {
    let out = "[";
    for (let i = 0; i < data.length; i++) {
      if (i) out += ",";
      out += canonicalize(data[i]);
    }
    return out + "]";
  }
  if (t === "object") {
    const keys = Object.keys(data).sort();
    let out = "{";
    for (let i = 0; i < keys.length; i++) {
      if (i) out += ",";
      out += jsonEscapeAscii(keys[i]) + ":" + canonicalize(data[keys[i]]);
    }
    return out + "}";
  }
  throw new Error("unsupported type in canonical encoding: " + t);
}

const _enc = new TextEncoder();
function canonicalBytes(data) { return _enc.encode(canonicalize(data)); }

function blake2bHash(data, size = 32) {
  return bytesToHex(blake2b(canonicalBytes(data), { dkLen: size }));
}
function blake2bHashLink(a, b, size = 32) { return blake2bHash([a, b], size); }

/* ----------------------------------------------------------------------------------------------
 * Addresses, keys, registration PoW
 * -------------------------------------------------------------------------------------------- */
// `alg`: the key's signature scheme (absent / "mldsa44" = the address exactly as before). Any other scheme's address
// commits to it — ops/address_ops.address_body_v2, byte for byte: [domain, alg, key] instead of [domain, key].
function makeAddress(pubHex, prefix = ADDR_PREFIX, alg = undefined) {
  const pk = String(pubHex).toLowerCase();
  const body = prefix + (prefix === ADDR_PREFIX
    ? blake2bHash(alg && alg !== SIG_ML44 ? [DOMAIN_ADDRESS_V2, alg, pk] : [DOMAIN_ADDRESS_V2, pk], ADDR_BODY / 2)
    : pubHex.slice(0, ADDR_BODY));
  return body + blake2bHash(body, ADDR_CK);
}

/* ---- USER-SELECTABLE SIGNATURE SCHEMES (protocol.py; doc/signature-schemes.md) -------------------------------------
 * An account signs with ML-DSA-44 unless it was created with another offered scheme. Every key is still ONE 32-byte
 * seed, so the recovery phrase restores it; the scheme's expansion is native/pqsig/src/lib.rs's, mirrored here:
 *   ML-DSA-65/87   the seed is FIPS 204's xi (as ML-DSA-44)
 *   SLH-DSA-128s   (SK.seed, SK.prf, PK.seed) = SHAKE256("NADO/sig/slh-dsa-sha2-128s/keygen" || seed)[0..48]
 *   SLH-DSA-128f   the same with "NADO/sig/slh-dsa-sha2-128f/keygen" — the FAST set (~0.3 s a signature against ~8 s,
 *                  for 17,088 bytes; protocol.py "SLH-DSA-SHA2-128f"), live from SLHDSA128F_HEIGHT
 * tests/test_every_signature_scheme_derives_one_key_in_every_stack.mjs pins the public keys against the node's.
 * A key of another scheme carries `alg` on the keypair object; ML-DSA-44 keypairs carry none (as on the wire). */
const SIG_ML44 = "mldsa44";
const SIG_DST_SLH = "NADO/sig/slh-dsa-sha2-128s/keygen";
const SIG_DST_SLH_F = "NADO/sig/slh-dsa-sha2-128f/keygen";
const SIG_NAMES = { mldsa44: "ML-DSA-44", mldsa65: "ML-DSA-65", mldsa87: "ML-DSA-87", slhdsa128s: "SLH-DSA-128s", slhdsa128f: "SLH-DSA-128f" };
const SIG_SLH = new Set(["slhdsa128s", "slhdsa128f"]);   // the hash-based (FIPS 205) schemes: 16 bytes of opt_rand, a SHAKE keygen
// May the wallet offer `alg` now? Every scheme the chain lists, but SLH-DSA-128f only from its height (protocol.sig_scheme_live)
function schemeLive(alg) {
  if (alg !== "slhdsa128f") return true;
  const h = Number(P.SLHDSA128F_HEIGHT), tip = Number(state.latest);
  return Number.isFinite(h) && Number.isFinite(tip) && tip >= h;
}
function schemeLib(alg) {
  const lib = (!alg || alg === SIG_ML44) ? ml_dsa44
    : ({ mldsa65: ml_dsa65, mldsa87: ml_dsa87, slhdsa128s: slh_dsa_sha2_128s, slhdsa128f: slh_dsa_sha2_128f })[alg];
  if (!lib || (SIG_SLH.has(alg) && !shake256)) throw new Error(i18("sig.noLib", "This page cannot sign with {s} — reload it.", { s: SIG_NAMES[alg] || alg }));
  return lib;
}
// what the scheme's keygen is fed: the seed itself (ML-DSA's xi), or SHAKE256(dst || seed)[0..48] for SLH-DSA
function schemeKeygenInput(alg, seed) {
  if (!SIG_SLH.has(alg)) return seed;
  const dst = _enc.encode(alg === "slhdsa128f" ? SIG_DST_SLH_F : SIG_DST_SLH), buf = new Uint8Array(dst.length + seed.length);
  buf.set(dst); buf.set(seed, dst.length);
  return shake256(buf, { dkLen: 48 });
}
function schemeKeygen(alg, seed) {
  // .slice(): noble's SLH-DSA keygen ZEROES the secret part (SK.seed, SK.prf) of the buffer it is given — a reused
  // buffer would derive another key the next time (found by the interop test, 2026-10-25; pinned there)
  return schemeLib(alg).keygen(schemeKeygenInput(alg, seed).slice());
}
// hedged: ML-DSA's own randomness; SLH-DSA's opt_rand is 16 fresh bytes (FIPS 205 hedged variant)
function schemeSign(alg, secretKey, m) {
  const lib = schemeLib(alg);
  return SIG_SLH.has(alg) ? lib.sign(secretKey, m, crypto.getRandomValues(new Uint8Array(16))) : lib.sign(secretKey, m);
}
// false on ANY malformed input, as the node's signatures.verify (noble THROWS on a signature of another length — e.g. one
// SLH-DSA set's signature against the other's key, found by the cross-stack test 2026-12-09)
function schemeVerify(alg, publicKey, m, sig) { const lib = schemeLib(alg); try { return lib.verify(publicKey, m, sig) === true; } catch (e) { return false; } }
// What each scheme costs, in one line for both pickers (adding an account, switching its key). SLH-DSA's two sets differ in
// time, not safety: 128s signs in ~8 s, 128f in ~0.3 s (measured 2026-12-09 in this page's library), 128f's signature larger
function schemeNote(a) {
  const n = ((P.SIG_SCHEME_SIZES || {})[a] || [0, 0, 1])[2];
  return a === SIG_ML44 ? i18("sig.note44", "Default. Smallest signatures, works everywhere in the wallet.")
    : a === "slhdsa128f" ? i18("sig.noteSlhF", "Hash-based: safe even if lattice schemes are broken. Signs in under a second. Largest signatures — fees x{n}.", { n })
    : a === "slhdsa128s" ? i18("sig.noteSlhS", "Hash-based: safe even if lattice schemes are broken. Signing takes several seconds. Fees x{n}.", { n })
    : i18("sig.noteMl", "Higher security level than ML-DSA-44. Fees x{n}.", { n });
}
function schemeOf(w) { return (w && w.alg) || SIG_ML44; }
// the fee floor a PAYING tx of this scheme must meet (protocol SIG_SCHEME_SIZES[alg][2] x MIN_TX_FEE); exempt stays 0
function schemeFee(alg, fee) {
  const units = ((P.SIG_SCHEME_SIZES || {})[alg || SIG_ML44] || [0, 0, 1])[2];
  return fee ? Math.max(Number(fee), MIN_TX_FEE * units) : fee;
}
// Surfaces the chain verifies with ML-DSA-44 only (protocol SIG_ML44_ONLY_RECIPIENTS: mining and its stake, messaging,
// legacy claims — and forum sign-in): an account of another scheme is told so instead of signing something no node
// will accept. (Auth configs and multisig membership take every offered scheme from SIG_SCHEME_KEYS_HEIGHT.)
// EVERY SCHEME FOR EVERY SURFACE (protocol SIG_EVERYWHERE_HEIGHT, issue #219 — operator 2026-12-06: "you added multiple
// schemes into the system and have not pulled them through the system?"): from that height an account of any offered
// scheme mines, stakes, sends encrypted messages and signs in to the forum; only a legacy claim stays ML-DSA-44.
function sigEverywhereLive() {
  const h = Number(P.SIG_EVERYWHERE_HEIGHT);
  return Number.isFinite(h) && state.latest != null && state.latest >= h;
}
function ml44OnlyKinds() { return sigEverywhereLive() ? (P.SIG_ML44_ONLY_AFTER || ["legacy_claim"]) : (P.SIG_ML44_ONLY_RECIPIENTS || []); }
function ml44Only(w, what) {
  if (schemeOf(w) === SIG_ML44 || sigEverywhereLive()) return false;
  log("warn", i18("sig.ml44Only", "{what} needs an ML-DSA-44 account — this one signs with {s}. Switch to your Main account for it.",
    { what, s: SIG_NAMES[schemeOf(w)] || schemeOf(w) }));
  return true;
}
function legacyAddress(pubHex) { const body = ADDR_PREFIX + pubHex.slice(0, ADDR_BODY); return body + blake2bHash(body, 2); }

// MAIN IS HASH-BASED FOR A NEW WALLET (operator 2026-12-09: hash-based signatures by default, after "Add SLH-DSA-128f
// first"): a wallet made from now on derives Main as SLH-DSA-128f from its master seed; one made before keeps ML-DSA-44.
// The persisted wallet carries `alg` (absent = ML-DSA-44, as on the wire), and every path that re-derives Main reads it
// (mainAlg) — unlock, encryption, the key file, the address self-heal, account index 0. INVARIANT: never derive Main as
// keypairFromPriv(master) alone; a 128f wallet would come back as another address (the ML-DSA-44 one of the same seed).
const MAIN_DEFAULT_ALG = "slhdsa128f";
function mainDefaultAlg() { return (P.SIG_SCHEMES_OFFERED || []).includes(MAIN_DEFAULT_ALG) ? MAIN_DEFAULT_ALG : undefined; }
function mainAlg() { const w = loadWallet(); const a = w && w.alg; return SIG_NAMES[a] && a !== SIG_ML44 ? a : undefined; }
// The recovery phrase does not say which scheme its Main was made with: the chain does. The Main that has an account
// (128f first — the newer wallets — then ML-DSA-44); neither yet (a phrase never used) gives the default. A key file and
// an encrypted backup name it exactly (main_alg / alg / the address they were saved with) and never reach this.
async function mainKeypairForSeed(seedHex) {
  const f = mainDefaultAlg() ? keypairFromPriv(seedHex, MAIN_DEFAULT_ALG) : null, m44 = keypairFromPriv(seedHex);
  const has = async (kp) => { try { const a = await getAccount(kp.address); return !!(a && a.address === kp.address); } catch (e) { return false; } };
  if (f && await has(f)) return f;
  if (await has(m44)) return m44;
  return f || m44;
}
// Main under the scheme a saved artifact names: an explicit alg, else the one whose address matches `address`.
function mainKeypairNamed(seedHex, alg, address) {
  if (SIG_NAMES[alg] && alg !== SIG_ML44) return keypairFromPriv(seedHex, alg);
  if (address && mainDefaultAlg()) { const f = keypairFromPriv(seedHex, MAIN_DEFAULT_ALG); if (f.address === address) return f; }
  return keypairFromPriv(seedHex);
}

function newKeypair(alg = undefined) {
  // The private key is a 32-byte SEED; the public key derives from it (ML-DSA-44 unless `alg` names another scheme).
  return keypairFromPriv(bytesToHex(crypto.getRandomValues(new Uint8Array(32))), alg);
}

// `alg` DEFAULTS TO ML-DSA-44 ON PURPOSE: auth signer children, recovery keys, invite keys and the self-test call this
// for keys the chain verifies as ML-DSA-44 only. A wallet account of another scheme passes its own (accountKeypair,
// the persisted master's `alg`).
function keypairFromPriv(privHex, alg = undefined) {
  privHex = (privHex || "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(privHex)) throw new Error("private key (seed) must be 64 hex chars (32 bytes)");
  const a = alg && alg !== SIG_ML44 ? alg : undefined;
  const { publicKey } = schemeKeygen(a, hexToBytes(privHex));
  const pubHex = bytesToHex(publicKey);
  const kp = { privateKey: privHex, publicKey: pubHex, address: makeAddress(pubHex, ADDR_PREFIX, a) };
  if (a) kp.alg = a;
  return kp;
}

// ---- HD ACCOUNTS: multiple addresses from ONE master seed / recovery phrase -----------------------
// Your master seed (the 32-byte ML-DSA seed behind your recovery phrase) is account "Main". Extra accounts
// are DERIVED from it deterministically, so the single recovery phrase restores them all. Only the MASTER is
// ever persisted / encrypted / exported; switching accounts is just an in-memory signing view (switching
// never writes localStorage, so a derived key can never overwrite the stored master). Derivation is
// domain-tagged + canonical-JSON, so any wallet — and the node's Python `blake2b_hash` — reproduces the
// same child addresses for recovery.
const LS_HD_COUNT = "nado_hd_accounts";     // how many DERIVED accounts (beyond Main) the user has added
function hdCount() { return Math.max(0, parseInt(localStorage.getItem(LS_HD_COUNT) || "0", 10) || 0); }
// A DERIVED ACCOUNT MAY SIGN WITH ANOTHER SCHEME (doc/signature-schemes.md): the scheme is chosen when the account is
// added and kept per index in LS_HD_ALGS (absent = ML-DSA-44; Main's is the persisted wallet's own, mainAlg). Its seed
// is domain-separated by the scheme — [domain, master, index, alg] — so no seed ever serves two schemes, and an
// ML-DSA-44 child keeps exactly the seed it always had. The key file carries the map (downloadKeyFile hd_algs).
const LS_HD_ALGS = "nado_hd_algs";
function hdAlgs() {
  try { const v = JSON.parse(localStorage.getItem(LS_HD_ALGS) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }
  catch (e) { return {}; }
}
function hdAlg(index) { if (index === 0) return mainAlg(); const a = hdAlgs()[String(index)]; return SIG_NAMES[a] && a !== SIG_ML44 ? a : undefined; }
function setHdAlg(index, alg) {
  const m = hdAlgs();
  if (alg && alg !== SIG_ML44) m[String(index)] = alg; else delete m[String(index)];
  try { localStorage.setItem(LS_HD_ALGS, JSON.stringify(m)); } catch (e) {}
}
function accountChildSeed(masterHex, index, alg = undefined) {
  return blake2bHash(alg && alg !== SIG_ML44 ? [DOMAIN_HD_ACCOUNT, masterHex, index, alg] : [DOMAIN_HD_ACCOUNT, masterHex, index], 32);
}
function accountKeypair(masterHex, index) {
  const alg = hdAlg(index);
  return keypairFromPriv(index === 0 ? masterHex : accountChildSeed(masterHex, index, alg), alg);
}
function masterSeedOf() { return state.masterSeed || (state.wallet && state.wallet.privateKey) || null; }
// ---- SHADOW ACCOUNTS: one private account per dApp, unlinkable to this wallet (2026-10-18) ------------------------
// "Use apps privately" for an app signs that app's requests with an account derived from the MASTER seed and the app's
// origin — so the recovery phrase restores it, every game sees a different player, and nothing on chain ties it to
// this wallet: it is FUNDED from the Stwo pool by a relayed spend (a spend's fee_to: the relay is paid by
// the spend's fee, the payout goes to the shadow address) and RETURNS to the pool by its own deposit. Its activity is
// public (it is an ordinary account); the link to the wallet is what is hidden. Wallet-only derivation, like the HD
// accounts above; the seed never leaves the device.
const DOMAIN_HD_SHADOW = "hd-shadow-v1";
const LS_SHADOW = "nado_shadow_origins";          // origins this wallet plays privately (JSON array)
function shadowOrigins() {
  try { const v = JSON.parse(localStorage.getItem(LS_SHADOW) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; }
  catch (e) { return []; }
}
function shadowOn(origin) { return !!origin && shadowOrigins().includes(origin); }
function setShadowOn(origin, on) {
  const cur = shadowOrigins().filter((o) => o !== origin);
  if (on) cur.push(origin);
  try { localStorage.setItem(LS_SHADOW, JSON.stringify(cur)); } catch (e) {}
}
function shadowKeypair(origin) {
  const m = masterSeedOf();
  return m && origin ? keypairFromPriv(blake2bHash([DOMAIN_HD_SHADOW, m, String(origin)], 32)) : null;
}
// the account that signs for `origin`: its shadow account when the user plays it privately, else the active account
function signerFor(origin) { return (shadowOn(origin) && shadowKeypair(origin)) || state.wallet; }
// every origin whose shadow account may hold value (private ones now, plus the official games, for a restore)
function shadowCandidateOrigins() { return [...new Set([...shadowOrigins(), ...EXEC_SIGN_ALLOW])]; }
// THE SCHEME THAT SIGNS, PER ACCOUNT (#216): an account may have been switched to sign with another scheme than it was made
// with, so the bar labels each one by what signs for it — the active account from its live signer, the others from the
// last time authSync saw them (chain-scoped: an auth config belongs to one chain). LS_HD_ALGS stays the scheme each
// account was MADE with: it derives the address and is never rewritten by a switch.
const LS_HD_SIGN_ALGS = "nado_hd_sign_algs_v1";
function hdSignAlg(i) { const v = (lsChainGet(LS_HD_SIGN_ALGS, {}) || {})[String(i)]; return SIG_NAMES[v] ? v : undefined; }
function setHdSignAlg(i, alg) {
  const m = lsChainGet(LS_HD_SIGN_ALGS, {}) || {}, made = hdAlg(i) || SIG_ML44, a = alg || SIG_ML44;
  if (a === made) delete m[String(i)]; else m[String(i)] = a;
  lsChainSet(LS_HD_SIGN_ALGS, m);
}
function accountLabel(i) {
  const base = i === 0 ? i18("acct.main", "Main") : i18("acct.n", "Account {n}", { n: i + 1 });
  const sa = i === (state.activeIdx || 0) && state.wallet ? schemeOf(state.wallet) : (hdSignAlg(i) || hdAlg(i) || SIG_ML44), a = sa === SIG_ML44 ? undefined : sa;
  return a ? base + " · " + SIG_NAMES[a] : base;
}
// Keep the HD layer consistent with state.wallet. A wallet (re)loaded by unlock/import/boot is ALWAYS the
// master on account 0 — its address won't match our expected active-account address — so re-anchor to it.
function hdSync() {
  if (!state.wallet) return;
  if (state.masterSeed == null || state.wallet.address !== state._hdExpectedAddr) {
    state.masterSeed = state.wallet.privateKey;
    state.activeIdx = 0;
    state._hdExpectedAddr = state.wallet.address;
  }
}
function switchAccount(i) {
  const master = masterSeedOf();
  if (master == null) return;
  i = Math.max(0, Math.min(hdCount(), i | 0));
  // THE COLLECTING LOOP FOLLOWS THE ACCOUNT (operator 2026-09-29: "when i switch to Account 2 and back to Main, it
  // wrongly shows 'start collecting'"). The loop runs for ONE address; on an unregistered account it halts for
  // registration, and switching back never restarted it, so a registered, collecting Main sat on the idle button.
  // Pause it for the old account (the persisted intent survives, exactly as a lock does) and resume it below for the
  // new one: a registered account goes straight back to Collecting, an unregistered one shows Register.
  const resume = localStorage.getItem(LS_MINING) === "1";
  if (state.mining || state.starting) pauseMining();
  const kp = accountKeypair(master, i);
  state.masterSeed = master;              // preserve the master; state.wallet becomes the derived signer
  state.wallet = kp;
  state.activeIdx = i;
  state._hdExpectedAddr = kp.address;      // so hdSync won't mistake this switch for an external reload
  // NEVER persistWallet here — LS_WALLET must stay the master seed so one phrase restores every account.
  state.authAcct = null;
  state._authReady = null;                 // the new account's signer is not known yet (authReady)
  showWalletUI();
  refreshDashboard().catch(() => {});
  if (resume) startMining();
  else if (!state.pollTimer) startPollLoop();            // else at least keep the dashboard live
}
async function addAccount() {
  const n = hdCount() + 1;
  let alg;
  // SIG_SCHEMES_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): every account picks its scheme when it is added
  // ONE CHOICE, DEFAULT FIRST: most people never need another scheme; the picker says what each one costs
  const offered = (P.SIG_SCHEMES_OFFERED || [SIG_ML44]).filter((a) => SIG_NAMES[a] && schemeLive(a));
  alg = await uiChoose({
    title: i18("sig.pickTitle", "Signature scheme for the new account"),
    body: i18("sig.pickBody2", "Every scheme here is post-quantum. The address keeps the scheme it is made with; the key that signs for it can be moved to another scheme later (Security → Account keys). To restore this account from your recovery phrase, add it again with the same scheme.")
      + " " + (sigEverywhereLive() ? i18("sig.tipAll2", "Every scheme mines, stakes, messages and signs in. SLH-DSA is hash-based: it survives a break of lattice cryptography.")
        : i18("sig.tip", "One wallet can hold accounts of different schemes: keep Main on ML-DSA-44 for mining and messaging, and put long-term savings on SLH-DSA, which survives a break of lattice cryptography.")),
    choices: offered.map((a) => ({ value: a, label: SIG_NAMES[a], note: schemeNote(a) })),
    confirmText: i18("acct.add", "+ Add"),
  });
  if (alg == null) return;
  localStorage.setItem(LS_HD_COUNT, String(n));
  setHdAlg(n, alg);
  switchAccount(n);
}
function renderAccountBar() {
  const bar = $("accountBar");
  if (!bar || !state.wallet) return;
  const count = hdCount(), active = state.activeIdx || 0;
  // REBUILD ONLY ON A CHANGE: this runs on every wallet refresh (showWalletUI, then again after authSync), and tearing
  // the picker down each time made it flicker for no reason (operator 2026-09-29).
  const sig = JSON.stringify([count, active, Array.from({ length: count + 1 }, (_, i) => accountLabel(i)), i18("acct.label", "Account")]);
  if (bar.dataset.sig === sig && bar.childElementCount) return;
  bar.dataset.sig = sig;
  bar.textContent = "";
  bar.style.cssText = "display:flex;gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap";
  const lbl = document.createElement("span");
  lbl.className = "small faint"; lbl.textContent = i18("acct.label", "Account");
  const sel = document.createElement("select");
  sel.setAttribute("aria-label", i18("acct.label", "Account"));
  sel.style.cssText = "width:auto;background:var(--bg);color:var(--txt);border:1px solid var(--border);border-radius:8px;padding:4px 8px;font-size:12px;font-family:var(--sans);color-scheme:dark";
  for (let i = 0; i <= count; i++) {
    const o = document.createElement("option");
    o.value = String(i); o.textContent = accountLabel(i);
    if (i === active) o.selected = true;
    sel.appendChild(o);
  }
  sel.onchange = () => switchAccount(parseInt(sel.value, 10));
  const add = document.createElement("button");
  add.className = "copy"; add.type = "button";
  add.textContent = i18("acct.add", "+ Add");
  add.title = i18("acct.addTip", "Derive a new address from your recovery phrase");
  add.onclick = addAccount;
  bar.appendChild(lbl); bar.appendChild(sel); bar.appendChild(add);
}

// Validate a recipient address byte-identically to ops/address_ops.validate_address: a canonical
// An address is ADDR_PREFIX + 42-hex pubkey body + a 4-hex blake2b checksum over everything-but-the-last-4
// (== 49 chars). A mistyped address fails the checksum and is rejected before any tx is built.
function validateAddress(addr) {
  addr = (addr || "").trim();
  if (!ADDR_RE.test(addr)) return false; // prefix + body + checksum hex
  return blake2bHash(addr.slice(0, -ADDR_CK * 2), ADDR_CK) === addr.slice(-ADDR_CK * 2);
}

// A NADO PAYMENT may go to a multisig account too (ops/address_ops.validate_address takes its prefix): Send refused one as
// "Invalid recipient", so the shared account the Multisig tab says to "fund like any address" could not be funded from
// it (found by the scheme-wallet walk, 2026-11-04). Only for plain NADO: a multisig account makes plain transfers only,
// so an asset, an allowance or a membership sent to one could never move — those keep validateAddress.
function validatePayee(addr) {
  addr = (addr || "").trim();
  if (validateAddress(addr)) return true;
  return MSIG_RE.test(addr) && blake2bHash(addr.slice(0, -ADDR_CK * 2), ADDR_CK) === addr.slice(-ADDR_CK * 2);
}

// ALIAS: a short human-readable name that resolves to an owner address on-chain. Client mirror of
// ops/alias_ops.valid_alias_name (3..32 chars, lowercase [a-z0-9_-], starts with a letter).
// case-insensitive on purpose: on-chain alias names are all-lowercase, and callers normalize with
// .toLowerCase() before resolving/sending — typing "Alice" must behave exactly like "alice".
// An alias is a NAME that is not address-shaped. The old test was `!ADDR_PRE_RE_I.test(s)` — a prefix
// check — and ADDR_PREFIX is "" since the debrand, so that regex is /^/ and matches EVERY string: the
// function returned false for every input, which silently broke alias REGISTRATION and every send-to-alias
// path. (Exactly the hazard ops/address_ops.is_address documents on the Python side: with an empty prefix
// `startswith(ADDRESS_PREFIX)` is true for everything, so the sniff must be replaced by a real test.)
// Address-shaped = exactly ADDR_LEN lowercase hex; an alias must start with a letter and may contain
// [a-z0-9_-], so the two are only ambiguous for an all-hex name of exactly that length — which the
// address test wins, since an address is what a user would mean by it.
const isAddressShaped = (s) => typeof s === "string" && s.length === ADDR_LEN && /^[0-9a-f]+$/i.test(s);
// RESERVED NAMES ARE NOT ALIASES. `faucet` and `bridge` are protocol-reserved recipients that take an
// ordinary positive-amount transfer (transaction_ops: "Faucet donation amount must be positive" /
// "Bridge deposit amount must be positive"), but they also match the alias shape — so the send path
// resolved them as aliases and refused with `Alias "faucet" is not registered.` Nobody can ever register
// them either, because they are reserved, so the lookup could never start succeeding.
// Kept to the names that genuinely accept a plain value transfer: every other reserved recipient
// (bond/unbond/register/attest/…) has its own flow and its own tx shape, and typing one into the send box
// should still be rejected rather than silently sent.
const SENDABLE_RESERVED = new Set(["faucet", "bridge"]);
const isSendableReserved = (s) => SENDABLE_RESERVED.has(String(s || "").trim().toLowerCase());
function looksLikeAlias(s) {
  return /^[a-z][a-z0-9_-]{2,31}$/i.test(s || "") && !isAddressShaped(s || "") && !isSendableReserved(s);
}
// i18n helper for dynamic (JS-set) strings — translates via i18n.js's window.t, English fallback.
// Before i18n.js has loaded, the English fallback still gets its {placeholders} filled: returning it raw rendered
// "via {h}" in the header of every fresh load that drew it early (betanet-8 walk, 2026-09-25).
function i18(k, fb, vars) {
  if (typeof window !== "undefined" && window.t) return window.t(k, fb, vars);
  return String(fb != null ? fb : k).replace(/\{(\w+)\}/g, (m, n) => (vars && vars[n] != null ? String(vars[n]) : m));
}
async function resolveAlias(name) {
  try {
    name = (name || "").trim().toLowerCase();   // registry names are all-lowercase
    const r = await fetch(relayBase() + "/resolve_alias?name=" + encodeURIComponent(name), { cache: "no-store" });
    const d = await r.json();
    const owner = d && d.owner ? d.owner : null;
    // A LYING RELAY CANNOT REDIRECT A PAYMENT (operator 2026-09-08: "make sure people cant host malicious relays"). Keys
    // never leave this page, so the one thing a hostile relay can do is answer wrongly — and an alias → address answer
    // is the only relay answer a user signs against. Away from home (failover or a pinned relay), the home relay must
    // agree; on disagreement the alias is treated as unresolved and the reason is logged.
    if (owner && relayBase() !== homeRelay()) {
      try {
        const r2 = await fetchWithTimeout(homeRelay() + "/resolve_alias?name=" + encodeURIComponent(name), { cache: "no-store" }, 8000);
        const d2 = await r2.json();
        if (d2 && d2.owner && d2.owner !== owner) {
          log("err", i18("log.aliasDisagree", "Relay {a} resolves \"{n}\" to a different address than your home relay — refusing. Switch relays before paying an alias.", { a: relayHost(relayBase()), n: name }));
          return null;
        }
      } catch (e) { /* home unreachable: the active relay's answer stands, and the confirm dialog shows the address */ }
    }
    return owner;
  } catch { return null; }
}
// SAME CHAIN, NOT JUST SAME CHAIN ID: before the wallet adopts a relay it did not load its code from, the relay's
// finalized block (60 below the lower of the two tips) must hash the same as the home relay's. A relay that serves a
// forged chain is refused; an unreachable home passes (there is nothing to compare, and the confirm dialogs still show
// every address and amount the user signs).
async function relayAgreesWithHome(url, candTip) {
  const home = homeRelay();
  if (!url || url === home) return true;
  let hs = null;
  try { hs = await fetchWithTimeout(home + "/status", { cache: "no-store" }, 6000).then((r) => r.json()); } catch (e) {}
  // HOME CANNOT BE ASKED — which is exactly when a failover happens. A candidate was then adopted on its own word
  // (audit 2026-09-25). Ask another pool relay instead: the candidate is used only if one of up to two others holds
  // the same finalized block. With no other relay to ask it is used as before (liveness over nothing at all).
  if (!hs || !Number(hs.latest_block_height)) return relayCorroborated(url, candTip);
  try {
    const n = Math.min(Number(hs.latest_block_height) || 0, Number(candTip) || 0) - 60;
    if (n <= 0) return true;
    const [a, b] = await Promise.all([url, home].map((base) =>
      fetchWithTimeout(base + "/get_block?number=" + n + "&hash_only=1", { cache: "no-store" }, 6000).then((r) => r.json()).then((d) => d && d.block_hash).catch(() => null)));
    if (a && b && a !== b) {
      log("err", i18("log.relayForked", "Relay {a} is on a different chain than your home relay (block {n} differs) — not using it.", { a: relayHost(url), n }));
      return false;
    }
  } catch (e) { /* no comparison possible */ }
  return true;
}
async function relayCorroborated(url, candTip) {
  const n = (Number(candTip) || 0) - 60;
  if (n <= 0) return true;
  const hashAt = (base) => fetchWithTimeout(base + "/get_block?number=" + n + "&hash_only=1", { cache: "no-store" }, 6000)
    .then((r) => r.json()).then((d) => (d && d.block_hash) || null).catch(() => null);
  const others = relayPool.list.map((c) => c.url).filter((u) => u !== url && u !== homeRelay()).slice(0, 2);
  if (!others.length) return true;
  const mine = await hashAt(url);
  if (!mine) return false;
  const theirs = await Promise.all(others.map(hashAt));
  if (theirs.some((h) => h === mine)) return true;
  log("err", i18("log.relayUncorroborated", "Relay {a} could not be confirmed by any other relay (block {n}) — not using it.", { a: relayHost(url), n }));
  return false;
}
// Live validation of the Send "to" field: a valid address, OR a registered alias (resolved
// against the node, so the ✗ clears once the alias exists). Guards against stale async results.
async function validateSendTo() {
 const v = ($("sendTo").value || "").trim().toLowerCase();
  if (!v) { setMsg("sendToMsg", "", null); return; }
  if (validatePayee(v)) { setMsg("sendToMsg", i18("sto.valid", "✓ valid address"), "ok"); return; }
  // A reserved recipient is valid as typed — looksLikeAlias already excludes these, but say so plainly
  // rather than falling through to "invalid", which is what a user sending to the faucet would have read.
  if (isSendableReserved(v)) {
    setMsg("sendToMsg", i18("sto.reserved", "✓ reserved name — sends directly to {n}", { n: v }), "ok"); return;
  }
  if (looksLikeAlias(v)) {
    setMsg("sendToMsg", i18("sto.resolving", "resolving alias…"), null);
    const owner = await resolveAlias(v);
    if (($("sendTo").value || "").trim().toLowerCase() !== v) return;   // input changed while resolving — ignore stale
    setMsg("sendToMsg", owner ? `${i18("sto.aliasPre","✓ alias →")} ${_abShort(owner)}` : `${i18("sto.aliasNoPre","✗ alias")} “${v}” ${i18("sto.aliasNoSuf","is not registered")}`, owner ? "ok" : "err");
    return;
  }
  setMsg("sendToMsg", i18("sto.invalid", "✗ invalid — a 46-char address, a registered alias, or a reserved name"), "err");
}

// ADDRESS BOOK: every recipient you send to (alias or address) is remembered in localStorage, offered
// as native autocomplete on the Send field (datalist) + clickable recent chips to reselect.
// ADDRESS BOOK: saved contacts [{addr,label}] (label = your nickname). Each contact also shows its on-chain
// @alias. Auto-saved on send + manually via ⭐ Save; rename/remove inline; feeds the Send recipient autocomplete.
const LS_ADDRBOOK = "nado_addrbook";
function addrBookLoad() {
  try {
    return JSON.parse(localStorage.getItem(LS_ADDRBOOK) || "[]")
      .map((x) => typeof x === "string" ? { addr: x, label: "" } : { addr: (x && x.addr) || "", label: (x && x.label) || "" })
      .filter((x) => x.addr);
  } catch { return []; }
}
function addrBookSave(book) { try { localStorage.setItem(LS_ADDRBOOK, JSON.stringify(book.slice(0, 100))); } catch (e) {} }
function addrBookAdd(addr, label) {
  addr = (addr || "").trim().toLowerCase();
  if (!addr) return;
  const book = addrBookLoad(), existing = book.find((x) => x.addr === addr);
  const keepLabel = (label || "").trim() || (existing && existing.label) || "";   // re-send must not wipe a label
  const rest = book.filter((x) => x.addr !== addr);
  rest.unshift({ addr, label: keepLabel });
  addrBookSave(rest); addrBookRender();
}
function addrBookRemove(addr) { addrBookSave(addrBookLoad().filter((x) => x.addr !== addr)); addrBookRender(); }
function addrBookSetLabel(addr, label) {
  const book = addrBookLoad(), e = book.find((x) => x.addr === addr);
  if (e) { e.label = (label || "").trim(); addrBookSave(book); addrBookRender(); }
}
const _abAlias = {};   // addr -> alias name ("" if none), resolved from chain
async function abResolveAliases(addrs) {
  await Promise.all([...new Set(addrs)].filter((a) => a && ADDR_PRE_RE.test(a) && !(a in _abAlias)).map(async (a) => {
    try { const r = await (await fetch(relayBase() + "/get_aliases_of?address=" + encodeURIComponent(a), { cache: "no-store" })).json(); _abAlias[a] = (r.aliases && r.aliases[0]) || ""; }
    catch { _abAlias[a] = ""; }
  }));
}
// Same rule as the SDK's shortAddr (static/nadodapp.js): drop the constant ADDRESS_PREFIX before truncating,
// or the head-slice is spent on the 7 characters every address shares. `slice(0, 10)` showed three
// distinguishing characters; this shows ten. Written out rather than imported because interface.js is a
// classic script, not an ES module — so the RULE is duplicated and must stay in step with the SDK.
const _abShort = (a) => ADDR_RE.test(a)
  ? a.slice(ADDR_PREFIX.length, ADDR_PREFIX.length + 6) + "…" + a.slice(-5)
  : a;
function _abRow(x) {
  const alias = _abAlias[x.addr] ? "@" + _abAlias[x.addr] : "", short = _abShort(x.addr);
  const name = x.label || alias || short;
  const sub = [alias && alias !== name ? alias : "", short !== name ? short : ""].filter(Boolean).join(" · ");
  const a = x.addr.replace(/"/g, "&quot;");
  return `<div class="ab-row"><a class="addrpick ab-name" data-to="${a}" title="Send to this contact">${escapeHtml(name)}</a>`
    + (sub ? `<span class="ab-sub faint">${escapeHtml(sub)}</span>` : "")
    + `<span class="ab-acts"><a class="ab-edit" data-abaddr="${a}" title="Rename">✎</a><a class="ab-del" data-abaddr="${a}" title="Remove">✕</a></span></div>`;
}
async function saveCurrentContact() {
  let to = ($("sendTo").value || "").trim().toLowerCase(); let alias = "";
  if (!to) { setMsg("sendMsg", "Enter an address or alias to save.", "err"); return; }
  if (!validateAddress(to) && !isSendableReserved(to) && looksLikeAlias(to)) {
    const owner = await resolveAlias(to);
    if (!owner) { setMsg("sendMsg", `Alias "${to}" is not registered.`, "err"); return; }
    alias = to; to = owner;
  }
  if (!validateAddress(to) && !isSendableReserved(to)) { setMsg("sendMsg", "Enter a valid address, a registered alias, or a reserved name to save.", "err"); return; }
  const label = await uiPrompt({ title: i18("ab.nameIt", "Name this contact (optional):"), placeholder: alias || "e.g. Alice" });
  if (label === null) return;
  addrBookAdd(to, (label || "").trim() || alias);
  setMsg("sendMsg", i18("ab.saved", "Saved to your address book."), null);
}
function addrBookRender() {
  const book = addrBookLoad();
  const dl = $("sendToBook");
  if (dl) dl.innerHTML = book.map((x) => `<option value="${x.addr.replace(/"/g, "&quot;")}">${escapeHtml(x.label || "")}</option>`).join("");
  const box = $("addrBook"); if (!box) return;
  if (!book.length) { box.innerHTML = '<span class="faint">No saved contacts yet — send to someone, or ⭐ Save an address.</span>'; return; }
  const paint = () => { box.innerHTML = '<div class="ab-head">📇 Address book</div>' + book.map(_abRow).join(""); };
  paint();
  abResolveAliases(book.map((x) => x.addr)).then(paint);
}

/* ----------------------------------------------------------------------------------------------
 * Transactions: build body, add txid (over the body incl. fee), then ML-DSA-44 sign(unhex(txid)).
 * -------------------------------------------------------------------------------------------- */
function randNonce(len = 8) {
  const a = "abcdefghijklmnopqrstuvwxyz";
  let s = "";
  const r = crypto.getRandomValues(new Uint8Array(len));
  for (let i = 0; i < len; i++) s += a[r[i] % 26];
  return s;
}

// PUBKEY-ONCE (#19): mirror the node's ops/transaction_ops.create_txid EXACTLY — the `public_key`
// is EXCLUDED from the txid preimage (it is a recoverable authentication witness bound to the
// sender address, not part of the tx identity). So the txid is identical whether or not the body
// carries the 1312-byte ML-DSA key, letting a later tx (heartbeat / established-sender send) omit it.
function createTxid(body) {
  const preimage = {};
  for (const k of Object.keys(body)) if (k !== "public_key") preimage[k] = body[k];
  return blake2bHash(preimage);
}

// `key`: the signing keypair (its `alg` names a scheme other than ML-DSA-44), or a bare seed hex = ML-DSA-44. A tx of
// SIGNING RUNS OFF THE MAIN THREAD (static/sign-worker.js; operator 2026-12-10 "the animations are all freezing heavily"):
// an SLH-DSA-128f signature is ~0.3 s of hashing on a desktop core and 1.5-2 s on a phone, and the wallet signs on its
// own every few minutes (epoch duty, dividend claims, auto-save) — inline, every animation and every tap froze for it.
// So finalizeTransaction is ASYNC and every builder's result is awaited (tests/test_signing_never_holds_the_page.mjs
// fails on an un-awaited build...Tx( call). A page whose worker cannot start signs inline, as before.
let _signer = null, _signSeq = 0;
const _signWait = new Map();
function _signerWorker() {
  if (_signer === false) return null;
  if (_signer) return _signer;
  try {
    _signer = new Worker("/static/sign-worker.js", { type: "module" });
    const fail = (why) => { _signer = false; for (const [, w] of _signWait) w.reject(new Error(why)); _signWait.clear(); };
    _signer.onerror = (e) => { if (e && e.preventDefault) e.preventDefault(); fail("signer unavailable"); };
    _signer.onmessageerror = () => fail("signer unavailable");
    _signer.onmessage = (e) => {
      const d = e.data || {}, w = _signWait.get(d.id);
      if (!w) return;
      _signWait.delete(d.id);
      if (d.broken) { _signer.terminate(); _signer = false; }
      d.sig ? w.resolve(d.sig) : w.reject(Object.assign(new Error(d.err || "signing failed"), { broken: !!d.broken }));
    };
    return _signer;
  } catch (e) { _signer = false; return null; }
}
// a verified signature from the worker; null when there is no worker (the caller signs inline)
async function _signOffThread(alg, kin, m) {
  const w = _signerWorker();
  if (!w) return null;
  const id = ++_signSeq;
  try {
    return await new Promise((resolve, reject) => { _signWait.set(id, { resolve, reject }); w.postMessage({ id, alg: alg || SIG_ML44, kin, m }); });
  } catch (e) {
    if (_signer === false || e.broken) return null;   // the worker could not run here: sign inline instead
    throw e;
  }
}
// another scheme names it in `alg` and a PAYING fee is lifted to that scheme's floor — both ride in the txid, so they
// are set first (ops/transaction_ops._seal, the same rule). A kind the chain verifies with ML-DSA-44 only is refused
// here rather than signed into a transaction no node accepts.
async function finalizeTransaction(draft, key, fee) {
  const privHex = typeof key === "string" ? key : key.privateKey;
  const alg = typeof key === "string" ? undefined : key.alg;
  if (alg && ml44OnlyKinds().includes(draft.recipient))
    throw new Error(i18("sig.ml44Only", "{what} needs an ML-DSA-44 account — this one signs with {s}. Switch to your Main account for it.",
      { what: draft.recipient, s: SIG_NAMES[alg] || alg }));
  const body = alg ? { ...draft, alg, fee: schemeFee(alg, fee) } : { ...draft, fee }; // fee is part of the signed body
  const txid = createTxid(body);  // public_key (if present in body) is excluded from this hash
  // Sign the message bytes M = unhex(txid) with the key the 32-byte seed expands to.
  const m = hexToBytes(txid), seed = hexToBytes(privHex);
  const off = await _signOffThread(alg, schemeKeygenInput(alg, seed).slice(), m);
  if (off) return { ...body, txid, signature: bytesToHex(off) };
  const { publicKey, secretKey } = schemeKeygen(alg, seed);
  // ML-DSA-44 signing is HEDGED (randomized). A rare bad hedge yields a signature that does NOT verify —
  // the node then rejects the tx with "Invalid signature" (seen intermittently on auto-bond). Verify our own
  // signature locally and re-sign until it checks out, so we never submit a non-verifying signature.
  // (static/sign-worker.js does the same loop.)
  let signature = null;
  for (let i = 0; i < 8; i++) {
    const sig = schemeSign(alg, secretKey, m);
    if (schemeVerify(alg, publicKey, m, sig)) { signature = bytesToHex(sig); break; }
  }
  if (!signature) throw new Error("could not produce a verifying signature — please retry");
  return { ...body, txid, signature };
}

// REGISTER is by definition an address's FIRST on-chain tx, so it MUST carry public_key — this is
// what establishes the sender's pubkey on-chain (the node stores it on first use) and lets every
// later tx omit it. Always include it here.
function buildRegisterTx(wallet, targetBlock, posw, timestamp, device) {
  const draft = {
    sender: wallet.address,
    recipient: "register",
    amount: 0,
    timestamp,
    // "" — or {"referrer": <the pending invite's sender>} (registerData). EVERY register this wallet builds goes
    // through here (first registration, renewal, helper hand-back, another device's statement), so the referrer can
    // not be missed on whichever path lands first. INVARIANT: never name this wallet itself (consensus refuses it).
    data: registerData(wallet.address),
    nonce: randNonce(),
    public_key: wallet.publicKey,
    max_block: targetBlock,
    chain_id: CHAIN_ID,
  };
  if (posw) draft.posw = posw;         // retired at gen 25 (ignored by validation); never sent by this wallet
  if (device) draft.device = device;   // the registration proof: hardware attestation over the anchor-bound challenge   // {att, cdj, rp}: hardware attestation over the anchor-bound challenge (doc/device-attestation.md)
  return finalizeTransaction(draft, wallet, 0);
}

// ON-CHAIN messaging key (fee-exempt identity tx): binds the sender's ML-KEM-768 pubkey to their account so
// peers can DM them by address/alias with NO off-chain prekey. Mirrors buildRegisterTx — the extra committed
// field is `kem_pub` (register's `posw`). public_key is included (pubkey-once stores it idempotently; it's
// excluded from the txid so its presence is free and always safe).
function buildMsgkeyTx(wallet, kemPubHex, targetBlock, timestamp, fee = 0) {
  const draft = {
    sender: wallet.address,
    recipient: "msgkey",
    amount: 0,
    timestamp,
    data: "",
    nonce: randNonce(),
    public_key: wallet.publicKey,
    max_block: targetBlock,
    chain_id: CHAIN_ID,
    kem_pub: kemPubHex,
  };
  return finalizeTransaction(draft, wallet, fee);
}

// The sequential proof hashes POSW_T (1,000,000) times in a chain. Route that through the WASM blake2b —
// byte-identical to the JS/Python blake2b (verified against the node's hash), so the proof still verifies —
// which is far faster than pure JS. Cached; falls back to the JS blake2b if WASM is unavailable.
let _wasmB2b;   // undefined = not yet tried; function = ready; null = unavailable
async function miningHashDeps() {
  if (_wasmB2b === undefined) {
    try { _wasmB2b = await initBlake2bWasm(); } catch (e) { _wasmB2b = null; }
    // Losing WASM is not a mild slowdown — measured, it is ~3.2M hashes/s vs ~0.07M, and the registration
    // proof has a fixed-length window to land in. On the JS path a registration simply cannot finish in
    // time, and the only symptom used to be a rejected tx. Name the cause once, up front.
    if (_wasmB2b === null) {
      log("err", i18("log.noWasm", "WebAssembly is unavailable in this browser — the proof-of-work falls " +
        "back to a ~45× slower path and registration will very likely time out. Try a browser with WASM " +
        "enabled (or disable any script blocker on this page)."));
    }
  }
  return { blake2b: _wasmB2b ? (b) => _wasmB2b(b) : blake2b, bytesToHex, hexToBytes };
}

// Fetch the PoSW anchor (hash of block max_block − POSW_ANCHOR_OFFSET — a finalized, stable block that
// the node derives identically), compute the non-parallelizable sequential proof, and build the register tx.
// The identity's binding mode from the relay's /get_account (`devbind: {mode, cls, live, epoch}`): "perm" + live means a
// hardware wallet vouches for it for life and renewals need no statement. Cached per poll (state.devbind) so the
// Register gate and the lease panel agree with the tx builder; a relay without the field reads as leased.
async function bindIsPermanent() {
  try {
    const acc = await getAccount(state.wallet.address);
    // ONLY OVERWRITE WHEN THE ANSWER CARRIES THE FIELD. A read that omits `devbind` (an older relay, or a
    // bundled endpoint that forgot to enrich it — the 2026-09-17 Hello-prompt bug) is not evidence that the
    // binding is gone, and treating it as such is what sent a permanently-bound identity into a device prompt.
    if (acc && "devbind" in acc) state.devbind = acc.devbind || null;
  } catch (e) { /* keep the last answer */ }
  return !!(state.devbind && state.devbind.mode === "perm" && state.devbind.live);
}
function bindDeviceName(cls) {
  return cls === "ledger" ? "Ledger" : cls === "trezor" ? "Trezor" : cls === "tpm" ? "Windows PC" : cls === "ek" ? "TPM chip" : cls === "android-key" ? "phone" : (cls || "device");
}
/// The freshest usable proof the enrolment helper left for THIS address on the current relay, or null.
///
/// ONE READER, TWO CALLERS. The registration flow polled for a dropped proof; the lease RENEWAL flow did
/// not, so an owner whose chip was enrolled by the helper pressed "Renew" and got a Windows Hello prompt —
/// a ceremony that chip cannot answer, that cannot be dismissed, and that was never going to succeed. The
/// proof they had just produced was sitting on the relay unread. Both paths now ask the same question here.
///
/// A drop is not a credential: consensus re-verifies the certify against the on-chain enrolment record and
/// the register is still signed by this wallet alone, so collecting one is safe in any mode. The worst a
/// junk drop can do is build a register that validation refuses — which is why every LIVE candidate is
/// returned newest-first rather than only the newest (a stray drop parked on top used to block the real
/// one underneath it).
async function helperDrops(tipHint) {
  try {
    const r = await fetch(relayBase() + "/node_attest_pickup?sender=" + encodeURIComponent(state.wallet.address),
                          { cache: "no-store" });
    const d = await r.json();
    const tipNow = Number(d.tip || tipHint || state.latest || 0);
    const cands = Array.isArray(d.drops) ? d.drops : (d.drop ? [d.drop] : []);
    // A drop is usable only while its max_block is still ahead of the tip: `register` lands EXACTLY at
    // max_block, so one that has passed can never be included and must not be built on.
    const live = cands.filter((b) => b && b.device && Number(b.max_block) > tipNow + 2);
    live.reverse();
    return live;
  } catch (e) { return []; }
}
// THE AUTOMATIC RENEWAL NEVER OPENS A DEVICE PROMPT ON ITS OWN (found 2026-10-27 by
// tests/test_every_identity_class_can_renew.py). maybeRenewLease fires on a timer, with no user gesture; when neither
// the statement-free, the signature nor the helper path applied it fell through to attestDevice — a create() the browser
// refuses without a gesture (so the lease simply lapsed: "unable to renew"), or, on a vouched-for wallet whose voucher
// had not dropped a proof yet, this device's own prompt or a device.required error every few minutes. Now the timer
// stops before the prompt with RenewNeedsTap and tells the owner the one thing that renews it: press Renew, or attest
// on the vouching device. A press (renewLeaseManually) arms the tap and goes through as before.
class RenewNeedsTap extends Error { constructor(m) { super(m); this.name = "RenewNeedsTap"; } }

async function computeRegisterTx(targetBlock, onProgress, requiredT, opts) {   // opts: { noPrompt } (the renewal timer)
  // gen 25: the registration proof IS the device attestation (doc/device-attestation.md). The sequential-work
  // proof was retired at the betanet-7 reroll; `requiredT` and `onProgress` stay in the signature for callers.
  const anchorNum = Math.max(0, targetBlock - POSW_ANCHOR_OFFSET);
  // A slow link (Cloudflare adds 1-4 s, a mobile carrier more) must not cost the user a device tap: the anchor read
  // gets rpcJSON's retry and a 25 s budget instead of a bare fetch (a Nigerian Android user got "relay unavailable"
  // five times in a row on 2026-09-08 while the relay was fine and his phone attested perfectly each time).
  let b = null;
  try { b = (await rpcJSON("/get_block?number=" + anchorNum, { timeout: 25000 })).data; } catch (e) { b = null; }
  const anchorHash = b && b.block_hash;
  if (!anchorHash) throw new RelayUnreachable("registration anchor block unavailable");
  if (onProgress) { try { onProgress(1, 1); } catch (e) {} }
  // BOUND FOR LIFE (doc/device-attestation.md §"Binding modes"): an identity whose devbind row is a live permanent binding
  // (Ledger / Trezor) renews its presence lease with a register tx that carries NO statement — the account key signs, no
  // cable, no prompt. The chain refuses it the moment the device is rebound elsewhere, and the next pass falls back to
  // the normal Register gate (a fresh statement is then the only way).
  if (await bindIsPermanent()) {
    log("ok", i18("bind.renewNoTap", "Renewed without a prompt — this identity is bound for life to its hardware wallet."));
    return buildRegisterTx(state.wallet, targetBlock, null, nowSeconds(), null);
  }
  // SIGNATURE RENEWAL (protocol.LEASE_ASSERT_CLASSES — a Windows Hello identity): the credential the statement bound signs
  // this block's challenge (navigator.credentials.get), ~200 bytes and no attestation prompt. The relay says whether the
  // chain holds the credential (`devbind.assert_ok`); the credential id was kept beside the wallet at the statement. Any
  // failure — no id, a cancelled prompt, a credential the OS forgot — falls through to a full statement below.
  if (state.devbind && state.devbind.assert_ok) {
    const credId = storedCredentialId(state.wallet.address);
    if (credId) {
      const a = await assertCredential(state.wallet.address, anchorHash, targetBlock, credId);
      if (a) {
        log("ok", i18("bind.renewSig", "Renewed with a Windows Hello confirmation — no attestation needed."));
        return buildRegisterTx(state.wallet, targetBlock, null, nowSeconds(), a);
      }
    }
  }
  // THE HELPER'S PROOF COUNTS FOR A RENEWAL, NOT ONLY A FIRST REGISTRATION. A chip enrolled by the
  // enrolment helper is a LEASED binding, so it is not covered by the permanent branch above and used to
  // fall straight through to WebAuthn — summoning a Windows Hello prompt that the chip cannot answer, on
  // a machine whose owner had just produced a perfectly good proof with the helper. Ask for it first.
  const drops = await helperDrops(targetBlock);
  if (drops.length) {
    const fresh = drops[0];
    state.pendingDrops = drops.slice(1);
    log("ok", i18("bind.renewFromHelper",
        "Renewing with the proof from the enrolment helper — no prompt needed."));
    return buildRegisterTx(state.wallet, Number(fresh.max_block), null, nowSeconds(), fresh.device);
  }
  if (opts && opts.noPrompt && !state.tapArmed) throw new RenewNeedsTap("a device prompt needs a tap");
  const device = await attestDevice(state.wallet.address, anchorHash, targetBlock);
  if (!device) {
    // SAY THE REAL REASON. attestDevice() has just stored the verdict (fmt none under Windows Hello VBS, no chain,
    // unbindable class, cancelled…); the generic sentence below buried it and a Windows user was told to "use a
    // Windows PC with a TPM" on a Windows PC (2026-09-07). The banner gets the specific hint whenever one exists.
    let st = null; try { st = readDeviceStatus(); } catch (e) {}
    const hint = (st && !st.ok) ? deviceHint(st) : "";
    throw new Error(hint || i18("device.required", "This device could not attest itself. The free lane and the dividend need an Android phone (12+), a Windows or Linux PC with a TPM 2.0, a Ledger or Trezor — or a statement from another device. Savings collecting needs no device at all: bond NADO and you produce blocks without one."));
  }
  return buildRegisterTx(state.wallet, targetBlock, null, nowSeconds(), device);
}

// THE CREDENTIAL ID, kept beside the wallet so a later renewal can ask THAT credential to sign (allowCredentials).
// Per-viewer convenience only: the chain overrules it — the relay's assert_ok says whether the credential exists on chain,
// and a get() that fails for any reason falls back to a full statement.
//
// SAVED ONLY WHEN A STATEMENT MADE WITH IT IS ACCEPTED (2026-10-22). It used to be saved the moment create() returned —
// before the pre-flight, before any relay saw it. A statement that never landed (cancelled, refused by the pre-flight or
// a node, expired) left this browser remembering a credential the chain never stored, and every later signature renewal
// signed with it: "signature renewal rejected: ES256 signature does not verify", on every renewal, with no way out. Held
// in memory until acceptedRegisterTx() sees the very statement (matched by its attestationObject) accepted. A statement
// accepted but never incorporated can still leave the two apart — healSignatureRenewal() below is the net for that.
let _pendingCred = null;
function storedCredentialId(address) {
  try { return localStorage.getItem("nado_cred_" + address) || null; } catch (e) { return null; }
}
function rememberCredentialId(address, rawId, att) {
  _pendingCred = { address, id: btoa(String.fromCharCode(...new Uint8Array(rawId))), att };
}
function acceptedRegisterTx(tx) {
  if (!_pendingCred || !tx || !tx.device || tx.device.att !== _pendingCred.att || tx.sender !== _pendingCred.address) return;
  try { localStorage.setItem("nado_cred_" + _pendingCred.address, _pendingCred.id); } catch (e) {}
  _pendingCred = null;
}
// THE CHAIN REFUSED A SIGNATURE RENEWAL (tx_validate "signature renewal …"): the saved credential is not the one the chain
// holds — any of the ways above, or a statement made since on another device. Forget it, so the next attempt attests
// with a full statement (which, once accepted, saves the credential that is then on chain). Returns true when it did.
function healSignatureRenewal(tx, message) {
  if (!tx || !tx.device || !tx.device.sig || !/signature renewal/i.test(message || "")) return false;
  try { localStorage.removeItem("nado_cred_" + tx.sender); } catch (e) {}
  log("warn", i18("bind.sigStale", "This browser's saved Windows Hello credential is not the one the chain holds — renewing with a full attestation instead."));
  return true;
}
async function assertCredential(sender, anchorHash, maxBlock, credIdB64) {
  if (!window.PublicKeyCredential || !navigator.credentials || !navigator.credentials.get) return null;
  try {
    const chalHex = blake2bHash([CHAIN_ID, sender, anchorHash, maxBlock]);   // the same challenge derivation as a statement
    const chal = new Uint8Array(chalHex.match(/../g).map((h) => parseInt(h, 16)));
    const id = Uint8Array.from(atob(credIdB64), (c) => c.charCodeAt(0));
    const cred = await navigator.credentials.get({ publicKey: {
      challenge: chal, rpId: location.hostname, timeout: 120000, userVerification: "preferred",
      allowCredentials: [{ type: "public-key", id }] } });
    const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
    return { ad: b64(cred.response.authenticatorData), cdj: b64(cred.response.clientDataJSON), sig: b64(cred.response.signature), rp: location.hostname };
  } catch (e) {
    log("info", i18("bind.sigFallback", "The saved credential could not sign — attesting with a full statement instead."));
    return null;
  }
}

// Ask the PLATFORM authenticator first (phone secure element, Windows Hello TPM, Touch ID) so a device that has one
// gets its own prompt instead of a chooser; if the platform refuses (no Windows Hello set up, no secure element),
// fall back to any authenticator (a security key still answers, but the network refuses its batch certificate — the hint says so).
// PLATFORMS THAT CANNOT ATTEST, DECIDED BEFORE ANY PROMPT (operator 2026-09-09: "the Mac ceremony"). Apple's platform
// authenticator returns a passkey with fmt "none" — no chain, refused by every node — and a browser with no platform
// authenticator would only offer a cross-device QR that cannot attest either. Both are STATIC verdicts: the ceremony
// can only waste the user's time and then fail. "" = go ahead and prompt.
async function platformAttestVerdict() {
  const ua = navigator.userAgent || "";
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  if (isIos || /Macintosh|Mac OS X/i.test(ua)) return "apple";
  try {
    if (window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable
        && !(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) return "unsupported";
  } catch (e) { /* the probe itself failing is not a verdict — let the prompt decide */ }
  return "";
}

async function createAttestedCredential(publicKey) {
  // THE ONE CHOKE POINT: registration, renewal and the setup-time "verify this device" all come through here, so the
  // refusal lives here too — a guard in only one caller left the setup path still opening a Touch ID prompt on a Mac.
  const verdict = await platformAttestVerdict();
  if (verdict) { const e = new Error(verdict); e.nadoVerdict = verdict; throw e; }
  // `hints: ["client-device"]` (WebAuthn L3) asks the browser for THIS machine's built-in authenticator — Windows
  // Hello, the phone's secure element — rather than a phone over hybrid or a roaming key. Advisory and ignored by
  // browsers that predate it, and it agrees with authenticatorAttachment "platform", so it can only ever narrow.
  // It does NOT stop a desktop password manager from claiming the ceremony (see passkeyManagerName): nothing in
  // WebAuthn lets a site say "not the password manager", which is why the refusal below has to explain itself.
  return await navigator.credentials.create({ publicKey: { ...publicKey, hints: ["client-device"],
    authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "discouraged", userVerification: "preferred" } } });
  // NO CROSS-PLATFORM RETRY (2026-09-10). This used to fall back to a create() with NO authenticatorAttachment when
  // the platform attempt threw — the full browser chooser. Every credential that chooser can produce is refused by
  // the network: a FIDO2 security key attests `packed` (a batch certificate, unbindable), a phone over hybrid and a
  // password manager attest nothing at all (fmt "none"). So it could only ever cost the user a second prompt and
  // then fail — the very thing platformAttestVerdict() exists to prevent for Apple. A hardware wallet has its own
  // path (attestVia ledger|trezor) and "Attest from another device" covers the phone.
}

// The well-known passkey MANAGERS, by AAGUID (verified against the passkey-authenticator-aaguids registry,
// 2026-09-10). None of them attests hardware — every sample we hold from all four is fmt "none", 125 of them — so a
// credential from one can never register, and the owner has to be told WHICH thing took the ceremony. All three
// Windows Hello AAGUIDs (08987058, 9ddd1817, 6028b017) are listed there under the single name "Windows Hello",
// which is the ecosystem agreeing with the consensus rule: the flavour split is not a real distinction.
const PASSKEY_MANAGERS = {
  "ea9b8d66": "Google Password Manager", "fbfc3007": "Apple Passwords",
  "d3452668": "Microsoft Password Manager", "d548826e": "Bitwarden",
};
function isWindowsHelloAaguid(ag) {
  return ag.startsWith("08987058") || ag.startsWith("9ddd1817") || ag.startsWith("6028b017");
}
function passkeyManagerName(ag) { return PASSKEY_MANAGERS[String(ag || "").slice(0, 8)] || ""; }

// GUIDE: the specific reasoning + exact steps for a verdict, shown under the Mining page's device line (2026-09-07,
// user: "we must add specific reasoning and guide to the web wallet"). One-line hints (deviceHint) stay for logs.
// THE ENROLMENT HELPER, OFFERED WHEREVER THE DIAGNOSIS IS. Returns the download block for THIS wallet's
// address, or "" when there is no address yet. The address rides in the filename the server sends, so the
// owner pastes nothing; the checksums are published beside it so verification does not depend on someone
// quoting a hash in a chat.
// ONE ACTION, NAMED FOR WHAT IT DOES, FOR THE PLATFORM IN FRONT OF US. A card that offers every option
// at once is a card that decides nothing: the owner of a Windows PC does not need to be told that Ledger
// and Trezor also exist before being shown the thing that will work on the machine they are holding.
// The other platform stays reachable, one line down and in small type, because being wrong about the
// platform must cost a glance rather than a dead end.
function renderMineFix(st) {
  const el = $("mineFix");
  if (!el) return false;
  const w = state.wallet;
  if (!w || !w.address || (st && st.ok)) { show("mineFix", false); el.innerHTML = ""; return false; }
  const ua = navigator.userAgent || "";
  const isWin = /Windows/i.test(ua);
  const isLinux = /Linux/i.test(ua) && !/Android/i.test(ua);
  // A phone or a Mac cannot run the helper at all — offering it there would be the same mistake in a
  // different direction, so those keep the existing guidance and this card stays hidden.
  if (!isWin && !isLinux) { show("mineFix", false); el.innerHTML = ""; return false; }
  const base = enrolBase() + "/download_enrol?address=" + encodeURIComponent(w.address);
  const primary = isWin ? base : base + "&os=linux";
  const otherHref = isWin ? base + "&os=linux" : base;
  const primaryLabel = isWin ? i18("fix.win", "Download for Windows") : i18("fix.linux", "Download for Linux");
  const otherLabel = isWin ? i18("fix.otherLinux", "Linux version") : i18("fix.otherWin", "Windows version");
  el.innerHTML =
    '<div class="card" style="text-align:left">'
    + '<b>' + escapeHtml(i18("fix.h", "Use this computer's security chip instead")) + '</b>'
    + '<div class="small faint" style="margin:4px 0 10px">'
    + escapeHtml(i18("fix.p", "Windows Hello cannot vouch for this PC, but its TPM still can. The helper proves the chip and leaves the proof here for you to confirm — nothing to paste, and your key never leaves this browser."))
    + '</div>'
    // FULL WIDTH, LIKE EVERY OTHER PRIMARY ACTION HERE (2026-09-18). As an inline-block it sat hugging the left
    // edge, sized to its own label, directly under a full-width "Start collecting" — so the one control that
    // unblocks a refused owner read as a minor link beside the button that had just failed them.
    + '<a class="btn primary" style="display:block;width:100%;box-sizing:border-box;text-align:center;text-decoration:none" href="' + escapeHtml(primary) + '" rel="noopener">'
    + escapeHtml(primaryLabel) + '</a>'
    + '<div class="small faint" style="margin-top:8px">'
    + '<a href="' + escapeHtml(otherHref) + '" rel="noopener">' + escapeHtml(otherLabel) + '</a>'
    + ' · <a href="' + escapeHtml(enrolBase() + "/static/nado-tpm-enrol.sha256") + '" rel="noopener">'
    + escapeHtml(i18("remote.dlHash", "checksums")) + '</a></div>'
    + '</div>';
  show("mineFix", true);
  return true;
}

function tpmHelperLinks() {
  if (!state.wallet || !state.wallet.address) return "";
  const base = enrolBase() + "/download_enrol?address=" + encodeURIComponent(state.wallet.address);
  return '<b>' + escapeHtml(i18("tpm.dlTitle", "This PC's security chip can vouch for you instead")) + '</b><br>'
    + escapeHtml(i18("remote.tpmOffer", "Or use this PC's security chip: if Windows Hello will not attest here, the enrolment helper proves the TPM directly and leaves the proof for this wallet to confirm.")) + '<br>'
    + '<a href="' + escapeHtml(base) + '" rel="noopener">' + escapeHtml(i18("remote.dlWin", "Download for Windows")) + '</a>'
    + ' · <a href="' + escapeHtml(base + "&os=linux") + '" rel="noopener">' + escapeHtml(i18("remote.dlLinux", "Download for Linux")) + '</a>'
    + ' · <a href="' + escapeHtml(enrolBase() + "/static/nado-tpm-enrol.sha256") + '" rel="noopener">' + escapeHtml(i18("remote.dlHash", "checksums")) + '</a>';
}

function deviceGuide(st) {
  if (!st || st.ok) return "";
  const ag = String(st.aaguid || "").replace(/-/g, "").toLowerCase();
  const fmt = st.fmt;
  // order matters (review 2026-09-07): a hardware wallet's own error, an unsupported browser and a cancelled prompt
  // are not "no attestation" cases and must not fall into the Windows/Android/Apple guides below
  if (fmt === "ledger") return (st.reason || "") + "\n\n" + i18("hw.guide.ledger", "");
  if (fmt === "trezor") return (st.reason || "") + "\n\n" + i18("hw.guide.trezor", "");
  if (st.reason === "unsupported") return i18("device.guide.none", "What happened: the credential came without a hardware attestation chain, so the network cannot verify the device or bind it to one identity.\n\nWhat is accepted: an Android 12+ phone (locked bootloader, Chrome) or a Windows PC whose Windows Hello key lives in a TPM 2.0.");
  if (/NotAllowedError|AbortError|cancel|abort/i.test(st.reason || "")) return i18("device.guide.cancelled", "The prompt was cancelled or timed out before the device answered. Press Start again and confirm the prompt on the device within a minute.");
  const ua = navigator.userAgent || "";
  const isWin = /Windows/i.test(ua), isAndroid = /Android/i.test(ua);
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1), isMac = /Macintosh/i.test(ua) && !isIos;
  // A REAL `tpm` STATEMENT OUTRANKS ITS AAGUID (2026-09-10). The two branches below key on the AAGUID alone, and an
  // Intel-PTT PC that produced a fully valid TPM statement under the "VBS" AAGUID 9ddd1817 was shown the Credential
  // Guard guide anyway — for two evenings, while the real refusal came from the node's (now widened) AAGUID rule.
  // fmt "tpm" means the TPM certified the credential key: never tell that owner their key is software or VBS.
  if (fmt === "tpm") return i18("device.guide.tpmRefused",
    "What happened: your TPM did vouch for this key — the statement carries a certificate chain to Microsoft's TPM root — but the network still refused it: {r}\n\n" +
    "If it says \"not the Windows Hello hardware authenticator\", the node has not updated to the rule that judges the TPM proof instead of the authenticator label; wait for the network to update and press Start again. Anything else (an expired certificate, a virtual TPM) is in the reason above.",
    { r: st.reason || "—" });
  // WHICH AUTHENTICATOR ANSWERED DECIDES WHICH GUIDE IS RIGHT (2026-09-10, second pass). A Windows PC with no chain
  // is NOT automatically an AIK problem: if a password manager claimed the ceremony, Windows Hello and the TPM were
  // never involved at all, and the AIK guide below sends the owner to run certreq over and over while Chrome keeps
  // handing the credential to Google Password Manager. Split on the AAGUID — Windows Hello (any flavour) means the
  // AIK guide, a known manager or any other id means this one.
  if (isWin && (fmt === "none" || !st.x5c) && ag && !isWindowsHelloAaguid(ag)) return i18("device.guide.pwManager",
    "What happened: the passkey was created by {m}, not by Windows Hello — so your TPM was never asked and the credential carries no hardware attestation. A password manager syncs its passkeys between devices, which is exactly what the network cannot accept: it has to see one machine's own chip vouch for the key. Your TPM is probably fine; nothing here is a TPM problem.\n\n" +
    "Fix A (easiest): open this wallet in Microsoft Edge and press Start there. Edge uses Windows Hello for passkeys by default.\n\n" +
    "Fix B (stay in Chrome): press Start, and when Chrome offers to save the passkey, do NOT accept the default. Look for \"Save another way\", \"Other options\" or the settings icon in that dialog and choose the entry that mentions Windows Hello (it may read \"Windows Hello or external security key\"). Confirm with your PIN or fingerprint.\n\n" +
    "If Chrome keeps going straight to the manager, delete this site's saved passkey from it first ({m}), then try again — Chrome re-offers whichever provider already holds a passkey for the site.\n\n" +
    "Note: this is not something the page can decide for you. WebAuthn gives a website no way to say \"not the password manager\", so the choice has to be made in the browser's own dialog.",
    { m: passkeyManagerName(ag) || i18("device.pwManagerGeneric", "a password manager") });
  // WINDOWS + NO CHAIN: THE AIK CERTIFICATE FIRST, VBS LAST (2026-09-10, measured). 146 of the stored Windows samples
  // came back fmt "none" — 86 of them under the HARDWARE AAGUID 08987058, i.e. Hello was on the TPM and Windows still
  // had nothing to attest with. Windows can only produce a `tpm` statement once Microsoft's AIK CA has issued a
  // certificate for that TPM; it fetches one silently when the PIN is created, so a PC that was offline, proxied or
  // firewalled at that moment returns "none" forever and no amount of BIOS or Credential Guard fiddling changes it.
  // `certreq -enrollaik` is the one command that forces the fetch, and it is what actually fixed the case that opened
  // this note. It therefore has to be step 2, ABOVE the AAGUID branches — which used to swallow every 9ddd1817 PC into
  // the "disable Credential Guard" guide (a real security downgrade) before this line existed.
  // THE VBS AUTHENTICATOR (9ddd1817) IS ACCEPTED — the TPM certify proof decides, not the AAGUID (doc/device-attestation.md
  // §Windows). Its old guide told owners to switch off virtualization-based security and Credential Guard in the registry:
  // wrong premise, and it weakened their PC (2026-09-29 site review). It gets the no-AIK guide, which is the real cause.
  if ((isWin && (fmt === "none" || !st.x5c)) || ag.startsWith("9ddd1817")) return i18("device.guide.winAik",
    "Fastest path if you just want to collect now: press \"Attest from another device\" and confirm on your Android phone or another PC — that vouches for THIS wallet and takes a minute. The steps below are for fixing this PC itself.\n\nWhat happened: Windows Hello answered, but the credential came with NO attestation ({a}), so there is nothing for the network to verify. On Windows that almost always means one thing: Microsoft has never issued this PC's TPM its identity certificate (the AIK). Windows fetches it silently the moment you create a Hello PIN, so a PC that was offline, behind a proxy or on a filtered network at that moment keeps answering without attestation forever.\n\n1. Check the TPM: run tpm.msc. It must say \"The TPM is ready for use\", specification version 2.0. If not, enable AMD fTPM / Intel PTT in the BIOS first.\n\n2. Fetch the certificate. Open Command Prompt and run exactly:\ncertreq -enrollaik -config \"\"\nSuccess looks like \"PkiStatus(0): SCEPDispositionSuccess\", \"EnrollStatus(1): Enrolled\" and \"EnrollDone\".\n\nImportant: this is a TEST. certreq enrols a \"TestAIK\" in the Local System context, so \"EnrollDone\" proves Microsoft's service answers for this TPM — it does NOT hand Windows Hello a certificate, because Hello runs in your user's context. Read the result, don't expect it to fix anything: 404 means Microsoft has no authority for this chip; success means the chip is fine and the problem is on the Windows Hello side.\n\nIf it returns 404, Microsoft has no certificate authority for this TPM's endorsement key. Check what the chip actually holds, in an elevated PowerShell:\nGet-TpmEndorsementKeyInfo -Hash Sha256\nIf ManufacturerCertificates is EMPTY, the chip never got an endorsement certificate and this PC cannot attest through Windows Hello at all. If a certificate IS listed and certreq still returns 404, the chip is fine and the gap is on Microsoft's side: their AIK service has no certificate authority registered for this TPM's KeyId — it literally answers \"The authority ... does not exist\". Microsoft has confirmed this as a service-side issue and states that KeyIds cannot be registered by end users and that there is no supported way to change their AIK trust database. Nothing you do on the PC fixes it: not a BIOS update, and certainly not clearing the TPM (that only destroys BitLocker recovery material). Use Attest from another device, a Ledger or a Trezor; report it to your PC's maker and via Feedback Hub if you want it fixed upstream. If certreq instead times out or cannot resolve the host, the PC simply cannot reach Microsoft's AIK service: try another network, such as a phone hotspot.\n\n3. Come back here and press Start. If certreq printed \"EnrollDone\", Windows now holds the certificate and nothing else is needed — you do NOT have to touch the Hello PIN. Re-creating the PIN only makes Windows retry the same enrolment certreq just did, and on an account with no password Windows will not let you remove the PIN at all.\n\n4. Only if it still comes back with no attestation: Windows may be putting the Hello key in virtualization-based security. Run msinfo32 — if \"Virtualization-based security\" says Running, that is the remaining cause. In an elevated PowerShell:\n" +
    "New-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Lsa' -Name LsaCfgFlags -Value 0 -PropertyType DWord -Force\nSet-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard' -Name EnableVirtualizationBasedSecurity -Value 0\n" +
    "then reboot, confirm msinfo32 shows VBS \"Not enabled\", and press Start again. This lowers kernel/credential protection on that PC and is reversible (set both back to 1); a domain, Entra or MDM policy will simply re-enable it.\n\nNotes: BitLocker is unrelated, and memory integrity is not the cause. Which Windows Hello authenticator answered does NOT decide this — the network judges the TPM's own proof, not the authenticator's label.",
    { a: ag ? ag.slice(0, 8) : "no authenticator id" });
  if (ag.startsWith("6028b017")) return i18("device.guide.software",
    "What happened: Windows Hello is running as a software key on this PC (authenticator 6028b017) — no TPM was available when the PIN was created, so there is no certificate chain to verify or bind.\n\n" +
    "Fix: enable the TPM 2.0 in the BIOS (AMD fTPM or Intel PTT), confirm tpm.msc says the TPM is ready, remove the Hello PIN and create it again while online, then press Start here again. If the pre-flight then reports 9ddd1817 instead, follow the VBS guide.");
  if (fmt === "none" || !st.x5c) {
    // Windows is handled above by device.guide.winAik — it needs the AIK-certificate steps, not "set a PIN".
    if (isAndroid) return i18("device.guide.androidNone",
      "What happened: the credential came without hardware attestation. Android gives one only from Chrome on an unrooted phone with a locked bootloader, when the phone itself (not a password manager or a synced passkey) creates the key.\n\nFix: use Chrome, choose \"this device\" / screen lock when prompted (not Google Password Manager sync, not a third-party manager), make sure the bootloader is locked and the phone is not rooted, then press Start again. Phones from before Android 12 carry a shared batch certificate and cannot be bound: they are refused.");
    if (isIos || isMac) return i18("device.guide.apple",
      "What happened: Apple passkeys (iOS 16+, macOS 13+) carry no attestation, so an iPhone, iPad or Mac cannot vouch for itself through a web page.\n\nWhat works: on a Mac, a Ledger or Trezor in Chrome, Edge or Brave. On an iPhone or iPad, press Attest from another device and confirm on the wallet of an Android phone, a Windows PC or a Mac with a hardware wallet.");
    return i18("device.guide.none",
      "What happened: the credential came without a hardware attestation chain, so the network cannot verify the device or bind it to one identity.\n\nWhat is accepted: an Android 12+ phone (locked bootloader, Chrome) or a Windows PC whose Windows Hello key lives in a TPM 2.0.");
  }
  if (st.reason === "unbindable" || fmt === "packed")
    return i18("device.guide.unbindable",
      "What happened: this authenticator proves it is genuine hardware but carries only a batch certificate shared by 100,000+ units. Without a per-device certificate the network cannot enforce one device, one identity, so it is refused.\n\nWhat works: an Android phone (12+), a Windows or Linux PC with a TPM 2.0, a Ledger or Trezor \u2014 or Attest from another device.");
  if (/NotAllowed|cancel|abort/i.test(st.reason || ""))
    return i18("device.guide.cancelled", "The prompt was cancelled or timed out before the device answered. Press Start again and confirm the prompt on the device within a minute.");
  return "";
}

// HINTS: what to do next, from the verdict. AAGUIDs are the FIDO metadata's: Windows Hello 08987058…, "VBS" 9ddd1817…,
// "software" 6028b017…; fmt "none" is a passkey without hardware attestation. The AAGUID names the Hello FLAVOUR only —
// it does NOT say where the key lives (a 9ddd1817 PC produced valid TPM statements), so `fmt` is checked first below.
function deviceHint(st) {
  const ag = String((st && st.aaguid) || "").replace(/-/g, "").toLowerCase();
  const fmt = st && st.fmt;
  if (st && !st.ok && (fmt === "ledger" || fmt === "trezor")) return st.reason || "";   // the device's own words (review 2026-09-07)
  const ua = navigator.userAgent || "";
  const isWin = /Windows/i.test(ua), isIos = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1), isAndroid = /Android/i.test(ua), isLinux = /Linux/i.test(ua) && !isAndroid, isMac = /Macintosh/i.test(ua) && !isIos;
  if (st && st.ok) return "";
  // fmt BEFORE aaguid, both here and in deviceGuide (2026-09-10): a statement that IS a `tpm` statement was certified by
  // the TPM, whichever Hello flavour the AAGUID names — telling that owner "not using a TPM" sent a real user chasing
  // Credential Guard for two evenings while the node's AAGUID rule was what refused them.
  if (fmt === "tpm") return i18("device.hint.tpmRefused", "The TPM did vouch for this key; the network refused the statement for another reason ({r}). If it names the \"hardware authenticator\", the relay has not updated yet — retry shortly.", { r: (st && st.reason) || "—" });
  // THE HELPER IS THE ANSWER, NOT A FOOTNOTE (2026-09-18). Measured on the relay: of 26 sources refused in a week,
  // 11 were Windows PCs whose Hello will not attest — every one of them has a chip the enrolment helper can prove,
  // and only two identities on the whole chain are helper-bound. The hints below sent those owners to run
  // `certreq -enrollaik`, to hunt through a BIOS for fTPM, or to fight Chrome's save dialog, while a download that
  // needs none of that sat in a card on the same page. renderMineFix() puts that card directly above the banner
  // this sentence lands in, so on a machine that can RUN the helper it is the one thing worth saying. The detailed
  // remedies are not lost — deviceGuide() still carries them, one tap away, for whoever wants them.
  // Not for: a hardware wallet's own error and a cancelled prompt (handled above / below — neither is the chip's
  // fault), nor a verdict of fmt "tpm" (the chip DID vouch; the helper would prove the same thing twice).
  if (st && !st.ok && (isWin || isLinux) && !/NotAllowedError|AbortError|cancel|abort/i.test(String(st.reason || "")))
    return i18("device.hint.useHelper", "This browser could not attest this computer, but its security chip (TPM) can. Use the enrolment helper on this page: one download, run it once, then confirm here — no Windows Hello, no PIN and no command line.");
  if (isWin && (fmt === "none" || (st && !st.x5c)) && ag && !isWindowsHelloAaguid(ag))
    return i18("device.hint.pwManager", "{m} created this passkey, not Windows Hello — a synced passkey carries no hardware attestation, so your TPM was never asked. Open the wallet in Microsoft Edge, or in Chrome's save dialog pick \"Save another way\" \u2192 Windows Hello. Steps below.",
               { m: passkeyManagerName(ag) || i18("device.pwManagerGeneric", "A password manager") });
  if (isWin && (fmt === "none" || (st && !st.x5c))) return i18("device.hint.winAik", "Windows answered without attestation: this PC's TPM has no identity certificate from Microsoft yet. In Command Prompt run  certreq -enrollaik -config \"\"  then remove and re-create the Windows Hello PIN while online, and retry. See the steps below.");
  // THE VBS AAGUID IS ACCEPTED (protocol: the TPM certify proof decides, not the AAGUID — doc/device-attestation.md
  // §Windows). Reaching here means Hello answered WITHOUT a TPM statement, so "not using a TPM" was false and sent
  // owners into the BIOS; the chip itself can still prove it through the enrolment helper (2026-09-29 site review).
  if (ag.startsWith("9ddd1817")) return i18("device.hint.useHelper", "This browser could not attest this computer, but its security chip (TPM) can. Use the enrolment helper on this page: one download, run it once, then confirm here — no Windows Hello, no PIN and no command line.");
  if (ag.startsWith("6028b017")) return i18("device.hint.winSoftware", "Windows Hello is running as a software key here. Set the PIN up with a TPM 2.0 available (tpm.msc), or use a Ledger, a Trezor, or Attest from another device.");
  if (st && st.reason === "expired") return i18("device.hint.expired", "This phone's attestation certificate has expired. On Android 12+ with Google Play services it refreshes by itself when online — reboot, wait a few minutes and retry. An older phone with a factory certificate cannot be bound: use another device.");
  if (st && st.reason === "batch") return i18("device.hint.batch", "This phone carries a batch attestation certificate shared by many units (no remote key provisioning), so the network cannot bind it to one identity. Use an Android 12+ phone with Google Play services, a Windows or Linux PC with a TPM 2.0, a Ledger or Trezor — or Attest from another device.");
  if (st && st.reason === "unbindable") return i18("device.hint.unbindable", "A security key or a batch-attested phone carries no per-device certificate, so the network cannot bind it to one identity and refuses it. Use an Android phone (12+), a Windows or Linux PC with a TPM 2.0, a Ledger or Trezor — or Attest from another device.");
  if (st && st.reason === "unsupported") {
    if (isLinux) return i18("device.hint.linux", "This browser cannot attest on Linux. If this machine has a TPM, the enrolment helper proves it directly — otherwise connect a Ledger or Trezor (Chrome, Edge or Brave), or use Attest from another device.");
    if (isWin) return i18("device.hint.winSetup", "Set up Windows Hello (Settings → Accounts → Sign-in options → PIN) on a PC with a TPM 2.0, then retry.");
    return i18("device.hint.generic", "Use an Android phone (12+), a Windows or Linux PC with a TPM 2.0, a Ledger or Trezor — or Attest from another device.");
  }
  if (fmt === "none") {
    if (isWin) return i18("device.hint.winSetup", "Set up Windows Hello (Settings → Accounts → Sign-in options → PIN) on a PC with a TPM 2.0, then retry.");
    if (isAndroid) return i18("device.hint.androidNone", "This credential came without hardware attestation. Use Chrome on an unrooted phone with a locked bootloader, choose the phone itself (not a synced passkey), and retry.");
    if (isIos) return i18("device.hint.iosNone", "An iPhone or iPad passkey carries no attestation. Use Attest from another device: a phone, a Windows PC or a Mac with a Ledger or Trezor vouches for this wallet.");
    if (isMac) return i18("device.hint.mac", "A Mac's Touch ID passkey carries no attestation: connect a Ledger or Trezor (Chrome, Edge or Brave), or use Attest from another device.");
    return i18("device.hint.generic", "Use an Android phone (12+), a Windows or Linux PC with a TPM 2.0, a Ledger or Trezor — or Attest from another device.");
  }
  if (fmt && !st.format_accepted) return i18("device.hint.format", "Attestation format {f} is not accepted: use an Android phone (12+), a Windows or Linux PC with a TPM 2.0, a Ledger or Trezor — or Attest from another device.", { f: fmt });
  if (st && st.root_pinned === false) return i18("device.hint.root", "The maker's root certificate is not in the pinned set. Accepted: an Android phone (12+), a Windows or Linux PC with a TPM 2.0, a Ledger or Trezor. Security keys are not.");
  if (st && /NotAllowed|cancel|abort/i.test(st.reason || "")) return i18("device.hint.cancelled", "The prompt was cancelled. Retry and confirm on the device.");
  return i18("device.hint.generic", "Use an Android phone (12+), a Windows or Linux PC with a TPM 2.0, a Ledger or Trezor — or Attest from another device.");
}

// What this device last proved (persisted so the mining page can say it before the first registration).
// PER IDENTITY, NOT PER BROWSER. This was one key for the whole browser, so the verdict of the last
// attestation on this machine was shown for whatever wallet happened to be open. Someone who attested a
// Trezor for one address and then switched to an address attested by its own TPM was told
// "attested ✓ (trezor)" about an identity the Trezor had never touched — a wrong statement about which
// hardware vouches for what, which is the one thing this line exists to say, and it reads as though a
// second device had taken over the identity.
//
// A wallet with no entry of its own now reads as unknown rather than inheriting its neighbour's: the
// chain is asked, and renderDeviceStatus already prefers what the relay says over anything stored here.
const LS_DEVICE_STATUS_BASE = "nado_device_status";
/// What vouches for an identity, from the CHAIN — the only place that actually knows.
///
/// Not from localStorage. A wallet opened in a fresh browser has no local record, and a local copy of a
/// fact the chain already holds is a second source that can disagree with the first — which it did:
/// one browser-wide key captioned a TPM-bound identity with the class of whatever was attested last.
/// The register transaction carries its device statement, so the relay derives the class and the handle
/// consensus binds by (ops/device_attest.device_binding_key) and answers from committed blocks.
///
/// Cached per address for the session because it cannot change without a new registration, and that
/// changes the recert epoch the relay keys its own cache on.
/// What a device statement says about ITSELF: its class, and the handle consensus binds it by.
///
/// The relay cannot tell us this for a leased class — `devkey` is stamped on the account only for
/// PERMANENT classes (Ledger, Trezor), so a TPM, an endorsement key or an Android phone leaves
/// /get_account reporting cls: null. The wallet knows it here, at the moment it builds the
/// registration, which is the one place the statement and the identity are in hand together.
///
/// The handle is the same value consensus binds on — see ops/device_attest.device_binding_key — so what
/// is shown to a reader is checkable against the chain rather than something to take on trust.
function deviceIdentity(device) {
  const d = device || {};
  if (d.ek) return { fmt: "ek", bindId: "ek:" + String(d.ek) };
  if (d.rp) return { fmt: "webauthn", bindId: "" };
  return { fmt: "device", bindId: "" };
}

/// The stored verdict for THIS identity, or null. One reader and one writer, because six inline
/// JSON.parse calls is how the shape drifts and how a failure gets swallowed in a bare catch.
function readDeviceStatus() {
  // READ THE STORE, NOT OURSELVES (2026-09-17). This called itself: every read blew the stack, the bare catch
  // swallowed it, and the stored verdict has been unreadable since 2026-09-12 — so the device line fell back to
  // "not verified yet" and deviceHint()/deviceGuide() lost the reason a statement was refused, which is the one
  // thing that tells a Windows owner WHY Hello will not attest.
  try { return JSON.parse(localStorage.getItem(deviceStatusKey()) || "null"); }
  catch (e) { return null; }          // absent or unreadable storage is "unknown", never an error path
}
function writeDeviceStatus(st) {
  try { localStorage.setItem(deviceStatusKey(), JSON.stringify({ ...st, at: Date.now() })); }
  catch (e) { /* private mode / quota: the chain is still the authority, so this is not fatal */ }
}

function deviceStatusKey() {
  const a = state.wallet && state.wallet.address;
  return a ? LS_DEVICE_STATUS_BASE + ":" + a : LS_DEVICE_STATUS_BASE;
}
function setDeviceStatus(st) {
  try { writeDeviceStatus(st); } catch (e) {}
  renderDeviceStatus();
}
function renderDeviceStatus() {
  const el = $("mineDevice"); if (!el) return;
  renderDeviceCartouche();
  let st = null; try { st = readDeviceStatus(); } catch (e) {}
  show("mineDeviceGuide", false);                    // shown again below only for a failed verdict
  if (!st) {
    // NO LOCAL MEMORY IS NOT "NOT ATTESTED". This wallet may have been attested from another browser,
    // another machine, or by the enrolment helper — and it is exactly what an existing user sees the
    // first time the status is read per-identity instead of per-browser. The relay knows; ask it before
    // telling someone who is mining that they are not verified.
    if (state.lastMs && state.lastMs.registered_present === true) {
      el.textContent = i18("device.mineOkChain", "Real device: attested ✓ — the relay confirms a device vouches for this identity.");
      el.className = "small mt ok"; return;
    }
    el.textContent = i18("device.mineUnknown", "Real device: not verified yet — the wallet attests your phone when you start collecting.");
    el.className = "small mt faint"; return;
  }
  // THE CHAIN OVERRULES A STORED FAILURE, exactly as it overrules a stored success below. A failed
  // verdict is a memory of one attempt on one device; it is not a fact about this identity. Someone whose
  // Windows Hello cannot attest — the case this whole TPM path exists for — fails here, then enrols
  // through the chip or from another device and succeeds, and was still told "attestation failed" by a
  // line reading a localStorage entry from before. If the relay says this identity is attested and
  // present, it is, whatever the last prompt on this machine did.
  if (!st.ok && state.lastMs && state.lastMs.registered_present === true) {
    st = { ...st, ok: true, reason: "ok", fmt: st.fmt && st.fmt !== "none" ? st.fmt : "device" };
    try { writeDeviceStatus(st); } catch (e) {}
  }
  if (st.ok) { renderMineFix(st); }
  if (st.ok) {
    // THE CHAIN, NOT THE LAST TAP, decides what this line says (2026-09-08: a wallet whose Ledger had moved to a node and
    // whose stake was delegated still read "attested ✓ (ledger)"). If the relay has answered and this identity is not
    // present, the device that vouched for it no longer does — say that and point at Register.
    const ms = state.lastMs, db = state.devbind;
    const msKnown = ms && typeof ms.registered_present === "boolean";
    if (msKnown && !ms.registered_present) {
      el.textContent = i18("device.mineStale", "Real device: the {f} that vouched for this identity no longer does — it moved to another identity or the lease lapsed. Press Register to attest again.", { f: st.fmt || "device" });
      el.className = "small mt warn"; return;
    }
    if (db && db.mode === "perm" && db.live) {
      el.textContent = i18("device.mineOkPerm", "Real device: attested ✓ ({f}) — bound to this identity for life; renewals need no prompt.", { f: bindDeviceName(db.cls || st.fmt) });
      el.className = "small mt ok"; return;
    }
    // NAME THE HANDLE, SHORTENED, AND KEEP THE WHOLE THING AVAILABLE. "attested ✓" with nothing beside it
    // is unverifiable by the person reading it — and when the stored verdict was wrong (it was, for a
    // while: one localStorage key served every address in the browser) there was no way to notice. The
    // handle shown is what consensus binds on, so it can be checked against the chain rather than trusted.
    const _bid = typeof st.bindId === "string" && st.bindId ? st.bindId : "";
    const _short = _bid ? _bid.slice(0, _bid.startsWith("ek:") ? 15 : 12) + "…" : "";
    el.textContent = i18("device.mineOk", "Real device: attested ✓ ({f}) — this phone's secure element vouched for this identity.", { f: st.fmt || "" })
      + (_short ? "  " + i18("device.bindId", "Device {id}", { id: _short }) : "");
    if (_bid) el.title = _bid;                  // the full handle, for anyone who wants to check it
    el.className = "small mt ok"; return;
  }
  if (st.reason === "apple" || st.reason === "unsupported") {
    el.textContent = st.reason === "apple"
      ? i18("device.mineApple", "An iPhone, iPad or Mac cannot vouch for itself — Apple passkeys carry no attestation, so no prompt is shown. Use a Ledger or Trezor Safe in Chrome, Edge or Brave, or Attest from another device.")
      : i18("device.noPlatformAuth", "This browser has no built-in secure hardware to attest with, so no prompt is shown. Use a Ledger or Trezor Safe in Chrome, Edge or Brave, an Android phone (12+), a Windows or Linux PC with a TPM 2.0 through the enrolment helper, or Attest from another device.");
    el.className = "small mt warn";
    if (state.lastMs && state.lastMs.bonded_producing)
      el.textContent += " " + i18("device.savingsNote", "Your savings are already collecting on their own — a device only adds the free lane and the dividend.");
    const gA = $("mineDeviceGuide"), gbA = $("mineDeviceGuideBody");
    if (gA && gbA) { const t = deviceGuide(st); gbA.textContent = t; show("mineDeviceGuide", !!t); }
    // ONE SENTENCE WHEN THERE IS A BUTTON. The long enumeration of every accepted device is guidance for
    // someone with no way forward; it is noise directly above a control that IS the way forward.
    if (renderMineFix(st)) el.textContent = i18("device.mineFixable", "This device cannot vouch for itself yet.");
    return;
  }
  el.textContent = st.reason === "unsupported"
    ? i18("device.mineUnsupported", "Real device: this browser cannot attest hardware. Use an Android phone (12+), a Windows or Linux PC with a TPM 2.0 through the enrolment helper, a Ledger or Trezor — or Attest from another device.")
    : i18("device.mineFailed", "Real device: attestation failed ({e}). The free lane and the dividend need an Android phone (12+), a Windows or Linux PC with a TPM 2.0, a Ledger or Trezor — or Attest from another device. Savings collecting needs no device at all: bond NADO and you produce blocks without one.", { e: st.reason || "" });
  if (state.lastMs && state.lastMs.bonded_producing)
    el.textContent += " " + i18("device.savingsNote", "Your savings are already collecting on their own — a device only adds the free lane and the dividend.");
  el.className = "small mt warn";
  // the specific reasoning + steps for this verdict, right under the line (deviceGuide)
  const g = $("mineDeviceGuide"), gb = $("mineDeviceGuideBody");
  // Collapsed by default (2026-09-08 UX pass): the status line says it failed, the summary says help is one tap away.
  if (g && gb) { const txt = deviceGuide(st); gb.textContent = txt; show("mineDeviceGuide", !!txt); }
  if (renderMineFix(st)) el.textContent = i18("device.mineFixable", "This device cannot vouch for itself yet.");
}

// DEVICE ATTESTATION (doc/device-attestation.md). The phone's secure element attests a credential over the
// SAME challenge the node recomputes: blake2b([chain_id, sender, anchor_hash, max_block]) — bound to this
// identity and this lease, so it can never be replayed. One tap per lease. Returns null where the browser has
// no platform authenticator (a desktop, a VM, a script): the node rejects such a registration once the
// DEVICE_ATTEST_HEIGHT gate is active, and that is the point — the wallet says so instead of pretending.
// ---- ATTEST A NODE (ops/node_attest, doc/device-attestation.md §"Attesting a node") --------------------------------
// A headless node cannot attest itself; its operator does, here, for the node's ADDRESS. The challenge binds only
// (chain id, sender, anchor hash, max_block) — nothing node-specific — so this page can attest for any address and
// DROP the statement on the relay; the node polls its peers for a drop addressed to itself, builds and SIGNS its own
// register tx. Nobody else can use the blob (the tx needs the node's key). One tap per lease, like every miner.
const LS_NODE_ATTEST_ADDR = "nado_node_attest_addr";
let _nodeAttestBound = false, _nodeAttestBusy = false;

function nodeAttestInit() {
  const inp = $("nodeAttestAddr"), btn = $("btnNodeAttest");
  if (!inp || !btn) return;
  if (!_nodeAttestBound) {
    _nodeAttestBound = true;
    try { inp.value = localStorage.getItem(LS_NODE_ATTEST_ADDR) || ""; } catch (e) {}
    inp.addEventListener("change", () => {
      try { localStorage.setItem(LS_NODE_ATTEST_ADDR, inp.value.trim()); } catch (e) {}
      nodeAttestRefresh().catch(() => {});
    });
    btn.addEventListener("click", () => { nodeAttestTap().catch((e) => log("err", String(e && e.message || e))); });
    $("nodeAttestWrap").addEventListener("toggle", () => { if ($("nodeAttestWrap").open) { nodeAttestRefresh().catch(() => {}); renderVouched().catch(() => {}); } });
  }
  if ($("nodeAttestWrap").open) nodeAttestRefresh().catch(() => {});
  renderVouched().catch(() => {});                 // the badge counts the ones due even while the panel is collapsed
}

// THE VOUCHED LIST: addresses this device attested (node-local), each with its lease state. Refreshed when the panel
// opens and once a minute from the dashboard; the summary badge says how many are due so the reminder survives collapse.
const LS_VOUCHED = "nado_vouched";
function vouchedList() { try { const l = JSON.parse(localStorage.getItem(LS_VOUCHED) || "[]"); return Array.isArray(l) ? l.filter((a) => ADDR_RE.test(a)) : []; } catch (e) { return []; } }
function vouchedAdd(addr) { const l = vouchedList(); if (!l.includes(addr)) { l.push(addr); try { localStorage.setItem(LS_VOUCHED, JSON.stringify(l)); } catch (e) {} } }
function vouchedRemove(addr) { try { localStorage.setItem(LS_VOUCHED, JSON.stringify(vouchedList().filter((a) => a !== addr))); } catch (e) {} renderVouched().catch(() => {}); }
async function renderVouched() {
  const box = $("nodeAttestList"), badge = $("nodeAttestDue"); if (!box) return;
  const list = vouchedList();
  if (!list.length) { show("nodeAttestList", false); if (badge) show("nodeAttestDue", false); return; }
  let epoch = null, secsPerEpoch = EPOCH_LENGTH * (state.blockTime || 6.8);
  try { const l = await fetch(relayBase() + "/get_latest_block", { cache: "no-store" }).then((x) => x.json()); epoch = Math.floor(Number(l.block_number) / EPOCH_LENGTH); } catch (e) {}
  const rows = await Promise.all(list.map(async (a) => {
    try {
      const [acc, ms] = await Promise.all([
        fetch(relayBase() + "/get_account?address=" + a, { cache: "no-store" }).then((x) => x.json()),
        fetch(relayBase() + "/mining_status?address=" + a, { cache: "no-store" }).then((x) => x.json()).catch(() => null)]);
      return [a, acc, ms];
    } catch (e) { return [a, null, null]; }
  }));
  let due = 0; box.innerHTML = "";
  for (const [a, acc, ms] of rows) {
    // PRESENCE, not the account flag: an evicted identity keeps registered=1 (its device moved on) — the chain says absent
    const present = !(ms && typeof ms.registered_present === "boolean") || ms.registered_present;
    const reg = acc && Number(acc.registered) === 1 && present ? Number(acc.reg_epoch) : -1;
    const db = acc && acc.devbind;
    let state_, cls = "";
    if (db && db.mode === "perm" && db.live) state_ = i18("node.item.perm", "bound for life to a {d} — renews on its own", { d: bindDeviceName(db.cls) });
    else if (reg < 0 || epoch == null || epoch - reg >= leaseEpochsOf(acc)) { state_ = i18("node.item.expired", "no live lease — attest again"); cls = "warn"; due++; }
    else {
      const left = (reg + leaseEpochsOf(acc) - epoch) * secsPerEpoch, since = epoch - reg;
      if (since >= FIDELITY_MIN_GAP_EPOCHS) { state_ = i18("node.item.renewable", "renewable now — lease ends in {t} (≈ {c})", { t: humanizeSeconds(left), c: _fmtClock(left) }); cls = "warn"; due++; }
      else state_ = i18("node.item.held", "lease held — renewal earns from ≈ {c}; ends in {t}", { c: _fmtClock((reg + FIDELITY_MIN_GAP_EPOCHS - epoch) * secsPerEpoch), t: humanizeSeconds(left) });
    }
    const row = document.createElement("div"); row.className = "opt"; row.style.cursor = "default";
    row.innerHTML = `<b class="mono" style="font-size:12px">${escapeHtml(a.slice(0, 14))}… <span class="small faint">${escapeHtml(i18("node.item.fid", "fidelity {f}", { f: Number((acc && acc.fidelity) || 0) }))}</span></b>` +
      `<small class="${cls}">${escapeHtml(state_)}</small>` +
      `<div class="row" style="margin-top:6px;gap:6px"><button class="ghost small" data-again="${a}" style="padding:6px 10px;border-color:var(--accent)">${escapeHtml(i18("node.item.again", "Attest again"))}</button>` +
      `<button class="ghost small" data-remove="${a}" style="padding:6px 10px;flex:0 0 auto">${escapeHtml(i18("node.item.remove", "Forget"))}</button></div>`;
    box.appendChild(row);
  }
  box.querySelectorAll("[data-again]").forEach((b) => b.onclick = () => { $("nodeAttestAddr").value = b.dataset.again; nodeAttestTap().catch((e) => log("err", String(e && e.message || e))); });
  box.querySelectorAll("[data-remove]").forEach((b) => b.onclick = () => vouchedRemove(b.dataset.remove));
  show("nodeAttestList", true);
  if (badge) { badge.textContent = i18("node.due", "{n} due", { n: due }); show("nodeAttestDue", due > 0); }
}
function nodeAttestAddr() {
  const v = ($("nodeAttestAddr") && $("nodeAttestAddr").value || "").trim().toLowerCase();
  return ADDR_RE.test(v) ? v : "";
}

// What a tap would do for that address right now, from the relay's view of the account: no lease → needs a tap;
// lease older than FIDELITY_MIN_GAP epochs → a timely renewal is possible; otherwise nothing to do yet.
async function nodeAttestRefresh() {
  const el = $("nodeAttestStatus"); if (!el) return;
  const addr = nodeAttestAddr();
  if (!addr) { el.textContent = i18("node.status.addr", "Enter the node's address to see its lease."); return; }
  const r = await fetch(relayBase() + "/get_account?address=" + addr, { cache: "no-store" });
  const acc = await r.json().catch(() => null);
  const latest = await fetch(relayBase() + "/get_latest_block", { cache: "no-store" }).then((x) => x.json()).catch(() => null);
  const epoch = latest ? Math.floor(Number(latest.block_number) / 60) : null;
  const registered = acc && Number(acc.registered) === 1, regEp = acc ? Number(acc.reg_epoch) : -1;
  const since = (epoch != null && regEp >= 0) ? epoch - regEp : null;
  const db = acc && acc.devbind;
  if (!registered) {
    el.textContent = i18("node.status.needsTap", "No open-lane lease — press the button to register the node.");
  } else if (db && db.mode === "perm" && db.live) {
    el.textContent = i18("node.status.perm", "Bound for life to a {d} (fidelity {f}) — it renews on its own, nothing to do.", { d: bindDeviceName(db.cls), f: Number(acc.fidelity || 0) });
  } else if (since != null && since >= 192) {
    el.textContent = i18("node.status.renewable", "Lease held (fidelity {f}) — renewable now.", { f: Number(acc.fidelity || 0) });
  } else {
    el.textContent = i18("node.status.held", "Lease held (fidelity {f}) — renewal earns from epoch {e}; nothing to do yet.",
                         { f: Number(acc.fidelity || 0), e: regEp >= 0 ? regEp + 192 : "?" });
  }
}

async function nodeAttestTap() {
  if (_nodeAttestBusy) return;
  const addr = nodeAttestAddr();
  if (!addr) { log("err", i18("node.err.addr", "That is not a NADO address (46 hex characters).")); return; }
  _nodeAttestBusy = true;
  const btn = $("btnNodeAttest"); if (btn) btn.disabled = true;
  try {
    const latest = await fetch(relayBase() + "/get_latest_block", { cache: "no-store" }).then((x) => x.json());
    const targetBlock = Number(latest.block_number) + REG_TARGET_MARGIN;
    const anchorNum = Math.max(0, targetBlock - POSW_ANCHOR_OFFSET);
    const b = await fetch(relayBase() + "/get_block?number=" + anchorNum, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    const anchorHash = b && b.block_hash;
    if (!anchorHash) throw new Error("registration anchor block unavailable");
    log("info", i18("node.log.attesting", "Attesting node {a}… — approve the prompt on this device.", { a: addr.slice(0, 12) + "…" }));
    const device = await attestDevice(addr, anchorHash, targetBlock);
    if (!device) throw new Error(i18("device.required", "This device could not attest itself. The free lane and the dividend need an Android phone (12+), a Windows or Linux PC with a TPM 2.0, a Ledger or Trezor — or a statement from another device. Savings collecting needs no device at all: bond NADO and you produce blocks without one."));
    const r = await fetch(relayBase() + "/node_attest_drop", { method: "POST", headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ sender: addr, max_block: targetBlock, device }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) throw new Error(i18("node.log.dropFailed", "The relay refused the attestation: {e}", { e: d.reason || r.status }));
    log("ok", i18("node.log.dropped", "Attestation delivered to the network — the node registers itself within ~1 min (target block {b}).", { b: targetBlock }));
    // watch the account until the lease appears (a fresh recert epoch), for up to ~3 minutes
    const before = await fetch(relayBase() + "/get_account?address=" + addr, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    const beforeEp = before ? Number(before.reg_epoch) : -1;
    // a register lands EXACTLY at its target block: watch until the chain is ~10 blocks past it (not a fixed 3 min,
    // which expired seconds before the lease appeared — review 2026-09-07)
    for (let i = 0; i < 120; i++) {
      await new Promise((res) => setTimeout(res, 5000));
      const tipNow = await fetch(relayBase() + "/get_latest_block", { cache: "no-store" }).then((x) => x.json()).then((j) => Number(j.block_number)).catch(() => 0);
      const acc = await fetch(relayBase() + "/get_account?address=" + addr, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
      if (acc && Number(acc.registered) === 1 && Number(acc.reg_epoch) !== beforeEp) {
        log("ok", i18("node.log.registered", "Node {a} is registered — fidelity {f}.", { a: addr.slice(0, 12) + "…", f: Number(acc.fidelity || 0) }));
        vouchedAdd(addr); renderVouched().catch(() => {});
        await nodeAttestRefresh().catch(() => {});
        return;
      }
      if (tipNow >= targetBlock + 10) break;     // the landing block is well past: the node did not register
    }
    log("warn", i18("node.log.timeout", "No lease seen yet — the node may be offline, on another chain, or not polling; check its /node_attest_status."));
  } finally {
    _nodeAttestBusy = false;
    if (btn) btn.disabled = false;
  }
}

async function attestDevice(sender, anchorHash, maxBlock) {
  const chalHex = blake2bHash([CHAIN_ID, sender, anchorHash, maxBlock]);
  const chal = new Uint8Array(chalHex.match(/../g).map((h) => parseInt(h, 16)));
  state.tapArmed = false;                        // the one armed prompt is being spent now
  // HARDWARE WALLET (Ledger over WebHID, Trezor Safe over WebUSB — static/hwattest.js): the user connected it with
  // the button under Start (the connect needs the click), the vendor's own genuineness protocol signs OUR challenge
  // here, and the same {att, cdj, rp} envelope goes into the register tx. The kernel verifies and binds the device.
  if (state.hwDevice && (state.attestVia === "ledger" || state.attestVia === "trezor")) {
    try {
      const hw = await import("./hwattest.js");   // never a literal version: the server stamps it (ops/static_versions.py)
      log("info", i18("hw.confirm", "Confirm on the {n} — it is vouching for this identity.", { n: state.hwDevice.name }));
      const device = await hw.attestHardware(state.hwDevice, chal);
      // REBIND (doc/device-attestation.md §"Binding modes"): ask the relay what this device vouches for BEFORE the tap is
      // spent. Another account + cooldown over → the user confirms the move (the other account stops mining); cooldown
      // still running → say when; nothing bound or our own account → submit.
      try {
        const lr = await fetch(relayBase() + "/devbind_lookup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ att: device.att }) });
        const lj = await lr.json().catch(() => null);
        if (lj && lj.ok && lj.bound_to && lj.bound_to !== sender) {
          const epochNow = state.latest != null ? Math.floor(state.latest / EPOCH_LENGTH) : null;
          const epochSecs = EPOCH_LENGTH * (state.blockTime || 8);
          if (epochNow != null && lj.movable_at_epoch != null && epochNow < lj.movable_at_epoch) {
            const wait = (lj.movable_at_epoch - epochNow) * epochSecs;
            const msg = i18("bind.rebindWait", "This {n} vouches for another account and moved less than a lease ago — it can be rebound from epoch {e} (in about {t}).",
              { n: state.hwDevice.name, e: lj.movable_at_epoch, t: humanizeSeconds(wait) });
            setDeviceStatus({ ok: false, fmt: state.attestVia, reason: msg });
            log("err", msg);
            return null;
          }
          const ok = await uiConfirm({ title: i18("bind.rebindTitle", "Rebind this device?"),
            body: i18("bind.rebindAsk", "This {n} vouches for another account ({a}). Rebind it to this account? The other account stops collecting and cannot renew without a device.", { n: state.hwDevice.name, a: lj.bound_to.slice(0, 12) + "…" }),
            confirmText: i18("bind.rebindOk", "Rebind here") });
          if (!ok) { log("info", i18("bind.rebindDeclined", "Kept the existing binding — nothing was submitted.")); return null; }
        }
      } catch (e) { /* relay without the lookup: the chain's own verdict still applies at submit */ }
      setDeviceStatus({ ok: true, fmt: state.attestVia, reason: "ok" });
      log("ok", i18("device.attestedForReg", "Real device attested for this registration."));
      return device;
    } catch (e) {
      const stF = { ok: false, fmt: state.attestVia, reason: (e && e.message) || String(e) };
      setDeviceStatus(stF);
      log("err", i18("hw.failed", "{n}: {e}", { n: state.hwDevice.name, e: stF.reason }));
      return null;
    }
  }
  if (!window.PublicKeyCredential || !navigator.credentials || !navigator.credentials.create) return null;
  // NEVER OPEN A CEREMONY THAT CANNOT SUCCEED (operator 2026-09-09: "the Mac ceremony"). A macOS / iOS / iPadOS
  // platform authenticator returns a passkey with fmt "none" — no attestation chain, refused by every node — so the
  // Touch ID / device-password prompt can only ever waste the user's time and then fail. Apple is a STATIC verdict:
  // decide it here, before navigator.credentials.create(), never from the failure afterwards. A Ledger or Trezor
  // (handled above, attestVia ledger|trezor) or "Attest from another device" are the paths that do work on a Mac,
  // and deviceGuide() already carries that text. Same for a browser with no platform authenticator at all: the
  // prompt would be a cross-device QR dance that cannot produce an attestation either.
  const _verdict = await platformAttestVerdict();     // same helper the prompt itself gates on — never diverge
  if (_verdict) {
    setDeviceStatus({ ok: false, fmt: "none", x5c: 0, reason: _verdict });
    log("err", _verdict === "apple"
      ? i18("device.mineApple", "An iPhone, iPad or Mac cannot vouch for itself — Apple passkeys carry no attestation, so no prompt is shown. Use a Ledger or Trezor Safe in Chrome, Edge or Brave, or Attest from another device.")
      : i18("device.noPlatformAuth", "This browser has no built-in secure hardware to attest with, so no prompt is shown. Use a Ledger or Trezor Safe in Chrome, Edge or Brave, an Android phone (12+), a Windows or Linux PC with a TPM 2.0 through the enrolment helper, or Attest from another device."));
    return null;
  }
  try {
    const uid = new Uint8Array(16); crypto.getRandomValues(uid);
    const cred = await createAttestedCredential({
      challenge: chal, rp: { name: "NADO", id: location.hostname },
      user: { id: uid, name: sender, displayName: "NADO identity" },
      // KEY TYPE IS NOT THE LEVER (2026-09-10, tested on a live machine and REVERTED the same hour). Over 202 stored
      // Windows Hello samples, RSA credentials attested 17/17 and ECC ones 23/185, which looked like ES256-first was
      // choosing the failing branch. It was a CONFOUND: the machines that pick RSA are the ones whose TPM cannot make
      // an ECC Hello key at all, and they happen to be the ones with working AIK attestation. Asking a machine that
      // returns fmt "none" for ECC to make an RSA key instead got fmt "packed" with NO x5c — self-attestation, no
      // chain, refused just the same. Reordering could only have broken the 23 ECC statements that do verify. ES256
      // stays first everywhere: it is the better key on Android and Apple and it is not what is wrong on Windows.
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      attestation: "direct", timeout: 120000 });
    const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
    const att = b64(cred.response.attestationObject), cdj = b64(cred.response.clientDataJSON);
    rememberCredentialId(sender, cred.rawId, att);  // held until a statement made with it is ACCEPTED (acceptedRegisterTx)
    // PRE-FLIGHT (2026-09-07): have the relay PARSE the statement before anything is submitted. fmt "none" (Windows
    // Hello under VBS or a software key, an Apple passkey), no certificate chain, an unpinned root, or a class the
    // network cannot bind to one identity (FIDO2 batch key) is refused by every node anyway — a user saw the raw
    // "attStmt has no x5c" instead of the reason. Say WHY here, with the device hint, and do not submit.
    // KEEP WHAT THE PROBE SAW even when it passes: submitRegisterTx() turns a NODE-side refusal back into a failed
    // verdict, and deviceGuide()/deviceHint() can only give real steps if they still know the format and AAGUID
    // (2026-09-10 — "attested ✓ (attested)" on screen while the log carried the chain's actual reason).
    let seen = null;
    try {
      const pr = await fetch(relayBase() + "/device_attest_probe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ att, cdj }) });
      const pj = await pr.json().catch(() => null);
      const s = pj && pj.summary;
      if (s) {
        const ad = s.auth_data || {};
        const bindable = s.fmt === "android-key" || s.fmt === "tpm" || s.fmt === "trezor" || s.fmt === "ledger";
        const st = { ok: false, fmt: s.fmt || "none", aaguid: ad.aaguid, format_accepted: s.format_accepted, root_pinned: s.root_pinned, x5c: s.x5c_count || (s.fmt === "ledger" ? 1 : 0) };
        seen = { fmt: st.fmt, aaguid: st.aaguid, x5c: st.x5c };
        // NO ROOT JUDGEMENT HERE. The probe only parses; a TPM chain ends at an intermediate (the pinned Microsoft
        // root is never inside x5c), so "last cert pinned?" is false for EVERY valid Windows statement — this
        // pre-flight refused a working TPM registration for 20 minutes on 2026-09-07. The kernel resolves the
        // root at submit; the pre-flight only rules out what has no chain at all or no per-device certificate.
        if (!s.fmt || s.fmt === "none" || !s.x5c_count) st.reason = "none";
        else if (!bindable) st.reason = "unbindable";
        else if (s.fmt === "android-key" && Array.isArray(s.x5c_validity) && s.x5c_validity[1] && s.x5c_validity[1][1]) {
          // the per-device certificate x5c[1]: expired -> the phone cannot attest until Android refreshes it (or never, on
          // a factory-batch keybox); valid > 90 days -> a batch certificate shared by many units, refused as unbindable
          const nb = Number(s.x5c_validity[1][0] || 0), na = Number(s.x5c_validity[1][1] || 0), nowS = Date.now() / 1000;
          if (na < nowS) st.reason = "expired";
          else if (na - nb > 90 * 86400) st.reason = "batch";
        }
        if (st.reason) {
          setDeviceStatus(st);
          log("err", i18("device.refused", "This device cannot register ({f}): ", { f: st.fmt }) + deviceHint(st));
          return null;
        }
      }
    } catch (e) { /* relay without the probe: the node's own verdict still applies at submit */ }
    setDeviceStatus({ ...(seen || {}), ok: true, fmt: (seen && seen.fmt) || "attested", reason: "ok" });
    log("ok", i18("device.attestedForReg", "Real device attested for this registration."));
    return { att, cdj, rp: location.hostname };
  } catch (e) {
    // keep the error NAME: Chrome's NotAllowedError message never says "cancel"; the hints/guides match on the name
    const stF = { ok: false, reason: (e && e.name ? e.name + ": " : "") + ((e && e.message) || String(e)) };
    setDeviceStatus(stF);
    log("warn", i18("device.attestSkipped", "Device attestation unavailable: {e}", { e: stF.reason }) + " " + deviceHint(stF));
    return null;
  }
}

// Current registration difficulty from the relay: {reqT, mult, recent, entryMult}. Falls back to base.
//
// THE ADDRESS MATTERS. required_t now folds in the ENTRY multiplier — a first registration (or one after
// the lease lapsed) must prove POSW_ENTRY_MULT× more sequential work than a renewal. That is a function of
// THIS address's recert history, so the relay cannot answer it without being told who is asking; called
// bare it reports the rate multiplier only, and a new miner proving at that would under-work its very
// first proof and be rejected by every node. Renewals get entry_multiplier 1 and are unchanged.
// `maxBlock` matters for the same reason `address` does: the rate multiplier is read at the anchor epoch
// (maxBlock - POSW_ANCHOR_OFFSET). An answer computed for a DIFFERENT landing block is only accidentally
// the one validation will apply, and posw.verify is EXACT-T — so on any height where the two straddle an
// epoch boundary the wallet would prove the wrong T and every node would reject an honest registration.
async function registrationDifficulty(address, maxBlock) {
  try {
    const p = new URLSearchParams();
    if (address) p.set("address", address);
    if (maxBlock) p.set("max_block", String(maxBlock));
    const q = p.toString() ? "?" + p.toString() : "";
    const r = await fetch(relayBase() + "/posw_difficulty" + q, { cache: "no-store" });
    const d = await r.json();
    const t = Number(d.required_t);
    if (t >= POSW_T && t % POSW_S === 0) return { reqT: t, mult: Number(d.multiplier) || 1,
                                                  entryMult: Number(d.entry_multiplier) || 1,
                                                  recent: Number(d.recent_registrations) || 0 };
  } catch (e) { /* older node / offline → base difficulty */ }
  return { reqT: POSW_T, mult: 1, entryMult: 1, recent: 0 };
}
// Rolling estimate of this device's sequential-hash rate (hashes/sec), so the wait ETA is device-calibrated.
// The FALLBACK matters: the flat 700,000 guess was wrong in both directions and by a lot — measured here,
// the WASM blake2b runs ~3.2M/s while the pure-JS fallback manages ~0.07M/s, a 45× cliff. Guessing 700k
// told a WASM user a 30s proof would take 137s, and a JS-fallback user that a 23-minute proof would take
// 137s. Seed from the backend that is actually going to run, then let the measured rate take over.
function poswRate() {
  const r = parseFloat(localStorage.getItem("nado_posw_rate") || "");
  if (r > 0 && isFinite(r)) return r;
  return _wasmB2b ? 2_000_000 : 100_000;
}
function savePoswRate(hashes, ms) { if (hashes > 0 && ms > 200) { try { localStorage.setItem("nado_posw_rate", String(Math.round(hashes / (ms / 1000)))); } catch (e) {} } }


// TRANSFER / bond / unbond. include public_key ONLY when the sender's pubkey isn't yet established
// on-chain (i.e. this could be the address's first tx). Callers pass includePubkey=false once
// /get_account shows the pubkey is established (registered, or a stored public_key) — omitting the
// key then. Including it is always safe (the node accepts a redundant key), so default to true.
function buildTransferTx(wallet, recipient, rawAmount, fee, targetBlock, data, timestamp, includePubkey = true, minBlock = 0) {
  const draft = {
    sender: wallet.address,
    recipient,
    amount: rawAmount, // BigInt-safe
    timestamp,
    data: data || "",
    nonce: randNonce(),
    max_block: targetBlock,
    chain_id: CHAIN_ID,
  };
  // earliest-inclusion (propagation delay) — only a value transfer / bridge tx lands flexibly, so the
  // node ignores it for exact-landing reserved recipients. See TX_INCLUSION_DELAY.
  if (minBlock) draft.min_block = minBlock;
  if (includePubkey) draft.public_key = wallet.publicKey;
  return finalizeTransaction(draft, wallet, fee);
}

// PUBKEY-ONCE (#19): is the sender's pubkey already recorded on-chain? The node stores it on an
// address's FIRST on-chain tx (register OR any transfer), after which later txs may omit it. If we
// can't tell (no account doc / relay hiccup) return false so we include the key — always safe.
// ONLY the stored public_key counts: `registered === 1` used to imply it, but genesis-seeded
// open-lane identities (genesis.py) carry registered=1 with NO pubkey — after a reroll, an address
// that hadn't yet sent a tx this generation then omitted the key and every bond/transfer died with
// "Missing public_key and no on-chain pubkey for sender" (reported 2026-08-23).
function pubkeyEstablished(acc) {
  return !!(acc && acc.public_key);
}

/* ----------------------------------------------------------------------------------------------
 * Relay RPC client
 * -------------------------------------------------------------------------------------------- */
const state = {
  wallet: null,
  relay: null,
  mining: false,
  starting: false,     // a start/auto-registration is in flight; button is disabled (idempotency guard)
  powJob: null,
  registering: false,  // a PoW+submit is currently in flight (re-entrancy guard)
  regSubmitted: null,  // { targetBlock, txid } of the registration we last broadcast, or null
  heartbeating: false,   // a heartbeat submit is in flight (re-entrancy guard for overlapping polls)
  latest: null,        // latest block number
  blockTime: 60,
  pollTimer: null,
  wakeLock: null,      // screen WakeLockSentinel held while mining so the phone won't auto-lock/suspend
  nextHbAt: null,
  activeTab: "wallet",
  recommendedFee: null,
  // AUTO-BOND (client-side, opt-in): compound a % of newly-mined earnings straight into bonded stake
  // while mining, at most once per epoch. baseline = last balance we've accounted for.
  autoBondPct: P.AUTO_BOND_DEFAULT_PERCENT,     // AUTO_BOND_DEFAULT_PCT (const declared below); boot overwrites w/ saved pref
  autoBondBaseline: null,
  // A DIVIDEND IS EARNINGS TOO (2026-09-19). The baseline below counts `produced`, the chain's MINED
  // counter — correct for keeping transfers/faucet/bridge/withdrawals out, but the presence dividend is
  // neither: it credits `balance` and never touches `produced`, so auto-save at ANY percentage swept none
  // of it and the spendable balance grew regardless. Measured on the operator's own account: 1.594 NADO of
  // dividend arrived in 5.7 h while its 50 auto-bonds covered only the mined slice. This tally holds
  // dividend that has been CLAIMED (a dividend_withdraw we submitted) and not yet swept into savings.
  autoBondDividend: 0n,
  autoBondPending: null,   // {target, epoch} while an auto-bond is in flight — prevents stacking bonds
  lastAutoBondEpoch: null,
};

/* RELAY POOL — automatic relay switching.
 * The wallet has ONE home relay: the origin it was served from, or the URL the user typed in Settings. Every
 * miner on get.nadochain.com therefore hangs off one box, and when that box stalls (a restart, an update
 * wave, a state walk hogging the GIL) 800 wallets go "relay offline" together with nowhere to go. The pool
 * is the wallet's second option: /relays on the home relay lists the other nodes on this chain (each peer's
 * live height, and — when its operator published one — the TLS origin a browser can actually reach; see
 * doc/relays.md). After RELAY_FAIL_THRESHOLD consecutive hard failures of the current relay the wallet
 * PROBES the candidates (best height first, home first when it is the one we left), refuses any that is on
 * a different chain_id or trails the best-known tip by more than RELAY_HEIGHT_TOLERANCE blocks, and adopts
 * the first that passes. The exec node follows automatically (execBase derives from relayBase). While away
 * it re-probes home every RELAY_HOME_RETRY_MS and goes back the moment home answers — the user's choice of
 * relay is never silently replaced for good, only bridged over. The list is persisted so a browser whose
 * home relay is down AT BOOT still has somewhere to look. Nothing in the list is trusted: a candidate is
 * only ever adopted after its own /status passed the chain + height checks, and the node's own
 * "Wrong or missing chain id" rejection still backstops every signed tx. */
const LS_RELAY_POOL = "nado_relay_pool";
const RELAY_FAIL_THRESHOLD = 3;              // consecutive hard failures (not 429s) before looking elsewhere
const RELAY_POOL_REFRESH_MS = 5 * 60 * 1000; // /relays is rate-limited 60/min per IP; 5 min is plenty
const RELAY_HOME_RETRY_MS = 2 * 60 * 1000;   // while on an auto relay, how often home is re-probed
const RELAY_BAD_MS = 5 * 60 * 1000;          // a candidate that failed a probe is skipped for this long
const RELAY_PROBE_TIMEOUT = 6000;
const RELAY_HEIGHT_TOLERANCE = 20;           // a candidate may trail the best-known tip by this many blocks
// SLOW IS ALSO DOWN (2026-09-06). The pool only ever rotated on hard failures (timeouts / 5xx), and every
// answered request reset the counter — so a home relay answering every call in 3-10 s (a GIL-bound node) was
// "healthy" all evening while psychz sat idle 20 blocks fresh. A relay whose recent answers are mostly slower
// than RELAY_SLOW_MS is treated like an unreachable one; going back home then requires home to answer a probe
// FAST (RELAY_HOME_FAST_MS), not merely to answer, or the wallet would ping-pong between the two.
const RELAY_SLOW_MS = 4000;                  // a single answer slower than this is a "slow" sample
const RELAY_SLOW_WINDOW = 6;                 // ... over the last N answers ...
const RELAY_SLOW_MIN = 4;                    // ... and this many slow ones rotate (4 of 6)
const RELAY_HOME_FAST_MS = 2000;             // home must answer its probe this fast to win the wallet back
const relayPool = {
  // The saved list restores URLs only, never HEIGHTS: a height from an earlier session is from an earlier chain after
  // a reroll (betanet-7's ~233000 against betanet-8's hundreds), and guardFrom takes the pool MAX, so every tx built
  // before the first /relays refresh carried an unreachable min_block, and relayNoteHeight judged the healthy home
  // relay 232,000 blocks stale against the median and switched away from it. refreshRelayPool fills live heights.
  list: (() => { try { const l = JSON.parse(localStorage.getItem(LS_RELAY_POOL) || "[]"); return Array.isArray(l) ? l.filter((c) => c && typeof c.url === "string").map((c) => ({ url: c.url, height: 0 })) : []; } catch (e) { return []; } })(),
  auto: null,          // the relay we switched to, or null = on the home relay
  fails: 0,            // consecutive hard failures of the CURRENT relay
  bad: new Map(),      // url -> time of last failed probe
  lastRefresh: 0,
  switchedAt: 0,       // when we last moved (also rate-limits the home re-probe)
  switching: null,     // in-flight rotateRelay() promise (re-entrancy guard)
};
function homeRelay() { return (state.relay || location.origin).replace(/\/+$/, ""); }
function relayBase() { return relayPool.auto || homeRelay(); }
// A PROGRAM THE USER RUNS comes from the relay they chose, never a failover one (audit 2026-09-25): a pool relay is
// adopted on its own word when home is down, and the enrolment helper and its checksum were built from relayBase(),
// so a hostile relay that got adopted could hand out its own binary with a matching checksum.
function enrolBase() { return homeRelay(); }
function relayHost(url) { try { return new URL(url).host; } catch (e) { return String(url || ""); } }
// A candidate this PAGE can use: http(s) origin, and https when the page itself is https (a browser blocks
// an http:// fetch from an https page — mixed content — so a bare ip:port peer only helps a wallet that was
// loaded over plain http, e.g. from the miner's own node).
function relayUsable(url) {
  if (typeof url !== "string" || !/^https?:\/\/\S+$/i.test(url)) return false;
  if (location.protocol === "https:" && !/^https:/i.test(url)) return false;
  try { new URL(url); } catch (e) { return false; }
  return true;
}
// Pin a relay (or "" = the page's own origin, automatic failover). Shared by the Save button, the dropdown and the
// unlock screen's field: the typed/picked relay is home; any failover is forgotten; the chain is re-adopted from it.
async function applyRelay(v) {
  v = (v || "").trim();
  // a pinned relay is checked against the page's own origin (the code you are running came from there) before it is used
  if (v && v.replace(/\/+$/, "") !== location.origin.replace(/\/+$/, "") && relayUsable(v)) {
    let tip = 0; try { tip = Number((await probeRelay(v.replace(/\/+$/, ""))).latest_block_height) || 0; } catch (e) { tip = 0; }
    const prevHome = state.relay; state.relay = null;          // compare against the page origin, not the previous pin
    const ok = await relayAgreesWithHome(v.replace(/\/+$/, ""), tip);
    state.relay = prevHome;
    if (!ok) { renderRelaySelect(); return; }
  }
  state.relay = v || null;
  try { if (v) localStorage.setItem(LS_RELAY, v); else localStorage.removeItem(LS_RELAY); } catch (e) {}
  relayPool.auto = null; relayPool.fails = 0; renderRelayTag(); renderRelaySelect();
  log("info", i18("log.relaySet", "Relay set to {u}", { u: relayBase() }));
  netAdopted = false; refreshNetIdentity().catch(() => {});
  refreshRelayPool(true).then(() => renderRelaySelect()).catch(() => {});
  pollOnce().catch(() => {});
}
// The dropdown: "Automatic (home)" + every advertised relay usable from this page, with its last measured round trip.
function renderRelaySelect() {
  const sel = $("relaySel"); if (!sel) return;
  const origin = location.origin.replace(/\/+$/, "");
  const pinned = (state.relay || "").replace(/\/+$/, "");
  const opts = [{ url: "", label: i18("relay.optAuto", "Automatic — {h}", { h: relayHost(origin) }) }];
  const seen = new Set([origin]);
  for (const c of relayPool.list || []) {
    if (!c || !c.url || seen.has(c.url)) continue; seen.add(c.url);
    const ms = relayPool.probe && relayPool.probe.get(c.url);
    opts.push({ url: c.url, label: relayHost(c.url) + (typeof ms === "number" ? ` · ${ms} ms` : (ms === "down" ? " · " + i18("relay.optDown", "no answer") : "")) });
  }
  if (pinned && !seen.has(pinned)) opts.push({ url: pinned, label: relayHost(pinned) });
  sel.innerHTML = "";
  for (const o of opts) { const e = document.createElement("option"); e.value = o.url; e.textContent = o.label; sel.appendChild(e); }
  sel.value = pinned && seen.has(pinned) ? pinned : (pinned || "");
}
// Measure each advertised relay once (4 s budget, in parallel) so the dropdown can show "· 340 ms".
async function probeRelayList() {
  await refreshRelayPool(true).catch(() => {});
  relayPool.probe = relayPool.probe || new Map();
  await Promise.all((relayPool.list || []).map(async (c) => {
    const t0 = Date.now();
    try { await fetchWithTimeout(c.url + "/status", { method: "GET", cache: "no-store" }, 4000); relayPool.probe.set(c.url, Date.now() - t0); }
    catch (e) { relayPool.probe.set(c.url, "down"); }
  }));
  renderRelaySelect();
}
try { window.__nadoRelay = { pool: relayPool, render: renderRelaySelect, probe: probeRelayList }; } catch (e) {}   // console access for support
function renderRelayTag() {
  const el = $("relayTag"); if (!el) return;
  const auto = !!relayPool.auto;
  el.textContent = i18("relay.via", "via {h}", { h: relayHost(relayBase()) }) + (auto ? " · " + i18("relay.autoMark", "auto") : "");
  el.title = auto
    ? i18("relay.autoTip", "Your usual relay ({h}) stopped answering, so the wallet switched to another node on the same chain. It goes back automatically once {h} is reachable again.", { h: relayHost(homeRelay()) })
    : i18("relay.homeTip", "The node this wallet reads from and sends through.");
}
function relayNoteSuccess(ms) {
  relayPool.fails = 0;
  if (typeof ms !== "number") return;
  const lat = relayPool.lat || (relayPool.lat = []);
  lat.push(ms); if (lat.length > RELAY_SLOW_WINDOW) lat.shift();
  const slow = lat.filter((x) => x >= RELAY_SLOW_MS).length;
  if (lat.length >= RELAY_SLOW_WINDOW && slow >= RELAY_SLOW_MIN && !relayPool.switching && relayPool.list.length) {
    relayPool.lat = [];
    log("warn", i18("log.relaySlow", "Relay {a} is answering slowly ({n} of the last {w} calls over {s}s) — looking for a faster node.",
        { a: relayHost(relayBase()), n: slow, w: lat.length, s: RELAY_SLOW_MS / 1000 }));
    relayPool.switching = rotateRelay().catch(() => false).finally(() => { relayPool.switching = null; });
  }
}
// STALE IS ALSO DOWN (2026-09-13). The pool rotated on hard failures and on slowness, and a relay that is
// simply NOT MOVING is neither: it answers every call instantly, with well-formed JSON, about a chain state
// from hours ago. relayAcceptable() already refuses to fail over ONTO such a node — the same tolerance was
// never applied to the relay we are already using, so the one case it was written for was the one it missed.
// Measured live: get.nadochain.com, the wallet's default relay, wedged at block 69284 for 11 hours while the
// fleet passed 74500. Every wallet on it kept polling happily, 5,200 blocks behind, and none rotated.
//
// MEDIAN, NOT MAX, of the candidates' heights. `best` for adoption is a max because adopting the most
// current node is right; for "am I stale" a max lets ONE peer claiming an absurd height declare every honest
// relay stale and send the wallet rotating forever. The median says "most of the network is past me", which
// is the actual question, and a single liar cannot move it.
const RELAY_STALE_BLOCKS = 120;              // ~14 min of blocks: far beyond propagation, far short of a wedge
function relayMedianHeight() {
  const hs = relayPool.list.map((c) => Number(c.height) || 0).filter((h) => h > 0).sort((a, b) => a - b);
  return hs.length ? hs[Math.floor(hs.length / 2)] : 0;
}
function relayMaxHeight() { return relayPool.list.reduce((m, c) => Math.max(m, Number(c.height) || 0), 0); }
// THE NETWORK TIP, AS FAR AS ONE LIAR CAN MOVE IT (audit 2026-09-25). Pool heights are SELF-REPORTED through /relays,
// so the plain max let one relay claiming an absurd height push every guard past its max_block (no tx could land) and
// rank itself first for failover. The max is used only up to RELAY_LEAD_MAX above the median: an honest node a few
// blocks ahead still counts; a liar cannot move the estimate further than that.
const RELAY_LEAD_MAX = 30;
function relayTipEstimate() {
  const med = relayMedianHeight();
  return med ? Math.min(relayMaxHeight(), med + RELAY_LEAD_MAX) : 0;
}
/* A PROPAGATION GUARD IS COMPUTED FROM THE HIGHEST TIP THIS WALLET KNOWS (2026-09-22). Every guarded
 * transaction set min_block = (the relay's tip) + TX_INCLUSION_DELAY. During an update wave a relay that has
 * just restarted serves a tip several blocks behind the network while it catches up, so a wallet on it
 * built a guard that was already in the past everywhere else: a dividend-collect blob built 9 s before
 * block 193750 carried min_block 193748, the nodes that had it built it in, the rest had not received it,
 * and five nodes rolled back one block. The pool's heights are already tracked (relayNoteHeight); the guard
 * now starts from the best of the relay's tip, the pool's highest tip and the last tip this page saw. A
 * guard that is a few blocks LATER than necessary only delays landing; one that is earlier splits. */
function guardFrom(h) { return Math.max(Number(h) || 0, relayTipEstimate(), Number(state.latest) || 0) + TX_INCLUSION_DELAY; }
function relayNoteHeight(h) {
  h = Number(h);
  if (!Number.isFinite(h) || h <= 0) return;
  if (!relayAutoAllowed() || relayPool.switching || !relayPool.list.length) return;
  const med = relayMedianHeight();
  if (!med || h >= med - RELAY_STALE_BLOCKS) return;
  log("warn", i18("log.relayStale",
      "Relay {a} is {n} blocks behind the rest of the network — looking for a current node.",
      { a: relayHost(relayBase()), n: med - h }));
  relayPool.switching = rotateRelay().catch(() => false).finally(() => { relayPool.switching = null; });
}
const LS_RELAY_AUTO = "nado_relay_auto";           // "0" = never switch relays automatically (operator 2026-09-08)
function relayAutoAllowed() { try { return localStorage.getItem(LS_RELAY_AUTO) !== "0"; } catch (e) { return true; } }
function relayNoteFailure() {
  relayPool.fails++;
  if (!relayAutoAllowed()) return;               // the user chose: stay on the home relay, show "offline" instead
  if (relayPool.fails >= RELAY_FAIL_THRESHOLD && !relayPool.switching) {
    relayPool.switching = rotateRelay().catch(() => false).finally(() => { relayPool.switching = null; });
  }
}
// Refresh the candidate list from the CURRENT relay's /relays (time-gated). Home is never listed — it is
// implicitly first — and a candidate on another chain is dropped here, before it can ever be probed.
async function refreshRelayPool(force = false) {
  const now = Date.now();
  if (!force && now - relayPool.lastRefresh < RELAY_POOL_REFRESH_MS) return;
  relayPool.lastRefresh = now;
  let r;
  try { r = await rpcJSON("/relays", { retry: false }); } catch (e) { return; }
  const d = r && r.data;
  if (!d || !Array.isArray(d.relays)) return;
  const list = [];
  for (const e of d.relays) {
    if (!e || typeof e !== "object") continue;
    const url = relayUsable(e.url) ? e.url.replace(/\/+$/, "") : (relayUsable(e.api) ? e.api.replace(/\/+$/, "") : null);
    if (!url || url === homeRelay() || list.some((c) => c.url === url)) continue;
    if (typeof e.chain_id === "string" && CHAIN_ID && e.chain_id !== CHAIN_ID) continue;
    list.push({ url, height: Number(e.height) || 0 });
  }
  relayPool.list = list;
  try { localStorage.setItem(LS_RELAY_POOL, JSON.stringify(list)); } catch (e) {}
  renderRelaySelect();                       // the dropdown follows the list (the first render at boot saw an empty one)
}
async function probeRelay(url) {
  const t0 = Date.now();
  const res = await fetchWithTimeout(url + "/status", { method: "GET", cache: "no-store" }, RELAY_PROBE_TIMEOUT);
  if (!res.ok) throw new RelayUnreachable("relay returned HTTP " + res.status);
  let st; try { st = await res.json(); } catch (e) { throw new RelayUnreachable("relay returned no JSON"); }
  if (!st || typeof st.chain_id !== "string" || !st.chain_id) throw new RelayUnreachable("relay status has no chain_id");
  st._probeMs = Date.now() - t0;                 // how fast it answered — the slow-relay rotation reads this
  return st;
}
// Would we sign against this node? Same chain (never silently cross chains), and at — or within tolerance
// of — the best tip we know about, so we never "fail over" onto a node that is itself stuck.
function relayAcceptable(st) {
  if (CHAIN_ID && netAdopted && st.chain_id !== CHAIN_ID) return false;
  if (typeof st.chain_id === "string" && st.chain_id && st.chain_id !== PAGE_CHAIN) return false;   // a stale tab never moves onto another chain
  const h = Number(st.latest_block_height);
  if (!Number.isFinite(h)) return false;
  // the MEDIAN, which one lying relay cannot move (the estimate may sit RELAY_LEAD_MAX above it — more than this
  // tolerance — so honest relays would fail a bar a liar raised)
  const best = Math.max(Number(state.latest) || 0, relayMedianHeight());
  return h >= best - RELAY_HEIGHT_TOLERANCE;
}
function adoptRelay(url, st) {
  const before = relayBase();
  relayPool.auto = url; relayPool.fails = 0; relayPool.switchedAt = Date.now();
  noteRelayExecPort(relayBase(), st);
  if (st && typeof st.chain_id === "string" && st.chain_id && relayOnPageChain(st.chain_id)) {
    CHAIN_ID = st.chain_id; netAdopted = true;
    try { localStorage.setItem(LS_CHAIN_ID, CHAIN_ID); } catch (e) {}
    const el = $("netTag"); if (el) el.textContent = CHAIN_ID;
  }
  if (st && Number.isInteger(st.finality_depth) && st.finality_depth > 0) FINALITY_DEPTH = st.finality_depth;
  renderRelayTag();
  const after = relayBase();
  if (after === before) return;
  log("info", url
    ? i18("log.relaySwitched", "Relay {a} is not answering — switched to {b} (same chain, tip {h}). The wallet returns to {a} automatically once it is back.", { a: relayHost(before), b: relayHost(after), h: st.latest_block_height })
    : i18("log.relayHome", "Relay {a} is reachable again — switched back.", { a: relayHost(after) }));
  pollOnce().catch(() => {});
}
// The current relay is gone: try home first if we had left it, then the pool by height. Returns true if
// a relay was adopted. Candidates that just failed a probe are skipped for RELAY_BAD_MS so a dead list
// costs one probe each, not one per tick.
async function rotateRelay() {
  const now = Date.now();
  const cur = relayBase();
  relayPool.bad.set(cur, now);
  const cands = [];
  if (relayPool.auto) cands.push({ url: homeRelay(), home: true });
  const _cap = relayTipEstimate() || Infinity;          // rank by height only as far as it is credible (see above)
  const _rank = (c) => Math.min(Number(c.height) || 0, _cap);
  for (const c of [...relayPool.list].sort((a, b) => _rank(b) - _rank(a))) {
    if (c.url === cur || c.url === homeRelay()) continue;
    if ((relayPool.bad.get(c.url) || 0) > now - RELAY_BAD_MS) continue;
    cands.push(c);
  }
  for (const c of cands) {
    let st;
    try { st = await probeRelay(c.url); } catch (e) { relayPool.bad.set(c.url, Date.now()); continue; }
    if (!relayAcceptable(st)) { relayPool.bad.set(c.url, Date.now()); continue; }
    if (!c.home && !(await relayAgreesWithHome(c.url, st.latest_block_height))) { relayPool.bad.set(c.url, Date.now()); continue; }
    adoptRelay(c.home ? null : c.url, st);
    return true;
  }
  return false;
}
// Once per poll tick: keep the list fresh, and drift back home when we are away and home is back.
async function relayMaintain() {
  await refreshRelayPool();
  // WHILE AWAY FROM HOME, RE-CHECK THE CHAIN every 5 min: the adoption-time finalized-hash check is repeated, so a relay
  // that forks after being adopted is dropped too (operator 2026-09-08: "it completely switches ... NOT SECURE").
  if (relayPool.auto && Date.now() - (relayPool.recheckedAt || relayPool.switchedAt) > 300000) {
    relayPool.recheckedAt = Date.now();
    try {
      const st = await probeRelay(relayPool.auto);
      if (!(await relayAgreesWithHome(relayPool.auto, st.latest_block_height))) { relayPool.bad.set(relayPool.auto, Date.now()); adoptRelay(null, null); }
    } catch (e) { /* unreachable: the failure counter handles it */ }
  }
  if (relayPool.auto && Date.now() - relayPool.switchedAt > RELAY_HOME_RETRY_MS && !relayPool.switching) {
    relayPool.switchedAt = Date.now();
    // home must be acceptable AND fast: a slow-but-alive home is exactly what we left (RELAY_HOME_FAST_MS)
    try { const st = await probeRelay(homeRelay()); if (relayAcceptable(st) && st._probeMs <= RELAY_HOME_FAST_MS) adoptRelay(null, st); } catch (e) {}
  }
}
// Execution node (presence dividend + contracts) — same host as the relay, on the exec port THAT RELAY names.
// relayExecPort: relay url -> the `exec_port` its /status advertises (nado.py, NADO_EXEC_PORT). The wallet assumed
// 9273 for every relay, so a node on another exec port served a wallet reading SOME OTHER exec node on 9273 of the same
// host (the gen-29 rehearsal's loopback walk read the live fleet's pool this way). 9273 when the relay names none.
const relayExecPort = new Map();
function noteRelayExecPort(url, st) {
  const p = st && st.exec_port;
  if (url && Number.isInteger(p) && p > 0 && p < 65536) relayExecPort.set(url, p);
}
function execBase() {
  if (state.execUrl) return state.execUrl.replace(/\/+$/, "");
  const b = relayBase();
  // Relay reached on an explicit port (a direct node, e.g. http://ip:9173) -> the exec node is on the port it names
  // (default 9273) of the same host. Relay reached with NO port (served behind a reverse proxy on 80/443, e.g.
  // https://get.nadochain.com) -> the exec node is proxied at /exec on the SAME origin, so keep the origin as-is.
  return /:\d+$/.test(b) ? b.replace(/:\d+$/, ":" + (relayExecPort.get(b) || 9273)) : b;
}

/* PRESENCE DIVIDEND (doc/presence-dividend.md). accrued lives off-L1 on the execution node; "Collect" submits
 * a fee-cheap collect blob, then the accrued amount is claimed to L1 automatically once the exec root that
 * carries it is settled by the bonded quorum. */
function buildBlobTx(wallet, payload, targetBlock, fee, timestamp, minBlock) {
  const draft = { sender: wallet.address, recipient: "blob", amount: 0, timestamp, data: payload,
    nonce: randNonce(), public_key: wallet.publicKey, max_block: targetBlock, chain_id: CHAIN_ID };
  if (minBlock) draft.min_block = minBlock;   // earliest-inclusion (propagation delay) — see TX_INCLUSION_DELAY
  return finalizeTransaction(draft, wallet, fee);
}
// ML-DSA-44 signing is HEDGED (randomized): a rare signature verifies locally yet is rejected by the node /
// peers as "Invalid signature" (the JS and native verifiers disagree on a boundary case). Each rebuild
// re-signs with FRESH randomness and a fresh nonce, so simply resubmitting clears it. Retry ONLY on a
// signature-related rejection — any other rejection (insufficient balance, bad amount, expired) won't be
// fixed by re-signing, so return it immediately. `buildTxFn` MUST build+sign a brand-new tx on each call.
async function submitResilient(buildTxFn, tries = 8) {
  let last = null, tx = null;
  for (let i = 0; i < tries; i++) {
    tx = await buildTxFn();
    let res;
    try { res = await submitTransaction(tx); }
    catch (e) { res = { data: { message: String((e && e.message) || e) } }; }   // network/HTTP error -> retry
    if (res && res.data && res.data.result) return { res, tx };
    last = res;
    const msg = (res && res.data && res.data.message) || "";
    // RETRY the transient rejections a thin/degraded node emits: bad signature draw, a momentary node
    // stall / pool churn (a bare 403), rate-limit, relay unreachable. Only a DEFINITIVE reject (insufficient
    // balance, revert, duplicate, expired target) breaks out — retrying those is pointless.
    const transient = msg === "" || /signature|unreachable|timeout|temporar|degraded|pool|busy|try again|429|forbidden|network/i.test(msg);
    if (!transient) break;
    await new Promise((r) => setTimeout(r, 1500 + i * 900));   // back off to ride out a block-production stall
  }
  return { res: last, tx };
}
function buildDividendWithdrawTx(wallet, addr, amount, nonce, proof, targetBlock, timestamp, minBlock) {
  const draft = { sender: wallet.address, recipient: "dividend_withdraw", amount: 0, timestamp,
    data: { addr, amount, nonce, proof }, nonce: randNonce(), public_key: wallet.publicKey,
    max_block: targetBlock, chain_id: CHAIN_ID };
  // flexibly-landing: min_block is the propagation guard (fork seed h66894 — a claim included by its own
  // node before gossip delivered it). minBlock optional for compatibility with existing callers.
  if (minBlock) draft.min_block = minBlock;
  return finalizeTransaction(draft, wallet, 0);   // fee-exempt
}

/* ----------------------------------------------------------------------------------------------
 * PENDING UNBOND — the second half of leaving savings.
 *
 * `unbond` only RECORDS the request: the coins stay bonded (and slashable) until a matured `withdraw`
 * moves them to spendable. Nothing in the wallet built a withdraw, and nothing showed the request, so an
 * exit begun here could never be finished from here — the amount simply stopped being visible and looked
 * like it had been eaten. This surfaces the request, and completes it the moment it matures.
 * -------------------------------------------------------------------------------------------- */
/** blocks -> a rough human duration, for "unlocks in ~2h" style copy (block_time is 6s) */
function blocksToEta(blocks) {
  const secs = Math.max(0, Number(blocks) || 0) * 6;
  if (secs < 90) return Math.round(secs) + "s";
  if (secs < 5400) return Math.round(secs / 60) + " min";
  if (secs < 172800) return (secs / 3600).toFixed(secs < 36000 ? 1 : 0) + " h";
  return Math.round(secs / 86400) + " d";
}

function buildWithdrawUnbondTx(wallet, amount, releaseBlock, targetBlock, timestamp, includePubkey = true) {
  // data is SELF-DESCRIBING and must match the pending record exactly; max_block must be >= release_block
  // because max_block IS the landing block the maturity check is made against. Fee-exempt like unbond, so
  // a fully-bonded wallet with nothing spendable can always get out.
  // amount is a BigInt, NOT a String: validation compares data["amount"] to the pending record's int with
  // ==, and in Python "20000000000" != 20000000000, so a stringified amount rejects EVERY withdraw. The
  // canonical encoder emits a BigInt as a bare JSON integer, so it round-trips to the int the node expects.
  const draft = { sender: wallet.address, recipient: "withdraw", amount: 0, timestamp,
    data: { amount: BigInt(amount), release_block: Number(releaseBlock) },
    nonce: randNonce(), max_block: targetBlock, chain_id: CHAIN_ID };
  if (includePubkey) draft.public_key = wallet.publicKey;
  return finalizeTransaction(draft, wallet, 0);
}

async function claimMaturedUnbond(pending, auto) {
  if (!state.wallet || state._unbondClaiming) return;
  state._unbondClaiming = true;
  try {
    const acc = await getAccount(state.wallet.address);
    const targetBlock = await nextTargetBlock();
    if (targetBlock < pending.release_block) return;         // not matured at the landing block yet
    // ONE claim per landing window. The poll re-enters here every tick while /get_unbond still shows
    // the pending record — i.e. for the whole submit->landing gap — and every tick used to submit
    // ANOTHER withdraw (fresh nonce -> fresh txid). ~20 duplicates sat in the mempool at once, the
    // history pane showed them all as incoming credit (+200 "pending" for a 10-NADO unbond,
    // 2026-08-19), and every copy but the winner died "no pending unbond to withdraw". The claim is
    // EXACT-landing at targetBlock, so it is decided (landed or dead) once the tip passes it:
    // re-arm only then. (targetBlock - 8 == the tip nextTargetBlock() just read.)
    if (state._unbondClaimTarget && state._unbondClaimTarget > targetBlock - 8) return;
    state._unbondClaimTarget = targetBlock;
    const tx = await buildWithdrawUnbondTx(state.wallet, pending.amount, pending.release_block, targetBlock,
                                     nowSeconds(), !pubkeyEstablished(acc));
    await submitAndReport(tx, "Withdraw", "stakeMsg");
  } catch (e) {
    if (!auto) setMsg("stakeMsg", i18("msg.failed", "failed:") + " " + e.message, "err");
  } finally { state._unbondClaiming = false; }
}

async function refreshUnbond() {
  const panel = $("unbondPanel");
  if (!panel || !state.wallet) return;
  let d = null;
  const v = viewFresh(state.wallet.address);
  if (v && v.unbond) d = v.unbond;
  else try {
    const r = await rpcJSON("/get_unbond?address=" + encodeURIComponent(state.wallet.address), { retry: false });
    if (r.ok && r.data) d = r.data;
  } catch (e) { return; }                                     // relay blip — leave the panel as it was
  const p = d && d.pending;
  panel.classList.toggle("hidden", !p);
  if (!p) return;
  $("unbondAmt").textContent = rawToNado(p.amount) + " NADO";
  const btn = $("btnWithdrawUnbond");
  if (d.matured) {
    $("unbondWhen").textContent = i18("unb.ready", "Unlocked — ready to move into your spendable balance.");
    if (btn) { btn.classList.remove("hidden"); btn.onclick = () => claimMaturedUnbond(p, false); }
    // finish it automatically: there is no decision left to make, and leaving it to the user is exactly
    // how the coins came to look lost in the first place
    claimMaturedUnbond(p, true).catch(() => {});
  } else {
    const left = d.blocks_left || 0;
    $("unbondWhen").textContent = i18("unb.waiting",
      "Unlocks in {n} blocks (~{t}) — at block {b}. It moves to your spendable balance automatically.",
      { n: left, t: blocksToEta(left), b: p.release_block });
    if (btn) btn.classList.add("hidden");
  }
}

async function refreshDividend() {
  if (!state.wallet) return;
  // Surface the dividend section whenever you're actively MINING (so it's discoverable — you watch it
  // accrue from 0), or whenever there's an accrued/pending amount even after you stop. Idle non-miners
  // with nothing accrued don't see it (no clutter). Crucially, show it even if the exec node is briefly
  // unreachable (with a status), so a miner is never left wondering where the dividend went.
  const mining = !!state.mining;
  let d = null, reachable = true;
  try {
    const r = await fetch(execBase() + "/exec/dividend?address=" + encodeURIComponent(state.wallet.address), { cache: "no-store" });
    d = await r.json();
  } catch (e) { reachable = false; }
  const accrued = BigInt((d && d.accrued) || 0);
  state._divAccruedNow = accrued.toString();
  const pending = (d && d.pending) || [];
  show("divWrap", mining || accrued > 0n || pending.length > 0);
  if ($("divAccrued")) $("divAccrued").textContent = reachable ? (rawToNado(accrued) + " NADO") : i18("div.unavail", "exec node unreachable");
  const inflight = state._divInFlight && state._divInFlight.accrued === accrued.toString() && (Date.now() - state._divInFlight.ts) < 600000;
  if (state._divInFlight && !inflight) state._divInFlight = null;   // settled (amount changed) or timed out
  if ($("btnCollectDiv")) {
    $("btnCollectDiv").disabled = !(accrued > 0n) || state._collecting || !!inflight;
    // build the shower in idle time once a collect is possible, so the click creates and rasterises nothing
    if (!$("btnCollectDiv").disabled) (window.requestIdleCallback || setTimeout)(() => showerPreload());
    $("btnCollectDiv").textContent = inflight ? i18("div.inflight", "Collecting — settling on-chain…") : i18("div.collect", "Collect dividend");
  }
  if (!reachable) return;
  // AUTO-CLAIM any collected-but-unclaimed dividend whose proof matches the settled root.
  if (pending.length && !state._claiming) { state._claiming = true; try { await claimPendingDividends(pending); } finally { state._claiming = false; } }
}

// Claims submitted per refresh tick. A wallet can hold dozens of unclaimed nonces (53 on one address,
// 2026-08-24); each claim is its own fee-exempt L1 tx, so the burst is bounded here rather than dumped
// into the mempool at once. Every claim is gated by _divClaimGate until it has had time to land, so the
// backlog drains at DIV_CLAIMS_PER_TICK per tick without ever duplicating a nonce.
const DIV_CLAIMS_PER_TICK = 10;

async function claimPendingDividends(pending) {
  let settled;
  try { settled = await (await fetch(relayBase() + "/get_settled", { cache: "no-store" })).json(); } catch { return; }
  const settledRoot = settled && settled.state_root;
  if (!settledRoot) return;
  const latest = await getLatestBlock(); if (!latest) return;
  // ONE claim per landing attempt (same bug as the unbond auto-claim, 2026-08-19): the exec node
  // lists the dividend as unclaimed until the claim LANDS on L1, so every refresh tick in the
  // submit->landing gap rebuilt the same claim with a fresh txid — 19 duplicates of one nonce sat
  // in the mempool as phantom pending credit. Hold each nonce until the submitted claim has had
  // min_block + one more inclusion delay to land; if it still shows pending after that, resubmit.
  if (!state._divClaimGate) state._divClaimGate = {};
  const due = pending.filter(p => { const g = state._divClaimGate[p.nonce]; return !(g && latest.block_number < g); });
  if (!due.length) return;
  // ONE round trip for every proof (/exec/dividend_proofs), AGAINST the settled root (root=): the exec
  // node's live root keeps moving (accruals every epoch + any contract call), so waiting for it to
  // coincide with a settled root stalled claims for hours on a busy chain. Per-nonce fetches — one
  // request per pending nonce per tick — were what pinned the exec node on 2026-08-24, so the batch
  // is the primary path; the per-nonce endpoint is kept only for an exec node that predates it.
  let proofs = null;
  try {
    const b = await (await fetch(execBase() + "/exec/dividend_proofs?address=" + encodeURIComponent(state.wallet.address) + "&root=" + encodeURIComponent(settledRoot), { cache: "no-store" })).json();
    if (b && Array.isArray(b.proofs)) proofs = new Map(b.proofs.map(pr => [String(pr.nonce), pr]));
  } catch (e) { proofs = null; }
  let submitted = 0;
  for (const p of due) {
    if (submitted >= DIV_CLAIMS_PER_TICK) break;
    try {
      let pr = proofs ? proofs.get(String(p.nonce)) : null;
      if (!pr && !proofs) {      // old exec node: no batch endpoint — fall back to one fetch per nonce
        pr = await (await fetch(execBase() + "/exec/dividend_proof?nonce=" + encodeURIComponent(p.nonce) + "&root=" + encodeURIComponent(settledRoot), { cache: "no-store" })).json();
      }
      if (!pr || pr.state_root !== settledRoot) continue;   // proof must be against the SETTLED root; else wait
      // minBlock: the SAME anti-reorg propagation delay every other flexibly-landing tx uses. A claim
      // without it seeded the h67961 fork split (min_block: None, straight from this call site).
      const tx = await buildDividendWithdrawTx(state.wallet, state.wallet.address, p.amount, p.nonce, pr.proof, latest.block_number + TX_TARGET_MARGIN, nowSeconds(),
        guardFrom(latest.block_number));
      const res = await submitTransaction(tx);
      state._divClaimGate[p.nonce] = latest.block_number + TX_INCLUSION_DELAY * 2;
      submitted++;
      if (res.data && res.data.result) {
        // the claim is what puts these coins in `balance`, so this is the moment auto-save learns they are
        // earnings; if the claim never lands, maybeAutoBond's balance guard simply declines and re-accrues
        state.autoBondDividend += BigInt(p.amount);
        log("ok", i18("log.divCollected", "Dividend collected: +{a} NADO to your balance.", {a: rawToNado(BigInt(p.amount))}));
      }
    } catch (e) { /* not claimable yet (unsettled) — retry next refresh */ }
  }
}

async function collectDividend() {
  if (!state.wallet || state._collecting) return;
  coinShower($("btnCollectDiv"));           // tiered coin shower on click (cosmetic; button is only enabled when a dividend is due)
  state._collecting = true;
  if ($("btnCollectDiv")) $("btnCollectDiv").disabled = true;
  try {
    await _afterPaint();                     // the shower reaches the screen BEFORE signing holds the main thread (see coinShower)
    const latest = await getLatestBlock();
    if (!latest) throw new RelayUnreachable("relay unavailable");
    const tx = await buildBlobTx(state.wallet, { op: "collect_dividend" }, latest.block_number + TX_TARGET_MARGIN, MIN_TX_FEE, nowSeconds(),
      guardFrom(latest.block_number));   // propagation delay -> identical producer mempools (anti-reorg)
    const res = await submitTransaction(tx);
    if (res.data && res.data.result) {
      state._divInFlight = { accrued: (state._divAccruedNow || "0"), ts: Date.now() };
      log("ok", i18("div.collecting", "Dividend collection submitted — it lands in your balance automatically once the exec root is settled (a few minutes)."));
    }
    else log("err", i18("log.collectRejected", "Collect rejected: {m}", {m: (res.data && (res.data.message || ""))}));
  } catch (e) { log(isTransient(e) ? "warn" : "err", i18("log.collectFailed", "Collect failed: {m}", {m: e.message})); }
  finally { state._collecting = false; }
}

/* CASH OUT playable tokens (exec -> L1), from the WALLET.
 *
 * The Playable row has always shown the balance and its tooltip has always promised "cash out any time to
 * get NADO back" — but the only cash-out control lived in the GAME pages (nadodapp.wireWallet's ⬇ Cash out
 * slider). So a player who won, opened their wallet and looked, saw a number they could not act on, and had
 * to guess that the way out was back through a game. Exactly the pending-unbond gap this file already fixed
 * once: "an exit begun here could never be finished from here".
 *
 * Same op the SDK submits (`bridge_withdraw`, nadodapp.js:1105), so both paths stay one mechanism. The
 * amount is asked for rather than assumed — cashing out everything by default would be a surprise for
 * someone mid-session with a table still staked. Blank/short-hand "all" is offered as the default value. */
async function cashOutExec() {
  if (!state.wallet || state._cashingOut) return;
  const btn = $("btnExecCashOut");
  let bal = 0n;
  try {
    const b = await (await fetch(execBase() + "/exec/bridge?provisional=1", { cache: "no-store" })).json();
    bal = BigInt((b.balances || {})[state.wallet.address] || 0);
  } catch (e) { log("err", i18("exec.balUnreachable", "Exec node unreachable — can't read your playable balance right now.")); return; }
  if (bal <= 0n) { log("err", i18("exec.nothingToCashOut", "Nothing to cash out — your playable balance is 0.")); return; }

  const entered = await uiPrompt({
    title: i18("exec.cashOutHow", "Cash out how much? (you have {a} NADO playable)", { a: rawToNado(bal) }),
    value: rawToNado(bal),
  });
  if (entered == null) return;
  let raw;
  try { raw = nadoToRaw(String(entered).trim()); } catch (e) { raw = 0n; }
  if (!raw || raw <= 0n) { log("err", i18("exec.badAmount", "Enter an amount to cash out.")); return; }
  // Re-check against the balance we just read: the games spend from this same balance, so a stale number
  // here would submit a withdraw the exec layer rejects.
  if (raw > bal) { log("err", i18("exec.cashOutShort", "You only have {a} NADO playable.", { a: rawToNado(bal) })); return; }

  const okc = await uiConfirm({
    title: i18("exec.cashOutTitle", "Cash out playable tokens"),
    body: i18("exec.cashOutBody", "Move {a} NADO from your playable (game) balance back to your L1 wallet. It lands automatically once the execution layer settles — usually well under a minute.", { a: rawToNado(raw) }),
    confirmText: i18("exec.cashOutGo", "Cash out"),
  });
  if (!okc) return;

  state._cashingOut = true;
  if (btn) btn.disabled = true;
  try {
    const { res } = await submitResilient(async () => {
      const latest = await getLatestBlock();
      if (!latest) throw new RelayUnreachable("relay unavailable");
      return buildBlobTx(state.wallet, { op: "bridge_withdraw", amount: raw }, latest.block_number + TX_TARGET_MARGIN,
        MIN_TX_FEE, nowSeconds(), guardFrom(latest.block_number));
    });
    if (res && res.data && res.data.result)
      log("ok", i18("exec.cashOutSent", "Cash-out submitted — {a} NADO returns to your wallet once it settles.", { a: rawToNado(raw) }));
    else
      log("err", i18("exec.cashOutRejected", "Cash-out rejected: {m}", { m: (res && res.data && (res.data.message || "")) || "" }));
  } catch (e) { log("err", i18("exec.cashOutFailed", "Cash-out failed: {m}", { m: e.message })); }
  finally { state._cashingOut = false; if (btn) btn.disabled = false; refreshCashOuts().catch(() => {}); }
}

/* ==== CASH-OUT CLAIM (exec -> L1, the second half) ====
 *
 * A cash-out blob only DEBITS the playable balance and records a withdrawal on the exec layer. The coins reach L1
 * when an L1 `bridge_withdraw` tx proves that record against a SETTLED exec root (ops/transaction_ops.py, recipient
 * "bridge_withdraw"). Nothing in the product ever built that tx: every cash-out from the wallet and from every game
 * stopped halfway, and on 2026-10-10 four of them (10.06 NADO) sat debited and unpaid while the confirm dialog
 * promised "it lands automatically". This finishes them: /exec/withdrawals lists this address's records with a proof
 * once L1's settled root covers them, and each is claimed AUTOMATICALLY — from the wallet's poll, and from a game page
 * through the background signer (resumePendingExecSign, call.bridge_claim). The claim is fee-exempt and must be
 * self-claimed (sender == addr), so it can only ever pay this wallet: no confirm, nothing to decide.
 *
 * Landed = the record is GONE: the exec node drops it only when the claim FINALIZES on L1 (state.drop_claimed). That is
 * the only moment this says "received" — a submit that returned ok is "confirming", never success. */
const CASH_CLAIMS_PER_TICK = 4;

// The L1 claim, field for field what construct_bridge_withdraw_tx builds (default namespace, so no `ns`), plus the
// min_block propagation guard every flexibly-landing tx carries (bridge_withdraw lands flexibly — block_ops
// _lands_flexibly; construct_bridge_withdraw_tx omits it, the only difference). amount is a BigInt so it rides as a
// bare JSON integer of any size: validation asserts an int and the proof binds the exact value. INVARIANT: tests/test_bridge_claim_js_matches_node.py builds this in node and has L1's
// validate_transaction accept it — change a field here and that test is what tells you.
// how long a submitted claim is held before it may be re-sent — a local resend hold, NOT a landing guard (that is
// guardFrom, on the tx itself)
const CASH_RESEND_HOLD_BLOCKS = TX_INCLUSION_DELAY * 4;
function buildBridgeClaimTx(wallet, addr, amount, nonce, proof, targetBlock, timestamp, minBlock) {
  const draft = { sender: wallet.address, recipient: "bridge_withdraw", amount: 0, timestamp,
    data: { addr, amount: BigInt(amount), nonce: String(nonce), proof }, nonce: randNonce(), public_key: wallet.publicKey,
    max_block: targetBlock, chain_id: CHAIN_ID };
  if (minBlock) draft.min_block = minBlock;
  return finalizeTransaction(draft, wallet, 0);   // fee-exempt
}

/** this address's unclaimed cash-outs from the exec node, or null (unreachable / an exec node without the route) */
async function fetchCashOuts(root) {
  const q = "/exec/withdrawals?address=" + encodeURIComponent(state.wallet.address) + (root ? "&root=" + encodeURIComponent(root) : "");
  try {
    const r = await fetch(execBase() + q, { cache: "no-store" });
    if (!r.ok) return null;
    const d = await r.json();
    return d && Array.isArray(d.pending) ? d : null;
  } catch (e) { return null; }
}

/** blocks until the next settle is expected to cover a record made now (settle cadence minus how far into it we are,
 *  plus the landing of the claim itself); a settle that is already overdue reads as the minimum, not a negative */
function cashOutWaitBlocks(d) {
  const every = Number(d && d.settle_every) || 30, cur = Number(d && d.cursor), sc = Number(d && d.settled_cursor);
  const into = Number.isFinite(cur) && Number.isFinite(sc) && sc >= 0 ? Math.max(0, cur - sc) : 0;
  return Math.max(0, every - into) + TX_INCLUSION_DELAY * 2;
}

/** Claim every provable, not-in-flight record in `d` (opts.only: one nonce). Each submitted nonce is held until its claim
 *  has had time to land (the record stays listed until the claim FINALIZES, so without the gate every poll would
 *  rebuild it with a fresh txid — the duplicate-claim bug the dividend and unbond claims both shipped once). Returns
 *  {submitted, txid, err}. */
async function claimCashOuts(d, opts = {}) {
  const out = { submitted: 0, txid: "", err: "" };
  if (!state.wallet || !d || !d.pending.length) return out;
  if (state._cashClaiming) { out.err = "busy"; return out; }
  state._cashClaiming = true;
  try {
    // the proof must be against the root L1 holds as SETTLED — the relay's answer is the one the claim is validated
    // against, so it overrules the exec node's (6 s cached) hint; ask again against the relay's root if they differ
    let settled = null;
    try { settled = await (await fetch(relayBase() + "/get_settled", { cache: "no-store" })).json(); } catch (e) {}
    const settledRoot = settled && settled.state_root;
    if (!settledRoot) { out.err = "no settled root"; return out; }
    if (d.pending.some((p) => p.proof && p.state_root !== settledRoot)) d = (await fetchCashOuts(settledRoot)) || d;
    const latest = await getLatestBlock();
    if (!latest) { out.err = "relay unavailable"; return out; }
    if (!state._cashGate) state._cashGate = {};
    for (const p of d.pending) {
      if (out.submitted >= CASH_CLAIMS_PER_TICK) break;
      if (opts.only && String(p.nonce) !== String(opts.only)) continue;
      if (!p.proof || p.state_root !== settledRoot) { if (opts.only) out.err = "not settled yet"; continue; }
      const g = state._cashGate[p.nonce];
      if (g && latest.block_number < g.until) { if (opts.only) { out.txid = g.txid; out.submitted++; } continue; }   // already on its way
      const { res, tx } = await submitResilient(async () => buildBridgeClaimTx(state.wallet, state.wallet.address, p.amount,
        p.nonce, p.proof, latest.block_number + TX_TARGET_MARGIN, nowSeconds(), guardFrom(latest.block_number)));
      if (res && res.data && res.data.result) {
        state._cashGate[p.nonce] = { until: latest.block_number + CASH_RESEND_HOLD_BLOCKS, txid: tx.txid, amount: String(p.amount) };
        out.submitted++; out.txid = tx.txid;
      } else {
        out.err = (res && res.data && res.data.message) || "rejected";
      }
    }
  } finally { state._cashClaiming = false; }
  if (out.err) state._cashLastErr = out.err; else if (out.submitted) state._cashLastErr = "";
  return out;
}

async function refreshCashOuts() {
  const panel = $("cashOutPanel");
  if (!panel || !state.wallet) return;
  const d = await fetchCashOuts();
  if (!d) return;                                              // exec blip — leave the panel as it was
  const pending = d.pending;
  // LANDED: a nonce we claimed that the exec node no longer lists finalized on L1 — the first true "received"
  const listed = new Set(pending.map((p) => String(p.nonce)));
  for (const [n, g] of Object.entries(state._cashGate || {})) {
    if (listed.has(String(n))) continue;
    log("ok", i18("cash.received", "Cash-out received: +{a} NADO is in your spendable balance.", { a: rawToNado(BigInt(g.amount || 0)) }));
    delete state._cashGate[n];
  }
  panel.classList.toggle("hidden", !pending.length);
  if (!pending.length) return;
  let total = 0n; for (const p of pending) total += BigInt(p.amount || 0);
  $("cashOutAmt").textContent = rawToNado(total) + " NADO";
  if (pending.some((p) => p.proof)) await claimCashOuts(d).catch(() => {});
  const tip = Number(state.latest) || 0;
  const inflight = pending.filter((p) => { const g = (state._cashGate || {})[p.nonce]; return g && tip < g.until; });
  const ready = pending.filter((p) => p.proof && !inflight.includes(p));
  const btn = $("btnClaimCashOut");
  let line;
  if (inflight.length) line = i18("cash.confirming", "Claim sent — confirming in a block. It shows in your balance as soon as it lands.");
  else if (ready.length) line = state._cashLastErr
    ? i18("cash.retrying", "Claim not accepted yet ({m}) — retrying automatically.", { m: state._cashLastErr })
    : i18("cash.ready", "Settled — moving it to your spendable balance now.");
  else line = i18("cash.waiting", "Waiting for the next settlement (~{t}). It then moves to your spendable balance automatically.",
    { t: blocksToEta(cashOutWaitBlocks(d)) });
  $("cashOutWhen").textContent = line;
  if (btn) {
    btn.classList.toggle("hidden", !(ready.length && !inflight.length));
    btn.disabled = !!state._cashClaiming;
    btn.onclick = async () => {
      btn.disabled = true;
      const fresh = await fetchCashOuts();
      const r = fresh ? await claimCashOuts(fresh, { manual: true }) : { err: "exec node unreachable" };
      if (r.err && !r.submitted) log("err", i18("cash.claimFailed", "Claim failed: {m}", { m: r.err }));
      refreshCashOuts().catch(() => {});
    };
  }
}
/* ==== end CASH-OUT CLAIM ==== */

// A relay that is momentarily unreachable — a fetch reject (offline/DNS/TLS), a request timeout, an
// HTTP 5xx/429, or a non-JSON body (a proxy 502 HTML page). This is EXPECTED and transient: the node
// bounces for a few seconds on a restart/crash-restart, and Cloudflare/nginx answer with an error page
// meanwhile. Callers treat it as "retry quietly", NOT as a hard failure to scare the user with.
class RelayUnreachable extends Error {
  constructor(msg) { super(msg); this.name = "RelayUnreachable"; this.transient = true; }
}
// Transient = the relay is momentarily unreachable, NOT a registration failure. fetchWithTimeout tags its errors, but
// the registration path also uses bare fetch(): a node restart there surfaced as "Registration error: Failed to fetch"
// (2026-09-07 13:09, during an update wave). Browsers spell that TypeError three ways — match all of them.
function isTransient(e) {
  if (!e) return false;
  if (e.transient) return true;
  const m = String(e.message || e);
  return e.name === "TypeError" && /failed to fetch|networkerror|load failed|network request failed/i.test(m);
}

async function fetchWithTimeout(url, opts, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } catch (e) {
    // AbortError (timeout) and TypeError ("Failed to fetch") are both transient reachability failures.
    throw new RelayUnreachable(e && e.name === "AbortError" ? "relay timed out" : "relay unreachable");
  } finally {
    clearTimeout(timer);
  }
}

// GET a JSON endpoint with a timeout and ONE silent retry on a transient blip, so a ~5 s node restart
// is ridden out instead of surfaced. Returns {ok, status, data}. A response that isn't JSON (proxy
// error page) or a 5xx/429 is treated as unreachable: after the retry it throws RelayUnreachable, so
// read callers can `return null` and write callers (registration) can retry quietly.
async function rpcJSON(path, { timeout = 12000, retry = true } = {}) {
  const url = relayBase() + path;
  let lastTransient;
  for (let attempt = 0; attempt <= (retry ? 1 : 0); attempt++) {
    const t0 = Date.now();
    try {
      const res = await fetchWithTimeout(url, { method: "GET", cache: "no-store" }, timeout);
      const text = await res.text();
      let data, parsed = true;
      try { data = JSON.parse(text); } catch { parsed = false; data = text; }
      // A 5xx/429, or a 200 whose body isn't JSON, is a proxy/relay blip — retry rather than trust it.
      if (res.status >= 500 || res.status === 429 || !parsed) {
        lastTransient = new RelayUnreachable("relay returned HTTP " + res.status);
        lastTransient.status = res.status;
        continue;
      }
      relayNoteSuccess(Date.now() - t0);
      return { ok: res.ok, status: res.status, data };
    } catch (e) {
      if (!isTransient(e)) throw e;      // a real bug in our code, not a reachability blip
      lastTransient = e;
    }
  }
  // A rate limit means THIS wallet is asking too often — switching relays to dodge it would be exactly the
  // wrong lesson, so it never counts toward failover. Everything else (timeouts, 5xx, HTML error pages) does.
  // Likewise a 4xx with an HTML body (an older node without the endpoint we asked for) is a missing
  // feature, not a dead relay. Only unreachable/timeout (no status) and 5xx count.
  if (!(lastTransient && lastTransient.status != null && lastTransient.status < 500)) relayNoteFailure();
  throw lastTransient || new RelayUnreachable("relay unreachable");
}

// The latest block, or null when the relay is momentarily unreachable (never throws for a blip, so the
// poll loop just shows "disconnected" and retries next tick instead of logging an error).
// EXEC-NODE JSON, with rpcJSON's contract. nado-exec is a SEPARATE service, so it restarts, 502s and
// goes away independently of the relay — and every shielded-pool call reached it as a bare
// `(await fetch(...)).json()`. On an HTML error page (a restart, a proxy 502, an outage) `.json()` throws
// a SyntaxError, and the caller's catch printed its raw text:
//
//     Shielded-pool error: Unexpected token '<', "<!DOCTYPE "... is not valid JSON
//
// which names neither the service that is down nor whether it is worth retrying. rpcJSON has handled
// exactly this for the relay all along; the exec node simply had no equivalent.
async function execJSON(path, { base = null, method = "GET", body = null, timeout = 15000 } = {}) {
  const url = (base || execBase()) + path;
  const opts = method === "GET"
    ? { method, cache: "no-store" }
    : { method, cache: "no-store", headers: { "Content-Type": "application/json" }, body };
  let res;
  try {
    res = await fetchWithTimeout(url, opts, timeout);        // already throws RelayUnreachable on network/timeout
  } catch (e) {
    throw new RelayUnreachable(i18("exec.unreachable",
      "the exec node is unreachable right now — try again in a moment"));
  }
  const text = await res.text();
  try { return JSON.parse(text); }
  catch {
    throw new RelayUnreachable(i18("exec.notJson",
      "the exec node returned no data (HTTP {s}) — it may be restarting; try again in a moment",
      { s: res.status || "?" }));
  }
}

/* WALLET VIEW — one round trip per poll tick (2026-09-06). Every tick used to fan out into six relay calls
 * (get_latest_block, get_account ×2, mining_status, get_unbond, get_account_mempool); with ~100 open wallets
 * that was ~110 req/s and the relay's largest remaining cost was per-request overhead, not the reads.
 * pollOnce fetches /wallet_view once and the getters below answer from it while it is fresh (VIEW_FRESH_MS).
 * A relay without the route (404) marks it unsupported for a while and the getters fall back to their own
 * endpoints, so an old node keeps working exactly as before. Never cache across addresses. */
const VIEW_FRESH_MS = 4000;
const VIEW_UNSUPPORTED_MS = 10 * 60 * 1000;
const walletView = { at: 0, addr: null, data: null, unsupportedAt: 0 };
async function fetchWalletView(addr) {
  if (Date.now() - walletView.unsupportedAt < VIEW_UNSUPPORTED_MS) return null;
  try {
    const r = await rpcJSON("/wallet_view?address=" + encodeURIComponent(addr) + "&since=" + msgCursor(), { retry: false });
    if (r.status === 404) { walletView.unsupportedAt = Date.now(); return null; }
    if (!r.ok || !r.data || typeof r.data !== "object" || !r.data.latest) return null;
    walletView.at = Date.now(); walletView.addr = addr; walletView.data = r.data;
    return r.data;
  } catch (e) { if (isTransient(e)) return null; throw e; }
}
/* AN OPEN WALLET FOLLOWS THE BUILD IT IS SERVED FROM (2026-09-22). Nothing reloaded a tab when its relay
 * moved to a new commit, so a validator who left the wallet open for days kept running the old duty code
 * long after the fix that mattered to them shipped — every wallet fix this month reached external users
 * only on their next manual reload. Once a minute the page asks its OWN origin (the node that served this
 * file, so its commit and this file move together) which commit it runs. The first answer after load is
 * the baseline; a commit never seen in this browser session means a new build is live, and the page
 * reloads at the next idle moment: no modal open, no field focused, nothing in flight. The seen-set in
 * sessionStorage is what stops a reload loop if the served file ever lags the reported commit. */
const BUILD_CHECK_MS = 60000;
let _bootCommit = null, _reloadArmed = false;
function _seenBuilds() { try { return JSON.parse(sessionStorage.getItem("nado_builds_seen") || "[]"); } catch (e) { return []; } }
function _rememberBuild(c) { try { const s = _seenBuilds(); if (!s.includes(c)) { s.push(c); sessionStorage.setItem("nado_builds_seen", JSON.stringify(s.slice(-8))); } } catch (e) {} }
function noteBuild(commit) {
  if (!commit || typeof commit !== "string") return false;
  if (_bootCommit === null) { _bootCommit = commit; _rememberBuild(commit); return false; }
  if (commit === _bootCommit || _reloadArmed || _seenBuilds().includes(commit)) return false;
  _rememberBuild(commit);
  _reloadArmed = true;
  log("info", i18("log.newBuild", "A new wallet build is live — this page will reload when idle."));
  reloadWhenIdle();
  return true;
}
function walletIdle() {
  const el = document.activeElement;
  const typing = !!(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable));
  const modal = !!(_modalEl && !_modalEl.classList.contains("hidden"));
  return !typing && !modal && !_randaoBusy && !state._collecting && !state._cashingOut
    && !state.registering && !state.pendingRegisterTx && !state.autoBondPending;
}
function reloadWhenIdle() {
  if (walletIdle()) { location.reload(); return; }
  setTimeout(reloadWhenIdle, 5000);
}
function staleChainMsg(other) {
  return i18("net.staleTab", "This page was loaded for {a}, and the network is now {b}. Nothing was sent: reload the page (it reloads by itself when idle).", { a: PAGE_CHAIN, b: other });
}
// the current relay's chain (refreshNetIdentity, adoptRelay): true when it is this page's; otherwise the page goes stale
// once, says so, and reloads when idle IF its own origin now serves the other chain (a reload then brings the matching
// code; when only a chosen relay is elsewhere, reloading would change nothing). Back on PAGE_CHAIN clears it.
function relayOnPageChain(cid) {
  if (cid === PAGE_CHAIN) { staleChain = ""; return true; }
  if (staleChain !== cid) {
    staleChain = cid;
    log("err", staleChainMsg(cid));
    if (/^https?:/.test(location.protocol)) {
      fetch(location.origin + "/status", { cache: "no-store" }).then((r) => r.json()).then((st) => {
        if (st && typeof st.chain_id === "string" && st.chain_id && st.chain_id !== PAGE_CHAIN && !_reloadArmed) { _reloadArmed = true; reloadWhenIdle(); }
      }).catch(() => {});
    }
  }
  return false;
}
async function checkBuild() {
  if (!/^https?:/.test(location.protocol)) return;
  try {
    const st = await (await fetch(location.origin + "/status", { cache: "no-store" })).json();
    noteBuild(st && st.running_commit);
  } catch (e) { /* origin unreachable for a moment — next minute */ }
}
function viewFresh(addr) {
  const v = walletView;
  return (v.data && Date.now() - v.at < VIEW_FRESH_MS && (!addr || v.addr === addr)) ? v.data : null;
}
async function getLatestBlock() {
  const v = viewFresh(null); if (v && v.latest) return v.latest;
  try { return (await rpcJSON("/get_latest_block")).data; }
  catch (e) { if (isTransient(e)) return null; throw e; }
}
async function getAccount(address) {
  const v = viewFresh(address); if (v && "account" in v && !v.account_error) return v.account;
  try {
    const r = await rpcJSON("/get_account?address=" + encodeURIComponent(address));
    return r.ok ? r.data : null;
  } catch (e) { if (isTransient(e)) return null; throw e; }   // relay blip -> unknown, not an error
}
async function getMiningStatus(address) {
  const v = viewFresh(address); if (v && v.mining_status) return v.mining_status;
  try {
    const r = await rpcJSON("/mining_status?address=" + encodeURIComponent(address));
    return r.ok ? r.data : null;
  } catch (e) { if (isTransient(e)) return null; throw e; }
}

/* Submit a transaction. A post-quantum (ML-DSA-44) tx is ~7.8 KB — far past a URL's safe length —
 * so we POST the canonical JSON body (BigInt-safe; the node json.loads() it back to the identical dict). */
// OUTBOX: every transaction this wallet was told "accepted" for is remembered until it is MINED or past
// its max_block, and re-broadcast meanwhile. A relay that restarts (its mempool is not durable) or
// simply drops a tx can no longer make it vanish after saying yes — inclusion is verified, not assumed.
const LS_OUTBOX = "nado_outbox";
const outboxLoad = () => { try { return JSON.parse(localStorage.getItem(LS_OUTBOX) || "[]"); } catch (e) { return []; } };
const outboxSave = (a) => { try { localStorage.setItem(LS_OUTBOX, JSON.stringify(a.slice(-20))); } catch (e) {} };
function outboxAdd(tx) {
  if (!tx || !tx.txid) return;
  const a = outboxLoad().filter((e) => e.txid !== tx.txid);
  a.push({ txid: tx.txid, max_block: Number(tx.max_block || 0), tx, at: Date.now(), tries: 0 });
  outboxSave(a);
}
async function outboxTick(latest) {
  const a = outboxLoad(); if (!a.length) return;
  const keep = [];
  for (const e of a) {
    try {
      const r = await fetch(relayBase() + "/get_transaction?txid=" + encodeURIComponent(e.txid), { cache: "no-store" });
      if (r.ok) continue;                                                     // mined — done
      if (e.max_block && latest > e.max_block) {                              // window closed, never mined
        log("err", i18("outbox.expired", "Transaction {t}… was accepted but never included before its target block — it did not happen; send it again.", { t: e.txid.slice(0, 12) }));
        continue;
      }
      if (Date.now() - (e.last || e.at) > 45000) {                            // still in its window: re-broadcast (idempotent)
        e.last = Date.now(); e.tries = (e.tries || 0) + 1;
        try { await _submitTransactionRaw(e.tx); } catch (x) {}
      }
    } catch (x) {}
    keep.push(e);
  }
  outboxSave(keep);
}
async function submitTransaction(tx) {
  const out = await _submitTransactionRaw(tx);
  if (out && out.data && out.data.result) outboxAdd(tx);
  return out;
}
async function _submitTransactionRaw(tx) {
  // THE ONE SUBMIT PATH refuses for a stale tab (see PAGE_CHAIN): nothing signed under this page's rules reaches a chain
  // whose rules differ, whatever built it
  if (staleChain || (tx && tx.chain_id !== undefined && tx.chain_id !== PAGE_CHAIN)) {
    return { ok: false, status: 0, data: { result: false, message: staleChainMsg(staleChain || String(tx.chain_id)) } };
  }
  const payload = canonicalize(tx);
  // POST the canonical JSON body — the only submit path (a PQ tx is far too large for a GET URL).
  const res = await fetch(relayBase() + "/submit_transaction", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: payload,
  });
  const text = await res.text();
  let data;
  // A non-JSON body means the relay/proxy returned an HTML error page (e.g. a Cloudflare 502). NEVER surface
  // that raw HTML — it would render a whole page inside an alert. Show a clean status-coded message instead.
  try { data = JSON.parse(text); }
  catch { data = { result: false, message: res.ok ? (text || "").slice(0, 200)
    : i18("err.relayHttp", "The relay is unreachable right now (HTTP {s}). Please try again in a moment.", { s: res.status || "?" }) }; }
  return { ok: res.ok, status: res.status, data };
}

/* ----------------------------------------------------------------------------------------------
 * UI helpers
 * -------------------------------------------------------------------------------------------- */
const $ = (id) => document.getElementById(id);
const show = (id, on = true) => { const el = $(id); if (el) el.classList.toggle("hidden", !on); };

function log(kind, msg) {
  const el = $("log");
  const line = document.createElement("div");
  line.className = "line";
  const t = new Date().toLocaleTimeString();
  line.innerHTML = `<span class="t">${t}</span> <span class="${kind}">${escapeHtml(msg)}</span>`;
  el.appendChild(line);
  el.scrollTop = el.scrollHeight;
  if (state.wallet) show("logCard", true);              // the activity log is part of the wallet, not of onboarding
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}
// H-5: coerce a relay-supplied field to a plain number before interpolating it into innerHTML. A hostile (or
// MITM'd) relay can return ANY JSON for /mining_status, /status, /htlcs, etc.; `x ?? 0` only replaces
// null/undefined and passes a hostile STRING through unchanged, so an "<img src=x onerror=…>" payload would be
// parsed into the DOM and could exfiltrate the (default-plaintext) wallet seed. `+x` turns any non-numeric
// value into NaN → 0, so no markup can ever reach a numeric sink. Non-numeric relay strings that must be shown
// (hashes, addresses, statuses) go through escapeHtml instead.
function num(x) { return Number.isFinite(+x) ? +x : 0; }
// H-5 companion: BigInt() throws on a non-numeric string, which would break a whole relay-driven list render;
// return 0n instead so one hostile field can't blank the UI (and can't inject — the value is used numerically).
function bnum(x) { try { return BigInt(x || 0); } catch { return 0n; } }

function humanizeSeconds(s) {
  if (s == null) return "—";
  s = Math.round(s);
  if (s < 60) return s + "s";
  if (s < 3600) return Math.floor(s / 60) + "m " + (s % 60) + "s";
  if (s < 86400) return Math.floor(s / 3600) + "h " + Math.floor((s % 3600) / 60) + "m";
  return Math.floor(s / 86400) + "d " + Math.floor((s % 86400) / 3600) + "h";
}

function rawToNado(raw) {
  raw = BigInt(raw);
  const neg = raw < 0n;
  if (neg) raw = -raw;
  const whole = raw / DENOMINATION;
  const frac = (raw % DENOMINATION).toString().padStart(10, "0").replace(/0+$/, "");
  return (neg ? "-" : "") + whole.toString() + (frac ? "." + frac : "");
}
// DECIMAL SEPARATOR: accept BOTH "." and ",". Most of Europe types "0,5" — on a phone that is not even a
// choice, because iOS/Android render the decimal key from the DEVICE LOCALE, so a European keyboard offers
// a comma and no dot at all. This function used to reject that outright ("invalid amount"), which made the
// wallet unusable for depositing/sending from those phones. The dApp SDK (nadodapp.js nadoToRaw) already
// accepted commas; the wallet did not, so the two disagreed.
//
// The ambiguous case is a group separator: "1,000" could be one thousand (EU grouping) or 1.0 (comma as
// decimal). The rule here, in order:
//   * spaces / NBSP / apostrophes are ALWAYS grouping — stripped.
//   * if BOTH separators appear, the LAST one is the decimal and the other is grouping ("1.234,56", "1,234.56").
//   * if only ONE appears, it is the DECIMAL separator ("1,5" -> 1.5, "1,000" -> 1.0).
// The last rule is deliberate: reading a lone separator as decimal can only UNDER-state an amount, while
// reading it as grouping could silently send a thousand times more than the user meant. Under-sending is an
// annoyance; over-sending is a loss. This also matches the SDK, so both paths agree on every input.
function nadoToRaw(amountStr) {
  let s = String(amountStr).trim().replace(/[\s  ']/g, "");
  const lastDot = s.lastIndexOf("."), lastCom = s.lastIndexOf(",");
  if (lastDot >= 0 && lastCom >= 0) {
    const dec = Math.max(lastDot, lastCom);
    s = s.slice(0, dec).replace(/[.,]/g, "") + "." + s.slice(dec + 1);
  } else {
    s = s.replace(",", ".");
  }
  const m = s.match(/^(\d+)(?:\.(\d{1,10}))?$/);
  if (!m) throw new Error("invalid amount");
  const whole = BigInt(m[1]);
  const frac = BigInt((m[2] || "").padEnd(10, "0"));
  return whole * DENOMINATION + frac;
}

// Estimate the bonded ("savings") lane APY from recent on-chain performance, plus the presence dividend.
// Reward model (protocol.py): a bonded block pays the producer 50% (dividend 40%, treasury 10%); an open block
// pays the producer 20% (dividend 70%, treasury 10%). The bonded lane mints (epoch_length - k_open)/epoch_length
// of blocks (70%). Bonded rewards are shared across the lane's producing weight (curved shares of B_MIN = 10 NADO), so the APY on
// staked capital ≈ (annual bonded producer reward ÷ total bonded shares) ÷ B_MIN. The dividend is paid to
// PRESENT open-lane miners (not to stake), so it's shown separately as a capital-free bonus.
const B_MIN_RAW = BigInt(P.B_MIN);         // protocol.B_MIN: 10 NADO per bonded selection share
const BASE_SUBSIDY_RAW = BigInt(P.BASE_SUBSIDY);   // protocol.BASE_SUBSIDY: 0.1 NADO/block, the max emission per block
// FIDELITY_CAP (imported): continuous recerts to fully ramp the open bonus.
let FIDELITY_MIN_GAP_EPOCHS = P.FIDELITY_MIN_GAP_EPOCHS;   // a recert earns +1 only this far after the previous one (adopted from /status)
// Reward split per lane (protocol.py, basis points) — shown on the Selection lanes card: TREASURY_BPS (every block's
// treasury cut), OPEN_TIP_BPS (open-lane producer's tip; the rest minus treasury is the presence pot) and
// BONDED_DIVIDEND_BPS (savings-lane slice into the presence pot) are imported from /protocol.js above.
async function estimateSavingsApy() {
  const box = $("apyResult");
  if (!box) return;
  box.textContent = i18("apy.calc", "estimating from recent blocks…");
  try {
    const addr = state.wallet && state.wallet.address;
    // rpcJSON returns a {ok,status,data} envelope — unwrap .data (reading fields off the envelope zeroed
    // out total_bonded_shares / block_number / block_reward and produced the "0 blocks / no stake" bug).
    const ms = (await rpcJSON("/mining_status" + (addr ? "?address=" + encodeURIComponent(addr) : ""))).data || {};
    const tip = (await rpcJSON("/get_latest_block")).data || {};
    const n = num(tip.block_number);
    const nums = []; for (let i = 0; i < 30 && n - i > 0; i++) nums.push(n - i);
    const blks = await Promise.all(nums.map((x) => rpcJSON("/get_block?number=" + x).then((r) => r.data).catch(() => null)));
    const rewards = blks.filter(Boolean).map((b) => { try { return BigInt(b.block_reward || 0); } catch { return 0n; } }).filter((r) => r > 0n);
    const avgReward = rewards.length ? Number(rewards.reduce((a, b) => a + b, 0n) / BigInt(rewards.length)) : Number(BASE_SUBSIDY_RAW);
    const blockTime = num(ms.block_time) || state.blockTime || 8;
    const epochLen = num(ms.epoch_length) || EPOCH_LENGTH;
    const kOpen = num(ms.k_open) || 12;
    const bondedFrac = (epochLen - kOpen) / epochLen, openFrac = kOpen / epochLen;
    // The relay's savings-lane total can lag a bond you made against a different node, and it counts a
    // newly-bonded identity's RAMPED weight (which starts small). Fall back to your OWN bonded shares — read
    // straight from your account balance, so a staker always gets a figure even if the lane total hasn't caught it.
    let totalShares = num(ms.total_bonded_shares), myShares = num(ms.my_bonded_shares);
    if (addr) {
      try {
        const acc = (await rpcJSON("/get_account?address=" + encodeURIComponent(addr))).data || {};
        myShares = Math.max(myShares, Number(BigInt(acc.bonded || 0) / B_MIN_RAW));   // shares = bonded // B_MIN
      } catch (e) { /* keep ms.my_bonded_shares */ }
    }
    const effTotal = Math.max(totalShares, myShares);   // never let a stale lane total zero out your APY
    const blocksYear = 31557600 / blockTime;
    const bondedBlocksYear = blocksYear * bondedFrac, openBlocksYear = blocksYear * openFrac;

    let head;
    if (effTotal > 0) {
      // producer keeps what is left after the dividend slice and the treasury: 50 % (was hard-coded 0.70 until 2026-09-08)
      const producerFrac = (10000 - TREASURY_BPS - BONDED_DIVIDEND_BPS) / 10000;
      const perShareYearRaw = (avgReward * bondedBlocksYear * producerFrac) / effTotal;   // raw/yr per bonded share
      const apy = (perShareYearRaw / Number(B_MIN_RAW)) * 100;
      const shown = apy >= 1000 ? Math.round(apy).toLocaleString() : apy.toFixed(1);
      head = `<b class="ok">${shown}% ${i18("apy.savings", "APY on bonded stake")}</b>`
        + (apy >= 500 ? ` <span class="faint">${i18("apy.earlyNote", "(very high while little is bonded — it falls as more coins stake)")}</span>` : "");
    } else {
      head = `<span class="faint">${i18("apy.noBond", "No bonded stake yet — APY is undefined until the savings lane has stake.")}</span>`;
    }
    // presence dividend: 20% of every bonded block + 70% of every open block, shared among present open miners
    const annualDivRaw = avgReward * (bondedBlocksYear * 0.20 + openBlocksYear * 0.70);
    const openMiners = Math.max(1, num(ms.open_registry_size));
    const divNado = rawToNado(BigInt(Math.max(0, Math.round(annualDivRaw / openMiners))));
    box.innerHTML = head
      + `<span class="faint"> · ${i18("apy.from", "from the last {n} blocks", { n: rewards.length })}</span>`
      + `<div class="faint mt">${i18("apy.divNote", "+ presence dividend ≈ {a} NADO/yr per present open-lane collector (a capital-free bonus if you also collect from the open lane).", { a: divNado })}</div>`;
  } catch (e) {
    box.innerHTML = `<span class="warn">${i18("apy.err", "Couldn't estimate APY:")} ${escapeHtml(e.message)}</span>`;
  }
}

/* EARNING PER DAY — ONE figure for everything the identity earns, on the Collecting card (#minePerDay): collecting
 * (open-lane block rewards), the dividend, and savings (bonded-lane production). The savings tile no longer shows its own
 * per-day figure, so the same money is never shown twice. Pure, so tests/test_collect_per_day.mjs can lift it.
 * Raw units in, raw units out (1 NADO = 10^10 raw); a part the identity does not earn is null; null overall when it
 * earns none (not present and not producing).
 *   blocks   = 86400 / blockTime × kOpen / epochLength × myOpenWeight / totalOpenWeight × avgReward × tipBps / 10000
 *   dividend = mean(inflows) × 86400 / (blockTime × epochLength) × myWeight / sumWeights
 *   savings  = 86400 / blockTime × (epochLength − kOpen) / epochLength × myBondedShares / totalBondedShares × bondedCut
 * Each lane uses its OWN share (never the combined expected time between wins, which would count a collector-saver twice).
 * The committed weights are ×10 since block 107000 (REFERRAL_SCALE); only the ratio is used, so that cancels. */
function collectPerDay(inp) {
  if (!inp || (!inp.present && !inp.bondedProducing)) return null;
  const bt = Number(inp.blockTime) || 0, el = Number(inp.epochLength) || 0;
  if (bt <= 0 || el <= 0) return null;
  const share = (a, b) => (Number(b) > 0 ? Number(a) / Number(b) : 0);
  const blocksPerDay = 86400 / bt;
  let blocks = null, dividend = null, savings = null;
  if (inp.present) {
    blocks = blocksPerDay * (Number(inp.kOpen) / el) * share(inp.myOpenWeight, inp.totalOpenWeight)
      * Number(inp.avgRewardRaw) * Number(inp.tipBps) / 10000;
    const inflows = (inp.inflowsRaw || []).map(Number).filter((x) => Number.isFinite(x));
    const meanInflow = inflows.length ? inflows.reduce((x, y) => x + y, 0) / inflows.length : 0;
    dividend = meanInflow * (86400 / (bt * el)) * share(inp.myWeight, inp.sumWeights);
  }
  if (inp.bondedProducing) {
    savings = blocksPerDay * ((el - Number(inp.kOpen)) / el) * share(inp.myBondedShares, inp.totalBondedShares)
      * Number(inp.bondedCutRaw);
  }
  return { blocks, dividend, savings, total: (blocks || 0) + (dividend || 0) + (savings || 0) };
}
const fmtPerDay = (raw) => { const x = Number(raw) / 1e10; return x >= 1 ? x.toFixed(2) : x.toFixed(4); };   // as renderDelegationLine

const _perDayCache = { reward: null, rewardAt: 0, weightsEpoch: null, weights: null, inflows: {} };
async function refreshCollectPerDay(ms) {
  const val = $("minePerDay"), split = $("minePerDaySplit");
  if (!val) return;
  const addr = state.wallet && state.wallet.address;
  if (!ms || (!ms.registered_present && !ms.bonded_producing) || !addr) { val.textContent = "—"; if (split) split.textContent = ""; return; }
  try {
    // average block_reward of recent blocks, as estimateSavingsApy does — refetched at most every 5 minutes
    if (_perDayCache.reward == null || Date.now() - _perDayCache.rewardAt > 300000) {
      const tip = (await rpcJSON("/get_latest_block")).data || {};
      const n = num(tip.block_number), nums = [];
      for (let i = 0; i < 30 && n - i > 0; i++) nums.push(n - i);
      const blks = await Promise.all(nums.map((x) => rpcJSON("/get_block?number=" + x).then((r) => r.data).catch(() => null)));
      const rewards = blks.filter(Boolean).map((b) => { try { return BigInt(b.block_reward || 0); } catch { return 0n; } }).filter((r) => r > 0n);
      _perDayCache.reward = rewards.length ? Number(rewards.reduce((a, b) => a + b, 0n) / BigInt(rewards.length)) : Number(BASE_SUBSIDY_RAW);
      _perDayCache.rewardAt = Date.now();
    }
    // the latest COMMITTED epoch's weights (the first block of epoch ms.epoch commits epoch ms.epoch - 1), once per epoch
    const E = num(ms.epoch) - 1;
    if (_perDayCache.weightsEpoch !== E) {
      const w = (await rpcJSON("/get_open_weights?epoch=" + E)).data || {};
      _perDayCache.weights = w.weights || {};
      _perDayCache.weightsEpoch = E;
    }
    const weights = _perDayCache.weights;
    const sumW = Object.values(weights).reduce((a, b) => a + Number(b || 0), 0);
    // mean dividend inflow over the last few committed epochs (each epoch fetched once)
    const eps = [E, E - 1, E - 2, E - 3].filter((e) => e >= 0);
    for (const e of eps) {
      if (_perDayCache.inflows[e] === undefined) {
        const d = (await rpcJSON("/get_dividend_inflow?epoch=" + e)).data || {};
        _perDayCache.inflows[e] = d.inflow != null ? Number(d.inflow) : null;
      }
    }
    const r = collectPerDay({
      present: !!ms.registered_present, bondedProducing: !!ms.bonded_producing,
      myBondedShares: num(ms.my_bonded_shares), totalBondedShares: num(ms.total_bonded_shares), bondedCutRaw: num(ms.bonded_producer_cut),
      blockTime: num(ms.block_time) || state.blockTime, epochLength: num(ms.epoch_length) || EPOCH_LENGTH,
      kOpen: num(ms.k_open), myOpenWeight: num(ms.my_open_weight), totalOpenWeight: num(ms.total_open_weight),
      avgRewardRaw: _perDayCache.reward, tipBps: OPEN_TIP_BPS,
      inflowsRaw: eps.map((e) => _perDayCache.inflows[e]).filter((x) => x != null),
      myWeight: Number(weights[addr] || 0), sumWeights: sumW,
    });
    if (!r) { val.textContent = "—"; if (split) split.textContent = ""; return; }
    val.textContent = i18("mine.perDayValue", "≈ {x} NADO/day", { x: fmtPerDay(r.total) });
    if (split) {
      const parts = [];
      if (r.blocks != null) parts.push(i18("mine.earnCollect", "collecting {x}", { x: fmtPerDay(r.blocks) }));
      if (r.dividend != null) parts.push(i18("mine.earnDividend", "dividend {x}", { x: fmtPerDay(r.dividend) }));
      if (r.savings != null) parts.push(i18("mine.earnSavings", "savings {x}", { x: fmtPerDay(r.savings) }));
      split.textContent = parts.join(" · ");
    }
  } catch (e) {
    val.textContent = "—"; if (split) split.textContent = "";
  }
}

/* ----------------------------------------------------------------------------------------------
 * Wallet persistence
 * -------------------------------------------------------------------------------------------- */
const LS_WALLET = "nado_miner_wallet";
// A wallet the page created on first visit, without the save ceremony (boot()). The landing note stays
// until the owner has SEEN a backup — opened Reveal / export or downloaded the key file — never on a timer.
const LS_AUTO_WALLET = "nado_auto_wallet";
const LS_BACKUP_DONE = "nado_backup_seen";
const LS_RELAY = "nado_miner_relay";
const LS_AUTOBOND = "nado_autobond_pct";   // persisted auto-bond percentage (0..100)
const LS_THEME = "nado_theme";              // persisted accent theme id ("" / "teal" = the default)

/* THEMES. Each entry is only an accent pair; surfaces, text and borders are shared with the base theme,
 * so a theme cannot change any contrast ratio the interface was designed against. The swatch previews the
 * exact gradient the buttons will use, which is why the picker renders the colours rather than naming
 * them — "ocean" means nothing until you see it, and the label would need translating in 16 languages to
 * say less than the circle does. */
const THEMES = [
  { id: "teal",   a: "#00ad93", b: "#00c9a7", bg: "#0b0f14" },   // the default — no data-theme attribute
  { id: "aqua",   a: "#40e0d0", b: "#7ceee3", bg: "#06120f" },
  { id: "toxic",   a: "#39ff14", b: "#7cff5a", bg: "#060806" },
  { id: "hazard",  a: "#ffe600", b: "#fff45c", bg: "#0a0800" },
  { id: "alarm",   a: "#ff1f1f", b: "#ff6161", bg: "#0a0303" },
  { id: "violet",  a: "#7c5cff", b: "#a78bfa", bg: "#0d0a16" },
  { id: "ocean",   a: "#2f81f7", b: "#58a6ff", bg: "#080f18" },
  { id: "ember",   a: "#f0883e", b: "#ffab70", bg: "#150d08" },
  { id: "rose",    a: "#db61a2", b: "#f778ba", bg: "#150a11" },
  { id: "forest",  a: "#3fb950", b: "#56d364", bg: "#08120b" },
  { id: "gold",    a: "#d29922", b: "#e3b341", bg: "#121006" },
];

/* Apply a theme id. Unknown/absent -> the default teal, which carries NO data-theme attribute so the
 * :root block stays authoritative and a stale stored value can never leave the interface half-styled. */
/* THEMED FAVICON. The SVG favicon renders in its OWN document, so it cannot see the page's CSS variables
 * — the inlined header logo follows the theme and the tab icon would stay brand teal beside it. Swapping
 * the <link href> for a data: URI with the ramp baked in is the only way to move it, and it is cheap: the
 * mark is already five var(--logo-N) fills, so this substitutes the same ramp the stylesheet uses.
 * Best-effort — a browser that ignores SVG favicons simply keeps favicon.ico, which is the fallback the
 * page already ships for exactly that case. */
let _faviconSrc = null;
async function applyThemedFavicon(id) {
  try {
    const link = document.querySelector('link[rel="icon"][type="image/svg+xml"]');
    if (!link) return;
    if (_faviconSrc == null) {
      const r = await fetch("/static/logo.svg", { cache: "force-cache" });
      _faviconSrc = await r.text();
    }
    // read the ramp the CSS resolved for this theme, so the tab icon and the header mark cannot disagree
    const cs = getComputedStyle(document.documentElement);
    let svg = _faviconSrc;
    for (let i = 1; i <= 5; i++) {
      const c = cs.getPropertyValue(`--logo-${i}`).trim();
      if (c) svg = svg.replace(new RegExp(`var\\(--logo-${i},\\s*(#[0-9a-fA-F]{6})\\)`, "g"), c);
    }
    link.href = "data:image/svg+xml," + encodeURIComponent(svg);
  } catch (e) { /* keep the shipped icon */ }
}

function applyTheme(id) {
  const t = THEMES.find((x) => x.id === id) || THEMES[0];
  if (t.id === "teal") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", t.id);
  try { localStorage.setItem(LS_THEME, t.id); } catch (e) {}
  const grid = document.getElementById("themeGrid");
  if (grid) for (const b of grid.children) b.setAttribute("aria-pressed", String(b.dataset.theme === t.id));
  applyThemedFavicon(t.id);   // after the attribute, so getComputedStyle reads the NEW ramp
  return t.id;
}

/* Build the picker once. Each swatch IS its theme's button gradient, so choosing is visual. */
function renderThemePicker() {
  const grid = document.getElementById("themeGrid");
  if (!grid || grid.children.length) return;
  const cur = (() => { try { return localStorage.getItem(LS_THEME) || "teal"; } catch (e) { return "teal"; } })();
  for (const t of THEMES) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "themedot";
    b.dataset.theme = t.id;
    // Preview the WHOLE palette, not just the button: the accent gradient sits on the theme's own page
    // ground, so a swatch shows both the colour you get and the surface it will sit on.
    b.style.background = `linear-gradient(135deg, ${t.a} 0%, ${t.b} 45%, ${t.bg} 46%, ${t.bg} 100%)`;
    b.title = t.id;
    b.setAttribute("aria-label", t.id);
    b.setAttribute("aria-pressed", String(t.id === cur));
    b.onclick = () => applyTheme(t.id);
    grid.appendChild(b);
  }
}
const LS_MINING = "nado_mining";           // "1" while mining, so a browser refresh auto-resumes (no re-click)
// The default when the user has never set one: protocol.AUTO_BOND_DEFAULT_PERCENT (99). This literal sat at 80 while
// protocol.py had moved to 99 — a fresh browser compounded at a different rate than a fresh node.
const AUTO_BOND_DEFAULT_PCT = P.AUTO_BOND_DEFAULT_PERCENT;
const LS_PENDING_PAY = "nado_pending_pay"; // sessionStorage: a pay-request awaiting wallet setup
const LS_PENDING_CLAIM = "nado_pending_claim"; // sessionStorage: a banknote claim link awaiting wallet setup

function persistWallet(w) { localStorage.setItem(LS_WALLET, JSON.stringify(w)); }
function loadWallet() {
 let w;
 try { w = JSON.parse(localStorage.getItem(LS_WALLET)); } catch { return null; }
 if (!w) return null;
 // SELF-HEAL across an address-format change (e.g. the ndo -> debrand reroll): the persisted
 // wallet keeps a plaintext `address`, but the address is a pure function of the pubkey — so re-derive it
 // and, if the stored one is stale (old prefix/checksum), correct + re-persist it. Without this a wallet
 // saved under the old format keeps signing/mining/registering with an address the new chain rejects
 // ("Invalid sender"), and a hard refresh can't fix it because the stale address lives in localStorage.
  try {
    if (w.publicKey) {
      const fresh = makeAddress(w.publicKey, ADDR_PREFIX, SIG_NAMES[w.alg] && w.alg !== SIG_ML44 ? w.alg : undefined);   // (Main's own scheme)
      if (w.address !== fresh) { w.address = fresh; persistWallet(w); }
    }
  } catch (e) {}
  return w;
}

/* ----------------------------------------------------------------------------------------------
 * Wallet encryption at rest + auto-lock (WebCrypto: AES-256-GCM, key from PBKDF2-SHA256/210k).
 * The stored seed is either plaintext {privateKey,…} or an encrypted blob {enc:1,salt,iv,ct,address,
 * publicKey}. The decrypted seed lives ONLY in memory (state.wallet) while unlocked; locking clears it and
 * requires the password again. GCM authenticates, so a wrong password fails to decrypt (no silent garbage).
 * -------------------------------------------------------------------------------------------- */
const LS_AUTOLOCK = "nado_autolock_min";
let _autolockTimer = null;

// --- portable pure-JS authenticated cipher (blake2b), format v:2 -----------------------------------
// WebCrypto's crypto.subtle is a SECURE-CONTEXT-ONLY API, so it is undefined over plain http://<ip> (the way
// the light miner is usually served) — which made "Encrypt this wallet" crash with "…reading 'importKey'".
// crypto.getRandomValues IS available over http, and the wallet already vendors blake2b, so encryption uses an
// AES-free construction that works in ANY context: PBKDF2-style stretch with blake2b-keyed as the PRF, a
// blake2b-CTR keystream, and encrypt-then-MAC with a blake2b MAC (wrong password fails the MAC, like GCM auth).
// New wallets always use v:2 (portable across http/https/localhost); legacy AES-GCM blobs (v:1) still decrypt
// wherever crypto.subtle exists.
const _ENC_ITERS = 150000;
function _u8cat(...arrs) { let n = 0; for (const a of arrs) n += a.length; const o = new Uint8Array(n); let k = 0; for (const a of arrs) { o.set(a, k); k += a.length; } return o; }
function _prfKey(passBytes) { return blake2b(passBytes, { dkLen: 32 }); }   // normalise any password length to a 32-byte blake2b key
function _b2bKey(msg, key, dkLen) { return blake2b(msg, { dkLen, key }); }
function _deriveKeyJS(passBytes, salt, iters, dkLen) {
  const pk = _prfKey(passBytes);                          // PRF key (handles >64-byte passwords)
  let u = _b2bKey(_u8cat(salt, new Uint8Array([0, 0, 0, 1])), pk, 64);   // U1 = PRF(pw, salt||INT32(1))
  const out = u.slice();
  for (let i = 1; i < iters; i++) { u = _b2bKey(u, pk, 64); for (let k = 0; k < out.length; k++) out[k] ^= u[k]; }
  return out.slice(0, dkLen);
}
function _ctrXorJS(data, keyEnc, nonce) {
  const out = new Uint8Array(data.length);
  for (let off = 0; off < data.length; off += 64) {
    const blk = off >>> 6, ctr = new Uint8Array([(blk >>> 24) & 255, (blk >>> 16) & 255, (blk >>> 8) & 255, blk & 255]);
    const ks = _b2bKey(_u8cat(nonce, ctr), keyEnc, 64);   // keystream block = keyed-hash(nonce || counter)
    for (let i = 0; i < 64 && off + i < data.length; i++) out[off + i] = data[off + i] ^ ks[i];
  }
  return out;
}
function _ctEqJS(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; }
function encryptSeedJS(seedHex, password) {
  const pw = new TextEncoder().encode(password);
  const salt = crypto.getRandomValues(new Uint8Array(16)), nonce = crypto.getRandomValues(new Uint8Array(16));
  const dk = _deriveKeyJS(pw, salt, _ENC_ITERS, 64), keyEnc = dk.slice(0, 32), keyMac = dk.slice(32, 64);
  const ct = _ctrXorJS(hexToBytes(seedHex), keyEnc, nonce);
  const tag = _b2bKey(_u8cat(nonce, ct), keyMac, 32);
  return { enc: 1, v: 2, iters: _ENC_ITERS, salt: _hex(salt), iv: _hex(nonce), ct: _hex(ct), tag: _hex(tag) };
}
function decryptSeedJS(blob, password) {
  const pw = new TextEncoder().encode(password);
  const dk = _deriveKeyJS(pw, hexToBytes(blob.salt), blob.iters || _ENC_ITERS, 64);
  const keyEnc = dk.slice(0, 32), keyMac = dk.slice(32, 64);
  const ct = hexToBytes(blob.ct), nonce = hexToBytes(blob.iv);
  if (!_ctEqJS(_b2bKey(_u8cat(nonce, ct), keyMac, 32), hexToBytes(blob.tag))) throw new Error("bad password");
  return _hex(_ctrXorJS(ct, keyEnc, nonce));
}

// --- legacy AES-GCM (format v:1) — decrypt-only, for wallets encrypted in a secure context ---------
async function _deriveAesKey(password, salt) {
  const km = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 210000, hash: "SHA-256" },
    km, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function encryptSeed(seedHex, password) {
  if (!blake2b) throw new Error(i18("sec.notReady", "Crypto still loading — try again in a moment."));
  return encryptSeedJS(seedHex, password);                // portable v:2 (works over http)
}
async function decryptSeed(blob, password) {
  if (blob.v === 2 || blob.tag) return decryptSeedJS(blob, password);
  // legacy v:1 AES-GCM needs WebCrypto (secure context only)
  if (!(globalThis.crypto && crypto.subtle)) throw new Error(i18("sec.needSecure", "This wallet was encrypted with WebCrypto — open it over HTTPS or on localhost to unlock, then re-encrypt to make it portable."));
  const key = await _deriveAesKey(password, hexToBytes(blob.salt));
  const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: hexToBytes(blob.iv) }, key, hexToBytes(blob.ct)));
  return _hex(pt);
}
function walletIsEncrypted() { const w = loadWallet(); return !!(w && w.enc); }

async function enableEncryption(password) {
  if (!state.wallet || !password) return;
  // HD SAFETY: always encrypt the MASTER seed (never the active derived child) so the stored/encrypted
  // wallet remains the one recovery phrase that restores every account.
  const seed = masterSeedOf() || state.wallet.privateKey;
  const mk = keypairFromPriv(seed, mainAlg());
  const blob = await encryptSeed(seed, password);
  blob.publicKey = mk.publicKey; blob.address = mk.address;
  if (mk.alg) blob.alg = mk.alg;                          // the encrypted wallet keeps Main's scheme too
  localStorage.setItem(LS_WALLET, JSON.stringify(blob));
  armAutolock();
}
async function disableEncryption(password) {
  const w = loadWallet();
  if (!w || !w.enc) return;
  const seed = await decryptSeed(w, password);          // throws on wrong password
  persistWallet(mainKeypairNamed(seed, w.alg, w.address));
  clearTimeout(_autolockTimer);
}

let _unlockLeaseTimer = null;
function showUnlock() {
  show("tabbar", false);
  document.querySelectorAll("[data-tab]").forEach((el) => show(el.id, false));
  show("onboard", false); show("savePrompt", false);
  const w = loadWallet();
  if ($("unlockAddr")) $("unlockAddr").textContent = (w && w.address) || "";
  if ($("unlockRelayUrl")) { $("unlockRelayUrl").value = state.relay || ""; $("unlockRelayUrl").placeholder = location.origin; }
  if ($("unlockPass")) $("unlockPass").value = "";
  if ($("unlockErr")) $("unlockErr").textContent = "";
  show("booting", false);
  show("unlockCard", true);
  // A locked wallet is still MINING on-chain until its PoSW lease lapses — show how much presence is left
  // (we know the address even while locked). Refresh it periodically so the countdown stays live.
  show("unlockLease", false);
  refreshUnlockLease();
  clearInterval(_unlockLeaseTimer);
  _unlockLeaseTimer = setInterval(refreshUnlockLease, 30000);
}
// Populate the locked screen's "still mining, ~X left" banner from the stored address (no key needed).
async function refreshUnlockLease() {
  const box = $("unlockLease");
  const w = loadWallet();
  const addr = w && w.address;
  if (!box || !addr || !state.locked) return;
  try {
    const [acc, ms] = await Promise.all([getAccount(addr), getMiningStatus(addr)]);
    const regEpoch = (acc && typeof acc.reg_epoch === "number") ? acc.reg_epoch : -1;
    const present = !!(ms && ms.registered_present);
    if (present && regEpoch >= 0 && ms && typeof ms.epoch === "number") {
      const epochSecs = EPOCH_LENGTH * (ms.block_time || state.blockTime || 8);
      const secsLeft = Math.max(0, (regEpoch + leaseEpochsOf(acc) - ms.epoch) * epochSecs);
      box.innerHTML = "⛏ " + escapeHtml(i18("unlock.mining",
        "Still collecting while locked — about {t} of presence left. Reopen before it runs out to auto-renew.",
        { t: humanizeSeconds(secsLeft) }));
      show("unlockLease", true);
    } else {
      show("unlockLease", false);
    }
  } catch (e) { /* relay hiccup — just leave the banner as-is */ }
}
function lockWallet() {
  if (!walletIsEncrypted() || state.locked) return;     // only an encrypted wallet can lock
  // PAUSE the auto-renew loop (we can't sign PoSW recerts while locked) but KEEP the intent flag, so
  // unlock resumes it. Your PoSW lease stays valid on-chain meanwhile, so you keep earning until it lapses.
  try { if (state.mining) pauseMining(); } catch (e) {}
  state.wallet = null; state.locked = true;
  clearTimeout(_autolockTimer);
  showUnlock();
}
// Stop the local auto-renew loop WITHOUT clearing the persisted intent (unlike stopMining()). The identity
// stays present on-chain (the PoSW lease), and unlock/refresh auto-resumes renewal from the intent flag.
function pauseMining() {
  state.mining = false; state.starting = false;
  renderMiningIndicator();
  if (state.powJob) state.powJob.cancelled = true;
  state.registering = false;
  stopPollLoop();
  releaseWakeLock();
}
async function unlockWallet(password) {
  const w = loadWallet();
  if (!w || !w.enc) return;
  const seed = await decryptSeed(w, password);          // throws on wrong password
  state.wallet = mainKeypairNamed(seed, w.alg, w.address); state.locked = false;
  clearInterval(_unlockLeaseTimer); _unlockLeaseTimer = null;
  show("unlockCard", false);
  showWalletUI(); armAutolock();
  // The poll loop skips refreshDashboard() while locked (state.wallet is null), so pull fresh balances /
  // mining status NOW instead of leaving stale data until the next poll tick (which looks like a freeze).
  refreshDashboard().catch(() => {});
  // Resume the mining the lock paused (LS_MINING intent survives a lock). startMining() re-runs the loop;
  // it won't re-register an already-present, lease-valid identity — it just resumes renewal.
  if (localStorage.getItem(LS_MINING) === "1") startMining();
  else if (!state.pollTimer) startPollLoop();            // else at least keep the dashboard live
}
// Remove the password from a LOCKED wallet in one step (still needs the password — the seed is encrypted).
// Decrypts, re-persists the key in plain text, and enters the app. For a user who wants to drop the lock
// without going Unlock -> Security -> Remove.
async function unlockRemovePassword(password) {
  const w = loadWallet();
  if (!w || !w.enc) return;
  await disableEncryption(password);                    // decrypts (throws on wrong password) + persists PLAINTEXT
  const plain = loadWallet();
  state.wallet = mainKeypairNamed(plain.privateKey, plain.alg, plain.address); state.locked = false;
  clearInterval(_unlockLeaseTimer); _unlockLeaseTimer = null; clearTimeout(_autolockTimer);
  show("unlockCard", false); showWalletUI();
  refreshDashboard().catch(() => {});
  if (localStorage.getItem(LS_MINING) === "1") startMining();
  else if (!state.pollTimer) startPollLoop();
}
function autolockMinutes() { return parseInt(localStorage.getItem(LS_AUTOLOCK) || "0", 10) || 0; }
function armAutolock() {
  clearTimeout(_autolockTimer);
  const m = autolockMinutes();
  if (m > 0 && walletIsEncrypted() && !state.locked) _autolockTimer = setTimeout(lockWallet, m * 60000);
}
function bumpAutolock() { if (!state.locked && state.wallet) armAutolock(); }
// Settings → "Allowed dApp sites": show the built-in official games (read-only) + the user's added
// origins (each removable), and wire the add button. Re-rendered whenever the list changes.
function renderAllowedOrigins() {
  const el = $("allowedOriginsList");
  if (!el) return;
  const strip = (o) => o.replace(/^https?:\/\//, "");
  const chip = (o, rm) => '<span style="display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line,#1c2530);border-radius:999px;padding:3px 10px;margin:3px 4px 0 0;font-size:12px">'
    + strip(o) + (rm ? ' <a href="#" data-rm="' + encodeURIComponent(o) + '" title="remove" style="text-decoration:none;color:var(--danger,#f85149)">✕</a>' : '') + '</span>';
  const user = userAllowedOrigins();
  el.innerHTML =
    '<div class="faint">' + i18("settings.officialGames", "Official apps (always allowed):") + '</div>'
    + '<div style="margin:4px 0 8px">' + EXEC_SIGN_ALLOW.map((o) => chip(o, false)).join("") + '</div>'
    + '<div class="faint" style="margin:0 0 8px">' + i18("settings.officialWildcard", "…and every official *.nadochain.com subdomain is trusted automatically.") + '</div>'
    + '<div class="faint">' + i18("settings.yourSites", "Your added sites:") + '</div>'
    + '<div style="margin-top:4px">' + (user.length ? user.map((o) => chip(o, true)).join("") : '<span class="faint">' + i18("settings.noneAdded", "none yet") + '</span>') + '</div>';
  el.querySelectorAll("[data-rm]").forEach((a) => a.onclick = (ev) => {
    ev.preventDefault();
    const o = decodeURIComponent(a.dataset.rm);
    saveUserAllowedOrigins(userAllowedOrigins().filter((x) => x !== o));
    renderAllowedOrigins();
  });
}
/* ----------------------------------------------------------------------------------------------
 * ACCOUNT AUTHENTICATION (doc/key-rotation.md) — the wallet half.
 *
 * The chain lets an address carry an auth config: authenticators + a SIGNING policy + a RECONFIG policy.
 * This wallet exposes two presets and never the policy language:
 *   single key  — today's account: keys=[hot], sign=ID(0), reconf=ID(0)
 *   protected   — keys=[hot, recovery], sign=ID(0), reconf=THRESHOLD(2,[ID(0),ID(1)])
 * The account ADDRESS is always the HD account's derived address (accountKeypair(master, idx)). The key that
 * SIGNS for it may be a later HD child: authSignerKeypair(master, idx, k) with k>=1 — deterministic from the
 * seed phrase, so a wiped device re-finds its signing key by scanning k=1..AUTH_SCAN against the on-chain
 * config. The binding {account -> k} is cached chain-scoped in localStorage; losing it costs a scan, nothing
 * more. The recovery key is a SEPARATE 24-word phrase, shown once, never stored; it is pasted only when an
 * action needs it (rotating with the full policy, cancelling a thief's pending change).
 * Wire shape mirrors ops/auth_ops.py + ops/multisig_ops.py: `signature` = [{public_key, signature}, ...].
 * AN ACCOUNT OF ANOTHER SCHEME PROTECTS ITSELF IN ITS OWN SCHEME (protocol SIG_SCHEME_KEYS_HEIGHT, operator 2026-11-04):
 * its signer children and its recovery key are keys of that scheme, a config names them [alg, pubkey], and each entry
 * carries its `alg` — so a hash-based account is never guarded by a lattice key. An ML-DSA-44 account is unchanged.
 * ---------------------------------------------------------------------------------------------- */
const DOMAIN_HD_AUTH = "hd-auth-signer-v1";       // signer-child derivation: blake2b([DOMAIN, master, acctIdx, k], 32)
const AUTH_SCAN = 48;                              // how many signer children a wiped device scans to re-find its key
const LS_AUTH_SIGNER = "nado_auth_signer_v1";     // chain-scoped {account: k}
const AUTH_FEE_PER_ENTRY = MIN_TX_FEE;

// the scheme of the active account's own keys (Main: the wallet's own, mainAlg — SLH-DSA-128f for a wallet made from
// 2026-12-09; every unmarked child: ML-DSA-44)
function authAlg() { return hdAlg(state.activeIdx || 0); }
// a signer child of another scheme takes its seed from [domain, master, index, k, alg] — no seed serves two schemes, and
// an ML-DSA-44 signer keeps exactly the seed it always had (as accountChildSeed does for accounts)
// A SIGNER OF ANOTHER SCHEME THAN THE ACCOUNT'S (#216, the scheme switcher): `alg` defaults to the account's own; an
// account may be moved to signing with any offered scheme, its address unchanged, and its signer children of that
// scheme take the same derivation — so the recovery phrase re-finds them (authSync scans the schemes its config names).
// k = 0 is the account's base key, which only exists in the account's own scheme.
function authSignerKeypair(master, acctIdx, k, alg = hdAlg(acctIdx)) {
  alg = alg && alg !== SIG_ML44 ? alg : undefined;
  if (!k) return alg === hdAlg(acctIdx) ? accountKeypair(master, acctIdx) : null;
  return keypairFromPriv(blake2bHash(alg ? [DOMAIN_HD_AUTH, master, acctIdx, k, alg] : [DOMAIN_HD_AUTH, master, acctIdx, k], 32), alg);
}
// how a config names a key (ops/auth_ops.key_pair): a bare pubkey for ML-DSA-44, [alg, pubkey] for another scheme
function authKey(kp) { return kp.alg && kp.alg !== SIG_ML44 ? [kp.alg, kp.publicKey] : kp.publicKey; }
function authKeyIn(keys, kp) { const want = JSON.stringify(authKey(kp)); return (keys || []).some((k) => JSON.stringify(k) === want); }
function schemeKeysLive() {
  const h = Number(P.SIG_SCHEME_KEYS_HEIGHT);
  return Number.isFinite(h) && state.latest != null && state.latest >= h;
}
// One signature entry by keypair `kp` (its `alg` names a scheme other than ML-DSA-44) over msgBytes, verified before it
// is returned — hedged signing can rarely produce one that does not verify (see finalizeTransaction).
function schemeSignEntry(kp, msgBytes) {
  const alg = kp.alg && kp.alg !== SIG_ML44 ? kp.alg : undefined;
  const { publicKey, secretKey } = schemeKeygen(alg, hexToBytes(kp.privateKey));
  for (let i = 0; i < 8; i++) {
    const sig = schemeSign(alg, secretKey, msgBytes);
    if (schemeVerify(alg, publicKey, msgBytes, sig)) {
      const e = { public_key: bytesToHex(publicKey), signature: bytesToHex(sig) };
      if (alg) e.alg = alg;
      return e;
    }
  }
  throw new Error("could not produce a verifying signature — please retry");
}
function policySatisfied(p, signers) {
  if (p[0] === "ID") return signers.has(p[1]);
  let n = 0; for (const sp of p[2]) if (policySatisfied(sp, signers)) n++;
  return n >= p[1];
}
function policyKeys(p, out = new Set()) {
  if (p[0] === "ID") out.add(p[1]); else for (const sp of p[2]) policyKeys(sp, out);
  return out;
}
function authEffective(acc, tipHeight) {
  // mirrors auth_ops.effective_config: a matured pending config IS the live one, else the installed one
  const pend = acc && acc.auth_pending;
  if (pend && tipHeight != null && Number(pend.eff) <= tipHeight) return pend.cfg;
  return (acc && acc.auth) || null;
}
function mldsaSignHex(privHex, msgBytes) {
  const { publicKey, secretKey } = ml_dsa44.keygen(hexToBytes(privHex));
  for (let i = 0; i < 8; i++) {                    // hedged signing: verify + retry (see finalizeTransaction)
    const sig = ml_dsa44.sign(secretKey, msgBytes);
    if (ml_dsa44.verify(publicKey, msgBytes, sig)) return { public_key: bytesToHex(publicKey), signature: bytesToHex(sig) };
  }
  throw new Error("could not produce a verifying signature — please retry");
}
function authPop(sender, cfg, kp) {
  // ops/auth_ops.pop_message: blake2b(["auth-pop-v1", CHAIN_ID, sender, cfg]) — canonical JSON, sorted keys
  return schemeSignEntry(kp, hexToBytes(blake2bHash(["auth-pop-v1", CHAIN_ID, sender, cfg]))).signature;
}
// Below SIG_SCHEME_KEYS_HEIGHT an auth config's keys, and the account it configures, are ML-DSA-44 (ops/auth_ops):
// an account of another scheme is told so instead of signing a change no node accepts. True = blocked.
function authSchemeBlocked() {
  return !schemeKeysLive() && ml44Only({ alg: authAlg() }, i18("sig.whatAuth", "Key rotation"));
}
function authBuildTx(sender, signers, data, tipHeight) {
  // each entry at its scheme's fee multiple (transaction_ops._entry_units): a paying list pays the whole sum
  const units = signers.reduce((n, kp) => n + ((P.SIG_SCHEME_SIZES || {})[kp.alg || SIG_ML44] || [0, 0, 1])[2], 0);
  const body = { sender, recipient: "auth", amount: 0, timestamp: nowSeconds(), data, nonce: randNonce(),
                 max_block: tipHeight + 40, chain_id: CHAIN_ID, fee: AUTH_FEE_PER_ENTRY * Math.max(1, units),
                 min_block: guardFrom(tipHeight) };
  const txid = createTxid(body);
  const m = hexToBytes(txid);
  return { ...body, txid, signature: signers.map((kp) => schemeSignEntry(kp, m)) };
}
function authProtectedCfg(v, hot, rec) {
  return { v, keys: [authKey(hot), authKey(rec)], sign: ["ID", 0], reconf: ["THRESHOLD", 2, [["ID", 0], ["ID", 1]]] };
}
function authBindingGet() { return lsChainGet(LS_AUTH_SIGNER, {}) || {}; }
// {account: k} for a signer of the account's own scheme (as ever), {account: {k, alg}} for one of another (#216)
function authBindingSet(account, k, alg) { const b = authBindingGet(); b[account] = alg && alg !== hdAlg(state.activeIdx || 0) ? { k, alg } : k; lsChainSet(LS_AUTH_SIGNER, b); }
function authBindingOf(account) {
  const v = authBindingGet()[account];
  return v && typeof v === "object" ? { k: Number(v.k), alg: SIG_NAMES[v.alg] ? v.alg : undefined } : v != null ? { k: Number(v), alg: hdAlg(state.activeIdx || 0) } : null;
}
// the schemes a config's keys are of (a bare key is ML-DSA-44): the only ones a wiped device need scan for its signer
function authCfgAlgs(keys) {
  const out = new Set(); for (const k of keys || []) out.add(Array.isArray(k) ? (k[0] === SIG_ML44 ? undefined : k[0]) : undefined);
  return [...out];
}

/* Re-anchor state.wallet to the key that currently authorizes the active HD account. Cheap when the account
 * is unconfigured (nothing to do). Called after every wallet load / account switch / dashboard refresh. */
// A PROTECTED ACCOUNT SIGNS WITH ITS HD SIGNER CHILD, NOT THE BASE KEY, and authSync is what swaps state.wallet to it —
// asynchronously (it reads the account's auth config first). A signer captured before it settles is the base key, which
// every relay refuses ("signature by a key that does not authorize this account"): a protected account could not mint
// an NFT through the dApp redirect (2026-11-03), and the hidden background signer never ran authSync at all. Every path
// that SIGNS awaits authReady() before it picks its key; showWalletUI starts it, an account switch resets it.
function authReady() { if (!state._authReady) state._authReady = authSync().catch(() => {}); return state._authReady; }
async function authSync(acc) {
  const master = masterSeedOf();
  if (!master || !state.wallet) return;
  if (state._authActive == null) {                  // once per session: is the feature live on this chain?
    try { const st = await (await fetch(relayBase() + "/status", { cache: "no-store" })).json(); state._authActive = !!st.auth_active; }
    catch (e) { state._authActive = false; }
  }
  const idx = state.activeIdx || 0;
  const base = accountKeypair(master, idx);
  const account = base.address;
  try { if (!acc) acc = await getAccount(account); } catch (e) { return; }
  state.authAcct = { address: account, cfg: (acc && acc.auth) || null, pending: (acc && acc.auth_pending) || null,
                     freeze: Number((acc && acc.auth_freeze) || 0), active: !!state._authActive };
  const cfg = authEffective(acc, state.latest);
  if (!cfg) {                                       // legacy account: the base key signs
    if (state.wallet.address !== account || state.wallet.publicKey !== base.publicKey) { state.wallet = base; state._hdExpectedAddr = account; }
    state.authAcct.signerIdx = 0;
    setHdSignAlg(idx, base.alg);
    return;
  }
  const sole = cfg.keys.filter((k, i) => policySatisfied(cfg.sign, new Set([i])));
  const tryK = (k, alg) => { const kp = authSignerKeypair(master, idx, k, alg); return kp && authKeyIn(sole, kp) ? kp : null; };
  const bound = authBindingOf(account);
  let k = bound ? bound.k : null, alg = bound ? bound.alg : hdAlg(idx), kp = (k != null) ? tryK(k, alg) : null;
  // (the account's own scheme first, then any other its config names — a switched account signs with one of those)
  if (!kp) {
    scan: for (alg of [hdAlg(idx), ...authCfgAlgs(sole).filter((a) => a !== hdAlg(idx))]) {
      for (k = 0; k <= AUTH_SCAN; k++) { kp = tryK(k, alg); if (kp) break scan; }
    }
  }
  if (!kp) {                                         // no key of this seed can spend: the recovery phrase is needed
    state.authAcct.signerIdx = null; state.authAcct.orphan = true;
    return;
  }
  authBindingSet(account, k, kp.alg);
  setHdSignAlg(idx, kp.alg);                         // the account bar labels it by what signs, when it is not the active one
  state.authAcct.signerIdx = k;
  state.authAcct.signerAlg = kp.alg;
  if (state.wallet.publicKey !== kp.publicKey || state.wallet.address !== account) {
    // the signer keeps its scheme: a protected account of another scheme sends tagged txs with its signer child's key
    state.wallet = { privateKey: kp.privateKey, publicKey: kp.publicKey, address: account, ...(kp.alg ? { alg: kp.alg } : {}) };
    state._hdExpectedAddr = account;
  }
}

async function authWaitLanded(account, pred, label) {
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 6000));
    let acc = null; try { acc = await getAccount(account); } catch (e) {}
    if (acc && pred(acc)) { await authSync(acc); renderAuth(); return true; }
  }
  log("err", i18("auth.notLanded", "{l}: the change did not land in time — check the Explore tab and retry.", { l: label }));
  return false;
}

function renderAuth() {
  const wrap = $("authWrap");
  if (!wrap) return;
  const a = state.authAcct;
  const active = a && a.active !== false;
  show("authWrap", !!(state.wallet && a && active));
  if (!state.wallet || !a || !active) return;
  const cfg = a.cfg, pend = a.pending;
  const prot = !!(cfg && cfg.keys && cfg.keys.length === 2 && cfg.reconf && cfg.reconf[0] === "THRESHOLD");
  let s = prot ? '<b class="ok">' + i18("auth.protected", "Protected ✓ — a recovery phrase guards key changes") + "</b>"
               : (cfg ? escapeHtml(i18("auth.single", "Single key (custom policy v{v})", { v: cfg.v }))
                      : '<span class="faint">' + i18("auth.legacy", "Single key — anyone holding this device's key holds the account.") + "</span>");
  if (a.signerIdx != null && a.signerIdx > 0) s += ' <span class="faint">' + escapeHtml(i18("auth.signer", "(signing key #{k})", { k: a.signerIdx })) + "</span>";
  if (a.orphan) s = '<b class="warn">' + i18("auth.orphan", "This device's keys no longer sign for this account — use your recovery phrase to rotate to this device.") + "</b>";
  $("authStatus").innerHTML = s;
  if (pend) {
    const eff = Number(pend.eff), left = state.latest != null ? Math.max(0, eff - state.latest) : null;
    $("authPending").innerHTML = "⏳ " + escapeHtml(i18("auth.pendingMsg", "A key change is pending and takes effect at block {b}{t}. If you did not start it, cancel it with your recovery phrase now.",
      { b: eff, t: left != null ? " (" + humanizeSeconds(left * (state.blockTime || 8)) + ")" : "" }));
    show("authPending", true);
  } else show("authPending", false);
  const frozen = a.freeze && state.latest != null && state.latest < a.freeze;
  show("btnAuthProtect", !cfg && !pend);
  show("btnAuthRotate", !!cfg || !!pend || true);
  $("btnAuthRotate").disabled = !!a.orphan && !prot;
  show("btnAuthCancel", !!pend);
  // the scheme that signs for this account now (#216) — the address keeps the one it was made with
  if ($("authScheme")) {
    const sa = a.signerAlg || schemeOf(state.wallet), made = hdAlg(state.activeIdx || 0) || SIG_ML44;
    $("authScheme").textContent = i18("sig.now", "Signature scheme: {s}", { s: SIG_NAMES[sa] || sa }) + (sa !== made ? " " + i18("sig.madeWith", "(address made with {s})", { s: SIG_NAMES[made] }) : "");
  }
  show("btnAuthScheme", !a.orphan && schemeKeysLive());
  // the safety hold: offered to a protected account once the chain takes it (holdLive), its state said as the benefit
  const hb = holdBlocks(), canHold = holdLive() && prot && !a.orphan;
  if ($("authHold")) {
    $("authHold").innerHTML = !canHold ? "" : hb
      ? '<b class="ok">' + escapeHtml(i18("hold.on", "Safety hold ✓ — payments arrive {t} after you send them, and you can cancel any of them until then.", { t: blocksToEta(hb) })) + "</b>"
      : escapeHtml(i18("hold.offer", "Give yourself time to cancel: with a safety hold, each payment waits a while before it arrives."));
    show("authHold", canHold);
  }
  if ($("btnAuthHold")) { $("btnAuthHold").textContent = hb ? i18("hold.btnChange", "Change the safety hold") : i18("hold.btnAdd", "Add a safety hold to payments"); show("btnAuthHold", canHold); }
  if (frozen) $("authStatus").innerHTML += '<div class="small faint">' + escapeHtml(i18("auth.frozen", "Partial key changes are frozen until block {b} (a recovery cancel happened).", { b: a.freeze })) + "</div>";
}

let _authAction = null;
function authAskRecovery(kind) {
  _authAction = kind;
  $("authRecoveryPhrase").value = "";
  show("authRecoveryBox", true);
  $("authRecoveryPhrase").focus();
}
async function authRecoveryKeypair() {
  const seed = await mnemonicToSeed($("authRecoveryPhrase").value);
  return keypairFromPriv(bytesToHex(seed), authAlg());      // the recovery key is a key of the account's own scheme
}

/* PROTECT: generate the recovery phrase, show it once, then install [hot, recovery] with reconf = both. */
let _authNewRec = null;
async function authProtectStart() {
  if (!state.wallet || !state.authAcct || authSchemeBlocked()) return;
  const seed = new Uint8Array(32); crypto.getRandomValues(seed);
  _authNewRec = keypairFromPriv(bytesToHex(seed), authAlg());
  $("authNewPhrase").textContent = await seedToMnemonic(seed);
  $("authPhraseAck").checked = false; $("btnAuthPhraseGo").disabled = true;
  show("authPhraseReveal", true);
}
async function authProtectGo() {
  if (!_authNewRec || !state.wallet) return;
  const account = state.authAcct.address;
  const latest = await getLatestBlock(); if (!latest) return;
  const cur = authEffective(await getAccount(account), latest.block_number);
  const v = (cur ? cur.v : 0) + 1;
  const cfg = authProtectedCfg(v, state.wallet, _authNewRec);
  const data = { op: "set", cfg, pop: { [_authNewRec.publicKey]: authPop(account, cfg, _authNewRec) } };
  const tx = authBuildTx(account, [state.wallet], data, latest.block_number);
  show("authPhraseReveal", false); $("authNewPhrase").textContent = ""; _authNewRec = null;   // the phrase leaves memory here
  const res = await submitTransaction(tx);
  if (!(res.data && res.data.result)) { log("err", i18("auth.refused", "Key change refused: {m}", { m: (res.data && res.data.message) || "" })); return; }
  log("info", i18("auth.submitted", "Key change submitted — waiting for it to land…"));
  await authWaitLanded(account, (acc) => acc.auth && acc.auth.v === v, i18("auth.protect", "Protect this account"));
  log("ok", i18("auth.protectedOk", "Account protected ✓ — key changes now need your recovery phrase."));
}

/* ROTATE: move signing to the next HD signer child. Protected accounts rotate immediately with hot + recovery;
 * without the phrase (or on a single-key account) the change pends for ~a day and the old key keeps working. */
async function authRotateGo(withRecovery, toAlg) {
  const master = masterSeedOf(); if (!master || !state.wallet || !state.authAcct || authSchemeBlocked()) return;
  const account = state.authAcct.address, idx = state.activeIdx || 0;
  const latest = await getLatestBlock(); if (!latest) return;
  const acc = await getAccount(account);
  const cur = authEffective(acc, latest.block_number);
  // the new signer's scheme: the one asked for (a scheme switch, #216), else the scheme the account signs with now
  const alg = toAlg !== undefined ? (toAlg === SIG_ML44 ? undefined : toAlg) : (state.authAcct.signerAlg !== undefined ? state.authAcct.signerAlg : schemeOf(state.wallet) === SIG_ML44 ? undefined : schemeOf(state.wallet));
  let k = toAlg !== undefined ? 1 : (state.authAcct.signerIdx || 0) + 1, nk = authSignerKeypair(master, idx, k, alg);
  while (cur && authKeyIn(cur.keys, nk)) { k++; nk = authSignerKeypair(master, idx, k, alg); }
  const keys = cur ? [authKey(nk), ...cur.keys.slice(1)] : [authKey(nk)];
  const cfg = cur ? { v: cur.v + 1, keys, sign: cur.sign, reconf: cur.reconf } : { v: 1, keys, sign: ["ID", 0], reconf: ["ID", 0] };
  const signers = [state.authAcct.orphan ? null : state.wallet];
  if (withRecovery) { const rk = await authRecoveryKeypair(); if (!cur || !authKeyIn(cur.keys, rk)) throw new Error(i18("auth.wrongPhrase", "That recovery phrase does not belong to this account.")); signers.push(rk); }
  const data = { op: "set", cfg, pop: { [nk.publicKey]: authPop(account, cfg, nk) } };
  const tx = authBuildTx(account, signers.filter(Boolean), data, latest.block_number);
  const res = await submitTransaction(tx);
  if (!(res.data && res.data.result)) { log("err", i18("auth.refused", "Key change refused: {m}", { m: (res.data && res.data.message) || "" })); return; }
  log("info", i18("auth.submitted", "Key change submitted — waiting for it to land…"));
  const ok = await authWaitLanded(account, (a2) => (a2.auth && a2.auth.v === cfg.v) || (a2.auth_pending && a2.auth_pending.cfg && a2.auth_pending.cfg.v === cfg.v), i18("auth.rotate", "Rotate signing key"));
  if (ok) { authBindingSet(account, k, nk.alg); await authSync(); renderAuth(); showWalletUI(); }
  return ok;
}

/* CHANGE THE SIGNATURE SCHEME (#216, operator 2026-11-29: "make sure that it is easy and understandable for users how to
 * use and configure them. The account system should help."): the account keeps its address, balance, stake and history,
 * and moves its signing to a key of the chosen scheme — a rotation (above) to a signer child of that scheme. What a key
 * of another scheme cannot do is said BEFORE it is chosen (protocol SIG_ML44_ONLY_RECIPIENTS: mining and its stake,
 * messaging, forum sign-in), and switching back is the same action. A protected account's change is immediate with its
 * recovery phrase and waits AUTH_DELAY without it, as every key change does. */
let _authSchemeTo = null;
function schemeChoices(current) {
  return (P.SIG_SCHEMES_OFFERED || [SIG_ML44]).filter((a) => SIG_NAMES[a] && a !== current && schemeLive(a))
    .map((a) => ({ value: a, label: SIG_NAMES[a], note: schemeNote(a) }));
}
// What the account would lose by signing with `to`, as lines for the confirm dialog. Pure: tests pin it.
function schemeSwitchLosses(to, acc, isMain) {
  if (to === SIG_ML44 || sigEverywhereLive()) return [];     // every surface takes every scheme from the height
  const out = [i18("sig.loseList", "A key of this scheme cannot mine, stake in savings, send encrypted messages or sign in to the forum — those need ML-DSA-44. Switching back is the same button.")];
  if (isMain) out.push(i18("sig.loseMain", "This is your Main account, the one that mines: mining stops on it until you switch back."));
  if (acc && Number(acc.bonded || 0) > 0) out.push(i18("sig.loseBond", "Your savings stake stays yours, but you cannot add to it or unbond it until you switch back."));
  if (acc && (acc.registered === 1 || acc.registered === true)) out.push(i18("sig.loseReg", "Your device registration cannot be renewed with this key: your presence dividend stops when it lapses, unless you switch back first."));
  return out;
}
async function authSchemeStart() {
  if (!state.wallet || !state.authAcct || authSchemeBlocked()) return;
  const cur = state.authAcct.signerAlg || schemeOf(state.wallet);
  const to = await uiChoose({ title: i18("sig.switchTitle", "Change the signature scheme"),
    body: i18("sig.switchBody", "Your address, balance, stake and history stay exactly as they are; only the key that signs for this account changes. It signs with {s} now.", { s: SIG_NAMES[cur] || cur })
      + " " + (sigEverywhereLive() ? i18("sig.tipAll2", "Every scheme mines, stakes, messages and signs in. SLH-DSA is hash-based: it survives a break of lattice cryptography.")
        : i18("sig.tip", "One wallet can hold accounts of different schemes: keep Main on ML-DSA-44 for mining and messaging, and put long-term savings on SLH-DSA, which survives a break of lattice cryptography.")),
    choices: schemeChoices(cur), confirmText: i18("sig.switchNext", "Next") });
  if (to == null) return;
  const acc = await getAccount(state.authAcct.address);
  const losses = schemeSwitchLosses(to, acc, (state.activeIdx || 0) === 0);
  const a = state.authAcct, prot = !!(a.cfg && a.cfg.keys && a.cfg.keys.length > 1);
  if (!await uiConfirm({ title: i18("sig.switchConfirm", "Switch to {s}?", { s: SIG_NAMES[to] }), danger: losses.length > 1,
      rows: [{ k: i18("sig.from", "Signs with now"), v: SIG_NAMES[cur] || cur }, { k: i18("sig.to", "Will sign with"), v: SIG_NAMES[to] },
             { k: i18("sig.when", "Takes effect"), v: prot ? i18("sig.whenProt", "at once with your recovery phrase, or in a day without it") : i18("sig.whenNow", "as soon as the change lands (about a minute)") }],
      note: [...losses, prot ? i18("sig.keepRec", "Your recovery phrase stays as it is.") : ""].filter(Boolean).join(" "),
      confirmText: i18("sig.switchGo", "Switch") })) return;
  _authSchemeTo = to;
  if (prot) { authAskRecovery("scheme"); return; }
  await authSchemeGo(false);
}
async function authSchemeGo(withRecovery) {
  const to = _authSchemeTo; _authSchemeTo = null;
  if (!to) return;
  const ok = await authRotateGo(withRecovery, to);
  if (ok) log("ok", i18("sig.switched", "This account now signs with {s} ✓ — its address is unchanged.", { s: SIG_NAMES[to] }));
}

async function authCancelGo(withRecovery) {
  if (!state.wallet || !state.authAcct || authSchemeBlocked()) return;
  const account = state.authAcct.address;
  const latest = await getLatestBlock(); if (!latest) return;
  const kp = withRecovery ? await authRecoveryKeypair() : state.wallet;
  const tx = authBuildTx(account, [kp], { op: "cancel" }, latest.block_number);
  const res = await submitTransaction(tx);
  if (!(res.data && res.data.result)) { log("err", i18("auth.refused", "Key change refused: {m}", { m: (res.data && res.data.message) || "" })); return; }
  await authWaitLanded(account, (a2) => !a2.auth_pending, i18("auth.cancel", "Cancel pending change"));
}

/* A SAFETY HOLD ON PAYMENTS (protocol.py "DELAYED, CANCELLABLE TRANSFERS", after Starknet L1's delayed transfers; operator
 * 2026-12-09). A protected account may make every payment its signing key sends wait `hold` blocks in escrow, cancellable
 * by the owner until then: a stolen phone can then neither take the account (the recovery key guards key changes) nor
 * empty it. Setting or removing the hold is a key change, so the recovery phrase confirms it. */
const HOLD_CHOICES_H = [1, 6, 24];
function holdLive() { return P.TRANSFER_HOLD_HEIGHT != null && state.latest != null && state.latest + 1 >= Number(P.TRANSFER_HOLD_HEIGHT); }
function holdHoursToBlocks(h) { return Math.max(1, Math.round(Number(P.HOLD_MAX || P.AUTH_DELAY || 14400) * h / 24)); }
// the hold this account's payments wait now, in blocks (0 = none): the effective config, as auth_ops.hold_of reads it
function holdBlocks() {
  const a = state.authAcct;
  const c = a && authEffective({ auth: a.cfg, auth_pending: a.pending }, state.latest);
  return holdLive() && c && c.hold ? Number(c.hold) : 0;
}
function holdIsProtected(cfg) { return !!(cfg && cfg.keys && cfg.keys.length > 1 && cfg.reconf && cfg.reconf[0] === "THRESHOLD"); }
let _authHoldTo = null;
async function authHoldStart() {
  if (!state.wallet || !state.authAcct || !holdIsProtected(state.authAcct.cfg)) return;
  const cur = holdBlocks();
  const choices = HOLD_CHOICES_H.map((h) => ({ value: String(holdHoursToBlocks(h)), label: h + " h",
    note: i18("hold.choiceNote", "each payment arrives {t} after you send it", { t: h + " h" }) }));
  if (cur) choices.push({ value: "0", label: i18("hold.none", "No hold"), note: i18("hold.noneNote", "payments arrive at once") });
  const to = await uiChoose({ title: i18("hold.chooseTitle", "Safety hold for payments"),
    body: i18("hold.chooseBody", "Each payment waits this long before it arrives, so you can cancel anything you did not mean to send — even if someone else has your phone. Your recovery phrase confirms the change."),
    choices: choices.filter((c) => Number(c.value) !== cur), confirmText: i18("sig.switchNext", "Next") });
  if (to == null) return;
  _authHoldTo = Number(to);
  authAskRecovery("hold");
}
async function authHoldGo() {
  const to = _authHoldTo; _authHoldTo = null;
  if (to == null || !state.wallet || !state.authAcct) return;
  const account = state.authAcct.address;
  const latest = await getLatestBlock(); if (!latest) return;
  const cur = authEffective(await getAccount(account), latest.block_number);
  const rk = await authRecoveryKeypair();
  if (!cur || !authKeyIn(cur.keys, rk)) throw new Error(i18("auth.wrongPhrase", "That recovery phrase does not belong to this account."));
  const cfg = { v: cur.v + 1, keys: cur.keys, sign: cur.sign, reconf: cur.reconf };
  if (to) cfg.hold = to;
  const tx = authBuildTx(account, [state.wallet, rk], { op: "set", cfg, pop: {} }, latest.block_number);
  const res = await submitTransaction(tx);
  if (!(res.data && res.data.result)) { log("err", i18("auth.refused", "Key change refused: {m}", { m: (res.data && res.data.message) || "" })); return; }
  log("info", i18("auth.submitted", "Key change submitted — waiting for it to land…"));
  if (await authWaitLanded(account, (a2) => a2.auth && a2.auth.v === cfg.v, i18("hold.chooseTitle", "Safety hold for payments")))
    log("ok", to ? i18("hold.setOk", "Safety hold set ✓ — payments now arrive {t} after you send them.", { t: blocksToEta(to) })
                 : i18("hold.offOk", "Payments now arrive at once ✓"));
}
// PAYMENTS ON THE WAY: what this account sent or will receive that is still held (GET /held), each with its arrival time
// and — for the sender — a Cancel, which the signing key alone may do (auth_ops validate_auth_tx "unhold").
async function refreshHeld() {
  const panel = $("heldPanel");
  if (!panel || !state.wallet) return;
  let rows = [];
  try {
    const r = await rpcJSON("/held?address=" + encodeURIComponent(state.wallet.address), { retry: false });
    if (!r.ok || !r.data || !Array.isArray(r.data.held)) return;            // a relay without /held: leave the panel as it was
    rows = r.data.held;
  } catch (e) { return; }
  const me = state.wallet.address;
  panel.classList.toggle("hidden", !rows.length);
  if (!rows.length) return;
  $("heldList").innerHTML = rows.map((h) => {
    const left = Math.max(0, Number(h.at) - (state.latest || 0)), amt = rawToNado(bnum(h.amount)) + " NADO", t = blocksToEta(left);
    const out = h.sender === me;
    const line = out ? i18("hold.out", "{a} to {r} — arrives in about {t}", { a: amt, r: String(h.recipient).slice(0, 12) + "…", t })
                     : i18("hold.in", "{a} from {s} — arrives in about {t}", { a: amt, s: String(h.sender).slice(0, 12) + "…", t });
    return '<div class="row" style="align-items:center;justify-content:space-between;gap:8px;margin-top:6px"><span>' + escapeHtml(line) + "</span>"
      + (out ? '<button class="ghost small" style="padding:6px 10px;flex:0 0 auto;font-size:13px" data-unhold="' + escapeHtml(h.txid) + '" data-at="' + Number(h.at) + '">' + escapeHtml(i18("hold.cancelBtn", "Cancel payment")) + "</button>" : "") + "</div>";
  }).join("");
  $("heldList").querySelectorAll("button[data-unhold]").forEach((b) => {
    b.onclick = () => { b.disabled = true; heldCancelGo(Number(b.dataset.at), b.dataset.unhold).catch((e) => log("err", e.message)).finally(() => { b.disabled = false; }); };
  });
}
async function heldCancelGo(at, txid) {
  await authReady();
  const account = state.wallet.address;
  const latest = await getLatestBlock(); if (!latest) return;
  const tx = authBuildTx(account, [state.wallet], { op: "unhold", at, txid }, latest.block_number);
  const res = await submitTransaction(tx);
  if (!(res.data && res.data.result)) { log("err", i18("auth.refused", "Key change refused: {m}", { m: (res.data && res.data.message) || "" })); return; }
  log("info", i18("hold.cancelSent", "Cancelling — the coins come back to your balance within a minute…"));
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 6000));
    let r = null; try { r = await rpcJSON("/held?address=" + encodeURIComponent(account), { retry: false }); } catch (e) {}
    if (r && r.ok && r.data && Array.isArray(r.data.held) && !r.data.held.some((h) => h.txid === txid)) {
      log("ok", i18("hold.cancelled", "Payment cancelled ✓ — the coins are back in your balance."));
      refreshHeld().catch(() => {}); refreshDashboard().catch(() => {});
      return;
    }
  }
}

function wireAuthButtons() {
  if ($("btnAuthProtect")) $("btnAuthProtect").onclick = () => authProtectStart().catch((e) => log("err", e.message));
  if ($("authPhraseAck")) $("authPhraseAck").onchange = () => { $("btnAuthPhraseGo").disabled = !$("authPhraseAck").checked; };
  if ($("btnAuthPhraseGo")) $("btnAuthPhraseGo").onclick = () => authProtectGo().catch((e) => log("err", e.message));
  if ($("btnAuthPhraseAbort")) $("btnAuthPhraseAbort").onclick = () => { show("authPhraseReveal", false); $("authNewPhrase").textContent = ""; _authNewRec = null; };
  if ($("btnAuthRotate")) $("btnAuthRotate").onclick = () => {
    const a = state.authAcct; const prot = a && a.cfg && a.cfg.keys && a.cfg.keys.length > 1;
    if (prot || (a && a.orphan)) authAskRecovery("rotate"); else authRotateGo(false).catch((e) => log("err", e.message));
  };
  if ($("btnAuthCancel")) $("btnAuthCancel").onclick = () => {
    const a = state.authAcct; const prot = a && a.cfg && a.cfg.keys && a.cfg.keys.length > 1;
    if (prot) authAskRecovery("cancel"); else authCancelGo(false).catch((e) => log("err", e.message));
  };
  if ($("btnAuthScheme")) $("btnAuthScheme").onclick = () => authSchemeStart().catch((e) => log("err", e.message));
  if ($("btnAuthHold")) $("btnAuthHold").onclick = () => authHoldStart().catch((e) => log("err", e.message));
  if ($("btnAuthGo")) $("btnAuthGo").onclick = () => {
    const kind = _authAction; show("authRecoveryBox", false);
    const p = kind === "rotate" ? authRotateGo(true) : kind === "scheme" ? authSchemeGo(true) : kind === "hold" ? authHoldGo() : authCancelGo(true);
    p.catch((e) => log("err", e.message)).finally(() => { $("authRecoveryPhrase").value = ""; });
  };
  if ($("btnAuthAbort")) $("btnAuthAbort").onclick = () => { show("authRecoveryBox", false); $("authRecoveryPhrase").value = ""; _authSchemeTo = null; _authHoldTo = null; };
}

function renderSecurity() {
  renderAuth();
  const enc = walletIsEncrypted();
  if ($("secStatus")) $("secStatus").innerHTML = enc
    ? '<b class="ok">' + i18("sec.on", "Encrypted at rest ✓") + "</b>"
    : '<span class="faint">' + i18("sec.off", "Not encrypted — stored in plain text on this device.") + "</span>";
  show("btnEncrypt", !enc);
  show("btnRemoveEnc", enc);
  show("btnLockNow", enc);
  show("btnDlEnc", enc);
  if ($("autolockSel")) $("autolockSel").value = String(autolockMinutes());
}


/* ----------------------------------------------------------------------------------------------
 * Mining engine
 * -------------------------------------------------------------------------------------------- */

/* ---- Start/Mine button + staged status banner -------------------------------------------------
 * The Start/Mine button has three visual states so a first-time user gets clear feedback that the
 * multi-second one-time auto-registration is underway (and can't be re-clicked into duplicate work):
 *   busy    — DISABLED, spinner + a progress label ("Starting…", "Registering…"). Used the whole time
 *             between the click and mining actually becoming active (PoW → submit → on-chain wait).
 *   mining  — ENABLED, ALIVE: "Collecting — your NADO is growing", animated, with a quiet "tap to pause" (clicking pauses;
 *             it never re-triggers registration). POSITIVE FRAMING (operator 2026-12-09: "users arent really into
 *             negativity, you should follow NLP in all design"; the only feedback had been a red "Stop collecting"): the
 *             button names the state the user is in and what it gives them; pausing is the quiet second line, never red.
 *   idle    — ENABLED green "Start mining" (also the post-failure "tap to retry" resting state).
 * The #regBanner reuses the .hint-banner ⓘ styling and narrates the real registration stages. */
function setStartBtnBusy(label) {
  const b = $("btnMine");
  b.disabled = true;
  clearCollecting(b);
  b.classList.remove("danger", "quiet"); b.classList.add("primary");
  btnMorph(b, "busy");
  b.innerHTML = '<span class="btn-lbl"><span class="spin"></span>' + escapeHtml(label || i18("mine.starting", "Starting…")) + '</span>';
}
// ONE BUTTON, ONE SIZE, ONE SMOOTH CHANGE (operator 2026-12-09: "between pause and start collecting there should be a clean
// transition, and the button should be one size... smooth maybe an animation too"). Every state keeps the same box
// (#btnMine min-height in interface.css), the colours cross-fade (its ::before carries the start gradient), and the new
// label rises in — only when the state actually changes, so a poll that re-applies the same state never flickers.
function btnMorph(b, st) {
  const was = b.dataset.st;
  if (was === st) { b.classList.remove("morph"); return was; }        // the same state re-applied: the label just stays
  b.dataset.st = st;
  b.classList.remove("morph"); void b.offsetWidth; b.classList.add("morph");
  return was;
}
function setStartBtnMining(rebuild) {
  const b = $("btnMine");
  b.disabled = false;
  b.classList.remove("danger", "quiet"); b.classList.add("primary", "collecting");
  // ALREADY COLLECTING: KEEP THE NODES, change only the words (operator 2026-12-11: "the fluid animation gets stuck
  // with every refresh, freezes for a bit"). pollOnce calls this on EVERY refresh (markMiningActive), and rebuilding the
  // innerHTML each time threw the canvas away — a blank frame and a fresh backing store while the fluid redrew — and
  // recreated the logo, its rings and the dots, restarting every one of their animations from zero. Only a language
  // change rebuilds the button (`rebuild`, wireEvents); entering from another state builds it once.
  if (!rebuild && b.dataset.st === "mining" && b.querySelector("canvas.col-fluid")) {
    b.classList.remove("morph");                  // the same state re-applied replays nothing (btnMorph's rule)
    b.setAttribute("aria-label", collectingAria());
    const l = $("colLease");
    if (l && l.textContent !== (state.leaseLine || "")) l.textContent = state.leaseLine || "";
    if (!_fluid.raf) fluidStart(b);               // the loop ends off-screen or after a pause: make sure it runs
    return;
  }
  // entering from the full start gradient, the fluid starts full and settles to the lease's level: one continuous picture
  if (btnMorph(b, "mining") !== "mining") _fluid.level = 1;
  b.setAttribute("aria-label", collectingAria());
  b.innerHTML = '<canvas class="col-fluid" aria-hidden="true"></canvas><span class="col-orb" aria-hidden="true"><span class="col-ring"></span><span class="col-ring r2"></span>'
    + brandMark("col-logo") + '</span>'
    + '<span class="col-text"><span class="col-main">' + escapeHtml(i18("btn.collecting", "Collecting"))
    + '<span class="col-dots" aria-hidden="true"><i></i><i></i><i></i></span></span>'
    + '<span class="col-sub">' + i18("btn.collectingSub", "Your NADO is growing · tap to pause").split(" · ")
      .map((x, i) => '<span class="' + (i ? "col-hint" : "col-gain") + '">' + escapeHtml(x) + '</span>').join("") + '</span>'
    + '<span class="col-lease" id="colLease">' + escapeHtml(state.leaseLine || "") + '</span></span>';
  fluidStart(b);
}
function collectingAria() {
  return i18("btn.collectingAria", "Collecting — tap to pause") + (state.leaseAria ? " · " + state.leaseAria : "");
}
// THE LEASE IS THE FLUID IN THE BUTTON (operator 2026-12-09: "the collecting button should be full (filled with fluid)
// and should empty with the fluid lowering towards the end of lease", "there can be little waves and a physics simulation
// on the fluid"). A spring-column surface: each column springs back to the level and pulls on its neighbours, so a drip
// or a finger's swipe travels across as a wave and dies out; two slow swells keep it moving between disturbances.
// The level is state.leaseFrac (refreshLeasePanel), eased so a renewal refills with a slosh. No lease known = full.
// One rAF loop per button; it ends itself when the button stops collecting or leaves the page.
// PERFORMANCE (operator 2026-12-09: "performance of those animations is not amazing"; measured at 4x CPU throttle: 76 % CPU):
// the theme colours and the canvas size are read once per start/resize, never per frame (getComputedStyle each frame forced
// a style recalc); it draws at 30 fps and at most 2x DPR, and it sleeps while the button is off-screen.
const _fluid = { raf: 0, b: null, h: [], v: [], level: 1, bub: [], t: 0, col: null, W: 0, H: 0, dpr: 1, seen: true, io: null, ro: null, odd: false,
  pending: false, pour: 0, drops: [] };
const FLUID_POUR = 66;         // frames of the refill pour (30 fps: ~2.2 s)
// THE REFILL (operator 2026-12-10: "there is no refill animation either"): a landed renewal pours in from the top — a
// stream into the middle, splashes thrown up where it lands, the level rising fast with the surface sloshing — instead of
// the 3 %-a-frame ease that read as nothing happening. Under reduced motion the level is simply redrawn (refreshLeasePanel).
function fluidRefill() { _fluid.pour = FLUID_POUR; }
function fluidStart(b) {
  const f = _fluid;
  f.b = b;
  if (!f.h.length) { for (let i = 0; i < 48; i++) { f.h.push(0); f.v.push(0); } }
  fluidMeasure();
  if (!b._fluidWatched) {
    b._fluidWatched = true;
    if (window.ResizeObserver) { f.ro = new ResizeObserver(() => fluidMeasure()); f.ro.observe(b); }
    if (window.IntersectionObserver) {
      f.io = new IntersectionObserver((es) => {
        f.seen = es[es.length - 1].isIntersecting;
        if (f.seen && !f.raf && f.b && f.b.classList.contains("collecting") && !matchMedia("(prefers-reduced-motion: reduce)").matches) f.raf = requestAnimationFrame(fluidTick);
      });
      f.io.observe(b);
    }
  }
  if (!b._fluidWired) {
    b._fluidWired = true;
    let lastX = null;
    // a finger or pointer drags the surface along with it, and a press drops a splash where it lands
    b.addEventListener("pointermove", (e) => {
      const r = b.getBoundingClientRect(), x = (e.clientX - r.left) / r.width;
      if (lastX != null) fluidPoke(x, (e.clientX - lastX) * 0.25);
      lastX = e.clientX;
    });
    b.addEventListener("pointerleave", () => { lastX = null; });
    b.addEventListener("pointerdown", (e) => { const r = b.getBoundingClientRect(); fluidPoke((e.clientX - r.left) / r.width, 7); });
  }
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    cancelAnimationFrame(f.raf); f.raf = 0; f.level = state.leaseFrac == null ? 1 : state.leaseFrac; fluidDraw(); return;
  }
  if (!f.raf) f.raf = requestAnimationFrame(fluidTick);
}
function fluidMeasure() {      // colours and size, read once — not every frame
  const f = _fluid, b = f.b;
  if (!b) return;
  const cs = getComputedStyle(b), col = (v) => cs.getPropertyValue(v).trim();
  f.col = { a: col("--accent"), a2: col("--accent-2"), warn: col("--warn") };
  f.W = b.clientWidth; f.H = b.clientHeight; f.dpr = Math.min(2, window.devicePixelRatio || 1);
}
function fluidPoke(x, dv) {
  const f = _fluid, n = f.h.length, i = Math.max(0, Math.min(n - 1, Math.round(x * (n - 1))));
  f.v[i] += Math.max(-9, Math.min(9, dv));
}
function fluidTick() {
  const f = _fluid, b = f.b;
  if (!b || !b.isConnected || !b.classList.contains("collecting") || !f.seen) { f.raf = 0; return; }
  f.odd = !f.odd;
  if (f.odd) { f.raf = requestAnimationFrame(fluidTick); return; }      // 30 fps: every other frame (the physics steps per drawn frame)
  const n = f.h.length, target = state.leaseFrac == null ? 1 : state.leaseFrac, was = f.level;
  f.level += (target - f.level) * (f.pour > 0 ? 0.075 : 0.03);
  if (Math.abs(f.level - was) > 0.002) fluidPoke(0, (was - f.level) * 300);     // a moving level sloshes from the side
  if (f.pour > 0) {                                     // the pour: it lands mid-button, pushes the surface down and splashes
    f.pour--;
    fluidPoke(0.5 + (Math.random() - 0.5) * 0.08, 3.2);
    if (f.drops.length < 24) for (let k = 0; k < 2; k++) f.drops.push({ x: 0.5 + (Math.random() - 0.5) * 0.04, y: 1 - f.level, vx: (Math.random() - 0.5) * 0.012, vy: -0.012 - Math.random() * 0.02 });
  } else if (f.pending && Math.random() < 0.3) fluidPoke(0.5, 0.9);        // a renewal on its way: a thin trickle rings the surface
  f.drops.forEach((d) => { d.x += d.vx; d.y += d.vy; d.vy += 0.0028; });
  f.drops = f.drops.filter((d) => d.y < 1 - f.level + 0.02);
  for (let i = 0; i < n; i++) { f.v[i] += -0.025 * f.h[i] - 0.03 * f.v[i]; f.h[i] += f.v[i]; }
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < n; i++) {
      if (i > 0) { const d = 0.12 * (f.h[i] - f.h[i - 1]); f.v[i - 1] += d; f.h[i - 1] += d; }
      if (i < n - 1) { const d = 0.12 * (f.h[i] - f.h[i + 1]); f.v[i + 1] += d; f.h[i + 1] += d; }
    }
  }
  if (Math.random() < 0.012) fluidPoke(Math.random(), (Math.random() - 0.5) * 6);   // an occasional drip
  if (f.bub.length < 7 && Math.random() < 0.03) f.bub.push({ x: Math.random(), y: 1.05, r: 1 + Math.random() * 2.2, s: 0.002 + Math.random() * 0.004 });
  f.bub.forEach((p) => { p.y -= p.s; p.x += Math.sin((f.t + p.r * 50) / 20) * 0.0006; });
  f.bub = f.bub.filter((p) => p.y > 1 - f.level + 0.04);
  f.t++;
  fluidDraw();
  f.raf = requestAnimationFrame(fluidTick);
}
function fluidDraw() {
  const f = _fluid, b = f.b, c = b && b.querySelector("canvas.col-fluid");
  if (!c) return;
  if (!f.col) fluidMeasure();
  const dpr = f.dpr, W = f.W, H = f.H;
  if (!W || !H) return;
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
  const g = c.getContext("2d"), n = f.h.length;
  const low = f.level < 0.2, cc = f.col;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const y0 = H * (1 - f.level);
  const surf = (phase, amp) => {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const x = i / (n - 1) * W;
      pts.push([x, y0 + f.h[i] + amp * Math.sin(x / 34 + (f.t + phase) / 28) + amp * 0.6 * Math.sin(x / 13 - (f.t + phase) / 17)]);
    }
    return pts;
  };
  const fill = (pts, style) => {
    g.beginPath(); g.moveTo(0, H); pts.forEach(([x, y]) => g.lineTo(x, y)); g.lineTo(W, H); g.closePath();
    g.fillStyle = style; g.fill();
  };
  const grad = g.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, low ? cc.warn : cc.a); grad.addColorStop(1, low ? cc.warn : cc.a2);
  g.globalAlpha = 0.45; fill(surf(60, 2.2), grad);              // the back wave, for depth
  g.globalAlpha = 1; const front = surf(0, 1.6); fill(front, grad);
  g.beginPath(); front.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.strokeStyle = "rgba(255,255,255,.45)"; g.lineWidth = 1.5; g.stroke();     // the surface catches the light
  g.fillStyle = "rgba(255,255,255,.35)";
  f.bub.forEach((p) => { g.beginPath(); g.arc(p.x * W, p.y * H, p.r, 0, Math.PI * 2); g.fill(); });
  // the stream: thick while a landed renewal pours in (thinning as it ends), a thread while one is on its way
  const sw = f.pour > 0 ? 3 + 6 * Math.min(1, f.pour / 20) : (f.pending ? 1.6 : 0);
  if (sw) {
    const cx = W * 0.5, ys = y0 + f.h[Math.round((n - 1) / 2)];
    g.beginPath();
    for (let y = 0; y <= ys; y += 4) g.lineTo(cx - sw / 2 + Math.sin((y + f.t * 6) / 9) * 0.8, y);
    for (let y = ys; y >= 0; y -= 4) g.lineTo(cx + sw / 2 + Math.sin((y + f.t * 6) / 9) * 0.8, y);
    g.closePath(); g.fillStyle = grad; g.globalAlpha = 0.95; g.fill();
    g.fillStyle = "rgba(255,255,255,.4)"; g.fillRect(cx - sw / 2 + 1, 0, Math.max(1, sw / 4), ys); g.globalAlpha = 1;
  }
  g.fillStyle = grad;
  f.drops.forEach((d) => { g.beginPath(); g.arc(d.x * W, d.y * H, 1.8, 0, Math.PI * 2); g.fill(); });
}
// The header's own inline vector mark, never <img src=logo.svg>: an <img> is a separate document, so the theme's --logo-*
// band colours never reach it and the button drew the default green mark beside a themed header (operator 2026-12-09).
function brandMark(cls) {
  const m = document.querySelector("header.app svg.logo").cloneNode(true);
  m.setAttribute("class", cls); m.setAttribute("aria-hidden", "true");
  ["role", "aria-label", "width", "height"].forEach((a) => m.removeAttribute(a));
  return m.outerHTML;
}
function clearCollecting(b) { b.classList.remove("collecting"); b.removeAttribute("aria-label"); }
// The loop is running but NOTHING is being mined yet (waiting for the Register press, for another device's statement,
// or for a kept registration to land): the button must still stop the loop, but it must not claim mining is happening
// (an unregistered PC read "Stop mining" while mining nothing — 2026-09-08).
function setStartBtnWaitingReg() {
  const b = $("btnMine");
  // SETTLED, CLICKABLE STATE: nothing is in flight any more, so `starting` must be cleared — the click handler
  // ignores presses while it is set, which left this enabled "Stop" button dead (operator 2026-09-09:
  // "clicking zastavit does nothing").
  state.starting = false;
  b.disabled = false;
  clearCollecting(b);
  b.classList.remove("primary", "danger"); b.classList.add("quiet");      // pausing is never red (positive framing)
  btnMorph(b, "waiting");
  b.innerHTML = '<span class="btn-lbl">' + escapeHtml(i18("btn.pause", "Pause")) + '</span>';
  if ($("mineState")) $("mineState").textContent = (state.lastMs && state.lastMs.bonded_producing)
    ? i18("mine.savingsPlus", "Your savings are collecting — register this device to add the free lane and the dividend")
    : i18("mine.regToStart", "One step left: register this device to start collecting");
}
// REGISTRATION GATE: nothing is mined until a registration lands, so the loop does not run and the main button is the
// idle "Start mining" — only the Register button (and the banner saying why) stay. Pressing Register starts the loop
// (that press is the one that opens the device prompt). No "Stop" while nothing runs (2026-09-08).
function haltForRegister() {
  state.mining = false;
  renderMiningIndicator();
  state.starting = false;
  state.registering = false;
  stopPollLoop();
  releaseWakeLock();
  clearRegProgress();
  // the ONE button says what the next press does (it arms the prompt and starts)
  setStartBtnIdle(i18("btn.registerStart", "Register & start collecting"));
  if ($("mineState")) $("mineState").textContent = (state.lastMs && state.lastMs.bonded_producing)
    ? i18("mine.savingsPlus", "Your savings are collecting — register this device to add the free lane and the dividend")
    : i18("mine.regToStart", "One step left: register this device to start collecting");
}
function setStartBtnIdle(label) {
  const b = $("btnMine");
  b.disabled = false;
  clearCollecting(b);
  b.classList.remove("danger", "quiet"); b.classList.add("primary");
  btnMorph(b, "idle:" + (label || ""));
  b.innerHTML = '<span class="btn-lbl">' + escapeHtml(label || i18("btn.startMining", "Start collecting")) + '</span>';
}
// Update the staged status banner. `html` is built only from our own constant strings plus
// escapeHtml()'d dynamic values, so innerHTML is safe here. kind: "ok" | "warn" | undefined (info).
//
// `tag` marks a PROBLEM banner — one whose condition can end on its own with no further stage ever
// running to overwrite it. The narration banners (computing/submitting/waiting) are each superseded by
// the next stage, so they can never go stale; "relay unreachable" and "didn't confirm" have no next
// stage, and both were left on screen indefinitely after the thing they warned about had healed. The
// tag is what lets the poll loop retract exactly the stale one and never a live message.
let _regBannerTag = null;
function setRegBanner(html, kind, tag) {
  const el = $("regBanner");
  if (!el) return;
  el.className = "hint-banner mt" + (kind ? " " + kind : "");
  $("regBannerMsg").innerHTML = html || "";
  _regBannerTag = html ? (tag || null) : null;
  // EMPTY TEXT MEANS HIDE IT. This showed the banner unconditionally, and markMiningActive() clears the
  // banner by calling setRegBanner("") — so the panel stayed visible with no message in it while the
  // spinner element beside the text kept turning. That is the permanent circle over an empty section:
  // not the progress widget at all, a second one, found by driving the live DOM rather than reading the
  // code. A banner with nothing to say is not a banner.
  show("regBanner", !!html);
  const sp = $("regBannerSpin");
  if (sp) sp.hidden = !html;          // never a circle without a sentence beside it
}
// Retract a problem banner IF it is still the one showing. Passing the tag matters: by the time this
// runs the banner may have been replaced by live narration, and hiding that would erase real progress.
function clearRegBanner(tag) {
  // `!tag` first, or the untagged case matches itself: narration carries tag null, so a bare
  // clearRegBanner() would satisfy `_regBannerTag !== tag` as false and hide live progress. Retraction
  // is only ever meaningful for a NAMED problem.
  if (!tag || _regBannerTag !== tag) return;
  _regBannerTag = null;
  show("regBanner", false);
}
// REMOVED (2026-09-12): hideRegBannerSoon retracted the confirmation after six seconds. A banner that
// deletes itself on a timer is telling the user their success was provisional; it was also the reason
// people reported the mining confirmation "disappearing". Banners are retracted by the condition that
// contradicts them — clearRegBanner(tag) — and by nothing else.
// gen 25: registration is NOT one-time any more — every lease renews (a tap for a phone, a Hello confirmation for a PC, nothing for a hardware wallet), so say so.
const REASSURE = "";   // no reassurance appendix: the banner text stands alone

// Mining is confirmed live (registered on chain + heartbeating): flip the button to the Stop toggle.
// WHAT VOUCHES FOR THIS IDENTITY, as a fixed cartouche beside Status and Epoch. An icon distinguishes the
// classes at a glance; the handle beneath is the value consensus binds on
// (ops/device_attest.device_binding_key), so a reader can check it against the chain instead of taking
// "attested ✓" on trust. Hidden only when there is genuinely nothing to say.
const DEVICE_ICON = { ek: "\u{1F5A5}\uFE0F", tpm: "\u{1F5A5}\uFE0F", "android-key": "\u{1F4F1}",
                      ledger: "\u{1F510}", trezor: "\u{1F511}", packed: "\u{1F511}" };
function deviceClassName(cls) {
  return { ek: i18("dev.cls.ek", "TPM chip"), tpm: i18("dev.cls.tpm", "Windows Hello"),
           "android-key": i18("dev.cls.android", "Android phone"),
           ledger: "Ledger", trezor: "Trezor", packed: i18("dev.cls.webauthn", "Security key") }[cls] || "";
}

/// NO PLACEHOLDER. The cartouche names the hardware and shows the handle it is bound by, or it is not
/// there at all. "Attested device" with a tick and no identifier tells a reader nothing they can check,
/// and it is indistinguishable from the wallet simply not knowing — which is what it actually meant.
function renderDeviceCartouche() {
  const box = $("statDevice");
  if (!box) return;
  // state.devbind is the account's own binding, refreshed by the poll loop from /get_account — the same
  // response the rest of this page already reads. One source, and it is the chain.
  const bind = state.devbind;
  if (!bind || !bind.cls || !DEVICE_ICON[bind.cls]) { box.hidden = true; return; }
  $("mineDevIcon").textContent = DEVICE_ICON[bind.cls];
  $("mineDevCls").textContent = deviceClassName(bind.cls);
  const h = bind.handle || "";
  $("mineDevId").textContent = h ? h.slice(0, h.indexOf(":") + 9) + "\u2026" : "";
  $("mineDevId").title = h;
  box.hidden = false;
}

// THE INDICATOR IS DERIVED FROM STATE, in one place, so it cannot be left on by a path that forgot to
// turn it off — the failure every other widget on this card has had. Called wherever state.mining moves.
function renderMiningIndicator() {
  const el = $("mineState");
  if (el) el.classList.toggle("mining-now", !!state.mining);
}

function markMiningActive() {
  state.starting = false;
  setStartBtnMining();
  $("mineState").textContent = i18("mine.mining", "Collecting");
  state.mining = true;
  renderMiningIndicator();
  renderDeviceCartouche();
  setRegBanner("");                     // a registration banner never sits next to "Mining"
}

// Registration could not be confirmed (relay rejected it, or the relay was unreachable). Stop the
// background loop so it can't spam re-registration, and leave the button ENABLED so the user can
// simply tap Start to retry — never stuck disabled.
// SELF-HEALING: the failure is often STALE — e.g. a re-register is rejected as a duplicate while the
// original tx lands a block later, or the relay hiccuped after actually accepting it. With the poll
// loop stopped, that used to leave a false "didn't confirm" banner until a page refresh. So after
// failing we quietly re-check the chain a few times, and if the registration turns out to have landed
// (registered + lease valid), we resume mining automatically — same outcome as the refresh, minus the user.
let _failRecheckTimer = null;
function failStart(reason) {
  state.mining = false;
  renderMiningIndicator();
  state.starting = false;
  state.registering = false;
  if (state.powJob) state.powJob.cancelled = true;
  stopPollLoop();
  clearRegProgress();
  setStartBtnIdle();
  $("mineState").textContent = i18("mine.idle", "Idle");
  setRegBanner(i18("reg.retry", "Registration didn't confirm — tap Start to retry.") +
    (reason ? ' <span class="faint">(' + escapeHtml(reason) + ')</span>' : ""), "warn", "failed");
  clearTimeout(_failRecheckTimer);
  let tries = 0;
  const recheck = async () => {
    if (state.mining || state.registering || !state.wallet) return;   // user restarted / logged out meanwhile
    try {
      const [latest, acc] = await Promise.all([getLatestBlock(), getAccount(state.wallet.address)]);
      const tip = latest && typeof latest.block_number === "number" ? latest.block_number : null;
      const epochNow = tip != null ? Math.floor((tip + 8) / EPOCH_LENGTH) : null;
      const regEpoch = (acc && typeof acc.reg_epoch === "number") ? acc.reg_epoch : -1;
      if (acc && acc.registered === 1 && epochNow != null && regEpoch >= 0
          && (epochNow - regEpoch) < leaseEpochsOf(acc)) {
        log("ok", i18("log.regHealed", "Registration confirmed on chain after all ✓ — resuming collecting automatically."));
        state.mining = true;
        startPollLoop();
        pollOnce();                                       // confirms, flips the button, starts heartbeats
        return;
      }
    } catch (e) { /* relay still unreachable — keep the retry banner */ }
    if (++tries < 5) _failRecheckTimer = setTimeout(recheck, 15000);  // ~4 more blocks of patience
  };
  _failRecheckTimer = setTimeout(recheck, 12000);
}

// Decide whether to (re)broadcast a registration, and do it if needed. Called from the poll loop while
// mining and not yet registered. It NEVER blocks waiting for confirmation — the poll loop keeps ticking
// and notices `registered === 1` on its own, at which point heartbeating begins automatically. This is
// what makes mining a SINGLE click: registration, on-chain confirmation and heartbeats are all handled
// in the background without the user ever clicking "Start mining" a second time.
let _renewingLease = false;
// How long an automatic renewal waits after a FAILED attempt before trying again. Only the automatic
// path backs off — pressing Renew is a deliberate act and is never rate-limited by this.
const RENEW_RETRY_MS = 5 * 60 * 1000;
let _renewFailedAt = 0;
// A renewal ALREADY BROADCAST and not yet landed: {targetBlock, atEpoch}. Without this the renewal is
// re-broadcast on every poll for as long as the tx is in flight, because the only "have I renewed?"
// signal is acc.reg_epoch — which is ON-CHAIN state and cannot move until the tx is mined. `register`
// is EXACT-LANDING, so the in-flight window is the whole target margin: 3 min at the old margin of 30,
// 9 min once it became 90, and the retries scale with it. Measured on betanet-3 the day the margin
// changed: 552 stuck registers from 37 senders, ~27 attempts each, every one rejected "sender already
// recerted this epoch" — the FIRST renewal had landed and all the rest were noise the user experienced
// as renewal being broken. _renewingLease alone could never catch this: it is cleared as soon as the
// SUBMIT returns, not when the tx lands.
let _renewSubmitted = null;
async function maybeRenewLease(acc) {   // the timer: { noPrompt } — see RenewNeedsTap
  if (_renewingLease || state.registering || state.regSubmitted || !state.mining) return;
  const epochNow = state.latest != null ? Math.floor((state.latest + 8) / EPOCH_LENGTH) : null;
  const regEpoch = (acc && typeof acc.reg_epoch === "number") ? acc.reg_epoch : -1;
  if (epochNow == null || regEpoch < 0) return;
  if (_renewSubmitted) {
    // landed (the chain's recert epoch moved past what it was when we broadcast) -> done
    if (regEpoch > _renewSubmitted.atEpoch) { _renewSubmitted = null; return; }
    // still inside its landing window -> wait; only a MISSED target frees us to try again
    if (state.latest == null || state.latest <= _renewSubmitted.targetBlock) return;
    _renewSubmitted = null;
  }
  if ((epochNow - regEpoch) < Math.floor(leaseEpochsOf(acc) * 0.8)) return;   // lease still healthy (80 % of ITS grant)
  // BACK OFF AFTER A FAILURE, OR THIS RETRIES ON EVERY TICK. _renewSubmitted is set only when the relay
  // ACCEPTS the transaction, so an attempt that throws before that — a cancelled device prompt, a
  // ceremony this hardware cannot answer, a relay that will not serve the anchor — left every guard clear
  // and the next poll started again immediately. The owner saw "Presence lease expiring — renewing…"
  // repeat every few seconds for as long as the wallet was open, with a device prompt behind each one.
  // The lease has hours of headroom at this point (renewal begins at 80% of it), so waiting minutes
  // between attempts costs nothing and is the difference between a retry and a spin.
  if (_renewFailedAt && Date.now() - _renewFailedAt < RENEW_RETRY_MS) return;
  const ok = await broadcastLeaseRenewal(regEpoch, { noPrompt: true });
  _renewFailedAt = ok ? 0 : Date.now();
}

// The renewal itself — shared by the automatic path above and the manual button below. Returns true once a
// register tx was accepted by the relay (it then lands EXACTLY at its target block; _renewSubmitted holds
// off any re-broadcast until it does).
async function broadcastLeaseRenewal(regEpoch, opts) {   // opts: passed to computeRegisterTx
  if (_renewingLease) return false;
  _renewingLease = true;
  try {
    // NO SEQUENTIAL PROOF SINCE GEN 25. /posw_difficulty answers {"required_t": 0, "retired": true,
    // "reason": "device attestation replaced PoSW at gen 25"} — the renewal signs a `register` and does
    // no work at all. The message described retired machinery to the user, in sixteen languages.
    log("info", i18("log.leaseRenewing", "Presence lease expiring — renewing…"));
    // Up to 2 attempts: if the chain outran max_block while the (pure-JS) PoW was computing, recompute
    // against a fresh tip. Each attempt targets tip + POSW_TARGET_MARGIN (max headroom for the proof).
    let lastMsg = "", healed = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      const latest = await getLatestBlock();
      if (!latest || typeof latest.block_number !== "number") return false;
      // SIZE THE MARGIN TO THE ACTUAL WORK, not to the worst case. POSW_TARGET_MARGIN (90 blocks, 9 min)
      // is budgeted for the most expensive ENTRY proof; a renewal is base difficulty — ~0.3 s of WASM
      // hashing — and paying a 9-minute landing window for it is pure latency, made worse by `register`
      // landing EXACTLY at max_block, so the whole margin is time the tx sits in the mempool.
      const _d = await registrationDifficulty(state.wallet.address);
      const tb = latest.block_number + REG_TARGET_MARGIN;
      const tx = await computeRegisterTx(tb, null, _d.reqT, opts);   // quiet: no UI takeover; still prove at the required difficulty
      const res = await submitTransaction(tx);
      if (res.data && res.data.result) {
        acceptedRegisterTx(tx);
        _renewSubmitted = { targetBlock: tb, atEpoch: regEpoch };   // don't re-broadcast until it lands
        // SENT, NOT RENEWED (operator 2026-12-10: "renewal doesnt renew the liquid bar"): the tx lands at its target block,
        // minutes from now, and the lease moves only then. "Presence lease renewed ✓" is said by refreshLeasePanel when the
        // chain's recert epoch actually moves — with the refill — never here, where it read as a renewal that did nothing.
        log("info", i18("log.leaseSent", "Renewal sent — it lands in about {t}, and the button refills when it does.",
          { t: humanizeSeconds(REG_TARGET_MARGIN * (state.blockTime || 8)) }));
        return true;
      }
      lastMsg = (res.data && res.data.message) || "";
      // a refused SIGNATURE renewal is fixed by retrying — with a full statement, once (healSignatureRenewal)
      if (!healed && healSignatureRenewal(tx, lastMsg)) { healed = true; attempt--; continue; }
      if (!/too low/i.test(lastMsg)) break;   // a different rejection won't be fixed by retrying
    }
    log("err", i18("log.leaseRejected", "Lease renewal rejected: {m}", { m: lastMsg }));
  } catch (e) {
    if (e && e.name === "RenewNeedsTap") {
      // say the one thing that renews it (the timer backs off; the Renew button stays live)
      log("info", state.attestVia === "remote"
        ? i18("lease.remoteRenew", "Renewal earns now: on the other device open Collecting → \"Attest another wallet or node\" (it lists this address) and press Attest again. Nothing to press here.")
        : i18("lease.tapToRenew", "Your presence lease needs renewing: press Renew and confirm the device prompt."));
    } else {
      log("err", i18("log.leaseError", "Lease renewal error: {m}", { m: e.message }));
    }
  }
  finally { _renewingLease = false; }
  return false;
}

/* ----------------------------------------------------------------------------------------------
 * MANUAL "RENEW PRESENCE" — the lease panel on the wallet card.
 *
 * WHY. The automatic renewal fires at 80% of the lease (288 of the 360 epochs; a recert earns fidelity from
 * FIDELITY_MIN_GAP_EPOCHS = 192 on). Every automatic renewal therefore lands ~7.2 h EARLIER in
 * the day than the previous expiry, so over a few days the expiry walks right around the clock — and when it
 * reaches the middle of the night with the wallet closed, the lease lapses and the fidelity streak resets
 * (reported 2026-08-25). Renewing by hand inside the earning window lets the user pin the expiry to a time
 * of day they will actually be awake for.
 *
 * NO NEW RULE, NO FARM. The button is enabled only when epochNow − regEpoch ≥ FIDELITY_MIN_GAP_EPOCHS, i.e.
 * exactly when the chain would credit the renewal (+1 fidelity, one per ≥19.2 h — the same cadence honest
 * automatic renewal already earns). The protocol accepts an earlier `register` too, but it earns nothing and
 * pushes the NEXT earning point out (apply_register moves the recert anchor), so the panel says when the
 * window opens instead of offering a renewal that would cost the user a day of ramp.
 * ---------------------------------------------------------------------------------------------- */
function _fmtClock(secsFromNow) {
  try { return new Date(Date.now() + secsFromNow * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
  catch (e) { return ""; }
}
// SAVINGS AT WORK ON THE OVERVIEW (operator 2026-09-08): producing ≈ NADO/day, or idle. From /mining_status: this
// identity's expected time between bonded wins and the producer cut of a bonded block. Estimate only, never a promise.
// (The staking-pool states — delegated / pool idle / pools retired — went with the pool code after the betanet-8
// reroll: no account can hold `pool_to` on a chain where pools never ran.)
function renderDelegationLine(acc, ms) {
  const wrap = $("walDelegStat"), val = $("walDelegValue"), el = $("walDelegLine"); if (!wrap || !val || !el) return;
  const bonded = BigInt((acc && acc.bonded) || 0);
  if (!acc || bonded <= 0n) { show("walDelegStat", false); return; }
  show("walDelegStat", true);
  const badge = (cls, txt) => { val.innerHTML = `<span class="badge ${cls}">${escapeHtml(txt)}</span>`; };
  if (ms && ms.bonded_producing && ms.expected_seconds_between_wins) {
    badge("ok", i18("ovw.producing", "Producing"));
    // the per-day figure lives in ONE place, the Collecting card's Earning total (collectPerDay)
    el.textContent = i18("ovw.producingStake", "{e} NADO counting", { e: nadoShort(ms.my_bonded_effective) });
    return;
  }
  badge("no", i18("ovw.idle", "Idle"));
  el.textContent = i18("ovw.idleSoon", "enters the draw on its own");   // savings need no device (bond_attest_required is always false)
}
function refreshLeasePanel(acc, ms) {
  const wrap = $("leaseWrap"), btn = $("btnRenewLease");
  if (!wrap || !btn) return;
  const regEpoch = (acc && typeof acc.reg_epoch === "number") ? acc.reg_epoch : -1;
  const epochNow = (ms && typeof ms.epoch === "number") ? ms.epoch
    : (state.latest != null ? Math.floor((state.latest + 8) / EPOCH_LENGTH) : null);
  // THE CHAIN'S PRESENCE, not the account flag: the flag stays 1 after an eviction (the device moved to another identity),
  // and a wallet in exactly that state offered a live "Renew" button while "Present: absent" (operator, 2026-09-08).
  // There is no lease to renew — the panel hides and the one Start button registers afresh.
  const msKnown = ms && typeof ms.registered_present === "boolean";
  const registered = !!(acc && acc.registered === 1) && (!msKnown || ms.registered_present);
  if (!registered || regEpoch < 0 || epochNow == null || (epochNow - regEpoch) >= leaseEpochsOf(acc)) {
    state.leaseFrac = null; state.leaseLine = ""; state.leaseAria = "";
    if ($("colLease")) $("colLease").textContent = "";
    show("leaseWrap", false);
    btn.style.display = "none"; btn.disabled = true;   // Renew lives beside Start now, outside the panel
    return;
  }
  const epochSecs = EPOCH_LENGTH * ((ms && ms.block_time) || state.blockTime || 8);
  const epochsLeft = regEpoch + leaseEpochsOf(acc) - epochNow;
  const secsLeft = Math.max(0, epochsLeft * epochSecs);
  const gap = epochNow - regEpoch;
  const earnsIn = Math.max(0, (regEpoch + FIDELITY_MIN_GAP_EPOCHS - epochNow) * epochSecs);
  $("leaseLeft").textContent = i18("lease.left", "expires in about {t} (≈ {c})", { t: humanizeSeconds(secsLeft), c: _fmtClock(secsLeft) });
  // THE LEASE IS THE COLLECTING BUTTON'S FLUID (fluidTick), not a bar of its own: the share still ahead, so it reads
  // without reading (it renews itself at 80 % used). The time left is the button's own last line while it collects.
  state.leaseFrac = Math.max(0, Math.min(1, epochsLeft / Math.max(1, leaseEpochsOf(acc))));
  // A RENEWAL, AS IT HAPPENS (operator 2026-12-10: "renewal doesnt renew the liquid bar... and there is no refill
  // animation either"). On its way (sent, not landed): a trickle into the button and "renewing" as its last line. Landed
  // (the chain's recert epoch moved past the one we last saw for this address — by the button, the timer or another
  // device): the refill pours in, and only now does the log say it is renewed.
  const pendingRenew = !!_renewSubmitted && regEpoch <= _renewSubmitted.atEpoch;
  _fluid.pending = pendingRenew;
  const me = state.wallet && state.wallet.address, seen = state._leaseSeen;
  if (seen && seen.addr === me && regEpoch > seen.epoch) {
    fluidRefill();
    log("ok", i18("log.leaseRenewed", "Presence lease renewed ✓"));
  }
  state._leaseSeen = { addr: me, epoch: regEpoch };
  // short in the button (a phone gives it half a line beside Renew), the whole sentence for a screen reader
  state.leaseLine = "⏳ " + humanizeSeconds(secsLeft) + " · ≈ " + _fmtClock(secsLeft);
  if (pendingRenew) state.leaseLine = "⏳ " + i18("lease.landingShort", "renewing — lands in about {t}", { t: humanizeSeconds(
    Math.max(0, (_renewSubmitted.targetBlock - (state.latest || _renewSubmitted.targetBlock)) * ((ms && ms.block_time) || state.blockTime || 8))) });
  state.leaseAria = i18("lease.label", "Presence lease") + " " + $("leaseLeft").textContent;
  if ($("colLease")) $("colLease").textContent = state.leaseLine;
  // with reduced motion there is no loop to ease the level: draw the new one at once (a renewal used to change nothing)
  if (!_fluid.raf && _fluid.b && _fluid.b.classList.contains("collecting")) { _fluid.level = state.leaseFrac; fluidDraw(); }
  const mb = $("btnMine");
  if (mb && mb.classList.contains("collecting")) mb.setAttribute("aria-label", collectingAria());
  // BINDING MODE, visible: "bound for life" (Ledger/Trezor — renews without a prompt) vs "leased" (phone/TPM — a statement
  // every renewal). Read from the account's devbind field; a wallet talking to an older relay shows nothing.
  const bm = $("bindModeLine");
  if (bm) {
    const db = acc && acc.devbind;
    state.devbind = db || state.devbind;
    if (db && db.mode === "perm" && db.live) bm.textContent = i18("bind.perm", "Bound for life to a {d} — renews without a prompt.", { d: bindDeviceName(db.cls) });
    else if (state.attestVia === "remote") bm.textContent = i18("bind.remote", "Vouched for by another device — that device must attest this address again before the lease ends.");
    else if (db && db.assert_ok) bm.textContent = i18("bind.assert", "Leased — renews every {t} with a Windows Hello confirmation, no attestation prompt.", { t: leaseText(acc, epochSecs) });
    else if (db) bm.textContent = i18("bind.lease", "Leased — re-attests every {t} with a statement from this device.", { t: leaseText(acc, epochSecs) });
    else bm.textContent = "";
  }
  // THE HELPER, WHEREVER RENEWAL IS. A LEASED binding re-attests on every renewal, and for a chip that
  // statement comes from the enrolment helper — but its download rendered only from renderMineFix(),
  // which hides itself as soon as the device verdict is ok. So the owner who needs it most, every lease,
  // could not reach it at all: no card, no URL, nothing to type. Renewal and the means of renewal now
  // live in the same place. Permanent bindings renew with no prompt and are deliberately not offered it.
  const lh = $("leaseHelper");
  if (lh) {
    const ua = navigator.userAgent || "";
    const canRunHelper = /Windows/i.test(ua) || (/Linux/i.test(ua) && !/Android/i.test(ua));
    // Read the binding from the ACCOUNT, not from state.devbind: that mirror is assigned inside the
    // bindModeLine block above, so it is only current when that element happens to exist. A DOM node's
    // presence must not decide whether a download link appears.
    const db2 = (acc && acc.devbind) || state.devbind;
    const perm = !!(db2 && db2.mode === "perm" && db2.live);
    lh.innerHTML = (canRunHelper && !perm && state.wallet && state.wallet.address) ? tpmHelperLinks() : "";
  }
  const landing = !!_renewSubmitted && regEpoch <= _renewSubmitted.atEpoch;
  let note, enabled;
  if (landing) {
    note = i18("lease.landing", "Renewal submitted — waiting for it to land on chain…");
    enabled = false;
  } else if (gap >= FIDELITY_MIN_GAP_EPOCHS && state.attestVia === "remote") {
    note = i18("lease.remoteRenew", "Renewal earns now: on the other device open Collecting → \"Attest another wallet or node\" (it lists this address) and press Attest again. Nothing to press here.");
    enabled = false;
  } else if (gap >= FIDELITY_MIN_GAP_EPOCHS) {
    // fidelity pays per ~19 h of gap since the gate (protocol.fidelity_step): a weekly renewal earns 8, a 36-hour one 1
    note = i18("lease.canRenew", "Renewing now earns +{n} fidelity and moves your expiry to about {c}.",
      { n: Math.max(1, Math.floor(gap / FIDELITY_MIN_GAP_EPOCHS)), c: _fmtClock(leaseEpochsOf(acc) * epochSecs) });
    enabled = !!state.wallet && !_renewingLease && !state.registering;
  } else {
    note = i18("lease.tooEarly", "The +1 fidelity for this renewal is available from about {c} (in {t}). Your fidelity is safe until the lease expires.",
      { c: _fmtClock(earnsIn), t: humanizeSeconds(earnsIn) });
    enabled = false;
  }
  $("leaseNote").textContent = note;
  btn.disabled = !enabled;
  btn.style.display = enabled ? "" : "none";     // a disabled full-width accent button is noise; the note says when
  show("leaseWrap", true);
}
async function renewLeaseManually() {
  if (!state.wallet || _renewingLease || state.registering) return;
  state.tapArmed = true;                        // the user pressed Renew: one attestation prompt may follow
  const btn = $("btnRenewLease");
  if (btn) btn.disabled = true;
  try {
    const [acc, ms] = await Promise.all([getAccount(state.wallet.address), getMiningStatus(state.wallet.address)]);
    const regEpoch = (acc && typeof acc.reg_epoch === "number") ? acc.reg_epoch : -1;
    const epochNow = (ms && typeof ms.epoch === "number") ? ms.epoch : null;
    if (regEpoch < 0 || epochNow == null) return;
    if ((epochNow - regEpoch) < FIDELITY_MIN_GAP_EPOCHS) {          // re-check against the chain, not the panel
      log("info", i18("log.leaseTooEarly", "Not yet — the +1 for this renewal is available from the time shown in the panel. Your fidelity is safe until the lease expires."));
      return;
    }
    if (_renewSubmitted && regEpoch <= _renewSubmitted.atEpoch && state.latest != null && state.latest <= _renewSubmitted.targetBlock) return;
    // A failed press also quiets the AUTOMATIC path: whatever stopped it here (a cancelled prompt,
    // hardware that cannot answer) will stop it again a few seconds later, and the owner should not be
    // handed the same failing ceremony on a timer because they tried once by hand. The button itself
    // stays live — a deliberate press is never rate-limited.
    _renewFailedAt = (await broadcastLeaseRenewal(regEpoch)) ? 0 : Date.now();
    refreshDashboard().catch(() => {});
  } catch (e) { log("err", i18("log.leaseError", "Lease renewal error: {m}", { m: e.message })); }
  finally { refreshDashboard().catch(() => {}); }
}

async function maybeRegister() {
  if (state.registering) return;                 // a PoW/submit is already in flight
  // If we already broadcast a registration that can still land, just keep waiting for it.
  if (state.regSubmitted) {
    if (state.latest != null && state.latest > state.regSubmitted.targetBlock) {
      log("err", i18("log.regExpired", "Registration tx expired before inclusion — re-registering automatically."));
      state.regSubmitted = null;                 // fall through and broadcast a fresh one
    } else {
      // HOW FAR IS "FAR"? The tx was built as tip + REG_TARGET_MARGIN (a fixed 30 since gen 25), so the remaining
      // distance can never legitimately exceed POSW_TARGET_MARGIN. A larger number does not mean a long wait — it means
      // OUR view of the tip is wrong, which happens whenever the relay is still syncing and reports a low
      // tip. The old guard was `state.latest != null`, and `0 != null` is TRUE, so a relay at height 0
      // turned "blocks to go" into the absolute target height: a user was shown "25913 blocks to register"
      // and reasonably concluded it was broken. Show a number only when it is credible, and say plainly
      // that we are waiting on the relay when it is not.
      const tipKnown = typeof state.latest === "number" && state.latest > 0;
      const rawAway = tipKnown ? state.regSubmitted.targetBlock - state.latest : null;
      const away = (rawAway != null && rawAway >= 0 && rawAway <= POSW_TARGET_MARGIN) ? rawAway : null;
      const tgt = state.regSubmitted.targetBlock;
      showRegProgress(i18("reg.pending", "Registration in progress — waiting for it to be included in a block…"),
        away != null ? i18("reg.untilTarget", "~{n} block(s) to go — target block {b}", {n: away, b: tgt})
                     : i18("reg.targetOnly", "target block {b} — syncing with the relay…", {b: tgt}));
      setRegBanner(i18("reg.waiting", "Waiting for on-chain confirmation — this can take a few blocks") +
        (away != null ? " " + escapeHtml(i18("reg.toGo", "(~{n} to go, target block {b})", {n: away, b: tgt}))
                      : "") +
        "…" + REASSURE);
      return;                                     // still pending; let the poll loop keep checking
    }
  }
  // GEN 25: A REGISTRATION IS A TAP, AND A TAP IS NEVER SILENT. The poll loop reaches here on its own (first
  // registration, an expired lease, a presence mismatch); firing navigator.credentials.create() without a user
  // gesture yields nothing on most platforms and produced the misleading "could not attest itself" line. Only a
  // Start/Renew press arms ONE prompt; otherwise say what is needed and wait for the press.
  // ATTEST FROM ANOTHER DEVICE (Linux, Mac, iPhone…): a phone / TPM PC / hardware wallet attests THIS address on its own
  // wallet (the "Attest another wallet or node" card) and drops the statement on the relay; this wallet picks it up,
  // wraps it in its own signed register tx and submits — no prompt here, the OTHER device is the one bound.
  // A PROOF LEFT FOR THIS ADDRESS IS COLLECTED WHATEVER MODE THE WALLET IS IN. This used to require
  // state.attestVia === "remote", i.e. the owner had to have already chosen "another device" from a menu
  // before the wallet would even look. A TPM owner who ran the enrolment helper had no reason to know
  // that: the helper leaves a finished proof addressed to THEIR wallet, and the wallet sat next to it
  // asking them to attest on a second physical machine. Driving the real UI is what found this — every
  // option under "attest another way" was clicked and not one issued a pickup request.
  //
  // Collecting is safe in any mode because the proof is not a credential: consensus re-verifies the
  // certify against the on-chain enrolment record, and the register is still signed by this wallet and
  // nobody else. The worst a junk drop can do is produce a register that validation refuses.
  if (!state.pendingRegisterTx && !state.regSubmitted) {
    try {
      const r = await fetch(relayBase() + "/node_attest_pickup?sender=" + encodeURIComponent(state.wallet.address), { cache: "no-store" });
      const d = await r.json();
      const tipNow = Number(d.tip || state.latest || 0);
      const cands = Array.isArray(d.drops) ? d.drops : (d.drop ? [d.drop] : []);
      // TRY EVERY LIVE CANDIDATE, NEWEST FIRST — not just the newest. Anyone may drop a statement for any
      // address, so one junk drop parked on top used to block every attempt: a stray test statement did
      // exactly that here, and the owner's registration failed with "no such enrolment" on a made-up id
      // while their real proof sat underneath it.
      const live = cands.filter((b) => b && b.device && Number(b.max_block) > tipNow + 2);
      live.reverse();
      const fresh = live[0];
      if (fresh) {
        state.pendingDrops = live.slice(1);
        // RECORD WHAT VOUCHED, AND ITS HANDLE. The relay cannot tell us: `devkey` is stamped on the
        // account only for PERMANENT classes (Ledger, Trezor), so a leased class — a TPM, an endorsement
        // key, an Android phone — leaves /get_account reporting cls: null, and the wallet had nothing to
        // name. It does have the device here, at the moment it builds the registration, which is the one
        // place the two are known together. The handle is the same value consensus binds on
        // (ops/device_attest.device_binding_key): "ek:" + the endorsement identity for a chip enrolment.
        writeDeviceStatus({ ...(readDeviceStatus() || {}), ok: true, reason: "ok" });
        const tx = await buildRegisterTx(state.wallet, Number(fresh.max_block), null, nowSeconds(), fresh.device);
        state.pendingRegisterTx = { tx, targetBlock: Number(fresh.max_block) };
        log("ok", i18("remote.got", "A statement from another device arrived — submitting the registration."));
      } else if (state.attestVia === "remote") {
        // ONLY NARRATE THE WAIT IN REMOTE MODE. The pickup above now runs in every mode, but this branch
        // parks the UI on "waiting for another device" and hides the proving panel — correct for someone
        // who chose that route, wrong for everyone else, who would be told to go and find a second
        // machine they never asked about.
        // OFFER THE TPM HELPER RIGHT HERE. A PC whose Windows Hello cannot attest (no AIK certificate —
        // Microsoft's CA returns 404 for that chip, or the PIN was created offline) has no WebAuthn route
        // at all, and the only way through is the enrolment helper. It used to be reachable solely by
        // knowing a query string, which meant it reached exactly the people who had already been told it
        // by hand. The address is baked into the filename the download sends, so nothing is pasted.
        const _dlBase = enrolBase() + "/download_enrol?address=" + encodeURIComponent(state.wallet.address);
        const _help = '<div class="mt">'
          + escapeHtml(i18("remote.tpmOffer", "Or use this PC's security chip: if Windows Hello will not attest here, the enrolment helper proves the TPM directly and leaves the proof for this wallet to confirm.")) + ' '
          + '<a href="' + escapeHtml(_dlBase) + '" rel="noopener">' + escapeHtml(i18("remote.dlWin", "Download for Windows")) + '</a>'
          + ' · <a href="' + escapeHtml(_dlBase + "&os=linux") + '" rel="noopener">' + escapeHtml(i18("remote.dlLinux", "Download for Linux")) + '</a>'
          + ' · <a href="' + escapeHtml(enrolBase() + "/static/nado-tpm-enrol.sha256") + '" rel="noopener">' + escapeHtml(i18("remote.dlHash", "checksums")) + '</a>'
          + '</div>';
        setRegBanner(i18("remote.switchBack", "To go back to attesting on this device instead, open \"Attest another way\" below and pick \"This device\". ") +
          i18("remote.waiting", "Waiting for another device to vouch: on that device's wallet open Collecting → \"Attest another wallet or node\", paste this address and confirm there: {a}", { a: state.wallet.address }) + _help, "warn", "remote");
        clearRegProgress();
        setStartBtnWaitingReg();
        if ($("mineState")) $("mineState").textContent = (state.lastMs && state.lastMs.bonded_producing)
          ? i18("mine.savingsPlus", "Your savings are collecting — register this device to add the free lane and the dividend")
          : i18("mine.waitingOther2", "Almost there — your other device is confirming this one");
        return;
      }
    } catch (e) { /* relay blip: next tick */ }
  }
  const permLive = await bindIsPermanent();            // bound for life: no prompt exists to arm, renew straight away
  if (!state.tapArmed && !state.pendingRegisterTx && !permLive) {   // a kept (already attested) tx needs no new tap
    setRegBanner((state.lastMs && state.lastMs.bonded_producing)
      ? i18("reg.tapNeededSavings", "Your savings are collecting already. To add the free lane and the dividend, register a real device: press Start collecting and confirm the prompt.")
      : i18("reg.tapNeeded2", "Your identity needs a registration: press Start collecting and confirm the device prompt."), "warn", "tap");
    clearRegProgress();
    haltForRegister();                           // the loop stops; the Register button is the only thing that opens a prompt
    return;
  }
 
  // tapArmed is consumed inside attestDevice(), when a prompt actually opens — not here (a transient error before the
  // prompt used to eat the tap and leave "Registering…" with a "press Register" banner)
  state.registering = true;
  let accepted = false, failed = null;
  try {
    accepted = await submitRegistration();
  } catch (e) {
    // A momentarily-unreachable relay (node restart/crash-restart, a proxy 502) is NOT a registration
    // failure — the poll loop retries every ~second. Show a soft "reconnecting" banner and bail WITHOUT
    // logging an error or tearing down mining, so a 5 s node bounce never scares the user.
    if (isTransient(e)) {                          // finally{} below clears state.registering
      setConn(false);
      setRegBanner(i18("reg.reconnecting", "Relay momentarily unreachable — reconnecting…"), "warn", "unreachable");
      return;
    }
    if (e.message !== "cancelled") { log("err", i18("reg.error", "Registration error: {e}", { e: e.message })); failed = e.message; }
  } finally {
    state.registering = false;
  }
  if (!state.mining) return;                      // user stopped/cancelled while we were working
  if (failed || !accepted) {
    // A rejection/error is often STALE: a re-register gets refused as a duplicate precisely because
    // the earlier tx just landed (or presence is already established). Ask the chain before scaring
    // the user — if we're in fact registered, keep the loop alive and let pollOnce confirm quietly.
    // PRESENCE, not the account flag: registered stays 1 after an eviction, and a Mac whose attestation had just failed
    // was left "mining" with a Stop button because of it (operator 2026-09-09: "there is no mining going on without
    // the attestation").
    try {
      const ms2 = await getMiningStatus(state.wallet.address);
      if (ms2 && ms2.registered_present === true) { clearRegProgress(); return; }
    } catch (e) { /* fall through to the real failure path */ }
    // THE DEVICE ITSELF FAILED (no attestation chain, unsupported browser, prompt refused): retrying would only re-prompt.
    // Stop the loop, put the one button back to Start, and let the status say what is true (savings mine on chain if
    // bonded; nothing else does).
    let devFailed = false; try { const st = readDeviceStatus(); devFailed = !!(st && st.ok === false); } catch (e) {}
    if (devFailed) { haltForRegister(); setStartBtnIdle(); return; }
    failStart(failed || "the relay rejected the registration"); // genuine failure → retry, no spam
  }
}

// Keep a prominent "registration in progress" indicator on screen (the powWrap widget with its
// indeterminate bar) for the WHOLE pending period — PoW, submit, and the wait for on-chain inclusion —
// so the user always sees that something is happening, not just a tiny "Registering…" stat. The Cancel
// button only aborts the PoW, so hide it once PoW is done (the user stops the wait via "Stop mining").
// THE PROGRESS WIDGET IS ONE PIECE OF STATE, RENDERED ONCE — not a visibility flag toggled from nine
// places. It was shown by three call sites and hidden by six, each re-evaluated on a ~1 s poll, with its
// label and stats written separately from the show/hide. Any disagreement between those decisions is
// visible as exactly what was reported: an empty panel with a turning circle, a section that vanishes
// and comes back, content that appears and then does not.
//
// Now: `state.regProgress` is either null or {label, stats}, one function renders it, and the widget is
// NEVER visible without a label. An empty spinner is not a state this can reach.
function setRegProgress(label, stats) {
  if (!label) { state.regProgress = null; }
  else { state.regProgress = { label, stats: stats == null ? (state.regProgress && state.regProgress.stats) || "" : stats }; }
  renderRegProgress();
}

function clearRegProgress() { setRegProgress(null); }

function renderRegProgress() {
  const p = state.regProgress;
  const el = $("powWrap");
  if (!el) return;
  if (!p || !p.label) { show("powWrap", false); return; }
  $("powLabel").textContent = p.label;
  $("powStats").textContent = p.stats || "";
  show("powWrap", true);
  if ($("btnCancelPow")) show("btnCancelPow", true);
  if (state.mining) $("mineState").textContent = i18("mine.registering", "Registering…");
}

// Kept as the name the flows already call. The Cancel button and the "Registering…" status live in
// renderRegProgress now, so they cannot be set while the widget itself is hidden.
function showRegProgress(label, stats) { setRegProgress(label, stats); }

// Solve the one-time registration PoW and broadcast the register tx. Records state.regSubmitted on
// acceptance. Does NOT wait for on-chain confirmation (the poll loop owns that). Returns true if the
// tx was accepted into the mempool, false if the relay rejected it.
async function submitRegistration() {
  // need latest block for max_block — and if the relay is slow right now, the tip the poll loop read a moment ago is
  // good enough for a target REG_TARGET_MARGIN blocks out (a stale target only costs a "window passed" retry, never a tap)
  let latest = await getLatestBlock();
  if ((!latest || typeof latest.block_number !== "number") && typeof state.latest === "number" && state.latest > 0
      && state.latestAt && Date.now() - state.latestAt < 90000) {
    latest = { block_number: state.latest };
    log("warn", i18("reg.tipFallback", "The relay is slow — using the last known tip ({n}) for this registration.", { n: state.latest }));
  }
  if (!latest || typeof latest.block_number !== "number") throw new RelayUnreachable("relay /get_latest_block unavailable");
  state.latest = latest.block_number; state.latestAt = Date.now();
  // gen 25: the registration proof is the device attestation (one tap) — no sequential work, no difficulty
  // lookup. `register` lands EXACTLY at max_block, so the margin is just propagation headroom.
  const diff = { reqT: 0, mult: 1, entryMult: 1, recent: 0 };
  // A SIGNED, ATTESTED REGISTRATION IS KEPT UNTIL IT LANDS OR EXPIRES. If the relay dropped the submission (a
  // restart, a body cap, a proxy hiccup), the tx built around the tap is resubmitted on the next pass — the user
  // is never asked for a second tap for the same lease (2026-09-07: a TPM user got "reconnecting…" then "needs a
  // tap" with the button stuck on "Registering…").
  const pend = state.pendingRegisterTx;
  if (pend && latest.block_number < pend.targetBlock) {
    setStartBtnBusy(i18("mine.registering", "Registering…"));
    setRegBanner(i18("reg.resubmitting", "Resubmitting the attested registration…") + REASSURE);
    return await submitRegisterTx(pend.tx, pend.targetBlock);
  }
  if (pend) {
    // the kept tx can no longer land: drop it and go back through the Register gate — never straight into a
    // new device prompt from the poll loop (review 2026-09-07)
    state.pendingRegisterTx = null;
    if (!state.tapArmed) { haltForRegister(); return false; }
  }
  state.pendingRegisterTx = null;
  const targetBlock = latest.block_number + REG_TARGET_MARGIN;
  const etaSec = 5;
  setStartBtnBusy(i18("mine.registering", "Registering…"));
  const busyNote = "";
  const entryNote = "";
  const permNow = !!(state.devbind && state.devbind.mode === "perm" && state.devbind.live);
  const attestingMsg = permNow ? i18("bind.renewing", "Renewing — bound for life to a {d}, no prompt needed.", { d: bindDeviceName(state.devbind.cls) })
                               : i18("reg.attesting", "Proving this is a real device — confirm the prompt on your device.");
  setRegBanner(attestingMsg + busyNote + entryNote + REASSURE);
  // gen 25: no proof is computed, so no "about N seconds" estimate — the only wait is the device prompt.
  showRegProgress(attestingMsg, "");
  let tx;
  const t0 = Date.now();
  try {
    // gen 25: nothing is computed, so no "{done}/{total} · ~Ns left" — the only wait is the device prompt.
    tx = await computeRegisterTx(targetBlock, null, diff.reqT);
  } finally {
    clearRegProgress();
  }
  const proveMs = Date.now() - t0;                    // gen 25: the "proof" is the tap; attestDevice() already logged it
  // DID THE PROOF OUTLIVE ITS OWN WINDOW? `register` is EXACT-LANDING at max_block, and max_block is
  // pinned to tip+POSW_TARGET_MARGIN at the START of proving — the anchor (max_block-POSW_ANCHOR_OFFSET)
  // has to already exist, so the budget is hard-capped at POSW_TARGET_MARGIN blocks no matter how much
  // work the difficulty demands. A device slower than that finishes a perfectly VALID proof for a block
  // the chain has already passed, and the submit comes back as a flat rejection — which is what users
  // reported as "the relay rejected the registration", with nothing on screen connecting it to speed.
  // Say it plainly instead, with the device's measured rate, and let the retry aim at a fresh tip.
  try {
    const now = await getLatestBlock();
    if (now && typeof now.block_number === "number") {
      state.latest = now.block_number; state.latestAt = Date.now();
      if (now.block_number >= targetBlock) {
        // gen 25: no hashing, no rate — the tap simply took longer than the window (or the relay's tip jumped).
        log("warn", i18("log.regWindowPassed",
          "The device prompt took {s}s and the chain passed the target block — retrying with a fresh one.",
          { s: (proveMs / 1000).toFixed(0) }));
        return false;
      }
    }
  } catch (e) { /* tip unreadable — just submit and let the relay answer */ }
  return await submitRegisterTx(tx, targetBlock);
}

// Submit an already built + attested register tx and interpret the relay's answer. Split out of submitRegistration
// so a KEPT tx (state.pendingRegisterTx, after a transient relay failure) is resubmitted through the same path.
async function submitRegisterTx(tx, targetBlock) {
  setRegBanner(i18("reg.submitting", "Submitting registration to the network…") + REASSURE);
  log("info", `Submitting register tx ${tx.txid.slice(0, 16)}… (max_block ${targetBlock}) via ${relayBase()}.`);
  if (!state.mining) return false;                // Stop was pressed while the device prompt was open: do not submit
  let res;
  try {
    res = await submitTransaction(tx);
  } catch (e) {
    if (isTransient(e)) {
      state.pendingRegisterTx = { tx, targetBlock };
      log("warn", i18("reg.submitKept", "The relay did not take the submission ({e}) — the attested registration is kept and resubmitted on reconnect.", { e: e.message }));
    }
    throw e;
  }
  // an HTTP 5xx / 429 / 0 from the relay or proxy is NOT a rejection of the tx (review 2026-09-07): keep it too
  if (!res.ok && (!res.status || res.status >= 500 || res.status === 429)) {
    state.pendingRegisterTx = { tx, targetBlock };
    log("warn", i18("reg.submitKept", "The relay did not take the submission ({e}) — the attested registration is kept and resubmitted on reconnect.", { e: "HTTP " + (res.status || 0) }));
    throw new RelayUnreachable("relay HTTP " + (res.status || 0));
  }
  state.pendingRegisterTx = null;
  const m = res.data && (res.data.message || JSON.stringify(res.data));
  if (!(res.data && res.data.result)) {
    // ALREADY REGISTERED this epoch is SUCCESS, not failure. The one-per-epoch guard rejects a duplicate
    // recert ("sender already recerted this epoch") — which can only happen because the presence lease is
    // ALREADY active (e.g. the node auto-registered this address, or a prior start this epoch). Proceed to
    // mine instead of aborting; re-registering only renews the lease, which isn't needed again this epoch.
    if (/already recerted|one register per epoch|already registered/i.test(m || "")) {
      log("ok", i18("log.alreadyRegistered", "Already registered this epoch — presence lease active, collecting."));
      return true;
    }
    // surface the relay's exact reason (e.g. "Empty account") so the user isn't blind.
    log("err", i18("log.regRejected", "Register rejected by relay: {m}", {m}));
    healSignatureRenewal(tx, m);            // the next attempt then attests with a full statement
    // THE DEVICE LINE MUST NOT KEEP SAYING "attested ✓" AFTER THE CHAIN REFUSED THE STATEMENT (2026-09-10). attestDevice()
    // sets ok:true as soon as the pre-flight parses, so a statement the NODE rejects (its rule set is the one that
    // decides, and it is stricter than the probe) left the Mining page claiming success while the log said otherwise —
    // and deviceGuide() never ran, so the owner got no steps at all. Carry the relay's own reason into the verdict.
    if (/attestation|device|aaguid|tpm|authenticator/i.test(m || "")) {
      let prev = null; try { prev = readDeviceStatus(); } catch (e) {}
      setDeviceStatus({ ...(prev || {}), ok: false, reason: String(m || "").slice(0, 300) });
    }
    if (/empty account/i.test(m || "")) {
      log("err", "This relay only accepts transactions from accounts that already exist on chain. " +
        "A brand-new address may need the relay operator to seed/allow it (node-side behavior).");
    }
    return false;
  }
  acceptedRegisterTx(tx);
  state.regSubmitted = { targetBlock, txid: tx.txid };
  log("ok", i18("log.regAccepted", "Register tx accepted into mempool: {m}", {m}));
  // Registration only takes effect once the tx is INCORPORATED into a block. We DON'T block here —
  // the poll loop watches for it and starts heartbeating automatically. No second click needed. Keep
  // the in-progress widget visible (the poll loop refreshes its "blocks remaining" each tick).
  log("info", i18("log.regWaiting", "Waiting for the registration to be included in a block — collecting will start automatically then."));
  showRegProgress(i18("reg.submitted", "Registration submitted — waiting for it to be included in a block…"),
    `target block ${targetBlock}`);
  setRegBanner(i18("reg.waiting", "Waiting for on-chain confirmation — this can take a few blocks") + " (" +
    escapeHtml(String(targetBlock)) + ")…" + REASSURE);
  return true;
}

function nowSeconds() { return Math.floor(Date.now() / 1000); }


const HIDDEN_POLL_EVERY = 5;   // a background tab polls every Nth tick: ~100 wallets × 6 calls per 8 s was the relay's whole load
let _hiddenTicks = 0;
async function pollOnce() {
  if (document.visibilityState === "hidden" && !state.mining) {
    if (++_hiddenTicks % HIDDEN_POLL_EVERY) return;    // nobody is looking; a miner keeps its lease cadence
  } else { _hiddenTicks = 0; }
  if (!netAdopted) refreshNetIdentity().catch(() => {});   // boot fetch lost to a blip: keep trying until adopted
  relayMaintain().catch(() => {});                          // pool refresh (time-gated) + drift back home
  if (state.wallet) { try { await fetchWalletView(state.wallet.address); } catch (e) { /* getters fall back */ } }
  autoVoteTick().catch(() => {});                           // (every tab, once a minute — see autoVoteTick)
  try {
    const latest = await getLatestBlock();
    if (latest && typeof latest.block_number === "number") {
      state.latest = latest.block_number; state.latestAt = Date.now();
      setConn(true, latest.block_number);
      // A relay that answers but does not ADVANCE is still down for our purposes — see relayNoteHeight.
      relayNoteHeight(latest.block_number);
      outboxTick(latest.block_number).catch(() => {});
    } else {
      setConn(false);                 // null = relay momentarily unreachable (getLatestBlock ate the blip)
    }
  } catch (e) { setConn(false); }

  // refresh dashboard
  try { await refreshDashboard(); } catch (e) { /* non-fatal */ }
  // FUNDED INVITES: claim a pending invite once this identity is a present device identity, and keep "Your invites"
  // current. Not awaited and not inside the mining branch below: that branch returns early while a registration is
  // landing, and an identity that registered elsewhere (another tab, a phone) must still receive its gift.
  inviteFromRef().catch(() => {});                // a link's gift (claimed by maybeInviteClaim once it is pending)
  maybeInviteClaim().catch(() => {});
  inviteTick().catch(() => {});
  earnTick().catch(() => {});

  if (state.mining) {
    // NOTHING IN FLIGHT MEANS NOTHING ON SCREEN. Every path that raises the progress widget can die
    // without lowering it — an exception, a relay blip, a cancelled tap, a reload — and the widget then
    // outlives the work it described. This is the invariant that makes the panel self-healing rather
    // than something that has to be cleared correctly from nine places: if no registration is actually
    // pending, the widget is not shown, whatever anyone forgot.
    if (state.regProgress && !state.registering && !state.regSubmitted && !state.pendingRegisterTx) {
      clearRegProgress();
    }
    // Presence IS the PoSW lease — there is no separate heartbeat. Registration/renewal is fully AUTOMATIC
    // + self-healing: if we're not eligible (no recert, or the lease has lapsed), (re)register in the
    // background and wait. One ~1 s PoSW = a full lease of eligibility, locked phone or not. One click.
    let acc = null;
    try { acc = await getAccount(state.wallet.address); } catch (e) { /* relay hiccup */ }
    const epochNow = state.latest != null ? Math.floor((state.latest + 8) / EPOCH_LENGTH) : null;
    const regEpoch = (acc && typeof acc.reg_epoch === "number") ? acc.reg_epoch : -1;
    // OPEN-lane eligibility = a PoSW recert within POSW_LEASE_EPOCHS (the recert is the single presence signal).
    const leaseValid = epochNow != null && regEpoch >= 0 && (epochNow - regEpoch) < leaseEpochsOf(acc);
    // AUTHORITATIVE presence: the node's open-registry membership (mining_status.registered_present) is ground
    // truth. If the node says we're NOT present — even when the local reg_epoch heuristic thinks the lease is
    // fine — we (re)register. Otherwise a state/index skew or a dropped registration tx leaves us stuck
    // "absent" forever (the local heuristic never triggers a retry). Fall back to the heuristic only when the
    // node's status isn't available yet, so a relay hiccup doesn't cause spurious re-registration.
    const msKnown = state.lastMs && typeof state.lastMs.registered_present === "boolean";
    if (!msKnown) {
      // NEVER announce "Mining" on the local guess alone. The local lease arithmetic cannot see an eviction (a device
      // that moved on), a refused statement or a relay that dropped the lease — the node's registered_present is the
      // only truth, and until it has answered the honest state is "starting" (2026-09-08: an evicted wallet showed
      // "Mining" next to "Your identity needs a registration").
      return;
    }
    const present = state.lastMs.registered_present;
    if (!acc || acc.registered !== 1 || !leaseValid || !present) {
      await maybeRegister();          // first registration, an expired lease, OR a node-vs-local presence mismatch
      return;                         // wait for the recert to land
    }
    // eligible: quietly renew the lease (a fresh ~1 s PoSW) once ~80% spent, so the identity never lapses.
    maybeRenewLease(acc).catch(() => {});
    const wasStarting = state.starting || $("btnMine").disabled; // were we still in the setup phase?
    // NOTHING IS IN PROGRESS ONCE WE ARE PRESENT. The progress widget was hidden only when
    // state.regSubmitted happened to be set, so every route that reaches this point another way — a
    // proof collected from another device or the TPM helper, a registration that landed while the tab
    // was in the background, a reload mid-flight — left the indeterminate bar spinning above an empty
    // panel for as long as the page stayed open. Hiding it is unconditional now: we are registered,
    // present, and the relay has just said so.
    clearRegProgress();
    const justLanded = !!(state.regSubmitted || state.pendingRegisterTx);
    if (state.regSubmitted) { state.regSubmitted = null; log("ok", i18("log.regConfirmed", "Registration confirmed on chain ✓")); }
    if (state.pendingRegisterTx) state.pendingRegisterTx = null;
    markMiningActive();                       // flip the button to the working Stop/Mining toggle
    // We are registered, present and the relay just answered — so any problem banner is now describing a
    // condition that has healed. Retract it. Only `wasStarting` used to touch the banner here, which is
    // why these went stale: a blip during STEADY mining, or a failStart that self-healed back into
    // mining, both land here with wasStarting false and nothing ever cleared the warning. Retracting is
    // safe to do every poll — it is a no-op unless that exact banner is still the one on screen, and if
    // the problem recurs the next poll puts it straight back.
    clearRegBanner("unreachable");
    clearRegBanner("failed");
    // NO BANNER FOR THIS. The Status cartouche already says Mining, permanently, with a pulse for as long
    // as it is true — so announcing the same fact a second time in a floating panel meant one story told
    // in two places, and the panel then had to be taken away again. A box that appears and disappears is
    // worse than no box: it teaches the reader that what it says is provisional. State that is true
    // continuously belongs in a fixed element, not in something that arrives and leaves.
    if (wasStarting || justLanded) log("ok", i18("reg.confirmed", "Registered ✓ — collecting now."));
    // AUTO-BOND: compound a % of new mining rewards into bonded stake (once/epoch). `acc` is fresh here.
    try { await maybeAutoBond(acc, null); } catch (e) { /* best-effort; never break the loop */ }
  }

  // RANDAO duty — runs whether or not the open-lane miner is on: bonded stake earns NOTHING in an
  // epoch it didn't reveal for (mandatory RANDAO), so any unlocked wallet holding >= B_MIN bonded
  // participates while the tab is open. No-op for everyone else (one cheap /get_account check).
  try { await maybeRandao(); } catch (e) { /* best-effort */ }
  // TPM CHALLENGER DUTY — the same population as the epoch duty (an unlocked wallet holding >= B_MIN bonded): a
  // bonded wallet can be DRAWN to challenge a stranger's TPM enrolment, and an enrolment whose drawn challenger
  // never answers expires unproven. One /tpm_duty fetch per poll; a no-op for everyone else.
  try { await maybeTpmChallenge(); } catch (e) { /* best-effort */ }
}

function startPollLoop() {
  stopPollLoop();
  const periodMs = Math.max(8000, Math.min(state.blockTime, 60) * 1000);
  state.pollTimer = setInterval(pollOnce, periodMs);
  if (!state._buildTimer) { checkBuild().catch(() => {}); state._buildTimer = setInterval(() => { checkBuild().catch(() => {}); }, BUILD_CHECK_MS); }
  // seamless shielded withdrawals: quietly sweep any settled unshield into the balance in the background
  if (!state.claimTimer) state.claimTimer = setInterval(() => {
    if (state.wallet && !state.locked && loadNotes().length) claimUnshields(true).catch(() => {});
  }, 45000);
}
function stopPollLoop() { if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; } }

// --- keep mining alive when the phone screen would otherwise lock ---------------------------------
// A backgrounded / locked mobile tab has its timers throttled or fully suspended, which silently
// stalls mining. The Screen Wake Lock keeps the screen ON while mining, so the phone does not
// auto-dim/auto-lock and the loop keeps running. (Honest limit: a hardware power-button lock still
// suspends any web page — no web page can mine with the screen fully off; this covers the common
// case of setting the phone down, and the visibilitychange handler makes mining resume INSTANTLY the
// moment the tab is foregrounded again, even if it was suspended.)
async function acquireWakeLock() {
  try {
    if (!("wakeLock" in navigator) || !state.mining || state.wakeLock) return;
    state.wakeLock = await navigator.wakeLock.request("screen");
    // the browser auto-releases the lock whenever the page is hidden; drop our handle so we re-request
    state.wakeLock.addEventListener("release", () => { state.wakeLock = null; });
    log("info", i18("log.wakeLock", "Screen kept awake so collecting continues while the phone is idle."));
  } catch (e) { /* unsupported / denied — mining still runs while the tab is foregrounded */ }
}
async function releaseWakeLock() {
  const wl = state.wakeLock; state.wakeLock = null;
  try { if (wl) await wl.release(); } catch { /* already released */ }
}

// When the tab returns to the foreground (phone unlocked, app switched back), timers may have been
// throttled/suspended while hidden. Re-acquire the wake lock, restart the (possibly stalled) poll
// interval, and poll immediately so mining resumes at once instead of waiting out a dead interval.
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !state.mining) return;
    startPollLoop();
    pollOnce().catch(() => {});
  });
}

// MOBILE TOOLTIPS: native title="" tooltips only appear on desktop HOVER. Touch devices have no hover, so
// the ⓘ info buttons did nothing on a phone. This shows the (already-localized) title text in a small
// popover on TAP, and hides it on the next tap/scroll. Desktop hover still works as before.
if (typeof document !== "undefined") {
  let _tipEl = null;
  const _mkTip = () => {
    if (_tipEl) return _tipEl;
    _tipEl = document.createElement("div");
    _tipEl.className = "taptip";
    _tipEl.setAttribute("role", "tooltip");
    _tipEl.style.cssText = "position:fixed;z-index:10000;max-width:min(320px,92vw);padding:10px 12px;" +
      "background:#0e141b;color:#e6edf3;border:1px solid #2a3746;border-radius:10px;font-size:13px;" +
      "line-height:1.45;box-shadow:0 8px 28px rgba(0,0,0,.55);display:none;pointer-events:none";
    document.body.appendChild(_tipEl);
    return _tipEl;
  };
  const _hideTip = () => { if (_tipEl) _tipEl.style.display = "none"; };
  document.addEventListener("click", (e) => {
    // Only intercept genuine info affordances (an ⓘ hint, or anything carrying a localized title).
    const trigger = e.target.closest(".hint, [data-i18n-title], [title]");
    const host = trigger && (trigger.hasAttribute("title") ? trigger : trigger.closest("[title]"));
    const text = host && host.getAttribute("title");
    if (!text) { _hideTip(); return; }
    // don't hijack real controls (links/buttons/inputs) that merely happen to have a title
    const tag = (trigger.tagName || "").toLowerCase();
    if (["a", "button", "input", "select", "textarea", "label"].includes(tag) && !trigger.matches(".hint, [data-i18n-title]")) return;
    if (_tipEl && _tipEl.style.display === "block" && _tipEl.textContent === text) { _hideTip(); return; } // toggle off
    const t = _mkTip();
    t.textContent = text;
    t.style.display = "block";
    const r = t.getBoundingClientRect();
    const rect = trigger.getBoundingClientRect();
    let left = Math.min(Math.max(8, rect.left + rect.width / 2 - r.width / 2), window.innerWidth - r.width - 8);
    let top = rect.bottom + 8;
    if (top + r.height > window.innerHeight - 8) top = Math.max(8, rect.top - r.height - 8);
    t.style.left = left + "px"; t.style.top = top + "px";
    e.preventDefault();
  }, true);
  window.addEventListener("scroll", _hideTip, true);
  window.addEventListener("resize", _hideTip);
}

// Single click does EVERYTHING: enter the active mining state immediately, then let the background poll
// loop register (if needed), wait for on-chain confirmation, and heartbeat each epoch — automatically.
// The user never has to click again after the registration tx lands.
async function startMining() {
  if (!state.wallet) return;
  if (state.starting || state.mining) return;   // idempotency guard: a start is already in flight
  // below SIG_EVERYWHERE_HEIGHT a validator identity signs blocks and attestations with ML-DSA-44 only; from it, any scheme
  if (ml44Only(state.wallet, i18("sig.whatMining", "Mining"))) return;
  // gen 25: Start does NOT arm an attestation prompt — only the explicit Register / Renew / hardware buttons do
  // (user 2026-09-07: "the attestation window should only pop up after one clicks register").
  state.mining = true;
  try { localStorage.setItem(LS_MINING, "1"); } catch (e) {}   // remember intent so a refresh auto-resumes
  state.starting = true;                          // button stays DISABLED until mining is live or fails
  state.autoBondBaseline = null; state.autoBondPending = null;   // only earnings AFTER this start auto-bond
  state.lastAutoBondEpoch = null;
  setStartBtnBusy(i18("mine.starting", "Starting…"));                   // disabled spinner button — can't be re-clicked
  setRegBanner(i18("reg.startup", "Starting up — checking your registration with the relay…") + REASSURE);
  $("mineState").textContent = i18("mine.starting", "Starting…");
  log("ok", i18("log.miningStarted", "Collecting loop started — the relay confirms your registration first; blocks are collected only after that."));
  startPollLoop();
  // No screen wake lock (2026-09-08): nothing in this page hashes any more — the presence lease lives on chain, savings
  // need no page at all, and a renewal only needs the wallet open at that moment. Holding the screen on drained phones
  // for nothing and the log line claimed mining depended on it.
  // kick off the first cycle immediately (registration / heartbeat / refresh) without blocking the UI
  pollOnce().catch((e) => { if (isTransient(e)) { setConn(false); return; } log("err", i18("log.miningLoopError", "Collecting loop error: {m}", {m: e.message})); });
}

function stopMining() {
  state.mining = false;
  renderMiningIndicator();
  state.tapArmed = false;
 
  try { localStorage.removeItem(LS_MINING); } catch (e) {}   // explicit stop -> don't auto-resume on refresh
  clearTimeout(_failRecheckTimer);                           // an explicit stop must not self-heal back to mining
  state.starting = false;
  if (state.powJob) state.powJob.cancelled = true;   // abort an in-progress registration PoW
  state.registering = false;
  state.autoBondBaseline = null; state.autoBondPending = null;   // re-arm auto-bond baseline for the next start
  stopPollLoop();
  releaseWakeLock();                                   // let the screen sleep again once mining stops
  clearRegProgress();
  // "Registered ✓ — mining now" must not outlive the mining. It persists while true, so stopping is one
  // of the things that makes it untrue.
  clearRegBanner("confirmed");
  show("regBanner", false);
  setStartBtnIdle();
  $("mineState").textContent = i18("mine.idle", "Idle");
  log("info", i18("log.miningStopped", "Collecting stopped."));
}

/* ----------------------------------------------------------------------------------------------
 * Dashboard rendering
 * -------------------------------------------------------------------------------------------- */
/* ------------------------------------------------------------------------------------------------
 * A LITTLE TOUCH — a pile of coins that grows with your wallet, scaled to the richest wallet on the
 * network (from /wealth_stats). Pure SVG, no assets. Richest → full heap + crown; empty → no coins.
 * ---------------------------------------------------------------------------------------------- */
let _wealthCache = { at: 0, stats: null };
async function getWealthStats() {
  const now = Date.now();
  if (now - _wealthCache.at < 15000 && _wealthCache.stats) return _wealthCache.stats;
  try {
    const r = await fetch(relayBase() + "/wealth_stats", { cache: "no-store" });
    const d = await r.json();
    // `ranks`: the relay's DESCENDING non-zero totals (complete on a small chain, evenly sampled on a large
    // one) — the exact ranking the caption is built from; relays on an older build omit it and the
    // log-normal model below stays as the fallback
    let ranks = null;
    if (Array.isArray(d.ranks) && d.ranks.length) {
      try { ranks = d.ranks.map((t) => BigInt(t)); } catch (x) { ranks = null; }
    }
    _wealthCache = { at: now, stats: {
      count: num(d.count) || 0, richest: BigInt(d.richest || 0),
      logMean: Number(d.log_mean) || 0, logStd: Number(d.log_std) || 0,
      ranks,
    } };
  } catch (e) { /* keep last */ }
  return _wealthCache.stats;
}
// Standard-normal CDF (Abramowitz-Stegun erf 7.1.26). Wealth is log-normal, so a wallet's RANK is Φ of its
// z-score on ln(total) = the fraction of wallets it is richer than — a robust distribution rank, not "% of
// the single richest wallet" (which one whale dominates).
function _erf(x) {
  const s = x < 0 ? -1 : 1; x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) * Math.exp(-x * x);
  return s * y;
}
function _normalCdf(z) { return 0.5 * (1 + _erf(z / Math.SQRT2)); }
const PILE_MAX_LEVELS = 7;
// MATERIAL TIERS: as your share of the richest wallet climbs, the pile ramps in quantity, then advances
// material — bronze → silver → gold → diamond — resetting to a small pile of the shinier metal each step.
const PILE_TIERS = [
  { id: "bronze",  g: ["#e8a866", "#cd7f32", "#8a5a1e"], base: "#5f3d14", hi: "#f6d6a8", stroke: "#7a4e1a", key: "pile.bronze",  en: "bronze" },
  { id: "silver",  g: ["#f7f9fb", "#cbd3db", "#8a94a0"], base: "#5f6874", hi: "#ffffff", stroke: "#98a2ae", key: "pile.silver",  en: "silver" },
  { id: "gold",    g: ["#ffe066", "#f5c542", "#d69a1e"], base: "#8a6a12", hi: "#fff3c4", stroke: "#a9781a", key: "pile.gold",    en: "gold" },
  { id: "diamond", g: ["#eafcff", "#a7e9f7", "#54c6ea"], base: "#2f7fa0", hi: "#ffffff", stroke: "#7fd3ec", key: "pile.diamond", en: "diamond" },
];
// map a 0..1 PERCENTILE (fraction of wallets you're richer than) to {t: tier index, fill: progress WITHIN
// the tier}. Bronze = the bottom majority; silver/gold/diamond are the 60th / 90th / 99th-percentile bands —
// distribution-based, so a single whale no longer makes everyone else "bronze".
function _pileTier(pctile) {
  const bands = [0, 0.60, 0.90, 0.99, 1.0001];
  for (let t = 0; t < 4; t++) if (pctile < bands[t + 1]) return { t, fill: Math.max(0, Math.min(1, (pctile - bands[t]) / (bands[t + 1] - bands[t]))) };
  return { t: 3, fill: 1 };
}
// THE PILE LOOKS LIKE TREASURE AND IS ALIVE (operator 2026-12-09: "those diamonds and coins etc need to look better and
// have animations to them"). A coin is a minted disc: a reeded edge with cylinder shading, a raised rim, the brand's
// hexagon struck in the middle and a specular highlight. A diamond is a brilliant cut: crown and pavilion facets in
// alternating tints. The pile drops in coin by coin when it changes and glints flare over it. Nothing animates inside the
// SVG once it has landed (an SVG animation re-renders on the main thread each frame); never a scale on the whole SVG.
function _coin(cx, cy, m) {   // a minted coin in material m (gradients "pileMat" / "pileEdge")
  const rx = 18, ry = 7.5, th = 4;
  let reeds = "";
  for (let k = -7; k <= 7; k++) {
    const x = cx + rx * Math.sin(k * Math.PI / 16), yt = cy + ry * Math.sqrt(Math.max(0, 1 - ((x - cx) / rx) ** 2));
    reeds += `M${x.toFixed(2)} ${yt.toFixed(2)}v${th}`;
  }
  const hex = [0, 1, 2, 3, 4, 5].map((i) => { const a = Math.PI / 3 * i + Math.PI / 6;
    return `${(cx + 4.6 * Math.cos(a)).toFixed(2)},${(cy + 4.6 * Math.sin(a) * ry / rx).toFixed(2)}`; }).join(" ");
  return `<path d="M${cx - rx} ${cy}A${rx} ${ry} 0 0 0 ${cx + rx} ${cy}v${th}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy + th}Z" fill="url(#pileEdge)"/>` +
    `<path d="${reeds}" stroke="${m.base}" stroke-width=".7" opacity=".45"/>` +
    `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#pileMat)" stroke="${m.stroke}" stroke-width=".8"/>` +
    `<ellipse cx="${cx}" cy="${cy + 0.5}" rx="${rx * 0.76}" ry="${ry * 0.76}" fill="none" stroke="${m.hi}" stroke-width=".9" opacity=".55"/>` +
    `<ellipse cx="${cx}" cy="${cy}" rx="${rx * 0.76}" ry="${ry * 0.76}" fill="none" stroke="${m.base}" stroke-width=".8" opacity=".4"/>` +
    `<polygon points="${hex}" fill="${m.g[2]}" opacity=".45" stroke="${m.hi}" stroke-width=".6"/>` +
    `<ellipse cx="${cx - rx * 0.32}" cy="${cy - ry * 0.38}" rx="${rx * 0.36}" ry="${ry * 0.3}" fill="${m.hi}" opacity=".55"/>`;
}
function _gem(cx, cy, m) {    // a brilliant-cut diamond: crown and pavilion facets in alternating tints
  const w = 14, h = 15, t = cy - h * 0.5, g = cy - h * 0.12, cu = [cx, cy + h * 0.66];
  const G = [-1, -0.5, 0, 0.5, 1].map((f) => [cx + f * w, g]), T = [-0.45, 0, 0.45].map((f) => [cx + f * w, t]);
  // NO FACET ANIMATES: an SVG animation runs on the main thread every frame, and ~280 shimmering facets on a full pile
  // cost 36 % of the CPU in style recalc alone (2026-12-09, 4x throttle). The sparkle is the glints' job (composited).
  const tri = (pts, fill, op) => `<polygon points="${pts.map((q) => q[0].toFixed(2) + "," + q[1].toFixed(2)).join(" ")}" fill="${fill}" opacity="${op}"/>`;
  const crown = [[G[0], T[0], G[1]], [T[0], G[1], T[1]], [T[1], G[1], G[2]], [T[1], G[2], G[3]], [T[1], G[3], T[2]], [T[2], G[3], G[4]]];
  const ct = [m.hi, m.g[0], m.g[1], m.hi, m.g[0], m.g[1]];
  const pav = [[G[0], G[1], cu], [G[1], G[2], cu], [G[2], G[3], cu], [G[3], G[4], cu]], pt = [m.g[1], m.g[2], m.g[0], m.g[2]];
  return crown.map((q, i) => tri(q, ct[i], i % 3 === 0 ? 0.95 : 0.85)).join("") + pav.map((q, i) => tri(q, pt[i], 0.9)).join("") +
    `<path d="M${G[0][0]} ${g}L${T[0][0]} ${t}H${T[2][0]}L${G[4][0]} ${g}L${cu[0]} ${cu[1]}Z" fill="none" stroke="${m.stroke}" stroke-width=".9" stroke-linejoin="round"/>` +
    `<path d="M${G[0][0]} ${g}H${G[4][0]}" stroke="${m.hi}" stroke-width=".6" opacity=".8"/>`;
}
// A GLINT IS AN HTML STAR OVER THE SVG, not an SVG shape: a transform/opacity animation on an HTML element runs on the
// compositor, the same animation inside an SVG re-renders the picture on the main thread every frame (2026-12-09).
// x, y are in the pile's viewBox units; the overlay box has the SVG's exact size, so percentages place it.
function _glint(x, y, s, delay, top) {
  return `<i class="pglint" style="left:${(x / 240 * 100).toFixed(2)}%;top:${((y - top) / (150 - top) * 100).toFixed(2)}%;` +
    `width:${(s * 2 / 240 * 100).toFixed(2)}%;animation-delay:${delay.toFixed(2)}s"></i>`;
}
function renderCoinPile(totalRaw, stats) {
  const svg = $("coinPile"), cap = $("coinPileCap"), wrap = $("coinPileWrap");
  if (!svg || !wrap) return;
  wrap.classList.remove("hidden");
  if (totalRaw <= 0n) {
    // nothing to draw yet — collapse the SVG so an empty/new wallet doesn't reserve the pile's height,
    // leaving just the one-line hint.
    // AN EMPTY PILE IS AN OUTLINE TO FILL (operator 2026-12-09, from a screenshot review): three faint dashed coins
    // where the pile will grow, not a bare line of text
    svg.style.display = ""; svg.dataset.sig = "empty";
    svg.setAttribute("viewBox", "60 96 120 54");
    const ghost = (cx, cy) => `<ellipse cx="${cx}" cy="${cy + 4}" rx="18" ry="7.5" fill="none" stroke="currentColor" stroke-dasharray="3 3" opacity=".35"/>` +
      `<ellipse cx="${cx}" cy="${cy}" rx="18" ry="7.5" fill="none" stroke="currentColor" stroke-dasharray="3 3" opacity=".55"/>`;
    svg.innerHTML = `<g class="pile-ghost">${ghost(109.5, 132)}${ghost(130.5, 132)}${ghost(120, 121)}</g>`;
    if ($("coinPileGlints")) $("coinPileGlints").innerHTML = "";
    cap.textContent = i18("pile.none", "No coins yet — start collecting to grow your pile.");
    return;
  }
  svg.style.display = "";
  const rich = (stats && stats.richest > 0n) ? stats.richest : 0n;
  const isTop = totalRaw > 0n && rich > 0n && totalRaw >= rich;    // you're the richest (or tied / network unknown)
  // log-normal percentile: the fraction of wallets this total is richer than (Φ of its z-score on ln(total)).
  let pctile, exactRank = null;
  if (stats && stats.count > 1 && stats.ranks && stats.ranks.length) {
    // EXACT: how many of the relay's ranked totals sit strictly above ours (list is descending)
    const l = stats.ranks;
    let lo = 0, hi = l.length;                                     // first index with l[i] <= totalRaw
    while (lo < hi) { const mid = (lo + hi) >> 1; if (l[mid] > totalRaw) lo = mid + 1; else hi = mid; }
    const above = lo, complete = l.length >= stats.count;
    if (complete) exactRank = above + 1;
    pctile = Math.max(0, Math.min(1, 1 - above / Math.max(1, complete ? stats.count : l.length)));
  } else if (stats && stats.count > 1 && stats.logStd > 1e-9) {
    pctile = Math.max(0, Math.min(1, _normalCdf((Math.log(Number(totalRaw)) - stats.logMean) / stats.logStd)));
  } else {
    pctile = isTop ? 1 : 0.5;                                      // degenerate/unknown population -> neutral
  }
  const { t: tierIdx, fill } = _pileTier(pctile);
  const m = PILE_TIERS[tierIdx];
  state.walletTierIdx = tierIdx;                                        // remember tier -> the collect coin-shower matches it
  const L = Math.max(1, Math.round(1 + fill * (PILE_MAX_LEVELS - 1)));   // 1..MAX rows WITHIN this material tier
  // REDRAWN ONLY WHEN THE PILE CHANGES: every dashboard poll lands here, and a redraw replays the drop-in
  const sig = tierIdx + ":" + L + ":" + isTop;
  if (svg.dataset.sig !== sig) {
    svg.dataset.sig = sig;
    const defs = `<defs><linearGradient id="pileMat" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${m.g[0]}"/><stop offset="0.5" stop-color="${m.g[1]}"/><stop offset="1" stop-color="${m.g[2]}"/></linearGradient>` +
      `<linearGradient id="pileEdge" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${m.base}"/><stop offset="0.35" stop-color="${m.g[1]}"/><stop offset="0.6" stop-color="${m.g[2]}"/><stop offset="1" stop-color="${m.base}"/></linearGradient>` +
      `<radialGradient id="pileShadow"><stop offset="0" stop-color="#000" stop-opacity=".38"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>`;
    const gem = tierIdx === 3, draw = gem ? _gem : _coin;            // diamonds (gems) for the top tier, coins otherwise
    const baseY = 132, dy = 11, sx = 21, cx0 = 120;
    let body = `<ellipse cx="${cx0}" cy="${baseY + 9}" rx="${Math.max(30, L * sx / 2 + 14)}" ry="7" fill="url(#pileShadow)"/>`, k = 0;
    const tops = [];
    for (let row = 0; row < L; row++) {                            // row 0 = bottom (widest); it lands first
      const n = L - row, y = baseY - row * dy, startX = cx0 - (n - 1) * sx / 2;
      for (let i = 0; i < n; i++) {
        body += `<g class="pc" style="animation-delay:${(k++ * 0.045).toFixed(3)}s">${draw(startX + i * sx, y, m)}</g>`;
        tops.push([startX + i * sx, y]);
      }
    }
    // CROPPED TO THE PILE (operator 2026-12-09: "above the diamonds there is 3cm of free space"): the viewBox was a fixed
    // 150 tall, sized for the biggest pile, so a small one sat under an empty band. Only the top moves: the width stays
    // 240 units, so a piece is the same size in every pile and a bigger pile simply stands taller.
    const top = baseY - (L - 1) * dy - (isTop ? 15 + 19 : 16);
    // glints wander over the upper pieces (a diamond pile throws more of them), on the composited overlay
    const nG = gem ? 8 : 3, settle = k * 0.045 + 0.4;
    let glints = "";
    for (let i = 0; i < nG; i++) {
      const [x, y] = tops[tops.length - 1 - Math.floor(Math.random() * Math.min(tops.length, 10))];
      glints += _glint(x + (Math.random() - 0.5) * 22, y - (gem ? 6 : 3) + (Math.random() - 0.5) * 6, gem ? 4.5 : 3.6, settle + i * (gem ? 0.45 : 0.9), top);
    }
    let crown = "";
    if (isTop) {
      const topY = baseY - (L - 1) * dy - 15;
      crown = `<g transform="translate(120 ${topY})"><path d="M-14 6 L-14 -6 L-7 2 L0 -11 L7 2 L14 -6 L14 6 Z" fill="#ffd24d" stroke="#c99a17" stroke-width="1"/>` +
        `<path d="M-14 3H14" stroke="#c99a17" stroke-width=".8"/>` +
        `<circle cx="-14" cy="-6" r="2.4" fill="#ffe066"/><circle cx="0" cy="-11" r="2.6" fill="#ffe066"/><circle cx="14" cy="-6" r="2.4" fill="#ffe066"/>` +
        `<circle cx="0" cy="0" r="2.2" fill="#e8455a"/></g>`;
      glints += _glint(120, topY - 11, 4.5, settle + 0.2, top);
    }
    svg.innerHTML = defs + body + crown;
    svg.setAttribute("viewBox", `0 ${top} 240 ${150 - top}`);
    const gl = $("coinPileGlints");
    if (gl) gl.innerHTML = glints;
  }
  const tierName = i18(m.key, m.en);
  if (isTop) cap.textContent = i18("pile.richest", "👑 Richest wallet on the network!") + " · " + tierName;
  else {
    // The log-normal rank rounds to "100%" for everything above ~35 NADO on a 900-wallet chain — which reads as
    // nonsense ("richer than 100% of wallets"). Cap the percentile caption at 99, and for a wallet that sits in
    // the top 100 replace it with its EXACT rank from the rich list ("#12 of 900 wallets"), fetched lazily.
    // PERCENTILE is the caption (exact now that the relay ranks every wallet — see getWealthStats); the
    // exact position is the tooltip. A caption cannot say "100%" for a wallet that is not the richest.
    const p = Math.min(99, Math.round(pctile * 100));
    cap.textContent = i18("pile.richerThan", "richer than {p}% of wallets", { p }) + " · " + tierName;
    cap.title = "";
    if (exactRank) {
      cap.title = i18("pile.rank", "#{n} of {c} wallets", { n: exactRank, c: stats.count });
    } else if (pctile >= 0.95 && stats && stats.count > 1) {
      _exactRank(totalRaw, stats.count).then((n) => {
        if (n) cap.title = i18("pile.rank", "#{n} of {c} wallets", { n, c: stats.count });
      }).catch(() => {});
    }
  }
}
// Exact rank from the relay's top-100 rich list (cached 15 s), or null when this wallet is not in it.
let _rankCache = { at: 0, list: null };
async function _exactRank(totalRaw, count) {
  const now = Date.now();
  if (!_rankCache.list || now - _rankCache.at > 15000) {
    const r = await rpcJSON("/get_rich_list", { retry: false });
    const l = r && r.data && Array.isArray(r.data.rich_list) ? r.data.rich_list : null;
    if (!l) return null;
    _rankCache = { at: now, list: l.map((e) => { try { return BigInt(e.total); } catch (x) { return 0n; } }).sort((a, b) => (a > b ? -1 : a < b ? 1 : 0)) };
  }
  const l = _rankCache.list;
  const above = l.filter((t) => t > totalRaw).length;
  return above < l.length ? above + 1 : null;      // in the list's range -> exact rank; below its tail -> unknown
}
async function updateCoinPile(totalRaw) {
  try { renderCoinPile(totalRaw, await getWealthStats()); } catch (e) { /* non-fatal cosmetic */ }
}

// COIN SHOWER: clicking "Collect dividend" springs a small shower of coins out of the button. The METAL and
// the COUNT scale with your wallet tier (bronze → silver → gold → diamond — the same tiers as the coin pile),
// so a richer wallet gets a shinier, denser burst; the top tier rains faceted gems. Honours prefers-reduced-motion.
// Cosmetic only — never throws into the collect flow.
//
// IT MUST NOT STALL (operator 2026-12-10: "the collect dividend animation gets stuck when executed"). The click
// signs a transaction right after the shower starts, and signing (keygen + sign + self-verify, SLH-DSA or ML-DSA)
// holds the main thread for a long beat — a shower moved by a per-frame rAF loop froze for exactly that beat. So:
//   - every coin is a Web Animation of transform + opacity ONLY: the compositor plays it while the main thread
//     signs. Never move them from rAF / style writes again, and never animate a filter, box-shadow or gradient;
//   - the coin and gem faces are painted ONCE into a sprite image, and the layer with its elements is built and
//     decoded in idle time before the click (showerPreload, run when the button becomes collectable), so the
//     click itself creates nothing and rasterises nothing;
//   - collectDividend waits for the first painted frame before it signs, so the animations are already on the
//     compositor when the main thread goes busy.
const _SHOWER_TIERS = [
  { n: 12, sz: [12, 16], burst: [7, 12],  gem: false },   // bronze
  { n: 16, sz: [13, 18], burst: [8, 13],  gem: false },   // silver
  { n: 22, sz: [14, 20], burst: [9, 15],  gem: false },   // gold
  { n: 28, sz: [13, 18], burst: [10, 16], gem: true  },   // diamond → gems
];
const _SHOWER_MAX = 28;
let _shower = { layer: null, els: [], sprite: [], anims: [] };
// one face per tier, drawn at 4x a 20 px coin so it stays crisp on any DPR; a data URL decodes once and is cached
function _showerSprite(tierIdx) {
  if (_shower.sprite[tierIdx]) return _shower.sprite[tierIdx];
  const m = PILE_TIERS[tierIdx], gem = _SHOWER_TIERS[tierIdx].gem, S = 80, c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d");
  if (gem) {
    const pts = [[.5, .04], [.96, .34], [.8, .96], [.2, .96], [.04, .34]].map(([a, b]) => [a * S, b * S]);
    const g = x.createLinearGradient(S * .2, 0, S * .8, S);
    g.addColorStop(0, m.hi); g.addColorStop(.55, m.g[1]); g.addColorStop(1, m.g[2]);
    x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath();
    x.fillStyle = g; x.fill(); x.strokeStyle = m.stroke; x.lineWidth = 2; x.stroke();
    x.beginPath(); x.moveTo(pts[4][0], pts[4][1]); x.lineTo(pts[1][0], pts[1][1]);           // the girdle
    x.moveTo(S * .5, pts[0][1]); x.lineTo(S * .32, S * .34); x.lineTo(S * .5, S * .96);       // a few facets
    x.moveTo(S * .5, pts[0][1]); x.lineTo(S * .68, S * .34); x.lineTo(S * .5, S * .96);
    x.strokeStyle = m.hi; x.globalAlpha = .55; x.lineWidth = 1.5; x.stroke(); x.globalAlpha = 1;
  } else {
    const r = S / 2 - 2, g = x.createRadialGradient(S * .34, S * .3, 1, S / 2, S / 2, r);
    g.addColorStop(0, m.hi); g.addColorStop(.45, m.g[1]); g.addColorStop(.64, m.g[2]);
    g.addColorStop(.68, m.g[0]); g.addColorStop(.78, m.g[1]); g.addColorStop(1, m.g[2]);
    x.beginPath(); x.arc(S / 2, S / 2, r, 0, 7); x.fillStyle = g; x.fill();
    x.strokeStyle = m.stroke; x.lineWidth = 3; x.stroke();                                  // the raised rim
    x.beginPath();                                                                          // the struck hexagon
    for (let i = 0; i < 6; i++) { const t = i * Math.PI / 3 - Math.PI / 2; x.lineTo(S / 2 + r * .42 * Math.cos(t), S / 2 + r * .42 * Math.sin(t)); }
    x.closePath(); x.strokeStyle = m.g[2]; x.lineWidth = 2; x.globalAlpha = .7; x.stroke(); x.globalAlpha = 1;
  }
  return (_shower.sprite[tierIdx] = c.toDataURL("image/png"));
}
// Build the layer and its elements ahead of the click (idempotent; a tier change only swaps the sprite).
function showerPreload() {
  try {
    const tierIdx = Math.max(0, Math.min(3, (state && state.walletTierIdx) || 0)), url = _showerSprite(tierIdx);
    let layer = _shower.layer;
    if (!layer || !layer.isConnected) {
      layer = document.createElement("div");
      layer.id = "coinShowerLayer";
      layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:9999;overflow:hidden;visibility:hidden;contain:strict";
      _shower.els = [];
      for (let i = 0; i < _SHOWER_MAX; i++) {
        const el = document.createElement("i");
        el.style.cssText = "position:absolute;left:0;top:0;opacity:0;background:center/100% 100% no-repeat;will-change:transform,opacity;backface-visibility:visible";
        layer.appendChild(el);
        _shower.els.push(el);
      }
      document.body.appendChild(layer);
      _shower.layer = layer;
    }
    if (layer.dataset.tier !== String(tierIdx)) {
      layer.dataset.tier = String(tierIdx);
      for (const el of _shower.els) el.style.backgroundImage = "url(" + url + ")";
      const img = new Image(); img.src = url; if (img.decode) img.decode().catch(() => {});
    }
  } catch (e) { /* cosmetic only */ }
}
function coinShower(originEl) {
  try {
    if (!originEl) return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    showerPreload();                                   // a no-op when the idle preload already ran
    const tierIdx = Number(_shower.layer.dataset.tier), cfg = _SHOWER_TIERS[tierIdx];
    const rect = originEl.getBoundingClientRect();
    const rnd = (a, b) => a + Math.random() * (b - a);
    // Native `title` tooltips are painted by the browser ABOVE all page content — above our z-index — so an
    // open explanation tooltip (e.g. #divWrap's PRESENCE-DIVIDEND title) would cover the whole shower. Strip
    // any titled ancestor for the shower's lifetime (this also dismisses an already-visible tooltip), restore after.
    const titled = [];
    for (let n = originEl; n && n !== document.body; n = n.parentElement) {
      if (n.hasAttribute && n.hasAttribute("title")) { titled.push([n, n.getAttribute("title")]); n.removeAttribute("title"); }
    }
    setTimeout(() => { for (const [n, t] of titled) if (n && !n.hasAttribute("title")) n.setAttribute("title", t); }, 1700);
    for (const a of _shower.anims) a.cancel();         // a second click restarts the shower, never stacks two
    _shower.anims = [];
    const layer = _shower.layer;
    layer.style.visibility = "visible";
    // the physics is the old loop's (gravity .42, drag .995 per 60 Hz frame), sampled into keyframes up front
    const G = 0.42, DRAG = 0.995, K = 24;
    for (let i = 0; i < _SHOWER_MAX; i++) {
      const el = _shower.els[i];
      if (i >= cfg.n) { el.style.opacity = "0"; continue; }
      const sz = rnd(cfg.sz[0], cfg.sz[1]);
      el.style.width = el.style.height = sz.toFixed(1) + "px";
      let x = rnd(rect.left + rect.width * 0.2, rect.left + rect.width * 0.8), y = rect.top + rnd(-2, rect.height * 0.5);
      let vx = rnd(-4.5, 4.5), vy = -rnd(cfg.burst[0], cfg.burst[1]), rot = rnd(0, 360), flip = rnd(0, 360);
      const vrot = rnd(-16, 16), vflip = rnd(9, 22), ph = rnd(0, 6.3), life = rnd(950, 1500), frames = life / 16.6667;
      const kf = [];
      for (let k = 0, f = 0; k <= K; k++) {
        const tf = frames * k / K;
        for (; f < tf; f++) { vy += G; vx *= DRAG; x += vx; y += vy; rot += vrot; flip += vflip; }
        const age = life * k / K;
        let op = age > life - 420 ? Math.max(0, (life - age) / 420) : 1;
        // coins tumble (they turn edge-on and back as they fall); gems flash as their facets catch the light
        if (cfg.gem && age <= life - 420) op = 0.72 + 0.28 * Math.sin(age / 70 + ph);
        kf.push({ transform: "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px) rotate(" + rot.toFixed(0) + "deg)" + (cfg.gem ? "" : " rotateY(" + flip.toFixed(0) + "deg)"),
          opacity: +op.toFixed(2) });
      }
      _shower.anims.push(el.animate(kf, { duration: life, easing: "linear", fill: "both" }));
    }
    const mine = _shower.anims;
    Promise.all(mine.map((a) => a.finished)).then(() => {
      if (_shower.anims === mine) { layer.style.visibility = "hidden"; for (const a of mine) a.cancel(); _shower.anims = []; }
    }).catch(() => {});
  } catch (e) { /* cosmetic only */ }
}
// resolves after the next frame has been painted — the shower's animations are on the compositor by then
const _afterPaint = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/* ----------------------------------------------------------------------------------------------
 * Mining rewards chart (wallet landing) — what this address actually MINED per day over the past week.
 *
 * Backed by /mining_history, which replays the per-block reward split from the blocks themselves. That
 * matters for two reasons: `account.produced` is a single cumulative number (it can't say what yesterday
 * was), and it also forgets WHICH LANE paid. This chain has two — open and bonded — and a miner running
 * both needs them apart to see which one is actually earning, so they're stacked separately here.
 * -------------------------------------------------------------------------------------------- */
const MINE_DAYS = 7;
let _mineData = null, _mineAt = 0, _mineFetching = false;

/** rounded-TOP-corners bar; the lower segment of a stack stays square so the two meet flush */
function _barPath(x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h));
  return `M${x},${y + h} L${x},${y + r} Q${x},${y} ${x + r},${y} `
       + `L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + h} Z`;
}

/** compact NADO for axis/labels: 12.3 / 1.23 / 0.045 — full precision lives in the hover title */
function _mineShort(raw) {
  const n = Number(raw) / 1e10;
  if (n === 0) return "0";
  if (n >= 100) return n.toFixed(0);
  if (n >= 10) return n.toFixed(1);
  if (n >= 1) return n.toFixed(2);
  return n.toFixed(3);
}

/** headline amount: up to 4 decimals, trailing zeros trimmed — 27.7196120906 reads as noise at 26px */
function _mineAmt(raw) {
  const s = rawToNado(raw), i = s.indexOf(".");
  return i < 0 ? s : s.slice(0, i + 5).replace(/0+$/, "").replace(/\.$/, "");
}

function drawMiningChart(d) {
  const host = $("mineChart");
  if (!host || !d || !Array.isArray(d.series)) return;
  const rows = d.series;
  // Draw in the container's OWN pixel units rather than a fixed viewBox. A fixed viewBox scaled to fit
  // shrinks the labels along with the bars, which on a phone renders the axis unreadable — the wallet is
  // mobile-first, so the chart is redrawn at the real width and its type stays at true size.
  const W = Math.max(300, Math.min(920, Math.round(host.clientWidth || 700)));
  const narrow = W < 460;
  const H = narrow ? 158 : 176, padL = narrow ? 30 : 40, padR = 10, padT = 14, padB = narrow ? 26 : 30;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const max = Math.max(...rows.map((r) => r.total), 1);
  // a rounded "nice" ceiling keeps the gridlines on readable numbers instead of 71.6752
  const pow = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / pow * 2) / 2 * pow;
  const step = plotW / rows.length, bw = Math.min(46, step * 0.56);
  const yOf = (v) => padT + plotH - (v / top) * plotH;
  const todayIdx = rows.length - 1;

  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${i18("mine.aria", "Collected rewards per day over the past week")}">`;
  for (let g = 0; g <= 2; g++) {                       // baseline + two dashed gridlines, with y labels
    const v = (top / 2) * g, y = yOf(v);
    svg += `<line class="grid" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"`
         + (g ? ` stroke-dasharray="3 4"` : ``) + ` />`
         + `<text class="axis" x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end">${_mineShort(v)}</text>`;
  }
  rows.forEach((r, i) => {
    const cx = padL + i * step + step / 2, x = cx - bw / 2;
    // narrow: day-of-month only, so seven labels still fit without overlapping
    const label = narrow ? String(Number((r.date || "").slice(8)) || "") : (r.date || "").slice(5).replace("-", "/");
    const full = `${r.date}\n${i18("lanes.open", "OPEN lane")}: ${rawToNado(r.open)} NADO\n`
               + `${i18("lanes.bonded", "BONDED lane")}: ${rawToNado(r.bonded)} NADO\n`
               + `${i18("mine.dividend", "Dividend")}: ${rawToNado(r.dividend || 0)} NADO\n`
               + `${i18("mine.tipTotal", "Total")}: ${rawToNado(r.total)} NADO`;
    svg += `<g class="col"><title>${escapeHtml(full)}</title>`;
    if (r.total > 0) {
      // floor a nonzero day at a visible height: a day that earned a little must not render as nothing,
      // which is what the zero tick means. The segments then split that height by their real ratio.
      const hTot = Math.max(3, (r.total / top) * plotH), yTop = padT + plotH - hTot;
      // stacked bottom-up: open, bonded, then dividend on top. Only the topmost segment is capped, so the
      // stack reads as one column rather than three pills.
      const segs = [[r.open, "var(--open)"], [r.bonded, "var(--bonded)"], [r.dividend || 0, "var(--accent)"]]
        .filter((s) => s[0] > 0);
      let yc = padT + plotH;
      segs.forEach(([v, fill], k) => {
        const hSeg = hTot * (v / r.total), yS = yc - hSeg;
        svg += k === segs.length - 1
          ? `<path class="bar" d="${_barPath(x, yS, bw, hSeg, 4)}" fill="${fill}"/>`
          : `<rect class="bar" x="${x}" y="${yS.toFixed(1)}" width="${bw}" height="${hSeg.toFixed(1)}" fill="${fill}"/>`;
        yc = yS;
      });
      svg += `<text class="val" x="${cx}" y="${(yTop - 5).toFixed(1)}" text-anchor="middle">${_mineShort(r.total)}</text>`;
    } else {
      // an explicit flat tick for a zero day — an ABSENT bar reads as "no data", a different claim
      svg += `<line class="grid" x1="${x}" y1="${padT + plotH}" x2="${x + bw}" y2="${padT + plotH}" stroke-width="2"/>`;
    }
    svg += `<text class="axis${i === todayIdx ? " today" : ""}" x="${cx}" y="${H - 10}" text-anchor="middle">`
         + `${i === todayIdx ? i18("mine.today", "today") : escapeHtml(label)}</text></g>`;
  });
  host.innerHTML = svg + `</svg>`;

  // each stream also shows what SHARE of the whole network's earnings it was, over the same window —
  // "0.36 NADO" alone says nothing about whether that is a lot. Omitted when you earned nothing from a
  // stream (a "0 (0%)" is noise) or when the network figure isn't available.
  const net = d.network || {};
  const share = (mine, total) => {
    if (!mine || !total) return "";
    const p = (Number(mine) / Number(total)) * 100;
    return ' <span class="mshare">' + (p >= 10 ? p.toFixed(0) : p.toFixed(1)) + "%</span>";
  };
  $("mineTotal").textContent = _mineAmt(d.total);
  $("mineOpen").innerHTML = _mineShort(d.open) + share(d.open, net.open);
  $("mineBonded").innerHTML = _mineShort(d.bonded) + share(d.bonded, net.bonded);
  if ($("mineDiv")) $("mineDiv").innerHTML = _mineShort(d.dividend || 0) + share(d.dividend, net.dividend);
  // one shared explanation on the legend row rather than three tooltips
  const lg = document.querySelector("#mineCard .mine-legend");
  if (lg) lg.title = i18("mine.shareTip",
    "The percentage is your share of everything the whole network earned from that stream over the same {n} days.",
    { n: d.days });

  const note = $("mineNote");
  if (d.building) {
    note.className = "mine-note warn";
    note.textContent = i18("mine.building", "Building history from the chain — this fills in within a minute.");
  } else if (d.total === 0) {
    note.className = "mine-note";
    note.textContent = i18("mine.none", "No blocks won in the past week. Rewards appear here the day you produce one.");
  } else {
    note.className = "mine-note";
    note.textContent = i18("mine.src", "Per UTC day, replayed from blocks: both collecting lanes, plus presence dividend on the day it was collected.")
      + (d.covered_from > 0 ? " " + i18("mine.from", "History covers blocks from #{h}.").replace("{h}", d.covered_from) : "");
  }
  // A day the chart cannot SEE must never read as a day you earned nothing. The per-day breakdown is
  // replayed from block bodies, and a snapshot re-anchor deletes them — while account.produced (consensus
  // state) rides straight through. When the two disagree, say so with the chain's number, not our silence.
  const miss = $("mineMissing");
  if (miss) {
    const gap = Math.max(0, Number(d.produced_total || 0) - Number(d.attributed || 0));
    const show = d.produced_total != null && gap > 0;
    miss.classList.toggle("hidden", !show);
    if (show) {
      miss.textContent = i18("mine.unattributed",
        "Plus {a} NADO collected earlier that this node can no longer break down by day — its block history was replaced when the node re-synced from a snapshot. The chain still credits it: {t} NADO collected in total.",
        { a: _mineAmt(gap), t: _mineAmt(d.produced_total) });
    }
  }
}

// geometry is derived from the container width, so a rotate/resize has to redraw (debounced)
let _mineRz = null;
window.addEventListener("resize", () => {
  clearTimeout(_mineRz);
  _mineRz = setTimeout(() => { if (_mineData) drawMiningChart(_mineData); }, 150);
});

/** the mining card is visible only when it has something to show AND the wallet tab is the active one */
function _applyMineVisibility() {
  const card = $("mineCard");
  if (card) card.classList.toggle("hidden", !state._mineShow || (state.activeTab || "wallet") !== "wallet");
}

async function refreshMiningChart(addr, acc, ms) {
  const card = $("mineCard");
  if (!card) return;
  // Only for wallets that actually touch mining: lane presence right now, or anything ever produced. A
  // pure holder never gets an empty chart they can do nothing about.
  let produced = 0n;
  try { produced = BigInt((acc && acc.produced) || 0); } catch (e) {}
  const presence = !!(ms && ((ms.my_open_weight || 0) > 0 || (ms.my_bonded_shares || 0) > 0));
  // ELIGIBILITY only — never visibility. Un-hiding the card directly overrode showTab (which hides every
  // [data-tab] element that isn't the active tab), so the mining card reappeared on whatever tab you were
  // looking at: it turned up in Messages. Visibility is the tab system's job; we only say whether this
  // card has anything worth showing.
  state._mineShow = !(produced === 0n && !presence);
  _applyMineVisibility();
  if (!state._mineShow) return;

  // The index barely moves between wallet polls; refetch at most once a minute. Keep the last drawing on
  // a failed fetch — a relay blip must not blank a chart that was correct a moment ago.
  const stale = !_mineData || Date.now() - _mineAt > 60000 || _mineData.building;
  if (stale && !_mineFetching) {
    _mineFetching = true;
    try {
      const r = await rpcJSON("/mining_history?address=" + encodeURIComponent(addr) + "&days=" + MINE_DAYS,
                              { retry: false });
      if (r.ok && r.data && Array.isArray(r.data.series)) { _mineData = r.data; _mineAt = Date.now(); }
    } catch (e) { /* relay blip — keep showing the last good chart */ }
    finally { _mineFetching = false; }
  }
  if (_mineData) drawMiningChart(_mineData);
}

// LEGACY CLAIM (gen 28, recipient "legacy_claim"; operator: "sign with your old key and get the coins"). An account
// whose key no chain ever saw was carried at its OLD 46-character address, which the new address format refuses as a
// sender. This wallet holds the key, so it derives that old address (legacyAddress) and, if coins are still there, signs a
// legacy_claim that moves the whole balance to this account's new address — no prompt: the coins only ever move from this
// key's own old address to this key's own new one. Only from the BASE key (a rotated signer would claim for the wrong
// key). Throttled; the chain refuses a second claim, so a retry costs nothing.
function buildLegacyClaimTx(wallet, legacy, amount, targetBlock, timestamp) {
  const draft = {
    sender: wallet.address, recipient: "legacy_claim", amount: 0, timestamp,
    data: { legacy, amount }, nonce: randNonce(), public_key: wallet.publicKey,
    max_block: targetBlock, chain_id: CHAIN_ID,
  };
  return finalizeTransaction(draft, wallet, 0);
}
async function claimLegacy(acc) {
  const w = state.wallet;
  if (!w || !w.privateKey || makeAddress(w.publicKey) !== w.address) return;
  const legacy = legacyAddress(w.publicKey);
  if (legacy === w.address) return;
  const at = (state._legacyClaimAt ||= {});
  if (Date.now() - (at[legacy] || 0) < 60000) return;
  at[legacy] = Date.now();
  const old = await getAccount(legacy);
  const bal = old && !old.public_key ? BigInt(old.balance || 0) : 0n;
  if (bal <= 0n) return;
  if (bal > BigInt(Number.MAX_SAFE_INTEGER)) return;   // a JSON number above 2^53 would lose precision (no such account exists)
  const nado = (Number(bal) / 1e10).toString();
  const out = await submitTransaction(await buildLegacyClaimTx(w, legacy, Number(bal), await nextTargetBlock(), nowSeconds()));
  if (out && out.data && out.data.result)
    log("ok", i18("legacy.claiming", "Moving {n} NADO from your old address to this one — it arrives with the next blocks.", { n: nado }));
}

async function refreshDashboard() {
  if (!state.wallet) return;
  const addr = state.wallet.address;
  const [acc, ms] = await Promise.all([getAccount(addr), getMiningStatus(addr)]);
  state.lastMs = ms;   // cache the authoritative mining status (pollOnce reads registered_present from it)
  // The device line is drawn from localStorage at boot, BEFORE the relay has answered; it was never redrawn once the
  // chain's view arrived, so a wallet whose Ledger had moved to a node kept reading "attested ✓ (ledger)" for the whole
  // session (operator, 2026-09-08). Redraw on every dashboard cycle: the chain, not the last tap, decides.
  try { renderDeviceStatus(); } catch (e) {}
  if (!refreshDashboard._vouchedAt || Date.now() - refreshDashboard._vouchedAt > 60000) { refreshDashboard._vouchedAt = Date.now(); renderVouched().catch(() => {}); }
  refreshMiningChart(addr, acc, ms).catch(() => {});   // mined-per-day chart under the menu (never blocks the card)
  refreshUnbond().catch(() => {});                     // surface + auto-finish a matured savings exit
  refreshHeld().catch(() => {});                       // payments on the way (a safety hold), each with its Cancel
  refreshCashOuts().catch(() => {});                   // surface + auto-claim on L1 every cash-out the exec layer recorded
  claimLegacy(acc).catch(() => {});                    // coins still at this key's OLD address move here (gen 28)

  // wallet card + send/stake panels (balances are shared across tabs)
  if (acc) {
    const freeRaw = BigInt(acc.balance ?? 0);          // /get_account: balance == free/spendable
    const bondedRaw = BigInt(acc.bonded ?? 0);         //              bonded  == locked stake
    const bal = rawToNado(freeRaw), bonded = rawToNado(bondedRaw);
    // two decimals on the cards (operator 2026-09-08: "leave out a few decimals to reduce space"); the exact figure is the tooltip
    $("walBalance").textContent = nadoShort(freeRaw) + " NADO"; $("walBalance").title = bal + " NADO";
    $("walBonded").textContent = nadoShort(bondedRaw) + " NADO"; $("walBonded").title = bonded + " NADO";
    $("walTotal").textContent = nadoShort(freeRaw + bondedRaw) + " NADO"; $("walTotal").title = rawToNado(freeRaw + bondedRaw) + " NADO";
    renderDelegationLine(acc, ms);                     // "Producing · ≈ X NADO/day" right under the Bonded figure
    updateCoinPile(freeRaw + bondedRaw);               // a little touch: pile sized vs the richest wallet
    refreshDividend().catch(() => {});                 // presence dividend accrued off-L1 + auto-claim settled
    // REGISTERED follows the chain's PRESENCE, not the account flag: the flag stays 1 after an eviction (the device moved
    // on) or a lapsed lease, and a wallet in exactly that state read "Registered: yes" (2026-09-08).
    const _msK = state.lastMs && typeof state.lastMs.registered_present === "boolean";
    $("walReg").innerHTML = (acc.registered === 1 && (!_msK || state.lastMs.registered_present)) ? `<span class="badge ok">${i18("badge.yes","yes")}</span>`
      : (acc.registered === 1 ? `<span class="badge no">${i18("badge.lapsed","no — lease gone")}</span>` : `<span class="badge no">${i18("badge.no","no")}</span>`);
    $("walFidelity").textContent = acc.fidelity ?? 0;
    // Probation was RETIRED at gen 25 (real-device reroll): an attested identity earns the dividend from its first
    // lease at weight 1, one clean line to 30 — so the "probation" line under the fidelity number stays empty.
    if ($("walProbation")) { $("walProbation").textContent = ""; $("walProbation").title = ""; }
    refreshLeasePanel(acc, ms);                         // lease countdown + manual renew inside the earning window
    authSync(acc).then(renderAuth).catch(() => {});      // re-anchor the signing key if the account's config moved
    $("sendAvail").textContent = bal + " NADO";
    $("stkAvail").textContent = bal + " NADO";
    $("stkBonded").textContent = bonded + " NADO";
  } else {
    $("walBalance").textContent = "0 NADO";
    $("walBonded").textContent = "0 NADO";
    $("walTotal").textContent = "0 NADO";
    updateCoinPile(0n);
    $("walReg").innerHTML = `<span class="badge idle">${i18("badge.new","new")}</span>`;
    $("walFidelity").textContent = "—";
    $("sendAvail").textContent = "0 NADO";
    $("stkAvail").textContent = "0 NADO";
    $("stkBonded").textContent = "0 NADO";
  }

  // pending (mempool / pre-block) money — in flight either way, shown but clearly NOT usable yet.
  // Runs for brand-new accounts too: an incoming first payment should show as "arriving", not nothing.
  refreshPending(addr).catch(() => {});

  if (ms) {
    state.blockTime = ms.block_time || state.blockTime;
    // POSITIVE FRAMING (operator 2026-12-09, from a screenshot review): a brand-new wallet's first status was a red
    // "absent" beside a grey "unregistered". Present is the good news, in the accent; otherwise the status names the next
    // step ("ready to start" / "ready to resume"), never a red failure, and the heading badge shows only good news.
    const regd = !!(acc && acc.registered === 1);
    $("walPresent").innerHTML = ms.registered_present ? `<span class="badge ok">${i18("badge.present","present")}</span>`
      : `<span class="badge go">${escapeHtml(regd ? i18("badge.resume", "ready to resume") : i18("badge.ready", "ready to start"))}</span>`;
    $("walBadge").className = "badge ok" + (ms.registered_present ? "" : " hidden");
    $("walBadge").textContent = ms.registered_present ? i18("badge.present", "present") : "";
    show("walRegLine", regd || !!ms.registered_present);         // "Registered new · Fidelity —" says nothing yet
    show("mineTiles", regd || !!ms.registered_present || !!state.mining);

    $("mineEpoch").textContent = ms.epoch;
    $("mineEta").textContent = humanizeSeconds(ms.expected_seconds_between_wins);
    refreshCollectPerDay(ms).catch(() => {});

    // How long a LOCKED phone keeps mining before you must reopen the app: the PoSW lease itself (one
    // recert = a full lease of eligibility, no relay/heartbeats). Reopen before this and it auto-renews.
    const regEpoch = (acc && typeof acc.reg_epoch === "number") ? acc.reg_epoch : -1;
    if (regEpoch >= 0) {
      const epochSecs = EPOCH_LENGTH * (ms.block_time || state.blockTime || 8);
      const leaseEnd = regEpoch + leaseEpochsOf(acc);
      $("mineLocked").textContent = humanizeSeconds(Math.max(0, (leaseEnd - ms.epoch) * epochSecs));
    } else {
      $("mineLocked").textContent = "—";
    }

    renderLanes(ms);
    // visibility of the lanes card is owned by the tab system (it lives on the Wallet tab)
  } else {
    $("walPresent").textContent = "—";
    if ($("minePerDay")) { $("minePerDay").textContent = "—"; $("minePerDaySplit").textContent = ""; }
  }
}

/* PENDING / CONFIRMING balances — money on its way in or out of the account. People get nervous the
 * second a send/buy-in leaves the button and the number doesn't move; these amber chips show exactly
 * what's in flight, clearly marked as still confirming and NOT usable yet.
 * Sources: /get_account_mempool (L1 pool summary — an older relay 404s and the chips just stay hidden)
 * + /exec/bridge?provisional=1 for the playable (exec-layer token) balance, the SAME provisional read
 * the games use, so the wallet and the games never show two disagreeing token balances. */
async function refreshPending(addr) {
  let mp = null;
  const v = viewFresh(addr);
  if (v && v.mempool) mp = v.mempool;
  else try { const r = await rpcJSON("/get_account_mempool?address=" + encodeURIComponent(addr), { retry: false }); if (r.ok && r.data && typeof r.data === "object") mp = r.data; } catch (e) { /* relay blip / old node */ }
  const freeIn = BigInt((mp && mp.free_in) || 0), freeOut = BigInt((mp && mp.free_out) || 0);
  const execIn = BigInt((mp && mp.exec_in) || 0), execOut = BigInt((mp && mp.exec_out) || 0);

  let exec = null;   // playable (exec) balance; null = exec node unreachable -> keep whatever is shown
  try {
    const b = await (await fetch(execBase() + "/exec/bridge?provisional=1", { cache: "no-store" })).json();
    exec = BigInt((b.balances || {})[addr] || 0);
  } catch (e) { /* exec node briefly down — fail soft */ }

  const chip = (el, inRaw, outRaw) => {
    if (!el) return false;
    const parts = [];
    if (inRaw > 0n) parts.push(i18("pend.arriving", "+{a} arriving", { a: rawToNado(inRaw) }));
    if (outRaw > 0n) parts.push(i18("pend.leaving", "−{a} leaving", { a: rawToNado(outRaw) }));
    const on = parts.length > 0;
    el.textContent = on ? "⏳ " + parts.join(" · ") + " — " + i18("pend.confirming", "confirming…") : "";
    el.classList.toggle("hidden", !on);
    return on;
  };
  const anyFree = chip($("walBalancePend"), freeIn, freeOut);
  chip($("sendPend"), freeIn, freeOut);
  const anyExec = chip($("walExecPend"), execIn, execOut);
  if (exec != null) $("walExec").textContent = rawToNado(exec) + " NADO";
  // the Playable row only appears once there's something to say (a balance or an in-flight buy-in) —
  // a wallet that never touched the games doesn't grow an extra 0-row.
  if ((exec != null && exec > 0n) || anyExec) show("walExecStat", true);
  show("walPendNote", anyFree || anyExec);
}

function renderLanes(ms) {
  const k = ms.k_open ?? 12, el = ms.epoch_length ?? EPOCH_LENGTH;
  const openPct = Math.round((k / el) * 100);
  const bondedPct = 100 - openPct;
  $("laneOpen").style.flex = `0 0 ${openPct}%`;
  $("laneBonded").style.flex = `0 0 ${bondedPct}%`;
  $("laneOpen").textContent = `${i18("lane.openBar", "OPEN")} ${openPct}%`;
  $("laneBonded").textContent = `${i18("lane.savingsBar", "SAVINGS")} ${bondedPct}%`;

  // H-5: coerce every relay-supplied field to a number before it reaches the innerHTML sink below.
  const myOpen = num(ms.my_open_weight), totOpen = num(ms.total_open_weight);
  const myBond = num(ms.my_bonded_shares), totBond = num(ms.total_bonded_shares);
  const openReg = num(ms.open_registry_size), bondReg = num(ms.bonded_registry_size);
  const sharePct = totOpen ? ((myOpen / totOpen) * 100).toFixed(1) : "0.0";

  // "Who's in each lane" participant counts + lane totals (same /mining_status fields).
  $("laneOpenCount").textContent = openReg;
  $("laneBondedCount").textContent = bondReg;
  $("laneOpenWeight").textContent = totOpen;
  $("laneBondedShares").textContent = totBond;

  $("myShare").innerHTML =
    (ms.open_excluded_bonded ? escapeHtml(i18("myshare.excludedBonded", "Your savings put this identity in the bonded lane: free-lane blocks go to device-only collectors (unbond below 10 NADO to switch). The presence dividend is unaffected.")) + " " : "") +
    `${i18("myshare.weight", "Your open-lane weight:")} <b>${myOpen}</b> / ${totOpen} (${sharePct}% ${i18("myshare.ofFree", "of the free lane")}). ` +
    `${i18("myshare.openReg", "Open registry:")} ${openReg} ${i18("lane.miners", "collectors")} · ${i18("myshare.bondShares", "Savings shares:")} ${myBond}/${totBond} · ` +
    `${i18("myshare.bondReg", "Savings registry:")} ${bondReg}.`;

  // Dynamic "(you)" marker: you're in the FREE lane iff you have open-lane weight (registered + present),
  // and in the SAVINGS lane iff you hold savings shares. Both can be true at once — a stake ADDS the
  // savings lane, it does NOT remove you from the free lane. (Fixes the old static "(you)" on the legend.)
  const _youMark = " " + i18("lane.youMark", "(you)");
  $("laneOpenYou").textContent = myOpen > 0 ? _youMark : "";
  $("laneBondedYou").textContent = myBond > 0 ? _youMark : "";
}

function setConn(ok, tip) {
  const dot = $("connDot"), txt = $("connText");
  if (ok) { dot.className = "dot ok"; txt.textContent = i18("conn.online", "relay online"); if (tip != null) $("tipText").textContent = i18("conn.tip", "tip:") + " " + tip; }
  else { dot.className = "dot bad"; txt.textContent = i18("conn.offline", "relay offline"); }
}

/* ----------------------------------------------------------------------------------------------
 * Onboarding / wallet UI
 * -------------------------------------------------------------------------------------------- */
let pendingWallet = null;

// ---- LAND LOGIN: land.nadochain.com bounces the player here to sign its one-time challenge, the forum SSO's pattern
// (resumePendingForumLogin below): shown before signing, signed by the ACTIVE account in ITS OWN scheme (the world server
// verifies every offered scheme, scripts/land_server.py login), domain-tagged so the signature is good for nothing but a
// Land login, and sent ONLY to an allowlisted origin as a top-level form POST. It cannot move funds; the server binds the
// challenge to the browser that started it (its login cookie) and accepts it once.
// INVARIANT: every origin here is also in interface.html's CSP form-action, or the browser blocks the signed POST after
// the user approved it (tests/test_the_wallet_may_post_every_login_it_signs.py).
const LAND_ORIGIN_ALLOW = ["https://land.nadochain.com"];
let pendingLandLogin = (() => {
  try {
    const p = new URLSearchParams(location.search);
    if (p.get("land_login") !== "1") return null;
    return { nonce: p.get("nonce") || "", site: p.get("site") || "", issued: parseInt(p.get("issued") || "0", 10) };
  } catch (e) { return null; }
})();
async function resumePendingLandLogin() {
  const req = pendingLandLogin;
  if (!req || !state.wallet) return;
  pendingLandLogin = null;                         // consume — don't re-prompt on later showWalletUI calls
  try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) {}
  if (!LAND_ORIGIN_ALLOW.includes(req.site)) {
    uiAlert(i18("landlogin.badOrigin", "Ignored a sign-in request for an unrecognised site.") + " (" + req.site + ")");
    return;
  }
  const okc = await uiConfirm({
    title: i18("landlogin.title", "Sign in to NADO Land"),
    body: i18("landlogin.body", "Prove you own this wallet to build on {f} as {a}. This cannot move funds.",
      { f: req.site.replace(/^https?:\/\//, ""), a: _abShort(signerFor(req.site).address) }),
    confirmText: i18("landlogin.signin", "Sign in"),
  });
  if (!okc) return;
  try {
    // A PRIVATE ACCOUNT FOR LAND (#190, approved by the operator 2026-11-14): the login is signed by signerFor(site) — the
    // game's shadow account when the player uses Land privately, else the active account — the same signer every
    // contract call from Land already uses (resumePendingExecSign), so a plot bought privately belongs to the address the
    // player builds as. It signed as the active account always, which is why Land could not be offered privately.
    const who = signerFor(req.site);
    const msg = blake2bHash([DOMAIN_LAND_LOGIN, req.site, who.address, req.nonce, req.issued], 32);
    const e = schemeSignEntry(who, hexToBytes(msg));
    const form = document.createElement("form");
    form.method = "POST"; form.action = req.site + "/land/api/login_callback";
    for (const [n, v] of [["address", who.address], ["public_key", e.public_key], ["alg", e.alg || ""],
                          ["signature", e.signature], ["nonce", req.nonce]]) {
      const i = document.createElement("input"); i.type = "hidden"; i.name = n; i.value = v; form.appendChild(i);
    }
    document.body.appendChild(form);
    form.submit();                                 // navigates to Land, which verifies + sets its session cookie
  } catch (e) {
    uiAlert(i18("landlogin.failed", "Land sign-in failed:") + " " + (e && e.message ? e.message : e));
  }
}

// ---- FORUM SSO: forum.nadochain.com bounces the user here to sign a one-time login challenge with their
// wallet. We show exactly what they're signing, sign with the ACTIVE account (so HD accounts pick their forum
// identity), and POST the signature back to the forum as a top-level navigation POST (no CORS). Only a
// hardcoded-allowlisted forum origin is ever sent a signature — a login sig is domain-tagged ("nado-forum-login")
// so it can NEVER be replayed as a transaction, but we still refuse unknown targets as defense-in-depth.
const FORUM_ORIGIN_ALLOW = ["https://forum.nadochain.com"];
let pendingForumLogin = (() => {
  try {
    const p = new URLSearchParams(location.search);
    const rid = p.get("forum_login");
    if (!rid) return null;
    return { rid, nonce: p.get("nonce") || "", forum: p.get("forum") || "", issued: parseInt(p.get("issued") || "0", 10) };
  } catch (e) { return null; }
})();
async function resumePendingForumLogin() {
  const req = pendingForumLogin;
  if (!req || !state.wallet) return;
  pendingForumLogin = null;                        // consume — don't re-prompt on later showWalletUI calls
  try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) {}   // scrub the params
  if (!FORUM_ORIGIN_ALLOW.includes(req.forum)) {
    uiAlert(i18("forum.badOrigin", "Ignored a sign-in request for an unrecognised site.") + " (" + req.forum + ")");
    return;
  }
  if (ml44Only(state.wallet, i18("sig.whatForum", "Forum sign-in"))) return;   // (any scheme from SIG_EVERYWHERE_HEIGHT; forum/server.py verifies by the key)
  const okc = await uiConfirm({
    title: i18("forum.title", "Sign in to NADO Forum"),
    body: i18("forum.body", "Prove you own this wallet to sign in to {f} as {a}. This cannot move funds.",
      { f: req.forum.replace(/^https?:\/\//, ""), a: _abShort(state.wallet.address) }),
    confirmText: i18("forum.signin", "Sign in"),
  });
  if (!okc) return;
  try {
    const msg = blake2bHash([DOMAIN_FORUM_LOGIN, req.forum, state.wallet.address, req.nonce, req.issued], 32);
    // the account's CURRENT signer, in its own scheme (forum/server.py verifies by the key — EVERY SCHEME FOR EVERY
    // SURFACE): it signed with the seed's ML-DSA-44 key always, which is not the key of an SLH-DSA account nor of one
    // whose signing key was switched (#216), so neither could sign in
    const ent = schemeSignEntry(state.wallet, hexToBytes(msg));
    const signature = ent.signature;
    const form = document.createElement("form");
    form.method = "POST"; form.action = req.forum + "/api/sso_callback";
    for (const [n, v] of [["request_id", req.rid], ["address", state.wallet.address],
                          ["public_key", ent.public_key], ["signature", signature]]) {
      const i = document.createElement("input"); i.type = "hidden"; i.name = n; i.value = v; form.appendChild(i);
    }
    document.body.appendChild(form);
    form.submit();                                 // navigates to the forum, which verifies + sets the session cookie
  } catch (e) {
    uiAlert(i18("forum.failed", "Forum sign-in failed:") + " " + (e && e.message ? e.message : e));
  }
}

// ---- dApp exec-call signing: a NADO dApp (e.g. coinflip.nadochain.com) bounces the user here to sign & submit
// ONE execution-layer contract call with their wallet, then returns. Same redirect pattern as the forum SSO,
// but this signs a REAL (fee-only) blob tx — so we confirm explicitly, only return to an ALLOWLISTED dApp
// origin, and it can never move funds beyond the network fee (a `blob` tx has amount 0).
// EVERY OFFICIAL APP THAT SIGNS THROUGH THIS WALLET (2026-11-01). The Shadow Accounts card offers exactly this list and the
// restore scan reads it, so an app left off it has no private account: the DEX and lending (and five games) were
// missing until tests/test_every_official_app_offers_a_shadow_account.py pinned it to every static page that loads
// nadodapp.js.
const EXEC_SIGN_ALLOW = ["https://coinflip.nadochain.com", "https://roulette.nadochain.com", "https://dice.nadochain.com", "https://chess.nadochain.com", "https://poker.nadochain.com", "https://farkle.nadochain.com", "https://pets.nadochain.com", "https://slots.nadochain.com", "https://tictactoe.nadochain.com", "https://bet.nadochain.com", "https://battleship.nadochain.com", "https://mines.nadochain.com", "https://blackjack.nadochain.com", "https://connect4.nadochain.com", "https://reversi.nadochain.com", "https://scrapline.nadochain.com", "https://stormhold.nadochain.com", "https://autogame.nadochain.com", "https://hamster.nadochain.com", "https://hexholm.nadochain.com", "https://pool.nadochain.com", "https://sovereign.nadochain.com", "https://dex.nadochain.com", "https://lend.nadochain.com", "https://nft.nadochain.com", "https://land.nadochain.com"];
// USER-CONFIGURABLE allowlist (Settings → "Allowed dApp sites"): extra origins the user trusts to request
// signatures, on TOP of the built-in official games above. Stored as a JSON array of "https://host" origins.
const ALLOW_LS = "nado_allowed_origins";
function userAllowedOrigins() {
  try { const v = JSON.parse(localStorage.getItem(ALLOW_LS) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; }
  catch (e) { return []; }
}
function saveUserAllowedOrigins(list) { try { localStorage.setItem(ALLOW_LS, JSON.stringify([...new Set(list)])); } catch (e) {} }
// normalize a user-typed site to a bare origin ("https://host[:port]"); "" if it isn't a valid https URL
function normalizeOrigin(s) {
  s = (s || "").trim(); if (!s) return "";
  if (!/^https?:\/\//i.test(s)) s = "https://" + s;
  try { const u = new URL(s); return u.protocol === "https:" ? u.origin : ""; } catch (e) { return ""; }
}
// Any OFFICIAL NADO subdomain (https://<sub>.nadochain.com) is trusted automatically — the operator controls
// every nadochain.com subdomain, so a new game (battleship, future ones) works WITHOUT hand-editing a list here.
// (Value-moving calls still always show an explicit confirm; connect only returns the address after a confirm.)
const OFFICIAL_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*nadochain\.com$/;
// an origin the user may sign for: an official nadochain.com game, a built-in entry, OR one they added in
// Settings (NOT the blanket "trust any site" bypass — callers add that so an unknown 3rd-party gets a louder path).
const originAllowed = (origin) => OFFICIAL_ORIGIN.test(origin) || EXEC_SIGN_ALLOW.includes(origin) || userAllowedOrigins().includes(origin);
// WHO ASKED is not WHERE TO ANSWER (audit 2026-09-25, HIGH). `ret` is part of the request, so any page, email or chat
// link can name https://chess.nadochain.com/ as `ret` — and silent signing used to trust exactly that. The CALLER is
// what the browser vouches for: e.origin on a postMessage, and on the URL path the origin of document.referrer (the
// page that navigated here, or the page embedding the hidden frame). A missing referrer (an email link, noreferrer)
// is an unknown caller: the request still works, but only through a visible confirm, never a silent sign.
function _referrerOrigin() { try { return document.referrer ? new URL(document.referrer).origin : ""; } catch (e) { return ""; } }
let pendingExecSign = (() => {
  try {
    const p = new URLSearchParams(location.search);
    const b = p.get("exec_sign");
    return b ? { payload: b, ret: p.get("ret") || "", app: p.get("app") || "a dApp", bg: p.get("bg") === "1",
                 caller: _referrerOrigin() } : null;
  } catch (e) { return null; }
})();
// EARLY background-sign triage: a hidden-iframe (bg=1) request that CAN'T be signed silently must bounce the
// game back to the visible redirect FAST — before the ~1s crypto boot — else it waits out the SDK's timeout
// (resumePendingExecSign only runs from showWalletUI(), which a locked wallet never reaches). Handles the
// cheap, boot-independent rejects (bg off / no wallet / encrypted-locked). An unencrypted wallet with bg on
// falls through to the normal resumePendingExecSign, which autosigns or posts needui("confirm").
function bgExecTriageEarly() {
  const req = pendingExecSign;
  if (!req || !req.bg) return;
  let retOrigin = ""; try { retOrigin = new URL(req.ret).origin; } catch (e) { pendingExecSign = null; return; }
  const reject = (reason) => { pendingExecSign = null; try { window.parent.postMessage({ nadoExecSign: 1, needui: 1, reason }, retOrigin); } catch (e) {} };
  if (localStorage.getItem("nado_bg_sign") === "0") return reject("off");
  const w = loadWallet();
  if (!w) return reject("off");         // no wallet on this device → the game redirects (onboarding elsewhere)
  if (w.enc) return reject("locked");   // encrypted → a hidden frame can't prompt for the password
}
// BGSVC: this wallet was loaded in a hidden iframe purely as the background-SIGN service (a game's reusable
// signer). It must stay lean — NO mining, no dashboard, no pollers — just load the key and sign on request.
const BGSVC = (() => { try { return window.parent !== window && new URLSearchParams(location.search).get("bgsvc") === "1"; } catch (e) { return false; } })();
function _decodeArg(a) { return (a && typeof a === "object" && "$big" in a) ? BigInt(a.$big) : a; }   // 256-bit args ride as {$big:"…"}
async function resumePendingExecSign() {
  const req = pendingExecSign;
  if (!req) return;
  // BACKGROUND signing: a game loaded us in a hidden iframe (bg=1) for a value-free autosign. We postMessage
  // the result to the game's origin instead of navigating. Anything that would need UI (locked wallet, an
  // untrusted origin, a manual confirm) posts {needui} so the game falls back to the visible full-page redirect.
  const bg = !!req.bg;
  let retOrigin = ""; try { retOrigin = new URL(req.ret).origin; } catch (e) {}
  const needUI = (reason) => { if (bg && retOrigin) { try { window.parent.postMessage({ nadoExecSign: 1, needui: 1, reason: reason || "confirm" }, retOrigin); } catch (e) {} } };
  // background signing is a user setting (default ON). Turned off → always fall back to the visible redirect.
  if (bg && localStorage.getItem("nado_bg_sign") === "0") { pendingExecSign = null; needUI("off"); return; }
  if (!state.wallet) { pendingExecSign = null; needUI("locked"); return; }   // a hidden iframe can't show the unlock screen
  pendingExecSign = null;                // consumed BEFORE the await, so a second resume cannot sign it twice
  await authReady();                     // a protected account's signer, never its base key (authReady)
  if (!bg) { try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) {} }
  let call, retUrl;
  try {
    call = JSON.parse(decodeURIComponent(escape(atob(req.payload)))); retUrl = new URL(req.ret);
    // A `ret` of javascript:/data: parses as a URL with origin "null" and back() would NAVIGATE to it — script on the
    // wallet's origin, next to the seed (audit 2026-09-25). Only a web page can be answered.
    if (retUrl.protocol !== "https:" && retUrl.protocol !== "http:") throw new Error("ret is not a web page");
  }
  catch (e) { if (bg) return needUI(); uiAlert(i18("dapp.bad", "Ignored a malformed signing request.")); return; }
  // The origin allowlist is the default guard. A user can opt to skip it (Settings → "Trust any site that
  // asks me to sign") — unknown origins then get a LOUDER confirm that names the origin, never a silent pass.
  const skipOriginCheck = localStorage.getItem("nado_skip_origin_check") === "1";
  const trustedOrigin = originAllowed(retUrl.origin);
  // SILENT signing needs the trusted site to be the one ASKING (see _referrerOrigin). Every autosign below reads
  // `silentOk`, never `trustedOrigin` alone — a crafted link naming a trusted `ret` gets the visible confirm.
  const fromRet = !!req.caller && req.caller === retUrl.origin;
  const silentOk = trustedOrigin && fromRet;
  if (!trustedOrigin && !skipOriginCheck) {
    if (bg) return needUI("untrusted");   // don't silently sign for an unknown site in a hidden frame — redirect so the warning shows
    uiAlert(i18("dapp.badOrigin", "Ignored a signing request for an unrecognised site.") + " (" + retUrl.origin + ")");
    return;
  }
  // In background mode the result is postMessaged to the game (parsed from the same "ok=1&…" string the
  // redirect would carry); otherwise it navigates back as before.
  // THE SIGNER FOR THIS SITE (shadow accounts): its private account when the user plays it privately (signerFor), else
  // the active account. INVARIANT: every signature and every address answered below uses `signer`, never state.wallet,
  // so a private game never sees or gets a signature from the wallet's real account.
  const signer = signerFor(retUrl.origin);
  const back = bg
    ? (params) => { const o = { nadoExecSign: 1 }; try { new URLSearchParams(params).forEach((v, k) => { o[k] = v; }); } catch (e) {} try { window.parent.postMessage(o, retUrl.origin); } catch (e) {} }
    : (params) => { const r = retUrl.href; location.href = r + (r.includes("?") ? "&" : "?") + params; };
  // A STALE GAME PAGE IS REFUSED (G6; see PAGE_CHAIN). A game builds its call with ITS OWN /protocol.js — the commitments
  // it hashes follow that module's VM — and the SDK names that chain in every request (nadodapp `chain`). A request for
  // another chain than this wallet's page is answered "reload", never signed. A request naming no chain comes from a
  // page older than the field (G6), which on a chain past generation 28 can only be a tab kept open across the reroll.
  if (call.chain !== undefined ? call.chain !== PAGE_CHAIN : Number(P.CHAIN_GENERATION || 0) >= 29) {
    back("ok=0&err=" + encodeURIComponent(i18("dapp.stalePage", "This game page is out of date for the network. Reload it and try again.").slice(0, 120)));
    return;
  }
  // an htlc_claim is value-free and can only pay THIS wallet, so it rides the same auto-sign switch as a
  // game move; everything else that moves or commits money always opens the visible confirm
  const claimSilently = !!call.htlc_claim && localStorage.getItem("nado_autosign_dapp") !== "0" && silentOk;
  if (bg && (call.connect || call.deposit || call.htlc_lock || call.htlc_refund || (call.htlc_claim && !claimSilently))) return needUI();   // sign-in / deposit / swap-lock always need the visible confirm
  if (call.connect) {   // lightweight "sign in": just return the wallet address, no transaction, no fee
    const c = await uiConfirm({
      title: i18("dapp.connectTitle", "Sign in"),
      body: i18("dapp.connectBody", "{app} wants your wallet address ({a}) to sign you in. No transaction — nothing moves.",
        { app: req.app, a: _abShort(signer.address) }),
      confirmText: i18("dapp.connect", "Sign in"),
    });
    back(c ? "ok=1&addr=" + signer.address : "ok=0");
    return;
  }
  // Everything below BUILDS A SIGNED TX, so adopt the relay's CURRENT chain_id first (a tx signed with a stale
  // chain_id is rejected "wrong chain id"; the boot initNetTag can still be racing). Sign-in (connect) above
  // needs no tx and must never be blocked by this /status fetch.
  await initNetTag().catch(() => {});
  if (call.bridge_claim) {   // CASH-OUT CLAIM: finish this wallet's own cash-out on L1 (see "CASH-OUT CLAIM")
    // No confirm, silent in the background signer: the claim is fee-exempt and consensus requires sender == addr, so it
    // can only move this wallet's own recorded cash-out into this wallet. The game names only a nonce; the record, its
    // amount and its proof are read from the exec node HERE, never taken from the request.
    const nonce = String((call.bridge_claim || {}).nonce || "");
    if (!/^[0-9]{1,20}$/.test(nonce)) { back("ok=0&err=bad+claim"); return; }
    try {
      const d = await fetchCashOuts();
      const r = d ? await claimCashOuts(d, { only: nonce }) : { submitted: 0, err: "exec node unreachable" };
      back(r.submitted ? "ok=1&txid=" + r.txid + "&addr=" + signer.address
                       : "ok=0&err=" + encodeURIComponent(String(r.err || "nothing to claim").slice(0, 80)));
    } catch (e) { back("ok=0&err=" + encodeURIComponent(String(e.message || e).slice(0, 80))); }
    return;
  }
  if (call.deposit) {   // BRIDGE DEPOSIT: move the user's OWN L1 funds into their OWN exec balance (safe, bounded — no third-party recipient)
    let amt; try { amt = BigInt(call.deposit.amount); } catch (e) { back("ok=0&err=bad+amount"); return; }
    if (amt <= 0n) { back("ok=0"); return; }
    const okc = await uiConfirm({
      title: i18("dapp.depTitle", "Deposit to the exec layer"),
      body: i18("dapp.depBody", "{app}: move {n} NADO from your L1 balance into your execution-layer balance so you can stake it — it stays yours.",
        { app: req.app, n: rawToNado(amt) }),
      rows: [{ k: i18("dapp.amount", "Amount"), v: rawToNado(amt) + " NADO" }],
      confirmText: i18("dapp.deposit", "Deposit"),
    });
    if (!okc) { back("ok=0"); return; }
    try {
      const { res, tx } = await submitResilient(async () => {
        const latest = await getLatestBlock();
        if (!latest) throw new Error("relay unavailable");
        const draft = { sender: signer.address, recipient: "bridge", amount: amt, timestamp: nowSeconds(),
          data: "", nonce: randNonce(), public_key: signer.publicKey, max_block: latest.block_number + TX_TARGET_MARGIN,
          min_block: guardFrom(latest.block_number), chain_id: CHAIN_ID };
        return finalizeTransaction(draft, signer, MIN_TX_FEE);
      });
      back(res && res.data && res.data.result ? "ok=1&txid=" + tx.txid + "&addr=" + signer.address
                                       : "ok=0&err=" + encodeURIComponent(((res && res.data && res.data.message) || "rejected").slice(0, 80)));
    } catch (e) { back("ok=0&err=" + encodeURIComponent(String(e.message || e).slice(0, 80))); }
    return;
  }
  if (call.htlc_lock) {   // ATOMIC-SWAP LOCK: escrow L1 NADO under a SHA-256 hashlock for a named claimant.
    // This is the NADO leg of a cross-chain swap. It lives on L1 because L1 verifies SHA-256 natively, so
    // this lock and the foreign chain's lock carry the SAME hashlock and one secret opens both.
    const L = call.htlc_lock || {};
    let amt; try { amt = BigInt(L.amount); } catch (e) { back("ok=0&err=bad+amount"); return; }
    const claimant = String(L.claimant || ""), hashlock = String(L.hashlock || "").toLowerCase();
    const blocks = Math.floor(Number(L.blocks) || 0);
    if (!ADDR_RE_I.test(claimant) || !/^[0-9a-f]{64}$/.test(hashlock) || amt <= 0n || !(blocks > 0)) {
      back("ok=0&err=bad+swap+lock"); return;
    }
    const okc = await uiConfirm({
      title: i18("dapp.swapTitle", "Lock NADO for an atomic swap"),
      body: i18("dapp.swapBody", "{app} is asking you to escrow {n} NADO on the main chain. Only someone who knows the swap secret can take it, and only before it expires — after that you reclaim it yourself.", { app: req.app, n: rawToNado(amt) }),
      rows: [{ k: i18("dapp.amount", "Amount"), v: rawToNado(amt) + " NADO" },
             { k: i18("dapp.swapClaimant", "Claimable by"), v: claimant },
             { k: i18("dapp.swapHash", "Hashlock"), v: hashlock.slice(0, 20) + "…" },
             { k: i18("dapp.swapExpiry", "You can reclaim after"), v: blocks + " blocks" }],
      confirmText: i18("dapp.swapLock", "Lock"),
    });
    if (!okc) { back("ok=0"); return; }
    try {
      const { res, tx } = await submitResilient(async () => {
        const latest = await getLatestBlock();
        if (!latest) throw new Error("relay unavailable");
        const target = latest.block_number + TX_TARGET_MARGIN;
        return buildTransferTx(signer, "htlc_lock", amt, MIN_TX_FEE, target,
                               { claimant, hashlock, expiry: target + blocks }, nowSeconds());
      });
      back(res && res.data && res.data.result ? "ok=1&txid=" + tx.txid + "&addr=" + signer.address
                                       : "ok=0&err=" + encodeURIComponent(((res && res.data && res.data.message) || "rejected").slice(0, 80)));
    } catch (e) { back("ok=0&err=" + encodeURIComponent(String(e.message || e).slice(0, 80))); }
    return;
  }
  if (call.htlc_refund) {   // ATOMIC-SWAP REFUND: reclaim this wallet's own expired L1 lock
    const hid = String((call.htlc_refund || {}).htlc_id || "");
    let doc = null;
    try { doc = (await rpcJSON("/get_htlc?id=" + encodeURIComponent(hid))).htlc; } catch (e) {}
    if (!doc) { back("ok=0&err=" + encodeURIComponent("no such swap lock")); return; }
    if (doc.sender !== signer.address) { back("ok=0&err=" + encodeURIComponent("that lock was not funded by this wallet")); return; }
    const okr = await uiConfirm({
      title: i18("dapp.swapRefundTitle", "Reclaim an expired swap lock"),
      body: i18("dapp.swapRefundBody", "{app} is asking you to take back {n} NADO from an atomic-swap lock that has expired unclaimed.", { app: req.app, n: rawToNado(BigInt(doc.amount)) }),
      rows: [{ k: i18("dapp.amount", "Amount"), v: rawToNado(BigInt(doc.amount)) + " NADO" }, { k: i18("dapp.swapLockId", "Lock"), v: hid.slice(0, 20) + "…" }],
      confirmText: i18("dapp.swapRefund", "Reclaim"),
    });
    if (!okr) { back("ok=0"); return; }
    try {
      const { res, tx } = await submitResilient(async () => {
        const latest = await getLatestBlock();
        if (!latest) throw new Error("relay unavailable");
        return buildTransferTx(signer, "htlc_refund", 0n, 0, latest.block_number + TX_TARGET_MARGIN, { htlc_id: hid }, nowSeconds());
      });
      back(res && res.data && res.data.result ? "ok=1&txid=" + tx.txid + "&addr=" + signer.address
                                       : "ok=0&err=" + encodeURIComponent(((res && res.data && res.data.message) || "rejected").slice(0, 80)));
    } catch (e) { back("ok=0&err=" + encodeURIComponent(String(e.message || e).slice(0, 80))); }
    return;
  }
  if (call.htlc_claim) {   // ATOMIC-SWAP CLAIM: take an L1 HTLC's NADO with the secret. Reveals the secret on chain.
    const L = call.htlc_claim || {};
    const hid = String(L.htlc_id || ""), preimage = String(L.preimage || "").toLowerCase();
    if (!/^[0-9a-f]{16,}$/.test(hid) || !/^[0-9a-f]{64}$/.test(preimage)) { back("ok=0&err=bad+swap+claim"); return; }
    let doc = null;
    try { doc = (await rpcJSON("/get_htlc?id=" + encodeURIComponent(hid))).htlc; } catch (e) {}
    if (!doc) { back("ok=0&err=" + encodeURIComponent("no such swap lock")); return; }
    if (doc.claimant !== signer.address) { back("ok=0&err=" + encodeURIComponent("that lock is claimable by " + doc.claimant.slice(0, 12) + "…, not this wallet")); return; }
    if ((await _sha256hex(Uint8Array.from(preimage.match(/../g), (x) => parseInt(x, 16)))) !== String(doc.hashlock).toLowerCase()) { back("ok=0&err=" + encodeURIComponent("secret does not match the lock's hashlock")); return; }
    const okc = (bg && claimSilently) || await uiConfirm({
      title: i18("dapp.swapClaimTitle", "Claim NADO from an atomic swap"),
      body: i18("dapp.swapClaimBody", "{app} is asking you to claim {n} NADO escrowed for you on the main chain. This PUBLISHES the swap secret — the other side of the swap becomes claimable by your counterparty the moment it lands.", { app: req.app, n: rawToNado(BigInt(doc.amount)) }),
      rows: [{ k: i18("dapp.amount", "Amount"), v: rawToNado(BigInt(doc.amount)) + " NADO" },
             { k: i18("dapp.swapLockId", "Lock"), v: hid.slice(0, 20) + "…" },
             { k: i18("dapp.swapExpiry2", "Claimable until block"), v: String(doc.expiry) }],
      confirmText: i18("dapp.swapClaim", "Claim"),
    });
    if (!okc) { back("ok=0"); return; }
    try {
      const { res, tx } = await submitResilient(async () => {
        const latest = await getLatestBlock();
        if (!latest) throw new Error("relay unavailable");
        return buildTransferTx(signer, "htlc_claim", 0n, 0, latest.block_number + TX_TARGET_MARGIN,
                               { htlc_id: hid, preimage }, nowSeconds());
      });
      back(res && res.data && res.data.result ? "ok=1&txid=" + tx.txid + "&addr=" + signer.address
                                       : "ok=0&err=" + encodeURIComponent(((res && res.data && res.data.message) || "rejected").slice(0, 80)));
    } catch (e) { back("ok=0&err=" + encodeURIComponent(String(e.message || e).slice(0, 80))); }
    return;
  }
  // decode {$big} recursively so 256-bit args (commit hashes) rebuild as BigInt anywhere in the payload
  const decodeDeep = (v) => Array.isArray(v) ? v.map(decodeDeep)
    : (v && typeof v === "object") ? ("$big" in v ? BigInt(v.$big) : Object.fromEntries(Object.keys(v).map((k) => [k, decodeDeep(v[k])])))
    : v;
  // the dApp may send a FULL blob payload (call.blob) or the legacy {cid,method,args} call shape
  const blob = decodeDeep(call.blob || { op: "call", contract: call.cid, method: call.method, args: call.args || [] });
  if (call.ns && call.ns !== "default" && blob.ns === undefined) blob.ns = call.ns;
  // ONE APPROVAL, TWO STEPS (`then`, nadodapp signBlob opts.then): a dApp action that is two transactions — the NFT
  // mint and its royalty registration — signs both from this one confirm instead of a second popup minutes later, which
  // is how creators lost their royalty (2026-11-04). The follow-up is held to a VALUE-FREE contract call: no value, no
  // asset, no amount, no recipient. So nothing it does can move money the confirm did not show. It is shown as its own
  // row, it always needs the visible confirm (never autosign, never the hidden frame), and it is submitted only after
  // the first transaction is accepted.
  let thenBlob = null;
  if (call.then !== undefined) {
    thenBlob = decodeDeep(call.then);
    const okThen = thenBlob && typeof thenBlob === "object" && thenBlob.op === "call" && typeof thenBlob.contract === "string"
      && typeof thenBlob.method === "string" && Array.isArray(thenBlob.args)
      && ["value", "asset", "amount", "to", "spender"].every((k) => thenBlob[k] === undefined);
    if (!okThen) { back("ok=0&err=" + encodeURIComponent("bad follow-up call")); return; }
    if (call.ns && call.ns !== "default" && thenBlob.ns === undefined) thenBlob.ns = call.ns;
    if (bg) return needUI();
  }
  // AUDIT FIX: show the REAL action (op + key fields), never just the dApp's free-text label, so the confirm can't be spoofed
  const rows = [{ k: i18("dapp.action", "Action"), v: String(blob.op || "call") }];
  if (blob.contract) rows.push({ k: i18("dapp.contract", "Contract"), v: String(blob.contract).slice(0, 22) });
  if (blob.method)   rows.push({ k: i18("dapp.method", "Method"), v: String(blob.method) });
  if (blob.game !== undefined)  rows.push({ k: i18("dapp.game", "Game"), v: String(blob.game) });
  try { if (blob.stake  !== undefined) rows.push({ k: i18("dapp.stake", "Stake"),  v: rawToNado(BigInt(blob.stake)) + " NADO" }); } catch (e) {}
  // SHOW WHERE IT GOES (audit 2026-09-25): an asset_transfer used to show "Amount N NADO" and nothing else — not the
  // recipient, not which asset, and in the wrong unit. Every op's counterparty and asset are rows now.
  const _assetId = blob.asset ? String(blob.asset) : "";
  const _unit = (v) => _assetId ? String(v) + " " + i18("dapp.assetUnits", "units of asset {a}", { a: _assetId.slice(0, 12) + "…" })
                                : rawToNado(BigInt(v)) + " NADO";
  try { if (blob.amount !== undefined && blob.amount) rows.push({ k: i18("dapp.amount", "Amount"), v: _unit(blob.amount) }); } catch (e) {}
  if (_assetId) rows.push({ k: i18("dapp.asset", "Asset"), v: _assetId });
  if (blob.to !== undefined) rows.push({ k: i18("dlg.to", "To"), v: String(blob.to) });
  if (blob.spender !== undefined) rows.push({ k: i18("dapp.spender", "Spender"), v: String(blob.spender) });
  if (Array.isArray(blob.args) && blob.args.length)
    rows.push({ k: i18("dapp.args", "Arguments"), v: blob.args.map((a) => typeof a === "bigint" ? a.toString() : JSON.stringify(a)).join(", ").slice(0, 200) });
  // A `call` can carry VALUE — real NADO escrowed from YOUR exec balance into the contract. Show it prominently
  // (it can't be spoofed by the dApp's label) so signing a staking call is always an informed choice.
  let escrow = 0n; try { escrow = blob.value ? BigInt(blob.value) : 0n; } catch (e) { escrow = 0n; }
  if (escrow > 0n) rows.push({ k: i18("dapp.escrows", "Escrows from your exec balance"), v: _unit(escrow) });
  if (thenBlob) rows.push({ k: i18("dapp.then", "Then, in the same approval"),
    v: (String(thenBlob.contract).slice(0, 22) + " · " + thenBlob.method + "(" + thenBlob.args.map((a) => typeof a === "bigint" ? a.toString() : JSON.stringify(a)).join(", ") + ")").slice(0, 240) });
  // AUTOSIGN (opt-in): value-free contract calls from APPROVED game origins (chess moves, settles, reveals —
  // nothing escrows, nothing moves beyond the network fee) can sign+submit without the confirm tap, so a game
  // isn't interrupted on every action. Anything that moves NADO (value/deposit/withdraw) ALWAYS confirms.
  const AUTOSIGN_KEY = "nado_autosign_dapp";
  const valueFree = escrow === 0n && (blob.op || "call") === "call" && blob.amount === undefined && !call.confirm;
  // BET CAP: a `call` that escrows NADO (a slot spin, a small bet) can also auto-sign — but ONLY up to a
  // user-set ceiling, so a game can never quietly drain more than you allow. 0 (default) = always confirm
  // bets. The escrow is from the bounded EXEC/playable balance, never L1, and only from trusted origins.
  let betCap = 0n; try { betCap = BigInt(localStorage.getItem("nado_autosign_bet_cap_raw") || "0"); } catch (e) { betCap = 0n; }
  // The cap is in NADO raw units, so an ASSET-valued call never rides it (it would pull cap-many units of any token).
  const smallBet = silentOk && !_assetId && escrow > 0n && escrow <= betCap && (blob.op || "call") === "call" && blob.amount === undefined && !call.confirm;
  const submitBlob = async () => {
    const { res, tx } = await submitResilient(async () => {
      const latest = await getLatestBlock();
      if (!latest) throw new Error("relay unavailable");
      return buildBlobTx(signer, blob, latest.block_number + 300, MIN_TX_FEE, nowSeconds(), guardFrom(latest.block_number));
    });
    if (!(res && res.data && res.data.result)) { back("ok=0&err=" + encodeURIComponent(((res && res.data && res.data.message) || "rejected").slice(0, 80))); return; }
    if (!thenBlob) { back("ok=1&txid=" + tx.txid + "&addr=" + signer.address); return; }
    // the follow-up (`then`): the first is accepted whatever happens here, so a failed follow-up still answers ok=1,
    // naming its error in err2 for the dApp to offer the step again (nft.js: Register on the NFT's page)
    let tail = "";
    try {
      const r2 = await submitResilient(async () => {
        const latest = await getLatestBlock();
        if (!latest) throw new Error("relay unavailable");
        return buildBlobTx(signer, thenBlob, latest.block_number + 300, MIN_TX_FEE, nowSeconds(), guardFrom(latest.block_number));
      });
      tail = r2.res && r2.res.data && r2.res.data.result ? "&txid2=" + r2.tx.txid
        : "&err2=" + encodeURIComponent(((r2.res && r2.res.data && r2.res.data.message) || "rejected").slice(0, 80));
    } catch (e) { tail = "&err2=" + encodeURIComponent(String(e.message || e).slice(0, 80)); }
    back("ok=1&txid=" + tx.txid + tail + "&addr=" + signer.address);
  };
  // AUTOSIGN IS DEFAULT-ON for value-free moves (user ask: zero friction for non-monetary actions). Only
  // an explicit "0" (turned off in Settings) disables it. Anything moving NADO never autosigns.
  // never autosign for an origin that isn't on the trusted allowlist (even if the user enabled skip) —
  // an untrusted site always gets an explicit confirm that names it.
  const autosignOn = localStorage.getItem(AUTOSIGN_KEY) !== "0" && silentOk;
  // AUTO-SIGN EVERYTHING (opt-in): sign ANY contract call from a trusted game \u2014 bets included \u2014 with no
  // tap. Off by default; the user turns it on in Settings or straight from a sign dialog. Untrusted
  // origins are still never auto-signed.
  // Held to what its label promises — exec-layer contract CALLS — so it never signs an asset_transfer, asset_approve
  // or transfer_contract, and never an asset-valued call (audit 2026-09-25).
  const autosignAll = localStorage.getItem("nado_autosign_all") === "1" && silentOk && (blob.op || "call") === "call" && !_assetId;
  if (!thenBlob && (autosignAll || (valueFree && autosignOn) || smallBet)) {   // two steps always confirm (thenBlob)
    if (!bg) signSplash(req.app);   // full-screen "signing\u2026" cover so the dashboard never flashes before the bounce (not needed in a hidden frame)
    try { await submitBlob(); } catch (e) { back("ok=0&err=" + encodeURIComponent(String(e.message || e).slice(0, 80))); }
    return;
  }
  if (bg) return needUI();   // this call needs a manual confirm \u2014 can't show a dialog in a hidden frame \u2192 redirect
  const okc = await uiConfirm({
    title: i18("dapp.title", "Sign a contract call"),
    // AN ASSET-VALUED CALL ESCROWS UNITS OF THAT ASSET, not NADO (live NFT walk 2026-11-02: listing one edition read
    // "It ESCROWS 0.0000000001 NADO" — the edition count printed as raw NADO). The rows already used _unit; the
    // sentence above them must say the same thing.
    body: escrow > 0n && _assetId
      ? i18("dapp.bodyAsset", "{app} wants to sign & submit this from your wallet ({a}). It ESCROWS {v} from your exec balance into the contract (no L1 funds move beyond the network fee).",
          { app: req.app, a: _abShort(signer.address), v: _unit(escrow) })
      : escrow > 0n
      ? i18("dapp.bodyValue", "{app} wants to sign & submit this from your wallet ({a}). It ESCROWS {v} NADO from your exec balance into the contract (no L1 funds move beyond the network fee).",
          { app: req.app, a: _abShort(signer.address), v: rawToNado(escrow) })
      : i18("dapp.body2", "{app} wants to sign & submit this from your wallet ({a}). It moves no L1 funds beyond the network fee.",
          { app: req.app, a: _abShort(signer.address) }),
    rows,
    // A trusted site's name in `ret` is not proof the site asked: say so when the caller is not that site.
    warn: (trustedOrigin && !fromRet) ? i18("dapp.notFromSite", "This request did not come from {site} itself — a link or another page opened it. Sign only if you just asked {site} for this.", { site: retUrl.origin }) : undefined,
    // One opt-in on every trusted-game dialog: auto-sign ALL exec-layer calls from now on. These only ever
    // escrow from your playable (exec/VM) balance — never your L1 wallet — so ticking it lets bets/spins and
    // moves alike sign with no tap. Only shown for trusted origins.
    checkbox: silentOk ? { label: i18("dapp.autoExecOptIn", "Auto-sign exec-layer game calls from now on (escrow from your playable balance, never L1)"), checked: false } : null,
    confirmText: i18("dapp.sign", "Sign & submit"),
  });
  if (!okc) { back("ok=0"); return; }
  if (silentOk && modalCheckValue()) { try { localStorage.setItem("nado_autosign_all", "1"); } catch (e) {} }
  try {
    // short expiry; flexible landing mines it in the next produced block. submitResilient re-signs + resubmits
    // on the rare hedged "Invalid signature" rejection so a contract call isn't lost to a bad signature draw.
    await submitBlob();
  } catch (e) { back("ok=0&err=" + encodeURIComponent(String(e.message || e).slice(0, 80))); }
}

function wireAutosignToggle() {
  const el = $("autosignDapp");
  if (!el) return;
  el.checked = localStorage.getItem("nado_autosign_dapp") !== "0";   // default ON for value-free moves
  el.onchange = () => { try { localStorage.setItem("nado_autosign_dapp", el.checked ? "1" : "0"); } catch (e) {} };
  const bs = $("bgSign");
  if (bs) {
    bs.checked = localStorage.getItem("nado_bg_sign") !== "0";   // default ON: silent background signing
    bs.onchange = () => { try { localStorage.setItem("nado_bg_sign", bs.checked ? "1" : "0"); } catch (e) {} };
  }
  const so = $("skipOriginCheck");
  if (so) {
    so.checked = localStorage.getItem("nado_skip_origin_check") === "1";
    so.onchange = () => { try { localStorage.setItem("nado_skip_origin_check", so.checked ? "1" : "0"); } catch (e) {} };
  }
  renderAllowedOrigins();
  const aoBtn = $("btnAddOrigin"), aoIn = $("allowedOriginInput");
  if (aoBtn && aoIn) {
    const add = () => {
      const o = normalizeOrigin(aoIn.value);
      if (!o) { uiAlert(i18("settings.badSite", "Enter a valid https site, e.g. https://site.example")); return; }
      const list = userAllowedOrigins(); if (!list.includes(o)) list.push(o);
      saveUserAllowedOrigins(list); aoIn.value = ""; renderAllowedOrigins();
    };
    aoBtn.onclick = add;
    aoIn.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } };
  }
  const aa = $("autosignAll");
  if (aa) {
    aa.checked = localStorage.getItem("nado_autosign_all") === "1";
    aa.onchange = () => { try { localStorage.setItem("nado_autosign_all", aa.checked ? "1" : "0"); } catch (e) {} };
  }
  const bc = $("autosignBetCap");
  if (bc) {
    try { const raw = localStorage.getItem("nado_autosign_bet_cap_raw"); bc.value = raw && raw !== "0" ? rawToNado(BigInt(raw)) : ""; } catch (e) {}
    bc.onchange = () => { try { const r = nadoToRaw(bc.value); localStorage.setItem("nado_autosign_bet_cap_raw", r ? r.toString() : "0"); } catch (e) {} };
  }
}
// signSplash: a full-screen cover shown the instant we decide to auto-sign, so the wallet dashboard never
// flashes before we submit + bounce back to the game. Removed automatically when the page unloads.
function signSplash(app) {
  try {
    if (document.getElementById("signSplash")) return;
    const d = document.createElement("div");
    d.id = "signSplash";
    d.style.cssText = "position:fixed;inset:0;z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:radial-gradient(700px 400px at 50% 40%,rgba(0,173,147,.14),#0b0f14 70%);color:#e6edf3;font:600 15px system-ui";
    d.innerHTML = '<div style="width:44px;height:44px;border:3px solid #243140;border-top-color:#00c9a7;border-radius:50%;animation:ssspin .8s linear infinite"></div>'
      + '<div>🔏 Signing your ' + (app ? String(app).replace(/[<>&]/g, "") + " " : "") + 'move…</div>'
      + '<div style="font-size:12px;color:#93a1b0">back to the game in a moment</div>'
      + '<style>@keyframes ssspin{to{transform:rotate(360deg)}}</style>';
    document.body.appendChild(d);
  } catch (e) {}
}
// The owner has SEEN a backup: they opened Reveal / export, or downloaded the key file. That, and only
// that, retires the first-visit note — never a timer, never a dismiss button that hides the one fact a
// newcomer must hear once (the coins are real and the key is the only way back to them).
function markBackupSeen() {
  try { localStorage.setItem(LS_BACKUP_DONE, "1"); } catch (e) {}
  show("autoWalletNote", false);
}
function renderAutoWalletNote() {
  const el = $("autoWalletNote");
  if (!el) return;
  let auto = false, seen = false;
  try { auto = localStorage.getItem(LS_AUTO_WALLET) === "1"; seen = localStorage.getItem(LS_BACKUP_DONE) === "1"; } catch (e) {}
  if (!auto || seen) { show("autoWalletNote", false); return; }
  el.innerHTML = escapeHtml(i18("onboard.autoNote",
      "This wallet was created for you on this device. Back up its recovery phrase before it earns anything you would miss."))
    + ' <a href="#" id="autoWalletBackup">' + escapeHtml(i18("onboard.autoNoteLink", "Show backup")) + '</a>'
    // THE FIRST-RUN DOOR TO IMPORT: a person who already owns a wallet lands HERE holding an auto-created one. Without
    // this link their only way to their own key was Settings -> Forget wallet (destroy this one first).
    + ' · <a href="#" id="autoWalletImport">' + escapeHtml(i18("onboard.autoNoteImport", "I already have a wallet")) + '</a>';
  const imp = $("autoWalletImport");
  if (imp) imp.onclick = (e) => { e.preventDefault(); openImportExisting(); };
  const a = $("autoWalletBackup");
  if (a) a.onclick = (e) => {
    e.preventDefault();
    const d = $("walReveal");
    if (d) { d.open = true; d.scrollIntoView({ block: "start", behavior: "smooth" }); }
    markBackupSeen();
  };
  show("autoWalletNote", true);
}

function showWalletUI() {
  try { renderDeviceStatus(); } catch (e) {}          // mining page: what this device proved (device attestation)
  try { nodeAttestInit(); } catch (e) {}              // mining page: "Attest a node you run" (ops/node_attest)
  show("booting", false);
  wireAutosignToggle();
  show("onboard", false);
  show("savePrompt", false);
  show("unlockCard", false);
  show("tabbar", true);
  renderAutoWalletNote();
  hdSync();                                          // anchor the HD layer to the loaded wallet (Main on a fresh load)
  state._authReady = null;                           // a (re)loaded wallet: find its signer afresh (authReady)
  authReady().then(() => { renderAccountBar(); renderAuth(); if (state.wallet) { setAddrBox($("walAddr"), state.wallet.address, true); $("recvAddr").textContent = state.wallet.address; } }).catch(() => {});
  renderAccountBar();
  setAddrBox($("walAddr"), state.wallet.address, true);   // the ACTIVE account's address — short, tap for all; ↗ opens its Explore view
  // The "Reveal / export private key" section is the BACKUP surface — always the MASTER seed + phrase, which
  // recovers EVERY derived account (a per-account child key would only restore that one address).
  const masterSeed = masterSeedOf() || state.wallet.privateKey;
  $("walPriv").textContent = masterSeed;
  if ($("walMnemonic")) {
    $("walMnemonic").textContent = "…";
    seedToMnemonic(hexToBytes(masterSeed))
      .then((m) => { $("walMnemonic").textContent = m; })
      .catch(() => { $("walMnemonic").textContent = i18("save.mnemonicErr", "(recovery phrase unavailable)"); });
  }
  $("recvAddr").textContent = state.wallet.address;
  const _urlTab = location.pathname.replace(/^\/+/, "");   // deep link: /aliases, /messages, …
  showTab(TAB_NAMES.has(_urlTab) ? _urlTab : (state.activeTab || "wallet"));
  if (_urlTab === "explore") {   // /explore?q=<address|alias|block|txid> (forum profiles link here) pre-runs a search
    const _q = (new URLSearchParams(location.search).get("q") || "").trim();
    if (_q && $("exQ")) {
      $("exQ").value = _q;
      exSearch().catch(() => {});
      try { history.replaceState(null, "", "/explore"); } catch (e) {}   // scrub the param once consumed
    }
  }
  msgInitBackground().catch(() => {});   // derive identity + poll so the Messages badge works anywhere
  resumePendingPay();   // if a #pay link was opened before this wallet existed, prefill the Send now
  resumePendingClaim(); // if a #claim link was opened before this wallet existed, receive the banknote now
  renderInviteBanner(); // a pending #invite link: say what is waiting and the next step (claimed from pollOnce)
  resumePendingForumLogin(); // if the forum bounced us here to sign a login challenge, prompt + sign now
  resumePendingLandLogin();  // the same for Land (land.nadochain.com)
  resumePendingExecSign();   // if a dApp (e.g. coinflip) bounced us here to sign a contract call, prompt + sign
}

function adoptWallet(w, { needsSavePrompt }) {
  if (needsSavePrompt) {
    pendingWallet = w;
    $("newPriv").textContent = w.privateKey;
    $("newMnemonic").textContent = "…";
    seedToMnemonic(hexToBytes(w.privateKey))
      .then((m) => { $("newMnemonic").textContent = m; })
      .catch(() => { $("newMnemonic").textContent = i18("save.mnemonicErr", "(recovery phrase unavailable)"); });
    $("newAddr").textContent = w.address;
    $("ackSave").checked = false;
    $("btnConfirmSave").disabled = true;
    // fresh save screen -> restart the onboarding pulse chain at the Download button
    $("btnDlKeySave").classList.add("pulse-ready");
    $("ackSave").classList.remove("pulse-ready");
    show("onboard", false);
    show("savePrompt", true);
  } else {
    state.wallet = w;
    persistWallet(w);
    // AN IMPORTED WALLET IS NOT AN AUTO-CREATED ONE: the "created for you on this device" backup hint must go
    try { localStorage.removeItem(LS_AUTO_WALLET); } catch (e) {}
    showWalletUI();
    walletAdopted();
    log("info", i18("log.walletLoaded", "Wallet loaded: {a}", {a: w.address}));
    refreshDashboard().catch(() => {});
  }
}
// AFTER A WALLET IS ADOPTED IN-PAGE (restore from Settings, or the save screen's Continue). Forget stops mining and with
// it the poll loop, and nothing restarted it: a restored wallet's dashboard froze — measured 2026-09-28 in the gen-28
// legacy-claim walk, "0 NADO" for 5 minutes after its claimed coins had landed, until a page reload — and the person was
// left on the Settings tab they imported from. Show them their wallet, live.
function walletAdopted() {
  if (!state.pollTimer) startPollLoop();                 // idempotent; the boot path starts it the same way
  showTab("wallet");
}

/* ----------------------------------------------------------------------------------------------
 * In-page self-test — proves byte-for-byte compatibility with the node's Python.
 * Vectors generated from the live repo (hashing.py / ops/*.py / signatures.py).
 * -------------------------------------------------------------------------------------------- */
const VEC = {
  hash_register_list: "9d34a3f6039828c1a02847f121cb7b57f26fc0573f38a4b164b1039711cd26cb",
  checksum_string_size2: "f962",
  checksum_body: "18c3afa286439e7ebcb284710dbd4ae42bdaf21b80",
  make_address_pub: "96381e3725f85cfe0ab8de17623957b4565ca9b04d37b903075f2723600c21e3",
  make_address_out: "b0e88ff36b8f854399837798697113f59078b55bcbf4ec9a6b",
  hash_link_a_b: "d803f13f94cb4546f8f9d50368dfbb44ea46aa3db56fecfa2570a3ebf90f3a13",
  torture_canonical: "{\"a\":\"h\\u00e9llo \\\"x\\\"\\n\\t/end\",\"m\":[3,2,{\"big\":12345678901234567890,\"k\":true}],\"n\":null,\"unicode_key_\\u00fc\":\"\\u2603 snowman\",\"z\":1}",
  torture_hash: "69029840259d7c85d5c3e61f09abc352d0554c9b4320ef7d59bb6942647b840c",
  bigobj_canonical: "{\"amount\":99999999999999999999,\"x\":9007199254740993}",
  bigobj_hash: "8a09e2d0782c39dd1522f8a83c5338d2960d1b9710ec5c18e66d6cc20354de20",
  fixed_priv: "4d3c2b1a4d3c2b1a4d3c2b1a4d3c2b1a4d3c2b1a4d3c2b1a4d3c2b1a4d3c2b1a", // 32-byte ML-DSA-44 seed
  // Tx vectors carry NO signature (ML-DSA is hedged); only txid/canonical are comparable.
  // REGENERATE via tools/gen_selftest_vectors.py after ANY field/format/tag/chain_id change.
  register_tx: {"sender": "f2565151bc281b6c03b5de04be1396f44333e033b4c07935bd", "amount": 0, "timestamp": 1700000000, "data": "", "nonce": "fixednonc", "public_key": "1e9f9f319a9ee0f98b3147a67dca40e7296d5e847b34ad683692f39264379f38", "max_block": 12345, "chain_id": "betanet-9", "fee": 0, "recipient": "register", "txid": "a91135068ba8940ce1e57ad34d485de16704622f9cd1c3ba89e7e1de76f4342a"},
  register_canonical: "{\"amount\":0,\"chain_id\":\"betanet-9\",\"data\":\"\",\"fee\":0,\"max_block\":12345,\"nonce\":\"fixednonc\",\"public_key\":\"1e9f9f319a9ee0f98b3147a67dca40e7296d5e847b34ad683692f39264379f38\",\"recipient\":\"register\",\"sender\":\"f2565151bc281b6c03b5de04be1396f44333e033b4c07935bd\",\"timestamp\":1700000000}",
  heartbeat_tx: {"sender": "f2565151bc281b6c03b5de04be1396f44333e033b4c07935bd", "amount": 0, "timestamp": 1700000000, "data": "", "nonce": "fixednonc", "public_key": "1e9f9f319a9ee0f98b3147a67dca40e7296d5e847b34ad683692f39264379f38", "max_block": 12345, "chain_id": "betanet-9", "fee": 0, "recipient": "heartbeat", "epoch": 205, "txid": "71f6a274c3b728940c4c3cd46a20626e5ee5394d7489a8b9160bdb6271d7b870"},
  heartbeat_canonical: "{\"amount\":0,\"chain_id\":\"betanet-9\",\"data\":\"\",\"epoch\":205,\"fee\":0,\"max_block\":12345,\"nonce\":\"fixednonc\",\"public_key\":\"1e9f9f319a9ee0f98b3147a67dca40e7296d5e847b34ad683692f39264379f38\",\"recipient\":\"heartbeat\",\"sender\":\"f2565151bc281b6c03b5de04be1396f44333e033b4c07935bd\",\"timestamp\":1700000000}",
  transfer_tx: {"sender": "f2565151bc281b6c03b5de04be1396f44333e033b4c07935bd", "amount": 123456, "timestamp": 1700000000, "data": "hello world", "nonce": "fixednonc", "public_key": "1e9f9f319a9ee0f98b3147a67dca40e7296d5e847b34ad683692f39264379f38", "max_block": 12345, "chain_id": "betanet-9", "fee": 1000, "recipient": "6a7a7a6d26040d8d53ce66343a47347c9b79e814c6c2ad7b3e", "txid": "99ef7e971b40d28739b5f78d7ddf9f4f791ee7f51522c49279bc558fd38b5a16"},
  transfer_canonical: "{\"amount\":123456,\"chain_id\":\"betanet-9\",\"data\":\"hello world\",\"fee\":1000,\"max_block\":12345,\"nonce\":\"fixednonc\",\"public_key\":\"1e9f9f319a9ee0f98b3147a67dca40e7296d5e847b34ad683692f39264379f38\",\"recipient\":\"6a7a7a6d26040d8d53ce66343a47347c9b79e814c6c2ad7b3e\",\"sender\":\"f2565151bc281b6c03b5de04be1396f44333e033b4c07935bd\",\"timestamp\":1700000000}",
};

function bodyOf(tx) {
  const b = {};
  for (const k of Object.keys(tx)) if (k !== "txid" && k !== "signature") b[k] = tx[k];
  return b;
}

async function runSelfTest() {   // async: its sign round-trips go through the signing worker (finalizeTransaction)
  const cases = [];
  const add = (name, got, want) => cases.push({ name, pass: got === want, got, want });

  add("blake2b_hash([DOMAIN_REGISTER, prefix+'TEST', 5])", blake2bHash([DOMAIN_REGISTER, ADDR_PREFIX + "TEST", 5]), VEC.hash_register_list);
  add("blake2b_hash(addr_body, size=2)", blake2bHash(ADDR_PREFIX + VEC.checksum_body, 2), VEC.checksum_string_size2);
  add("make_address(pubkey)", makeAddress(VEC.make_address_pub), VEC.make_address_out);
  add("blake2b_hash_link('a','b')", blake2bHashLink("a", "b"), VEC.hash_link_a_b);

  // canonical encoding torture (ensure_ascii + sorting + bool + BigInt > 2^53)
  const torture = { z: 1, a: 'héllo "x"\n\t/end', m: [3, 2, { k: true, big: 12345678901234567890n }], n: null, "unicode_key_ü": "☃ snowman" };
  add("canonical(torture obj)", canonicalize(torture), VEC.torture_canonical);
  add("blake2b_hash(torture obj)", blake2bHash(torture), VEC.torture_hash);
  const bigobj = { amount: 99999999999999999999n, x: 9007199254740993n };
  add("canonical(BigInt > 2^53)", canonicalize(bigobj), VEC.bigobj_canonical);
  add("blake2b_hash(BigInt obj)", blake2bHash(bigobj), VEC.bigobj_hash);

  // key derivation — ML-DSA-44 keygen is deterministic from the 32-byte seed.
  const kpA = keypairFromPriv(VEC.fixed_priv);
  const kpB = keypairFromPriv(VEC.fixed_priv);
  add("ML-DSA-44 keygen deterministic (same seed → same pubkey)", kpA.publicKey, kpB.publicKey);
  add("ML-DSA-44 public key is 1312 bytes", String(kpA.publicKey.length / 2), "1312");
  add("address derives from ML-DSA-44 pubkey", makeAddress(kpA.publicKey), kpA.address);

  // canonical bodies (full body incl. public_key) — exercises the canonicalize() primitive byte-for-byte
  add("register canonical body", canonicalize(bodyOf(VEC.register_tx)), VEC.register_canonical);
  add("heartbeat canonical body", canonicalize(bodyOf(VEC.heartbeat_tx)), VEC.heartbeat_canonical);
  add("transfer canonical body", canonicalize(bodyOf(VEC.transfer_tx)), VEC.transfer_canonical);

  // txids — PUBKEY-ONCE (#19): createTxid EXCLUDES public_key, so these must equal the node's
  // create_txid over the public_key-stripped body (vectors generated from ops/transaction_ops.py).
  add("register txid (public_key-excluded)", createTxid(bodyOf(VEC.register_tx)), VEC.register_tx.txid);
  add("heartbeat txid (public_key-excluded)", createTxid(bodyOf(VEC.heartbeat_tx)), VEC.heartbeat_tx.txid);
  add("transfer txid (public_key-excluded)", createTxid(bodyOf(VEC.transfer_tx)), VEC.transfer_tx.txid);

  // PUBKEY-ONCE invariant: the txid is IDENTICAL whether or not the body carries public_key (the node
  // recovers an omitted pubkey from chain, so a lean tx and a key-bearing tx share one identity).
  for (const [label, tx] of [["register", VEC.register_tx], ["heartbeat", VEC.heartbeat_tx], ["transfer", VEC.transfer_tx]]) {
    const noPub = bodyOf(tx); delete noPub.public_key;
    add(`${label} txid unchanged when public_key omitted`, createTxid(noPub), tx.txid);
  }

  // ML-DSA-44 signatures are RANDOMIZED — assert a sign→verify round-trip, not byte-equality.
  // Each tx is built from scratch (embedding the real 1312-byte pubkey) and self-verified.
  const w = keypairFromPriv(VEC.fixed_priv);
  const roundTrip = (label, tx) =>
    add(label, String(ml_dsa44.verify(hexToBytes(w.publicKey), hexToBytes(tx.txid), hexToBytes(tx.signature))), "true");
  roundTrip("register sign→verify round-trip", await buildRegisterTx(w, 12345, 2108331, 1700000000));
  roundTrip("transfer sign→verify round-trip", await buildTransferTx(w, VEC.transfer_tx.recipient, 123456n, 1000, 12345, "hello world", 1700000000));

  // PUBKEY-ONCE leanness: register (first tx) carries public_key; heartbeat omits it; transfer
  // carries it only when the sender's pubkey isn't established yet (includePubkey flag).
  const hasPub = (tx) => "public_key" in tx;
  add("register tx carries public_key (establishes it on-chain)", String(hasPub(await buildRegisterTx(w, 12345, 2108331, 1700000000))), "true");
  add("transfer OMITS public_key when sender established", String(hasPub(await buildTransferTx(w, VEC.transfer_tx.recipient, 123456n, 1000, 12345, "", 1700000000, false))), "false");
  add("transfer CARRIES public_key when not established", String(hasPub(await buildTransferTx(w, VEC.transfer_tx.recipient, 123456n, 1000, 12345, "", 1700000000, true))), "true");
  // registered=1 WITHOUT a stored pubkey is NOT established (genesis-seeded identities carry
  // registered=1 with no on-chain key — omitting it got every first tx rejected, 2026-08-23):
  add("pubkeyEstablished(registered, no stored pubkey)", String(pubkeyEstablished({ registered: 1 })), "false");
  add("pubkeyEstablished(acc with stored pubkey)", String(pubkeyEstablished({ public_key: "ab" })), "true");
  add("pubkeyEstablished(fresh/absent acc)", String(pubkeyEstablished(null) || pubkeyEstablished({ registered: 0 })), "false");

  return renderSelfTest(cases);
}

function renderSelfTest(cases) {
  const box = $("selftest");
  box.innerHTML = "";
  let pass = 0;
  for (const c of cases) {
    if (c.pass) pass++;
    const row = document.createElement("div");
    row.className = "case";
    row.innerHTML = `<span class="name">${escapeHtml(c.name)}</span>` +
      `<span class="res ${c.pass ? "pass" : "fail"}">${c.pass ? "PASS" : "FAIL"}</span>`;
    box.appendChild(row);
    if (!c.pass) {
      console.error("SELFTEST FAIL:", c.name, "\n got:", c.got, "\nwant:", c.want);
      const d = document.createElement("div");
      d.className = "small break faint";
      d.textContent = `got ${c.got} · want ${c.want}`;
      box.appendChild(d);
    }
  }
  const ok = pass === cases.length;
  const s = $("stSummary");
  s.className = "badge " + (ok ? "ok" : "no");
  s.textContent = `${pass}/${cases.length} ${ok ? "PASS" : "FAIL"}`;
  // Only surface the detailed (debug) self-test card when something FAILED; a clean pass stays
  // hidden so the wallet looks like a wallet, not a test harness. The "Run self-test" button
  // reveals it on demand.
  show("selftestCard", !ok);
  console.log(`[NADO self-test] ${pass}/${cases.length} ${ok ? "PASS" : "FAIL"}`);
  return ok;
}

/* ----------------------------------------------------------------------------------------------
 * Full wallet: download key, send, bond/unbond, receive QR, transaction history
 * -------------------------------------------------------------------------------------------- */

/* Download the key as a JSON file via a Blob + a temporary <a download> (explicit user request).
 *
 * THE FILE MUST CARRY THE RECOVERY PHRASE. It shipped with the raw seed only, which is technically
 * sufficient — the 32-byte seed IS the identity and import accepts 64-hex — but it is not what users are
 * told to keep. Every "back up your wallet" instruction, the save screen and the reveal panel all present
 * the 24 words as THE backup, so a file called `nado-key-….json` that silently omits them reads as a
 * complete backup while missing the thing the user believes they saved. The two are the same secret in two
 * encodings; a backup should contain the one a human can actually transcribe and re-enter.
 *
 * async because seedToMnemonic() is: the phrase is DERIVED from the seed, never stored, so there is nothing
 * to look up synchronously. If derivation ever fails the file is still written with the seed — a backup
 * missing the phrase beats no backup at all — and the note says so rather than pretending it is complete. */
async function downloadKeyFile() {
  // Fall back to pendingWallet: on the "⚠ Save your private key" screen the freshly-generated key is
  // held in pendingWallet and is NOT yet state.wallet (that happens only on "Continue → store"). Without
  // this, a brand-new user who clicks Download on that very screen got a confusing "No wallet loaded."
  // HD SAFETY: export the MASTER key (recovers every derived account), not the active child.
  const w = (masterSeedOf() ? keypairFromPriv(masterSeedOf(), mainAlg() || (pendingWallet && pendingWallet.alg)) : null) || state.wallet || pendingWallet;
  if (!w) { uiAlert(i18("wallet.needFirst", "Create or import a wallet first — then you can download its key file.")); return; }
  // Derive the 24-word phrase from the SAME master seed the file exports, so the two can never disagree.
  let mnemonic = null;
  try { mnemonic = await seedToMnemonic(hexToBytes(w.privateKey)); } catch (e) { mnemonic = null; }
  const keyfile = {
    private_key: w.privateKey,            // the 32-byte ML-DSA-44 SEED (hex) — this IS the secret
    mnemonic,                             // the SAME secret as 24 words — what users are told to keep
    public_key: w.publicKey,
    address: w.address,
    // the derived accounts and the scheme of each that does not sign with ML-DSA-44 (LS_HD_ALGS): the phrase alone
    // re-derives every key, but only this map knows which scheme an index was added with
    hd_accounts: hdCount(),
    hd_algs: hdAlgs(),
    ...(w.alg ? { main_alg: w.alg } : {}),   // Main's scheme: the phrase alone cannot say it (mainKeypairForSeed asks the chain)
    note: mnemonic
      ? "NADO key — keep secret, no recovery. `mnemonic` and `private_key` are the SAME secret "
        + "in two encodings; either one alone restores this wallet and every account derived from it."
      : "NADO key — keep secret, no recovery. The recovery phrase could not be derived in this "
        + "browser, so this file has the raw seed ONLY; `private_key` still restores the wallet in full.",
  };
  const blob = new Blob([JSON.stringify(keyfile, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `nado-key-${w.address.slice(0, 8)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  log("info", i18("log.keyDownloaded", "Downloaded key file for {a}…", {a: w.address.slice(0, 12)}));
}

// Restore an encrypted wallet backup: ask for its password, decrypt, and adopt it — keeping it ENCRYPTED at
// rest on this device (unlike a plaintext key file, which persists the raw seed).
async function importEncryptedBlob(blob) {
  const pw = await uiPrompt({ title: i18("import.encPass", "Encrypted wallet backup — enter its password:"), password: true });
  if (pw == null) return;
  try {
    const seed = await decryptSeed(blob, pw);
    const w = mainKeypairNamed(seed, blob.alg, blob.address);
    // REPLACE GUARD (every import path): the wallet already on this device may hold coins — it is not overwritten
    // until confirmReplaceWallet() has had its backup taken (funded) or one confirm (empty).
    if (!(await clearToReplaceWith(w))) return;
    localStorage.setItem(LS_WALLET, JSON.stringify(blob));   // keep it encrypted at rest here too
    state.wallet = w; state.locked = false;
    show("importBox", false); show("onboard", false); show("unlockCard", false);
    showWalletUI(); armAutolock();
    log("info", i18("log.keyImported", "Imported key from file."));
    refreshDashboard().catch(() => {});
  } catch (e) {
    uiAlert(i18("import.encWrong", "Wrong password for this encrypted backup."));
  }
}

// Download the ENCRYPTED wallet blob (a safe backup you can store anywhere — it needs your password to open).
// Unlike the plaintext key file, this never exposes the seed. Importable via the same "Import key file".
function downloadEncryptedWallet() {
  const w = loadWallet();
  if (!w || !w.enc) { uiAlert(i18("sec.notEnc", "Encrypt the wallet first — then you can download the encrypted backup.")); return; }
  const blob = new Blob([JSON.stringify(w, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `nado-wallet-encrypted-${(w.address || "").slice(0, 8)}.json`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  log("ok", i18("sec.dlEncOk", "Encrypted backup downloaded — it needs your password to restore."));
}

/* IMPORTING OVER A WALLET THAT ALREADY EXISTS (2026-10-08). The wallet creates one for every newcomer, so a person who
 * owns a wallet arrives holding a second one, and Import used to be reachable only after Forget wallet. Import is now
 * offered from the first-run note and Settings while the current wallet stays put; it is replaced only at the moment
 * the new key is actually in hand, and only past this guard:
 *   - EMPTY (every account of this seed — Main and each derived one — is unknown to the chain): one confirm.
 *   - ANYTHING ELSE — a balance, a stake, a registration, any history, or a relay that could not answer — the owner
 *     downloads this wallet's key file first (the existing downloadKeyFile, master seed + phrase) and then confirms,
 *     ticking that the backup is saved. "Could not check" is treated as funded: a silent replace of a wallet holding
 *     real coins is the one outcome this must never produce.
 * The keys never leave this browser: the only network reads are public /get_account lookups by ADDRESS. */
async function walletReplaceRisk() {
  const master = masterSeedOf();
  if (!master) return "empty";
  let risk = "empty";
  try {
    for (let i = 0; i <= hdCount() && risk !== "funded"; i++) {
      const addr = accountKeypair(master, i).address;
      const r = await rpcJSON("/get_account?address=" + encodeURIComponent(addr));
      // The relay answers HTTP 404 {"address": "Not found"} for an address no block has ever touched — a 404, so r.ok
      // is FALSE for the empty case (measured against the live relay 2026-10-08; reading `ok` as "exists" made every
      // never-used wallet look funded). A 200 record, even one with a zero balance, is history (a registration, a
      // spent balance, a stake) and needs the backup. Any other answer is "could not check", never "empty".
      const d = r && r.data;
      if (d && typeof d === "object" && d.address === "Not found") continue;
      if (r && r.ok && d && typeof d === "object" && d.address) { risk = "funded"; break; }
      risk = "unknown";
    }
    return risk;
  } catch (e) { return "unknown"; }
}
async function confirmReplaceWallet(next) {
  const cur = state.wallet;
  if (!cur) return true;
  const master = masterSeedOf();
  const curAddr = master ? accountKeypair(master, 0).address : cur.address;
  const risk = await walletReplaceRisk();
  const vars = { a: curAddr, b: next.address };
  if (risk === "empty") {
    return !!(await uiConfirm({
      title: i18("import.replaceTitle", "Replace this wallet?"),
      body: i18("import.replaceEmptyBody", "The wallet on this device ({a}) is empty and has never been used. {b} will take its place.", vars),
      confirmText: i18("import.replaceGo", "Replace wallet"),
    }));
  }
  // STEP 1 — the backup, through the SAME export the wallet already offers. Cancel here replaces nothing.
  const wantBackup = await uiConfirm({
    title: i18("import.backupFirstTitle", "Back up this wallet first"),
    body: risk === "unknown"
      ? i18("import.backupUnknownBody", "The balance of {a} could not be checked right now, so treat it as holding coins. Download its key file before replacing it — it is the only way back to this wallet.", vars)
      : i18("import.backupFundedBody", "{a} holds coins or has history on the chain. Download its key file before replacing it — it is the only way back to this wallet.", vars),
    confirmText: i18("import.backupDl", "Download key file"),
  });
  if (!wantBackup) return false;
  await downloadKeyFile();
  markBackupSeen();
  // STEP 2 — an explicit confirm that names both addresses and requires the backup to be acknowledged.
  const ok = await uiConfirm({
    title: i18("import.replaceTitle", "Replace this wallet?"),
    body: i18("import.replaceFundedBody", "{b} becomes the wallet on this device and {a} is removed from it. Its coins stay on the chain, and only its key file opens them again.", vars),
    checkbox: { label: i18("import.replaceAck", "The key file of {a} is saved somewhere safe", vars) },
    confirmText: i18("import.replaceGo", "Replace wallet"), danger: true,
  });
  if (!ok) return false;
  if (!modalCheckValue()) {
    uiAlert(i18("import.replaceNeedAck", "Nothing was replaced. Tick the box once the key file is saved."));
    return false;
  }
  return true;
}
// The gate every import path passes before it overwrites the stored wallet. Re-importing the wallet already here is not
// a replacement. On a real replacement the old wallet's collecting loop stops first, exactly as Forget wallet stops it,
// so nothing keeps renewing a lease for an address this device no longer holds.
async function clearToReplaceWith(next) {
  if (!state.wallet) return true;
  const master = masterSeedOf();
  if (master && next && accountKeypair(master, 0).address === next.address) return true;
  if (!(await confirmReplaceWallet(next))) {
    log("info", i18("log.importCancelled", "Import cancelled — this wallet was kept."));
    return false;
  }
  stopMining();
  return true;
}
// Open the import fields WITHOUT forgetting the current wallet: the one #importBox (paste + key file) moves into
// Settings, so btnImport / importKeyFile and their encrypted-file handling stay a single code path.
function openImportExisting() {
  showTab("settings");
  const box = $("importBox"), mount = $("importMountSettings");
  if (box && mount && box.parentNode !== mount) mount.appendChild(box);
  show("importBox", true);
  // AFTER the tab switch has painted (showTab resets the scroll): scrolling in the same tick left the person at the
  // bottom of Settings with the fields off-screen (headless walk at 412 px, 2026-10-08).
  setTimeout(() => {
    if (box && box.scrollIntoView) box.scrollIntoView({ block: "center" });
    const k = $("importKey"); if (k && k.focus) k.focus({ preventScroll: true });
  }, 120);
}

/* Import a wallet from a key FILE (the mirror of downloadKeyFile): reads the JSON produced by
 * downloadKeyFile and adopts the wallet from its private_key. Also tolerates a plain-hex-only file. */
function importKeyFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const text = String(reader.result || "").trim();
    let obj = null;
    try { obj = JSON.parse(text); } catch (e) { obj = null; }
    if (obj && obj.enc) { importEncryptedBlob(obj); return; }   // an encrypted backup -> ask for the password
    (async () => {
      try {
        let priv = (obj && (obj.private_key || obj.privateKey || obj.private || obj.seed)) || (obj ? null : text);
        // ACCEPT A PHRASE TOO. The exported keyfile now carries `mnemonic` alongside the seed, and the two
        // are the same secret — so a file that has only the phrase (hand-trimmed, or written by a future
        // export that drops the raw seed) must still import rather than reporting "no private key found".
        if (!priv && obj && obj.mnemonic && looksLikeMnemonic(String(obj.mnemonic))) {
          priv = bytesToHex(await mnemonicToSeed(String(obj.mnemonic).trim()));
        }
        if (!priv) throw new Error(i18("import.noKey", "no private key found in the file"));
        const kp = obj && (obj.main_alg || obj.address) ? mainKeypairNamed(String(priv).trim(), obj.main_alg, obj.address)
          : await mainKeypairForSeed(String(priv).trim());
        if (!(await clearToReplaceWith(kp))) return;      // REPLACE GUARD — see confirmReplaceWallet
        // a key file written with derived accounts brings them back, each with the scheme it was added with
        if (obj && Number.isInteger(obj.hd_accounts) && obj.hd_accounts > hdCount()) localStorage.setItem(LS_HD_COUNT, String(obj.hd_accounts));
        if (obj && obj.hd_algs && typeof obj.hd_algs === "object")
          for (const [i, a] of Object.entries(obj.hd_algs)) if (/^[1-9][0-9]*$/.test(i) && SIG_NAMES[a]) setHdAlg(Number(i), a);
        adoptWallet(kp, { needsSavePrompt: false });
        show("importBox", false);
        log("info", i18("log.keyImported", "Imported key from file."));
      } catch (e) {
        uiAlert(i18("import.fileFailed", "Import from file failed:") + " " + e.message);
      }
    })();
  };
  reader.onerror = () => uiAlert(i18("import.readErr", "Could not read the file."));
  reader.readAsText(file);
}

/* The network fee is a tiny fixed protocol minimum (destroyed, not paid out). We hide the raw-unit
 * complexity entirely: the user never types a fee — we apply the relay's recommended fee (floored at
 * MIN_TX_FEE) automatically and just DISPLAY it in NADO. Returns the fee in RAW units. */
const MAX_QUOTED_FEE = 100 * MIN_TX_FEE;
async function getRecommendedFee() {
  try {
    const r = await rpcJSON("/get_recommended_fee");
    const f = r.ok && r.data ? Number(r.data.fee) : NaN;
    // A CEILING TOO (audit 2026-09-25): the quote is the tip block's mean fee, so one tx paying a huge fee — or a
    // hostile failover relay — could make every confirm propose burning it. Fees are destroyed, not refunded.
    return Math.min(Math.max(Number.isFinite(f) ? Math.floor(f) : 0, MIN_TX_FEE), MAX_QUOTED_FEE);
  } catch (e) { return MIN_TX_FEE; }
}
// The fee the ACTIVE account's next paying tx will carry: the network fee lifted to its signature scheme's floor (an
// SLH-DSA account pays 3 x MIN_TX_FEE). finalizeTransaction lifts it too; reading it here keeps the balance check, the
// confirm dialog and the "Network fee" label true of the transaction actually signed (CLAUDE.md rule 6).
async function currentFeeRaw() {
  if (state.recommendedFee == null) state.recommendedFee = await getRecommendedFee();
  return schemeFee(schemeOf(state.wallet), state.recommendedFee);
}
// Fill the read-only "Network fee: X NADO" labels on the Send + Stake tabs (no raw units shown).
async function updateFeeInfo() {
  const fee = await currentFeeRaw();
  const txt = rawToNado(fee) + " NADO (automatic)";
  for (const id of ["sendFeeInfo", "bondFeeInfo"]) { const el = $(id); if (el) el.textContent = txt; }
}

function setMsg(id, text, cls) {
  const el = $(id);
  if (!el) return;
  el.textContent = text || "";
  el.className = "small mt " + (cls ? "msg-" + cls : "faint");
}

async function nextTargetBlock() {
  // EXACT-landing txs (alias, bond/unbond, msgkey): a small headroom so the single target block is reached
  // quickly. (Flexibly-landing txs use nextFlexTarget for a wide expiry window instead.)
  const latest = await getLatestBlock();
  if (!latest || typeof latest.block_number !== "number") throw new RelayUnreachable("relay /get_latest_block unavailable");
  state.latest = latest.block_number; state.latestAt = Date.now();
  return latest.block_number + 8;
}

async function nextFlexTarget() {
  // FLEXIBLY-landing txs (value transfer, blob/collect, bridge, dividend_withdraw): max_block is a generous
  // EXPIRY deadline (tip + TX_TARGET_MARGIN), so the tx may be mined anywhere in [min_block, max_block] and
  // does not expire (and re-gossip-flood "Target block too low") before a producer includes it.
  const latest = await getLatestBlock();
  if (!latest || typeof latest.block_number !== "number") throw new RelayUnreachable("relay /get_latest_block unavailable");
  state.latest = latest.block_number; state.latestAt = Date.now();
  return latest.block_number + TX_TARGET_MARGIN;
}

async function submitAndReport(tx, label, msgId) {
  const res = await submitTransaction(tx);
  const m = res.data && (res.data.message || JSON.stringify(res.data));
  if (res.data && res.data.result) {
    setMsg(msgId, `${label} accepted into mempool — txid ${tx.txid.slice(0, 16)}…`, "ok");
    log("ok", `${label} submitted ${tx.txid.slice(0, 16)}… (${m})`);
    refreshDashboard().catch(() => {});
    return true;
  }
  setMsg(msgId, `${label} rejected: ${m}`, "err");
  log("err", `${label} rejected: ${m}`);
  return false;
}

async function sendAllToAmount() {
  // "Send all": fill the amount with the LIVE spendable balance minus the network fee, so the account
  // empties exactly (dust included) — amount + fee == balance passes the spend check with 0 raw left.
  // Only fills the field; the user still reviews + confirms via the normal doSend dialog.
  if (!state.wallet) return;
  const fee = BigInt(await currentFeeRaw());
  const acc = await getAccount(state.wallet.address);
  const all = BigInt((acc && acc.balance) || 0) - fee;
  if (all <= 0n) {
    setMsg("sendMsg", i18("msg.dustBelowFee", "Balance is below the network fee — nothing to send."), "err");
    return;
  }
  $("sendAmount").value = rawToNado(all);
  setMsg("sendMsg", i18("msg.sendAllSet", "Amount set to your entire spendable balance minus the network fee ({a} NADO).", { a: rawToNado(all) }), null);
}

async function doSend() {
  if (!netAdopted) await refreshNetIdentity();   // never sign with an unconfirmed chain_id
  // lowercase: alias names are all-lowercase on-chain (and THIS string becomes the signed tx
  // recipient), while a valid address is lowercase hex anyway — so "Alice" sends to "alice".
  const recipient = $("sendTo").value.trim().toLowerCase();
  let resolvedOwner = null;
  if (!validatePayee(recipient) && !isSendableReserved(recipient)) {
    if (looksLikeAlias(recipient)) {
      setMsg("sendMsg", `Resolving alias "${recipient}"…`, null);
      resolvedOwner = await resolveAlias(recipient);
      if (!resolvedOwner) { setMsg("sendMsg", `Alias "${recipient}" is not registered.`, "err"); return; }
    } else {
      setMsg("sendMsg", i18("msg.badRecipient", "Invalid recipient — a 46-char address, a registered alias, or a reserved name (faucet, bridge)."), "err"); return;
    }
  }
  let rawAmount;
  try { rawAmount = nadoToRaw($("sendAmount").value); } catch (e) { setMsg("sendMsg", i18("msg.badAmount", "Invalid amount."), "err"); return; }
  if (rawAmount <= 0n) { setMsg("sendMsg", i18("msg.amountPos", "Amount must be greater than zero."), "err"); return; }
  const fee = await currentFeeRaw();              // automatic network fee (no raw-units input)

  setMsg("sendMsg", i18("msg.checking", "Checking balance…"), null);
  const acc = await getAccount(state.wallet.address);
  const balance = BigInt((acc && acc.balance) || 0);
  if (rawAmount + BigInt(fee) > balance) {
    setMsg("sendMsg", `Insufficient balance: need ${rawToNado(rawAmount + BigInt(fee))} NADO (amount + fee), have ${rawToNado(balance)}.`, "err");
    return;
  }
  const toLine = resolvedOwner ? `${recipient} (→ ${resolvedOwner})` : recipient;
  const isSelf = (recipient === state.wallet.address || resolvedOwner === state.wallet.address);
  const okSend = await uiConfirm({
    title: i18("dlg.sendTitle", "Confirm transfer"),
    rows: [
      { k: i18("dlg.amount", "Amount"), v: rawToNado(rawAmount) + " NADO" },
      { k: i18("dlg.to", "To"), v: toLine },
      { k: i18("dlg.fee", "Network fee"), v: rawToNado(fee) + " NADO" },
      // a safety hold (holdBlocks): the payment waits in escrow, and the sender can cancel it until it arrives
      ...(holdBlocks() ? [{ k: i18("hold.arrives", "Arrives"), v: i18("hold.arrivesIn", "in about {t} — you can cancel it until then", { t: blocksToEta(holdBlocks()) }) }] : []),
    ],
    warn: isSelf ? i18("dlg.selfWarn", "This is your OWN address.") : null,
  });
  if (!okSend) { setMsg("sendMsg", i18("msg.cancelled", "Cancelled."), null); return; }
  const btn = $("btnSend"); btn.disabled = true;
  try {
    const targetBlock = await nextFlexTarget();
    // PUBKEY-ONCE: omit the 1312-byte public_key once the sender's pubkey is established on-chain.
    // min_block (tip + TX_INCLUSION_DELAY): the transfer gossips to EVERY producer before any may
    // include it, so all nodes build the identical block — no fork/reorg lottery on a fresh tx.
    const tx = await buildTransferTx(state.wallet, recipient, rawAmount, fee, targetBlock, "", nowSeconds(),
      !pubkeyEstablished(acc), guardFrom(state.latest));
    if (await submitAndReport(tx, "Transfer", "sendMsg")) { addrBookAdd(resolvedOwner || recipient, looksLikeAlias(recipient) ? recipient : ""); $("sendAmount").value = ""; show("payBanner", false); }
  } catch (e) { setMsg("sendMsg", i18("msg.sendFailed", "Send failed:") + " " + e.message, "err"); }
  finally { btn.disabled = false; }
}

/* ALIAS management: register / transfer / unregister. An alias op is an ordinary signed tx whose
 * recipient is the reserved name "alias" and whose `data` carries {op, name, to?} (amount 0). The node
 * validates ownership + fee and updates the on-chain registry (see ops/alias_ops.py). */
async function doAliasOp(op) {
  const name = ($("aliasName").value || "").trim().toLowerCase();
  if (!looksLikeAlias(name)) {
    setMsg("aliasMsg", i18("alias.nameRule", "Name must be 3–32 chars, lowercase letters/digits/_/-, starting with a letter."), "err"); return;
  }
  let to = null;
  if (op === "transfer") {
    to = ($("aliasTo").value || "").trim().toLowerCase();
    if (looksLikeAlias(to)) {                                    // accept another ALIAS as the target — resolve to its owner
      setMsg("aliasMsg", i18("quorum.resolving", "Resolving alias…"), null);
      const owner = await resolveAlias(to);
      if (!owner) { setMsg("aliasMsg", i18("alias.xferAliasMissing", "That target alias isn't registered."), "err"); return; }
      to = owner;
    }
    if (!validateAddress(to)) { setMsg("aliasMsg", i18("alias.xferTarget", "Transfer target must be a valid address or a registered alias."), "err"); return; }
  }
  // from ALIAS_MARKET_HEIGHT a new name needs a registered identity and the 1 NADO fee (names are sellable: issue #221)
  const fee = op === "register" ? (aliasMarketLive() ? Number(P.ALIAS_REGISTRATION_FEE_V2) : ALIAS_REGISTRATION_FEE) : await currentFeeRaw();
  const acc = await getAccount(state.wallet.address);
  if (op === "register" && aliasMarketLive() && Number((acc && acc.registered) || 0) !== 1) {
    setMsg("aliasMsg", i18("alias.needIdentity", "Only a registered identity can claim a new name — register this device first (Mine tab)."), "err"); return;
  }
  const balance = BigInt((acc && acc.balance) || 0);
  if (BigInt(fee) > balance) { setMsg("aliasMsg", `Insufficient balance for the ${rawToNado(fee)} NADO fee.`, "err"); return; }
  const data = op === "transfer" ? { op, name, to } : { op, name };
  // register defaults to SELF (the alias resolves to your own address); transfer points it elsewhere.
  const aliasTitle = { register: i18("dlg.aliasReg", "Register alias"), transfer: i18("dlg.aliasXfer", "Transfer alias"), unregister: i18("dlg.aliasUnreg", "Unregister alias") }[op];
  const aliasRows = [{ k: i18("dlg.aliasName", "Alias"), v: name }];
  if (op === "transfer") aliasRows.push({ k: i18("dlg.to", "To"), v: to });
  else if (op === "register") aliasRows.push({ k: i18("dlg.to", "To"), v: i18("dlg.selfAddr", "your address (self)") });
  aliasRows.push({ k: i18("dlg.fee", "Network fee"), v: rawToNado(fee) + " NADO" });
  if (!await uiConfirm({ title: aliasTitle, rows: aliasRows })) {
    setMsg("aliasMsg", i18("msg.cancelled", "Cancelled."), null); return;
  }
  try {
    const targetBlock = await nextTargetBlock();
    const tx = await buildTransferTx(state.wallet, "alias", 0n, fee, targetBlock, data, nowSeconds(), !pubkeyEstablished(acc));
    if (await submitAndReport(tx, "Alias " + op, "aliasMsg")) { $("aliasName").value = ""; $("aliasTo").value = ""; loadMyAliases(); }
  } catch (e) { setMsg("aliasMsg", i18("msg.aliasFailed", "Alias op failed:") + " " + e.message, "err"); }
}
async function loadMyAliases() {
  if (!state.wallet) return;
  let names = [];
  try {
    const r = await fetch(relayBase() + "/get_aliases_of?address=" + encodeURIComponent(state.wallet.address), { cache: "no-store" });
    const d = await r.json();
    names = (d && d.aliases) || [];
    $("myAliases").textContent = names.length ? names.join(", ") : "none yet";
  } catch { $("myAliases").textContent = "—"; }
  loadAliasMarket(names).catch(() => {});
}

/* THE ALIAS MARKET (issue #221; ops/alias_ops list / delist / buy, live from ALIAS_MARKET_HEIGHT). Your names, each with
 * Sell… or its price and Stop selling; and every name for sale, with Buy. A buy sends exactly the listed price — the node
 * refuses any other — and the coins and the name change hands in that one transaction. Rows are built as DOM nodes:
 * names come from the chain. */
function aliasMarketLive() {
  const h = Number(P.ALIAS_MARKET_HEIGHT);
  return Number.isFinite(h) && state.latest != null && state.latest >= h;
}
function _aliasRow(name, info, buttons) {
  const row = document.createElement("div"); row.className = "ex-row";
  const left = document.createElement("div");
  const b = document.createElement("b"); b.className = "mono"; b.textContent = name; left.append(b);
  if (info) { const sp = document.createElement("span"); sp.className = "faint"; sp.textContent = " · " + info; left.append(sp); }
  const right = document.createElement("div"); right.style.textAlign = "right";
  for (const [label, fn, accent] of buttons) {
    const btn = document.createElement("button"); btn.textContent = label; if (accent) btn.className = "accent";
    btn.onclick = () => fn().catch((e) => setMsg("aliasMsg", i18("msg.aliasFailed", "Alias op failed:") + " " + e.message, "err"));
    right.append(btn);
  }
  row.append(left, right);
  return row;
}
async function loadAliasMarket(myNames) {
  const box = $("aliasMarketBox");
  if (!box) return;
  box.classList.toggle("hidden", !aliasMarketLive());
  if (!aliasMarketLive()) return;
  const d = await (await fetch(relayBase() + "/alias_listings", { cache: "no-store" })).json();
  const listings = (d && d.listings) || [];
  const price = Object.fromEntries(listings.map((l) => [l.name, l]));
  const me = state.wallet && state.wallet.address;
  $("aliasMineList").replaceChildren(...(myNames || []).map((n) => price[n]
    ? _aliasRow(n, i18("alias.forSale", "for sale at {p} NADO", { p: rawToNado(BigInt(price[n].price)) }),
        [[i18("alias.stopSelling", "Stop selling"), () => aliasMarketOp("delist", n)]])
    : _aliasRow(n, "", [[i18("alias.sell", "Sell…"), () => aliasMarketOp("list", n)]])));
  const rows = listings.filter((l) => l.seller !== me).map((l) => _aliasRow(l.name, rawToNado(BigInt(l.price)) + " NADO · " + exShort(l.seller, 10),
    [[i18("alias.buy", "Buy"), () => aliasMarketOp("buy", l.name, BigInt(l.price), l.seller), true]]));
  if (!rows.length) { const e = document.createElement("div"); e.className = "faint"; e.textContent = i18("alias.marketEmpty", "No names for sale right now."); rows.push(e); }
  $("aliasMarketList").replaceChildren(...rows);
}
async function aliasMarketOp(op, name, price, seller) {
  if (op === "list") {
    const entered = await uiPrompt({ title: i18("alias.pricePrompt", "Asking price for {name} (NADO)", { name }), placeholder: "10" });
    if (entered == null) return;
    try { price = nadoToRaw(String(entered).trim()); } catch (e) { price = 0n; }
    if (!(price > 0n)) { setMsg("aliasMsg", i18("alias.priceBad", "Enter a price above zero."), "err"); return; }
  }
  const fee = await currentFeeRaw();                    // a Number, as every signed body carries it
  const acc = await getAccount(state.wallet.address);
  const need = BigInt(fee) + (op === "buy" ? price : 0n);
  if (need > BigInt((acc && acc.balance) || 0)) {
    setMsg("aliasMsg", i18("alias.noFunds", "Not enough NADO: {n} needed (price + fee).", { n: rawToNado(need) }), "err"); return;
  }
  const title = { list: i18("dlg.aliasList", "Sell alias"), delist: i18("dlg.aliasDelist", "Stop selling alias"), buy: i18("dlg.aliasBuy", "Buy alias") }[op];
  const rows = [{ k: i18("dlg.aliasName", "Alias"), v: name }];
  if (op !== "delist") rows.push({ k: i18("dlg.price", "Price"), v: rawToNado(price) + " NADO" });
  if (op === "buy") rows.push({ k: i18("dlg.seller", "Seller"), v: seller });
  rows.push({ k: i18("dlg.fee", "Network fee"), v: rawToNado(BigInt(fee)) + " NADO" });
  if (!await uiConfirm({ title, rows })) { setMsg("aliasMsg", i18("msg.cancelled", "Cancelled."), null); return; }
  const data = op === "delist" ? { op, name } : { op, name, price: Number(price) };
  if (op !== "delist" && BigInt(data.price) !== price) throw new Error("price too large");   // (beyond 2^53: refuse, never round)
  const tx = await buildTransferTx(state.wallet, "alias", op === "buy" ? price : 0n, fee, await nextTargetBlock(), data, nowSeconds(), !pubkeyEstablished(acc));
  if (await submitAndReport(tx, "Alias " + op, "aliasMsg")) setTimeout(() => loadMyAliases(), 8000);
}

/* ----------------------------------------------------------------------------------------------
 * ASSETS tab (doc/assets.md) — fungible tokens on the execution layer. Every write is an ordinary
 * signed `blob` tx (so it lands at finality like every other exec-layer op); every read is live from
 * the exec node's /exec/assets. Amounts are per-asset DECIMAL: an asset declares `dec` at issue and
 * the ledger stores integers, so the UI converts on both edges and never floats a balance.
 * -------------------------------------------------------------------------------------------- */
let _assetsWired = false, _myAssets = [], _myIssued = [];

function assetToRaw(amountStr, dec) {
  const m = String(amountStr).trim().match(/^(\d+)(?:\.(\d+))?$/);
  if (!m) throw new Error("invalid amount");
  const frac = (m[2] || "");
  if (frac.length > dec) throw new Error("too many decimals for this asset");
  return BigInt(m[1]) * (10n ** BigInt(dec)) + BigInt(frac.padEnd(dec, "0") || "0");
}
function assetToDisplay(raw, dec) {
  raw = BigInt(raw);
  if (!dec) return raw.toString();
  const unit = 10n ** BigInt(dec);
  const frac = (raw % unit).toString().padStart(dec, "0").replace(/0+$/, "");
  return (raw / unit).toString() + (frac ? "." + frac : "");
}

async function assetFetch(params) {
  // provisional=1 — the fast pre-finality view, the SAME read the wallet's own playable balance uses
  // (/exec/bridge?provisional=1). Without it this reads the SETTLED state, so a token you just created or
  // just received is invisible for a whole finality window (~45 blocks, minutes) — you issue TKN, open the
  // Assets tab, and see nothing. Provisional shows it ~one block after it lands. Display-only, exactly like
  // the balance: no signature or settlement ever reads this path.
  const u = execBase() + "/exec/assets?" + new URLSearchParams({ ...params, provisional: 1 }).toString();
  const j = await (await fetch(u, { cache: "no-store" })).json();
  return (j && j.assets) || [];
}

// A safe 🔗 for an asset's metadata pointer. The uri is issuer-supplied, so it is an XSS vector in an href:
// ONLY http(s)/ipfs/ar schemes become a link (rel=noopener, no referrer, escaped), anything else is dropped.
function assetUriLink(uri) {
  if (!uri || typeof uri !== "string") return "";
  if (!/^(https?|ipfs|ar):\/\//i.test(uri)) return "";
  return ' <a href="' + escapeHtml(uri) + '" target="_blank" rel="noopener noreferrer nofollow" title="'
    + escapeHtml(uri) + '">🔗</a>';
}

async function renderAssets() {
  assetsWire();
  if (!state.wallet) return;
  const me = state.wallet.address;
  try {
    [_myAssets, _myIssued] = await Promise.all([assetFetch({ holder: me }), assetFetch({ issuer: me })]);
  } catch (e) {
    $("assetsList").textContent = i18("assets.execDown", "Execution node unreachable.");
    return;
  }
  // held
  // NOT class="row": that is the wallet's space-between flex helper, and it scatters a balance line into
  // far-apart columns. A holding reads as one sentence — amount first, because that is what the eye wants.
  $("assetsList").innerHTML = _myAssets.length ? _myAssets.map((a) =>
    '<div style="margin:.35rem 0"><b>' + escapeHtml(assetToDisplay(a.balance, a.dec)) + " " + escapeHtml(a.sym) + '</b>'
    + ' <span class="dim">' + escapeHtml(a.name) + '</span>' + assetUriLink(a.uri)
    + ' <span class="faint">· ' + (a.mintable ? i18("assets.isMintable", "mintable") : i18("assets.isFixed", "fixed supply"))
    + ' · ' + i18("assets.supplyIs", "supply") + " " + escapeHtml(assetToDisplay(a.supply, a.dec))
    + ' · ' + escapeHtml(String(a.id).slice(0, 12)) + '…</span></div>').join("")
    : '<span class="faint">' + i18("assets.none", "You hold no assets yet.") + '</span>';
  // issued
  $("assetIssuedList").innerHTML = _myIssued.length ? _myIssued.map((a) =>
    '<div style="margin:.35rem 0"><b>' + escapeHtml(a.sym) + '</b> <span class="dim">' + escapeHtml(a.name) + '</span>' + assetUriLink(a.uri)
    + ' <span class="faint">· ' + i18("assets.supplyIs", "supply") + " "
    + escapeHtml(assetToDisplay(a.supply, a.dec)) + ' · ' + (Number(a.holders) || 0) + " " + i18("assets.holders", "holders")
    + ' · ' + (a.mintable ? i18("assets.isMintable", "mintable") : i18("assets.isFixed", "fixed supply"))
    + '</span></div>').join("")
    : '<span class="faint">' + i18("assets.noneIssued", "You have not issued an asset.") + '</span>';

  const fill = (id, list) => {
    const sel = $(id); if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = list.map((a) => '<option value="' + escapeHtml(a.id) + '">' + escapeHtml(a.sym)
      + " — " + escapeHtml(a.name) + "</option>").join("");
    if (prev && list.some((a) => a.id === prev)) sel.value = prev;   // keep the user's choice across refreshes
  };
  fill("assetSendId", _myAssets);
  fill("assetBurnId", _myAssets);
  fill("assetIssuedId", _myIssued.filter((a) => a.mintable));
  renderAllowances().catch(() => {});   // delegated-spend lists, reuse _myAssets just set above
  renderVaults().catch(() => {});       // vaults read the reserve contract + reuse _myAssets/_myIssued
}

function _assetById(id) {
  return _myAssets.find((a) => a.id === id) || _myIssued.find((a) => a.id === id) || null;
}

/* Every asset write is the same shape: sign a `blob` tx carrying the op. Factored so the confirm
 * dialog, the fee check and the post-submit refresh cannot drift apart between the five ops. */
async function assetBlob(payload, label, msgId, rows) {
  if (!state.wallet) return false;
  const acc = await getAccount(state.wallet.address);
  const fee = await currentFeeRaw();
  if (BigInt(fee) > BigInt((acc && acc.balance) || 0)) {
    setMsg(msgId, i18("assets.needFee", "Not enough NADO for the network fee."), "err"); return false;
  }
  rows = (rows || []).concat([{ k: i18("dlg.fee", "Network fee"), v: rawToNado(fee) + " NADO" }]);
  if (!await uiConfirm({ title: label, rows })) { setMsg(msgId, i18("msg.cancelled", "Cancelled."), null); return false; }
  const latest = await getLatestBlock();
  if (!latest) { setMsg(msgId, i18("rollup.relayDown", "Relay unavailable."), "err"); return false; }
  const tx = await buildBlobTx(state.wallet, payload, latest.block_number + 8, fee, nowSeconds(),
    guardFrom(latest.block_number));
  const ok = await submitAndReport(tx, label, msgId);
  if (ok) setTimeout(() => renderAssets().catch(() => {}), 1500);
  return ok;
}

async function assetSend() {
  const id = $("assetSendId").value, a = _assetById(id);
  if (!a) { setMsg("assetSendMsg", i18("assets.pick", "Pick an asset first."), "err"); return; }
  let to = ($("assetSendTo").value || "").trim();
  if (looksLikeAlias(to.toLowerCase())) {
    const owner = await resolveAlias(to.toLowerCase());
    if (!owner) { setMsg("assetSendMsg", i18("assets.aliasMissing", "That alias isn't registered."), "err"); return; }
    to = owner;
  }
  if (!validateAddress(to)) { setMsg("assetSendMsg", i18("assets.badTo", "Recipient must be a valid address or registered alias."), "err"); return; }
  let amount;
  try { amount = assetToRaw($("assetSendAmt").value, a.dec); } catch (e) { setMsg("assetSendMsg", e.message, "err"); return; }
  if (amount <= 0n) { setMsg("assetSendMsg", i18("msg.amountPos", "Amount must be greater than zero."), "err"); return; }
  if (amount > BigInt(a.balance)) { setMsg("assetSendMsg", i18("assets.tooMuch", "More than you hold."), "err"); return; }
  const ok = await assetBlob({ op: "asset_transfer", asset: a.id, to, amount },
    i18("assets.dlgSend", "Send asset"), "assetSendMsg",
    [{ k: i18("assets.asset", "Asset"), v: a.sym }, { k: i18("dlg.to", "To"), v: to },
     { k: i18("assets.amount", "Amount"), v: assetToDisplay(amount, a.dec) + " " + a.sym }]);
  if (ok) { $("assetSendAmt").value = ""; }
}

async function assetCreate() {
  const sym = ($("assetNewSym").value || "").trim();
  const name = ($("assetNewName").value || "").trim();
  const dec = parseInt($("assetNewDec").value, 10);
  const mintable = $("assetNewMintable").checked;
  const uri = ($("assetNewUri").value || "").trim();
  if (!sym || sym.length > 12) { setMsg("assetCreateMsg", i18("assets.symRule", "Symbol must be 1–12 characters."), "err"); return; }
  if (!name || name.length > 64) { setMsg("assetCreateMsg", i18("assets.nameRule", "Name must be 1–64 characters."), "err"); return; }
  if (!(dec >= 0 && dec <= 18)) { setMsg("assetCreateMsg", i18("assets.decRule", "Decimals must be 0–18."), "err"); return; }
  if (uri.length > 128) { setMsg("assetCreateMsg", i18("assets.uriRule", "Link must be 128 characters or fewer."), "err"); return; }
  let supply;
  try { supply = assetToRaw($("assetNewSupply").value || "0", dec); } catch (e) { setMsg("assetCreateMsg", e.message, "err"); return; }
  // The id is DERIVED from (issuer, seed), so the seed only has to be one this issuer has not used. Pick the
  // next free one from what they already issued rather than a random number, so ids stay small and legible.
  const used = new Set(_myIssued.map((a) => a.seed));
  let seed = 1; while (used.has(seed)) seed++;
  const payload = { op: "asset_create", seed, name, sym, dec, supply, mintable };
  if (uri) payload.uri = uri;
  await assetBlob(payload,
    i18("assets.dlgIssue", "Issue asset"), "assetCreateMsg",
    [{ k: i18("assets.sym", "Symbol"), v: sym }, { k: i18("assets.name", "Name"), v: name },
     { k: i18("assets.supply", "Initial supply"), v: assetToDisplay(supply, dec) },
     { k: i18("assets.mintableQ", "Mintable"), v: mintable ? i18("assets.yes", "yes — you can issue more later")
                                                           : i18("assets.noFixed", "no — supply is fixed forever") }]);
}

async function assetMint() {
  const id = $("assetIssuedId").value, a = _assetById(id);
  if (!a) { setMsg("assetIssueMsg", i18("assets.pickMintable", "Pick a mintable asset you issued."), "err"); return; }
  let to = ($("assetMintTo").value || "").trim() || state.wallet.address;
  if (looksLikeAlias(to.toLowerCase())) to = (await resolveAlias(to.toLowerCase())) || to;
  if (!validateAddress(to)) { setMsg("assetIssueMsg", i18("assets.badTo", "Recipient must be a valid address or registered alias."), "err"); return; }
  let amount;
  try { amount = assetToRaw($("assetMintAmt").value, a.dec); } catch (e) { setMsg("assetIssueMsg", e.message, "err"); return; }
  if (amount <= 0n) { setMsg("assetIssueMsg", i18("msg.amountPos", "Amount must be greater than zero."), "err"); return; }
  await assetBlob({ op: "asset_mint", asset: a.id, to, amount },
    i18("assets.dlgMint", "Mint asset"), "assetIssueMsg",
    [{ k: i18("assets.asset", "Asset"), v: a.sym }, { k: i18("dlg.to", "To"), v: to },
     { k: i18("assets.amount", "Amount"), v: assetToDisplay(amount, a.dec) + " " + a.sym }]);
}

async function assetRenounce() {
  const id = $("assetIssuedId").value, a = _assetById(id);
  if (!a) { setMsg("assetIssueMsg", i18("assets.pickMintable", "Pick a mintable asset you issued."), "err"); return; }
  await assetBlob({ op: "asset_renounce", asset: a.id },
    i18("assets.dlgRenounce", "Renounce minting"), "assetIssueMsg",
    [{ k: i18("assets.asset", "Asset"), v: a.sym },
     { k: i18("assets.warn", "Warning"), v: i18("assets.renounceWarn", "PERMANENT — the supply can never grow again.") }]);
}

// Update an issued asset's metadata/logo pointer (asset_set_uri). Reversible, issuer-only — unlike renounce.
async function assetUpdateUri() {
  const id = $("assetIssuedId").value, a = _myIssued.find((x) => x.id === id);
  if (!a) { setMsg("assetIssueMsg", i18("assets.pickIssued", "Pick an asset you issued."), "err"); return; }
  const uri = ($("assetSetUri").value || "").trim();
  if (uri.length > 128) { setMsg("assetIssueMsg", i18("assets.uriRule", "Link must be 128 characters or fewer."), "err"); return; }
  const ok = await assetBlob({ op: "asset_set_uri", asset: a.id, uri },
    i18("assets.dlgSetUri", "Update logo / link"), "assetIssueMsg",
    [{ k: i18("assets.asset", "Asset"), v: a.sym },
     { k: i18("assets.uriLabel", "Link"), v: uri || i18("assets.uriCleared", "(cleared)") }]);
  if (ok) $("assetSetUri").value = "";
}

async function assetBurn() {
  const id = $("assetBurnId").value, a = _assetById(id);
  if (!a) { setMsg("assetBurnMsg", i18("assets.pick", "Pick an asset first."), "err"); return; }
  let amount;
  try { amount = assetToRaw($("assetBurnAmt").value, a.dec); } catch (e) { setMsg("assetBurnMsg", e.message, "err"); return; }
  if (amount <= 0n) { setMsg("assetBurnMsg", i18("msg.amountPos", "Amount must be greater than zero."), "err"); return; }
  if (amount > BigInt(a.balance)) { setMsg("assetBurnMsg", i18("assets.tooMuch", "More than you hold."), "err"); return; }
  const ok = await assetBlob({ op: "asset_burn", asset: a.id, amount },
    i18("assets.dlgBurn", "Burn asset"), "assetBurnMsg",
    [{ k: i18("assets.asset", "Asset"), v: a.sym },
     { k: i18("assets.amount", "Amount"), v: assetToDisplay(amount, a.dec) + " " + a.sym },
     { k: i18("assets.warn", "Warning"), v: i18("assets.burnWarn", "Destroyed — this lowers the total supply.") }]);
  if (ok) $("assetBurnAmt").value = "";
}

/* DELEGATED SPEND (doc/assets.md §7a) — approve/allowance/transferFrom in the wallet. Two lists: approvals
 * you GRANTED (with revoke) and approvals granted TO YOU (spendable). Amounts are per-asset decimal. */
let _allowGranted = [], _allowToYou = [];

async function allowFetch(params) {
  const u = execBase() + "/exec/allowances?" + new URLSearchParams({ ...params, provisional: 1 }).toString();
  const j = await (await fetch(u, { cache: "no-store" })).json();
  return (j && j.allowances) || [];
}

async function renderAllowances() {
  if (!$("allowGranted") || !state.wallet) return;
  const me = state.wallet.address;
  try {
    [_allowGranted, _allowToYou] = await Promise.all([allowFetch({ owner: me }), allowFetch({ spender: me })]);
  } catch (e) {
    $("allowGranted").textContent = i18("assets.execDown", "Execution node unreachable."); return;
  }
  $("allowGranted").innerHTML = _allowGranted.length ? _allowGranted.map((x) =>
    '<div style="margin:.3rem 0"><b>' + escapeHtml(assetToDisplay(x.amount, x.dec)) + " " + escapeHtml(x.sym) + '</b>'
    + ' → <span class="mono">' + escapeHtml(_abShort(x.spender)) + '</span> '
    + '<button class="revoke" data-asset="' + escapeHtml(x.asset) + '" data-spender="' + escapeHtml(x.spender)
    + '" style="padding:2px 8px">' + escapeHtml(i18("allow.revoke", "revoke")) + '</button></div>').join("")
    : '<span class="faint">' + i18("allow.noneGranted", "You have granted no approvals.") + '</span>';
  $("allowToYou").innerHTML = _allowToYou.length ? _allowToYou.map((x) =>
    '<div style="margin:.3rem 0"><b>' + escapeHtml(assetToDisplay(x.amount, x.dec)) + " " + escapeHtml(x.sym) + '</b>'
    + ' ' + i18("allow.from", "from") + ' <span class="mono">' + escapeHtml(_abShort(x.owner)) + '</span></div>').join("")
    : '<span class="faint">' + i18("allow.noneToYou", "No one has approved you.") + '</span>';
  // selects: approve against an asset you hold; spend an allowance granted to you
  const sel = $("allowAsset");
  if (sel) {
    const prev = sel.value;
    sel.innerHTML = (_myAssets || []).map((a) => '<option value="' + escapeHtml(a.id) + '">' + escapeHtml(a.sym)
      + " — " + escapeHtml(a.name) + "</option>").join("");
    if (prev && (_myAssets || []).some((a) => a.id === prev)) sel.value = prev;
  }
  const ssel = $("allowSpendId");
  if (ssel) {
    ssel.innerHTML = _allowToYou.map((x, i) => '<option value="' + i + '">' + escapeHtml(x.sym) + " — "
      + i18("allow.upTo", "up to") + " " + escapeHtml(assetToDisplay(x.amount, x.dec)) + " "
      + i18("allow.of", "of") + " " + escapeHtml(_abShort(x.owner)) + "</option>").join("");
  }
}

async function assetApprove(assetId, spender, amountStr) {
  const a = (_myAssets || []).find((x) => x.id === assetId) || _allowGranted.find((x) => x.asset === assetId);
  if (!a) { setMsg("allowMsg", i18("assets.pick", "Pick an asset first."), "err"); return; }
  let sp = (spender || "").trim();
  if (looksLikeAlias(sp.toLowerCase())) sp = (await resolveAlias(sp.toLowerCase())) || sp;
  if (!validateAddress(sp)) { setMsg("allowMsg", i18("assets.badTo", "Recipient must be a valid address or registered alias."), "err"); return; }
  let amount;
  try { amount = assetToRaw(amountStr, a.dec); } catch (e) { setMsg("allowMsg", e.message, "err"); return; }
  if (amount < 0n) { setMsg("allowMsg", i18("msg.amountPos", "Amount must be greater than zero."), "err"); return; }
  const ok = await assetBlob({ op: "asset_approve", asset: assetId, spender: sp, amount: Number(amount) },
    amount > 0n ? i18("allow.dlgApprove", "Approve spender") : i18("allow.dlgRevoke", "Revoke approval"), "allowMsg",
    [{ k: i18("assets.asset", "Asset"), v: a.sym }, { k: i18("allow.spender", "Spender"), v: _abShort(sp) },
     { k: i18("assets.amount", "Amount"), v: amount > 0n ? assetToDisplay(amount, a.dec) + " " + a.sym : i18("allow.revoked", "0 (revoked)") }]);
  if (ok) { $("allowSpender").value = ""; $("allowAmt").value = ""; setTimeout(() => renderAssets().catch(() => {}), 1500); }
}

async function assetTransferFrom() {
  const x = _allowToYou[parseInt($("allowSpendId").value, 10)];
  if (!x) { setMsg("allowSpendMsg", i18("allow.pickGrant", "Pick an approval to spend."), "err"); return; }
  let to = ($("allowSpendTo").value || "").trim();
  if (looksLikeAlias(to.toLowerCase())) to = (await resolveAlias(to.toLowerCase())) || to;
  if (!validateAddress(to)) { setMsg("allowSpendMsg", i18("assets.badTo", "Recipient must be a valid address or registered alias."), "err"); return; }
  let amount;
  try { amount = assetToRaw($("allowSpendAmt").value, x.dec); } catch (e) { setMsg("allowSpendMsg", e.message, "err"); return; }
  if (amount <= 0n) { setMsg("allowSpendMsg", i18("msg.amountPos", "Amount must be greater than zero."), "err"); return; }
  if (amount > BigInt(x.amount)) { setMsg("allowSpendMsg", i18("allow.overGrant", "More than you are approved for."), "err"); return; }
  const ok = await assetBlob({ op: "asset_transfer_from", asset: x.asset, from: x.owner, to, amount: Number(amount) },
    i18("allow.dlgSpend", "Spend an approval"), "allowSpendMsg",
    [{ k: i18("assets.asset", "Asset"), v: x.sym }, { k: i18("allow.fromOwner", "From"), v: _abShort(x.owner) },
     { k: i18("dlg.to", "To"), v: _abShort(to) },
     { k: i18("assets.amount", "Amount"), v: assetToDisplay(amount, x.dec) + " " + x.sym }]);
  if (ok) { $("allowSpendAmt").value = ""; }
}

function assetsWire() {
  if (_assetsWired) return;
  _assetsWired = true;
  if ($("btnAssetSend")) $("btnAssetSend").onclick = () => assetSend().catch((e) => setMsg("assetSendMsg", e.message, "err"));
  if ($("btnAssetSendMax")) $("btnAssetSendMax").onclick = () => {
    const a = _assetById($("assetSendId").value);
    if (a) $("assetSendAmt").value = assetToDisplay(a.balance, a.dec);
  };
  if ($("btnAssetCreate")) $("btnAssetCreate").onclick = () => assetCreate().catch((e) => setMsg("assetCreateMsg", e.message, "err"));
  if ($("btnAssetMint")) $("btnAssetMint").onclick = () => assetMint().catch((e) => setMsg("assetIssueMsg", e.message, "err"));
  if ($("btnAssetRenounce")) $("btnAssetRenounce").onclick = () => assetRenounce().catch((e) => setMsg("assetIssueMsg", e.message, "err"));
  if ($("btnAssetSetUri")) $("btnAssetSetUri").onclick = () => assetUpdateUri().catch((e) => setMsg("assetIssueMsg", e.message, "err"));
  if ($("btnAssetBurn")) $("btnAssetBurn").onclick = () => assetBurn().catch((e) => setMsg("assetBurnMsg", e.message, "err"));
  if ($("btnAllowApprove")) $("btnAllowApprove").onclick = () =>
    assetApprove($("allowAsset").value, $("allowSpender").value, $("allowAmt").value).catch((e) => setMsg("allowMsg", e.message, "err"));
  if ($("btnAllowSpend")) $("btnAllowSpend").onclick = () => assetTransferFrom().catch((e) => setMsg("allowSpendMsg", e.message, "err"));
  // revoke buttons are rendered per-row: one delegated listener reads the row's asset+spender and approves 0
  if ($("allowGranted")) $("allowGranted").onclick = (e) => {
    const b = e.target.closest(".revoke"); if (!b) return;
    assetApprove(b.getAttribute("data-asset"), b.getAttribute("data-spender"), "0").catch((err) => setMsg("allowMsg", err.message, "err"));
  };
}

/* ---------------------------------------------------------------------------------------------------
 * RESERVE VAULTS (doc/reserve.md) — back a token with locked NADO, redeemable pro-rata by holders,
 * releasable by the creator only after an announced notice. Same deployment serves every vault, keyed by
 * a `vid`; state reads as decoded _view maps (own/ast/res/out/ntc/pnd/rdy), reserve in UNITs (1 UNIT =
 * VAULT_UNIT raw), notice/rdy in blocks. The FLOOR is display-only and cross-checked: the contract cannot
 * see an asset's supply or mintable flag, so a declared floor is only trustworthy when the registry says
 * the asset is fixed-supply AND its live supply still equals the vault's outstanding (renderVaults).
 * ------------------------------------------------------------------------------------------------- */
const RESERVE_CID = "0ce22fd93ec4c803bd38cecf799a5aed";   // execnode/games/reserve.py — the cid the exec node HOLDS
                                                        // (2026-09-23: the previous constant named a contract that no
                                                        // longer existed on the exec node, so the reserve page could not work)
const VAULT_UNIT = 100000000n;                            // reserve.UNIT — raw per stored reserve unit
const VAULT_MIN_NOTICE = 14400;                           // reserve.MIN_NOTICE — 1 day at 6s blocks
const VAULT_BOUND = 1n << 31n;                            // reserve.BOUND — both reserve(UNITs) and outstanding < this
let _vaults = [];

// reserve UNITs -> NADO display (a UNIT is VAULT_UNIT raw; rawToNado divides by RAW)
function vaultResToNado(units) { return rawToNado(BigInt(units) * VAULT_UNIT); }

async function renderVaults() {
  if (!$("vaultList")) return;
  let sto = {}, allAssets = [], tipNum = 0;
  try {
    const [c, assets, latest] = await Promise.all([
      fetch(execBase() + "/exec/contract?cid=" + RESERVE_CID + "&provisional=1", { cache: "no-store" }).then((r) => r.json()),
      assetFetch({}),                          // every asset's metadata (provisional) -> id -> meta for the cross-check
      getLatestBlock(),
    ]);
    sto = (c && c.storage) || {};
    allAssets = assets;
    tipNum = (latest && latest.block_number) || 0;
  } catch (e) {
    $("vaultList").textContent = i18("assets.execDown", "Execution node unreachable.");
    return;
  }
  // decode_view returns an asset id (`ast`) as a raw 256-bit word — a JSON number past 2^53, so JS has
  // already rounded it by the time we see it (the registry, by contrast, sends `id` as an exact STRING).
  // Match on the lossy double on BOTH sides — Number(exact-string) === the-rounded-number for the same
  // integer — then take the EXACT id back from the matched asset, because `redeem` must escrow against the
  // real id, not the rounded one. (A collision needs two ids rounding to one double: spacing is ~1024 at
  // 2^63 over pseudo-random ids, so it is astronomically unlikely for any realistic asset count.)
  const meta = {}; allAssets.forEach((a) => { meta[Number(a.id)] = a; });
  const own = sto.own || {}, ast = sto.ast || {}, res = sto.res || {}, out = sto.out || {},
        ntc = sto.ntc || {}, pnd = sto.pnd || {}, rdy = sto.rdy || {};
  const me = state.wallet && state.wallet.address;

  _vaults = Object.keys(own).map((vid) => {
    const a = meta[ast[vid]] || null;
    const assetId = a ? a.id : String(ast[vid]);         // exact when matched — what redeem/selects must use
    const reserve = BigInt(res[vid] || 0), outstanding = BigInt(out[vid] || 0);
    // The floor is real ONLY if the asset is fixed-supply AND its live supply still equals the vault's
    // outstanding (redemptions burn, so those two fall together — a gap means the declaration was inflated
    // or the creator kept minting). doc/reserve.md §4. Never show a floor number we cannot stand behind.
    let verified = false, why = "";
    if (!a) { why = i18("vault.assetGone", "asset not found"); }
    else if (a.mintable) { why = i18("vault.unverMint", "unverified — token can still be minted"); }
    else if (BigInt(a.supply) !== outstanding) { why = i18("vault.unverSupply", "unverified — declared supply ≠ live supply"); }
    else { verified = true; }
    // floor per WHOLE token, in NADO: (reserve/outstanding) tokens-base-units, scaled by 10^dec, UNIT->raw
    let floorNado = null;
    if (a && outstanding > 0n) {
      const rawPerToken = reserve * VAULT_UNIT * (10n ** BigInt(a.dec)) / outstanding;
      floorNado = rawToNado(rawPerToken);
    }
    const pending = BigInt(pnd[vid] || 0), readyAt = Number(rdy[vid] || 0);
    return { vid, assetId, a, sym: a ? a.sym : "?", dec: a ? a.dec : 0,
             reserve, outstanding, notice: Number(ntc[vid] || 0), verified, why, floorNado,
             pending, readyAt, mine: own[vid] === me, ownerAddr: own[vid] };
  }).sort((x, y) => Number(y.notice - x.notice));   // longest-commitment first — the strongest signal on top

  // list
  $("vaultList").innerHTML = _vaults.length ? _vaults.map((v) => {
    const floor = v.verified && v.floorNado != null
      ? '<b>' + escapeHtml(v.floorNado) + " NADO</b> " + i18("vault.perToken", "floor / " + v.sym)
      : '<span class="warn">⚠ ' + escapeHtml(v.why) + '</span>'
        + (v.floorNado != null ? ' <span class="faint">(' + i18("vault.wouldBe", "would show") + " "
            + escapeHtml(v.floorNado) + " NADO)</span>" : "");
    let release = "";
    if (v.pending > 0n) {
      const left = v.readyAt - tipNum;
      release = left > 0
        ? '<span class="warn">· ' + i18("vault.releasing", "creator withdrawing {a} NADO — releasable in {n} blocks (~{t})",
            { a: vaultResToNado(v.pending), n: left, t: blocksToEta(left) }) + "</span>"
        : '<span class="warn">· ' + i18("vault.releasable", "creator can withdraw {a} NADO now",
            { a: vaultResToNado(v.pending) }) + "</span>";
    }
    return '<div style="margin:.4rem 0;padding:.4rem .6rem;border:1px solid var(--border);border-radius:10px">'
      + '<b>' + escapeHtml(v.sym) + '</b> ' + floor
      + ' <span class="faint">· ' + i18("vault.reserveIs", "reserve") + " " + escapeHtml(vaultResToNado(v.reserve)) + " NADO"
      + ' · ' + i18("vault.noticeIs", "notice") + " " + escapeHtml(blocksToEta(v.notice))
      + (v.mine ? " · " + i18("vault.yours", "yours") : "") + '</span> ' + release + '</div>';
  }).join("") : '<span class="faint">' + i18("vault.none", "No reserve vaults yet.") + '</span>';

  // selects
  const optFor = (v) => '<option value="' + escapeHtml(v.vid) + '">' + escapeHtml(v.sym)
    + " — " + i18("vault.reserveIs", "reserve") + " " + escapeHtml(vaultResToNado(v.reserve)) + " NADO</option>";
  const held = new Set((_myAssets || []).map((a) => a.id));
  const fillV = (id, list) => {
    const sel = $(id); if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = list.map(optFor).join("");
    if (prev && list.some((v) => v.vid === prev)) sel.value = prev;
  };
  fillV("vaultRedeemId", _vaults.filter((v) => held.has(v.assetId)));   // vaults whose token you hold
  fillV("vaultBackId", _vaults);
  fillV("vaultManageId", _vaults.filter((v) => v.mine));
  // open: your issued fixed-supply assets not already vaulted (a floor over a mintable token can't verify)
  const vaulted = new Set(_vaults.map((v) => v.assetId));
  const openable = (_myIssued || []).filter((a) => !a.mintable && !vaulted.has(a.id));
  const osel = $("vaultOpenAsset");
  if (osel) osel.innerHTML = openable.length
    ? openable.map((a) => '<option value="' + escapeHtml(a.id) + '">' + escapeHtml(a.sym) + " — "
        + i18("assets.supplyIs", "supply") + " " + escapeHtml(assetToDisplay(a.supply, a.dec)) + "</option>").join("")
    : '<option value="" disabled>' + i18("vault.noOpenable", "issue a fixed-supply token first") + "</option>";
  vaultsWire();
}

function _vaultById(vid) { return _vaults.find((v) => v.vid === vid) || null; }

/* One vault write = a signed `call` blob. value (native reserve) / asset (redeemed tokens) ride INSIDE the
 * payload, escrowed from your EXECUTION-LAYER balance and refunded exactly on revert — same as any game. The
 * L1 fee below is separate (native, from spendable). Mirrors assetBlob so the six actions can't drift. */
async function vaultCall(method, args, opts, label, msgId, rows) {
  if (!state.wallet) return false;
  const acc = await getAccount(state.wallet.address);
  const fee = await currentFeeRaw();
  if (BigInt(fee) > BigInt((acc && acc.balance) || 0)) {
    setMsg(msgId, i18("assets.needFee", "Not enough NADO for the network fee."), "err"); return false;
  }
  rows = (rows || []).concat([{ k: i18("dlg.fee", "Network fee"), v: rawToNado(fee) + " NADO" }]);
  if (!await uiConfirm({ title: label, rows })) { setMsg(msgId, i18("msg.cancelled", "Cancelled."), null); return false; }
  const latest = await getLatestBlock();
  if (!latest) { setMsg(msgId, i18("rollup.relayDown", "Relay unavailable."), "err"); return false; }
  const payload = { op: "call", contract: RESERVE_CID, method, args };
  if (opts && opts.value != null) payload.value = opts.value;
  if (opts && opts.asset != null) payload.asset = opts.asset;
  const tx = await buildBlobTx(state.wallet, payload, latest.block_number + 8, fee, nowSeconds(),
    guardFrom(latest.block_number));
  const ok = await submitAndReport(tx, label, msgId);
  if (ok) setTimeout(() => renderAssets().catch(() => {}), 1800);   // renderAssets() also refreshes vaults
  return ok;
}

// NADO string -> whole reserve UNITs, or throw. Reserve granularity is 0.01 NADO (one UNIT); anything
// finer would be silently dropped by the contract's value==units*UNIT check, so reject it loudly here.
function vaultNadoToUnits(nadoStr) {
  const raw = nadoToRaw(nadoStr);                       // -> raw (10^10 = 1 NADO)
  if (raw <= 0n) throw new Error(i18("msg.amountPos", "Amount must be greater than zero."));
  if (raw % VAULT_UNIT !== 0n) throw new Error(i18("vault.granular", "Reserve is in steps of 0.01 NADO."));
  const units = raw / VAULT_UNIT;
  if (units >= VAULT_BOUND) throw new Error(i18("vault.tooBig", "Reserve is too large (max ~21.4M NADO)."));
  return { units, raw };
}

async function vaultRedeem() {
  const v = _vaultById($("vaultRedeemId").value);
  if (!v) { setMsg("vaultRedeemMsg", i18("vault.pick", "Pick a vault first."), "err"); return; }
  let amt;
  try { amt = assetToRaw($("vaultRedeemAmt").value, v.dec); } catch (e) { setMsg("vaultRedeemMsg", e.message, "err"); return; }
  if (amt <= 0n) { setMsg("vaultRedeemMsg", i18("msg.amountPos", "Amount must be greater than zero."), "err"); return; }
  const mine = (_myAssets || []).find((a) => a.id === v.assetId);
  if (!mine || amt > BigInt(mine.balance)) { setMsg("vaultRedeemMsg", i18("assets.tooMuch", "More than you hold."), "err"); return; }
  const share = v.outstanding > 0n ? vaultResToNado(v.reserve * amt / v.outstanding) : "0";
  const ok = await vaultCall("redeem", [Number(v.vid)], { value: Number(amt), asset: v.assetId },
    i18("vault.dlgRedeem", "Redeem tokens"), "vaultRedeemMsg",
    [{ k: i18("assets.asset", "Asset"), v: v.sym },
     { k: i18("vault.giveUp", "You hand back"), v: assetToDisplay(amt, v.dec) + " " + v.sym },
     { k: i18("vault.youGet", "You receive"), v: "~" + share + " NADO" }]);
  if (ok) $("vaultRedeemAmt").value = "";
}

async function vaultBack() {
  const v = _vaultById($("vaultBackId").value);
  if (!v) { setMsg("vaultBackMsg", i18("vault.pick", "Pick a vault first."), "err"); return; }
  let u;
  try { u = vaultNadoToUnits($("vaultBackAmt").value); } catch (e) { setMsg("vaultBackMsg", e.message, "err"); return; }
  if (v.reserve + u.units >= VAULT_BOUND) { setMsg("vaultBackMsg", i18("vault.tooBig", "Reserve is too large (max ~21.4M NADO)."), "err"); return; }
  const ok = await vaultCall("back", [Number(v.vid), Number(u.units)], { value: Number(u.raw) },
    i18("vault.dlgBack", "Add reserve"), "vaultBackMsg",
    [{ k: i18("assets.asset", "Asset"), v: v.sym },
     { k: i18("vault.adds", "Adds to reserve"), v: rawToNado(u.raw) + " NADO" }]);
  if (ok) $("vaultBackAmt").value = "";
}

async function vaultOpen() {
  const assetId = $("vaultOpenAsset").value;
  const a = (_myIssued || []).find((x) => x.id === assetId);
  if (!a) { setMsg("vaultOpenMsg", i18("vault.pickAsset", "Pick a token you issued."), "err"); return; }
  if (a.mintable) { setMsg("vaultOpenMsg", i18("vault.mustFix", "Renounce minting first — a floor over a mintable token can't be verified."), "err"); return; }
  if (BigInt(a.supply) >= VAULT_BOUND) { setMsg("vaultOpenMsg", i18("vault.supplyBig", "This token's supply is too large to back (max ~2.1B base units)."), "err"); return; }
  const days = parseInt($("vaultOpenNotice").value, 10);
  if (!(days >= 1)) { setMsg("vaultOpenMsg", i18("vault.noticeMin", "Notice must be at least 1 day."), "err"); return; }
  let u;
  try { u = vaultNadoToUnits($("vaultOpenReserve").value); } catch (e) { setMsg("vaultOpenMsg", e.message, "err"); return; }
  const notice = days * VAULT_MIN_NOTICE;
  const vid = _vaults.reduce((mx, v) => Math.max(mx, Number(v.vid)), 0) + 1;   // next free vid
  await vaultCall("open", [vid, a.id, Number(a.supply), notice, Number(u.units)], { value: Number(u.raw) },
    i18("vault.dlgOpen", "Open reserve vault"), "vaultOpenMsg",
    [{ k: i18("assets.asset", "Asset"), v: a.sym + " (" + assetToDisplay(a.supply, a.dec) + ")" },
     { k: i18("vault.reserveIs", "reserve"), v: rawToNado(u.raw) + " NADO" },
     { k: i18("vault.noticeIs", "notice"), v: days + " " + i18("vault.days", "days") + " (" + blocksToEta(notice) + ")" },
     { k: i18("assets.warn", "Warning"), v: i18("vault.noticeLock", "The notice period is PERMANENT and can never be shortened.") }]);
}

async function vaultAnnounce() {
  const v = _vaultById($("vaultManageId").value);
  if (!v) { setMsg("vaultManageMsg", i18("vault.pick", "Pick a vault first."), "err"); return; }
  let u;
  try { u = vaultNadoToUnits($("vaultAnnounceAmt").value); } catch (e) { setMsg("vaultManageMsg", e.message, "err"); return; }
  if (u.units > v.reserve) { setMsg("vaultManageMsg", i18("vault.overReserve", "More than the reserve holds."), "err"); return; }
  await vaultCall("announce", [Number(v.vid), Number(u.units)], null,
    i18("vault.dlgAnnounce", "Announce a withdrawal"), "vaultManageMsg",
    [{ k: i18("assets.asset", "Asset"), v: v.sym },
     { k: i18("vault.withdraws", "Withdraw after notice"), v: rawToNado(u.raw) + " NADO" },
     { k: i18("vault.noticeIs", "notice"), v: blocksToEta(v.notice) + " — " + i18("vault.reAnnounce", "re-announcing restarts the clock") }]);
}

async function vaultCancel() {
  const v = _vaultById($("vaultManageId").value);
  if (!v) { setMsg("vaultManageMsg", i18("vault.pick", "Pick a vault first."), "err"); return; }
  await vaultCall("cancel", [Number(v.vid)], null,
    i18("vault.dlgCancel", "Cancel the withdrawal"), "vaultManageMsg",
    [{ k: i18("assets.asset", "Asset"), v: v.sym }]);
}

async function vaultRelease() {
  const v = _vaultById($("vaultManageId").value);
  if (!v) { setMsg("vaultManageMsg", i18("vault.pick", "Pick a vault first."), "err"); return; }
  await vaultCall("release", [Number(v.vid)], null,
    i18("vault.dlgRelease", "Release the reserve"), "vaultManageMsg",
    [{ k: i18("assets.asset", "Asset"), v: v.sym },
     { k: i18("vault.releases", "Releases up to"), v: vaultResToNado(v.pending) + " NADO" }]);
}

let _vaultsWired = false;
function vaultsWire() {
  if (_vaultsWired) return;
  _vaultsWired = true;
  const bind = (id, fn, msg) => { if ($(id)) $(id).onclick = () => fn().catch((e) => setMsg(msg, e.message, "err")); };
  bind("btnVaultRedeem", vaultRedeem, "vaultRedeemMsg");
  bind("btnVaultBack", vaultBack, "vaultBackMsg");
  bind("btnVaultOpen", vaultOpen, "vaultOpenMsg");
  bind("btnVaultAnnounce", vaultAnnounce, "vaultManageMsg");
  bind("btnVaultCancel", vaultCancel, "vaultManageMsg");
  bind("btnVaultRelease", vaultRelease, "vaultManageMsg");
}

/* bond/unbond move coins between spendable balance and bonded stake. They are ordinary signed txs
 * whose recipient is the reserved protocol name "bond" / "unbond" (see protocol.RESERVED_RECIPIENTS
 * and account_ops.reflect_transaction) — so we reuse buildTransferTx unchanged. */
async function doBond(kind) {
  const isBond = kind === "bond";
  const amtId = isBond ? "bondAmount" : "unbondAmount";
  const btn = $(isBond ? "btnBond" : "btnUnbond");
  let rawAmount;
  try { rawAmount = nadoToRaw($(amtId).value); } catch (e) { setMsg("stakeMsg", i18("msg.badAmount", "Invalid amount."), "err"); return; }
  if (rawAmount <= 0n) { setMsg("stakeMsg", i18("msg.amountPos", "Amount must be greater than zero."), "err"); return; }
  // bond pays the automatic network fee; unbond is FEE-EXEMPT on-chain (fee MUST be 0, else the node
  // rejects it) — so never attach a fee to an unbond.
  const fee = isBond ? await currentFeeRaw() : 0;

  const acc = await getAccount(state.wallet.address);
  const balance = BigInt((acc && acc.balance) || 0);
  const bonded = BigInt((acc && acc.bonded) || 0);
  if (isBond) {
    if (rawAmount + BigInt(fee) > balance) {
      setMsg("stakeMsg", `Insufficient spendable balance: need ${rawToNado(rawAmount + BigInt(fee))} NADO, have ${rawToNado(balance)}.`, "err"); return;
    }
  } else {
    if (rawAmount > bonded) { setMsg("stakeMsg", `Cannot unbond more than bonded (${rawToNado(bonded)} NADO).`, "err"); return; }
  }
  const verb = isBond ? "Bond" : "Unbond";   // internal label for submitAndReport / logs (not user-facing)
  const okBond = await uiConfirm({
    title: isBond ? i18("btn.bond", "Deposit to savings") : i18("btn.unbond", "Withdraw from savings"),
    rows: [
      { k: i18("dlg.amount", "Amount"), v: rawToNado(rawAmount) + " NADO" },
      { k: i18("dlg.direction", "Direction"), v: isBond ? i18("dlg.dirBond", "spendable → savings") : i18("dlg.dirUnbond", "savings → spendable") },
      { k: i18("dlg.fee", "Network fee"), v: isBond ? rawToNado(fee) + " NADO" : i18("dlg.free", "Free (no fee)") },
    ],
    note: isBond ? null : i18("dlg.lockNote", "Savings stay locked {n} blocks after withdrawing.", { n: BOND_UNLOCK_DELAY }),
  });
  if (!okBond) { setMsg("stakeMsg", i18("msg.cancelled", "Cancelled."), null); return; }
  btn.disabled = true;
  try {
    const targetBlock = await nextTargetBlock();
    // PUBKEY-ONCE: omit the 1312-byte public_key once the sender's pubkey is established on-chain.
    const tx = await buildTransferTx(state.wallet, kind, rawAmount, fee, targetBlock, "", nowSeconds(), !pubkeyEstablished(acc));
    if (await submitAndReport(tx, verb, "stakeMsg")) $(amtId).value = "";
  } catch (e) { setMsg("stakeMsg", verb + " " + i18("msg.failed", "failed:") + " " + e.message, "err"); }
  finally { btn.disabled = false; }
}

// Read-only summaries: two decimals, not the ten of the raw unit (a line read "room 99046.1618097931 NADO" on
// 2026-09-08). Inputs the user edits keep rawToNado's exact value.
function nadoShort(raw) { const t = rawToNado(BigInt(raw || 0)); const i = t.indexOf("."); return i < 0 ? t : t.slice(0, i + 3).replace(/\.?0+$/, ""); }
/* AUTO-BOND: compound a configured % of newly-mined spendable earnings straight into bonded stake.
 * Mirrors the node's core_loop.maybe_auto_bond EXACTLY: throttled to one bond per epoch, accrues
 * below the AUTO_BOND_MIN_RAW dust floor instead of emitting fee-dominated dust txs. No upper stop:
 * bonded weight is linear in stake. `acc` is the just-fetched /get_account.
 * Called from the mining poll loop while mining + registered. Best-effort; never throws to the loop. */
function setAutoBondPct(pct) {
  pct = Math.max(0, Math.min(100, Math.floor(Number(pct) || 0)));
  state.autoBondPct = pct;
  // Always persist — INCLUDING 0 — so an explicit "off" is remembered and does NOT fall back to the
  // AUTO_BOND_DEFAULT_PCT default on the next load (which only applies when nothing was ever set).
  try { localStorage.setItem(LS_AUTOBOND, String(pct)); } catch (e) {}
  const note = $("autoBondNote");
  if (note) note.textContent = pct
    ? `${i18("autobond.onA", "On — saving")} ${pct}% ${i18("autobond.onB", "of what you earn each epoch — block rewards and the presence dividend.")}`
    : i18("autobond.off", "Off — collecting rewards stay in your spendable balance.");
  // keep BOTH controls (Stake tab + mining card) in sync, without clobbering the one being typed into
  for (const id of ["autoBondPct", "autoBondPctMine"]) {
    const el = $(id);
    if (el && el !== document.activeElement) el.value = String(pct);
  }
  return pct;
}

async function maybeAutoBond(acc, ms) {
  const pct = state.autoBondPct;
  if (!pct || pct <= 0 || !state.mining || !state.wallet) return;
  if (!acc || acc.registered !== 1) return;               // only once we're actually mining on-chain
  const epoch = (ms && typeof ms.epoch === "number") ? ms.epoch
    : (state.latest != null ? Math.floor((state.latest + 8) / EPOCH_LENGTH) : null);
  if (epoch == null || epoch === state.lastAutoBondEpoch) return;  // one auto-bond per epoch

  const balance = BigInt(acc.balance ?? 0);
  const bonded = BigInt(acc.bonded ?? 0);
  // NEVER STACK auto-bonds: if the previous one hasn't landed yet (bonded not risen to its target), skip
  // this epoch. Otherwise the same rewards get bonded again while the first bond still sits in the mempool,
  // and the node rejects the overlap as "overspending balance" — exactly what happens when a phone locks
  // and then resumes several epochs later. Times out after 3 epochs so a dropped bond never wedges it.
  if (state.autoBondPending) {
    const landed = bonded >= state.autoBondPending.target;
    if (landed || (epoch - state.autoBondPending.epoch) > 3) {
      // The baseline was advanced optimistically at submit time, so a bond that LANDED needs no
      // reconciliation. One that timed out never happened: give its slice of the mining gain back, so
      // those earnings are retried instead of being written off. (This used to snap the baseline to
      // `balance` in both cases — which, now that the baseline counts MINED coins, would have written a
      // balance figure into a produced-denominated counter and broken the accounting outright.)
      if (!landed) {
        if (state.autoBondPending.consumed) state.autoBondBaseline -= state.autoBondPending.consumed;
        if (state.autoBondPending.fromDiv) state.autoBondDividend += state.autoBondPending.fromDiv;   // give the dividend slice back too
      }
      state.autoBondPending = null;
    } else {
      return;
    }
  }
  // EARNINGS ARE MINED COINS, NOT INCOMING COINS. This baselined on BALANCE, so every credit the wallet
  // received counted as "new mining rewards" and got swept into savings behind a 24h timelock: a transfer
  // from a friend, a faucet payout, a bridge deposit, and — worst — a matured `withdraw`, which put the
  // coins the user had just deliberately taken OUT of savings straight back in. `produced` is the chain's
  // counter of what this address actually MINED, so it moves only on a won slot. Same fix as the node's
  // core_loop.maybe_auto_bond, which this mirrors.
  const mined = BigInt(acc.produced ?? 0);
  if (state.autoBondBaseline == null) { state.autoBondBaseline = mined; return; }    // only future mining
  let minedGain = mined - state.autoBondBaseline;
  if (minedGain < 0n) { state.autoBondBaseline = mined; minedGain = 0n; }            // a reorg took some back
  // EARNINGS = MINED + DIVIDEND CLAIMED. Two counters because they are denominated differently: the mined
  // side is a delta of the chain's own `produced`, the dividend side a tally of claims we submitted.
  const gain = minedGain + state.autoBondDividend;
  if (gain <= 0n) return;                                                            // nothing earned since

  let toBond = (gain * BigInt(pct)) / 100n;
  const fee = MIN_TX_FEE;
  if (toBond < AUTO_BOND_MIN_RAW || balance < toBond + BigInt(fee)) return;          // accrue (no rebaseline)

  try {
    await refreshNetIdentity();   // bind this background bond to the relay's CURRENT chain, not boot-time
    const targetBlock = await nextTargetBlock();
    const tx = await buildTransferTx(state.wallet, "bond", toBond, fee, targetBlock, "", nowSeconds(), !pubkeyEstablished(acc));
    const res = await submitTransaction(tx);
    if (res.data && res.data.result) {
      state.lastAutoBondEpoch = epoch;
      // Consume only the slice of the MINED gain this bond covers — the whole gain when nothing clamped,
      // less when the cap cut it down, so the remainder stays claimable on a later pass. Moves forward
      // over mined coins only; a received or withdrawn credit can never enter the baseline.
      const covered = (toBond * 100n) / BigInt(pct);
      const consumed = gain < covered ? gain : covered;
      // SPEND THE DIVIDEND TALLY FIRST, the mined baseline with what is left: the baseline may only ever
      // move forward over coins `produced` actually counted, so a dividend must never enter it.
      const fromDiv = consumed < state.autoBondDividend ? consumed : state.autoBondDividend;
      state.autoBondDividend -= fromDiv;
      // wait for THIS to land before the next, and remember what it consumed so a timeout can undo it
      state.autoBondPending = { target: bonded + toBond, epoch, consumed: consumed - fromDiv, fromDiv };
      state.autoBondBaseline += (consumed - fromDiv);
      log("ok", i18("log.autoBonded", "Auto-bonded {a} NADO ({p}% of {g} newly collected) → bonded lane.", {a: rawToNado(toBond), p: pct, g: rawToNado(gain)}));
      refreshDashboard().catch(() => {});
    } else {
      const m = res.data && (res.data.message || JSON.stringify(res.data));
      log("err", i18("log.autoBondRejected", "Auto-bond rejected: {m}", {m}));
    }
  } catch (e) {
    // a relay bounce mid-tick is not an auto-bond failure: the next tick retries (2026-09-07 "failed to fetch")
    if (isTransient(e)) { setConn(false); return; }
    log("err", i18("log.autoBondError", "Auto-bond error: {m}", {m: e.message}));
  }
}

/* ----------------------------------------------------------------------------------------------
 * RANDAO duty (MANDATORY for bonded stake): commit a secret for epoch E in E-2, reveal it in E-1's
 * finalized window. Consensus filters the bonded-lane producer draw to validators that REVEALED
 * for the epoch (randao_eligible_bonded) — a bonded identity that skips this earns NOTHING that
 * epoch. Mirrors the node's maybe_randao: best-effort, retried while each window lasts, secrets in
 * localStorage so a tab reload between commit (E-2) and reveal (E-1) doesn't forfeit the epoch.
 * The tab must be open sometime during BOTH windows (each >= ~5 min at 10 s blocks); an always-on
 * node remains the reliable way to run serious stake.
 * -------------------------------------------------------------------------------------------- */
const RANDAO_RETRY_BLOCKS = 12;          // re-submit an unconfirmed commit/reveal every ~2 min
function randaoKey() { return "nado_randao_" + state.wallet.address; }
function loadRandao() { try { return JSON.parse(localStorage.getItem(randaoKey()) || "{}"); } catch { return {}; } }
function saveRandao(m) { try { localStorage.setItem(randaoKey(), JSON.stringify(m)); } catch (e) { /* quota */ } }
// The epoch secret is DERIVED from the wallet key (like ETH validators' deterministic randao_reveal):
// every device holding this wallet computes the SAME secret, so multi-device mining can never
// split-brain an epoch. Only the key holder can compute it; the commit binds it two epochs ahead.
// A SECRET NEVER REPEATS ACROSS A REROLL (audit 2026-09-24, lower; confirmed 2026-10-18). Epoch numbers restart at every
// reroll, so H(domain, seed, epoch) gave the new chain's epoch E the very secret this validator REVEALED for epoch E on
// the old one: public, so its commitment's opening was known in advance. From generation 29 the chain's id is part of
// the secret. Generation 28 keeps the form it started with (switching mid-generation would break a commitment already
// made with it: a missed reveal), and a reroll restarts the epochs, so no commitment straddles the change.
function randaoSecretFor(epoch) {
  const seed = masterSeedOf() || state.wallet.privateKey;
  return Number(P.CHAIN_GENERATION || 0) >= 29
    ? blake2bHash([DOMAIN_RANDAO_SECRET, seed, CHAIN_ID, Number(epoch)])
    : blake2bHash([DOMAIN_RANDAO_SECRET, seed, Number(epoch)]);
}

let _randaoBusy = false;
const _randaoDead = new Set();     // epochs with a DETERMINISTIC reveal rejection — same inputs give the same
                                   // answer, so a resubmit can never succeed; never send one twice
// The three rejections that can never change for a given (sender, epoch). Anchored to the node's own
// assertion text in ops/transaction_ops._validate_reveal_fields — if those strings move, this must too,
// and the cost of missing one is a duty tx that retries forever and takes the attest + commit down with it.
const DEAD_REVEAL_RE = /no matching commit for this reveal|does not open the commitment|already revealed for the epoch/i;
const _dutyDone = {};              // epoch X -> true once our duty tx for X was accepted (no re-submit)

// MERGED EPOCH DUTY (doc/consensus-aggregation.md): the node no longer accepts standalone
// attest/commit/reveal txs — a bonded validator's FFG attest (epoch X) + RANDAO commit (X+2) +
// reveal (X+1) ride in ONE fee-exempt `duty` tx, and only members of epoch X's beacon-sampled
// DUTY COMMITTEE may post it. So we (1) confirm we hold a committee seat via /duty_committee before
// broadcasting anything (a non-member never sends a rejected tx), then (2) submit one duty tx with
// whatever sections are due. Mirrors the node's maybe_epoch_duty; secrets are deterministic from the
// wallet key, so no cross-window storage is needed.
/* The landing window for an epoch duty — the node's rule, line for line (core_loop.py, epoch duty):
 *   min_block = latest + TX_INCLUSION_DELAY          the propagation guard; no producer can build it earlier
 *   max_block = end of epoch X, capped to the reveal window while a reveal is still possible and open
 * Every duty timing rule binds to max_block (attest epoch, commit epoch, reveal window — block_ops.py), so
 * any landing inside the window keeps identical semantics. Pure, so tests/test_duty_window.mjs can lift it. */
function dutyWindow(latest, X, revealPossible) {
  const minBlock = latest + TX_INCLUSION_DELAY;
  const epochHi = (X + 1) * EPOCH_LENGTH - 1;
  const revealHi = (X + 1) * EPOCH_LENGTH - FINALITY_DEPTH - 1;
  let hi = epochHi;
  if (revealPossible && revealHi > latest) hi = Math.min(epochHi, revealHi);
  return { minBlock, tb: hi, revealHi };
}

/* A seatless REVEAL-ONLY duty (protocol.py "RANDAO DUTY CONSISTENCY"): a wallet without a seat in epoch X still reveals the
 * secret it committed for X+1 — committed from epoch X-1, so only when it was seated in X-1 — as long as the landing
 * window lies inside the reveal window. The node accepts it (REVEAL_SEATLESS_HEIGHT, gen 28's gate, inlined in G9);
 * a refusal ends the epoch's attempt. Pure, so tests/test_duty_seatless_reveal.mjs can lift it. Returns the duty data
 * (reveal section ONLY: an unseated attest or commit is refused) or null. */
function seatlessRevealData(X, seatedPrev, revealPossible, win, secretFor) {
  if (!seatedPrev || !revealPossible) return null;
  if (win.minBlock > win.tb || win.tb > win.revealHi) return null;
  return { reveal: { target_epoch: X + 1, secret: secretFor(X + 1) } };
}

async function maybeRandao() {
  if (_randaoBusy || !state.wallet || state.locked || state.latest == null) return;
  _randaoBusy = true;
  try {
    const acc = await getAccount(state.wallet.address);
    if (!acc || BigInt(acc.bonded ?? 0) < B_MIN_RAW) return;   // duties apply to bonded validators only
    const latest = Math.max(state.latest, relayTipEstimate());   // the network's tip, not one lagging relay's (see guardFrom)
    const X = Math.floor(latest / EPOCH_LENGTH);
    for (const k of Object.keys(_dutyDone)) { if (Number(k) < X) delete _dutyDone[k]; }
    for (const e of _randaoDead) { if (e < X) _randaoDead.delete(e); }   // its reveal window is long shut
    if (_dutyDone[X]) return;                                   // already accepted this epoch

    // COMMITTEE GATE: only seat-holders may post a duty tx — check before broadcasting so a
    // non-member never emits a tx the node would reject.
    let inCommittee = false;
    try {
      const r = await fetch(relayBase() + "/duty_committee?epoch=" + X + "&address=" + encodeURIComponent(state.wallet.address), { cache: "no-store" });
      inCommittee = !!(await r.json()).in_committee;
    } catch (e) { return; }                                    // relay hiccup — try next poll
    if (!inCommittee) {
      // NO SEAT THIS EPOCH: still reveal the secret committed while seated (seatlessRevealData). One attempt per
      // epoch: accepted, refused (a max_block of 0 still needs the seat) or dead, the epoch is done.
      let seatedPrev = false;
      try {
        const r0 = await fetch(relayBase() + "/duty_committee?epoch=" + (X - 1) + "&address=" + encodeURIComponent(state.wallet.address), { cache: "no-store" });
        seatedPrev = !!(await r0.json()).in_committee;
      } catch (e) { return; }
      const revealPossible0 = !_randaoDead.has(X + 1);
      const data0 = seatlessRevealData(X, seatedPrev, revealPossible0, dutyWindow(latest, X, revealPossible0), randaoSecretFor);
      if (!data0) return;                                       // nothing of ours to reveal this epoch
      await refreshNetIdentity();
      const w0 = dutyWindow(latest, X, true);
      const tx0 = await buildTransferTx(state.wallet, "duty", 0n, 0, w0.tb, data0, nowSeconds(), !pubkeyEstablished(acc), w0.minBlock);
      const res0 = await submitTransaction(tx0);
      const msg0 = String(res0.data && (res0.data.message || ""));
      if (res0.data && res0.data.result) {
        _dutyDone[X] = true;
        log("ok", i18("log.dutyRevealOnly", "RANDAO reveal submitted for epoch {e} (no committee seat this epoch) ✓", {e: X + 1}));
      } else if (DEAD_REVEAL_RE.test(msg0)) {
        _randaoDead.add(X + 1); _dutyDone[X] = true;
      } else if (/already|no seat/i.test(msg0)) {
        _dutyDone[X] = true;
      }
      return;
    }

    // Bind the duty tx to the relay's CURRENT chain_id AND finality_depth before computing the reveal
    // window / signing — a reroll or a finality-depth change mid-session would otherwise sign against
    // stale identity and forfeit the epoch.
    await refreshNetIdentity();

    // reveal window bounds the whole tx's landing block (the tightest of the three sections).
    // THE DUTY LANDS IN A WINDOW, NOT ON A CLIFF (2026-09-22). This built an exact-landing duty at
    // latest + 5 — the LEGACY form, ~34 s of headroom at best and less behind Cloudflare — while the node
    // has posted windowed duties since 2026-08-19. Measured on the relay over 24 h: every duty involved in
    // a same-height split was this form, from browser-wallet validators, and 22 of the 23 the relay held
    // and a peer lacked were LOST (never landed), because the fleet built the block before the duty had
    // gossiped and an exact-landing tx that misses its block is dead. Same window as the node
    // (core_loop.py, epoch duty): min_block is the propagation guard, max_block carries every deadline.
    const revealPossible = !_randaoDead.has(X + 1);
    const { minBlock, tb, revealHi } = dutyWindow(latest, X, revealPossible);
    if (minBlock > tb) return;                                  // epoch tail — resume next epoch

    const data = {};
    // FFG attest (epoch X's checkpoint = first block of X)
    if (X >= 1) {
      try {
        const b = await (await fetch(relayBase() + "/get_block?number=" + (X * EPOCH_LENGTH), { cache: "no-store" })).json();
        if (b && b.block_hash) data.attest = { target_epoch: X, target_hash: b.block_hash };
      } catch (e) { /* skip attest this pass */ }
    }
    // RANDAO commit for X+2 (deterministic secret from the key)
    data.commit = { target_epoch: X + 2, commitment: blake2bHash([DOMAIN_RANDAO_COMMIT, randaoSecretFor(X + 2)]) };
    // RANDAO reveal for X+1 (its E-1 finalized window), if the landing block is inside it
    if (tb <= revealHi && revealPossible) {
      data.reveal = { target_epoch: X + 1, secret: randaoSecretFor(X + 1) };
    }

    let tx = await buildTransferTx(state.wallet, "duty", 0n, 0, tb, data, nowSeconds(), !pubkeyEstablished(acc), minBlock);
    let res = await submitTransaction(tx);
    let msg = String(res.data && (res.data.message || ""));

    // A DEAD REVEAL MUST NOT TAKE THE REST OF THE DUTY WITH IT. The three sections ride in ONE tx, so a
    // reveal the chain can never accept fails the WHOLE thing — and the attest and the next commit, both
    // perfectly valid, are lost with it. That is not cosmetic: the validator silently stops attesting for
    // FFG and stops committing for future epochs, for as long as it keeps retrying.
    //
    // And it retries forever. These rejections do not match the "nothing left to post" pattern below, so
    // _dutyDone[X] is never set and every poll pass resubmits the identical doomed tx. Observed live:
    // "Epoch duty rejected: Could not merge remote transaction: No matching commit for this reveal",
    // once a minute, after a node restart cost the wallet its commit for that epoch.
    //
    // These are PERMANENT, which is why _randaoDead exists ("a resubmit can never succeed") — and nothing
    // ever added to it. A commit for epoch E has to be posted in epoch E-2, while the reveal lands in
    // E-1's finalized window, so by the time a reveal is rejected for a missing commit that window shut an
    // epoch ago and commit_get(sender, E) stays empty for good. Same for a secret that does not open the
    // commitment, or one already revealed: identical inputs, identical answer, every time.
    if (!(res.data && res.data.result) && data.reveal && DEAD_REVEAL_RE.test(msg)) {
      _randaoDead.add(X + 1);
      delete data.reveal;                                       // never send this one again
      log("info", i18("log.dutyRevealDead",
        "Reveal for epoch {e} cannot be accepted ({m}) — dropping it and posting the rest of the duty.",
        {e: X + 1, m: msg.replace(/^Could not merge remote transaction:\s*/i, "").slice(0, 70)}));
      tx = await buildTransferTx(state.wallet, "duty", 0n, 0, tb, data, nowSeconds(), !pubkeyEstablished(acc), minBlock);   // same window
      res = await submitTransaction(tx);
      msg = String(res.data && (res.data.message || ""));
    }

    if (res.data && res.data.result) {
      _dutyDone[X] = true;
      log("ok", i18("log.dutyOk", "Epoch duty submitted for epoch {e} — bonded lane eligible ✓", {e: X}));
    } else if (/already|no seat|carries no sections/i.test(msg)) {
      _dutyDone[X] = true;                                      // nothing left to post this epoch
    } else if (msg) {
      log("err", i18("log.dutyErr", "Epoch duty rejected: {m}", {m: msg.slice(0, 120)}));
    }
  } catch (e) { /* best-effort; never break the poll loop */ }
  finally { _randaoBusy = false; }
}

/* ----------------------------------------------------------------------------------------------
 * TPM CHALLENGER DUTY (doc/tpm-attestation-without-a-ca.md) — the wallet twin of the node's maybe_tpm_challenge
 * (loops/core_loop.py). A machine proves it holds a vendor-certified TPM by opening credentials that DRAWN
 * challengers seal to its endorsement key; forging one needs every drawn challenger to collude. A bonded wallet
 * can be drawn, and a drawn challenger that never answers kills the enrolment: the stranger's chip did nothing
 * wrong and has to start over. So a bonded wallet answers, automatically, like its epoch duty.
 *
 * The relay names the work (GET /tpm_duty?address=): per enrolment one action, "challenge" or "reveal".
 *   challenge  fresh 32-byte secret + seed, PERSISTED HERE FIRST, then tpm_challenge {id, blob, enc}
 *   reveal     tpm_reveal {id, secret, seed} with the stored pair — only when the relay says "reveal", which it
 *              does only once the client's tpm_commit is ON CHAIN (consensus also refuses an early reveal, but a
 *              reveal broadcast before the commit lands hands the client the secret off the mempool)
 * INVARIANTS (tests/test_wallet_tpm_challenger_duty.mjs pins each one):
 *   - the secret is written to localStorage, and read back, BEFORE the challenge is broadcast; a challenger
 *     that publishes a blob and then loses (secret, seed) can never reveal, and nothing else can;
 *   - an existing secret for an id is NEVER replaced: the blob on chain may already be sealed under it;
 *   - one message per enrolment per pass, and never a second while one is in flight for that id (the node's
 *     _tpm_tx_pending: a duplicate fails inside later block candidates);
 *   - a refusal that can never change (DEAD_TPM_RE) is not resent.
 * -------------------------------------------------------------------------------------------- */
const TPM_SECRET_KEEP_BLOCKS = 720;   // an UNREVEALED secret outlives any enrolment it could open: the longest window is
                                      // the draw wait (<= 2 epochs = 120) + DEVICE_ATTEST_EK_ENROL_SHORT (180) = 300 blocks
// Refusals that are the same on every retry, anchored to the node's own assertion text (ops/tpm_enrol.apply_challenge /
// apply_reveal, ops/transaction_ops). If those strings move, this must too — the test reads both files.
const DEAD_TPM_RE = /no longer accepting challenges|not a drawn challenger|already challenged this enrolment|already revealed|nothing to reveal for this enrolment|do not reproduce the published challenge|enrolment has expired/i;
// Per chain AND per account: a reroll's enrolment ids are a different chain's, and two accounts on one browser are
// two challengers. Not lsChainGet — that DELETES a mismatching chain's entry, and a stale CHAIN_ID read before the
// relay answered must never be able to erase a secret an enrolment is waiting on.
function tpmSecretsKey(addr) { return "nado_tpm_chal_v1:" + CHAIN_ID + ":" + addr; }
function tpmSecretsLoad(addr) {
  try {
    const m = JSON.parse(localStorage.getItem(tpmSecretsKey(addr)) || "{}");
    return (m && typeof m === "object" && !Array.isArray(m)) ? m : {};
  } catch (e) { return {}; }
}
// EVERY WRITE IS A READ-MODIFY-WRITE OF WHAT IS STORED NOW, never a pass-start snapshot written back: two tabs of one
// wallet both run this duty, and a snapshot written over the other tab's fresh secret is a published blob nobody can
// reveal. `fn` mutates the current map and returns what the caller wants back. Returns null unless the write is READ
// BACK identical: a quota error, a private window or blocked site data must stop the challenge, not surface at the reveal.
function tpmSecretsUpdate(addr, fn) {
  try {
    const k = tpmSecretsKey(addr), m = tpmSecretsLoad(addr);
    const out = fn(m);
    const v = JSON.stringify(m);
    localStorage.setItem(k, v);
    return localStorage.getItem(k) === v ? (out === undefined ? true : out) : null;
  } catch (e) { return null; }
}
function tpmDutyOk(d) {
  return d && typeof d.id === "string" && /^[0-9a-f]{32}$/.test(d.id)
    && (d.action === "challenge" || d.action === "reveal")
    && Number.isInteger(d.min_block) && Number.isInteger(d.max_block)
    && (d.action !== "challenge" || (typeof d.ekpub === "string" && /^([0-9a-fA-F]{2})+$/.test(d.ekpub)
        && typeof d.name === "string" && /^([0-9a-fA-F]{2})+$/.test(d.name)));
}
let _tpmBusy = false;
const _tpmNoted = new Set();          // "<id>:<what>" — say each problem once, not once per poll

async function maybeTpmChallenge() {
  if (_tpmBusy || !state.wallet || state.locked || state.latest == null || !netAdopted) return;
  _tpmBusy = true;
  try {
    const addr = state.wallet.address;
    // ONE TAB AT A TIME: two tabs of one wallet would otherwise both see "challenge" and both broadcast. Where the Web
    // Locks API exists (every secure context) a tab that finds the lock held skips this pass; elsewhere the fresh
    // per-id reads and merge-writes below keep the secret safe, and a duplicate is refused by consensus.
    const locks = globalThis.navigator && navigator.locks;
    if (locks && typeof locks.request === "function") {
      await locks.request("nado_tpm_duty:" + addr, { ifAvailable: true }, (lock) => (lock ? tpmChallengePass(addr) : null));
    } else {
      await tpmChallengePass(addr);
    }
  } catch (e) { /* best-effort; never break the poll loop */ }
  finally { _tpmBusy = false; }
}

async function tpmChallengePass(addr) {
  const acc = await getAccount(addr);
  if (!acc || BigInt(acc.bonded ?? 0) < B_MIN_RAW) return;            // only a bonded account can be drawn
  let resp = null;
  try {                                                                // ONE /tpm_duty fetch per pass
    const r = await fetch(relayBase() + "/tpm_duty?address=" + encodeURIComponent(addr), { cache: "no-store" });
    if (!r.ok) return;                                                 // a relay without the endpoint: nothing to do
    resp = await r.json();
  } catch (e) { return; }                                              // relay hiccup — next poll
  const tip = Number(resp && resp.tip);
  const duties = resp && Array.isArray(resp.duties) ? resp.duties : null;
  if (!Number.isInteger(tip) || !duties) return;
  if (duties.length) {
    // Bind to the relay's CURRENT chain before reading the chain-scoped store or signing (see refreshNetIdentity).
    await refreshNetIdentity();
    if (!state.wallet || state.wallet.address !== addr || state.locked) return;   // switched account / locked meanwhile
  }
  const handled = new Set();
  const expOf = {};                                                    // id -> the enrolment's expiry (d.expires_at)
  try {
    for (const d of duties) {
      if (!tpmDutyOk(d) || handled.has(d.id)) continue;
      handled.add(d.id);                                               // ONE MESSAGE PER ENROLMENT PER PASS
      if (Number.isInteger(d.expires_at)) expOf[d.id] = d.expires_at;
      let ent = tpmSecretsLoad(addr)[d.id];                            // FRESH: another tab may have written since
      if (ent && ent.dead === d.action) continue;                      // refused for good; never resend
      if (ent && ent.pend && ent.pend.action === d.action && tip <= ent.pend.max) continue;   // IN FLIGHT for this id
      if (d.min_block > d.max_block || d.max_block <= tip) continue;   // cannot land any more
      let data;
      if (d.action === "challenge") {
        if (!ent || !ent.secret || !ent.seed) {
          // NEVER REPLACE AN EXISTING SECRET: if an earlier challenge already landed under it, a new one would leave
          // the published blob unrevealable. Generate only when none is stored, and STORE BEFORE BROADCASTING — the
          // claim keeps whatever secret is there by the time it writes, so a racing tab's secret wins, not ours.
          const fresh = { secret: tpmToHex(crypto.getRandomValues(new Uint8Array(32))),
                          seed: tpmToHex(crypto.getRandomValues(new Uint8Array(32))), at: tip, seen: tip };
          ent = tpmSecretsUpdate(addr, (m) => {
            if (!(m[d.id] && m[d.id].secret && m[d.id].seed)) m[d.id] = fresh;
            return m[d.id];
          });
          if (!ent) {
            if (!_tpmNoted.has("store")) { _tpmNoted.add("store");
              log("err", i18("log.tpmStoreFail", "This browser cannot store the TPM challenge secret (site data blocked or storage full) — not challenging, so no enrolment is left waiting on a secret that was never kept.")); }
            return;
          }
        }
        let cred;
        try {
          cred = tpmMakeCredential(tpmHex(d.ekpub), tpmHex(d.name), tpmHex(ent.secret), tpmHex(ent.seed));
        } catch (e) {
          if (!_tpmNoted.has(d.id + ":key")) { _tpmNoted.add(d.id + ":key");
            log("warn", i18("log.tpmBadKey", "TPM enrolment {id}…: its endorsement key cannot be used ({m}) — skipping it.", { id: d.id.slice(0, 12), m: String(e.message || e).slice(0, 60) })); }
          continue;
        }
        data = { id: d.id, blob: tpmToHex(cred.blob), enc: tpmToHex(cred.enc) };
      } else {
        // REVEAL ONLY ON THE RELAY'S "reveal": it says so only once the client's commitment is on chain.
        // ONLY THE SECRET THAT REPRODUCES OUR PUBLISHED CHALLENGE. With this wallet open on two devices both challenge,
        // one is refused as a duplicate, and its stored secret is NOT the one on chain: revealing it is refused, and
        // here it must not even be tried — the other device holds the right one (the relay sends our blob as d.blob).
        let mine = !!(ent && ent.secret && ent.seed);
        if (mine && d.blob) {
          try { mine = tpmToHex(tpmCredentialBlob(tpmHex(d.name), tpmHex(ent.secret), tpmHex(ent.seed))) === String(d.blob).toLowerCase(); }
          catch (e) { mine = false; }
        }
        if (!mine) {
          if (!_tpmNoted.has(d.id + ":nosecret")) { _tpmNoted.add(d.id + ":nosecret");
            log("warn", i18("log.tpmNoSecret", "Cannot reveal for TPM enrolment {id}…: this browser does not hold its challenge secret (it was challenged from another device, or site data was cleared).", { id: d.id.slice(0, 12) })); }
          continue;
        }
        data = { id: d.id, secret: ent.secret, seed: ent.seed };
      }
      if (!state.wallet || state.wallet.address !== addr || state.locked) return;   // never sign one account's duty as another
      const tx = await buildTransferTx(state.wallet, "tpm_" + d.action, 0n, 0, d.max_block, data, nowSeconds(),
                                 !pubkeyEstablished(acc), d.min_block);
      let res;
      try { res = await submitTransaction(tx); }
      catch (e) { if (isTransient(e)) { setConn(false); return; } throw e; }
      const msg = String((res && res.data && res.data.message) || "");
      if (res && res.data && res.data.result) {
        // IN FLIGHT, PERSISTED AT ONCE (not at the end of the pass, which an early return would skip): the next pass,
        // a reload or another tab must all see it, or each mints a duplicate with a new nonce.
        tpmSecretsUpdate(addr, (m) => {
          if (!m[d.id]) return;
          m[d.id].pend = { action: d.action, txid: tx.txid, max: d.max_block };
          if (d.action === "reveal") m[d.id].revealed = tip;
        });
        log("ok", d.action === "challenge"
          ? i18("log.tpmChallenge", "Challenging a TPM enrolment you were drawn for ({id}…).", { id: d.id.slice(0, 12) })
          : i18("log.tpmRevealed", "Revealed your TPM challenge for enrolment {id}… — its proof can now complete.", { id: d.id.slice(0, 12) }));
      } else {
        if (DEAD_TPM_RE.test(msg)) tpmSecretsUpdate(addr, (m) => { if (m[d.id]) m[d.id].dead = d.action; });
        const note = d.id + ":" + d.action + ":" + msg;
        if (msg && !_tpmNoted.has(note)) { _tpmNoted.add(note);
          log("err", i18("log.tpmRefused", "TPM challenger message refused: {m}", { m: msg.replace(/^Could not merge remote transaction:\s*/i, "").slice(0, 120) })); }
      }
    }
  } finally {
    // PRUNE: a secret goes once its id is no longer returned AND it is spent (its reveal was accepted and that tx's
    // window has closed) — or, never revealed, once it has gone unseen longer than any enrolment can live. A gap
    // between our challenge and the client's commit returns nothing for the id, which is why "not returned" alone
    // is never enough. Runs on the CURRENT store (merge-write), and only when there is something stored.
    if (Object.keys(tpmSecretsLoad(addr)).length) {
      tpmSecretsUpdate(addr, (m) => {
        for (const id of Object.keys(m)) {
          const ent = m[id] || {};
          if (handled.has(id)) { ent.seen = tip; if (expOf[id] != null) ent.exp = expOf[id]; continue; }
          const spent = ent.revealed != null && !(ent.pend && tip <= Number(ent.pend.max));
          const lastSeen = Number(ent.seen ?? ent.at ?? tip);
          // the enrolment's own expiry when the relay told us (d.expires_at): past it nothing can land for this id
          const expired = ent.exp != null && tip > Number(ent.exp);
          if (spent || expired || tip - lastSeen > TPM_SECRET_KEEP_BLOCKS) delete m[id];
        }
      });
    }
  }
}

/* ---- Payment-request deep links: QR / shareable URL that prefills a Send on scan ---- */

let pendingPay = null;   // a pay-request parsed from the URL hash before a wallet exists
let pendingClaim = null; // a banknote claim-request awaiting wallet setup, same lifecycle

// Deep link back to THIS hosted wallet: ${origin}${pathname}#pay?to=<addr>&amount=<NADO>.
// AMOUNT IS IN NADO (human-friendly), not raw units, and is OPTIONAL (omitted entirely for a bare
// receive code). Using origin+pathname makes the QR resolve wherever the node serves interface.html.
function payLink(addr, amountNado) {
  const params = new URLSearchParams({ to: addr });
  const a = (amountNado == null ? "" : String(amountNado)).trim();
  if (a) params.set("amount", a);
  return `${location.origin}${location.pathname}#pay?${params.toString()}`;
}

// Claim-link twin for shielded banknotes: opening it receives the note automatically — nothing to paste.
// The code only reconstructs into a pool note with the intended recipient's key, so a stranger opening the
// link can't take it; still treat it like cash and deliver it over a private channel.
function claimLink(code) { return `${location.origin}${location.pathname}#claim?${new URLSearchParams({ code }).toString()}`; }

// Clipboard helper (secure-context navigator.clipboard, with an execCommand fallback for plain http).
async function copyToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* fall through */ }
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed"; ta.style.top = "0"; ta.style.left = "0"; ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus(); ta.select(); ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch (e) { return false; }
}

let _toastTimer = null;
function toast(msg, kind = "info", ms = 5000) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.className = "toast " + kind;
  if (_toastTimer) clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.add("hidden"), ms);
}

/* Custom in-app dialogs — replace the browser's native confirm()/alert()/prompt() with a styled,
 * translatable modal. All three return a Promise (await them). Built once, reused, keyboard-friendly
 * (Enter = confirm, Esc = cancel, click-outside = cancel). spec: {title, body, rows:[{k,v}], warn, note,
 * confirmText, cancelText, danger}; uiPrompt adds {password, placeholder}. */
let _modalEl = null, _modalResolve = null, _modalKind = "confirm";
function _closeModal(result) {
  if (!_modalEl || !_modalResolve) return;
  _modalEl.classList.add("hidden");
  document.removeEventListener("keydown", _modalKey, true);
  const r = _modalResolve; _modalResolve = null;
  r(result);
}
function _modalKey(e) {
  if (e.key === "Escape") { e.preventDefault(); _closeModal(_modalKind === "prompt" ? null : false); }
  else if (e.key === "Enter" && _modalKind !== "prompt") { e.preventDefault(); _closeModal(true); }
}
function _openModal(spec) {
  if (!_modalEl) {
    _modalEl = document.createElement("div");
    _modalEl.className = "modal-backdrop hidden";
    _modalEl.innerHTML =
      '<div class="modal card" role="dialog" aria-modal="true">' +
        '<h3 class="modal-title"></h3><div class="modal-body hidden"></div>' +
        '<div class="modal-rows hidden"></div><div class="modal-warn hidden"></div>' +
        '<input class="modal-user" type="text" autocomplete="username" tabindex="-1" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0" />' +
        '<input class="modal-input hidden" autocomplete="off" /><div class="modal-note hidden"></div>' +
        '<label class="modal-check hidden" style="display:flex;gap:10px;align-items:center;font-size:12.5px;color:var(--dim);margin:10px 0 0;cursor:pointer"><input type="checkbox" class="switch"><span></span></label>' +
        '<div class="modal-actions"><button type="button" class="modal-cancel ghost"></button>' +
        '<button type="button" class="modal-ok primary"></button></div></div>';
    document.body.appendChild(_modalEl);
  }
  const el = _modalEl, q = (s) => el.querySelector(s);
  _modalKind = spec.kind || "confirm";
  q(".modal-title").textContent = spec.title || "";
  const setText = (sel, val) => { const n = q(sel); n.textContent = val || ""; n.classList.toggle("hidden", !val); };
  setText(".modal-body", spec.body);
  setText(".modal-warn", spec.warn);
  setText(".modal-note", spec.note);
  const rowsEl = q(".modal-rows"); rowsEl.innerHTML = "";
  (spec.rows || []).forEach((r) => {
    const row = document.createElement("div"); row.className = "modal-row";
    const k = document.createElement("span"); k.className = "k"; k.textContent = r.k;
    const v = document.createElement("span"); v.className = "v"; v.textContent = r.v;
    row.appendChild(k); row.appendChild(v); rowsEl.appendChild(row);
  });
  rowsEl.classList.toggle("hidden", !(spec.rows && spec.rows.length));
  const chk = q(".modal-check");
  chk.classList.toggle("hidden", !spec.checkbox);
  if (spec.checkbox) { chk.querySelector("span").textContent = spec.checkbox.label; chk.querySelector("input").checked = !!spec.checkbox.checked; }
  _modalCheckEl = spec.checkbox ? chk.querySelector("input") : null;
  const inp = q(".modal-input"), isPrompt = _modalKind === "prompt";
  inp.classList.toggle("hidden", !isPrompt);
  const userInp = q(".modal-user");
  if (isPrompt) {
    inp.type = spec.password ? "password" : "text";
    inp.value = ""; inp.placeholder = spec.placeholder || "";
    // Password fields: give the browser a REAL username (the wallet address) + the right autocomplete role,
    // so if it offers to save the credential it stores address/password — not some stray number from the page
    // (which is why the save prompt showed "username 120"). newPassword=true when SETTING one (encryption).
    if (spec.password) {
      userInp.value = (state.wallet && state.wallet.address) || "NADO wallet";
      inp.setAttribute("autocomplete", spec.newPassword ? "new-password" : "current-password");
      inp.setAttribute("name", "nado-wallet-password");
    } else {
      userInp.value = ""; inp.setAttribute("autocomplete", "off"); inp.removeAttribute("name");
    }
    inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); _closeModal(inp.value); } };
  } else {
    userInp.value = "";
  }
  const okBtn = q(".modal-ok"), cancelBtn = q(".modal-cancel");
  okBtn.textContent = spec.confirmText || i18("dlg.confirm", "Confirm");
  okBtn.className = "modal-ok " + (spec.danger ? "danger" : "primary");
  cancelBtn.textContent = spec.cancelText || i18("dlg.cancel", "Cancel");
  cancelBtn.classList.toggle("hidden", _modalKind === "alert");
  okBtn.onclick = () => _closeModal(isPrompt ? inp.value : true);
  cancelBtn.onclick = () => _closeModal(isPrompt ? null : false);
  el.onclick = (e) => { if (e.target === el) _closeModal(isPrompt ? null : false); };
  el.classList.remove("hidden");
  document.addEventListener("keydown", _modalKey, true);
  setTimeout(() => { (isPrompt ? inp : okBtn).focus(); }, 30);
  return new Promise((res) => { _modalResolve = res; });
}
let _modalCheckEl = null;
function modalCheckValue() { return !!(_modalCheckEl && _modalCheckEl.checked); }
function uiConfirm(spec) { return _openModal(Object.assign({}, spec, { kind: "confirm" })); }
// One choice from a short list (spec.choices = [{value, label, note}]): resolves the chosen value, or null on Cancel.
// Built on the confirm modal — the list is radio rows in its body slot, the first one preselected (the default).
async function uiChoose(spec) {
  const list = document.createElement("div");
  list.className = "modal-choices";
  list.style.cssText = "display:flex;flex-direction:column;gap:8px;margin:10px 0 0";
  const name = "choice" + Date.now();
  (spec.choices || []).forEach((c, i) => {
    const row = document.createElement("label");
    row.style.cssText = "display:flex;gap:10px;align-items:flex-start;cursor:pointer;font-size:13px";
    const r = document.createElement("input");
    r.type = "radio"; r.name = name; r.value = c.value; r.checked = i === 0;
    const t = document.createElement("span");
    const b = document.createElement("b"); b.textContent = c.label;
    t.appendChild(b);
    if (c.note) { const n = document.createElement("div"); n.className = "small faint"; n.textContent = c.note; t.appendChild(n); }
    row.appendChild(r); row.appendChild(t); list.appendChild(row);
  });
  const done = _openModal(Object.assign({}, spec, { kind: "confirm", choices: undefined }));
  const rows = _modalEl && _modalEl.querySelector(".modal-rows");
  if (rows) { rows.innerHTML = ""; rows.appendChild(list); rows.classList.remove("hidden"); }
  const ok = await done;
  if (!ok) return null;
  const sel = list.querySelector("input:checked");
  return sel ? sel.value : null;
}
function uiAlert(body, title) { return _openModal({ kind: "alert", title: title || i18("dlg.notice", "Notice"), body: body, confirmText: i18("dlg.ok", "OK") }); }
function uiPrompt(spec) { return _openModal(Object.assign({}, spec, { kind: "prompt" })); }

// The request-amount (NADO) currently in the given input, or "" if blank/malformed/non-positive.
function _reqAmount(id) {
  const raw = (($(id) && $(id).value) || "").trim();
  if (!raw) return "";
  try { return nadoToRaw(raw) > 0n ? raw : ""; } catch (e) { return ""; }
}
function currentRecvAmount() { return _reqAmount("recvAmount"); }     // Receive tab
function currentZrecvAmount() { return _reqAmount("zrecvAmount"); }   // Shield tab's receive block

// Share the payment link via the native share sheet (mobile); else copy it to the clipboard.
async function sharePayLink() {
  if (!state.wallet) return;
  sdkShare(payLink(state.wallet.address, currentRecvAmount()), i18("share.payMsg", "Pay me on NADO"), $("btnSharePay"), "NADO payment request");
}

// Share the banknote claim LINK (auto-receives on open) — never just the raw code (that needs pasting).
async function shareZcodeLink() {
  const code = (($("zsendCode") || {}).textContent) || "";
  if (!code) return;
  sdkShare(claimLink(code), i18("share.zcodeMsg", "A private NADO banknote for you — open to claim:"), $("btnZcodeShare"), "NADO shielded claim link");
}

// The shielded twin of sharePayLink — the same #pay deep link, carrying the zaddr… address instead.
async function shareZpayLink() {
  if (!state.wallet) return;
  sdkShare(payLink(shieldAddr(), currentZrecvAmount()), i18("share.zpayMsg", "Pay me privately on NADO — shielded payment link:"), $("btnZaddrShare"), "NADO private payment request");
}

// Share the MINER itself (the site URL) — the growth loop: whoever opens it can mine + share it again.
async function shareMiner() {
  sdkShare(shareUrl(), i18("share.msg", "Collect NADO in your browser — no install, no signup. Open and go:"), $("btnShareMiner"));
}

/* Receive: amount-aware QR + shareable payment link (degrades to the link text if QR is unavailable). */
// Generic QR renderer onto a <canvas>, with a graceful "generator unavailable" note fallback.
function _drawQR(canvas, note, text, targetPx) {
  if (!qrEncode || !canvas) { if (canvas) canvas.classList.add("hidden"); if (note) note.classList.remove("hidden"); return; }
  try {
    let m; try { m = qrEncode(text, "M"); } catch (_) { m = qrEncode(text, "L"); }  // retry at lower ECC if too long
    const n = m.length, quiet = 4, dim = n + quiet * 2;                              // mandatory quiet zone
    const px = Math.max(2, Math.floor((targetPx || 260) / dim)), size = dim * px;
    canvas.width = size; canvas.height = size; canvas.style.width = size + "px"; canvas.style.height = size + "px";
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, size, size); ctx.fillStyle = "#000000";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) ctx.fillRect((c + quiet) * px, (r + quiet) * px, px, px);
    canvas.classList.remove("hidden"); if (note) note.classList.add("hidden");
  } catch (e) { canvas.classList.add("hidden"); if (note) note.classList.remove("hidden"); }
}

// The bare miner URL (no query/hash) — scanning it opens the miner so a newcomer can start mining in one tap.
function shareUrl() { return location.href.split("#")[0].split("?")[0]; }

function renderReceiveQR() {
  if (!state.wallet) return;
  const addr = state.wallet.address;
  $("recvAddr").textContent = addr;
  const link = payLink(addr, currentRecvAmount());
  $("recvPayLink").textContent = link;
  _drawQR($("recvQR"), $("recvQRNote"), link, 260);            // payment-request QR
  // SHARE QR: the miner's own URL, so anyone who scans opens NADO and can start mining. Growth = the link.
  const su = shareUrl();
  if ($("shareLink")) $("shareLink").textContent = su;
  _drawQR($("shareQR"), $("shareQRNote"), su, 220);
}

/* Parse + consume a #pay?to=...&amount=... deep link. SECURITY: never auto-submits — only prefills. */
function parsePayHash() {
  const h = location.hash || "";
  if (!h.startsWith("#pay?")) return null;
  const params = new URLSearchParams(h.slice(5)); // robustly parse the query part after "#pay?"
  return { to: (params.get("to") || "").trim(), amount: (params.get("amount") || "").trim() };
}

// A #pay link's recipient can be transparent (46-hex) or shielded (zaddr…) — routed by shape, since only
// the shielded form carries a prefix now.
function _isZAddr(a) { try { parseShieldAddr(a); return true; } catch (e) { return false; } }

// A #pay link with a zaddr… recipient prefills the SHIELDED send (same review-first rule as a normal Send).
function applyZpayRequest(req) {
  showTab("shield");
  $("zsendTo").value = req.to;
  let amtOk = false;
  if (req.amount) {
    try { if (nadoToRaw(req.amount) > 0n) { $("zsendAmount").value = req.amount; amtOk = true; } }
    catch (e) { /* malformed/negative amount -> prefill recipient only */ }
  }
  const msg = amtOk
    ? i18("payBanner.msg", "Payment request loaded — review and confirm.")
    : i18("payBanner.enterAmt", "Payment request loaded — enter an amount, then review and confirm.");
  toast(msg, "info");
  try { $("zsendTo").scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {}
  setTimeout(() => { const f = amtOk ? $("btnZsend") : $("zsendAmount"); if (f) f.focus(); }, 350);
  log("info", `Private payment request loaded: pay ${req.to.slice(0, 12)}…${amtOk ? " " + req.amount + " NADO" : ""}`);
}

function applyPayRequest(req) {
  if (!state.wallet) return;
  if (_isZAddr(req.to)) return applyZpayRequest(req);
  showTab("send");
  const toEl = $("sendTo");
  toEl.value = req.to;
  toEl.dispatchEvent(new Event("input"));   // refresh the live valid/invalid hint
  let amtOk = false;
  if (req.amount) {
    try { if (nadoToRaw(req.amount) > 0n) { $("sendAmount").value = req.amount; amtOk = true; } }
    catch (e) { /* malformed/negative amount -> prefill recipient only */ }
  }
  show("payBanner", true);
  $("payBannerMsg").textContent = amtOk
    ? i18("payBanner.msg", "Payment request loaded — review and confirm.")
    : i18("payBanner.enterAmt", "Payment request loaded — enter an amount, then review and confirm.");
  try { $("sendCard").scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
  setTimeout(() => { const f = amtOk ? $("btnSend") : $("sendAmount"); if (f) f.focus(); }, 350);
  toast("Payment request loaded — review and confirm.", "info");
  log("info", `Payment request loaded: pay ${req.to.slice(0, 12)}…${amtOk ? " " + req.amount + " NADO" : ""}`);
}

function consumePayRequest() {
  const req = parsePayHash();
  if (!req) return;
  // clear the hash so a refresh won't re-trigger the prefill (and the URL bar isn't left dirty)
  try { history.replaceState(null, "", location.pathname); } catch (e) {}
  if (!validateAddress(req.to) && !_isZAddr(req.to)) {
    log("err", "Payment link ignored — invalid recipient address.");
    toast("Payment link ignored — the recipient address is invalid.", "err");
    return;
  }
  if (state.wallet) {
    applyPayRequest(req);
  } else {
    pendingPay = req;                       // stash; resume after the wallet is created/imported
    try { sessionStorage.setItem(LS_PENDING_PAY, JSON.stringify(req)); } catch (e) {}
    toast("Payment request pending — set up a wallet, then it will prefill a Send.", "info", 7000);
    log("info", i18("log.payDetected", "Payment request detected — create or import a wallet to continue."));
  }
}

// After a wallet becomes active (created / imported / loaded), resume any stashed pay-request.
function resumePendingPay() {
  if (!state.wallet) return;
  let req = pendingPay;
  if (!req) { try { const s = sessionStorage.getItem(LS_PENDING_PAY); if (s) req = JSON.parse(s); } catch (e) {} }
  if (!req) return;
  pendingPay = null;
  try { sessionStorage.removeItem(LS_PENDING_PAY); } catch (e) {}
  if (validateAddress(req.to) || _isZAddr(req.to)) applyPayRequest(req);
}

/* #claim?code=… deep links — the shielded-banknote twin of #pay. Unlike #pay (which only ever PREFILLS a
 * send), a claim may safely auto-run: receiving is local, moves no funds out, and the code only becomes a
 * valid pool note under the intended recipient's key. */
function parseClaimHash() {
  const h = location.hash || "";
  if (!h.startsWith("#claim?")) return null;
  return { code: (new URLSearchParams(h.slice(7)).get("code") || "").trim() };
}

function applyClaimRequest(req) {
  if (!state.wallet) return;
  showTab("shield");
  $("zrecvCode").value = req.code;    // visible + editable, so a failed claim can simply be retried
  toast("Claim link opened — receiving the banknote…", "info");
  try { $("zrecvCode").scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {}
  doReceiveShielded().catch((e) => log("err", "Claim failed: " + e.message));
}

function consumeClaimRequest() {
  const req = parseClaimHash();
  if (!req) return;
  try { history.replaceState(null, "", location.pathname); } catch (e) {}
  if (!req.code.startsWith("zbill") || req.code.indexOf(".") < 0) {
    log("err", "Claim link ignored — malformed claim code.");
    toast("Claim link ignored — the claim code is malformed.", "err");
    return;
  }
  if (state.wallet) {
    applyClaimRequest(req);
  } else {
    pendingClaim = req;                     // stash; the banknote is received right after wallet setup
    try { sessionStorage.setItem(LS_PENDING_CLAIM, JSON.stringify(req)); } catch (e) {}
    toast("Banknote pending — set up a wallet and it will be received automatically.", "info", 7000);
    log("info", "Claim link detected — create or import a wallet to receive the banknote.");
  }
}

function resumePendingClaim() {
  if (!state.wallet) return;
  let req = pendingClaim;
  if (!req) { try { const s = sessionStorage.getItem(LS_PENDING_CLAIM); if (s) req = JSON.parse(s); } catch (e) {} }
  if (!req) return;
  pendingClaim = null;
  try { sessionStorage.removeItem(LS_PENDING_CLAIM); } catch (e) {}
  if (req.code && req.code.startsWith("zbill")) applyClaimRequest(req);
}

/* ==== FUNDED INVITE LINKS + REFERRALS (protocol.py "FUNDED INVITE LINKS" and "REFERRALS", from block 1) ====
 *
 * The referrer escrows NADO under a THROWAWAY ML-DSA-44 key generated here from a fresh random 32-byte seed for that
 * one link — never derived from, or related to, the wallet's own key (CLAUDE.md rule 8). The seed travels in the
 * link's #fragment, which a browser never sends to a server. The newcomer's wallet keeps it until it has registered a
 * device, then signs (chain, invite id, ITS OWN ADDRESS) with the link key in a fee-exempt invite_claim. The first
 * registration also names the referrer (register data {"referrer"}), which is what earns the referrer a slice of the
 * newcomer's dividend for the referral window.
 *
 * The functions inviteKeyOf / inviteIdOf / inviteClaimSig are what tests/test_invite_link_js_matches_python.py runs
 * against ops/transaction_ops.invite_id_of / invite_claim_message, and the flow below is what
 * tests/test_wallet_invite_flow.mjs drives with stubs — both LIFT this block from the file, so keep it contiguous
 * between the two marker lines. */
const LS_PENDING_INVITE = "nado_pending_invite";   // localStorage: an invite link opened here, kept until it is claimed
// INVITE_MIN_TIMELOCK / INVITE_MAX_TIMELOCK are imported from /protocol.js at the top of this file.
const INVITE_BLOCKS_PER_DAY = 86400 / P.BLOCK_TIME;   // protocol.BLOCK_TIME (6 s) -> 14,400 blocks a day
const INVITE_LAND_AHEAD = 8;                       // exact-landing reserved txs land at tip + 8 (as htlc_lock does)
// A link opened within a minute of being made can be read before its lock has landed: /invite answers null then. Only
// a null that persists this long means the link is not (or no longer) on this chain.
const INVITE_NULL_GRACE = 120;
// Claim refusals that no retry can fix (ops/transaction_ops.validate_invite). Everything else — "only a registered
// device identity can claim" while a registration is still landing, a relay blip, a target-block race — is retried.
// (a sticker's "no claims left" and the one-gift rule's "already claimed an invite gift", protocol.py "THE REFERRAL TREE")
const DEAD_INVITE_RE = /no OPEN invite|invite has expired|cannot claim their own|key does not match the invite|does not name this claimant|bad invite id|no claims left|already claimed an invite gift/i;

function inviteSeedOk(s) { return typeof s === "string" && /^[0-9a-f]{64}$/.test(s); }
// AN INVITE KEY IS HASH-BASED FROM SLH_EVERYWHERE_HEIGHT (operator 2026-12-09: "ML-DSA-44 by design - change it"): a gift
// made from then on has an SLH-DSA-128f link key (64 hex), one made before an ML-DSA-44 key (2624 hex). `alg` travels
// with the seed wherever it is kept (the owner's seeds, a pending invite); absent = ML-DSA-44, as every older gift.
const INVITE_SLH = "slhdsa128f";
function inviteSlhLive() {
  const h = Number(P.SLH_EVERYWHERE_HEIGHT), tip = Number(state.latest);
  return Number.isFinite(h) && Number.isFinite(tip) && tip >= h;
}
const _inviteKeyMemo = new Map();
function inviteKeyOf(seedHex, alg = undefined) {   // the link's public key (hex): ML-DSA-44 2624 chars, 128f 64
  const a = alg === INVITE_SLH ? INVITE_SLH : undefined, mk = seedHex + "|" + (a || "");
  let k = _inviteKeyMemo.get(mk);
  if (!k) { k = bytesToHex(schemeKeygen(a, hexToBytes(seedHex)).publicKey); _inviteKeyMemo.set(mk, k); }
  return k;
}
// == transaction_ops.invite_id_of: blake2b(["invite-id-v1", CHAIN_ID, key_hex]). Chain-scoped, so read CHAIN_ID only
// once the relay's chain is adopted (netAdopted).
function inviteIdOf(keyHex) { return blake2bHash(["invite-id-v1", CHAIN_ID, keyHex]); }
// == transaction_ops.invite_claim_message: the link key signs bytes(blake2b(["invite-claim-v1", CHAIN_ID, id,
// claimant])). Naming the claimant is the point — a claim copied out of the mempool cannot be re-pointed.
function inviteClaimSig(seedHex, id, claimant, alg = undefined) {
  const m = hexToBytes(blake2bHash(["invite-claim-v1", CHAIN_ID, id, claimant]));
  if (alg !== INVITE_SLH) return mldsaSignHex(seedHex, m).signature;
  const kp = schemeKeygen(INVITE_SLH, hexToBytes(seedHex));
  return bytesToHex(schemeSign(INVITE_SLH, kp.secretKey, m));
}
// THE GIFT NEEDS NO SECRET (operator 2026-12-08: "what are the plus 43 characters? why are they needed?"): every gift is a
// public sticker, and what bounds it is the chain — only a registered device claims, one gift an identity, the sticker's
// people cap — not a secret printed on a wall. So a gift's key comes from its owner's address and a counter k (the first
// k whose invite id the owner has not used), and a wallet that came through the owner's link (?ref=) finds the open gift
// in the owner's public /invites list (inviteFromRef). The link is the number alone; the chain sees an ML-DSA key as ever.
function giftSeedOf(owner, k) { return blake2bHash(["nado-gift-v2", owner, String(k)]); }
function giftIdOf(owner, k, alg = undefined) { return inviteIdOf(inviteKeyOf(giftSeedOf(owner, k), alg)); }
async function senderInvites(addr) {                // {id: invite} of everything `addr` ever funded, or null (relay down)
  try {
    const r = await fetch(relayBase() + "/invites?address=" + encodeURIComponent(addr), { cache: "no-store" });
    const d = r.ok ? await r.json() : null;
    return d && d.invites && typeof d.invites === "object" ? d.invites : null;
  } catch (e) { return null; }
}
let _refGiftLooked = "";
// A wallet that came through a link (nado_pending_ref) picks up that person's open gift — once a page load, for a wallet
// that is not a registered identity yet (a newcomer: the gift is for them, and an old hand would only be told it already
// received one). The pending gift is then claimed by the usual path (maybeInviteClaim) once its device is registered.
async function inviteFromRef() {
  if (!netAdopted || pendingInviteLoad()) return;
  let r = "";
  try { r = localStorage.getItem(LS_PENDING_REF) || ""; } catch (e) { return; }
  const me = state.wallet && state.wallet.address;
  if (!r || r === me || _refGiftLooked === r || !validateAddress(r)) return;
  _refGiftLooked = r;
  // (a brand-new wallet is not on chain yet: no account at all is a newcomer too — the e2e walk found the gift never
  // looked up when "no account" was read as "ask again later")
  if (me) { const acc = await getAccount(me); if (acc && acc.registered === 1) return; }
  const list = await senderInvites(r);
  if (!list) { _refGiftLooked = ""; return; }                    // the relay did not answer: look again next poll
  const n = Object.keys(list).length;                            // every derived gift's k is below the owner's count
  for (let k = 0; k <= n; k++) {
    const seed = giftSeedOf(r, k);
    // its key is SLH-DSA-128f (a gift made from SLH_EVERYWHERE_HEIGHT) or ML-DSA-44 (one made before): try both
    const isOpen = (a) => { const v = list[inviteIdOf(inviteKeyOf(seed, a))]; return !!(v && v.reusable && v.status === "open" && num(v.remaining) > 0); };
    const alg = isOpen(INVITE_SLH) ? INVITE_SLH : isOpen(undefined) ? "" : null;
    if (alg !== null) {
      pendingInviteSave({ seed, at: Date.now(), ...(alg ? { alg } : {}) });
      await inviteRefreshPending();
      return;
    }
  }
}
// UNTIL THE NEXT REROLL (SCHEDULED_CLEANUPS.md): gifts made earlier today carry a 16-character code, #g=<code>, their
// seed blake2b(["nado-gift-v1", code]).
function giftSeed(code) { return blake2bHash(["nado-gift-v1", code]); }
// ...and gifts made before that, and the links printed for them, carry the
// whole 32-byte seed as #i=<43 base64url characters> (or #invite=<64 hex>). Only parsed and shown for those, then deleted.
function seedToB64u(hex) {
  return btoa(String.fromCharCode(...hexToBytes(hex))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64uToSeed(b) {
  try {
    const bin = atob(b.replace(/-/g, "+").replace(/_/g, "/") + "=");
    return bin.length === 32 ? Array.from(bin, (c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("") : null;
  } catch (e) { return null; }
}
function parseInviteHash() {
  const h = location.hash || "";
  const g = /^#g=([A-Za-z0-9_-]{16})$/.exec(h);
  if (g) return giftSeed(g[1]);
  const m = /^#invite=([0-9a-fA-F]{64})$/.exec(h);
  if (m) return m[1].toLowerCase();
  const s = /^#i=([A-Za-z0-9_-]{43})$/.exec(h);
  return s ? b64uToSeed(s[1]) : null;
}

function pendingInviteLoad() {
  try { const p = JSON.parse(localStorage.getItem(LS_PENDING_INVITE) || "null"); return p && inviteSeedOk(p.seed) ? p : null; }
  catch (e) { return null; }
}
function pendingInviteSave(p) {
  try { if (p) localStorage.setItem(LS_PENDING_INVITE, JSON.stringify(p)); else localStorage.removeItem(LS_PENDING_INVITE); }
  catch (e) {}
}

// THE REGISTER'S `data` (buildRegisterTx). A pending invite whose sender the chain has confirmed names that sender as
// the referrer — never this wallet itself (consensus refuses a self-referral, and that would cost the user their
// registration). Consensus writes the link only on the identity's FIRST attested registration and ignores it on a
// renewal, so sending it while an invite is pending is always safe; with no pending invite, data stays "".
function registerData(address) {
  const p = pendingInviteLoad();
  let ref = p && typeof p.sender === "string" ? p.sender : "";
  if (!ref) { try { ref = localStorage.getItem(LS_PENDING_REF) || ""; } catch (e) { ref = ""; } }   // a referral link (?ref=)
  return (ref && ref !== address && validateAddress(ref)) ? { referrer: ref } : "";
}

// What the chain says about the pending invite, as one word. Pure: tests pin it. `you` is /invite's answer about this
// identity ({got_this, gift_used}, protocol.py "THE REFERRAL TREE"): a sticker names no claimant, so got_this is how a
// landed sticker claim is recognised, and gift_used means this identity took its one gift elsewhere — a claim would be
// refused, so the wallet says so instead of retrying forever.
function inviteVerdict(inv, tip, me, p, you) {
  if (!inv) return (p && p.nullSince != null && tip - p.nullSince > INVITE_NULL_GRACE) ? "gone" : "wait";
  if (you && you.got_this) return "mine";
  if (inv.status === "claimed") return (me && inv.claimant === me) ? "mine" : "taken";
  if (inv.status === "refunded" || inv.status === "withdrawn") return "refunded";
  if (inv.status === "spent") return "empty";
  if (inv.status !== "open") return "gone";
  if (!inv.reusable && tip >= Number(inv.expiry)) return "expired";        // a sticker never expires (expiry 0)
  if (me && inv.sender === me) return "own";
  if (you && you.gift_used) return "used";
  return "open";
}

// Re-read the pending invite from the chain, keep or drop it, and repaint the banner. Returns the pending record
// (null once dropped). A relay that cannot answer changes nothing — the chain overrules stored state, not a blip.
async function inviteRefreshPending() {
  let p = pendingInviteLoad();
  if (!p || !netAdopted) { renderInviteBanner(p); return p; }
  const id = inviteIdOf(inviteKeyOf(p.seed, p.alg));
  let d = null;
  try {
    const who = state.wallet ? "&me=" + encodeURIComponent(state.wallet.address) : "";
    const r = await fetch(relayBase() + "/invite?id=" + encodeURIComponent(id) + who, { cache: "no-store" });
    if (r.ok) d = await r.json();
  } catch (e) { d = null; }
  const tip = d ? Number(d.tip) : NaN;
  if (!d || !Number.isInteger(tip) || d.id !== id) { renderInviteBanner(p); return p; }
  const inv = d.invite && typeof d.invite === "object" ? d.invite : null;
  const me = state.wallet ? state.wallet.address : null;
  p = pendingInviteLoad();                       // FRESH: another tab may have cleared or replaced it meanwhile
  if (!p || inviteIdOf(inviteKeyOf(p.seed, p.alg)) !== id) { renderInviteBanner(p); return p; }
  const v = inviteVerdict(inv, tip, me, p, me ? { got_this: d.got_this === true, gift_used: d.gift_used === true } : null);
  const amt = inv ? rawToNado(bnum(inv.amount)) : "";
  if (v === "wait" || v === "open") {
    if (inv) Object.assign(p, { id, sender: String(inv.sender || ""), amount: String(bnum(inv.amount)), expiry: num(inv.expiry), status: "open", nullSince: null, tip });
    else Object.assign(p, { id, nullSince: p.nullSince != null ? p.nullSince : tip, tip });
    pendingInviteSave(p);
    renderInviteBanner(p);
    return p;
  }
  pendingInviteSave(null);
  if (v === "mine") {
    log("ok", i18("invite.received", "Your invite gift of {a} NADO has arrived ✓", { a: amt }));
    toast(i18("invite.received", "Your invite gift of {a} NADO has arrived ✓", { a: amt }), "ok", 7000);
  } else {
    const why = v === "taken" ? i18("invite.taken", "This invite link was already claimed by someone else.")
      : v === "refunded" ? i18("invite.refunded", "This invite was taken back by the person who sent it.")
      : v === "expired" ? i18("invite.expired", "This invite link has expired.")
      : v === "empty" ? i18("invite.empty", "This sticker has no gifts left — ask its owner to refill it.")
      : v === "used" ? i18("invite.used", "This wallet has already received an invite gift — each person receives one.")
      : v === "own" ? i18("invite.own", "This is your own invite link — send it to a friend instead.")
      : i18("invite.gone", "This invite link is not valid on this network.");
    log("err", why);
    toast(why, "err", 8000);
  }
  renderInviteBanner(null);
  return null;
}

// #invite=<seed> — the funded-invite twin of #claim. Stored in localStorage (not sessionStorage): it must survive
// wallet creation, a device registration that can take a while, and reloads, until the gift has landed.
function consumeInviteRequest() {
  const seed = parseInviteHash();
  if (!seed) return false;
  try { history.replaceState(null, "", location.pathname); } catch (e) {}   // the seed leaves the address bar
  const prev = pendingInviteLoad();
  if (!prev || prev.seed !== seed) pendingInviteSave({ seed, at: Date.now() });
  log("info", i18("invite.opened", "Invite link opened — checking what is waiting for you…"));
  inviteRefreshPending().catch(() => {});
  return true;
}

function inviteReadyToClaim(acc) {
  return !!(acc && acc.registered === 1) && !!(state.lastMs && state.lastMs.registered_present === true);
}

let _inviteClaimBusy = false;
const _inviteNoted = new Set();                    // say each refusal once, not once per poll
// AUTO-CLAIM (pollOnce). Receiving moves nothing out of this wallet, so there is no confirm — but it is logged. Sent
// only once this identity is a registered, present device identity (consensus refuses anyone else), one at a time,
// and never again while the last one's landing block is still ahead (exact landing: it lands at max_block or never).
async function maybeInviteClaim() {
  if (_inviteClaimBusy || !netAdopted || !pendingInviteLoad()) return;
  _inviteClaimBusy = true;
  try {
    let p = await inviteRefreshPending();            // the banner follows the chain even while the wallet is locked
    if (!p || p.status !== "open" || !p.id || !state.wallet || state.locked || state.latest == null) return;
    const me = state.wallet.address;
    if (!me) return;
    const acc = await getAccount(me);
    if (!inviteReadyToClaim(acc)) return;
    const tip = Math.max(Number(state.latest) || 0, Number(p.tip) || 0);
    if (p.pend && p.pend.addr === me && tip <= Number(p.pend.max)) return;          // IN FLIGHT: wait for it
    const key = inviteKeyOf(p.seed, p.alg);
    const id = inviteIdOf(key);
    if (id !== p.id) return;                                                        // chain changed under us
    const target = tip + INVITE_LAND_AHEAD;
    const tx = await buildTransferTx(state.wallet, "invite_claim", 0n, 0, target, { id, key, sig: inviteClaimSig(p.seed, id, me, p.alg) },
                               nowSeconds(), !pubkeyEstablished(acc));
    let res;
    try { res = await submitTransaction(tx); }
    catch (e) { if (isTransient(e)) return; throw e; }
    const msg = String((res && res.data && res.data.message) || "");
    if (res && res.data && res.data.result) {
      p = pendingInviteLoad();
      if (p) { p.pend = { txid: tx.txid, max: target, addr: me }; pendingInviteSave(p); }
      log("ok", i18("invite.claiming", "Receiving your invite gift — the claim is on its way into a block."));
      renderInviteBanner(p);
      return;
    }
    if (DEAD_INVITE_RE.test(msg)) {
      // THE CHAIN DECIDES, NOT THE REFUSAL: "no OPEN invite" is also what a second tab hears after the first tab's
      // claim landed. Re-read it; only an invite that is still not ours is dropped.
      const still = await inviteRefreshPending();
      if (still) {
        pendingInviteSave(null);
        renderInviteBanner(null);
        log("err", i18("invite.claimDead", "This invite cannot be claimed: {m}", { m: msg.replace(/^Could not merge remote transaction:\s*/i, "").slice(0, 120) }));
      }
      return;
    }
    if (msg && !_inviteNoted.has(msg)) {
      _inviteNoted.add(msg);
      log("warn", i18("invite.claimRetry", "Invite claim not accepted yet ({m}) — retrying.", { m: msg.replace(/^Could not merge remote transaction:\s*/i, "").slice(0, 120) }));
    }
  } catch (e) { /* best-effort; never break the poll loop */ }
  finally { _inviteClaimBusy = false; }
}

// ---- the newcomer's banner -------------------------------------------------------------------------------------
function renderInviteBanner(p) {
  const el = $("inviteBanner");
  if (!el) return;
  if (p === undefined) p = pendingInviteLoad();
  if (!p) { el.classList.add("hidden"); el.innerHTML = ""; return; }
  const who = p.sender ? (_abAlias[p.sender] || _abShort(p.sender)) : "";
  let head, next = "", btn = "";
  if (!p.sender) {
    head = i18("invite.checking", "You opened an invite link. Checking it — the gift may still be confirming on the network.");
  } else {
    head = i18("invite.head", "{who} invited you and left you {a} NADO.", { who, a: rawToNado(bnum(p.amount)) });
    const ready = !!(state.lastMs && state.lastMs.registered_present === true);
    if (!state.wallet) next = i18("invite.nextUnlock", "Unlock your wallet, then register this device to receive it.");
    else if (ready || p.pend) next = i18("invite.nextClaiming", "Receiving it now — it arrives in your balance within a minute or two.");
    else {
      next = i18("invite.nextRegister", "Register this device to receive it — it arrives right after.");
      if (!state.mining) btn = `<button type="button" class="primary" id="btnInviteRegister">${escapeHtml(i18("invite.registerBtn", "Register this device"))}</button>`;
    }
    const left = Number(p.expiry) - Number(state.latest || p.tip || 0);
    if (left > 0) next += " " + i18("invite.expiresIn", "Expires in {t}.", { t: blocksToEta(left) });
  }
  el.innerHTML = `<span>🎁 ${escapeHtml(head)}${next ? " " + escapeHtml(next) : ""}</span>${btn}`;
  el.classList.remove("hidden");
  const b = $("btnInviteRegister");
  if (b) b.onclick = () => { showTab("wallet"); if (!state.mining && $("btnMine")) $("btnMine").click(); };
  if (p.sender && !(p.sender in _abAlias)) abResolveAliases([p.sender]).then(() => renderInviteBanner()).catch(() => {});
}

// ---- the referrer's side: create, list, reclaim ----------------------------------------------------------------
function inviteSeedsKey(addr) { return "nado_invite_seeds:" + CHAIN_ID + ":" + addr; }
function inviteSeedsLoad(addr) { try { return JSON.parse(localStorage.getItem(inviteSeedsKey(addr)) || "{}") || {}; } catch (e) { return {}; } }
function inviteSeedsSave(addr, m) { try { localStorage.setItem(inviteSeedsKey(addr), JSON.stringify(m)); return true; } catch (e) { return false; } }

// A gift still worth a row (operator 2026-12-08: "do we want to list withdrawn referrals under Your invite links?" — no):
// one that can still be claimed, refilled or reclaimed. A withdrawn sticker, or a one-time link claimed or taken back, has
// nothing left to do; whoever claimed is listed under the friends you referred.
function inviteLive(inv) { return !!inv && (inv.status === "open" || (inv.reusable === true && inv.status === "spent")); }
// What the card shows. Pure: tests pin it. Invite creation is OFFERED only once the chain accepts invites
// (tip >= active_from: 1 since REFERRAL_HEIGHT was inlined in G9) — never something the chain refuses — and the list only when
// there is something in it.
function inviteUiState(ref, invites) {
  const from = ref ? Number(ref.active_from) : NaN, tip = ref ? Number(ref.tip) : NaN;
  const canCreate = Number.isFinite(from) && Number.isFinite(tip) && tip >= from;
  // stickers only once the chain takes them (tree.active: tip >= REFERRAL_TREE_HEIGHT) — never offer what it refuses
  const canSticker = canCreate && !!(ref && ref.tree && ref.tree.active === true);
  const nInv = invites && typeof invites === "object" ? Object.values(invites).filter(inviteLive).length : 0;
  const hasRef = !!(ref && (ref.referrer || (Array.isArray(ref.referred) && ref.referred.length)));
  return { canCreate, canSticker, showList: nInv > 0 || hasRef, showCard: canCreate || nInv > 0 || hasRef };
}
// Why a referred identity is or is not earning its referrer a slice right now. Pure: tests pin it.
function referralStatus(r, selfPresent) {
  if (!r || !r.in_window) return "window";
  if (!r.present) return "absent";
  if (!selfPresent) return "selfAbsent";
  return "earning";
}

let _invRef = null, _invList = null, _invAddr = null, _invTickAt = 0, _invTickBusy = false;
function _applyInviteVisibility() {
  const card = $("inviteCard");
  if (!card) return;
  const ui = inviteUiState(_invAddr === (state.wallet && state.wallet.address) ? _invRef : null, _invList);
  card.classList.toggle("hidden", !(ui.showCard || _earnInfo) || (state.activeTab || "wallet") !== "wallet");   // the link alone is reason enough
}
// Reads /referrals (rate-limited 30/min per IP; it reads the open registry) and, once invites exist on this chain,
// /invites — only while the Wallet tab is on screen, at most once a minute, or at once when forced (after creating or
// reclaiming). Nobody sees the card on another tab or in a background tab, so the relay is not asked for it.
async function inviteTick(force) {
  if (!state.wallet || _invTickBusy) return;
  if (!force && ((state.activeTab || "wallet") !== "wallet" || document.visibilityState === "hidden")) return;
  if (!force && Date.now() - _invTickAt < 60000) return;
  _invTickBusy = true; _invTickAt = Date.now();
  try {
    const me = state.wallet.address;
    let ref = null;
    try { const r = await fetch(relayBase() + "/referrals?address=" + encodeURIComponent(me), { cache: "no-store" }); if (r.ok) ref = await r.json(); }
    catch (e) { ref = null; }
    if (!state.wallet || state.wallet.address !== me) return;
    if (ref && typeof ref === "object" && !ref.error) {
      if (_invAddr !== me) _invList = null;
      _invRef = ref; _invAddr = me;
    } else if (_invAddr !== me) return;                    // nothing known for this account yet: stay hidden
    const ui = inviteUiState(_invRef, null);
    const seeds = inviteSeedsLoad(me);
    if (ui.canCreate || Object.keys(seeds).length) {
      try {
        const r = await fetch(relayBase() + "/invites?address=" + encodeURIComponent(me), { cache: "no-store" });
        if (r.ok) {
          const d = await r.json();
          if (state.wallet && state.wallet.address === me && d && d.invites && typeof d.invites === "object") {
            _invList = d.invites;
            // A seed is kept only while its link can still be used: drop it once the invite is settled, or when its
            // lock never landed (absent a day after it was made).
            let changed = false;
            for (const id of Object.keys(seeds)) {
              const inv = _invList[id];
              // a STICKER's seed is kept while it is spent too — its owner can refill it, and the printed one still works
              if ((inv && !inviteLive(inv)) || (!inv && Date.now() - Number(seeds[id].at || 0) > 86400000)) { delete seeds[id]; changed = true; }
            }
            if (changed) inviteSeedsSave(me, seeds);
          }
        }
      } catch (e) { /* keep the last list */ }
    }
    renderInviteCard();
  } finally { _invTickBusy = false; }
}

function renderInviteCard() {
  if (!$("inviteCard") || !state.wallet) return;
  const me = state.wallet.address;
  const ref = _invAddr === me ? _invRef : null;
  const ui = inviteUiState(ref, _invList);
  _applyInviteVisibility();
  show("inviteCreate", ui.canCreate);
  const share = ref && Array.isArray(ref.share) && ref.share.length === 2 ? ref.share : [1, 10];
  const p = Math.round(100 * Number(share[0]) / Number(share[1])) || 10;
  const days = Math.round(Number((ref && ref.window_epochs) || 7200) * EPOCH_LENGTH / INVITE_BLOCKS_PER_DAY) || 30;
  const tree = ref && ref.tree && ref.tree.active === true ? ref.tree : null;
  show("inviteCreate", ui.canCreate && ui.canSticker);   // a gift on the one link — only once the chain takes reusable gifts
  if ($("inviteDeal")) {
    if (tree) {
      // THE REFERRAL TREE: 10 % up one level, 5 % up two, halving for `depth` levels — all out of the newcomer's share
      const p1 = 100 * Number(tree.first) / Number(tree.scale), q = Math.floor(100 - 2 * p1);
      $("inviteDeal").textContent = i18("invite.dealTree", "You earn {p} % of each friend's dividend for {d} days, {p2} % of their friends', and so on, halving down {n} {n|one:level|other:levels} — always out of the newcomer's own share, while you are both present. They keep at least {q} % and get your gift.",
        { p: Math.round(p1), p2: Math.round(p1 / 2), n: Number(tree.depth), d: days, q });
    } else {
      $("inviteDeal").textContent = i18("invite.deal", "You earn {p} % of each friend's dividend for {d} days while you are both present; they keep {q} % and get your gift.", { p, q: 100 - p, d: days });
    }
  }
  const dl = ref && Array.isArray(ref.downline) ? ref.downline.filter((x) => Number(x) > 0) : [];
  if ($("inviteTree")) {
    $("inviteTree").textContent = dl.length > 1 ? i18("invite.treeLine", "People in your tree, by level: {l}", { l: dl.join(" · ") }) : "";
    $("inviteTree").classList.toggle("hidden", dl.length <= 1);
  }
  const wrap = $("inviteListWrap");
  if (wrap) wrap.classList.toggle("hidden", !ui.showList);
  const box = $("inviteList");
  if (!box || !ui.showList) return;
  const tip = Number((ref && ref.tip) || state.latest || 0);
  const seeds = inviteSeedsLoad(me);
  let html = "";
  // REFERRALS: who referred me, and whom I referred — with why each one is (not) earning right now.
  if (ref && ref.referrer && ref.referrer.address) {
    html += `<div class="small mt">${escapeHtml(i18("invite.invitedBy", "You were invited by"))} ${exLink("a", ref.referrer.address, exShort(ref.referrer.address, 6))}</div>`;
  }
  const referred = ref && Array.isArray(ref.referred) ? ref.referred : [];
  if (referred.length) {
    html += `<div class="small mt"><b>${escapeHtml(i18("invite.referred", "Friends you referred"))}</b></div>`;
    for (const r of referred) {
      const st = referralStatus(r, !!ref.self_present);
      const label = st === "earning" ? i18("invite.stEarning", "earning now")
        : st === "window" ? i18("invite.stWindow", "the {d}-day window is over", { d: days })
        : st === "absent" ? i18("invite.stAbsent", "not present right now — you earn while they are")
        : i18("invite.stSelfAbsent", "you are not present — you earn only while you are");
      // WHICH STICKER BROUGHT THEM (operator: "refs should have ids … so people can keep track"): its printed id
      const via = typeof r.invite === "string" && /^[0-9a-f]{4,64}$/.test(r.invite) ? " · " + i18("invite.via", "via sticker {id}", { id: r.invite }) : "";
      html += `<div class="ex-row"><div class="inv-who">${exLink("a", String(r.address || ""), exShort(String(r.address || ""), 6))}</div>`
        + `<div class="small ${st === "earning" ? "msg-ok" : "faint"}">${escapeHtml(label + via)}</div></div>`;
    }
  }
  const ids = _invList ? Object.keys(_invList).filter((id) => inviteLive(_invList[id])) : [];
  // stickers first (they never expire), then links by expiry
  ids.sort((a, b) => (!!_invList[b].reusable - !!_invList[a].reusable) || num(_invList[b].expiry) - num(_invList[a].expiry));
  let reclaimable = false;
  if (ids.length) html += `<div class="small mt"><b>${escapeHtml(i18("invite.yourLinks", "Your invite links"))}</b></div>`;
  for (const id of ids) {
    const inv = _invList[id] || {};
    const amt = rawToNado(bnum(inv.amount)) + " NADO";
    let status, action = "";
    if (inv.reusable) {
      // A STICKER: its id, the count, and what its owner can do — copy / print while it has a seed here, refill while
      // open or spent, withdraw what is left at any time (protocol.py "THE REFERRAL TREE")
      const sid = String(inv.short_id || id.slice(0, 8)), left = num(inv.remaining), all = left + num(inv.claimed);
      const giftTxt = rawToNado(bnum(inv.gift)) + " NADO";
      status = inv.status === "spent" ? i18("invite.stSpent", "sticker {id} · every gift received ({n}) — refill it to keep it working", { id: sid, n: all })
        : i18("invite.stSticker", "sticker {id} · gifts left: {l} / {n}", { id: sid, l: left, n: all });
      action += `<button type="button" class="copy" data-invrefill="${exEsc(id)}">${escapeHtml(i18("invite.refill", "Refill"))}</button>`;
      if (left > 0) action += `<button type="button" class="copy" data-invrefund="${exEsc(id)}">${escapeHtml(i18("invite.withdraw", "Withdraw"))}</button>`;
      html += `<div class="ex-row"><div><div class="mono small">${escapeHtml(giftTxt)}</div><div class="faint small">${escapeHtml(status)}</div></div><div class="inv-acts">${action}</div></div>`;
      continue;
    }
    if (tip < num(inv.expiry)) {
      status = i18("invite.stOpen", "waiting to be claimed · expires in {t}", { t: blocksToEta(num(inv.expiry) - tip) });
    } else {
      status = i18("invite.stExpired", "expired — you can take it back");
      action = `<button type="button" class="copy" data-invrefund="${exEsc(id)}">${escapeHtml(i18("invite.reclaim", "Reclaim"))}</button>`;
      reclaimable = true;
    }
    html += `<div class="ex-row"><div><div class="mono small">${escapeHtml(amt)}</div><div class="faint small">${escapeHtml(status)}</div></div><div class="inv-acts">${action}</div></div>`;
  }
  html += `<div id="inviteListMsg" class="small mt faint"></div>`;
  box.innerHTML = html;
  if (reclaimable && wrap && !wrap.open) wrap.open = true;     // something to do: do not hide it behind a disclosure
  if ($("inviteListCount")) $("inviteListCount").textContent = (ids.length + referred.length) ? "(" + (ids.length + referred.length) + ")" : "";
  box.querySelectorAll("[data-invrefund]").forEach((b) => { b.onclick = () => inviteRefund(b.dataset.invrefund).catch(() => {}); });
  box.querySelectorAll("[data-invrefill]").forEach((b) => { b.onclick = () => inviteRefill(b.dataset.invrefill).catch((e) => setMsg("inviteListMsg", e.message, "err")); });
}

async function createInvite() {
  // A GIFT ON YOUR ONE LINK (operator 2026-12-08: "it still shows two distinct features, share link and create a
  // referral — very confusing"): always a reusable gift (protocol.py "THE REFERRAL TREE") that your one link carries —
  // `claims` people each receive `amt`; the escrow is amt * claims. The one-person link is no longer offered.
  if (!state.wallet || state.locked) return;
  const msgId = "inviteMsg";
  let amt;
  try { amt = nadoToRaw($("inviteAmount").value || "0"); } catch (e) { setMsg(msgId, i18("invite.badAmount", "Enter how much NADO to give."), "err"); return; }
  if (amt <= 0n) { setMsg(msgId, i18("invite.badAmount", "Enter how much NADO to give."), "err"); return; }
  const claims = parseInt(($("inviteClaims") && $("inviteClaims").value) || "0", 10);
  if (!(claims >= 1 && claims <= Number(P.INVITE_MAX_CLAIMS))) {
    setMsg(msgId, i18("invite.badClaims", "Enter how many people (1–{m}).", { m: Number(P.INVITE_MAX_CLAIMS) }), "err"); return;
  }
  // `gift` travels as a JSON number: past 2^53 raw it would not be the integer signed, and the chain's exact-amount
  // check would refuse the lock — say so here instead
  if (amt > BigInt(Number.MAX_SAFE_INTEGER)) { setMsg(msgId, i18("invite.badAmount", "Enter how much NADO to give."), "err"); return; }
  const total = amt * BigInt(claims);
  const me = state.wallet.address;
  const acc = await getAccount(me);
  if (!acc) { setMsg(msgId, i18("rollup.relayDown", "Relay unavailable."), "err"); return; }
  const fee = await currentFeeRaw();
  if (total + BigInt(fee) > bnum(acc.balance)) { setMsg(msgId, i18("invite.noFunds", "Not enough NADO for the gift plus the network fee."), "err"); return; }
  const label = i18("earn.giftBtn", "Add the gift to my link");
  const rows = [
    { k: i18("invite.giftEach", "Gift for each person"), v: rawToNado(amt) + " NADO" },
    { k: i18("invite.people", "People"), v: String(claims) },
    { k: i18("invite.total", "Set aside now"), v: rawToNado(total) + " NADO" },
    { k: i18("dlg.fee", "Network fee"), v: rawToNado(fee) + " NADO" }];
  const note = i18("invite.dlgStickerNote", "It never expires. Each person who scans it and registers a device receives the gift once; you can refill it or take back what is left at any time.");
  if (!await uiConfirm({ title: label, rows, note })) {
    setMsg(msgId, i18("msg.cancelled", "Cancelled."), null); return;
  }
  const latest = await getLatestBlock();
  if (!latest) { setMsg(msgId, i18("rollup.relayDown", "Relay unavailable."), "err"); return; }
  await refreshNetIdentity();                                   // the id is chain-scoped: sign for the relay's chain
  if (!state.wallet || state.wallet.address !== me) return;
  const target = latest.block_number + INVITE_LAND_AHEAD;
  const mine = await senderInvites(me);
  if (!mine) { setMsg(msgId, i18("rollup.relayDown", "Relay unavailable."), "err"); return; }
  // the gift's key: SLH-DSA-128f once the chain takes it (SLH_EVERYWHERE_HEIGHT), ML-DSA-44 before; its counter the first
  // whose id under EITHER scheme is unused, so the newcomer's scan (inviteFromRef) never meets two gifts at one counter
  const alg = inviteSlhLive() ? INVITE_SLH : undefined;
  let k = 0;
  while (giftIdOf(me, k) in mine || giftIdOf(me, k, INVITE_SLH) in mine) k++;
  const seed = giftSeedOf(me, k), key = inviteKeyOf(seed, alg), id = inviteIdOf(key);
  // STORE THE SEED BEFORE BROADCASTING: the card lists the gift by it (its refill and withdraw are signed by this wallet)
  const seeds = inviteSeedsLoad(me);
  seeds[id] = { seed, k, ...(alg ? { alg } : {}), amount: amt.toString(), claims, sticker: true, at: Date.now() };
  if (!inviteSeedsSave(me, seeds)) { setMsg(msgId, i18("invite.storeFail", "This browser cannot store the invite link (site data blocked) — nothing was sent."), "err"); return; }
  const tx = await buildTransferTx(state.wallet, "invite_lock", total, fee, target, { key, gift: Number(amt), claims }, nowSeconds(), !pubkeyEstablished(acc));
  const ok = await submitAndReport(tx, label, msgId);
  if (!ok) { const s = inviteSeedsLoad(me); delete s[id]; inviteSeedsSave(me, s); return; }
  $("inviteAmount").value = "";
  setMsg(msgId, i18("earn.giftAdded", "Done — in about a minute your link (and its sticker) carries the gift."), "ok");
  // the lock lands at tip + 8: once listed, your link and its sticker carry the gift
  setTimeout(() => inviteTick(true).then(() => earnRender()).catch(() => {}), 60000);
}


async function inviteRefund(id) {
  if (!state.wallet || state.locked || !_invList || !_invList[id]) return;
  const inv = _invList[id], me = state.wallet.address;
  // a sticker returns what is left (gift x remaining) and stops working; a link returns its amount
  const back = inv.reusable ? bnum(inv.gift) * BigInt(num(inv.remaining)) : bnum(inv.amount);
  const label = inv.reusable ? i18("invite.withdrawTitle", "Withdraw what is left on a sticker") : i18("invite.reclaimTitle", "Take back an unclaimed invite");
  if (!await uiConfirm({ title: label, rows: [
      { k: i18("invite.back", "Returns to you"), v: rawToNado(back) + " NADO" },
      { k: i18("dlg.fee", "Network fee"), v: "0 NADO" }],
      note: i18("invite.reclaimNote", "The link stops working once this lands.") })) {
    setMsg("inviteListMsg", i18("msg.cancelled", "Cancelled."), null); return;
  }
  const latest = await getLatestBlock();
  if (!latest) { setMsg("inviteListMsg", i18("rollup.relayDown", "Relay unavailable."), "err"); return; }
  const acc = await getAccount(me);
  const tx = await buildTransferTx(state.wallet, "invite_refund", 0n, 0, latest.block_number + INVITE_LAND_AHEAD, { id }, nowSeconds(), !pubkeyEstablished(acc));
  if (await submitAndReport(tx, label, "inviteListMsg")) setTimeout(() => inviteTick(true).catch(() => {}), 60000);
}

// REFILL a sticker: an invite_lock {id, claims} escrowing gift x claims more (protocol.py "THE REFERRAL TREE"). A spent
// sticker works again once it lands — the printed one on the wall included.
async function inviteRefill(id) {
  if (!state.wallet || state.locked || !_invList || !_invList[id] || !_invList[id].reusable) return;
  const inv = _invList[id], me = state.wallet.address;
  const label = i18("invite.refillTitle", "Refill a sticker");
  const v = await uiPrompt({ title: label, body: i18("invite.refillAsk", "How many more people can receive the gift of {a} NADO?", { a: rawToNado(bnum(inv.gift)) }), placeholder: "10" });
  if (v == null) { setMsg("inviteListMsg", i18("msg.cancelled", "Cancelled."), null); return; }
  const claims = parseInt(String(v).trim() || "10", 10);                // the placeholder's 10 when left empty
  const room = Number(P.INVITE_MAX_CLAIMS) - num(inv.remaining);
  if (!(claims >= 1 && claims <= room)) { setMsg("inviteListMsg", i18("invite.badClaims", "Enter how many people (1–{m}).", { m: room }), "err"); return; }
  const amount = bnum(inv.gift) * BigInt(claims);
  const acc = await getAccount(me);
  if (!acc) { setMsg("inviteListMsg", i18("rollup.relayDown", "Relay unavailable."), "err"); return; }
  const fee = await currentFeeRaw();
  if (amount + BigInt(fee) > bnum(acc.balance)) { setMsg("inviteListMsg", i18("invite.noFunds", "Not enough NADO for the gift plus the network fee."), "err"); return; }
  if (!await uiConfirm({ title: label, rows: [
      { k: i18("invite.people", "People"), v: "+" + claims },
      { k: i18("invite.total", "Set aside now"), v: rawToNado(amount) + " NADO" },
      { k: i18("dlg.fee", "Network fee"), v: rawToNado(fee) + " NADO" }] })) {
    setMsg("inviteListMsg", i18("msg.cancelled", "Cancelled."), null); return;
  }
  const latest = await getLatestBlock();
  if (!latest) { setMsg("inviteListMsg", i18("rollup.relayDown", "Relay unavailable."), "err"); return; }
  const tx = await buildTransferTx(state.wallet, "invite_lock", amount, fee, latest.block_number + INVITE_LAND_AHEAD, { id, claims }, nowSeconds(), !pubkeyEstablished(acc));
  if (await submitAndReport(tx, label, "inviteListMsg")) setTimeout(() => inviteTick(true).catch(() => {}), 60000);
}

// THE PRINTED STICKER (operator: "QR + short link + NADO artwork", "refs should have ids … part of the sticker"): one
// SVG, pure — tests pin it. REDRAWN 2026-11-30 after the operator's own print ("the referral printable looks like shit"):
// the logo was missing (fetched relative to /wallet, a 404), the line under the QR and the link ran off the card, and the
// QR, drawn as one anti-aliased square a module, showed white seams. Now: the logo inline, every line fitted to the
// card's width, and the QR one crisp-edged path, its modules merged into runs.
// DESIGNS (operator 2026-12-03/04: "make some nice, real graphic for the referral printouts … so plain and boring", "create
// several graphical designs and let users pick", "NO LAND GRAPHICS FOR THE STICKERS", "more original and intricate … these
// are not football match tickets", "abstract wealth"): each an engraving-like illustration drawn here in vector — it
// prints sharp at any size and fetches nothing — and every random-looking piece comes from a seeded generator, so one
// design always draws the same card. "plain" is the ink-saving card, kept as a choice.
const STICKER_W = 320;
// THE CARD SPEAKS 17 LANGUAGES (operator 2026-12-04: "i hope the stickers are localized"): a line was cut at a character
// count and only at spaces, so Japanese (no spaces) ran off the card in one line and the Russian headline was ~400 px on a
// 320 px card. Every line is now measured — an estimate of each glyph's width in ems, CJK full width — and shrunk or
// wrapped to fit; CJK breaks between any two characters. tests/test_every_line_of_the_invite_card_fits_in_every_language.mjs measures the real
// rendered text of every design in every language.
const STICKER_WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/;
function stickerEm(s, bold) {
  let w = 0;
  for (const ch of String(s)) {
    w += STICKER_WIDE.test(ch) ? 1 : ch === " " ? 0.3 : /[A-Z0-9#@%&MWА-ЯЖШЩЮмшщжю]/.test(ch) ? 0.72 : /[.,:;!'|iljtf()\[\]-]/.test(ch) ? 0.34 : 0.6;
  }
  return w * (bold ? 1.1 : 1);
}
// the width of s in px at this size: measured by the page (canvas measureText, the card's own fonts) when it gave a
// measurer, the em estimate above otherwise (a test, or a page without canvas)
function stickerPx(s, size, bold, meas) { return meas ? meas(String(s), size, bold) : stickerEm(s, bold) * size; }
// the text in lines no wider than maxW at this size: words kept whole, CJK split between characters
function stickerWrap(text, maxW, size = 13, bold = false, meas = null) {
  const toks = [];                                       // [text, space before it]
  String(text).split(/\s+/).filter(Boolean).forEach((w, wi) => {
    let first = true, run = "";
    const push = (x) => { toks.push([x, first && wi > 0]); first = false; };
    for (const ch of w) { if (STICKER_WIDE.test(ch)) { if (run) push(run); run = ""; push(ch); } else run += ch; }
    if (run) push(run);
  });
  const out = []; let line = "";
  for (const [x, sp] of toks) {
    const cand = line ? line + (sp ? " " : "") + x : x;
    if (line && stickerPx(cand, size, bold, meas) > maxW) { out.push(line); line = x; } else line = cand;
  }
  if (line) out.push(line);
  return out;
}
// RIGHT-TO-LEFT LINES (Arabic): drawn with direction="rtl", and every Latin / number run inside isolated (LRI … PDI), or
// the id "3f9a01c2" printed as "3 دعوةf9a01c2" (its leading digit joined the Arabic run) and the gift sat on the wrong side
const STICKER_RTL = /^[^A-Za-z\u0590-\u08ff]*[\u0590-\u08ff]/;
function stickerBidi(s) { return STICKER_RTL.test(s) ? String(s).replace(/[0-9A-Za-z#][0-9A-Za-z#._\-]*/g, (m) => "\u2066" + m + "\u2069") : String(s); }
// one line shrunk to fit (down to min); past that, wrapped at min into up to `most` lines
function stickerFit(text, maxW, size, min, bold, meas, most = 2) {
  const w = stickerPx(text, size, bold, meas) || 1, fit = Math.min(size, (size * maxW) / w);
  if (fit >= min) return { size: Math.floor(fit * 2) / 2, lines: [String(text)] };
  return { size: min, lines: stickerWrap(text, maxW, min, bold, meas).slice(0, most) };
}
// the QR as ONE crisp-edged path, its modules merged into runs (one anti-aliased square a module showed white seams)
function stickerQrPath(m, qx, qy, mod, quiet) {
  const n = m.length; let d = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!m[r][c]) continue;
      let k = c; while (k + 1 < n && m[r][k + 1]) k++;
      d += `M${qx + (c + quiet) * mod} ${qy + (r + quiet) * mod}h${(k - c + 1) * mod}v${mod}h-${(k - c + 1) * mod}z`;
      c = k;
    }
  }
  return d;
}
function stickerRand(seed) { let x = seed >>> 0; return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296); }
const sf1 = (v) => (Math.round(v * 10) / 10).toString();
// a closed curve r(t) around (cx, cy), as a path of `k` points
function stickerPolar(cx, cy, k, r) {
  let d = "";
  for (let i = 0; i <= k; i++) { const t = (i / k) * Math.PI * 2, R = r(t); d += (i ? "L" : "M") + sf1(cx + R * Math.cos(t)) + " " + sf1(cy + R * Math.sin(t)); }
  return d + "Z";
}
const STICKER_ART = {
  // GUILLOCHÉ — the engraved rosette and wave bands of a banknote's security print: bands of interlaced sine rings
  guilloche(W, H, g, cx, cy) {
    let s = `<defs><radialGradient id="${g}-bg" cx="0.5" cy="${sf1(cy / H)}" r="0.85"><stop offset="0" stop-color="#0d6b57"/><stop offset="0.6" stop-color="#05392f"/><stop offset="1" stop-color="#021f1a"/></radialGradient>`
      + `<linearGradient id="${g}-au" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f7e08a"/><stop offset="0.5" stop-color="#d4a640"/><stop offset="1" stop-color="#fff1b8"/></linearGradient></defs>`
      + `<rect width="${W}" height="${H}" fill="url(#${g}-bg)"/>`;
    for (let j = 0; j < Math.ceil(H / 9) + 2; j++) {      // the wave field behind everything
      const y0 = j * 9 - 6, ph = j * 0.55;
      let d = `M-4 ${sf1(y0)}`;
      for (let x = -4; x <= W + 4; x += 4) d += `L${x} ${sf1(y0 + 4.5 * Math.sin(x / 17 + ph) + 2 * Math.sin(x / 7 - ph))}`;
      s += `<path d="${d}" fill="none" stroke="#7fe3c1" stroke-opacity="0.24" stroke-width="0.5"/>`;
    }
    const bands = [[186, 14, 30, 8, "#7fe3c1", 0.7], [146, 12, 24, 7, `url(#${g}-au)`, 0.95], [114, 9, 20, 6, "#bff3df", 0.75], [160, 4, 60, 3, "#f7e08a", 0.6], [222, 10, 40, 6, `url(#${g}-au)`, 0.6]];
    for (const [R0, amp, n, J, col, op] of bands) {
      for (let j = 0; j < J; j++) {
        const ph = (j / J) * (Math.PI * 2 / n);
        s += `<path d="${stickerPolar(cx, cy, 540, (t) => R0 + amp * Math.sin(n * (t + ph)) + amp * 0.35 * Math.sin(3 * n * (t - ph)))}" fill="none" stroke="${col}" stroke-opacity="${op}" stroke-width="0.6"/>`;
      }
    }
    for (let j = 0; j < 3; j++) s += `<circle cx="${cx}" cy="${sf1(cy)}" r="${196 + j * 5}" fill="none" stroke="#f7e08a" stroke-opacity="0.35" stroke-width="${j === 1 ? 1.2 : 0.5}"/>`;
    return s;
  },
  // ART DECO — gold fans and stepped arches rising behind the code, on black lacquer and emerald
  deco(W, H, g, cx, cy) {
    let s = `<defs><linearGradient id="${g}-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#05140f"/><stop offset="1" stop-color="#0a2e24"/></linearGradient>`
      + `<linearGradient id="${g}-au" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset="0.45" stop-color="#e2b65a"/><stop offset="1" stop-color="#9c7124"/></linearGradient></defs>`
      + `<rect width="${W}" height="${H}" fill="url(#${g}-bg)"/>`;
    const au = `url(#${g}-au)`;
    for (let i = 0; i < 46; i++) {                        // the sunburst fan from the code's centre
      const a = Math.PI + (i / 45) * Math.PI, r1 = 60, r2 = 420;
      s += `<path d="M${sf1(cx + r1 * Math.cos(a))} ${sf1(cy + r1 * Math.sin(a))}L${sf1(cx + r2 * Math.cos(a))} ${sf1(cy + r2 * Math.sin(a))}" stroke="${au}" stroke-opacity="${i % 3 ? 0.35 : 0.8}" stroke-width="${i % 3 ? 0.5 : 1.1}"/>`;
    }
    for (let k = 0; k < 7; k++) {                         // stepped arches, each a ziggurat of three steps
      const r = 128 + k * 15, st = 6;
      s += `<path d="M${sf1(cx - r)} ${H}V${sf1(cy)}A${r} ${r} 0 0 1 ${sf1(cx + r)} ${sf1(cy)}V${H}" fill="none" stroke="${au}" stroke-width="${k % 2 ? 0.6 : 1.4}" stroke-opacity="${k % 2 ? 0.55 : 0.9}"/>`;
      if (k % 2 === 0) for (const sx of [-1, 1]) s += `<path d="M${sf1(cx + sx * r)} ${sf1(cy + 20)}h${sx * st}v${st}h${sx * st}v${st}h${sx * st}" fill="none" stroke="${au}" stroke-width="0.8" stroke-opacity="0.8"/>`;
    }
    for (let i = 0; i < 9; i++) {                         // scalloped fans along the top edge
      const x = i * 40 - 0, r = 26;
      for (let k = 0; k < 4; k++) s += `<path d="M${sf1(x - r + k * 6.5)} 0A${sf1(r - k * 6.5)} ${sf1(r - k * 6.5)} 0 0 0 ${sf1(x + r - k * 6.5)} 0" fill="none" stroke="${au}" stroke-width="0.7" stroke-opacity="0.7"/>`;
    }
    for (let i = 0; i < 12; i++) s += `<path d="M${sf1(cx)} ${sf1(cy - 70 - i * 9)}l4 4-4 4-4-4z" fill="${au}" fill-opacity="${(0.9 - i * 0.06).toFixed(2)}"/>`;
    return s;
  },
  // ROSE WINDOW — the logo's own kites in rings, gold and emerald, about the code like a cathedral's rose
  rose(W, H, g, cx, cy) {
    const cols = ["#004438", "#006c56", "#008367", "#009974", "#d9b04f", "#f2d27e"];
    let s = `<defs><radialGradient id="${g}-bg" cx="0.5" cy="${sf1(cy / H)}" r="0.8"><stop offset="0" stop-color="#0b4d40"/><stop offset="1" stop-color="#011713"/></radialGradient></defs>`
      + `<rect width="${W}" height="${H}" fill="url(#${g}-bg)"/>`;
    const rings = [[112, 36, 14], [128, 44, 15], [145, 52, 16], [163, 60, 17], [182, 68, 18], [202, 76, 19], [223, 84, 20], [245, 92, 21], [268, 100, 22]];
    rings.forEach(([r, n, L], ri) => {
      for (let i = 0; i < n; i++) {
        const a = ((i + (ri % 2) * 0.5) / n) * Math.PI * 2, da = (Math.PI * 2 / n) * 0.42;
        const P = (rr, aa) => sf1(cx + rr * Math.cos(aa)) + " " + sf1(cy + rr * Math.sin(aa));
        const c = (ri % 2 === 1) ? (i % 2 ? cols[4] : cols[5]) : cols[(i + ri) % 4];
        s += `<path d="M${P(r, a)}L${P(r + L * 0.45, a - da)}L${P(r + L, a)}L${P(r + L * 0.45, a + da)}Z" fill="${c}" stroke="#001410" stroke-width="0.6"/>`;
      }
      s += `<circle cx="${cx}" cy="${sf1(cy)}" r="${r - 3}" fill="none" stroke="#f2d27e" stroke-opacity="0.55" stroke-width="0.6" stroke-dasharray="1.5 2.5"/>`;
    });
    return s;
  },
  // LIQUID GOLD — marbled contour lines, as poured gold, on deep night blue
  gold(W, H, g, cx, cy) {
    let s = `<defs><linearGradient id="${g}-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b1230"/><stop offset="1" stop-color="#050816"/></linearGradient>`
      + `<linearGradient id="${g}-au" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#b8862b"/><stop offset="0.35" stop-color="#ffe6a0"/><stop offset="0.65" stop-color="#d9a441"/><stop offset="1" stop-color="#fff4cf"/></linearGradient></defs>`
      + `<rect width="${W}" height="${H}" fill="url(#${g}-bg)"/>`;
    // strands of one smooth field, each displaced by it — poured gold, marbled
    const field = (x, y) => Math.sin(x / 46 + Math.sin(y / 39) * 1.7) + Math.cos(y / 31 - Math.sin(x / 57) * 1.4) + 0.6 * Math.sin((x + y) / 23);
    for (let k = 0; k < 40; k++) {
      const y0 = -20 + k * (H + 40) / 40; let d = "";
      for (let x = -4; x <= W + 4; x += 3) d += (x > -4 ? "L" : "M") + x + " " + sf1(y0 + 22 * field(x, y0 * 1.3));
      s += `<path d="${d}" fill="none" stroke="url(#${g}-au)" stroke-width="${k % 4 === 0 ? 1.3 : 0.55}" stroke-opacity="${k % 4 === 0 ? 0.95 : 0.6}" stroke-linejoin="round"/>`;
    }
    const r = stickerRand(5);
    for (let i = 0; i < 40; i++) s += `<circle cx="${sf1(r() * W)}" cy="${sf1(r() * H)}" r="${sf1(0.4 + r() * 1.4)}" fill="#ffe6a0" fill-opacity="${sf1(0.3 + r() * 0.6)}"/>`;
    return s;
  },
};
// ONE THEME PER MUSIC GENRE (operator 2026-12-08: "i need more themes for the referrals. make one per music genre — pop,
// punk, metal, rap, edm, classical music, etc."): each the genre's own motifs, drawn in the accepted manner — fine-line
// engraving on a deep colour (printed-card feedback: "more original and intricate", never flat cheerful vector scenes)
const stickerStar = (x, y, r1, r2, n, rot = -Math.PI / 2) => {
  let d = "";
  for (let i = 0; i < n * 2; i++) { const a = rot + (i * Math.PI) / n, r = i % 2 ? r2 : r1; d += (i ? "L" : "M") + sf1(x + r * Math.cos(a)) + " " + sf1(y + r * Math.sin(a)); }
  return d + "Z";
};
const stickerHeart = (x, y, k) => `M${sf1(x)} ${sf1(y + 0.9 * k)}C${sf1(x - 1.6 * k)} ${sf1(y - 0.1 * k)} ${sf1(x - 0.9 * k)} ${sf1(y - 1.2 * k)} ${sf1(x)} ${sf1(y - 0.45 * k)}`
  + `C${sf1(x + 0.9 * k)} ${sf1(y - 1.2 * k)} ${sf1(x + 1.6 * k)} ${sf1(y - 0.1 * k)} ${sf1(x)} ${sf1(y + 0.9 * k)}Z`;
const stickerBg = (g, W, H, cy, c0, c1) => `<defs><radialGradient id="${g}-bg" cx="0.5" cy="${sf1(cy / H)}" r="0.85"><stop offset="0" stop-color="${c0}"/>`
  + `<stop offset="1" stop-color="${c1}"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#${g}-bg)"/>`;
const sp = (x, y) => sf1(x) + " " + sf1(y);
Object.assign(STICKER_ART, {
  // POP — a halftone bloom (dots growing from the code outward), bubbles and four-point sparkles, on magenta
  pop(W, H, g, cx, cy) {
    let s = stickerBg(g, W, H, cy, "#5b0f5f", "#16031c");
    for (let y = 4; y < H; y += 9) for (let x = 4 + ((y / 9) % 2) * 4.5; x < W; x += 9) {
      const d = Math.hypot(x - cx, y - cy), r = Math.min(3.6, Math.max(0, (d - 95) / 55));
      if (r > 0.25) s += `<circle cx="${sf1(x)}" cy="${sf1(y)}" r="${sf1(r)}" fill="#ff6fd2" fill-opacity="0.32"/>`;
    }
    for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2; s += `<path d="M${sp(cx + 118 * Math.cos(a), cy + 118 * Math.sin(a))}L${sp(cx + 460 * Math.cos(a), cy + 460 * Math.sin(a))}" stroke="${i % 2 ? "#7af0ff" : "#ffd1f0"}" stroke-opacity="${i % 6 ? 0.12 : 0.4}" stroke-width="0.6"/>`; }
    const r = stickerRand(11);
    for (let i = 0; i < 26; i++) { const x = r() * W, y = r() * H, R = 4 + r() * 16; if (Math.hypot(x - cx, y - cy) < 125) continue;
      s += `<circle cx="${sf1(x)}" cy="${sf1(y)}" r="${sf1(R)}" fill="none" stroke="#ffd1f0" stroke-opacity="0.55" stroke-width="0.7"/><path d="M${sp(x - R * 0.5, y - R * 0.2)}A${sf1(R * 0.6)} ${sf1(R * 0.6)} 0 0 1 ${sp(x - R * 0.1, y - R * 0.55)}" fill="none" stroke="#fff" stroke-opacity="0.6" stroke-width="0.8"/>`; }
    for (let i = 0; i < 16; i++) { const x = r() * W, y = r() * H; if (Math.hypot(x - cx, y - cy) < 120) continue; s += `<path d="${stickerStar(x, y, 7 + r() * 6, 1.4, 4)}" fill="#ffe27a" fill-opacity="0.9"/>`; }
    for (let k = 0; k < 4; k++) s += `<circle cx="${cx}" cy="${sf1(cy)}" r="${126 + k * 6}" fill="none" stroke="#ff9be4" stroke-opacity="${0.5 - k * 0.1}" stroke-width="0.7"/>`;
    return s;
  },
  // ROCK — the speaker cone (fine concentric rings, a dust cap behind the code) and lightning cracking out of it, on oxblood
  rock(W, H, g, cx, cy) {
    let s = stickerBg(g, W, H, cy, "#5a1010", "#120303");
    for (let R = 112; R < 440; R += 4) s += `<circle cx="${cx}" cy="${sf1(cy)}" r="${R}" fill="none" stroke="#e8e2dc" stroke-opacity="${R % 20 === 0 ? 0.32 : 0.12}" stroke-width="${R % 20 === 0 ? 0.8 : 0.45}"/>`;
    for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2; s += `<path d="M${sp(cx + 114 * Math.cos(a), cy + 114 * Math.sin(a))}L${sp(cx + 440 * Math.cos(a), cy + 440 * Math.sin(a))}" stroke="#e8e2dc" stroke-opacity="0.08" stroke-width="0.5"/>`; }
    const r = stickerRand(23);
    for (let i = 0; i < 9; i++) {                         // lightning: a jagged bolt with a thin echo — never up through the header
      const a = (i / 9) * Math.PI * 2 + 0.3;
      if (Math.sin(a) < -0.45) continue;
      let x = cx + 128 * Math.cos(a), y = cy + 128 * Math.sin(a), d = `M${sp(x, y)}`;
      for (let k = 0; k < 7; k++) { const rr = 128 + (k + 1) * 26, j = (k % 2 ? 1 : -1) * (0.08 + r() * 0.06); x = cx + rr * Math.cos(a + j); y = cy + rr * Math.sin(a + j); d += `L${sp(x, y)}`; }
      s += `<path d="${d}" fill="none" stroke="#ffd36b" stroke-width="2" stroke-linejoin="miter" stroke-opacity="0.85"/><path d="${d}" fill="none" stroke="#fff" stroke-width="0.6" stroke-opacity="0.9"/>`;
    }
    return s;
  },
  // PUNK — torn strata (jagged bands in acid green and hot pink), stitched seams, stencil stars and a hazard stripe, on black
  punk(W, H, g, cx, cy) {
    let s = `<rect width="${W}" height="${H}" fill="#0b0b0c"/>`;
    const r = stickerRand(31);
    for (let j = 0; j < 14; j++) {
      const y0 = j * (H / 13) - 10; let d = `M-5 ${sf1(y0)}`;
      for (let x = -5; x <= W + 10; x += 10 + r() * 10) d += `L${sf1(x)} ${sf1(y0 + (r() - 0.5) * 16)}`;
      d += `L${W + 10} ${sf1(y0 + 30)}L-5 ${sf1(y0 + 30)}Z`;
      s += `<path d="${d}" fill="${j % 2 ? "#b6ff00" : "#ff2e88"}" fill-opacity="${0.06 + (j % 3) * 0.03}" stroke="${j % 2 ? "#b6ff00" : "#ff2e88"}" stroke-opacity="0.55" stroke-width="0.7"/>`;
    }
    for (let x = -H; x < W; x += 7) s += `<path d="M${x} ${H}L${x + H} 0" stroke="#ffffff" stroke-opacity="0.05" stroke-width="2"/>`;
    for (let i = 0; i < 6; i++) { const y = 30 + r() * (H - 60); let d = ""; for (let x = 8; x < W - 8; x += 9) d += `M${sf1(x)} ${sf1(y - 3)}l5 6M${sf1(x + 5)} ${sf1(y - 3)}l-5 6`; s += `<path d="${d}" stroke="#f4f4f4" stroke-opacity="0.35" stroke-width="0.7"/>`; }
    for (let i = 0; i < 14; i++) { const x = r() * W, y = r() * H; if (Math.hypot(x - cx, y - cy) < 125 || y < 90) continue; s += `<path d="${stickerStar(x, y, 9 + r() * 7, 3.6, 5, r())}" fill="none" stroke="${i % 2 ? "#b6ff00" : "#ff2e88"}" stroke-width="1.1"/>`; }
    for (let i = 0; i < 4; i++) s += `<rect x="${sf1(cx - 122 - i * 5)}" y="${sf1(cy - 122 - i * 5)}" width="${244 + i * 10}" height="${244 + i * 10}" fill="none" stroke="#b6ff00" stroke-opacity="${0.5 - i * 0.1}" stroke-width="0.8" stroke-dasharray="${6 + i * 3} 4" transform="rotate(${i * 2 - 3} ${cx} ${sf1(cy)})"/>`;
    return s;
  },
  // METAL — a crown of chrome spikes around the code, gothic tracery arching above, shards, on gunmetal
  metal(W, H, g, cx, cy) {
    let s = stickerBg(g, W, H, cy, "#2a2e36", "#05060a")
      + `<defs><linearGradient id="${g}-cr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4f6f9"/><stop offset="0.45" stop-color="#7b8494"/><stop offset="0.6" stop-color="#e6eaf0"/><stop offset="1" stop-color="#5b6372"/></linearGradient></defs>`;
    const cr = `url(#${g}-cr)`;
    for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2, da = Math.PI / 40 * 0.8, L = i % 2 ? 46 : 92, r0 = 124;
      s += `<path d="M${sp(cx + r0 * Math.cos(a - da), cy + r0 * Math.sin(a - da))}L${sp(cx + (r0 + L) * Math.cos(a), cy + (r0 + L) * Math.sin(a))}L${sp(cx + r0 * Math.cos(a + da), cy + r0 * Math.sin(a + da))}" fill="${cr}" fill-opacity="${i % 2 ? 0.35 : 0.6}" stroke="#d8dde5" stroke-width="0.5"/>`; }
    for (let k = 0; k < 3; k++) s += `<circle cx="${cx}" cy="${sf1(cy)}" r="${120 - k * 3}" fill="none" stroke="${cr}" stroke-width="${k === 0 ? 1.6 : 0.5}"/>`;
    for (let i = 0; i < 6; i++) { const x = i * (W / 5), w = W / 5 / 2;      // gothic arches (pointed, with a trefoil) above
      for (let k = 0; k < 3; k++) { const ww = w - k * 6; s += `<path d="M${sp(x - ww, 70)}V${sf1(30 + k * 6)}Q${sp(x - ww, 4 + k * 6)} ${sp(x, -6 + k * 8)}Q${sp(x + ww, 4 + k * 6)} ${sp(x + ww, 30 + k * 6)}V70" fill="none" stroke="#c9ced8" stroke-opacity="${0.5 - k * 0.12}" stroke-width="0.6"/>`; } }
    const r = stickerRand(41);
    for (let i = 0; i < 60; i++) { const x = r() * W, y = r() * H, a = r() * Math.PI, L = 6 + r() * 22; s += `<path d="M${sp(x, y)}l${sf1(L * Math.cos(a))} ${sf1(L * Math.sin(a))}" stroke="#e6eaf0" stroke-opacity="${sf1(0.08 + r() * 0.25)}" stroke-width="0.5"/>`; }
    return s;
  },
  // RAP — a record's grooves (the code is the label), a gold chain down both edges, and gold dripping from the top
  rap(W, H, g, cx, cy) {
    let s = stickerBg(g, W, H, cy, "#1c1a16", "#050404")
      + `<defs><linearGradient id="${g}-au" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1b8"/><stop offset="0.5" stop-color="#d4a640"/><stop offset="1" stop-color="#8a6420"/></linearGradient></defs>`;
    const au = `url(#${g}-au)`;
    for (let R = 120; R < 420; R += 2.4) s += `<circle cx="${cx}" cy="${sf1(cy)}" r="${sf1(R)}" fill="none" stroke="#e8d9a8" stroke-opacity="${(Math.round(R / 2.4) % 9 === 0) ? 0.3 : 0.07}" stroke-width="0.5"/>`;
    s += `<path d="${stickerPolar(cx, cy, 200, () => 240)}" fill="none" stroke="#fff" stroke-opacity="0.12" stroke-width="18" stroke-dasharray="40 300"/>`;
    for (const x of [16, W - 16]) for (let y = -6; y < H; y += 15) {     // interlocking links, alternating flat and edge-on
      s += (Math.round((y + 6) / 15) % 2) ? `<rect x="${sf1(x - 2.2)}" y="${sf1(y)}" width="4.4" height="17" rx="2.2" fill="none" stroke="${au}" stroke-width="1.6"/>`
        : `<ellipse cx="${x}" cy="${sf1(y + 8.5)}" rx="6.5" ry="9" fill="none" stroke="${au}" stroke-width="1.6"/>`; }
    const r = stickerRand(53);
    let d = "M0 0";
    for (let x = 0; x <= W; x += 22) { const L = 10 + r() * 46; d += `L${x} 6Q${x + 4} ${sf1(6 + L * 0.6)} ${x + 5} ${sf1(6 + L)}A4 4 0 0 0 ${x + 13} ${sf1(6 + L)}Q${x + 14} ${sf1(6 + L * 0.6)} ${x + 18} 6L${x + 22} 6`; }
    s += `<path d="${d}L${W} 0Z" fill="${au}" fill-opacity="0.9"/>`;
    return s;
  },
  // EDM — a synthwave sun behind the code, a laser grid running to the horizon, an equalizer and two waveforms, on night
  edm(W, H, g, cx, cy) {
    let s = `<defs><linearGradient id="${g}-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#140437"/><stop offset="1" stop-color="#04020f"/></linearGradient>`
      + `<linearGradient id="${g}-sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd23f"/><stop offset="1" stop-color="#ff2e9a"/></linearGradient></defs>`
      + `<rect width="${W}" height="${H}" fill="url(#${g}-bg)"/>`;
    for (let i = 0; i < 14; i++) s += `<path d="M${sf1(cx - 160)} ${sf1(cy - 40 + i * 10)}h320" stroke="url(#${g}-sun)" stroke-opacity="${0.15 + i * 0.03}" stroke-width="${1 + i * 0.25}"/>`;
    const hz = cy + 70;
    for (let i = -18; i <= 18; i++) s += `<path d="M${sf1(cx + i * 6)} ${sf1(hz)}L${sf1(cx + i * 60)} ${H}" stroke="#2ef2ff" stroke-opacity="0.45" stroke-width="0.6"/>`;
    for (let k = 1; k < 14; k++) { const y = hz + Math.pow(k / 13, 2) * (H - hz); s += `<path d="M0 ${sf1(y)}H${W}" stroke="#2ef2ff" stroke-opacity="${sf1(0.15 + k * 0.03)}" stroke-width="0.6"/>`; }
    const r = stickerRand(61);
    for (let i = 0; i < 28; i++) { const h = 8 + r() * 42, x = 6 + i * (W - 12) / 28; s += `<rect x="${sf1(x)}" y="${sf1(92 - h)}" width="${sf1((W - 12) / 28 - 3)}" height="${sf1(h)}" fill="#ff2e9a" fill-opacity="${sf1(0.25 + h / 120)}"/>`; }
    for (const [amp, col, ph] of [[16, "#2ef2ff", 0], [11, "#ff2e9a", 1.7]]) {
      let d = ""; for (let x = 0; x <= W; x += 3) d += (x ? "L" : "M") + x + " " + sf1(hz - 18 + amp * Math.sin(x / 13 + ph) * Math.sin(x / 61));
      s += `<path d="${d}" fill="none" stroke="${col}" stroke-width="1.1" stroke-opacity="0.85"/>`;
    }
    return s;
  },
  // CLASSICAL — staves curving round the code like a sounding bowl, notes on them, violin scrolls in the corners, plum and gold
  classical(W, H, g, cx, cy) {
    let s = stickerBg(g, W, H, cy, "#3a1838", "#0b050c");
    const au = "#ecc76d";
    for (const [R0, arc0, arc1] of [[132, -3.6, 0.45], [178, -3.5, 0.35], [224, -3.4, 0.25], [270, -3.3, 0.15]]) {
      for (let l = 0; l < 5; l++) { const R = R0 + l * 4; s += `<path d="M${sp(cx + R * Math.cos(arc0), cy + R * Math.sin(arc0))}A${R} ${R} 0 ${arc1 - arc0 > Math.PI ? 1 : 0} 1 ${sp(cx + R * Math.cos(arc1), cy + R * Math.sin(arc1))}" fill="none" stroke="${au}" stroke-opacity="0.8" stroke-width="0.6"/>`; }
      const r = stickerRand(R0);
      for (let k = 0; k < 16; k++) { const a = arc0 + (k + 0.5) * (arc1 - arc0) / 16, R = R0 + Math.round(r() * 8) * 2, x = cx + R * Math.cos(a), y = cy + R * Math.sin(a);
        s += `<ellipse cx="${sf1(x)}" cy="${sf1(y)}" rx="2.6" ry="1.9" transform="rotate(-25 ${sf1(x)} ${sf1(y)})" fill="${au}"/><path d="M${sp(x + 2.3, y)}l${sf1(-9 * Math.cos(a))} ${sf1(-9 * Math.sin(a))}" stroke="${au}" stroke-width="0.7"/>`; }
    }
    for (const [x, y, sx] of [[26, H - 150, 1], [W - 26, H - 150, -1]]) {   // violin scrolls: a log spiral with its pegbox line
      let d = ""; for (let t = 0; t < 4.6 * Math.PI; t += 0.1) { const R = 2 + 1.25 * Math.exp(0.21 * t); d += (t ? "L" : "M") + sp(x + sx * R * Math.cos(t), y + R * Math.sin(t)); }
      s += `<path d="${d}" fill="none" stroke="${au}" stroke-opacity="0.7" stroke-width="0.9"/><path d="M${sp(x + sx * 30, y)}C${sp(x + sx * 34, y + 60)} ${sp(x + sx * 18, y + 110)} ${sp(x + sx * 22, H)}" fill="none" stroke="${au}" stroke-opacity="0.55" stroke-width="0.8"/>`;
    }
    for (let k = 0; k < 3; k++) s += `<circle cx="${cx}" cy="${sf1(cy)}" r="${120 + k * 2.5}" fill="none" stroke="${au}" stroke-opacity="${0.7 - k * 0.2}" stroke-width="0.5"/>`;
    return s;
  },
  // JAZZ — a spotlight from above, smoke strands drifting through it, piano keys down both edges, brass on midnight blue
  jazz(W, H, g, cx, cy) {
    let s = `<defs><linearGradient id="${g}-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1d3a"/><stop offset="1" stop-color="#030812"/></linearGradient>`
      + `<radialGradient id="${g}-sp" cx="0.5" cy="0" r="1"><stop offset="0" stop-color="#ffe9b0" stop-opacity="0.35"/><stop offset="0.7" stop-color="#ffe9b0" stop-opacity="0"/></radialGradient></defs>`
      + `<rect width="${W}" height="${H}" fill="url(#${g}-bg)"/><path d="M${sf1(cx - 30)} 0L${sf1(cx - 190)} ${H}H${sf1(cx + 190)}L${sf1(cx + 30)} 0Z" fill="url(#${g}-sp)"/>`;
    for (let k = 0; k < 18; k++) { let d = ""; const y0 = 40 + k * (H - 40) / 18;
      for (let x = -4; x <= W + 4; x += 4) d += (x > -4 ? "L" : "M") + x + " " + sf1(y0 + 12 * Math.sin(x / 37 + k * 0.7) + 7 * Math.sin(x / 13 - k));
      s += `<path d="${d}" fill="none" stroke="#b9d3ff" stroke-opacity="${k % 3 ? 0.1 : 0.22}" stroke-width="0.6"/>`; }
    for (const x0 of [0, W - 22]) for (let i = 0; i * 14 < H; i++) {
      s += `<rect x="${x0}" y="${i * 14}" width="22" height="14" fill="#f4ecd8" fill-opacity="0.85" stroke="#0b1d3a" stroke-width="0.8"/>`;
      if (i % 7 !== 2 && i % 7 !== 6) s += `<rect x="${x0 ? x0 : 9}" y="${i * 14 + 9}" width="13" height="9" fill="#0b0b0b"/>`; }
    for (let k = 0; k < 3; k++) s += `<circle cx="${cx}" cy="${sf1(cy)}" r="${122 + k * 4}" fill="none" stroke="#e2b65a" stroke-opacity="${0.75 - k * 0.2}" stroke-width="${k ? 0.5 : 1.1}"/>`;
    return s;
  },
  // REGGAE — rays of a rising sun and arcs of red, gold and green laid in fine lines, on deep green
  reggae(W, H, g, cx, cy) {
    let s = stickerBg(g, W, H, cy, "#0c3a1c", "#031008");
    for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2; s += `<path d="M${sp(cx + 120 * Math.cos(a), cy + 120 * Math.sin(a))}L${sp(cx + 460 * Math.cos(a), cy + 460 * Math.sin(a))}" stroke="#f5c518" stroke-opacity="${i % 2 ? 0.12 : 0.3}" stroke-width="${i % 2 ? 0.5 : 1}"/>`; }
    [["#e03a3a", 128], ["#f5c518", 164], ["#1fa34a", 200]].forEach(([c, R]) => {
      for (let l = 0; l < 9; l++) s += `<circle cx="${cx}" cy="${sf1(cy)}" r="${R + l * 3.6}" fill="none" stroke="${c}" stroke-opacity="${0.95 - l * 0.06}" stroke-width="2"/>`; });
    for (let x = -H; x < W + H; x += 18) for (const [c, o] of [["#e03a3a", 0], ["#f5c518", 6], ["#1fa34a", 12]])     // a tricolour weave behind it all
      s += `<path d="M${x + o} 0L${x + o + H * 0.35} ${H}" stroke="${c}" stroke-opacity="0.13" stroke-width="2.5"/>`;
    return s;
  },
  // COUNTRY — a rope frame, sheriff's stars, and wood grain under it all, on saddle leather
  country(W, H, g, cx, cy) {
    let s = stickerBg(g, W, H, cy, "#5a3216", "#1a0c04");
    for (let k = 0; k < 30; k++) { let d = ""; const y0 = k * H / 29;
      for (let x = -4; x <= W + 4; x += 4) d += (x > -4 ? "L" : "M") + x + " " + sf1(y0 + 5 * Math.sin(x / 29 + k) + 3 * Math.sin(x / 9 + k * 2.1));
      s += `<path d="${d}" fill="none" stroke="#e8c79a" stroke-opacity="0.12" stroke-width="0.6"/>`; }
    const rope = (x1, y1, x2, y2) => { const L = Math.hypot(x2 - x1, y2 - y1), n = Math.floor(L / 7), ux = (x2 - x1) / L, uy = (y2 - y1) / L; let out = "";
      for (let i = 0; i < n; i++) { const x = x1 + ux * i * 7, y = y1 + uy * i * 7; out += `<ellipse cx="${sf1(x)}" cy="${sf1(y)}" rx="5" ry="2.6" transform="rotate(${sf1(Math.atan2(uy, ux) * 180 / Math.PI + 55)} ${sf1(x)} ${sf1(y)})" fill="#d9b382" stroke="#6b4422" stroke-width="0.6"/>`; }
      return out; };
    s += rope(22, 22, W - 22, 22) + rope(22, 22, 22, H - 22) + rope(W - 22, 22, W - 22, H - 22);
    const r = stickerRand(71);
    for (let i = 0; i < 10; i++) { const x = 40 + r() * (W - 80), y = 40 + r() * (H - 80); if (Math.hypot(x - cx, y - cy) < 135) continue;
      s += `<path d="${stickerStar(x, y, 11, 5, 5)}" fill="#e8c46a" fill-opacity="0.85" stroke="#6b4422" stroke-width="0.6"/><circle cx="${sf1(x)}" cy="${sf1(y)}" r="2" fill="#6b4422"/>`; }
    for (let k = 0; k < 3; k++) s += `<circle cx="${cx}" cy="${sf1(cy)}" r="${122 + k * 4}" fill="none" stroke="#e8c46a" stroke-opacity="${0.7 - k * 0.2}" stroke-width="${k ? 0.5 : 1.2}" stroke-dasharray="${k === 1 ? "3 3" : "none"}"/>`;
    return s;
  },
  // LATIN — a papel picado banner strung across the top, floral rosettes in fine lines, and sun rays, on warm red
  latin(W, H, g, cx, cy) {
    let s = stickerBg(g, W, H, cy, "#6b1412", "#1a0302");
    for (let i = 0; i < 56; i++) { const a = (i / 56) * Math.PI * 2; s += `<path d="M${sp(cx + 122 * Math.cos(a), cy + 122 * Math.sin(a))}L${sp(cx + 440 * Math.cos(a), cy + 440 * Math.sin(a))}" stroke="#ffb347" stroke-opacity="${i % 2 ? 0.1 : 0.24}" stroke-width="0.7"/>`; }
    const cols = ["#ff4f8b", "#ffb347", "#2ed3c6", "#ffe066", "#9b7bff"];
    // papel picado: flags strung down both edges (a banner across the top ran through the header), each with cut stars
    for (const sx of [0, 1]) {
      const x0 = sx ? W - 30 : 4;
      s += `<path d="M${x0 + 13} 150V${H}" stroke="#f4e6d0" stroke-opacity="0.7" stroke-width="0.8"/>`;    // (below the headline)
      for (let i = 0; 154 + i * 46 < H - 40; i++) {
        const y = 154 + i * 46, c = cols[(i + sx * 2) % 5];
        s += `<path d="M${x0} ${y}h26v32l-4.3 5-4.3-5-4.3 5-4.3-5-4.3 5-4.3-5z" fill="${c}" fill-opacity="0.92"/>`
          + `<path d="${stickerStar(x0 + 13, y + 11, 4.5, 1.8, 6)}" fill="#1a0302"/><path d="${stickerStar(x0 + 13, y + 24, 3.2, 1.3, 6)}" fill="#1a0302"/>`;
      }
    }
    const r = stickerRand(83);
    for (let i = 0; i < 9; i++) { const x = r() * W, y = 90 + r() * (H - 90); if (Math.hypot(x - cx, y - cy) < 135) continue;
      s += `<path d="${stickerPolar(x, y, 120, (t) => 8 + 6 * Math.abs(Math.sin(4 * t)))}" fill="none" stroke="${cols[i % 5]}" stroke-width="0.8" stroke-opacity="0.85"/><circle cx="${sf1(x)}" cy="${sf1(y)}" r="2.4" fill="${cols[(i + 2) % 5]}"/>`; }
    return s;
  },
  // K-POP — lightstick glows (soft orbs in a pastel sea), outlined hearts and sparkles, on twilight lavender
  kpop(W, H, g, cx, cy) {
    let s = `<defs><linearGradient id="${g}-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a1656"/><stop offset="1" stop-color="#0a0820"/></linearGradient>`;
    const cols = ["#ff9ad5", "#9ad9ff", "#c9a2ff", "#ffe08a"];
    cols.forEach((c, i) => { s += `<radialGradient id="${g}-o${i}"><stop offset="0" stop-color="${c}" stop-opacity="0.75"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`; });
    s += `</defs><rect width="${W}" height="${H}" fill="url(#${g}-bg)"/>`;
    const r = stickerRand(97);
    for (let i = 0; i < 60; i++) { const x = r() * W, y = r() * H, R = 5 + r() * 16; s += `<circle cx="${sf1(x)}" cy="${sf1(y)}" r="${sf1(R)}" fill="url(#${g}-o${i % 4})"/>`; }
    for (let i = 0; i < 14; i++) { const x = r() * W, y = r() * H; if (Math.hypot(x - cx, y - cy) < 130) continue; s += `<path d="${stickerHeart(x, y, 7 + r() * 7)}" fill="none" stroke="${cols[i % 4]}" stroke-width="1"/>`; }
    for (let i = 0; i < 14; i++) { const x = r() * W, y = r() * H; if (Math.hypot(x - cx, y - cy) < 125) continue; s += `<path d="${stickerStar(x, y, 6 + r() * 5, 1.2, 4)}" fill="#fff" fill-opacity="0.9"/>`; }
    for (let k = 0; k < 4; k++) s += `<circle cx="${cx}" cy="${sf1(cy)}" r="${122 + k * 5}" fill="none" stroke="${cols[k]}" stroke-opacity="0.6" stroke-width="0.8"/>`;
    return s;
  },
});
const STICKER_DESIGNS = [
  { id: "guilloche", art: "guilloche", band: "#021f1a", accent: "#f2d27e", sub: "#d5ece3", frame: "#f2d27e" },
  { id: "deco", art: "deco", band: "#06170f", accent: "#e2b65a", sub: "#e8dcc0", frame: "#e2b65a" },
  { id: "rose", art: "rose", band: "#011713", accent: "#f2d27e", sub: "#d0e9df", frame: "#f2d27e" },
  { id: "gold", art: "gold", band: "#060a1c", accent: "#ffd77a", sub: "#e3e0d2", frame: "#e9c46a" },
  { id: "pop", art: "pop", band: "#16031c", accent: "#ff9be4", sub: "#f6dcef", frame: "#ff9be4" },
  { id: "rock", art: "rock", band: "#120303", accent: "#ffd36b", sub: "#eadcd6", frame: "#e8e2dc" },
  { id: "punk", art: "punk", band: "#0b0b0c", accent: "#b6ff00", sub: "#f0f0f0", frame: "#ff2e88" },
  { id: "metal", art: "metal", band: "#05060a", accent: "#d8dde5", sub: "#c9ced8", frame: "#d8dde5" },
  { id: "rap", art: "rap", band: "#050404", accent: "#e9c46a", sub: "#eee3c4", frame: "#d4a640" },
  { id: "edm", art: "edm", band: "#04020f", accent: "#2ef2ff", sub: "#d9d3ff", frame: "#ff2e9a" },
  { id: "classical", art: "classical", band: "#0b050c", accent: "#ecc76d", sub: "#eadfe8", frame: "#ecc76d" },
  { id: "jazz", art: "jazz", band: "#030812", accent: "#e2b65a", sub: "#d6e2f5", frame: "#e2b65a" },
  { id: "reggae", art: "reggae", band: "#031008", accent: "#f5c518", sub: "#dff1e3", frame: "#1fa34a" },
  { id: "country", art: "country", band: "#1a0c04", accent: "#e8c46a", sub: "#f1e0c8", frame: "#d9b382" },
  { id: "latin", art: "latin", band: "#1a0302", accent: "#ffb347", sub: "#f6e2d6", frame: "#ff4f8b" },
  { id: "kpop", art: "kpop", band: "#0a0820", accent: "#ff9ad5", sub: "#ece4ff", frame: "#c9a2ff" },
  { id: "plain", band: "#f4fbf8", accent: "#004438", sub: "#2d5f53", ink: "#004438" }];
function inviteStickerSvg(o) {
  const ds = STICKER_DESIGNS.find((x) => x.id === o.design) || STICKER_DESIGNS[STICKER_DESIGNS.length - 1];
  const e = exEsc, W = STICKER_W, m = o.qr || [], n = m.length, quiet = 3, art = !!ds.art, g = "ndcard-" + ds.id;
  const ink = art ? "#fff" : ds.ink, mono = ` font-family="ui-monospace,Menlo,Consolas,monospace"`;
  // the text, fitted (see THE CARD SPEAKS 17 LANGUAGES above)
  const ms = o.measure || null;
  const tx = art ? 77 : 86, ty = art ? 64 : 76, tag = stickerFit(o.tagline, W - tx - 22, art ? 11.5 : 12.5, 8, false, ms), head = stickerFit(o.headline, W - 48, art ? 25 : 22, 15, true, ms);
  const how = stickerWrap(o.how, W - 52, 13, false, ms).slice(0, 4), id = stickerFit(o.idLabel, W - 100, 16, 11, true, ms);
  const hy = (art ? 122 : 114) + (tag.lines.length - 1) * 10, hl = head.size * 1.15;
  const box = art ? 200 : 228, mod = n ? Math.max(1, Math.floor(box / (n + 2 * quiet))) : 0, q = mod * (n + 2 * quiet), qx = Math.round((W - q) / 2);
  const qy = Math.round(hy + (head.lines.length - 1) * hl + (art ? 30 : 22)), pad = art ? 10 : 0, artH = qy + q + 30;
  const y0 = qy + q + pad + (art ? 32 : 26), lh = 17, yId = y0 + how.length * lh + (art ? 20 : 12);
  // THE PRINTED LINK, in lines that fit (monospace 9.5 px is ~5.7 px a character: ~50 on the card): the address part, then
  // the #fragment; an address part too long for one line (INVITE & EARN's long form posts.nadochain.com/r/<50-hex address>,
  // printed until the next reroll by a card whose number has not arrived) breaks
  // after its last "/" — the site on one line, the address on the next (tests/test_every_line_of_the_invite_card_fits…)
  const link = String(o.link || ""), cut = link.indexOf("#"), l1 = cut > 0 ? link.slice(0, cut) : link, l2 = cut > 0 ? link.slice(cut) : "";
  const sl = l1.length * 5.75 > W - 24 ? l1.lastIndexOf("/") + 1 : 0;
  const lines = (sl > 0 ? [l1.slice(0, sl), l1.slice(sl)] : [l1]).concat(l2 ? [l2] : []);
  const yL = yId + (art ? 34 : 26), H = yL + 13 * (lines.length - 1) + 18;
  const t = (x, y, size, fill, weight, s, extra = "") => `<text x="${x}" y="${sf1(y)}" text-anchor="middle"${STICKER_RTL.test(s) ? ' direction="rtl"' : ""} font-size="${size}" fill="${fill}"${weight ? ` font-weight="${weight}"` : ""}${extra}>${e(stickerBidi(s))}</text>`;
  const shade = art ? ` filter="url(#${g}-sh)"` : "", idW = Math.min(W - 40, stickerPx(o.idLabel, id.size, true, ms) + 36);
  let out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui,-apple-system,Segoe UI,Roboto,'Noto Sans',sans-serif">`
    + (art ? `<rect x="0" y="0" width="${W}" height="${H}" rx="22" fill="${ds.band}"/>`
      : `<rect x="2" y="2" width="${W - 4}" height="${H - 4}" rx="22" fill="${ds.band}" stroke="${ds.ink}" stroke-width="3"/>`);
  if (art) {
    out += `<defs><clipPath id="${g}-c"><rect x="0" y="0" width="${W}" height="${H}" rx="22"/></clipPath><clipPath id="${g}-ac"><rect x="0" y="0" width="${W}" height="${artH}"/></clipPath>`
      + `<linearGradient id="${g}-f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.35"/><stop offset="0.2" stop-color="#000" stop-opacity="0"/>`
      + `<stop offset="0.62" stop-color="${ds.band}" stop-opacity="0"/><stop offset="0.97" stop-color="${ds.band}" stop-opacity="1"/></linearGradient>`
      + `<filter id="${g}-sh" x="-20%" y="-40%" width="140%" height="180%"><feDropShadow dx="0" dy="1.5" stdDeviation="2.2" flood-color="#000" flood-opacity="0.7"/></filter>`
      + `<filter id="${g}-qs" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="4" stdDeviation="7" flood-color="#000" flood-opacity="0.45"/></filter>`
      + `<path id="${g}-mt" d="M22 9H${W - 22}A13 13 0 0 1 ${W - 9} 22V${H - 22}A13 13 0 0 1 ${W - 22} ${H - 9}H22A13 13 0 0 1 9 ${H - 22}V22A13 13 0 0 1 22 9Z"/></defs>`
      + `<g clip-path="url(#${g}-c)"><g data-art="${ds.id}" clip-path="url(#${g}-ac)">${STICKER_ART[ds.art](W, artH, g + "-art", W / 2, qy + q / 2)}</g>`
      + `<rect x="0" y="0" width="${W}" height="${artH + 1}" fill="url(#${g}-f)"/></g>`
      // the engraved frame: a fine double rule, and between them the microprint a banknote carries
      + `<rect x="6" y="6" width="${W - 12}" height="${H - 12}" rx="17" fill="none" stroke="${ds.frame}" stroke-opacity="0.8" stroke-width="0.9"/>`
      + `<rect x="12" y="12" width="${W - 24}" height="${H - 24}" rx="12" fill="none" stroke="${ds.frame}" stroke-opacity="0.45" stroke-width="0.5"/>`
      + `<text font-size="3.6" fill="${ds.frame}" fill-opacity="0.75" letter-spacing="0.4"><textPath href="#${g}-mt">${"NADO · ".repeat(110)}</textPath></text>`
      + `<circle cx="42" cy="42" r="26" fill="#fff" fill-opacity="0.95" filter="url(#${g}-qs)"/><circle cx="42" cy="42" r="23.5" fill="none" stroke="${ds.accent}" stroke-width="1"/>`
      + `<g transform="translate(20 20) scale(0.23)">${o.logo || ""}</g>`
      + `<text x="76" y="48" font-size="27" font-weight="800" fill="#fff" letter-spacing="1.5"${shade}>NADO</text>`;
  } else {
    out += `<g transform="translate(22 18) scale(0.29)">${o.logo || ""}</g>`
      + `<text x="86" y="52" font-size="30" font-weight="800" fill="${ink}" letter-spacing="1">NADO</text>`;
  }
  // (a right-to-left tagline still begins beside the logo: anchored at its END, which in rtl is its left edge)
  out += tag.lines.map((s, i) => `<text x="${tx}" y="${ty + i * 10}"${STICKER_RTL.test(s) ? ' direction="rtl" text-anchor="end"' : ""} font-size="${tag.size}" fill="${art ? "#fff" : ds.sub}"${shade}>${e(stickerBidi(s))}</text>`).join("")
    + head.lines.map((s, i) => t(W / 2, hy + i * hl, head.size, ink, 800, s, shade)).join("");
  if (art) out += `<rect x="${qx - pad}" y="${qy - pad}" width="${q + 2 * pad}" height="${q + 2 * pad}" rx="16" fill="#fff" filter="url(#${g}-qs)"/>`
    + `<rect x="${qx - pad + 3}" y="${qy - pad + 3}" width="${q + 2 * pad - 6}" height="${q + 2 * pad - 6}" rx="13" fill="none" stroke="${ds.accent}" stroke-width="2"/>`;
  else out += `<rect x="${qx}" y="${qy}" width="${q}" height="${q}" rx="6" fill="#fff"/>`;
  out += `<path d="${stickerQrPath(m, qx, qy, mod, quiet)}" fill="#000" shape-rendering="crispEdges"/>`
    + how.map((s, i) => t(W / 2, y0 + i * lh, 13, ds.sub, 0, s)).join("")
    + (art ? `<rect x="${sf1((W - idW) / 2)}" y="${yId - 19}" width="${sf1(idW)}" height="28" rx="14" fill="${ds.accent}"/>` + t(W / 2, yId, id.size, ds.band, 800, id.lines[0])
      : t(W / 2, yId, Math.min(17, id.size + 1), ds.ink, 700, id.lines[0]))
    + lines.map((ln, i) => t(W / 2, yL + 13 * i, 9.5, art ? ds.sub : "#47685e", 0, ln, mono)).join("")
    + `</svg>`;
  return out;
}

// the logo's own drawing, without its <svg> wrapper (nested in the sticker's), its colour variables resolved — fetched from
// /static: relative to the wallet's page (/wallet) it was a 404 and the printed card had no logo. Fetched once.
let _stickerLogo = null;
function stickerLogo() {
  if (!_stickerLogo) _stickerLogo = (async () => {
    try {
      const r = await fetch("/static/logo.svg", { cache: "force-cache" });
      if (!r.ok) return "";
      const txt = await r.text(), a0 = txt.indexOf(">", txt.indexOf("<svg")) + 1, a1 = txt.lastIndexOf("</svg>");
      return a0 > 0 && a1 > a0 ? txt.slice(a0, a1).replace(/var\(--logo-\d, (#[0-9a-fA-F]{3,6})\)/g, "$1") : "";
    } catch (e) { return ""; }
  })();
  return _stickerLogo;
}
// the card's text measured as it will draw (see stickerPx): a canvas in the card's own font stack
function stickerMeasure() {
  try {
    const cx = document.createElement("canvas").getContext("2d");
    if (cx) return (s, size, bold) => { cx.font = `${bold ? 800 : 400} ${size}px system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans",sans-serif`; return cx.measureText(s).width; };
  } catch (e) {}
  return null;
}
// THE PRINT PAGE for a sticker (operator 2026-11-30: "i asked you to do printable referrals"): pick a design, print, or
// download the SVG. `w` is a window the caller opened INSIDE the click (opened after an await it can be blocked); `base` is
// what inviteStickerSvg draws (qr, logo, link and the four texts).
// THE PRINT PAGE: pick a design — or MIXED, a different one on each card — and print an A4 SHEET of six by default, or one
// card (operator 2026-12-08: "let users pick which design they want to print out and make a default a4 sheet (include
// mixed option)"). A card prints 63 mm wide (its QR about 39 mm: easily scanned); six fit an A4 page in two rows of three.
// `w` is a window the caller opened INSIDE the click (opened after an await it can be blocked); `base` is what
// inviteStickerSvg draws (qr, logo, link and the four texts).
const STICKER_SHEET = 6;
function stickerMix(n) {                        // MIXED: n designs spread across every art design, never the plain one twice
  const art = STICKER_DESIGNS.filter((d) => d.art).map((d) => d.id), step = art.length / n;
  return Array.from({ length: n }, (_, i) => art[Math.floor(i * step) % art.length]);
}
function printSticker(w, base, fname) {
  const designs = STICKER_DESIGNS;
  const measure = stickerMeasure();
  // each card its own gradient / filter ids (`ndcard-<design>-<n>`), so cards of one sheet never borrow each other's
  const card = (id, n = 0) => inviteStickerSvg(Object.assign({}, base, { design: id, measure })).replace(/ndcard-/g, "nd" + n + "-");
  let pick = earnDesign(), layout = "sheet";
  try { const v = localStorage.getItem("nado_print_layout"); if (v === "one" || v === "sheet") layout = v; } catch (e) {}
  if (!w) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([card(pick)], { type: "image/svg+xml" })); a.download = fname; a.click(); return; }
  const doc = w.document;
  doc.title = base.idLabel;
  doc.body.style.cssText = "margin:0;display:flex;flex-direction:column;align-items:center;gap:18px;padding:24px 16px;font-family:system-ui,sans-serif;background:#f3f5f4;color:#0d2a22";
  const st = doc.createElement("style");
  st.textContent = "@page{size:A4 portrait;margin:8mm}"
    + "@media print{.noprint{display:none!important}body{background:#fff!important;padding:0!important}.sheet{box-shadow:none!important;padding:0!important;width:auto!important}}"
    + ".dsrow{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;max-width:760px}"
    + ".ds{border:3px solid transparent;border-radius:14px;padding:3px;background:#fff;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:4px;font:600 12px system-ui,sans-serif;color:#0d2a22}"
    + ".ds[aria-pressed=true]{border-color:#004438}.ds svg{width:72px;height:auto;display:block}.ds .mix{display:flex;width:72px;height:113px;align-items:center;justify-content:center}"
    + ".ds .mix svg{width:34px;margin:0 -9px;box-shadow:0 2px 6px rgba(0,0,0,.3);border-radius:4px}"
    + ".seg{display:inline-flex;border:2px solid #004438;border-radius:12px;overflow:hidden}.seg button{font:600 14px system-ui,sans-serif;padding:8px 18px;border:0;background:#fff;color:#004438;cursor:pointer}"
    + ".seg button[aria-pressed=true]{background:#004438;color:#fff}"
    + ".cardbox svg{width:min(92vw,420px);height:auto;display:block;filter:drop-shadow(0 6px 18px rgba(0,0,0,.18))}"
    + ".sheet{width:min(94vw,194mm);background:#fff;padding:6mm;box-shadow:0 6px 24px rgba(0,0,0,.15);display:grid;grid-template-columns:repeat(3,1fr);gap:2.5mm;box-sizing:border-box}"
    + ".sheet svg{width:100%;height:auto;display:block}@media print{.sheet svg{width:63mm}}";
  doc.head.appendChild(st);
  const mk = (tag, cls, txt) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const seg = mk("div", "seg noprint");
  const segs = { sheet: i18("invite.printSheet", "A4 sheet (6)"), one: i18("invite.printOne", "One card") };
  for (const [k, label] of Object.entries(segs)) { const b = mk("button", "", label); b.dataset.layout = k; b.onclick = () => { layout = k; try { localStorage.setItem("nado_print_layout", k); } catch (e) {} draw(); }; seg.appendChild(b); }
  const head = mk("div", "noprint", i18("invite.design", "Choose a design")); head.style.cssText = "font:700 15px system-ui,sans-serif";
  const row = mk("div", "dsrow noprint"), box = mk("div", ""), bar = mk("div", "noprint");
  const pr = mk("button", "", i18("invite.printNow", "Print")); pr.onclick = () => w.print();
  const dl = mk("a", "", i18("invite.download", "Download SVG")); dl.download = fname;
  // (styled buttons — the browser's default grey button beside a bare link looked unfinished)
  pr.style.cssText = "font:600 15px system-ui,sans-serif;padding:10px 26px;border-radius:12px;border:0;background:#004438;color:#fff;cursor:pointer";
  dl.style.cssText = "font:600 15px system-ui,sans-serif;padding:9px 22px;border-radius:12px;border:2px solid #004438;color:#004438;text-decoration:none;margin-left:12px;display:inline-block";
  bar.append(pr, dl);
  const names = { mixed: i18("invite.dsMixed", "Mixed"), guilloche: i18("invite.dsGuilloche", "Guilloché"), deco: i18("invite.dsDeco", "Art Deco"),
    rose: i18("invite.dsRose", "Rose window"), gold: i18("invite.dsGold", "Liquid gold"), pop: i18("invite.dsPop", "Pop"), rock: i18("invite.dsRock", "Rock"),
    punk: i18("invite.dsPunk", "Punk"), metal: i18("invite.dsMetal", "Metal"), rap: i18("invite.dsRap", "Rap"), edm: i18("invite.dsEdm", "EDM"),
    classical: i18("invite.dsClassical", "Classical"), jazz: i18("invite.dsJazz", "Jazz"), reggae: i18("invite.dsReggae", "Reggae"),
    country: i18("invite.dsCountry", "Country"), latin: i18("invite.dsLatin", "Latin"), kpop: i18("invite.dsKpop", "K-pop"), plain: i18("invite.dsPlain", "Plain (saves ink)") };
  const draw = () => {
    const ids = pick === "mixed" ? stickerMix(layout === "sheet" ? STICKER_SHEET : 1) : Array(layout === "sheet" ? STICKER_SHEET : 1).fill(pick);
    box.className = layout === "sheet" ? "sheet" : "cardbox";
    box.innerHTML = ids.map((id, n) => card(id, n)).join("");
    if (dl.href) URL.revokeObjectURL(dl.href);
    dl.href = URL.createObjectURL(new Blob([card(ids[0])], { type: "image/svg+xml" }));
    for (const b of row.children) b.setAttribute("aria-pressed", String(b.dataset.ds === pick));
    for (const b of seg.children) b.setAttribute("aria-pressed", String(b.dataset.layout === layout));
  };
  const choose = (id) => { pick = id; if (id !== "mixed") { try { localStorage.setItem("nado_invite_design", id); } catch (e) {} } draw(); };
  const mixBtn = mk("button", "ds"); mixBtn.dataset.ds = "mixed"; mixBtn.title = names.mixed;
  mixBtn.innerHTML = `<span class="mix">${stickerMix(3).map((id, n) => card(id, "m" + n)).join("")}</span><span>${exEsc(names.mixed)}</span>`;
  mixBtn.onclick = () => choose("mixed");
  row.appendChild(mixBtn);
  for (const x of designs) {
    const b = mk("button", "ds"); b.dataset.ds = x.id; b.title = names[x.id] || x.id;
    b.innerHTML = card(x.id, "t") + `<span>${exEsc(names[x.id] || x.id)}</span>`;
    b.onclick = () => choose(x.id);
    row.appendChild(b);
  }
  doc.body.append(seg, head, row, box, bar);
  draw();
}
/* ==== end FUNDED INVITE LINKS + REFERRALS ==== */

/* ==== INVITE & EARN (doc/referrals.md "Invite & earn") ====
 * Operator 2026-12-07: "when a user clicks the link, it should go back to the node and the node knows that someone
 * clicked.. since they have to vouch their real device, this cannot be scammed" · "maybe they should be unified" (with the
 * referrals). So the invite card carries ONE link — nadochain.com/r/<your number>, nothing else: your open gift is found by
 * your address (inviteFromRef) — that counts the click and lands the reader here with ?ref=<you>; the wallet names you as their referrer
 * when they register (registerData), and the chain records it only for a fresh device's first registration. Each such
 * newcomer earns you ref_bonus from the faucet (scripts/posts_server.py) on top of the referral tree's share. */
const POSTS_BASE = "https://posts.nadochain.com";
// read at load: the wallet clears the URL's hash while it starts (its invite-link handling), long before the card shows
const EARN_LANDING = (() => { try { return location.hash === "#earn"; } catch (e) { return false; } })();
const EARN_SHARE = {                                // where the link can be sent straight from here
  Telegram: (l, t) => "https://t.me/share/url?url=" + encodeURIComponent(l) + "&text=" + encodeURIComponent(t),
  WhatsApp: (l, t) => "https://wa.me/?text=" + encodeURIComponent(t + " " + l),
  X: (l, t) => "https://x.com/intent/post?text=" + encodeURIComponent(t) + "&url=" + encodeURIComponent(l),
  Bluesky: (l, t) => "https://bsky.app/intent/compose?text=" + encodeURIComponent(t + " " + l),
  Reddit: (l, t) => "https://www.reddit.com/submit?url=" + encodeURIComponent(l) + "&title=" + encodeURIComponent(t),
};
let _earnInfo = null, _earnAt = 0, _earnBusy = false, _earnStats = null, _earnBoard = null, _earnBoardEver = null;
async function earnJSON(path) {
  const r = await fetch(POSTS_BASE + path, { cache: "no-store" });
  let j = null; try { j = await r.json(); } catch (e) {}
  return r.ok && j && j.result ? j : null;
}
// your link: nadochain.com/r/<your number> (posts.py Book.code), counted there, then the wallet with ?ref=<you>, where your
// open gift is found by your address (inviteFromRef). No number yet (an identity still registering, the payer
// unreachable): the long form, served until the next reroll — as is an older gift's #g= / #i= fragment.
function earnLink() {
  const me = state.wallet.address;
  let gift = "";
  try {
    const seeds = inviteSeedsLoad(me), list = _invList || {};
    for (const [id, inv] of Object.entries(list)) {
      const s = seeds[id];
      // a gift keyed by its owner and counter (s.k) needs nothing in the link; an older one carries its code or seed
      if (inv && inv.reusable && inv.status === "open" && s && inviteSeedOk(s.seed) && s.k == null) { gift = s.code ? "#g=" + s.code : "#i=" + seedToB64u(s.seed); break; }
    }
  } catch (e) {}
  const code = _earnStats && _earnStats.code;
  return (code && _earnInfo && _earnInfo.link_base ? _earnInfo.link_base + code : POSTS_BASE + "/r/" + me) + gift;
}
// MILESTONES over all-time newcomers (operator: "visually attractive, including leaderboards gamification and the best
// practices"): a lit badge per milestone reached, and the next one named with how far it is
const EARN_BADGES = [[1, "🤝", "earn.b1", "First friend"], [5, "🔗", "earn.b5", "Connector"], [10, "🎖️", "earn.b10", "Ambassador"],
  [25, "📣", "earn.b25", "Influencer"], [100, "🏆", "earn.b100", "Legend"]];
function earnRender() {
  const info = _earnInfo, me = state.wallet && state.wallet.address;
  show("earnBox", !!(info && me));
  if (!info || !me) return;
  const you = rawToNado(bnum(info.ref_bonus_raw)), them = rawToNado(bnum(info.welcome_raw || 0)), cap = Number(info.ref_bonus_weekly_cap) || 10;
  $("earnYou").textContent = "+" + you; $("earnThem").textContent = "+" + them;
  $("earnDeal").textContent = i18("earn.dealRef", "Every new person who registers a phone or computer through your link: +{r} NADO for you, +{w} NADO for them — no gift needed (up to {k} a week, from the faucet, into the “🪙 Playable” balance).",
    { r: you, w: them, k: cap });
  const link = earnLink();
  setAddrBox($("earnLink"), link, false);
  const text = i18("earn.shareText", "NADO — a coin you earn just by being here. Get the wallet:");
  // ONE TAP, WITH THE PICTURE (operator: "shouldnt "share your link" include the sticker preview? bare links dont look
  // great"): the device's share sheet gets your sticker as an image AND the link; where files cannot be shared, the link
  // alone; with no share sheet at all (desktop), copying is the one tap
  $("btnEarnShare").onclick = async () => {
    try {
      const png = await earnStickerPng();
      const file = png && new File([png], "nado-invite.png", { type: "image/png" });
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) return await navigator.share({ files: [file], text: text + " " + link });
      if (navigator.share) return await navigator.share({ text, url: link });
    } catch (e) { if (e && e.name === "AbortError") return; }
    if (navigator.clipboard) navigator.clipboard.writeText(link).then(() => toast(i18("earn.copied", "Link copied — paste it anywhere"), "info", 4000));
  };
  $("btnEarnPrint").onclick = async () => {
    const w = window.open("", "_blank");                     // inside the click, before any await (or it is blocked)
    printSticker(w, await earnStickerBase(), "nado-invite-" + state.wallet.address.slice(0, 8) + ".svg");
  };
  $("btnEarnSaveImg").onclick = async () => {
    const png = await earnStickerPng();
    if (!png) return;
    const a = document.createElement("a"); a.href = URL.createObjectURL(png); a.download = "nado-invite.png"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
  $("btnEarnDesign").onclick = () => {
    const ids = STICKER_DESIGNS.map((d) => d.id), i = ids.indexOf(earnDesign());
    try { localStorage.setItem("nado_invite_design", ids[(i + 1) % ids.length]); } catch (e) {}
    earnStickerShow().catch(() => {});
  };
  earnStickerShow().catch(() => {});
  const stk = $("earnSticker");
  if (stk) { stk.onclick = () => openFullView(stk.src, stk.alt); stk.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); stk.click(); } }; }
  $("earnShare").replaceChildren(...Object.entries(EARN_SHARE).map(([name, url]) => {
    const b = document.createElement("button"); b.className = "ghost"; b.textContent = name;
    b.onclick = () => window.open(url(link, text), "_blank", "noopener");
    return b;
  }));
  const st = _earnStats || {}, wk = Number(st.newcomers_week || 0), all = Number(st.newcomers || 0);
  $("earnClicks").textContent = String(st.clicks_week || 0);
  $("earnJoined").textContent = String(wk);
  // OVERALL BESIDE THE WEEK (operator 2026-12-10: "weekly stats are not enough there should be overall stats too"); a payer
  // that does not count them yet (no `clicks`) shows the week alone
  $("earnClicksAll").textContent = st.clicks != null ? i18("earn.overall", "{n} overall", { n: Number(st.clicks) }) : "";
  $("earnJoinedAll").textContent = st.clicks != null ? i18("earn.overall", "{n} overall", { n: all }) : "";
  const earned = document.createElement("small"); earned.textContent = " NADO";
  $("earnEarned").replaceChildren(document.createTextNode(rawToNado(bnum(st.earned_raw || 0))), earned);
  // the week's progress toward the cap, and when it starts over
  $("earnWeekLine").textContent = i18("earn.weekLine", "{n} / {k} paid this week", { n: Math.min(wk, cap), k: cap });
  $("earnFill").style.width = Math.min(100, Math.round(100 * wk / cap)) + "%";
  const ends = Number((_earnBoard && _earnBoard.ends) || 0), left = ends - Date.now() / 1000;
  let when = "";
  try {
    const rtf = new Intl.RelativeTimeFormat(document.documentElement.lang || undefined, { numeric: "auto" });
    when = left >= 86400 ? rtf.format(Math.round(left / 86400), "day") : rtf.format(Math.max(1, Math.round(left / 3600)), "hour");
  } catch (e) {}
  $("earnResets").textContent = ends && when ? i18("earn.resets", "new week {t}", { t: when }) : "";
  $("earnBadges").replaceChildren(...EARN_BADGES.map(([n, ic, k, en]) => {
    const el = document.createElement("span"); el.className = "ie-badge" + (all >= n ? " got" : "");
    // THE NEXT ONE SHOWS HOW CLOSE IT IS: a ring around its icon, filled from the previous milestone to this one
    const nxt = EARN_BADGES.find(([m]) => all < m);
    if (nxt && nxt[0] === n) {
      const prev = (EARN_BADGES[EARN_BADGES.indexOf(nxt) - 1] || [0])[0];
      el.classList.add("next"); el.style.setProperty("--p", Math.round(100 * (all - prev) / Math.max(1, n - prev)) + "%");
    }
    el.title = i18("earn.badgeAt", "{n} {n|one:friend|other:friends}", { n });
    const i = document.createElement("span"); i.className = "ic"; i.textContent = ic;
    el.append(i, document.createTextNode(i18(k, en)));
    return el;
  }));
  const next = EARN_BADGES.find(([n]) => all < n);
  $("earnNext").textContent = next ? i18("earn.badgeNext", "{n} more {n|one:friend|other:friends} to “{b}”", { n: next[0] - all, b: i18(next[2], next[3]) }) : "";
  // the board, open: medals for the top three, your row marked, and your place shown even off the top ten. THIS WEEK (it
  // starts over each Thursday, 00:00 UTC — which read as "did you reset the leaderboard?") or ALL TIME, the choice kept
  let span = state.earnSpan;
  if (!span) { try { span = localStorage.getItem("nado_earn_span"); } catch (e) {} }
  if (span !== "all" || !_earnBoardEver) span = "week";
  const ever = span === "all";
  for (const [id, sp] of [["btnEarnSpanWeek", "week"], ["btnEarnSpanAll", "all"]]) {
    const btn = $(id);
    if (!btn) continue;
    btn.setAttribute("aria-pressed", String(sp === span));
    btn.onclick = () => { state.earnSpan = sp; state.earnBoardAll = false; try { localStorage.setItem("nado_earn_span", sp); } catch (e) {} earnRender(); };
  }
  show("earnSpan", !!_earnBoardEver);
  $("earnBoardTitle").textContent = ever ? i18("earn.boardAll", "All-time leaderboard") : i18("earn.board", "This week's leaderboard");
  const rows = ((ever ? _earnBoardEver : _earnBoard) || {}).rows || [];
  const rank = ever ? st.rank_all : st.rank;
  $("earnRank").textContent = rank ? i18("earn.rank", "you: #{r}", { r: rank }) : "";
  show("earnRank", !!rank);
  const medal = (i) => ["🥇", "🥈", "🥉"][i] || String(i + 1);
  const row = (r, i) => {
    const d = document.createElement("div"); d.className = "ex-row" + (r.address === me ? " mine" : "");
    const l = document.createElement("div"), m = document.createElement("span"); m.className = "ie-medal"; m.textContent = medal(i);
    l.append(m, document.createTextNode(" " + (r.address === me ? i18("earn.you", "you") : (r.address.slice(0, 8) + "…"))));
    const rt = document.createElement("div"); rt.className = "small faint";
    rt.textContent = i18("earn.rowRef", "{n} {n|one:newcomer|other:newcomers} · {c} {c|one:click|other:clicks}", { n: r.newcomers, c: r.clicks });
    d.append(l, rt);
    return d;
  };
  // THE TOP THREE AND YOU, the rest behind "Show all" (operator 2026-12-09, from a screenshot review: ten full-height rows
  // made the phone page several screens longer)
  const all10 = rows.slice(0, 10), mi = rows.findIndex((r) => r.address === me), wide = !!state.earnBoardAll;
  const shown = (wide ? all10 : all10.slice(0, 3)).map((r) => row(r, rows.indexOf(r)));
  if (mi >= (wide ? 10 : 3)) shown.push(row(rows[mi], mi));
  const more = $("btnEarnBoardAll");
  if (more) {
    more.textContent = wide ? i18("earn.showLess", "Show less") : i18("earn.showAll", "Show all ({n})", { n: all10.length });
    show("btnEarnBoardAll", all10.length > 3);
    more.onclick = () => { state.earnBoardAll = !wide; earnRender(); };
  }
  if (!shown.length) { const e = document.createElement("div"); e.className = "small faint"; e.textContent = ever ? i18("earn.boardEmptyAll", "Nobody yet — be first.") : i18("earn.boardEmpty", "Nobody yet this week — be first."); shown.push(e); }
  $("earnBoard").replaceChildren(...shown);
  // SOCIAL PROOF: people are doing this
  const tot = info.totals || {};
  $("earnProof").textContent = Number(tot.newcomers) ? i18("earn.proof", "{n} {n|one:person has|other:people have} joined through a link · {p} NADO paid out",
    { n: Number(tot.newcomers), p: rawToNado(bnum(tot.paid_raw || 0)) }) : "";
}
/* APP ADS (static/app-ads.js) — operator 2026-12-10: "make graphical ads for individual apps and advertise them in the
 * Wallet with an off switch in settings". ON BY DEFAULT (CLAUDE.md §9), off in Settings → Appearance or by "Hide ads".
 * One ad at a time, each a plain link to its app; it moves on every 9 s (never under reduced motion), by the arrows or a
 * swipe, and holds still while the card is off screen or the tab is hidden. Nothing is fetched and nothing is counted. */
const LS_APP_ADS = "nado_app_ads", AD_MS = 9000;
let _ads = { order: null, i: 0, timer: null, io: null, inView: false, uid: 0, wired: false };
function appAdsOn() { try { return localStorage.getItem(LS_APP_ADS) !== "off"; } catch (e) { return true; } }
function _adName(ad) { return ad.nameKey ? i18(ad.nameKey, ad.name) : ad.name; }
function _adEl(ad) {
  const a = document.createElement("a");
  a.className = "ad"; a.href = ad.url; a.target = "_blank"; a.rel = "noopener";
  a.style.setProperty("--ad-accent", ad.pal[2]);
  a.innerHTML = adScene(ad, ++_ads.uid);                      // our own still art (app-ads.js), no outside content
  // the words run in the page's direction (Arabic: from the right, the arrow pointing on); the picture keeps its layout
  const rtl = document.documentElement.dir === "rtl";
  const copy = document.createElement("div"); copy.className = "ad-copy"; copy.dir = rtl ? "rtl" : "ltr";
  const kick = document.createElement("div"); kick.className = "ad-kick"; kick.textContent = i18("ads.kicker", "NADO app");
  const nm = document.createElement("h3"); nm.className = "ad-name"; nm.textContent = _adName(ad);
  const tg = document.createElement("p"); tg.className = "ad-tag"; tg.textContent = i18("ads." + ad.slug, "");
  const cta = document.createElement("span"); cta.className = "ad-cta";
  cta.textContent = (ad.game ? i18("ads.play", "Play now") : i18("ads.open", "Open")) + (rtl ? " ←" : " →");
  copy.append(kick, nm, tg, cta);
  const hero = document.createElement("div"); hero.className = "ad-hero";
  const fl = document.createElement("div"); fl.className = "ad-float"; fl.innerHTML = adIcon(ad);
  hero.append(fl);
  a.append(copy, hero);
  // "Free to play" is a badge on the picture's corner, so it never crowds the words (German wrapped the line it shared)
  if (ad.free) { const f = document.createElement("span"); f.className = "ad-free"; f.textContent = i18("ads.free", "Free to play"); a.append(f); }
  a.setAttribute("aria-label", _adName(ad) + ". " + tg.textContent + " " + cta.textContent);
  return a;
}
function _adShow(i, fade) {
  const st = $("appAdStage");
  if (!st || !_ads.order) return;
  const n = _ads.order.length;
  _ads.i = ((i % n) + n) % n;
  const el = _adEl(APP_ADS[_ads.order[_ads.i]]);
  const old = [...st.children];
  st.append(el);
  if (fade) { void el.offsetWidth; requestAnimationFrame(() => el.classList.add("on")); } else el.classList.add("on");
  for (const o of old) { o.classList.remove("on"); o.removeAttribute("href"); setTimeout(() => o.remove(), fade ? 700 : 0); }
  $("appAdCount").textContent = (_ads.i + 1) + " / " + n;
  $("appAdCount").setAttribute("aria-label", i18("ads.dot", "Ad {n} of {k}", { n: _ads.i + 1, k: n }));
}
function _adArm() {
  clearInterval(_ads.timer); _ads.timer = null;
  const card = $("appAdCard"), live = card && !card.classList.contains("hidden") && _ads.inView && !document.hidden;
  if (card) card.classList.toggle("paused", !live);
  const still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (live && !still) _ads.timer = setInterval(() => _adShow(_ads.i + 1, true), AD_MS);
}
function _applyAdsVisibility() {
  show("appAdCard", !!state.wallet && (state.activeTab || "wallet") === "wallet" && appAdsOn());
  _adArm();
}
function appAdsSettingsSync() {
  if ($("appAdsOn")) $("appAdsOn").checked = appAdsOn();
  if ($("appAdsSub")) $("appAdsSub").textContent = i18("settings.appAdsSub",
    "Picture ads for NADO’s own apps and games on the {w} tab. Nothing is loaded from outside and nothing about you is sent.", { w: i18("tab.wallet", "Wallet") });
}
function renderAppAds() {
  appAdsSettingsSync();
  if (!_ads.wired) {
    _ads.wired = true;
    const setOn = (on) => {
      try { localStorage.setItem(LS_APP_ADS, on ? "on" : "off"); } catch (e) {}
      renderAppAds();
    };
    $("appAdsOn").onchange = () => setOn($("appAdsOn").checked);
    $("btnAppAdsHide").onclick = () => {
      setOn(false);
      log("info", i18("ads.offLog", "App ads are off — turn them back on in {s}.", { s: i18("tab.settings", "Settings") + " → " + i18("settings.sectLook", "Appearance") }));
    };
    $("btnAdPrev").onclick = () => { _adShow(_ads.i - 1, true); _adArm(); };
    $("btnAdNext").onclick = () => { _adShow(_ads.i + 1, true); _adArm(); };
    // a sideways swipe moves to the next or the previous ad, and is not also a tap on the link
    let x0 = null, swiped = false;
    const st = $("appAdStage");
    st.addEventListener("pointerdown", (e) => { x0 = e.clientX; swiped = false; });
    st.addEventListener("pointerup", (e) => {
      if (x0 != null && Math.abs(e.clientX - x0) > 40) { swiped = true; _adShow(_ads.i + (e.clientX < x0 ? 1 : -1), true); _adArm(); }
      x0 = null;
    });
    st.addEventListener("click", (e) => { if (swiped) { e.preventDefault(); swiped = false; } }, true);
    if ("IntersectionObserver" in window) {
      _ads.io = new IntersectionObserver((es) => { _ads.inView = es.some((x) => x.isIntersecting); _adArm(); });
      _ads.io.observe($("appAdCard"));
    } else _ads.inView = true;
    document.addEventListener("visibilitychange", _adArm);
    window.addEventListener("nado-lang", () => { if (_ads.order) _adShow(_ads.i, false); appAdsSettingsSync(); });
  }
  if (!_ads.order) {                                          // every app in turn, from a random one, in a shuffled order
    _ads.order = APP_ADS.map((_, i) => i);
    for (let i = _ads.order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [_ads.order[i], _ads.order[j]] = [_ads.order[j], _ads.order[i]]; }
    _adShow(0, false);
  }
  _applyAdsVisibility();
}

// A PICTURE AT FULL SIZE over the page (the sticker's small print cannot be read at phone size); a tap or Escape closes it
function openFullView(src, alt) {
  if (!src) return;
  const ov = document.createElement("div"); ov.className = "fullview"; ov.setAttribute("role", "dialog");
  const im = document.createElement("img"); im.src = src; im.alt = alt || "";
  ov.append(im); document.body.append(ov);
  const close = () => { ov.remove(); document.removeEventListener("keydown", esc); };
  const esc = (e) => { if (e.key === "Escape") close(); };
  ov.onclick = close; document.addEventListener("keydown", esc);
}
// YOUR STICKER: the printed invite's artwork (inviteStickerSvg, your chosen design — the same choice the print page keeps),
// its QR on your link, shown in the card and shared as a picture
function earnDesign() {
  let d = "";
  try { d = localStorage.getItem("nado_invite_design") || ""; } catch (e) {}
  return STICKER_DESIGNS.some((x) => x.id === d) ? d : STICKER_DESIGNS[0].id;
}
// the gift your link carries (an open reusable gift whose seed this browser holds), raw — 0n when none
function earnGiftRaw() {
  try {
    const seeds = inviteSeedsLoad(state.wallet.address), list = _invList || {};
    for (const [id, inv] of Object.entries(list)) {
      if (inv && inv.reusable && inv.status === "open" && seeds[id] && inviteSeedOk(seeds[id].seed)) return bnum(inv.gift);
    }
  } catch (e) {}
  return 0n;
}
// what the sticker says: the newcomer gets the faucet's half PLUS your gift, in one total ("+2.5" or "+2.5 + 1 = 3.5")
async function earnStickerBase() {
  const link = earnLink();
  let qr = [];
  if (qrEncode) { try { qr = qrEncode(link, "M"); } catch (_) { try { qr = qrEncode(link, "L"); } catch (e) { qr = []; } } }
  const total = rawToNado(bnum((_earnInfo && _earnInfo.welcome_raw) || 0) + earnGiftRaw());
  return { qr, link, logo: await stickerLogo(),
    tagline: i18("invite.skTagline", "a coin you earn by being here"),
    headline: i18("invite.skHeadline", "Scan for {a} NADO", { a: total }),
    // "while stock lasts" (operator: "the graphic should include the 2.5 gift (while stock lasts)"): the faucet's half
    // is paid only while the faucet holds it
    how: i18("earn.skHow", "Open it and register your phone or computer: you get {a} NADO, while stock lasts.", { a: total }),
    idLabel: i18("invite.skId", "Invite {id}", { id: state.wallet.address.slice(0, 8) }) };
}
let _earnSvgFor = "", _earnSvg = "";
async function earnStickerSvg() {
  const base = await earnStickerBase(), design = earnDesign(), key = JSON.stringify([base.link, base.headline, design, document.documentElement.lang]);
  if (_earnSvgFor === key && _earnSvg) return _earnSvg;
  _earnSvg = inviteStickerSvg(Object.assign(base, { design, measure: stickerMeasure() }));
  _earnSvgFor = key;
  return _earnSvg;
}
async function earnStickerShow() {
  const img = $("earnSticker");
  if (!img) return;
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(await earnStickerSvg());   // (img-src allows data:)
}
// the sticker as a PNG (what a share sheet and a chat can show): drawn at 2x on a canvas
async function earnStickerPng() {
  const svg = await earnStickerSvg();
  const im = new Image();
  im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await im.decode();
  const c = document.createElement("canvas"); c.width = im.naturalWidth * 2; c.height = im.naturalHeight * 2;
  c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
  return await new Promise((res) => c.toBlob(res, "image/png"));
}
async function earnTick(force) {
  if (!state.wallet || _earnBusy) return;
  if (!force && Date.now() - _earnAt < 60000) return;
  _earnBusy = true; _earnAt = Date.now();
  try {
    const me = state.wallet.address;
    const [i, st, b, ev] = await Promise.all([earnJSON("/posts/info"), earnJSON("/posts/stats?address=" + encodeURIComponent(me)),
      earnJSON("/posts/leaderboard"), earnJSON("/posts/leaderboard?week=all")]);
    if (!state.wallet || state.wallet.address !== me) return;
    _earnInfo = i; _earnStats = st; _earnBoard = b; _earnBoardEver = ev;           // the payer unreachable: the card keeps its invites, no link box
    _applyInviteVisibility();
    earnRender();
    // posts.nadochain.com and the apps lobby send people to /wallet#earn: take them to the card, once
    if (i && (EARN_LANDING || location.hash === "#earn") && !state._earnScrolled) {
      state._earnScrolled = true;
      const go = () => $("inviteCard").scrollIntoView({ behavior: "smooth", block: "start" });
      go(); setTimeout(go, 1500);                            // again once the cards above have grown
    }
  } catch (e) { _earnInfo = null; earnRender(); }
  finally { _earnBusy = false; }
}
// ?ref=<address> (a referral link's landing): remembered until this wallet's first registration names it as referrer.
const LS_PENDING_REF = "nado_pending_ref";
function consumeRefParam() {
  let ref = "";
  try { ref = (new URLSearchParams(location.search).get("ref") || "").trim().toLowerCase(); } catch (e) { return; }
  if (!ref) return;
  try {
    const u = new URL(location.href); u.searchParams.delete("ref");
    history.replaceState(null, "", u.pathname + u.search + u.hash);
  } catch (e) {}
  // the SHAPE only: at module load the hash library is not loaded yet (validateAddress would throw). The checksum is
  // checked where it matters — registerData validates before naming anyone.
  if (ADDR_RE.test(ref)) { try { localStorage.setItem(LS_PENDING_REF, ref); } catch (e) {} }
}
// AT MODULE LOAD, before any boot code: opening a tab pushes "/wallet" and drops the query (the walk found ?ref lost that
// way). INVARIANT: nothing that rewrites the URL may run before this line.
try { consumeRefParam(); } catch (e) {}
/* ==== end INVITE & EARN ==== */

/* Transaction history: classify each tx relative to the wallet and show a signed amount. */
const HIST_ICON = { send: "↑", receive: "↓", bond: "🔒", unbond: "🔓", register: "✦", heartbeat: "♥",
  dividend: "💰", bridge: "🌉", swap: "🔀", blob: "▧", protocol: "•", invite: "🎁" };
function histClassify(tx, addr) {
  // `amt` (raw) overrides tx.amount for reserved txs whose value is carried in `data`, not the amount field —
  // notably the presence DIVIDEND collection (dividend_withdraw), which otherwise shows as "0 NADO".
  const r = tx.recipient;
  const d = (tx.data && typeof tx.data === "object") ? tx.data : {};
  if (r === "register") return { type: "register", sign: 0, cp: i18("hist.cpReg", "open-lane registration") };
  if (r === "heartbeat") return { type: "heartbeat", sign: 0, cp: i18("hist.cpHb", "open-lane heartbeat") };
  if (r === "bond") return { type: "bond", sign: -1, cp: i18("hist.cpBond", "→ savings") };
  if (r === "unbond") return { type: "unbond", sign: 0, cp: i18("hist.cpUnbond", "savings unbond requested") };
  if (r === "withdraw") return { type: "unbond", sign: 1, cp: i18("hist.cpWithdraw", "← savings (matured)"), amt: BigInt(d.amount || 0) };
  if (r === "dividend_withdraw") return { type: "dividend", sign: 1, cp: i18("hist.cpDividend", "presence dividend"), amt: BigInt(d.amount || 0) };
  if (r === "bridge") return { type: "bridge", sign: -1, cp: i18("hist.cpBridge", "→ bridge escrow") };
  if (r === "bridge_withdraw") return { type: "bridge", sign: 1, cp: i18("hist.cpBridgeExit", "← bridge exit"), amt: BigInt(d.amount || 0) };
  if (r === "htlc_lock") return { type: "swap", sign: -1, cp: i18("hist.cpSwapLock", "→ atomic-swap lock") };
  if (r === "htlc_claim") return { type: "swap", sign: 0, cp: i18("hist.cpSwapClaim", "atomic-swap claim") };
  if (r === "htlc_refund") return { type: "swap", sign: 0, cp: i18("hist.cpSwapRefund", "atomic-swap refund") };
  // FUNDED INVITES: the lock moves the gift into escrow; a claim / refund carries no amount of its own (the escrow pays)
  if (r === "invite_lock") return { type: "invite", sign: -1, cp: i18("hist.cpInviteLock", "→ invite link") };
  if (r === "invite_claim") return { type: "invite", sign: 0, cp: i18("hist.cpInviteClaim", "invite gift received") };
  if (r === "invite_refund") return { type: "invite", sign: 0, cp: i18("hist.cpInviteRefund", "invite taken back") };
  if (r === "blob") return { type: "blob", sign: 0, cp: (d.op === "collect_dividend") ? i18("hist.cpDivCollect", "dividend collect (requested)") : i18("hist.cpBlob", "data blob") };
  if (["attest", "commit", "reveal", "settle", "slash", "alias"].includes(r)) return { type: "protocol", sign: 0, cp: i18("hist.cp." + r, r) };
  if (tx.sender === addr) return { type: "send", sign: -1, cp: i18("hist.to", "to"), cpAddr: r };
  return { type: "receive", sign: 1, cp: i18("hist.from", "from"), cpAddr: tx.sender };
}

/* Counterparty cell for a history row: link the address into the Explore tab (clickable → account view);
 * plain text for aliases/non-addresses or self-txs (register/heartbeat/bond/unbond). */
function histCp(info) {
  if (info.cpAddr && validateAddress(info.cpAddr))
    return escapeHtml(info.cp) + " " + exLink("a", info.cpAddr, exShort(info.cpAddr, 14));
  if (info.cpAddr) return escapeHtml(info.cp + " " + info.cpAddr);
  return escapeHtml(info.cp);
}
async function loadHistory() {
  if (!state.wallet) return;
  const box = $("history");
  box.innerHTML = `<div class="empty">${i18("hist.loading", "Loading…")}</div>`;
  const addr = state.wallet.address;
  let txs = [];
  try {
    const r = await rpcJSON("/get_transactions_of_account?address=" + encodeURIComponent(addr) + "&min_block=0");
    if (r.ok && r.data && Array.isArray(r.data.transactions)) txs = r.data.transactions;
  } catch (e) { box.innerHTML = `<div class="empty">${i18("hist.loadErr", "Could not load history:")} ` + escapeHtml(e.message) + '</div>'; return; }

  if (!txs.length) { box.innerHTML = `<div class="empty">${i18("hist.empty", "No transactions yet.")}</div>`; return; }
  txs.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)); // newest first

  box.innerHTML = "";
  for (const tx of txs) {
    const info = histClassify(tx, addr);
    const rawAmt = (info.amt != null) ? info.amt : BigInt(tx.amount || 0);
    const signed = info.sign === 0 ? "—"
      : (info.sign < 0 ? "-" : "+") + rawToNado(rawAmt) + " NADO";
    const amtCls = info.sign === 0 ? "zero" : (info.sign < 0 ? "neg" : "pos");
    const when = tx.timestamp ? new Date(tx.timestamp * 1000).toLocaleString() : "—";
    const feeStr = (tx.fee != null) ? ` · ${i18("hist.fee", "fee")} ${tx.fee}` : "";
    const row = document.createElement("div");
    row.className = "htx";
    row.title = "txid " + (tx.txid || "");
    row.innerHTML =
      `<div class="ic">${HIST_ICON[info.type] || "•"}</div>` +
      `<div class="mid"><div class="tp">${i18("hist." + info.type, info.type)}</div>` +
      `<div class="cp">${histCp(info)}</div>` +
      `<div class="meta">${escapeHtml(when)}${escapeHtml(feeStr)}</div></div>` +
      `<div class="amt ${amtCls}">${escapeHtml(signed)}</div>`;
    box.appendChild(row);
  }
}

/* Tabbed navigation: the tab bar owns top-level card visibility once a wallet exists. */
/* ------------------------------------------------------------------------------------------------
 * EXPLORE tab — the block explorer, folded into the wallet. Reads this node's public JSON API and
 * renders blocks / accounts / transactions. Reuses relayBase(), $, resolveAlias, rawToNado.
 * ---------------------------------------------------------------------------------------------- */
// mirrors protocol.RESERVED_RECIPIENTS (+ legacy "heartbeat") so every reserved recipient renders as a
// badge instead of a dead account link — block rows, tx views and mempool rows all go through this.
const EX_RESERVED = new Set(["bond", "unbond", "withdraw", "register", "heartbeat", "slash", "attest", "commit",
  "reveal", "duty", "alias", "blob", "settle", "bridge", "bridge_withdraw", "dividend", "dividend_withdraw",
  "htlc", "htlc_lock", "htlc_claim", "htlc_refund", "invite", "invite_lock", "invite_claim", "invite_refund",
  "shield", "unshield", "treasury", "treasury_vote",
  "treasury_execute", "msgkey", "xmsg", "faucet"]);
async function exGetJSON(path) {
  const r = await fetch(relayBase() + path, { cache: "no-store" });
  const t = await r.text();
  let d; try { d = JSON.parse(t); } catch { d = null; }
  if (!r.ok || d == null) throw new Error((d && d.message) || ("HTTP " + r.status));
  return d;
}
function exNado(raw) { try { return rawToNado(BigInt(raw)) + " NADO"; } catch { return exEsc(String(raw)); } }  // H-5: escape on non-numeric
function exTime(ts) { if (ts == null) return "—"; return new Date(ts * 1000).toISOString().replace("T", " ").replace(".000Z", " UTC"); }
function exEsc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function exShort(h, n = 12) { return exEsc(h && h.length > n * 2 ? h.slice(0, n) + "…" + h.slice(-6) : (h ?? "—")); }  // H-5: escape (relay hashes/addrs)
// data attrs + event delegation (interface.js is an ES module, so inline onclick can't see exOpen)
// A LONG ADDRESS OR LINK, SHORT (operator 2026-12-09, from a screenshot review: the 64-character address filled two lines
// of the wallet card): fc589c64…eb5302fc, tap to show all of it and tap again to fold. Copy reads data-full, never the
// shortened text. withExplore adds a ↗ to the address's Explore view (the address itself used to be that link).
function shortMid(v, head, tail) { return v.length > head + tail + 3 ? v.slice(0, head) + "…" + v.slice(-tail) : v; }
function setAddrBox(el, full, withExplore) {
  if (!el) return;
  const isUrl = /^https?:\/\//.test(full), shown = isUrl ? full.replace(/^https?:\/\//, "") : full;
  const short = isUrl ? (shown.length > 34 ? shortMid(shown, 24, 6) : shown) : shortMid(full, 10, 8);   // one line on a phone
  el.dataset.full = full;
  el.classList.add("addr-short");
  const open = el.dataset.open === "1";
  el.textContent = "";
  const t = document.createElement("span");
  t.className = "addr-txt"; t.textContent = open ? full : short;
  if (short !== full && short !== shown) { t.title = i18("addr.full", "Tap to show the full address"); t.setAttribute("role", "button"); t.tabIndex = 0; }
  else if (isUrl && !open) t.textContent = shown;
  el.append(t);
  if (withExplore) { el.insertAdjacentHTML("beforeend", " " + exLink("a", full, "↗")); }
  t.onclick = () => { if (t.getAttribute("role") !== "button") return; el.dataset.open = open ? "" : "1"; setAddrBox(el, full, withExplore); };
  t.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); t.click(); } };
}
function exLink(kind, val, label) { return `<a class="ex-link" data-exk="${kind}" data-exv="${exEsc(val)}">${exEsc(label ?? val)}</a>`; }
function exReservedOrAddr(r) { return EX_RESERVED.has(r) ? `<span class="badge">${exEsc(r)}</span>` : exLink("a", r, exShort(r, 8)); }
// map each explore label to an i18n key (reusing existing keys where they fit), so exStat/exKV localize
const EX_LABELS = {
  "Address":"lbl.address","Amount":"ex.amount","Balance":"ex.balance","Block time":"ex.blockTime","Bonded":"lbl.bonded",
  "Circulating":"ex.circulating","Cumulative fees":"ex.cumFees","Cumulative weight":"ex.cumWeight","Data":"ex.data",
  "Epoch":"ex.epoch","Fee":"ex.fee","Fees burned":"ex.feesBurned","Fidelity":"lbl.fidelity","Finalized":"ex.finalized",
  "From":"ex.from","Hash":"ex.hash","Latest hash":"ex.latestHash","Next block":"ex.nextBlock","OPEN lane":"lanes.open",
  "BONDED lane":"lanes.bonded","Parent":"ex.parent","Produced":"ex.produced","Producer":"ex.producer",
  "Registered":"lbl.registered","Reward":"ex.reward","Target block":"ex.targetBlock","Time":"ex.time",
  "Timestamp":"ex.timestamp","Tip height":"ex.tipHeight","To":"ex.to","Total supply":"ex.totalSupply",
  "Transactions":"ex.transactions","Treasury":"ex.treasury","Txid":"ex.txid",
};
function exT(s) { const k = EX_LABELS[s]; return k ? i18(k, s) : s; }
function exKV(pairs) { return `<div class="ex-kv">${pairs.filter(Boolean).map(([k, v]) => `<div class="k">${exEsc(exT(k))}</div><div class="v">${v}</div>`).join("")}</div>`; }
function exStat(rows) { return rows.map(([k, v]) => `<div class="ex-stat"><span class="k">${exT(k)}</span><span class="n">${v}</span></div>`).join(""); }

async function exLoadOverview() {
  try {
    const [st, sup] = await Promise.all([exGetJSON("/status"), exGetJSON("/get_supply")]);
    // H-5: exStat inserts each value into innerHTML raw, so every relay-supplied number is coerced with num().
    $("exNetwork").innerHTML = exStat([
      ["Tip height", exLink("b", st.latest_block_hash, "#" + num(sup.block_number))],
      ["Latest hash", `<span class="mono">${exShort(st.latest_block_hash)}</span>`],
      ["Finalized", "#" + num(st.finalized_height) + (st.ffg_finalized != null ? `  ·  FFG #${num(st.ffg_finalized)}` : "")],
      ["Total supply", exNado(sup.total_supply)],
      ["Circulating", exNado(sup.circulating)],
      ["Treasury", exNado(sup.treasury)],
      ["Fees burned", exNado(sup.fees)],
    ]);
  } catch (e) { $("exNetwork").innerHTML = `<div class="warnbox danger">${i18("ex.nodeUnreachable", "Node unreachable:")} ${exEsc(e.message)}</div>`; }
  try {
    const ms = await exGetJSON("/mining_status");
    $("exMining").innerHTML = exStat([
      ["Epoch", num(ms.epoch) + `  (len ${num(ms.epoch_length)})`],
      ["Next block", "#" + num(ms.next_block)],
      ["Block time", num(ms.block_time) + "s"],
      ["OPEN lane", `${num(ms.open_registry_size)} miners · ${num(ms.k_open)}/${num(ms.epoch_length)} slots`],
      ["BONDED lane", `${num(ms.bonded_registry_size)} miners · ${num(ms.total_bonded_shares)} shares`],
    ]);
  } catch { $("exMining").innerHTML = `<div class="faint small">${i18("ex.miningUnavail", "collecting status unavailable")}</div>`; }
}
async function exLoadRecent() {
  try {
    const tip = await exGetJSON("/get_latest_block");
    const nums = []; for (let n = tip.block_number, lo = Math.max(0, n - 11); n >= lo; n--) nums.push(n);
    const blocks = await Promise.all(nums.map((n) => exGetJSON("/get_block?number=" + n).catch(() => null)));
    $("exRecent").innerHTML = blocks.filter(Boolean).map(exBlockRow).join("") || `<div class="faint small">${i18("ex.noBlocks", "no blocks")}</div>`;
  } catch { $("exRecent").innerHTML = `<div class="faint small">${i18("ex.unavail", "unavailable")}</div>`; }
}
const EX_POOL_MAX = 50;   // render cap — a flooded pool must not build thousands of DOM rows
let _exPoolHtml = null;   // last rendered pool markup — skip the DOM write when nothing changed (no 6s flicker)
async function exLoadMempool() {
  const box = $("exMempool"), cnt = $("exPoolCount");
  if (!box) return;
  try {
    const d = await exGetJSON("/transaction_pool");
    const pool = (Array.isArray(d) ? d : d.transaction_pool || []).filter((t) => t && typeof t === "object");
    if (cnt) cnt.textContent = pool.length ? `· ${pool.length} tx` : "";
    let html;
    if (!pool.length) html = `<div class="faint small">${i18("ex.emptyPool", "mempool is empty")}</div>`;
    else {
      const rows = pool.slice().sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      const extra = rows.length - EX_POOL_MAX;
      html = rows.slice(0, EX_POOL_MAX).map(exPoolTxRow).join("")
        + (extra > 0 ? `<div class="faint small mt">+${extra} ${exEsc(i18("ex.morePending", "more pending"))}</div>` : "");
    }
    if (html !== _exPoolHtml) { _exPoolHtml = html; box.innerHTML = html; }
  } catch { _exPoolHtml = null; box.innerHTML = `<div class="faint small">${i18("ex.unavail", "unavailable")}</div>`; }
}
/* Auto-refresh: the Explore tab tracks the chain LIVE while it's open (6s block time makes any static
 * snapshot stale immediately). One cheap /status probe per tick; the heavier cards (overview's 3 calls,
 * recent's 12 block fetches) re-render only when the tip hash actually moved, while the one-request
 * mempool poll runs every tick (the pool changes BETWEEN blocks) behind the no-change render memo. */
let _exTipSeen = null, _exTickBusy = false;
async function exTick() {
  if (_exTickBusy || state.activeTab !== "explore" || document.visibilityState !== "visible") return;
  _exTickBusy = true;
  try {
    const st = await exGetJSON("/status");
    if (st.latest_block_hash !== _exTipSeen) {
      _exTipSeen = st.latest_block_hash;
      exLoadOverview(); exLoadRecent();
    }
    await exLoadMempool();
  } catch (e) {} finally { _exTickBusy = false; }
}
function exPoolTxRow(t) {
  // PENDING tx: /get_transaction only indexes MINED txids and the target block doesn't exist yet, so
  // both render as plain text (no dead links); sender/recipient accounts exist and stay clickable.
  return `<div class="ex-row"><div><span class="mono">${exShort(t.txid, 10)}</span>
    <div class="small">${exLink("a", t.sender, exShort(t.sender, 8))} → ${exReservedOrAddr(t.recipient)}</div>
    <div class="faint small">${exTime(t.timestamp)}</div></div>
    <div style="text-align:right" class="mono">${exNado(t.amount)}<div class="faint small">fee ${exNado(t.fee || 0)}${t.max_block != null ? ` · ${exEsc(i18("ex.target", "target"))} #${num(t.max_block)}` : ""}</div></div></div>`;
}
function exBlockRow(b) {
  const txs = (b.block_transactions || []).length;
  return `<div class="ex-row"><div>${exLink("b", b.block_hash, "#" + b.block_number)}
    <span class="faint small">· ${txs} tx${txs === 1 ? "" : "s"}</span><div class="faint small">${exTime(b.block_timestamp)}</div></div>
    <div style="text-align:right"><span class="mono faint small">${exShort(b.block_hash, 8)}</span>
    <div class="small">by ${exLink("a", b.block_creator, exShort(b.block_creator, 8))}</div></div></div>`;
}
function exTxRow(t) {
  return `<div class="ex-row"><div>${t.txid ? exLink("tx", t.txid, exShort(t.txid, 10)) : `<span class="mono">${exEsc(t.recipient)}</span>`}
    <div class="small">${exLink("a", t.sender, exShort(t.sender, 8))} → ${exReservedOrAddr(t.recipient)}</div>
    <div class="faint small">${exTime(t.timestamp)}</div></div>
    <div style="text-align:right" class="mono">${exNado(t.amount)}<div class="faint small">fee ${exNado(t.fee || 0)}</div></div></div>`;
}
function exRenderBlock(b) {
  const txs = b.block_transactions || [];
  return `<h2>${i18("ex.block","Block")} #${num(b.block_number)}</h2>${exKV([
    ["Hash", `<span class="mono">${exEsc(b.block_hash)}</span>`],
    ["Parent", exLink("b", b.parent_hash, exShort(b.parent_hash))],
    ["Producer", exLink("a", b.block_creator)],
    ["Time", exTime(b.block_timestamp)],
    ["Reward", exNado(b.block_reward)],
    ["Cumulative fees", exNado(b.cumulative_fees)],
    ["Cumulative weight", exEsc(String(b.cumulative_weight))],
    ["Transactions", String(txs.length)],
  ])}${txs.length ? `<div class="ex-rows mt">${txs.map(exTxRow).join("")}</div>` : `<div class="faint small mt">${i18("ex.noTxs", "no transactions")}</div>`}`;
}
// Which mining lane(s) this account is in. Both can be true — a bond ADDS the savings lane, it does not
// remove you from the open one (the same rule the lane legend applies to the miner's own address).
function exLanes(a) {
  const open = !!a.registered, saved = BigInt(a.bonded ?? 0) >= B_MIN_RAW;
  if (open && saved) return i18("ex.regBoth", "yes — OPEN + SAVINGS lane");
  if (saved) return i18("ex.regBonded", "savings lane only (bonded, not registered)");
  if (open) return i18("ex.regYes", "yes (OPEN-lane collector)");
  return i18("badge.no", "no");
}
// Reserved names whose coins are HELD SOMEWHERE ELSE: {name: [holder, exec-ledger key]}. The explorer
// resolves these to the account that actually holds the value plus the exec-side ledger entry that says
// how much of it is theirs, instead of reporting a missing row.
const EX_ESCROWED = { faucet: ["bridge", "faucet"] };

async function exRenderEscrowed(name) {
  const [holder, ledgerKey] = EX_ESCROWED[name];
  let vault = null, mine = null;
  try { vault = await exGetJSON("/get_account?address=" + encodeURIComponent(holder)); } catch (e) {}
  try {
    const b = await (await fetch(execBase() + "/exec/bridge?provisional=1", { cache: "no-store" })).json();
    const v = b && b.balances && b.balances[ledgerKey];
    if (v != null) mine = String(v);
  } catch (e) { /* exec node optional — the L1 half still explains it */ }
  return `<h2>${exEsc(name)}</h2>${exKV([
    ["Balance", mine != null ? exNado(mine)
      : `<span class="faint">${i18("ex.escrowUnknown", "unavailable (no exec node reachable)")}</span>`],
    ["Held in", exLink("a", holder, holder)],
  ])}<div class="faint small mt">${i18("ex.escrowNote",
    "\u0022{n}\u0022 is a reserved name, not a wallet: coins sent to it are escrowed in {h}, which is where " +
    "they are redeemed from. The balance above is its share of that escrow.", { n: name, h: holder })}</div>`;
}

function exRenderAccount(a) {
  return `<h2>${i18("ex.account","Account")}</h2>${exKV([
    ["Address", `<span class="mono">${exEsc(a.address)}</span>`],
    ["Balance", exNado(a.balance)],
    ["Bonded", exNado(a.bonded)],
    ["Produced", exNado(a.produced)],
    // LANES ARE NOT EXCLUSIVE. `registered` is open-lane presence; `bonded >= B_MIN` is savings-lane
    // weight; an account can hold both at once (this node does). The old label read the `registered`
    // flag alone and announced "yes (OPEN-lane miner)" at an address that was also the largest bonded
    // producer on the chain — it hid the lane that was earning nearly all of the rewards.
    ["Registered", exLanes(a)],
    // FIDELITY_CAP is 30, not 1000 — the ramp saturates at 30 continuous recerts, so "1 / 1000" told
    // a fully-ramped miner it was at 3% of the bonus it had actually maxed out.
    ["Fidelity", num(a.fidelity) + " / " + FIDELITY_CAP + (Number(a.fidelity) >= FIDELITY_CAP ? " (max)" : "")],
  ])}<div class="row mt"><button class="accent" id="exLoadTxs">${i18("ex.showTxs", "Show transactions")}</button></div><div id="exAcctTxs" class="ex-rows mt"></div>`;
}
function exRenderTx(t) {
  return `<h2>${i18("ex.transaction", "Transaction")}</h2>${exKV([
    ["Txid", `<span class="mono">${exEsc(t.txid || "—")}</span>`],
    ["From", exLink("a", t.sender)],
    ["To", exReservedOrAddr(t.recipient)],
    ["Amount", exNado(t.amount)],
    ["Fee", exNado(t.fee || 0)],
    ["Target block", t.max_block != null ? exLink("b", String(t.max_block), "#" + t.max_block) : "—"],
    ["Timestamp", exTime(t.timestamp)],
    t.data ? ["Data", `<span class="mono">${exEsc(typeof t.data === "string" ? t.data.slice(0, 200) : JSON.stringify(t.data))}</span>`] : null,
  ])}`;
}
function exShowResult(html) { const r = $("exResult"); r.innerHTML = html; r.classList.remove("hidden"); }
async function exOpen(kind, val) {
  try {
    if (kind === "a") {
      // ESCROWED RESERVED NAMES need explaining, not a 404. `faucet` holds no balance of its own — a
      // donation to it is redirected into BRIDGE_ESCROW, because that is where a prize winner redeems it
      // (ops/account_ops.py: escrow must match the redemption path). So the account row genuinely does
      // not exist, and searching it returned "Not found on this node… the node may have pruned it" — two
      // wrong things at once: nothing was pruned, and the coins are there. Show where they actually live.
      if (EX_ESCROWED[val]) { exShowResult(await exRenderEscrowed(val)); return; }
      exShowResult(exRenderAccount(await exGetJSON("/get_account?address=" + encodeURIComponent(val))));
      const btn = $("exLoadTxs"); if (btn) btn.onclick = async () => {
        const box = $("exAcctTxs"); box.innerHTML = `<div class="faint small">${i18("ex.loading", "loading…")}</div>`;
        try { const d = await exGetJSON("/get_transactions_of_account?address=" + encodeURIComponent(val) + "&min_block=0");
          const txs = d.transactions || []; box.innerHTML = txs.length ? txs.map(exTxRow).join("") : `<div class="faint small">${i18("ex.noTxs", "no transactions")}</div>`;
        } catch (e) {   // an account with no transactions answers 404 — that's "none", not an error
          box.innerHTML = /HTTP 404/.test(e.message || "")
            ? `<div class="faint small">${i18("ex.noTxs", "no transactions")}</div>`
            : `<div class="warnbox danger">${exEsc(e.message)}</div>`;
        }
      };
    } else if (kind === "b") {
      let b = null;
      if (/^\d+$/.test(val)) b = await exGetJSON("/get_block?number=" + val);
      else { try { b = await exGetJSON("/get_block?hash=" + encodeURIComponent(val)); } catch { b = null; }
        if (!b || !b.block_hash) { try { const t = await exGetJSON("/get_transaction?txid=" + encodeURIComponent(val)); if (t) { exShowResult(exRenderTx(t)); return; } } catch {} } }
      if (!b || b === false || !b.block_hash) throw new Error("not found");
      exShowResult(exRenderBlock(b));
    } else if (kind === "tx") {
      const t = await exGetJSON("/get_transaction?txid=" + encodeURIComponent(val));
      if (!t || t === false) throw new Error("not found");
      exShowResult(exRenderTx(t));
    }
  } catch (e) {
    // A pruned/absent record answers 404 (or the legacy 403). Say so plainly instead of "Not found: HTTP 404".
    const msg = /HTTP 40[34]|not found/i.test(e.message || "")
      ? i18("ex.notFoundPruned", "Not found on this node. If this is an old block or transaction, the node may have pruned it from its retained history.")
      : i18("ex.lookupErr", "Lookup failed:") + " " + exEsc(e.message);
    exShowResult(`<div class="warnbox danger">${msg}</div>`);
  }
}
async function exSearch() {
  const q = $("exQ").value.trim().toLowerCase();   // addresses/hashes/aliases are all lowercase
  $("exSearchErr").classList.add("hidden");
  if (!q) return;
  if (/^\d+$/.test(q)) return exOpen("b", q);
  if (ADDR_RE_I.test(q)) return exOpen("a", q);
  if (/^[0-9a-f]{64}$/i.test(q)) return exOpen("b", q);       // 64-hex: block, falling back to tx
  if (looksLikeAlias(q)) {                                    // an alias -> its owner account
    const owner = await resolveAlias(q);
    if (owner) return exOpen("a", owner);
    $("exSearchErr").textContent = `Alias "${q}" is not registered.`; $("exSearchErr").classList.remove("hidden"); return;
  }
  $("exSearchErr").textContent = i18("ex.searchErr", "Unrecognized — an address, an alias, a block number, or a 64-hex hash/txid.");
  $("exSearchErr").classList.remove("hidden");
}

/* Address autocomplete (operator 2026-12-07: "can you add address autocomplete?"): as the search box is typed in,
 * the node's /suggest offers registered aliases and account addresses that START with what was typed — a native
 * <datalist>, so it works with the keyboard, on phones and with screen readers without a widget of our own. Picking
 * one opens it at once. Options are built as DOM nodes (value/label), never as HTML: names come from the chain. */
let _exSuggestSeq = 0, _exSuggestTimer = null, _exSuggestVals = new Set();
function exSuggest() {
  clearTimeout(_exSuggestTimer);
  const q = ($("exQ").value || "").trim().toLowerCase();
  // a full hash or a full address needs no completing; anything not alias/hex-shaped cannot match. DIGITS ARE COMPLETED:
  // an address can begin with them ("9594" is a block number to Enter AND the start of 95945e37…, which the first
  // version never offered — found walking the public page)
  if (!q || q.length >= 50 || !/^[a-z0-9_-]+$/.test(q)) { exSuggestFill([]); return; }
  _exSuggestTimer = setTimeout(async () => {
    const seq = ++_exSuggestSeq;
    try {
      const r = await fetch(relayBase() + "/suggest?q=" + encodeURIComponent(q), { cache: "no-store" });
      const d = await r.json();
      if (seq !== _exSuggestSeq) return;                // a later keystroke already asked: drop this stale answer
      exSuggestFill([...(d.aliases || []).map((a) => [a.name, "→ " + exShort(a.address, 10)]),
                     ...(d.addresses || []).map((a) => [a.address, rawToNado(BigInt(a.total || 0)) + " NADO"])]);
    } catch (e) { /* the search box works without suggestions */ }
  }, 150);
}
function exSuggestFill(rows) {
  const dl = $("exQList");
  if (!dl) return;
  dl.replaceChildren(...rows.map(([v, label]) => { const o = document.createElement("option"); o.value = v; o.label = label; return o; }));
  _exSuggestVals = new Set(rows.map((r) => r[0]));
}
function exSuggestInput(e) {
  // a suggestion picked from the list arrives as an input event with no typed character: open it
  const v = ($("exQ").value || "").trim().toLowerCase();
  if ((!e || !e.inputType || e.inputType === "insertReplacementText") && _exSuggestVals.has(v)) { exSuggestFill([]); exSearch().catch(() => {}); return; }
  exSuggest();
}

/* Rich list (leaderboard): the top wallets by total holdings, from /get_rich_list. Each row links into
 * the Explore tab; the caller's own wallet is highlighted if it's on the list. */
function richRow(e, rank, isMine) {
  const total = rawToNado(BigInt(e.total || 0));
  const medal = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : "#" + rank;
  const you = isMine ? ` <span class="pill">${i18("rich.you", "you")}</span>` : "";
  return `<div class="ex-row${isMine ? " mine" : ""}">
    <div><span class="mono">${medal}</span> ${exLink("a", e.address, exShort(e.address, 12))}${you}</div>
    <div style="text-align:right"><b>${total}</b> NADO</div></div>`;
}

async function loadRichList() {
  const box = $("richList");
  if (!box) return;
  box.innerHTML = `<div class="faint small">${i18("rich.loading", "loading…")}</div>`;
  try {
    const r = await fetch(relayBase() + "/get_rich_list?n=25", { cache: "no-store" });
    const d = await r.json();
    const list = (d && d.rich_list) || [];
    if (!list.length) { box.innerHTML = `<div class="faint small">${i18("rich.empty", "no accounts yet")}</div>`; return; }
    const mine = state.wallet && state.wallet.address;
    box.innerHTML = list.map((e, i) => richRow(e, i + 1, e.address === mine)).join("");
  } catch (e) {
    box.innerHTML = `<div class="faint small">${i18("rich.err", "unavailable")}</div>`;
  }
}

/* ============================ STATS TAB — inline SVG charts (no external lib) ============================ */
const _SVGNS = "http://www.w3.org/2000/svg";
function _svgClear(id) { const s = $(id); if (s) s.innerHTML = ""; return s; }
function _mk(tag, attrs, text) {
  const el = document.createElementNS(_SVGNS, tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  if (text != null) el.textContent = text;
  return el;
}
function _nadoNum(raw) { try { return Number(BigInt(raw || 0)) / 1e10; } catch { return 0; } }
const _CACC = "#3aa0ff", _CGRID = "#1c2530", _CMUT = "#7c8b9a", _CGOLD = "#f5c542", _CGRN = "#5ad19a", _CPUR = "#c77dff";

// Donut/pie with a legend — for distribution breakdowns (reward pipelines, supply). slices: [{label,value,color}].
function pieChart(id, slices, opts) {
  opts = opts || {}; const svg = _svgClear(id); if (!svg) return;
  svg.setAttribute("viewBox", "0 0 320 132");
  const total = slices.reduce((s, x) => s + Math.max(0, x.value), 0);
  const cx = 64, cy = 66, r = 52, ir = 30;
  if (total <= 0) { svg.appendChild(_mk("text", { x: 160, y: 66, fill: _CMUT, "font-size": 11, "text-anchor": "middle" }, i18("stats.nodata", "no data yet"))); return; }
  let ang = -Math.PI / 2;
  slices.forEach((sl) => {
    const frac = Math.max(0, sl.value) / total;
    if (frac <= 0) return;
    const a2 = ang + frac * 2 * Math.PI, large = frac > 0.5 ? 1 : 0;
    const P = (rad, a) => [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
    const [x1, y1] = P(r, ang), [x2, y2] = P(r, a2), [xi2, yi2] = P(ir, a2), [xi1, yi1] = P(ir, ang);
    svg.appendChild(_mk("path", { d: `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} L ${xi2} ${yi2} A ${ir} ${ir} 0 ${large} 0 ${xi1} ${yi1} Z`, fill: sl.color }));
    ang = a2;
  });
  slices.forEach((sl, i) => {
    const y = 20 + i * 19, pct = (Math.max(0, sl.value) / total) * 100;
    svg.appendChild(_mk("rect", { x: 134, y: y - 8, width: 10, height: 10, fill: sl.color, rx: 2 }));
    svg.appendChild(_mk("text", { x: 150, y: y + 1, fill: "#cdd7e0", "font-size": 9 }, `${sl.label} — ${opts.fmt ? opts.fmt(sl.value) : pct.toFixed(1) + "%"}`));
  });
}

// Social brand-icon share buttons were removed: every share context (pay / site / zpay / zcode) already
// has a single "Share" button that uses the native share sheet (navigator.share) with a clipboard
// fallback — the same clean format as the Coin Flip dApp. No more direct per-network icons.

function barChart(id, values, labels, opts) {
  opts = opts || {}; const svg = _svgClear(id); if (!svg) return;
  const W = 320, H = 120, padL = 32, padB = 16, padT = 8, padR = 6;
  const n = values.length;
  if (!n) { svg.appendChild(_mk("text", { x: W / 2, y: H / 2, fill: _CMUT, "font-size": 11, "text-anchor": "middle" }, i18("stats.nodata", "no data yet"))); return; }
  const max = Math.max(1e-9, ...values), bw = (W - padL - padR) / n;
  for (const frac of [0, 1]) {
    const y = H - padB - frac * (H - padB - padT);
    svg.appendChild(_mk("line", { x1: padL, y1: y, x2: W - padR, y2: y, stroke: _CGRID, "stroke-width": 1 }));
    svg.appendChild(_mk("text", { x: padL - 3, y: y + 3, fill: _CMUT, "font-size": 8, "text-anchor": "end" }, opts.fmt ? opts.fmt(frac * max) : String(Math.round(frac * max))));
  }
  values.forEach((v, i) => {
    const h = (v / max) * (H - padB - padT), x = padL + i * bw + bw * 0.12, y = H - padB - h;
    svg.appendChild(_mk("rect", { x, y, width: bw * 0.76, height: Math.max(0, h), fill: opts.color || _CACC, rx: 2 }));
    if (labels && labels[i] != null && (n <= 10 || i % Math.ceil(n / 10) === 0))
      svg.appendChild(_mk("text", { x: x + bw * 0.38, y: H - 5, fill: _CMUT, "font-size": 7, "text-anchor": "middle" }, labels[i]));
  });
}
// DAILY-TREND chart shared by the per-day telemetry panels (rollbacks, txs, fees, miners, peers):
// columns per UTC day — one series plain, two stacked — with the 7-day trailing average of the daily
// total as a 2px gold line (opts.trend:false skips it, e.g. where a gold series would collide).
// Discrete daily events want columns, not a bare line faking continuity across the zero days. A day
// the sampler never observed (null) draws NOTHING — "not measured" must look different from a
// measured 0. Each day gets an invisible full-height hover strip carrying a native <title> tooltip,
// so the hit target is the column, not the (often 0px) bar. series: [{values, color, name?}];
// names double as an in-chart legend when there are 2 series. opts.marks = {values, color, name}
// overlays a per-day horizontal tick at each value (e.g. the deepest single reorg atop the day's
// total blocks — same "blocks" axis, and a subset so it never overshoots the column); a null value
// draws no mark ("not measured"), distinct from a measured 0.
function dailyTrendChart(id, dates, series, opts) {
  opts = opts || {}; const svg = _svgClear(id); if (!svg) return;
  const W = 320, H = 120, padL = 34, padB = 16, padT = 8, padR = 6;
  const n = dates.length;
  if (!n) { svg.appendChild(_mk("text", { x: W / 2, y: H / 2, fill: _CMUT, "font-size": 11, "text-anchor": "middle" }, i18("stats.nodata", "no data yet"))); return; }
  const tot = dates.map((_, i) => series.some((s) => s.values[i] != null)
    ? series.reduce((a, s) => a + (s.values[i] || 0), 0) : null);
  const marks = opts.marks;
  // opts.max pins the domain (percent gauges live on a fixed 0-100 — rescaling to the data would
  // turn a steady 97% into fake drama); otherwise the domain follows the data (and any marks, which
  // share the axis but can in principle exceed the stacked total)
  const max = opts.max || Math.max(1e-9, ...tot.filter((v) => v != null),
    ...(marks ? marks.values.filter((v) => v != null) : []), 1);
  const bw = (W - padL - padR) / n;
  const Y = (v) => H - padB - (v / max) * (H - padB - padT);
  const fmt = opts.fmt || ((v) => String(Math.round(v)));
  for (const frac of [0, 1]) {
    svg.appendChild(_mk("line", { x1: padL, y1: Y(frac * max), x2: W - padR, y2: Y(frac * max), stroke: _CGRID, "stroke-width": 1 }));
    svg.appendChild(_mk("text", { x: padL - 3, y: Y(frac * max) + 3, fill: _CMUT, "font-size": 8, "text-anchor": "end" }, fmt(frac * max)));
  }
  const step = Math.ceil(n / 6);
  dates.forEach((d, i) => {
    const x = padL + i * bw;
    if (tot[i] != null) {
      let y0 = H - padB;
      for (const s of series) {
        const v = s.values[i] || 0;
        if (v > 0) {
          const y1 = y0 - (v / max) * (H - padB - padT);
          svg.appendChild(_mk("rect", { x: x + bw * 0.12, y: y1, width: bw * 0.76, height: y0 - y1, fill: s.color, rx: 2 }));
          y0 = y1;
        }
      }
    }
    if (marks && marks.values[i] != null && marks.values[i] > 0) {   // deepest-reorg tick atop the column
      const my = Y(marks.values[i]);
      svg.appendChild(_mk("line", { x1: x + bw * 0.12, y1: my, x2: x + bw * 0.88, y2: my,
        stroke: marks.color, "stroke-width": 2, "stroke-linecap": "round" }));
    }
    const markTip = marks && marks.values[i] != null ? ` · ${marks.name || ""} ${fmt(marks.values[i])}` : "";
    const hit = _mk("rect", { x, y: padT, width: bw, height: H - padB - padT, fill: "transparent" });
    hit.appendChild(_mk("title", {}, tot[i] == null ? `${d}: —`
      : (series.length > 1 ? `${d}: ` + series.map((s) => `${s.name || ""} ${fmt(s.values[i] || 0)}`).join(" · ")
      : `${d}: ${fmt(tot[i])}`) + markTip));
    svg.appendChild(hit);
    if (i % step === 0 || i === n - 1)
      svg.appendChild(_mk("text", { x: x + bw / 2, y: H - 5, fill: _CMUT, "font-size": 7, "text-anchor": "middle" }, String(d).slice(5)));
  });
  // legend — mandatory once identity isn't the title's alone: every named series, then the mark
  // overlay (drawn as a short line swatch so its tick shape reads distinct from the column blocks).
  const legend = series.filter((s) => s.name).map((s) => ({ color: s.color, name: s.name, tick: false }))
    .concat(marks && marks.name ? [{ color: marks.color, name: marks.name, tick: true }] : []);
  if (legend.length > 1) legend.forEach((s, si) => {
    const lx = padL + 6 + si * 78;
    if (s.tick)
      svg.appendChild(_mk("line", { x1: lx, y1: padT + 5, x2: lx + 8, y2: padT + 5, stroke: s.color, "stroke-width": 2, "stroke-linecap": "round" }));
    else
      svg.appendChild(_mk("rect", { x: lx, y: padT + 1, width: 8, height: 8, fill: s.color, rx: 2 }));
    svg.appendChild(_mk("text", { x: lx + 11, y: padT + 8, fill: _CMUT, "font-size": 8 }, s.name || ""));
  });
  if (opts.trend !== false) {
    const pts = [];                                           // 7-day trailing average over OBSERVED days only
    tot.forEach((v, i) => {
      if (v == null) return;
      const w = tot.slice(Math.max(0, i - 6), i + 1).filter((x) => x != null);
      pts.push(`${(padL + i * bw + bw / 2).toFixed(1)},${Y(w.reduce((a, b) => a + b, 0) / w.length).toFixed(1)}`);
    });
    if (pts.length > 1) svg.appendChild(_mk("polyline", { points: pts.join(" "),
      fill: "none", stroke: _CGOLD, "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }));
  }
}
function hbarChart(id, rows, opts) {
  opts = opts || {}; const svg = _svgClear(id); if (!svg) return;
  // Three fixed columns so nothing is ragged or overlaps: [label] [bar] [value(right-aligned)]. The label is
  // hard-clipped to its column so a long address can never paint over the bars.
  const W = 320, rowH = 18, padT = 5, labelW = 66, gap = 4, valueW = 46, barX = labelW + gap;
  const barMax = W - barX - valueW;              // the bar can never reach into the value column
  const n = rows.length;
  if (!n) { svg.appendChild(_mk("text", { x: W / 2, y: 20, fill: _CMUT, "font-size": 11, "text-anchor": "middle" }, i18("stats.nodata", "no data yet"))); return; }
  svg.setAttribute("viewBox", `0 0 ${W} ${padT * 2 + n * rowH}`);
  // one clipPath the label text is rendered inside, so overflow is cut at the column edge
  const cp = _mk("clipPath", { id: id + "_lc" });
  cp.appendChild(_mk("rect", { x: 0, y: 0, width: labelW, height: padT * 2 + n * rowH }));
  svg.appendChild(cp);
  const max = Math.max(1e-9, ...rows.map((r) => r.value));
  rows.forEach((r, i) => {
    const cy = padT + i * rowH + rowH / 2;
    const bw = Math.max(1, (r.value / max) * barMax);
    svg.appendChild(_mk("text", { x: 2, y: cy + 3, fill: _CMUT, "font-size": 8.5, "clip-path": `url(#${id}_lc)` }, r.label));
    svg.appendChild(_mk("rect", { x: barX, y: cy - (rowH - 8) / 2, width: bw, height: rowH - 8, fill: opts.color || _CACC, rx: 2 }));
    svg.appendChild(_mk("text", { x: W - 2, y: cy + 3, fill: "#cdd7e0", "font-size": 8.5, "text-anchor": "end" }, opts.fmt ? opts.fmt(r.value) : String(r.value)));
  });
}
function laneBar(id, open, bonded) {
  const svg = _svgClear(id); if (!svg) return;
  const W = 320, total = Math.max(1, open + bonded);
  const ow = (open / total) * (W - 8), bw = (bonded / total) * (W - 8);
  svg.appendChild(_mk("rect", { x: 4, y: 8, width: Math.max(0, ow), height: 20, fill: _CACC, rx: 3 }));
  svg.appendChild(_mk("rect", { x: 4 + ow, y: 8, width: Math.max(0, bw), height: 20, fill: _CGOLD, rx: 3 }));
  svg.appendChild(_mk("text", { x: 4, y: 45, fill: _CACC, "font-size": 10 }, `${i18("lane.open", "Open")}: ${open}`));
  svg.appendChild(_mk("text", { x: W - 4, y: 45, fill: _CGOLD, "font-size": 10, "text-anchor": "end" }, `${i18("lane.bonded", "Savings")}: ${bonded}`));
}

const _CRED = "#ff5d5d";
async function renderGeoMap() {
  // Peer world map (same equirectangular projection as the /static/world.svg backdrop: x=lon+180, y=90-lat).
  // Geolocation is done SERVER-side by the relay (/geo_peers, TTL-cached) — the browser never talks to the
  // http-only geo API, and the page stays free of external hosts.
  const svg = _svgClear("chartGeo"); if (!svg) return;
  const legend = $("geoLegend"), ctry = $("geoCountries");
  if (legend) legend.innerHTML = "";
  if (ctry) ctry.textContent = "";
  let g = null;
  try { g = await (await fetch(relayBase() + "/geo_peers", { cache: "no-store" })).json(); } catch {}
  // remember ip -> country for the NODES table (same server-side lookup, no second round trip)
  if (g && Array.isArray(g.points)) {
    state._geoCC = state._geoCC || {};
    for (const pt of g.points) if (pt && pt.ip && pt.cc) state._geoCC[pt.ip] = { cc: pt.cc, country: pt.country, city: pt.city };
  }
  const W = 640, H = 320;
  const img = _mk("image", { x: 0, y: 0, width: W, height: H, href: "/static/world.svg", preserveAspectRatio: "none" });
  img.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", "/static/world.svg"); // legacy engines
  svg.appendChild(img);
  for (let lon = -150; lon <= 150; lon += 30) { const x = ((lon + 180) / 360 * W).toFixed(1); svg.appendChild(_mk("line", { x1: x, y1: 0, x2: x, y2: H, stroke: _CGRID, "stroke-opacity": 0.6 })); }
  for (let lat = -60; lat <= 60; lat += 30) { const y = ((90 - lat) / 180 * H).toFixed(1); svg.appendChild(_mk("line", { x1: 0, y1: y, x2: W, y2: y, stroke: _CGRID, "stroke-opacity": 0.6 })); }
  const pts = (g && g.points) || [];
  if (!pts.length) {
    const msg = g && g.status === "computing" ? i18("stats.geoComputing", "locating peers… (check back in a minute)") : i18("stats.nodata", "no data yet");
    svg.appendChild(_mk("text", { x: W / 2, y: H / 2, fill: _CMUT, "font-size": 12, "text-anchor": "middle" }, msg));
    return;
  }
  const COL = { connected: _CACC, known: _CMUT, unreachable: _CRED };
  // unreachable drawn last (on top) so they're never hidden under a connected dot at the same location
  const order = { connected: 0, known: 1, unreachable: 2 };
  pts.slice().sort((a, b) => (order[a.status] || 0) - (order[b.status] || 0)).forEach((p) => {
    const x = ((p.lon + 180) / 360 * W).toFixed(1), y = ((90 - p.lat) / 180 * H).toFixed(1);
    const st = p.status || "connected", c = COL[st] || _CACC, r = st === "connected" ? 4 : 3;
    svg.appendChild(_mk("circle", { cx: x, cy: y, r: r + 4, fill: c, "fill-opacity": 0.16 }));
    const dot = _mk("circle", { cx: x, cy: y, r: r, fill: c, "fill-opacity": st === "known" ? 0.6 : 0.95, stroke: "#0b1016", "stroke-width": 0.5 });
    dot.appendChild(_mk("title", {}, `${st} · ${(p.city ? p.city + ", " : "") + (p.country || "?")} — ${p.ip}`));
    svg.appendChild(dot);
  });
  const sc = (g && g.status_counts) || {};
  if (legend) {
    const sw = (color, label, n) => {
      const s = document.createElement("span"); s.style.marginRight = "14px";
      const d = document.createElement("span");
      d.style.cssText = `display:inline-block;width:9px;height:9px;border-radius:50%;background:${color};margin-right:5px`;
      s.appendChild(d); s.appendChild(document.createTextNode(`${label}: ${n}`)); return s;
    };
    legend.appendChild(sw(_CACC, i18("stats.geoConnected", "Connected"), sc.connected || 0));
    legend.appendChild(sw(_CMUT, i18("stats.geoKnown", "Known"), sc.known || 0));
    legend.appendChild(sw(_CRED, i18("stats.geoUnreachable", "Unreachable"), sc.unreachable || 0));
  }
  if (ctry && g.countries && g.countries.length) {
    ctry.textContent = g.countries.slice(0, 10).map((c) => `${c.country || c.cc || "?"} ${c.count}`).join(" · ");
  }
}

// NETWORK NODES: one row per peer (+ this relay) from the cached /status_pool — what each is running
// (version/commit), its protocol, chain, height, weight, uptime, and whether an update is available.
function _uptime(sec) {
  sec = Number(sec) || 0;
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}
/** an IP shortened for a narrow table: keep the tail that actually distinguishes peers (full IP on hover).
 * IPv4 -> last two octets; IPv6 -> last two groups (2001:b07:…:fea2:7bae was rendered FULL, blowing the
 * node-table layout — reported 2026-08-23). */
function _shortIp(ip) {
  const v = String(ip);
  const m = v.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) return "\u2026" + m[3] + "." + m[4];
  if (v.includes(":")) {
    const g = v.split(":").filter(Boolean);
    if (g.length >= 2) return "\u2026" + g[g.length - 2] + ":" + g[g.length - 1];
  }
  return v;
}

/**
 * _ccFlag(ip): the peer's country as a drawn flag. Emoji flags were tried first and are useless here —
 * they are regional-indicator pairs and Windows has no glyphs for them, so it prints "NL" as text. These
 * are inline SVG (static/flags.js), with a two-letter badge for countries we have not drawn.
 */
function _ccFlag(ip) {
  const g = (state._geoCC || {})[ip];
  if (!g || !g.cc || g.cc.length !== 2) return "";
  const where = [g.city, g.country].filter(Boolean).join(", ").replace(/"/g, "&quot;");
  const svg = flagSvg(g.cc) || ccBadge(g.cc);
  return '<span title="' + where + '" style="margin-right:5px">' + svg + "</span>";
}

/**
 * _nodeType(st): what a peer IS, as opposed to which commit it runs — "archive" keeps every block body,
 * "rolling" prunes bodies past its retention window. Snapshot-bootstrapped nodes are flagged too, since a
 * node can be archive-configured yet still lack history from before the snapshot it started from, which
 * is exactly the distinction that matters when you are working out who can serve old blocks.
 */
function _nodeType(st) {
  const t = st && st.node_type;
  const snap = st && st.snapshot_height ? ' <span class="mono faint" title="' +
    i18("stats.ndSnapTip", "bootstrapped from a snapshot — no block bodies from before it") + '">snap</span>' : "";
  if (t === "rolling") {
    // Number(): a peer-supplied string here went into innerHTML verbatim (review 2026-09-25) — only digits render
    const ret = Number(st.history_retention);
    const n = Number.isFinite(ret) && ret > 0 ? " " + (ret >= 1000 ? Math.round(ret / 1000) + "k" : Math.round(ret)) : "";
    return '<span title="' + i18("stats.ndRollingTip", "prunes block bodies past its retention window") + '">'
      + i18("stats.ndRolling", "rolling") + n + "</span>" + snap;
  }
  if (t === "archive") {
    return '<span title="' + i18("stats.ndArchiveTip", "keeps every block body") + '">'
      + i18("stats.ndArchive", "archive") + "</span>" + snap;
  }
  return '<span class="faint" title="' + i18("stats.ndTypeUnknownTip", "this node does not report its type") + '">?</span>' + snap;
}

function _verShort(st) {
  // prefer the trailing "-g<commit>" or the short running_commit; keep it compact
  const v = String(st.version || "");
  const m = v.match(/(alpha[.\-][\w.]+)/i);
  const tag = m ? m[1] : (st.running_commit ? st.running_commit.slice(0, 10) : "?");
  return tag;
}
async function renderNodes() {
  const box = $("nodesTable"), sub = $("nodesSub");
  if (!box) return;
  // the layout below is chosen from the viewport width, so a rotate/resize has to repaint it once
  if (!renderNodes._mq && typeof window !== "undefined" && window.matchMedia) {
    renderNodes._mq = window.matchMedia("(max-width: 620px)");
    const on = () => renderNodes().catch(() => {});
    if (renderNodes._mq.addEventListener) renderNodes._mq.addEventListener("change", on);
    else if (renderNodes._mq.addListener) renderNodes._mq.addListener(on);
  }
  let pool = {}, self = null;
  try { const d = await (await fetch(relayBase() + "/status_pool", { cache: "no-store" })).json(); pool = d.status_pool || d || {}; } catch {}
  try { self = await (await fetch(relayBase() + "/status", { cache: "no-store" })).json(); } catch {}
  const rows = [];
  if (self) rows.push(["★ this relay", self, true]);
  for (const [ip, st] of Object.entries(pool)) if (st && typeof st === "object") rows.push([ip, st, false]);
  if (!rows.length) {
    // a transient fetch failure (relay busy) must not wipe a table that was fine 15 s ago — keep the last
    // rows and say they are stale; "no data yet" is only for a panel that never had any
    if (box.querySelector("table")) { if (sub) sub.textContent = i18("stats.stale", "refresh failed — showing the last snapshot"); return; }
    box.innerHTML = "<span class='faint small'>" + i18("stats.nodata", "no data yet") + "</span>"; if (sub) sub.textContent = ""; return;
  }
  // sort: self first, then by weight desc
  rows.sort((a, b) => (b[2] - a[2]) || ((b[1].latest_block_weight || 0) - (a[1].latest_block_weight || 0)));
  const th = (t) => `<th style="text-align:left;padding:4px 5px;color:var(--dim,#7c8b9a);font-weight:600;font-size:10.5px;white-space:nowrap">${t}</th>`;
  const td = (t, extra) => `<td style="padding:4px 5px;font-size:11.5px;white-space:nowrap;${extra || ""}">${t}</td>`;
  // REFERENCE COMMIT for "is this node behind?". It used to trust each peer's OWN update_available flag,
  // which every node computes from its own cached view of origin/main — so two nodes on the SAME commit
  // disagreed (one had refreshed its cache and said "behind", the other hadn't and said "fine"), and a
  // node reporting no version at all showed a ✓ it had not earned. Decide it HERE, from one reference, so
  // the same commit always gets the same verdict: prefer our own node's view of main, else the newest
  // main any peer has seen. When nobody knows main we say so instead of implying everyone is current.
  let latestMain = (self && self.latest_main) || null;
  if (!latestMain) {
    for (const [, st] of Object.entries(pool)) if (st && st.latest_main) { latestMain = st.latest_main; break; }
  }
  const sameCommit = (a, b) => !!(a && b) && (a === b || a.startsWith(b) || b.startsWith(a));
  // Proto and Chain are the same for every healthy peer, so showing them always just made the table wide
  // enough to need a horizontal scrollbar. They are only worth a column when something actually DISAGREES
  // — which is exactly when you need to see them, and they are already coloured red in that case.
  const showOdd = !!self && rows.some(([, st]) => st.protocol !== self.protocol || (st.chain_id || "?") !== self.chain_id);
  let onLatest = 0;
  // BRANCH IDENTIFICATION (2026-08-21). Height alone hid a split: 7 nodes at 13208 and 3 at 13206 read
  // as "propagation lag" while both sides were frozen for 73 min on different chains. The tip hash IS
  // the branch. Majority tip = the hash most nodes advertise (ties → heavier). Verdict per node:
  //   ● same hash as the majority                 → on the majority branch
  //   ✕ same height, different hash               → a FORK, no ambiguity
  //   ▲ lower height                              → behind by k (lag OR an unresolved split — the
  //                                                  subline's distinct-tip list tells them apart)
  //   ◆ higher height                             → ahead of the majority by k
  const tips = {};
  for (const [, st] of rows) {
    const h = st.latest_block_hash; if (!h) continue;
    const t = tips[h] || (tips[h] = { n: 0, height: st.latest_block_height, weight: st.latest_block_weight || 0 });
    t.n++;
  }
  const tipList = Object.entries(tips).sort((a, b) => (b[1].n - a[1].n) || (b[1].weight - a[1].weight));
  const majHash = tipList.length ? tipList[0][0] : null;
  const majHeight = majHash ? tips[majHash].height : null;
  // CONVERGENT OR FORKED — RESOLVED, not guessed. Two tips at different heights say nothing by hash
  // alone: 13331/f5d6 under 13332/06b5 is either the parent (catching up) or another branch. So ask
  // the relay for ITS hash at each distinct tip height (/get_block?number=&hash_only=1 — an index read):
  //   same hash  → that tip is a PREFIX of the relay's chain → converging
  //   different  → a different block at the same height      → FORKED
  //   above the relay's tip → cannot be verified from here   → "ahead of relay"
  // The reference is the relay the wallet is talking to, and the subline says so.
  const relayH = self && self.latest_block_height != null ? self.latest_block_height : null;
  const relayHash = self && self.latest_block_hash;
  const verdictByTip = {};
  await Promise.all(tipList.map(async ([h, t]) => {
    if (h === relayHash) { verdictByTip[h] = "same"; return; }
    if (relayH == null || t.height == null) { verdictByTip[h] = "unknown"; return; }
    if (t.height > relayH) { verdictByTip[h] = "ahead"; return; }
    try {
      const r = await (await fetch(relayBase() + `/get_block?number=${t.height}&hash_only=1`, { cache: "no-store" })).json();
      const ours = r && (r.block_hash || (r.data && r.data.block_hash));
      verdictByTip[h] = !ours ? "unknown" : ours === h ? "prefix" : "fork";
    } catch { verdictByTip[h] = "unknown"; }
  }));
  const branchOf = (st) => {
    const h = escapeHtml(String(st.latest_block_hash || ""));   // peer-supplied: escaped before any markup (2026-09-25)
    if (!h) return [`<span class="faint">?</span>`, ""];
    const d = (st.latest_block_height != null && relayH != null) ? st.latest_block_height - relayH : 0;
    const v = verdictByTip[h];
    const g = (sym, col, word, extra) =>
      [`<span title="${word} · ${h}" style="color:${col}">${sym}</span><span class="mono" title="${h}">${h.slice(0, 4)}</span>${extra || ""}`,
       v === "fork" ? `color:${_CRED}` : ""];
    if (v === "same")   return g("●", _CGRN, i18("stats.brSame", "same tip as this relay"));
    if (v === "prefix") return g("●", _CGRN, i18("stats.brConv", "converging — a prefix of this relay's chain"), `<span class="faint">${d}</span>`);
    if (v === "fork")   return g("✕", _CRED, i18("stats.brFork", "FORKED — a different block at this height"), `<b>!</b>`);
    if (v === "ahead")  return g("◆", "var(--acc,#3aa0ff)", i18("stats.brAhead", "ahead of this relay — not verifiable yet"), `<span class="faint">+${d}</span>`);
    return g("?", "inherit", "unknown");
  };
  const forked = rows.filter(([, st]) => verdictByTip[st.latest_block_hash] === "fork").length;
  // CHECKPOINT = a hash at a height every node shares (the snapshot checkpoint), so it identifies a fork
  // that predates the tip even when heights differ. Majority per checkpoint height; a minority hash at
  // the SAME checkpoint height is a fork older than that checkpoint — unambiguous, shown red.
  const ckp = {};
  for (const [, st] of rows) {
    if (st.snapshot_hash == null || st.snapshot_height == null) continue;
    const k = st.snapshot_height + "/" + st.snapshot_hash;
    ckp[k] = (ckp[k] || 0) + 1;
  }
  const ckpMajByHeight = {};
  for (const [k, n] of Object.entries(ckp)) {
    const [h, hash] = k.split("/");
    if (!ckpMajByHeight[h] || ckpMajByHeight[h].n < n) ckpMajByHeight[h] = { hash, n };
  }
  const checkpointOf = (st) => {
    if (st.snapshot_hash == null || st.snapshot_height == null) return [`<span class="faint">?</span>`, ""];
    const maj = ckpMajByHeight[st.snapshot_height];
    const bad = maj && maj.hash !== st.snapshot_hash;
    const _sh = escapeHtml(String(st.snapshot_hash)), _sn = Number(st.snapshot_height) || 0;   // peer-supplied (2026-09-25)
    return [`<span class="mono" title="${_sh}">${_sn}/${_sh.slice(0, 6)}</span>`
            + (bad ? ` <span style="color:${_CRED}">✕ fork</span>` : ""), bad ? `color:${_CRED}` : ""];
  };
  const ckpForked = rows.filter(([, st]) => checkpointOf(st)[1]).length;
  const showWeight = new Set(rows.map(([, st]) => st.latest_block_weight)).size > 1;
  const showCkp = Object.keys(ckp).length > 1;   // a column only when it carries information; else the subline states it
  const ckpUniform = Object.keys(ckp).length === 1 ? Object.keys(ckp)[0] : null;
  // PHONE LAYOUT: eight nowrap columns cannot fit ~360px, and the two ways a table can respond to that are
  // both bad — a horizontal scrollbar (stats hidden off-screen behind a swipe) or letting it overflow the
  // card. So below NARROW_PX the same data is rendered as one stacked block per node instead: identity +
  // action on top, the numbers as a second wrapping line. Nothing is dropped, nothing scrolls sideways.
  const narrow = typeof window !== "undefined" && window.matchMedia
    && window.matchMedia("(max-width: 620px)").matches;
  const body = rows.map(([label, st, isSelf]) => {
    const commit = st.running_commit || null;
    // behind = we have a reference AND we know what this node runs AND they differ. Unknown stays unknown.
    const known = !!(latestMain && commit);
    const upd = known && !sameCommit(commit, latestMain);
    if (known && !upd) onLatest++;
    const chain = st.chain_id || "?";
    const chainBad = self && chain !== self.chain_id;
    const protoBad = self && st.protocol !== self.protocol;
    const ver = _verShort(st) + (st.running_commit ? ` <span class="mono faint">${st.running_commit.slice(0, 8)}</span>` : "");
    // an Update button appears ONLY for a node that is behind (update_available); harmless + permissionless
    // (it just triggers that node's /update). Self hits the same-origin /update; a peer is proxied via
    // /update_peer (the browser can't reach a peer's plain-http endpoint from this https page).
    const act = upd
      ? `<button class="node-upd" data-upd="${isSelf ? "" : encodeURIComponent(label)}" title="${i18("stats.ndUpdate", "Update")}" aria-label="${i18("stats.ndUpdate", "Update")}" style="padding:2px 7px;font-size:13px;line-height:1.2;border:1px solid var(--acc,#3aa0ff);border-radius:7px;background:transparent;cursor:pointer">⬆</button>`
      : known ? `<span class="faint" style="font-size:11px" title="${i18("stats.ndCurrent", "running the newest commit we know of")}">✓</span>`
              : `<span class="faint" style="font-size:11px" title="${i18("stats.ndUnknownTip", "This node does not report which commit it runs, or nobody here knows the newest one — so we cannot tell whether it is up to date.")}">—</span>`;
    // Height = the TIP, not finalized: finality legitimately trails the tip (by up to the finality
    // depth), so showing finalized here made every healthy node look ~dozens of blocks "behind" — twice
    // mistaken for a sync problem. Finalized stays visible on hover. No fallback for nodes that don't
    // advertise a tip height: consensus changes ship with no backward compatibility — the fleet updates,
    // and a node that cannot is already broken in ways a display shim would only paper over.
    const height = st.latest_block_height != null
      ? `<span title="${i18("stats.ndFinalized", "finalized")}: ${st.finalized_height != null ? st.finalized_height : "?"}">${st.latest_block_height}</span>`
      : "?";
    const weight = `${st.latest_block_weight != null ? (st.latest_block_weight / 1e6).toFixed(2) + "M" : "?"}`;
    const [branch, branchStyle] = branchOf(st);
    const who = _ccFlag(label) + `<span class="mono" title="${label}">`
      + (isSelf ? `<b>${_shortIp(label)}</b>` : _shortIp(label)) + "</span>";
    const [ckpCell, ckpStyle] = checkpointOf(st);
    const oddCells = [];
    if (showOdd) oddCells.push([`p${st.protocol != null ? st.protocol : "?"}`, protoBad ? `color:${_CRED}` : ""],
                               [chain, chainBad ? `color:${_CRED}` : `color:${_CGRN}`]);
    if (showCkp) oddCells.push([ckpCell, ckpStyle]);
    if (narrow) {
      // stat chips carry their own label, because without a header row "15988 · 5.41M · 2h" is unreadable
      const chip = (k, v, extra) => `<span style="white-space:nowrap;${extra || ""}"><span class="faint">${k}</span> ${v}</span>`;
      return `<div style="padding:6px 4px;border-bottom:1px solid var(--line,#1c2530)${isSelf ? ";background:rgba(58,160,255,.08)" : ""}">`
        + `<div style="display:flex;align-items:center;gap:6px;font-size:12px">`
        + `<span style="flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${who}`
        + ` <span class="faint">${_nodeType(st)}</span></span>`
        + `<span style="flex:0 0 auto">${act}</span></div>`
        + `<div style="display:flex;flex-wrap:wrap;gap:4px 10px;font-size:11px;margin-top:2px">`
        + chip(i18("stats.ndVersion", "Version"), ver + (upd ? ` <span style="color:${_CGOLD}">⬆</span>` : ""))
        + oddCells.map(([t, ex]) => chip("", t, ex)).join("")
        + chip(i18("stats.ndHeight", "Height"), height)
        + chip(i18("stats.ndBranch", "Branch"), branch, branchStyle)
        + chip(i18("stats.ndWeight", "Weight"), weight)
        + chip(i18("stats.ndUptime", "Uptime"), _uptime(st.reported_uptime))
        + "</div></div>";
    }
    return "<tr" + (isSelf ? ' style="background:rgba(58,160,255,.08)"' : "") + ">"
      + td(who)
      + td(ver + (upd ? ` <span title="update available" style="color:${_CGOLD}">⬆</span>` : ""))
      + td(_nodeType(st))
      + oddCells.map(([t, ex]) => td(t, ex)).join("")
      + td(height)
      + td(branch, branchStyle)
      + (showWeight ? td(weight) : "")
      + td(_uptime(st.reported_uptime))
      + td(act)
      + "</tr>";
  }).join("");
  box.innerHTML = narrow ? body
    : `<table style="width:100%;border-collapse:collapse;table-layout:auto">   <!-- no min-width: the table FITS the card; columns that carry no information are dropped instead -->
    <thead><tr style="border-bottom:1px solid var(--line,#1c2530)">
      ${th(i18("stats.ndNode", "Node"))}${th(i18("stats.ndVersion", "Version"))}${th(i18("stats.ndType", "Type"))}
      ${showOdd ? th(i18("stats.ndProto", "Proto")) + th(i18("stats.ndChain", "Chain")) : ""}${showCkp ? th(i18("stats.ndCheckpoint", "Checkpoint")) : ""}
      ${th(i18("stats.ndHeight", "Height"))}${th(i18("stats.ndBranch", "Branch"))}${showWeight ? th(i18("stats.ndWeight", "Weight")) : ""}${th(i18("stats.ndUptime", "Uptime"))}${th("")}
    </tr></thead><tbody>${body}</tbody></table>`;
  box.querySelectorAll(".node-upd").forEach((b) => b.onclick = async () => {
    const ip = b.dataset.upd ? decodeURIComponent(b.dataset.upd) : "";
    // icons, not words — this column sits at the end of an already-wide row
    b.disabled = true; b.textContent = "🔄"; b.title = i18("stats.ndUpdating", "updating…");
    try {
      const url = ip ? `/update_peer?target=${encodeURIComponent(ip)}` : "/update";
      const r = await (await fetch(relayBase() + url, { cache: "no-store" })).json();
      const st = r.status || "?";
      b.textContent = st === "updated" ? "✅" : st === "up_to_date" ? "✓" : "⚠";
      b.title = st === "updated" ? i18("stats.ndSent", "updating ✓")
        : st === "up_to_date" ? i18("stats.ndCurrent", "running the newest commit we know of") : st;
      setTimeout(() => renderNodes().catch(() => {}), 4000);   // reflect the new state shortly after
    } catch (e) { b.disabled = false; b.textContent = "↻"; b.title = i18("stats.ndFailed", "failed — retry"); }
  });
  if (sub) {
    const vName = { same: i18("stats.brSame", "same"), prefix: i18("stats.brConv", "converging"), fork: i18("stats.brFork", "FORKED"),
                    ahead: i18("stats.brAhead", "ahead of relay"), unknown: "?" };
    const tipsTxt = tipList.length > 1
      ? " · " + tipList.length + " " + i18("stats.ndTips", "distinct tips vs this relay's chain") + ": "
        + tipList.map(([h, t]) => `${t.height}/${h.slice(0, 6)} ×${t.n} ${vName[verdictByTip[h]] || "?"}`).join(", ")
        + (forked ? " · " + i18("stats.ndForked", "{f} node(s) FORKED", { f: forked })
           : tipList.some(([h]) => verdictByTip[h] === "ahead" || verdictByTip[h] === "unknown")
             ? " · " + i18("stats.ndNoFork", "no fork among verifiable tips")
             : " · " + i18("stats.ndConv", "all convergent"))
        + (ckpForked ? " · " + i18("stats.ndCkpForked", "{f} on a different checkpoint hash", { f: ckpForked }) : "")
      : " · " + i18("stats.ndOneTip", "all on one tip");
    const idTxt = (!showOdd && self && self.chain_id ? " · " + self.chain_id : "")
      + (ckpUniform ? " · " + i18("stats.ndCkpAll", "checkpoint") + " " + ckpUniform.split("/")[0] + "/" + ckpUniform.split("/")[1].slice(0, 6) + " ×" + rows.length : "");
    sub.textContent = i18("stats.nodesSub", "{n} nodes seen · {u} on the latest code · newest main {m}",
      { n: rows.length, u: onLatest, m: latestMain ? String(latestMain).slice(0, 8) : "—" }) + idTxt + tipsTxt;
    sub.style.color = (forked || ckpForked) ? _CRED : "";   // propagation shows several tips 1 block apart; only a same-height hash conflict is alarming
  }
}

// zkVM EXEC-LAYER (L2) vitals on the Stats tab: how far the exec cursor trails the L1 tip, contract count,
// and the checkpoint the bonded quorum has settled to L1. The exec layer applies blobs at FINALITY, so a
// STEADY delay of ~the finality window is health — a GROWING one means the exec node is stalling. Fail-soft:
// the exec node may be down or syncing; render what we can. /exec/root never computes a provisional root
// (the 20s-freeze lesson), so this poll is cheap for the exec node.
async function renderExecStats(tip, tipTs) {
  const grid = $("execStatsGrid"), rootEl = $("execRootLine");
  if (!grid) return;
  let ex = null, settled = null, st = null;
  try { ex = await (await fetch(execBase() + "/exec/root", { cache: "no-store" })).json(); } catch (e) {}
  try { settled = await (await fetch(relayBase() + "/get_settled", { cache: "no-store" })).json(); } catch (e) {}
  try { st = await (await fetch(relayBase() + "/status", { cache: "no-store" })).json(); } catch (e) {}
  grid.innerHTML = "";
  if (rootEl) rootEl.textContent = "";
  // cls tints the value: "ok" (green) when the delay sits at the finality window, "warn" (amber) if it grows.
  const chip = (label, val, title, cls) => { const d = document.createElement("div"); d.className = "stat"; if (title) d.title = title; d.innerHTML = `<div class="label"></div><div class="value sm"></div>`; d.children[0].textContent = label; d.children[1].textContent = val; if (cls) d.children[1].classList.add(cls); grid.appendChild(d); };
  if (!ex || typeof ex.cursor !== "number" || ex.cursor < 0) {
    chip(i18("stats.execHeight", "Exec height"), ex ? "syncing…" : i18("stats.execDown", "exec node unreachable"));
    return;
  }
  chip(i18("stats.execHeight", "Exec height"), String(ex.cursor),
       i18("stats.execHeightTip", "the last L1 block the execution layer has applied"));
  if (typeof tip === "number") {
    const lag = Math.max(0, tip - ex.cursor);
    // The finality WINDOW = tip − finalized (read live off L1, no hardcoded constant). The exec layer
    // applies blobs only once their block is final, so a HEALTHY delay equals this window (currently 45).
    // Show it as lag/window: green while at the window, amber only if the delay grows past it.
    const fin = st && typeof st.finalized_height === "number" ? st.finalized_height : null;
    const win = (fin != null && tip >= fin) ? (tip - fin) : null;
    let val, cls;
    if (win != null) {
      val = lag + " / " + win;
      cls = lag > win + Math.max(3, Math.round(win * 0.2)) ? "warn" : "ok";
    } else {
      val = i18("stats.execDelayVal", "{n} blocks", { n: lag });
    }
    chip(i18("stats.execDelay", "Delay behind L1"), val,
         i18("stats.execDelayTip2", "The exec layer applies each block only once it is FINAL, so this should hold steady at the finality window (tip − finalized). A steady delay is health; a growing one means the exec node is falling behind finality."),
         cls);
  }
  chip(i18("stats.execContracts", "Contracts"), String(ex.contracts ?? "—"));
  const sCur = (settled && typeof settled.exec_cursor === "number" && settled.exec_cursor >= 0) ? settled.exec_cursor : null;
  chip(i18("stats.execSettledAt", "Settled at block"), sCur != null ? String(sCur) : "—",
       i18("stats.execSettledTip", "the exec checkpoint the bonded quorum has attested on L1"));
  if (sCur != null) chip(i18("stats.execUnsettled", "Unsettled blocks"), String(Math.max(0, ex.cursor - sCur)));
  if (rootEl && ex.state_root) rootEl.textContent = i18("stats.execRootLabel", "Exec state root") + ": " + ex.state_root;
}

// REORGS/DAY panel: the relay's own reorg telemetry (/rollback_stats is node-local — each relay
// answers its own history). Columns = blocks reverted that day; a purple tick per day = the deepest
// single reorg (max consecutive blocks one burst unwound). Chart + a one-line week-over-week summary.
let _lastRollbackStats = null;   // /rollback_stats payload shared by the reorg + consensus-health panels

async function renderRollbacks() {
  const rb = await (await fetch(relayBase() + "/rollback_stats?days=30", { cache: "no-store" })).json();
  const days = (rb && rb.days) || [];
  _lastRollbackStats = rb;                 // shared with renderDivergence (same endpoint, one request)
  dailyTrendChart("chartRollbacks", days.map((d) => d.date),
    [{ values: days.map((d) => d.count), color: _CACC, name: i18("stats.rbBlocks", "blocks reverted") }],
    { marks: { values: days.map((d) => d.depth), color: _CPUR, name: i18("stats.rbDepth", "deepest reorg") } });
  const sub = $("rollbacksSub"); if (!sub || !days.length) return;
  const vals = days.map((d) => d.count), sum = (a) => a.reduce((x, y) => x + y, 0);
  const last7 = sum(vals.slice(-7)), prev7 = sum(vals.slice(-14, -7));
  const t = last7 > prev7 ? i18("stats.trendRising", "rising") : last7 < prev7 ? i18("stats.trendFalling", "falling") : i18("stats.trendFlat", "flat");
  sub.textContent = i18("stats.rbSub", "{n} in 30 days · {a} this week vs {b} the week before — trend: {t} · gold line = 7-day average",
    { n: sum(vals), a: last7, b: prev7, t });
  // deepest single reorg over the whole window — the depth marks' headline, null days ("not measured") skipped.
  const depths = days.map((d) => d.depth).filter((v) => v != null && v > 0);
  if (depths.length) sub.textContent += i18("stats.rbDepthNote", " · deepest reorg this month: {d} blocks", { d: Math.max(...depths) });
}

// CONSENSUS-HEALTH panel: state-root REJECTS (blocks refused because our as-of-parent L1 root diverged
// from the producer — the fatal-divergence signal) + EMERGENCY-mode ENTRIES (falling out of consensus into
// a rollback/resync burst), per day. Both ride /rollback_stats (node-local). A healthy fleet trends flat at
// zero; a sustained rejects spike is the fingerprint of a state fork (the betanet-8 wedge). Days predating
// this telemetry arrive null ("not measured"), drawn empty — never a fake zero.
async function renderDivergence(rb) {
  // `rb` is renderRollbacks' already-fetched /rollback_stats payload — both panels read the SAME endpoint,
  // so re-fetching it here was two identical uncached requests per Stats render.
  if (!rb) rb = await (await fetch(relayBase() + "/rollback_stats?days=30", { cache: "no-store" })).json();
  const days = (rb && rb.days) || [];
  dailyTrendChart("chartDivergence", days.map((d) => d.date),
    [{ values: days.map((d) => d.rejects), color: _CPUR, name: i18("stats.dvReject", "state-root rejects") },
     { values: days.map((d) => d.emergencies), color: _CACC, name: i18("stats.dvEmerg", "emergency entries") }]);
  const sub = $("divergenceSub"); if (!sub || !days.length) return;
  const rej = days.map((d) => d.rejects), emg = days.map((d) => d.emergencies);
  const sum = (a) => a.filter((v) => v != null).reduce((x, y) => x + y, 0);
  // MEASURED days only. daily_counts zero-fills days with no stored record, so a brand-new node (or one
  // whose telemetry file predates these counters) would otherwise read as "no rejects in 30 days —
  // consensus healthy": an affirmative claim of health for days it was not even running. Count how many
  // days actually carry a record, and scope the verdict to those.
  const measured = days.filter((d) => d.rejects != null || d.emergencies != null).length;
  sub.textContent = measured === 0
    ? i18("stats.nodata", "no data yet")
    : sum(rej) === 0
      ? i18("stats.dvHealthy", "no state-root rejects in {n} measured day(s) · {e} emergency entries", { n: measured, e: sum(emg) })
      : i18("stats.dvSpike", "⚠ {r} state-root rejects in {n} measured day(s) · {e} emergency entries — investigate /state_health across peers", { r: sum(rej), n: measured, e: sum(emg) });
}

// Shared trend-verdict sub-line for the daily panels: last 7 observed days vs the 7 before.
// mode: "sum" (event counts — weekly totals), "peak" (daily-max gauges — weekly averages),
// "low" (daily-min gauges — weekly averages, worded as the floor it is).
function _trendSub(elId, values, mode, fmt) {
  const el = $(elId); if (!el) return;
  const obs = values.filter((v) => v != null);
  if (!obs.length) { el.textContent = i18("stats.nodata", "no data yet"); return; }
  const n = values.length, wk = (lo, hi) => values.slice(Math.max(0, lo), hi).filter((v) => v != null);
  const red = (w) => (w.length ? w.reduce((x, y) => x + y, 0) / (mode === "sum" ? 1 : w.length) : 0);
  const A = red(wk(n - 7, n)), B = red(wk(n - 14, n - 7));
  const t = A > B ? i18("stats.trendRising", "rising") : A < B ? i18("stats.trendFalling", "falling") : i18("stats.trendFlat", "flat");
  const F = fmt || ((v) => String(Math.round(v * 10) / 10));
  el.textContent = mode === "sum"
    ? i18("stats.sumSub", "{n} in 30 days · {a} this week vs {b} the week before — trend: {t} · gold line = 7-day average",
        { n: F(red(obs)), a: F(A), b: F(B), t })
    : mode === "low"
    ? i18("stats.lowSub", "daily low · avg {a} this week vs {b} the week before — trend: {t}", { a: F(A), b: F(B), t })
    : i18("stats.gaugeSub", "daily peak · avg {a} this week vs {b} the week before — trend: {t}", { a: F(A), b: F(B), t });
}

// DAILY NETWORK TELEMETRY panels (relay-local /daily_stats): txs + fees per day from the sampler's
// block walk, daily-peak present miners (open vs savings, laneBar's colors) and known peers. Days
// before the sampler existed arrive as null and draw empty — "not measured", never a fake zero.
async function renderDailyStats() {
  const d = await (await fetch(relayBase() + "/daily_stats?days=30", { cache: "no-store" })).json();
  const rows = (d && d.days) || [];
  if (!rows.length) return;
  const dates = rows.map((r) => r.date);
  const txs = rows.map((r) => r.txs);
  // Split each day by transaction type (stacked). A day carries `types` {category:count}; days sampled
  // before the split shipped have types==null and draw empty (unmeasured, not a fake zero).
  const txCat = (k) => rows.map((r) => (r.types ? (r.types[k] || 0) : null));
  dailyTrendChart("chartTxDay", dates, [
    { values: txCat("transfer"), color: _CACC, name: i18("stats.txTransfer", "Transfer") },
    { values: txCat("stake"), color: _CGOLD, name: i18("stats.txStake", "Stake") },
    { values: txCat("consensus"), color: _CGRN, name: i18("stats.txConsensus", "Consensus") },
    { values: txCat("other"), color: _CPUR, name: i18("stats.txOther", "Other") },
  ]);
  _trendSub("txDaySub", txs, "sum", (v) => String(Math.round(v)));
  const fees = rows.map((r) => (r.fees == null ? null : _nadoNum(r.fees)));
  // fee volume spans decades (dust-fee days vs busy days) — adapt precision so 0.0023 never prints "0.00"
  const ffmt = (v) => (v >= 1000 ? (v / 1000).toFixed(1) + "k" : v >= 10 ? v.toFixed(0) : v >= 0.01 ? v.toFixed(2) : v > 0 ? v.toPrecision(2) : "0");
  dailyTrendChart("chartFeesDay", dates, [{ values: fees, color: _CGRN }], { fmt: ffmt });
  _trendSub("feesDaySub", fees, "sum", (v) => ffmt(v) + " NADO");
  dailyTrendChart("chartMinersDay", dates,
    [{ values: rows.map((r) => r.open), color: _CACC, name: i18("lane.open", "Open") },
     { values: rows.map((r) => r.bonded), color: _CGOLD, name: i18("lane.bonded", "Savings") }],
    { trend: false });                                       // no gold trend over gold savings columns
  _trendSub("minersDaySub", rows.map((r) => (r.open == null && r.bonded == null) ? null : (r.open || 0) + (r.bonded || 0)), "peak");
  dailyTrendChart("chartPeersDay", dates, [{ values: rows.map((r) => r.peers), color: _CPUR }]);
  _trendSub("peersDaySub", rows.map((r) => r.peers), "peak");
  // consensus-quality dailies, both on a PINNED 0-100% domain: tx volatility (mempool dissent, daily
  // peak — the inverse of the tx-pool agreement message_loop logs) and upcoming-block agreement
  // (daily low — the floor is the alarm side of an agreement gauge)
  const pfmt = (v) => Math.round(v) + "%";
  dailyTrendChart("chartVolDay", dates, [{ values: rows.map((r) => r.volatility), color: _CPUR }], { max: 100, fmt: pfmt });
  _trendSub("volDaySub", rows.map((r) => r.volatility), "peak", pfmt);
  dailyTrendChart("chartAgreeDay", dates, [{ values: rows.map((r) => r.up_agree), color: _CACC }], { max: 100, fmt: pfmt });
  _trendSub("agreeDaySub", rows.map((r) => r.up_agree), "low", pfmt);
}

async function renderStats() {
  if (!state.wallet) return;
  // The headline is built OFF-DOM and swapped in once complete: clearing it up front left the network-stats
  // row blank for the whole fetch (~1-2 s) on every 15 s live refresh — rows "disappearing and reappearing".
  const head = $("statsHeadline"); const headFrag = head ? document.createDocumentFragment() : null;
  renderGeoMap().catch(() => {});   // independent of the block charts — paint it in parallel
  renderNodes().catch(() => {});    // the network-nodes table (status_pool)
  // one /rollback_stats fetch feeds BOTH panels (reorgs + consensus health)
  renderRollbacks().then(() => renderDivergence(_lastRollbackStats)).catch(() => {});
  renderDailyStats().catch(() => {}); // relay-local daily sampler (txs/fees/miners/peers per day)
  let tip = state.latest, tipTs = null;
  try { const lb = await getLatestBlock(); if (lb && typeof lb.block_number === "number") { tip = lb.block_number; tipTs = lb.block_timestamp; } } catch {}
  renderExecStats(tip, tipTs).catch(() => {});  // zkVM L2 vitals — independent of the block charts
  const N = 16, nums = [];
  for (let i = Math.max(1, (tip || 0) - N + 1); i <= (tip || 0); i++) nums.push(i);
  const blocks = (await Promise.all(nums.map((n) =>
    fetch(relayBase() + "/get_block?number=" + n, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
  ))).filter((b) => b && typeof b.block_number === "number");
  blocks.sort((a, b) => a.block_number - b.block_number);
  const times = [], tlabels = [];
  for (let i = 1; i < blocks.length; i++) { times.push(Math.max(0, (blocks[i].block_timestamp || 0) - (blocks[i - 1].block_timestamp || 0))); tlabels.push("#" + blocks[i].block_number); }
  barChart("chartBlockTime", times, tlabels, { color: _CACC, fmt: (v) => Math.round(v) + "s" });
  barChart("chartReward", blocks.map((b) => _nadoNum(b.block_reward)), blocks.map((b) => "#" + b.block_number), { color: _CGOLD, fmt: (v) => v.toFixed(2) });
  barChart("chartTxCount", blocks.map((b) => (b.block_transactions || []).length), blocks.map((b) => "#" + b.block_number), { color: _CMUT, fmt: (v) => String(v) });
  try {
    const d = await (await fetch(relayBase() + "/get_rich_list?n=8", { cache: "no-store" })).json();
    const rows = ((d && d.rich_list) || []).slice(0, 8).map((e) => ({ label: ADDR_PRE_RE.test(e.address) ? e.address.slice(0, 8) + "…" : e.address, value: _nadoNum(e.total) }));
    hbarChart("chartWealth", rows, { color: _CGRN, fmt: (v) => (v >= 1000 ? (v / 1000).toFixed(1) + "k" : v.toFixed(1)) });
  } catch {}
  // WALLET DISTRIBUTION: how many wallets hold how much (NADO decades) + held-supply concentration.
  try {
    const w = await (await fetch(relayBase() + "/wealth_stats", { cache: "no-store" })).json();
    if (w && Array.isArray(w.buckets)) {
      const labels = ["<0.01", "0.01", "0.1", "1", "10", "100", "1k", "10k", "100k", "1M+"];
      barChart("chartHolders", w.buckets.map(Number), labels, { color: _CPUR, fmt: (v) => String(v) });
      const tot = Number(w.sum_total || 0);
      const pct = (x) => (tot > 0 ? Math.round((Number(x) * 100) / tot) : 0);
      const sub = $("holdersSub");
      if (sub) sub.textContent = i18("stats.holdersSub",
        "{n} wallets hold coins · top 10 hold {a}% · top 100 hold {b}% of held supply",
        { n: w.count || 0, a: pct(w.top10), b: pct(w.top100) });
    }
  } catch {}
  let ms = state.lastMs;
  try { ms = await getMiningStatus(state.wallet.address); } catch {}
  if (ms) laneBar("chartLanes", ms.open_registry_size || 0, ms.bonded_registry_size || 0);
  // DEVICES — what the collectors run on (operator 2026-09-13). Live bindings only in the donut: a device
  // whose lease ran out or whose account left the registry is not "representation", it is history — the
  // caption carries the all-time count so both are visible. Classes are the handles consensus binds on.
  try {
    const dv = await (await fetch(relayBase() + "/device_stats", { cache: "no-store" })).json();
    const LABEL = { "android-key": ["dev.cls.android", "Android phone"], ek: ["dev.cls.ek", "TPM chip"],
                    tpm: ["dev.cls.tpm", "Windows Hello"], webauthn: ["dev.cls.webauthn", "Security key"],
                    ledger: ["dev.cls.ledger", "Ledger"], trezor: ["dev.cls.trezor", "Trezor"] };
    const COLOR = [_CACC, _CGRN, _CGOLD, _CPUR, "#5865F2", "#e0a458"];
    const classes = Object.entries((dv && dv.classes) || {}).sort((a, b) => b[1].live - a[1].live);
    const slices = classes.map(([cls, v], i) => {
      const l = LABEL[cls] || ["dev.cls.unknown", cls];
      return { label: i18(l[0], l[1]), value: v.live, color: COLOR[i % COLOR.length] };
    });
    pieChart("chartDevices", slices);
    const sub = $("devicesSub");
    if (sub) sub.textContent = i18("stats.devicesSub", "{n} live devices vouching for collectors · {t} bound on chain in total",
      { n: (dv && dv.live_total) || 0, t: (dv && dv.bound_total) || 0 });
  } catch (e) { pieChart("chartDevices", []); }

  // REWARD DISTRIBUTION by pipeline (structural consensus split): open lane is ~20% of blocks (treasury 10 /
  // tip 20 / dividend 70), bonded ~80% (producer 70 / dividend 20 / treasury 10) -> effective network split.
  pieChart("chartRewardSplit", [
    { label: i18("stats.pipeProducer", "Bonded producer"), value: 56, color: _CACC },
    { label: i18("stats.pipeDividend", "Presence dividend"), value: 30, color: _CGRN },
    { label: i18("stats.pipeTreasury", "Treasury"), value: 10, color: _CGOLD },
    { label: i18("stats.pipeTip", "Open-lane tip"), value: 4, color: _CPUR },
  ], { fmt: (v) => v.toFixed(0) + "%" });

  // SUPPLY DISTRIBUTION (live): where the minted coins currently sit.
  try {
    const sup = await (await fetch(relayBase() + "/get_supply", { cache: "no-store" })).json();
    const total = _nadoNum(sup.total_supply || 0), treasury = _nadoNum(sup.treasury || 0);
    let div = 0, shd = 0;
    try { div = _nadoNum((await (await fetch(relayBase() + "/get_account?address=dividend", { cache: "no-store" })).json()).balance || 0); } catch {}
    try { shd = _nadoNum((await (await fetch(relayBase() + "/get_account?address=shield", { cache: "no-store" })).json()).balance || 0); } catch {}
    const circ = Math.max(0, total - treasury - div - shd);
    const fmtN = (v) => (v >= 1000 ? (v / 1000).toFixed(1) + "k" : v.toFixed(0)) + " NADO";
    pieChart("chartSupply", [
      { label: i18("stats.supCirc", "Circulating"), value: circ, color: _CACC },
      { label: i18("stats.supTreasury", "Treasury"), value: treasury, color: _CGOLD },
      { label: i18("stats.supDividend", "Dividend pool"), value: div, color: _CGRN },
      { label: i18("stats.supShield", "Shielded"), value: shd, color: _CPUR },
    ], { fmt: fmtN });
  } catch {}
  const addStat = (label, val, tipText) => { if (!head) return; const d = document.createElement("div"); d.className = "stat"; d.innerHTML = `<div class="label"></div><div class="value sm"></div>`; d.children[0].textContent = label; d.children[1].textContent = val; if (tipText) d.title = tipText; headFrag.appendChild(d); };
  addStat(i18("stats.tip", "Height"), tip != null ? tip : "—");
  if (ms) { addStat(i18("stats.present", "Present collectors"), ms.open_registry_size ?? "—"); addStat(i18("stats.bondedMiners", "Savings collectors"), ms.bonded_registry_size ?? "—"); }
  try { const pool = await (await fetch(relayBase() + "/get_account?address=dividend", { cache: "no-store" })).json(); addStat(i18("stats.pool", "Dividend pool"), rawToNado(BigInt(pool.balance || 0)) + " NADO"); } catch {}
  // LIVE consensus gauges (/daily_stats .now — relay-local): null until the quorum forms
  try {
    const now = (await (await fetch(relayBase() + "/daily_stats?days=1", { cache: "no-store" })).json()).now || {};
    const pct = (v) => (v == null ? "—" : v + "%");
    addStat(i18("stats.tipAgree", "Tip agreement"), pct(now.tip_agree),
            i18("stats.tipAgreeTip", "share of peers agreeing with the majority latest-block hash right now"));
    addStat(i18("stats.nextAgree", "Next-block consensus"), pct(now.up_agree),
            i18("stats.nextAgreeTip", "share of peers agreeing on the upcoming block's transaction set — what the fast-forward depends on"));
    addStat(i18("stats.txVol", "Tx volatility"), pct(now.volatility),
            i18("stats.txVolTip", "share of peers whose mempool disagrees with the majority right now (100% − tx-pool agreement)"));
  } catch {}
  if (head) head.replaceChildren(headFrag);   // one swap: the old values stay on screen until the new ones exist
}

/* ============================ SWAP TAB — HTLC cross-chain atomic swaps ============================ */
function _hex(u8) { return Array.from(u8).map((b) => b.toString(16).padStart(2, "0")).join(""); }
function _unhex(h) { const a = new Uint8Array(h.length / 2); for (let i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; }
async function _sha256hex(bytes) { return _hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))); }

async function swapLock() {
  if (!state.wallet) return;
  const claimant = $("swapClaimant").value.trim();
  const amtRaw = nadoToRaw($("swapAmount").value || "0");
  const blocks = Math.max(10, parseInt($("swapTimelock").value || "120", 10) || 120);
  let hashlock = $("swapHashlock").value.trim().toLowerCase(), preimageHex = null;
  if (!ADDR_RE_I.test(claimant)) { log("err", i18("swap.badClaimant", "Enter a valid claimant address.")); return; }
  if (amtRaw <= 0n) { log("err", i18("swap.badAmount", "Enter an amount to lock.")); return; }
  try {
    if (!hashlock) { const pre = crypto.getRandomValues(new Uint8Array(32)); preimageHex = _hex(pre); hashlock = await _sha256hex(pre); }
    else if (!/^[0-9a-f]{64}$/.test(hashlock)) { log("err", i18("swap.badHash", "Hashlock must be 64 hex chars (SHA-256).")); return; }
    const latest = await getLatestBlock(); const target = latest.block_number + 8; const expiry = target + blocks;
    const tx = await buildTransferTx(state.wallet, "htlc_lock", amtRaw, MIN_TX_FEE, target, { claimant, hashlock, expiry }, nowSeconds());
    const res = await submitTransaction(tx);
    if (res.data && res.data.result) {
      log("ok", i18("swap.locked", "Lock submitted ✓ id {id}", { id: tx.txid.slice(0, 12) + "…" }));
      const box = $("swapSecretBox"); box.classList.remove("hidden");
      box.innerHTML = "";
      const line = (k, v) => { const d = document.createElement("div"); d.style.wordBreak = "break-all"; const b = document.createElement("b"); b.textContent = k; d.appendChild(b); d.appendChild(document.createTextNode(" " + v)); return d; };
      box.appendChild(line(i18("swap.idLabel", "HTLC id:"), tx.txid));
      box.appendChild(line(i18("swap.hashLabel", "Hashlock:"), hashlock));
      if (preimageHex) { const warn = document.createElement("div"); warn.style.marginTop = "6px"; warn.className = "danger"; warn.appendChild(line(i18("swap.secretLabel", "⚠ SECRET (preimage) — save it, it's your only way to claim/prove:"), preimageHex)); box.appendChild(warn); }
      setTimeout(() => renderSwaps().catch(() => {}), 1500);
    } else log("err", i18("swap.lockRej", "Lock rejected: {m}", { m: (res.data && res.data.message) || "" }));
  } catch (e) { log("err", i18("swap.lockErr", "Lock error: {m}", { m: e.message })); }
}

async function swapClaim(idFromBtn, preFromBtn) {
  if (!state.wallet) return;
  const hid = (idFromBtn || $("swapClaimId").value.trim());
  const preimage = (preFromBtn || $("swapPreimage").value.trim().toLowerCase());
  if (!hid || !/^[0-9a-f]+$/.test(preimage) || preimage.length % 2) { log("err", i18("swap.badClaim", "Enter the HTLC id and the hex secret.")); return; }
  try {
    const latest = await getLatestBlock(); const target = latest.block_number + 8;
    const tx = await buildTransferTx(state.wallet, "htlc_claim", 0n, 0, target, { htlc_id: hid, preimage }, nowSeconds());
    const res = await submitTransaction(tx);
    if (res.data && res.data.result) { log("ok", i18("swap.claimed", "Claim submitted ✓")); setTimeout(() => renderSwaps().catch(() => {}), 1500); }
    else log("err", i18("swap.claimRej", "Claim rejected: {m}", { m: (res.data && res.data.message) || "" }));
  } catch (e) { log("err", i18("swap.claimErr", "Claim error: {m}", { m: e.message })); }
}

async function swapRefund(hid) {
  if (!state.wallet || !hid) return;
  try {
    const latest = await getLatestBlock(); const target = latest.block_number + 8;
    const tx = await buildTransferTx(state.wallet, "htlc_refund", 0n, 0, target, { htlc_id: hid }, nowSeconds());
    const res = await submitTransaction(tx);
    if (res.data && res.data.result) { log("ok", i18("swap.refunded", "Refund submitted ✓")); setTimeout(() => renderSwaps().catch(() => {}), 1500); }
    else log("err", i18("swap.refundRej", "Refund rejected: {m}", { m: (res.data && res.data.message) || "" }));
  } catch (e) { log("err", i18("swap.refundErr", "Refund error: {m}", { m: e.message })); }
}

async function renderSwaps() {
  if (!state.wallet) return;
  const box = $("swapList"); if (!box) return;
  const me = state.wallet.address;
  let map = {};
  try { map = (await (await fetch(relayBase() + "/htlcs?address=" + encodeURIComponent(me), { cache: "no-store" })).json()).htlcs || {}; }
  catch { box.innerHTML = `<div class="faint small">${i18("swap.err", "unavailable")}</div>`; return; }
  const ids = Object.keys(map);
  if (!ids.length) { box.innerHTML = `<div class="faint small">${i18("swap.none", "No swaps yet.")}</div>`; return; }
  const tip = state.latest || 0;
  box.innerHTML = "";
  ids.sort().forEach((id) => {
    const h = map[id], iAmClaimant = h.claimant === me, iAmSender = h.sender === me;
    const expired = tip >= (h.expiry || 0);
    const row = document.createElement("div"); row.className = "ex-row";
    const left = document.createElement("div");
    // {who} via vars, not a computed fallback: the tables used to hold static "you → " strings that
    // silently DROPPED the counterparty address in every non-English language (T49 fixed the entries).
    const role = iAmSender ? i18("swap.roleSender", "you → {who}", { who: exLink("a", h.claimant, exShort(h.claimant, 8)) })
                           : i18("swap.roleClaimant", "{who} → you", { who: exLink("a", h.sender, exShort(h.sender, 8)) });
    // H-5: /htlcs is relay JSON — coerce the amount (bnum guards BigInt from throwing on a hostile value),
    // escape the free-form status fallback, and coerce the expiry before they reach this innerHTML sink.
    left.innerHTML = `<div class="mono small">${exShort(id, 14)}</div><div class="faint small">${rawToNado(bnum(h.amount))} NADO · ${role} · ${i18("swap.status." + h.status, exEsc(h.status))} · exp #${num(h.expiry)}</div>`;
    row.appendChild(left);
    const right = document.createElement("div");
    if (h.status === "open" && iAmClaimant && !expired) {
      const b = document.createElement("button"); b.className = "accent"; b.textContent = i18("swap.claim", "Claim");
      b.onclick = () => { $("swapClaimId").value = id; $("swapPreimage").focus(); }; right.appendChild(b);
    } else if (h.status === "open" && iAmSender && expired) {
      const b = document.createElement("button"); b.className = "ghost"; b.textContent = i18("swap.refund", "Refund");
      b.onclick = () => swapRefund(id); right.appendChild(b);
    } else if (h.status === "claimed" && h.preimage) {
      const s = document.createElement("div"); s.className = "faint small"; s.style.wordBreak = "break-all"; s.textContent = i18("swap.revealed", "secret: ") + h.preimage; right.appendChild(s);
    }
    row.appendChild(right); box.appendChild(row);
  });
}

// Deep-linkable tab URLs — /aliases, /messages, /send, … (the node serves the interface at each path).
const TAB_NAMES = new Set(["wallet", "send", "receive", "assets", "aliases", "stake", "quorum", "multisig", "messages", "history", "rich", "stats", "swap", "shield", "settlement", "rollup", "explore", "settings"]);

// Read-only Settlement (L2) view: L1's justified settled root (/get_settled) vs this exec node's tip
// (/exec/settlement) vs the mining wallet's bonded role. Fail-soft: any source may be down (exec node not
// running, no settlement yet) and the panel still renders what it can, never throwing.
async function renderSettlement() {
  const setT = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  let settled = null, execn = null, acct = null;
  try { settled = await (await fetch(relayBase() + "/get_settled", { cache: "no-store" })).json(); } catch (e) {}
  try { execn = await (await fetch(execBase() + "/exec/settlement", { cache: "no-store" })).json(); } catch (e) {}
  try { acct = await (await fetch(relayBase() + "/get_account?address=" + encodeURIComponent(state.wallet.address), { cache: "no-store" })).json(); } catch (e) {}

  const sRoot = settled && settled.state_root;
  const sCursor = settled ? settled.exec_cursor : null;
  setT("settleL1Root", sRoot ? (sRoot.slice(0, 20) + "…") : "none settled yet");
  setT("settleL1Cursor", (sCursor != null && sCursor >= 0) ? String(sCursor) : "—");

  const eCursor = execn ? execn.cursor : null;
  setT("settleExecCursor", (eCursor != null && eCursor >= 0) ? String(eCursor)
                                                             : (execn ? "syncing…" : "exec node unreachable"));

  let gap = "—";
  if (execn && eCursor != null && sCursor != null && sCursor >= 0) gap = String(Math.max(0, eCursor - sCursor)) + " block(s)";
  setT("settleGap", gap);

  let match = "—";
  if (execn && execn.state_root && sRoot) match = (execn.state_root === sRoot) ? "✅ yes" : "⚠️ divergent — investigate";
  setT("settleMatch", match);

  let bonded = 0n;
  try { bonded = acct && acct.bonded ? BigInt(acct.bonded) : 0n; } catch (e) { bonded = 0n; }
  let role, note = "";
  if (bonded > 0n && execn && execn.settle_enabled) {
    role = i18("rollup.roleSettling", "Settling — attesting every {n} blocks", { n: execn.settle_every || "?" });
  } else if (bonded > 0n) {
    // Every exec node settles (execnode.SETTLE is unconditional since its opt-in environment flag was deleted), so the only
    // way here is an exec node that did not answer. Never tell the user to set a variable nothing reads:
    // tests/test_the_wallet_names_no_setting_nothing_reads.py.
    role = i18("rollup.roleBonded", "Bonded — settlement status unavailable");
    note = i18("rollup.noteBonded", "Your stake is bonded. The exec node behind this relay is not answering, so whether it settles can't be shown here.");
  } else {
    role = i18("rollup.roleObserver", "Observer");
    note = i18("rollup.noteObserver", "Bond stake (Stake tab) to become a validator that attests the L2 state root to L1.");
  }
  setT("settleRole", role);
  setT("settleNote", note);
}
window.addEventListener("popstate", () => { const p = location.pathname.replace(/^\/+/, ""); if (state.wallet && TAB_NAMES.has(p)) showTab(p); });

function showTab(name) {
  if (!state.wallet) return;
  state.activeTab = name;
  if (TAB_NAMES.has(name) && location.pathname !== "/" + name) history.pushState(null, "", "/" + name);
  document.querySelectorAll("#tabbar .tab").forEach((b) => b.classList.toggle("active", b.dataset.tabbtn === name));
  document.querySelectorAll("[data-tab]").forEach((el) => el.classList.toggle("hidden", el.dataset.tab !== name));
  _applyMineVisibility();   // the mining card also depends on whether there is anything to show
  _applyInviteVisibility(); // so does the invite card (hidden until the chain accepts invites, or you have some)
  renderAppAds();           // and the app ads (Wallet tab only, and only while they are on)
  if (name !== "send") show("payBanner", false); // the pay-request banner belongs to the Send tab only
  if (name === "receive") renderReceiveQR();
  else if (name === "aliases") loadMyAliases();
  else if (name === "assets") renderAssets().catch(() => {});
  else if (name === "explore") { _exTipSeen = null; exTick(); }   // immediate load; the 6s timer keeps it live
  else if (name === "history") loadHistory().catch(() => {});
  else if (name === "rich") loadRichList().catch(() => {});
  else if (name === "stats") renderStats().catch(() => {});
  else if (name === "swap") renderSwaps().catch(() => {});
  else if (name === "wallet") { inviteTick().catch(() => {}); earnTick().catch(() => {}); }
  else if (name === "shield") renderShield().catch(() => {});
  else if (name === "settlement") renderSettlement().catch(() => {});
  else if (name === "rollup") renderRollup().catch(() => {});
  else if (name === "send") { updateFeeInfo().catch(() => {}); validateSendTo().catch(() => {}); addrBookRender(); }
  else if (name === "stake") { updateFeeInfo().catch(() => {}); refreshDashboard().catch(() => {}); }
  else if (name === "quorum") renderQuorum().catch(() => {});
  else if (name === "multisig") renderMsig().catch(() => {});
  else if (name === "messages") msgOpen().catch(() => {});
  else if (name === "settings") { renderSecurity(); show("selftestCard", false); }   // the self-test appears when asked for, not on every visit
}

/* ----------------------------------------------------------------------------------------------
 * ROLLUP tab — browse / deploy / call execution-layer contracts. Deploys & calls ride L1 as ordered
 * `blob` txs (apply at finality); reads are live from the exec node. Contract runtimes are pluggable.
 * -------------------------------------------------------------------------------------------- */
let _rollupExamples = null, _rollupWired = false, _rollupContracts = {}, _rollupActive = "", _rollupLoadedAbi = {}, _rollupLoadedCode = "";
function rollupNs() { const v = ($("rollupNs").value || "").trim(); return v || "default"; }

async function renderRollup() {
  rollupWire();
  await rollupLoadExamples();
  await rollupRefresh();
  rollupRenderHistory();
}

function rollupWire() {
  if (_rollupWired) return;
  _rollupWired = true;
  $("rollupRefresh").onclick = () => rollupRefresh();
  $("rollupLoadExample").onclick = () => {
    const k = $("rollupExample").value, ex = k && _rollupExamples && _rollupExamples[k];
    if (ex) { $("rollupCode").value = JSON.stringify(ex.code, null, 1); _rollupLoadedAbi = ex.abi || {}; _rollupLoadedCode = $("rollupCode").value; }
  };
  $("rollupDeploy").onclick = () => rollupDeploy();
  $("rollupCall").onclick = () => rollupCall();
  $("rollupView").onclick = () => rollupView();
  $("rollupCallMethodSel").onchange = () => rollupRenderArgs(_rollupActive, $("rollupCallMethodSel").value);
  $("rollupMine").onchange = () => { if ($("rollupMine").value) rollupSelectContract($("rollupMine").value, "mine"); };
  // "All contracts" is a search-as-you-type datalist — SCALES to any number of contracts: each keystroke
  // queries the node by cid PREFIX (bounded to 50 rows), and picking a full cid selects it.
  let _rst;
  $("rollupAllSearch").oninput = () => {
    const v = $("rollupAllSearch").value.trim();
    if (_rollupContracts[v]) { rollupSelectContract(v, "all"); return; }   // a full cid chosen from the list
    clearTimeout(_rst); _rst = setTimeout(() => rollupSearchAll(v), 250);
  };
  if (!window._rollupTimer) window._rollupTimer = setInterval(() => {
    if (state.activeTab === "rollup" && state.wallet) rollupRefresh();   // pending deploys land without a manual refresh
  }, 15000);
}

async function rollupLoadExamples() {
  if (_rollupExamples) return;
  try {
    const j = await (await fetch(execBase() + "/exec/examples", { cache: "no-store" })).json();
    _rollupExamples = j.examples || {};
    const sel = $("rollupExample");
    for (const name of Object.keys(_rollupExamples)) {
      const o = document.createElement("option"); o.value = name; o.textContent = name; sel.appendChild(o);
    }
  } catch (e) { _rollupExamples = {}; }
}

// pending deploys tracked locally (per ns) so the pickers show them BEFORE they land at finality
// CHAIN-SCOPED local caches. A genesis reroll replaces the chain but localStorage survives it, so the
// rollup call history and the pending-call set kept showing entries from a chain that no longer exists —
// calls against contracts whose cids are gone, and "confirming…" pendings that can never confirm because
// the block they targeted was never on THIS chain. Both are stamped with the live CHAIN_ID (which
// refreshNetIdentity adopts from the relay) and dropped when it changes. Settings (autosign, PoSW rate)
// are deliberately NOT scoped — a preference is not chain state.
function lsChainGet(key, fallback) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "null");
    if (raw && typeof raw === "object" && raw.chain === CHAIN_ID) return raw.v;
    if (raw !== null) localStorage.removeItem(key);     // another chain (or a pre-stamp cache): drop it once
  } catch (e) {}
  return fallback;
}
function lsChainSet(key, v) {
  try { localStorage.setItem(key, JSON.stringify({ chain: CHAIN_ID, v })); } catch (e) {}
}

function rollupPendLoad() { return lsChainGet("nado_rollup_pending", {}) || {}; }
function rollupPendSave(p) { lsChainSet("nado_rollup_pending", p); }
function rollupAddPending(ns, cid, methods, abi) {
  const p = rollupPendLoad(); (p[ns] = p[ns] || {})[cid] = { methods, abi: abi || {}, ts: Date.now() }; rollupPendSave(p);
}

// refresh MY contracts (deployer-filtered + bounded) + local pending; the "all" picker is search-driven so it
// never bulk-loads. _rollupContracts ACCUMULATES (mine + whatever you've searched/selected) for method lookup.
async function rollupRefresh() {
  const ns = rollupNs(), me = state.wallet && state.wallet.address;
  let cs = [];
  if (me) {
    try { cs = ((await (await fetch(execBase() + "/exec/contracts?ns=" + encodeURIComponent(ns)
      + "&deployer=" + encodeURIComponent(me) + "&limit=200", { cache: "no-store" })).json()).contracts) || []; }
    catch (e) { /* exec node unreachable -> still show local pending */ }
  }
  cs.forEach((c) => { _rollupContracts[c.cid] = { methods: c.methods || [], deployer: c.deployer, pending: false, abi: c.abi || {} }; });
  const onchain = new Set(cs.map((c) => c.cid));
  const pend = rollupPendLoad(), pendNs = pend[ns] || {};
  let changed = false;
  for (const cid of Object.keys(pendNs)) {
    if (onchain.has(cid)) { delete pendNs[cid]; changed = true; }         // landed on-chain -> drop the pending copy
    else _rollupContracts[cid] = { methods: pendNs[cid].methods || [], deployer: me, pending: true, abi: pendNs[cid].abi || {} };
  }
  if (changed) { pend[ns] = pendNs; rollupPendSave(pend); }
  rollupFillMine();
}

function _rollupOpt(cid, info) {
  const o = document.createElement("option"); o.value = cid;
  o.textContent = cid.slice(0, 12) + "… · " + (info.methods.join(", ") || "—") + (info.pending ? "  (" + i18("rollup.pendingTag", "pending") + ")" : "");
  return o;
}

function rollupFillMine() {
  const me = state.wallet && state.wallet.address;
  const sel = $("rollupMine"), ph = sel.firstElementChild;                // keep the "— select —" placeholder
  sel.innerHTML = ""; sel.appendChild(ph);
  for (const cid of Object.keys(_rollupContracts)) {
    if (_rollupContracts[cid].deployer !== me) continue;
    sel.appendChild(_rollupOpt(cid, _rollupContracts[cid]));
  }
  sel.value = [...sel.options].some((o) => o.value === _rollupActive) ? _rollupActive : "";
}

// search ALL contracts by cid prefix (bounded to 50) -> the datalist; caches results for method lookup
async function rollupSearchAll(q) {
  const dl = $("rollupAllList"); if (!dl) return;
  try {
    const u = execBase() + "/exec/contracts?ns=" + encodeURIComponent(rollupNs())
      + (q ? "&prefix=" + encodeURIComponent(q) : "") + "&limit=50";
    const cs = ((await (await fetch(u, { cache: "no-store" })).json()).contracts) || [];
    dl.innerHTML = "";
    for (const c of cs) {
      _rollupContracts[c.cid] = { methods: c.methods || [], deployer: c.deployer, pending: false, abi: c.abi || {} };
      const o = document.createElement("option"); o.value = c.cid;
      o.label = c.cid.slice(0, 12) + "… · " + (c.methods || []).join(", ");
      dl.appendChild(o);
    }
  } catch (e) { /* exec node unreachable */ }
}

function rollupSelectContract(cid, from) {
  _rollupActive = cid;
  if (from === "mine") $("rollupAllSearch").value = "";                   // one picker active at a time
  else { $("rollupMine").value = ""; $("rollupAllSearch").value = cid; }
  rollupLoadMethods(cid);
  rollupShowDetail(cid);
}

function rollupLoadMethods(cid) {
  const sel = $("rollupCallMethodSel");
  sel.innerHTML = "";
  const ph = document.createElement("option"); ph.value = ""; ph.textContent = i18("rollup.selectMethod", "— method —"); sel.appendChild(ph);
  for (const m of ((_rollupContracts[cid] || {}).methods || [])) {
    const o = document.createElement("option"); o.value = m; o.textContent = m; sel.appendChild(o);
  }
  rollupRenderArgs(cid, "");   // reset arg inputs + doc for the new contract
}

// render labelled arg inputs + the method's doc from the contract ABI; if the method has no ABI, fall back
// to a raw JSON args field so any contract is still callable.
function rollupRenderArgs(cid, method) {
  const doc = $("rollupMethodDoc"), box = $("rollupArgs"), jsonf = $("rollupCallArgs");
  doc.textContent = ""; box.innerHTML = "";
  const info = _rollupContracts[cid] || {};
  const abi = (info.abi || {})[method];
  let argNames = null;
  if (method && abi) {                                  // ABI -> named, documented arg fields
    if (abi.doc) doc.textContent = abi.doc;
    argNames = abi.args || [];
  } else if (method && info.code && info.code[method]) { // no ABI -> infer arg COUNT from the bytecode's ARG(i)
    let maxi = -1;
    for (const ins of info.code[method]) if (ins[0] === "ARG" && typeof ins[1] === "number") maxi = Math.max(maxi, ins[1]);
    argNames = Array.from({ length: maxi + 1 }, (_, i) => "arg" + i);
  }
  if (argNames) {
    jsonf.classList.add("hidden");
    argNames.forEach((name, i) => {
      const wrap = document.createElement("div"); wrap.className = "mt";
      const lab = document.createElement("label"); lab.textContent = name; wrap.appendChild(lab);
      const inp = document.createElement("input"); inp.className = "rollup-arg"; inp.dataset.i = i; inp.placeholder = name;
      wrap.appendChild(inp); box.appendChild(wrap);
    });
    if (!argNames.length) box.innerHTML = '<span class="faint small">' + escapeHtml(i18("rollup.noArgs", "no arguments")) + '</span>';
  } else if (method) {
    jsonf.classList.remove("hidden");   // code not loaded yet -> raw JSON fallback (re-renders once detail arrives)
  } else {
    jsonf.classList.add("hidden");
  }
}

async function rollupShowDetail(cid) {
  const d = $("rollupDetail"), info = _rollupContracts[cid] || { methods: [], pending: false };
  const head = '<div class="label">' + i18("rollup.contractId", "Contract") + '</div><div class="addr small break">' + escapeHtml(cid) + '</div>'
    + '<div class="label mt">' + i18("rollup.methods", "Methods") + '</div><div class="mono small">' + escapeHtml(info.methods.join(", ") || "—") + '</div>';
  if (info.pending) { d.innerHTML = head + '<div class="faint small mt">' + escapeHtml(i18("rollup.pendingDetail", "Pending — appears once applied at finality (a few minutes).")) + '</div>'; return; }
  d.innerHTML = head + '<div class="faint small mt">' + escapeHtml(i18("rollup.loading", "Loading…")) + '</div>';
  try {
    const r = await fetch(execBase() + "/exec/contract?ns=" + encodeURIComponent(rollupNs()) + "&cid=" + encodeURIComponent(cid), { cache: "no-store" });
    const c = r.ok ? await r.json() : {};
    if (c.code) { info.code = c.code; if ($("rollupCallMethodSel").value) rollupRenderArgs(cid, $("rollupCallMethodSel").value); }  // now that we have the bytecode, infer arg fields
    d.innerHTML = head + '<div class="label mt">' + i18("rollup.storage", "Storage") + '</div><pre class="mono small">' + escapeHtml(JSON.stringify(c.storage || {}, null, 1)) + '</pre>';
  } catch (e) { d.innerHTML = head; }
}

function _rollupParams() {
  const msg = $("rollupCallMsg"); msg.textContent = "";
  if (!_rollupActive) { msg.textContent = i18("rollup.needContract", "Select a contract first."); return null; }
  const method = ($("rollupCallMethodSel").value || "").trim();
  if (!method) { msg.textContent = i18("rollup.needMethod", "Select a method."); return null; }
  let args = [];
  const inputs = [...$("rollupArgs").querySelectorAll(".rollup-arg")].sort((a, b) => a.dataset.i - b.dataset.i);
  if (inputs.length) {
    // a number typed -> a number; anything else stays a string (matches the VM's int/str values)
    args = inputs.map((el) => { const raw = el.value.trim(); if (raw === "") return ""; try { const v = JSON.parse(raw); return (typeof v === "number" || typeof v === "string") ? v : raw; } catch { return raw; } });
  } else {
    const raw = ($("rollupCallArgs").value || "").trim();
    if (raw) { try { args = JSON.parse(raw); if (!Array.isArray(args)) throw 0; } catch (e) { msg.textContent = i18("rollup.badArgs", "Args must be a JSON array."); return null; } }
  }
  return { cid: _rollupActive, method, args };
}

async function rollupDeploy() {
  const msg = $("rollupDeployMsg"); msg.textContent = "";
  let code;
  try { code = JSON.parse($("rollupCode").value); } catch (e) { msg.textContent = i18("rollup.badJson", "Code must be valid JSON."); return; }
  const latest = await getLatestBlock();
  if (!latest) { msg.textContent = i18("rollup.relayDown", "Relay unavailable."); return; }
  const ns = rollupNs(), nonce = randNonce();
  const cid = blake2bHash(["deploy", state.wallet.address, code, nonce]).slice(0, 32);   // deterministic, known now
  const payload = { op: "deploy", code, nonce };
  if (ns !== "default") payload.ns = ns;
  // attach the loaded example's ABI (arg names + docs) if the code is still the one we loaded, so the
  // deployed contract is self-describing in the wallet
  const abi = ($("rollupCode").value === _rollupLoadedCode) ? _rollupLoadedAbi : {};
  if (abi && Object.keys(abi).length) payload.abi = abi;
  const tx = await buildBlobTx(state.wallet, payload, latest.block_number + 8, MIN_TX_FEE, nowSeconds(),
    guardFrom(latest.block_number));   // propagation delay (anti-reorg)
  const res = await submitTransaction(tx);
  if (res.data && res.data.result) {
    rollupAddPending(ns, cid, Object.keys(code), payload.abi);
    msg.innerHTML = i18("rollup.deployedAs", "Deployed as") + ' <span class="addr">' + escapeHtml(cid)
      + '</span> — ' + escapeHtml(i18("rollup.afterFinality", "live after finality (a few minutes)."));
    await rollupRefresh();
    rollupSelectContract(cid, "mine");                                    // auto-select it, ready to call
  } else {
    msg.textContent = i18("rollup.rejected", "Rejected: ") + ((res.data && res.data.message) || "");
  }
}

async function rollupCall() {
  const p = _rollupParams(); if (!p) return;
  const latest = await getLatestBlock();
  if (!latest) { $("rollupCallMsg").textContent = i18("rollup.relayDown", "Relay unavailable."); return; }
  const payload = { op: "call", contract: p.cid, method: p.method, args: p.args };
  const ns = rollupNs(); if (ns !== "default") payload.ns = ns;
  const tx = await buildBlobTx(state.wallet, payload, latest.block_number + 8, MIN_TX_FEE, nowSeconds(),
    guardFrom(latest.block_number));   // propagation delay (anti-reorg)
  const res = await submitTransaction(tx);
  const ok = !!(res.data && res.data.result);
  const status = ok ? i18("rollup.histSent", "sent (applies at finality)") : i18("rollup.rejected", "Rejected: ") + ((res.data && res.data.message) || "");
  $("rollupCallMsg").textContent = ok ? i18("rollup.callSent", "Call submitted — state updates after finality.") : status;
  // STAMP THE BLOCK, not just the clock. A contract call is ordered by BLOCK, and a wall-clock time is
  // the one thing that cannot be compared against chain state later; `blk` is the tip this call was
  // submitted against, so the entry can be lined up with the explorer and with when it actually applied.
  rollupHistLog(ns, { cid: p.cid, method: p.method, args: p.args, ok, status,
                      ts: Date.now(), blk: latest.block_number });
}

async function rollupView() {
  const p = _rollupParams(); if (!p) return;
  const out = $("rollupViewResult"); out.textContent = i18("rollup.loading", "Loading…");
  const ns = rollupNs();
  try {
    const u = execBase() + "/exec/view?ns=" + encodeURIComponent(ns) + "&cid=" + encodeURIComponent(p.cid)
      + "&method=" + encodeURIComponent(p.method) + "&args=" + encodeURIComponent(JSON.stringify(p.args));
    const res = await fetch(u, { cache: "no-store" });
    // a busy exec node answers 429 (execnode.h_view slots full): say so, never show it as a null result
    if (res.status === 429) { out.textContent = i18("err.relayHttp", "The relay is unreachable right now (HTTP {s}). Please try again in a moment.", { s: "429" }); return; }
    const j = await res.json();
    out.textContent = i18("rollup.result", "Result: ") + JSON.stringify(j.result);
    rollupHistLog(ns, { cid: p.cid, method: p.method, args: p.args, ok: true,
                        status: "→ " + JSON.stringify(j.result), ts: Date.now(), blk: state.latest });
  } catch (e) { out.textContent = i18("rollup.execDown", "Execution node unreachable."); }
}

// per-namespace local call history (last 30) shown in the tab — immediate feedback for what you called
function rollupHistLog(ns, entry) {
  const all = lsChainGet("nado_rollup_hist", {}) || {};
  const arr = all[ns] || []; arr.unshift(entry); all[ns] = arr.slice(0, 30);
  lsChainSet("nado_rollup_hist", all);
  rollupRenderHistory();
}
function rollupRenderHistory() {
  const el = $("rollupHistory"); if (!el) return;
  const arr = (lsChainGet("nado_rollup_hist", {}) || {})[rollupNs()] || [];
  if (!arr.length) { el.innerHTML = '<span class="faint">' + escapeHtml(i18("rollup.noHistory", "No calls yet.")) + '</span>'; return; }
  // A bare toLocaleTimeString() ("8:23:41") is not a timestamp: no date, so anything older than today is
  // ambiguous, and no block, so it cannot be lined up with the chain at all. Show the local date+time AND
  // the block the call was submitted against. Older entries predate `blk` and simply omit it.
  const stamp = (e) => {
    const d = new Date(e.ts);
    const p2 = (n) => String(n).padStart(2, "0");
    const when = isFinite(d) ? `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} `
                             + `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}` : "";
    return when + (e.blk != null ? "  ·  #" + e.blk : "");
  };
  el.innerHTML = arr.map((e) => '<div class="rollup-hist"><span class="mono">' + escapeHtml((e.cid || "").slice(0, 10)) + '….' + escapeHtml(e.method)
    + '(' + escapeHtml(JSON.stringify(e.args)) + ')</span> <span class="' + (e.ok ? "faint" : "err") + '">' + escapeHtml(e.status) + '</span> '
    + '<span class="faint mono">' + escapeHtml(stamp(e)) + '</span></div>').join("");
}

/* ----------------------------------------------------------------------------------------------
 * MULTISIG tab — opt-in M-of-N shared accounts, mirroring ops/multisig_ops.py byte-for-byte:
 *   address = make_address(blake2b([DOMAIN_MSIG, threshold, sortedMembers]))   (the address IS the policy)
 * A spend proposal is an ordinary tx whose SIGNED body carries the descriptor and whose `signature`
 * is a LIST of {public_key, signature} member entries over the txid. Because each entry signs the
 * txid (which commits everything), co-signers can sign independently in any order and exchange the
 * proposal JSON over any channel.
 * -------------------------------------------------------------------------------------------- */
const MSIG_MAX_MEMBERS = 16;
const MSIG_TARGET_HEADROOM = 300;   // blocks of co-signing time (mempool accepts < tip+360)

function msigAddress(threshold, members) {
  return makeAddress(blake2bHash([DOMAIN_MSIG, threshold, members]), MSIG_PREFIX);
}

/* BigInt-safe JSON parse for PASTED proposals: raw amounts can exceed 2^53 and JSON.parse would
 * silently round them — the co-signer would then re-hash a DIFFERENT body and (correctly) refuse to
 * sign, with a baffling error. Integers parse to Number when safe, BigInt when not; floats reject
 * (a tx body never contains one). */
function jsonParseBig(text) {
  let i = 0;
  const err = (m) => { throw new Error(i18("msig.badJson", "This is not a valid proposal ({m}).", { m })); };
  const ws = () => { while (i < text.length && " \t\n\r".includes(text[i])) i++; };
  function str() {
    const re = /"(?:[^"\\]|\\.)*"/y; re.lastIndex = i;
    const m = re.exec(text); if (!m) err("bad string");
    i = re.lastIndex; return JSON.parse(m[0]);
  }
  function num() {
    const re = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y; re.lastIndex = i;
    const m = re.exec(text); if (!m) err("unexpected token");
    if (/[.eE]/.test(m[0])) err("float in tx body");
    i = re.lastIndex;
    const n = Number(m[0]);
    return Number.isSafeInteger(n) ? n : BigInt(m[0]);
  }
  function value() {
    ws();
    const c = text[i];
    if (c === "{") {
      i++; const o = {}; ws();
      if (text[i] === "}") { i++; return o; }
      for (;;) {
        ws(); if (text[i] !== '"') err("expected key");
        const k = str(); ws();
        if (text[i++] !== ":") err("expected :");
        o[k] = value(); ws();
        const d = text[i++];
        if (d === "}") return o;
        if (d !== ",") err("expected , or }");
      }
    }
    if (c === "[") {
      i++; const a = []; ws();
      if (text[i] === "]") { i++; return a; }
      for (;;) {
        a.push(value()); ws();
        const d = text[i++];
        if (d === "]") return a;
        if (d !== ",") err("expected , or ]");
      }
    }
    if (c === '"') return str();
    if (text.startsWith("true", i)) { i += 4; return true; }
    if (text.startsWith("false", i)) { i += 5; return false; }
    if (text.startsWith("null", i)) { i += 4; return null; }
    return num();
  }
  const v = value(); ws();
  if (i !== text.length) err("trailing data");
  return v;
}

function msigReadDescriptor() {
  const members = [...new Set(($("msigMembers").value || "").split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase()).filter(Boolean))].sort();
  if (members.length < 2 || members.length > MSIG_MAX_MEMBERS)
    throw new Error(i18("msig.badCount", "Enter 2–16 distinct member addresses."));
  for (const m of members)
    if (!validateAddress(m)) throw new Error(i18("msig.badMember", "Not a valid address: {a}", { a: m }));
  const threshold = parseInt(($("msigThreshold").value || "").trim(), 10);
  if (!(threshold >= 1 && threshold <= members.length))
    throw new Error(i18("msig.badThreshold", "Signatures required must be between 1 and the number of members."));
  return { threshold, members };
}

/* Verify a pasted proposal's SHAPE + txid before doing anything with it — a member must never sign
 * (or display as trustworthy) a body that doesn't hash to the txid it claims. Returns the tx. */
function msigCheckProposal(tx) {
  if (!tx || typeof tx !== "object" || !tx.multisig || !Array.isArray(tx.signature) || !tx.txid)
    throw new Error(i18("msig.notProposal", "This is not a multisig proposal."));
  const d = tx.multisig;
  if (!(Array.isArray(d.members) && d.members.length >= 2 && d.threshold >= 1))
    throw new Error(i18("msig.notProposal", "This is not a multisig proposal."));
  const body = {};
  for (const k of Object.keys(tx)) if (k !== "signature" && k !== "txid") body[k] = tx[k];
  if (createTxid(body) !== tx.txid)
    throw new Error(i18("msig.txidMismatch", "Proposal id does not match its contents — do not sign it."));
  if (tx.sender !== msigAddress(d.threshold, d.members))
    throw new Error(i18("msig.senderMismatch", "Proposal sender does not match its member list — do not sign it."));
  return tx;
}

// the member address an entry signs as: its key under its own scheme (ops/multisig_ops.verify_multisig_origin)
// (an entry that names its `member` signs for that member — a protected member's rotated key, MSIG_MEMBER_AUTH_HEIGHT)
function msigEntryAddress(e) { return e.member || makeAddress(String(e.public_key || ""), ADDR_PREFIX, e.alg || undefined); }
function msigMemberAuthLive() {
  const h = Number(P.MSIG_MEMBER_AUTH_HEIGHT);
  return Number.isFinite(h) && state.latest != null && state.latest >= h;
}

/* Add THIS wallet's signature entry (if it is a member and hasn't signed). Returns true if added. */
function msigTrySignLocal(tx) {
  const w = state.wallet;
  if (!w || !tx.multisig.members.includes(w.address)) return false;
  // a member of another scheme signs in it from SIG_SCHEME_KEYS_HEIGHT (its entry names its `alg`); before, ML-DSA-44 only
  if (schemeOf(w) !== SIG_ML44 && !schemeKeysLive()) return false;
  if (tx.signature.some((e) => e && msigEntryAddress(e) === w.address)) return false;
  // A PROTECTED MEMBER signs with its current key (state.wallet is its signer child after authSync), whose address is
  // not the member's: from MSIG_MEMBER_AUTH_HEIGHT the entry names the member, and the chain checks the key against the
  // member's auth config. Before it the chain accepts only the key that derives the member address, so the wallet signs
  // with the account's base key (it signed with the rotated key before 2026-11-04 — an entry no node accepted).
  let kp = w;
  const derives = makeAddress(w.publicKey, ADDR_PREFIX, w.alg && w.alg !== SIG_ML44 ? w.alg : undefined) === w.address;
  if (!derives && !msigMemberAuthLive()) {
    const master = masterSeedOf();
    if (!master) return false;
    kp = accountKeypair(master, state.activeIdx || 0);
    if (kp.address !== w.address) return false;        // no base key of this seed derives the member: nothing to sign with
  }
  const entry = schemeSignEntry(kp, hexToBytes(tx.txid));
  if (kp === w && !derives) entry.member = w.address;
  tx.signature.push(entry);
  return true;
}

function msigBlobTx() {
  const raw = ($("msigBlob").value || "").trim();
  if (!raw) return null;
  return msigCheckProposal(jsonParseBig(raw));
}

const LS_MSIG = () => "nado_msig_" + (state.wallet ? state.wallet.address : "_");

async function msigDerive() {
  try {
    const d = msigReadDescriptor();
    const addr = msigAddress(d.threshold, d.members);
    $("msigAddr").textContent = addr;
    show("msigDerived", true);
    setMsg("msigDeriveMsg", i18("msig.derived", "{m}-of-{n} account ready — fund it like any address.", { m: d.threshold, n: d.members.length }), "ok");
    try { localStorage.setItem(LS_MSIG(), JSON.stringify(d)); } catch (e) {}
    const acc = await getAccount(addr);
    $("msigBal").textContent = rawToNado(BigInt((acc && acc.balance) || 0)) + " NADO";
  } catch (e) { show("msigDerived", false); setMsg("msigDeriveMsg", e.message, "err"); }
}

async function msigPropose() {
  const btn = $("btnMsigPropose"); btn.disabled = true;
  try {
    const d = msigReadDescriptor();
    const sender = msigAddress(d.threshold, d.members);
    // lowercase like doSend: this string becomes the signed recipient (aliases are lowercase on-chain)
    const recipient = $("msigTo").value.trim().toLowerCase();
    if (!validateAddress(recipient)) {
      if (looksLikeAlias(recipient)) {
        setMsg("msigProposeMsg", i18("quorum.resolving", "Resolving alias…"), null);
        const owner = await resolveAlias(recipient);
        if (!owner) { setMsg("msigProposeMsg", i18("msig.aliasMissing", "That alias isn't registered."), "err"); return; }
      } else {
        setMsg("msigProposeMsg", i18("msg.badRecipient", "Invalid recipient — a 46-char address, a registered alias, or a reserved name (faucet, bridge)."), "err"); return;
      }
    }
    let rawAmount;
    try { rawAmount = nadoToRaw($("msigAmount").value); } catch (e) { setMsg("msigProposeMsg", i18("msg.badAmount", "Invalid amount."), "err"); return; }
    if (rawAmount <= 0n) { setMsg("msigProposeMsg", i18("msg.amountPos", "Amount must be greater than zero."), "err"); return; }
    // consensus floor is MIN_TX_FEE per signature ENTRY at its scheme's multiple — cover every member signing. A member's
    // scheme shows in the key it published (its length, and for SLH-DSA its address); one that never sent counts at the
    // largest multiple once members of every scheme may sign (SIG_SCHEME_KEYS_HEIGHT), else ML-DSA-44's.
    const sizes = P.SIG_SCHEME_SIZES || {};
    const maxUnits = schemeKeysLive() ? Math.max(1, ...(P.SIG_SCHEMES_OFFERED || []).map((a) => (sizes[a] || [0, 0, 1])[2])) : 1;
    let units = 0;
    for (const m of d.members) {
      let pk = ""; try { pk = String(((await getAccount(m)) || {}).public_key || ""); } catch (e) {}
      // (an SLH-DSA key is 32 bytes in either set, 128s or 128f: the member's address commits to one — try both)
      const cands = pk ? Object.keys(sizes).filter((x) => sizes[x][0] === pk.length && (P.SIG_SCHEMES_OFFERED || []).includes(x)) : [];
      const a = cands.length > 1 ? cands.find((x) => makeAddress(pk, ADDR_PREFIX, x) === m) : cands[0];
      units += a ? sizes[a][2] : maxUnits;
    }
    const fee = MIN_TX_FEE * units;
    const acc = await getAccount(sender);
    const balance = BigInt((acc && acc.balance) || 0);
    if (rawAmount + BigInt(fee) > balance) {
      setMsg("msigProposeMsg", i18("msig.insufficient", "The shared account holds {b} NADO — not enough for this amount + fee.", { b: rawToNado(balance) }), "err"); return;
    }
    const latest = await getLatestBlock();
    const body = {
      sender, recipient, amount: rawAmount, timestamp: nowSeconds(), data: "",
      nonce: randNonce(), max_block: latest.block_number + MSIG_TARGET_HEADROOM,
      min_block: guardFrom(latest.block_number),   // propagation delay (anti-reorg); trivially past by signing time
      chain_id: CHAIN_ID, multisig: { threshold: d.threshold, members: d.members }, fee,
    };
    const tx = { ...body, txid: createTxid(body), signature: [] };
    try { msigTrySignLocal(tx); } catch (e) { setMsg("msigProposeMsg", e.message, "err"); return; }
    $("msigBlob").value = canonicalize(tx);
    msigRefreshStatus();
    setMsg("msigProposeMsg", i18("msig.proposed", "Proposal created below — copy it and pass it to your co-signers."), "ok");
  } catch (e) { setMsg("msigProposeMsg", e.message, "err"); }
  finally { btn.disabled = false; }
}

function msigRefreshStatus() {
  const box = $("msigStatus");
  let tx = null;
  try { tx = msigBlobTx(); }
  catch (e) { box.innerHTML = '<span class="warn">' + escapeHtml(String(e.message)) + "</span>"; return; }
  if (!tx) { box.textContent = ""; return; }
  const d = tx.multisig;
  // EVERY FIELD OF A PASTED PROPOSAL IS ATTACKER-CHOSEN (review 2026-09-25): a "co-signer" can craft recipient,
  // max_block and threshold, and this ran on paste. Escape strings and coerce numbers before any markup.
  const _e = (v) => escapeHtml(String(v));
  const mine = state.wallet && d.members.includes(state.wallet.address);
  const signed = tx.signature.map(msigEntryAddress);
  const iSigned = state.wallet && signed.includes(state.wallet.address);
  const ready = signed.length >= d.threshold;
  const rows = [
    i18("msig.stFrom", "From {a}", { a: _e(String(tx.sender).slice(0, 12)) + "…" }),
    i18("msig.stTo", "to {a}", { a: _e(tx.recipient) }),
    _e(rawToNado(BigInt(tx.amount))) + " NADO",
    i18("msig.stSigs", "signatures {have}/{need}", { have: signed.length, need: Number(d.threshold) || 0 }),
    i18("msig.stExpiry", "valid until block {b}", { b: Number(tx.max_block) || 0 }),
  ];
  let verdict;
  if (ready) verdict = '<span class="ok">' + i18("msig.stReady", "Ready to submit ✓") + "</span>";
  else if (iSigned) verdict = '<span class="faint">' + i18("msig.stWaiting", "You signed — pass it to the next co-signer.") + "</span>";
  else if (mine) verdict = '<span class="warn">' + i18("msig.stYourTurn", "Your signature is needed.") + "</span>";
  else verdict = '<span class="faint">' + i18("msig.stNotMember", "This wallet is not a member of the account.") + "</span>";
  box.innerHTML = rows.join(" · ") + "<br>" + verdict;
}

async function msigSign() {
  try {
    const tx = msigBlobTx();
    if (!tx) { setMsg("msigMsg", i18("msig.pasteFirst", "Paste a proposal first."), "err"); return; }
    // A SIGNATURE IS CONSENT, so it gets the same confirm a submit does (audit 2026-09-25): the proposer chose the
    // fee — which is burned — and any data, and co-signers used to add their signature without seeing either.
    const d = tx.multisig;
    const ok = await uiConfirm({
      title: i18("msig.signTitle", "Sign this multisig transfer"),
      rows: [
        { k: i18("dlg.amount", "Amount"), v: rawToNado(BigInt(tx.amount)) + " NADO" },
        { k: i18("dlg.to", "To"), v: String(tx.recipient) },
        { k: i18("dlg.fee", "Network fee"), v: rawToNado(BigInt(tx.fee)) + " NADO" },
        { k: i18("msig.dlgSigs", "Signatures"), v: tx.signature.length + " / " + d.threshold },
      ].concat(tx.data ? [{ k: i18("dapp.args", "Arguments"), v: (typeof tx.data === "string" ? tx.data : JSON.stringify(tx.data)).slice(0, 200) }] : []),
      confirmText: i18("msig.sign", "Sign"),
    });
    if (!ok) { setMsg("msigMsg", i18("msg.cancelled", "Cancelled."), null); return; }
    const added = msigTrySignLocal(tx);
    $("msigBlob").value = canonicalize(tx);
    msigRefreshStatus();
    if (added) setMsg("msigMsg", i18("msig.signedOk", "Signature added ✓ — copy the proposal and pass it on (or submit if it's ready)."), "ok");
    else setMsg("msigMsg", i18("msig.alreadySigned", "Nothing to add — you already signed, or this wallet is not a member."), null);
  } catch (e) { setMsg("msigMsg", e.message, "err"); }
}

async function msigSubmit() {
  const btn = $("btnMsigSubmit"); btn.disabled = true;
  try {
    const tx = msigBlobTx();
    if (!tx) { setMsg("msigMsg", i18("msig.pasteFirst", "Paste a proposal first."), "err"); return; }
    const d = tx.multisig;
    const ok = await uiConfirm({
      title: i18("msig.dlgTitle", "Submit multisig transfer"),
      rows: [
        { k: i18("dlg.amount", "Amount"), v: rawToNado(BigInt(tx.amount)) + " NADO" },
        { k: i18("dlg.to", "To"), v: tx.recipient },
        { k: i18("dlg.fee", "Network fee"), v: rawToNado(BigInt(tx.fee)) + " NADO" },
        { k: i18("msig.dlgSigs", "Signatures"), v: tx.signature.length + " / " + d.threshold },
      ],
    });
    if (!ok) { setMsg("msigMsg", i18("msg.cancelled", "Cancelled."), null); return; }
    const res = await submitTransaction(tx);
    if (res.ok && res.data && res.data.result) {
      setMsg("msigMsg", i18("msig.submitted", "Submitted ✓ — the transfer settles on-chain in a few blocks."), "ok");
    } else {
      setMsg("msigMsg", (res.data && res.data.message) || i18("quorum.rejected", "Rejected"), "err");
    }
  } catch (e) { setMsg("msigMsg", e.message, "err"); }
  finally { btn.disabled = false; }
}

async function renderMsig() {
  // restore this wallet's last descriptor so the shared account is one tap away
  try {
    const saved = JSON.parse(localStorage.getItem(LS_MSIG()) || "null");
    if (saved && saved.members && !$("msigMembers").value.trim()) {
      $("msigMembers").value = saved.members.join("\n");
      $("msigThreshold").value = String(saved.threshold);
      await msigDerive();
    }
  } catch (e) {}
  msigRefreshStatus();
}

/* ----------------------------------------------------------------------------------------------
 * MESSAGES tab (doc/messaging.md): off-chain, end-to-end-encrypted, post-quantum DMs. The crypto +
 * transport live in ./messaging.js (ML-KEM-768 encrypt + ML-DSA sign, tag-routed through the node's
 * blind message pool). Here we handle identity/prekey publish, send, an inbox poll (tag-scan ->
 * trial-decapsulate), local history, delivery acks, and the "not delivered" status.
 * -------------------------------------------------------------------------------------------- */
let MSG = null;
async function loadMessaging() {
  if (MSG) return MSG;
  try { MSG = await import('./messaging.js'); }
  catch (e) { MSG = null; log("err", "Messaging unavailable: " + (e && e.message || e)); }
  return MSG;
}
function _msgKey(suffix) { return "nado_msg_v1_" + (state.wallet ? state.wallet.address : "_") + "_" + suffix; }
function msgHistLoad() { try { return JSON.parse(localStorage.getItem(_msgKey("hist")) || "{}"); } catch { return {}; } }
function msgHistSave(h) { try { localStorage.setItem(_msgKey("hist"), JSON.stringify(h)); } catch (e) {} }
// Ratchet sessions (doc/messaging.md §3.2): root/chain keys + ratchet keypairs per peer. Same at-rest model as the
// history (browser localStorage, this device only) — wiping it strands live sessions until the peer re-initialises.
function msgSessLoad() { try { const s = JSON.parse(localStorage.getItem(_msgKey("sess")) || "null"); return (s && s.v === 2 && s.peers) ? s : MSG.sessionsNew(); } catch { return MSG.sessionsNew(); } }
function msgSessSave(st) { try { localStorage.setItem(_msgKey("sess"), JSON.stringify(st)); } catch (e) {} }
// Seal through the ratchet, persisting the advanced session state BEFORE the network round-trip (a message key
// must never be reusable after the envelope exists, whether or not the POST succeeds).
function msgSeal(m, id, peerAddr, kemPub, payload, ts) {
  const st = msgSessLoad();
  const env = m.ratchetSeal(id, state.wallet.address, st, peerAddr, kemPub, payload, ts);
  msgSessSave(st);
  return env;
}
function msgCursor() { return parseInt(localStorage.getItem(_msgKey("cursor")) || "0", 10) || 0; }
function msgSetCursor(n) { try { localStorage.setItem(_msgKey("cursor"), String(n)); } catch (e) {} }
function _nowSec() { return Math.floor(Date.now() / 1000); }
function _lastTs(conv) { return conv.messages.length ? conv.messages[conv.messages.length - 1].ts : 0; }

function msgIdentity() {
  if (!MSG || !state.wallet || !state.wallet.privateKey) return null;
  // below SIG_EVERYWHERE_HEIGHT the messaging key binds to the account through an ML-DSA-44 signature only
  if (schemeOf(state.wallet) !== SIG_ML44 && !sigEverywhereLive()) return null;
  const w = state.wallet;
  if (!state._msgId || state._msgId.addr !== w.address || state._msgId.pub !== w.publicKey) {
    // EVERY SCHEME FOR EVERY SURFACE: envelopes and prekeys are signed by the account's CURRENT signer in its own scheme
    // (nado.py verifies by the key) — the seed's ML-DSA-44 key was signed with before, which is not an SLH-DSA account's
    // key nor a switched account's (#216), so their messages were refused
    const signer = { publicKey: w.publicKey, sign: (m) => schemeSignEntry(w, m).signature };
    state._msgId = { addr: w.address, pub: w.publicKey, id: MSG.identity(w.privateKey, signer) };  // per-account
  }
  return state._msgId.id;
}
// The messaging key to publish: hybrid ML-KEM-768 ‖ X25519 from SIG_EVERYWHERE_HEIGHT (issue #219 — a message is then
// readable only by breaking both), the ML-KEM key alone before it (the chain refuses the longer key there)
function msgWantKey(id) { return sigEverywhereLive() ? id.kemPubHybrid : id.kemPub; }
function myPrimaryAlias() { return (state.myAliases && state.myAliases[0]) || null; }

// Resolve a recipient's ML-KEM-768 messaging pubkey (hex). Prefers the ON-CHAIN key (bound to their identity
// by a `msgkey` tx — consensus state, never wiped, no pre-publish needed); falls back to a legacy off-chain
// prekey bundle for accounts that only ever published the old way.
async function msgFetchKemPub(addr) {
  try {
    const r = await fetch(relayBase() + "/msg_key?address=" + encodeURIComponent(addr), { cache: "no-store" });
    if (!r.ok) return null;
    const j = await r.json();
    return j.kem_pub || (j.bundle && j.bundle.ik_pub) || null;
  } catch { return null; }
}

// Bind OUR ML-KEM messaging pubkey to our on-chain account (once), so anyone can DM us by address/alias with
// no setup on their side and it survives node restarts. Idempotent: skips if our key is already on-chain.
async function msgPublishPrekey() {
  const id = msgIdentity(); if (!id) return;
  if (state._msgPublished === state.wallet.address) return;
  try {
    const acc = await getAccount(state.wallet.address);
    const want = msgWantKey(id);
    if (acc && acc.kem_pub === want) { state._msgPublished = state.wallet.address; return; }  // already bound
    // A brand-new wallet has no account on chain yet, and the relay refuses its tx ("Empty account"). Wait for the
    // first coins instead of submitting a tx that cannot land; the next call retries.
    if (!acc) return;
    const targetBlock = await nextTargetBlock();
    // Only the FIRST messaging key is free; replacing a bound one pays the minimum fee (the node's SPAM_HARDEN_HEIGHT
    // rule: a free, repeatable msgkey was free spam). A chain still before that rule refuses a fee on msgkey, so a
    // refusal naming the fee is retried once at 0.
    // (the HYBRID UPGRADE is free too, once: our bound ML-KEM key with our X25519 key appended — every wallet makes it at
    // the gate and nobody should pay for it; ops/transaction_ops._validate_msgkey)
    const upgrade = acc.kem_pub && want.length === 2432 && acc.kem_pub.length === 2368 && want.startsWith(acc.kem_pub);
    let out = await submitTransaction(await buildMsgkeyTx(state.wallet, want, targetBlock, nowSeconds(),
                                                    acc.kem_pub && !upgrade ? MIN_TX_FEE : 0));
    if (acc.kem_pub && !upgrade && out && out.data && !out.data.result && /fee must be 0/.test(String(out.data.message || "")))
      out = await submitTransaction(await buildMsgkeyTx(state.wallet, want, targetBlock, nowSeconds(), 0));
    // Only an ACCEPTED submit counts: a refusal returns result:false without throwing, and marking it published
    // left a newly funded wallet unreachable by DM for the rest of the session.
    if (out && out.data && out.data.result) state._msgPublished = state.wallet.address;
  } catch (e) {}
}

async function msgOpen() {
  const m = await loadMessaging();
  if (!m) { $("msgThread").innerHTML = '<div class="empty">' + escapeHtml(i18("msg.needBundle", "Messaging needs the ML-KEM crypto bundle — reload the page.")) + '</div>'; return; }
  if (!msgIdentity()) return;
  if (state._msgPublished !== state.wallet.address) msgPublishPrekey().catch(() => {});   // be reachable
  $("msgSendBtn").onclick = () => msgSend().catch(() => {});
  $("msgNewBtn").onclick = () => { state.msgActivePeer = null; $("msgTo").value = ""; $("msgBody").value = ""; renderMessages(); $("msgTo").focus(); };
  $("msgBody").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); msgSend().catch(() => {}); } };
  if (state.msgActivePeer) msgMarkRead(state.msgActivePeer);
  renderMessages();
  msgInitBackground().catch(() => {});   // starts the shared poll (badge) if not already running
  msgPoll().catch(() => {});
}

/* MESSAGES COMPLETE LIKE THE EXPLORER (operator 2026-12-09: "add autofill to Messages please the same as we did to
 * explorer, with support of aliases and such"): as "To" is typed, your own conversations and saved contacts come first —
 * by alias, nickname or address, at once and offline — then the chain's aliases and addresses from the node's /suggest
 * (the Explorer's endpoint). A native <datalist>, built as DOM nodes (names come from the chain, never HTML). Picking one
 * opens its conversation if you have one, or starts a new one, and puts the cursor in the message box. */
let _msgSuggestSeq = 0, _msgSuggestTimer = null, _msgSuggestTo = new Map();
function msgSuggestLocal(q) {
  const out = [], short = (a) => a.slice(0, 8) + "…" + a.slice(-6);
  let hist = {};
  try { hist = msgHistLoad() || {}; } catch (e) {}
  for (const [addr, c] of Object.entries(hist)) {
    if ((c && c.alias && c.alias.toLowerCase().startsWith(q)) || addr.startsWith(q)) out.push([(c && c.alias) || addr, addr, "💬 " + short(addr)]);
  }
  for (const b of addrBookLoad()) {
    if (b.addr.startsWith(q) || (b.label && b.label.toLowerCase().startsWith(q))) out.push([b.addr, b.addr, "⭐ " + (b.label || short(b.addr))]);
  }
  return out;
}
function msgSuggestFill(rows) {
  const dl = $("msgToList");
  if (!dl) return;
  const seen = new Set(), keep = rows.filter((r) => !seen.has(r[0]) && seen.add(r[0]));
  dl.replaceChildren(...keep.slice(0, 16).map(([v, , label]) => { const o = document.createElement("option"); o.value = v; o.label = label; return o; }));
  _msgSuggestTo = new Map(keep.map((r) => [r[0], r[1]]));
}
function msgSuggest() {
  clearTimeout(_msgSuggestTimer);
  const q = ($("msgTo").value || "").trim().toLowerCase().replace(/^@/, "");
  if (!q || q.length >= 50 || !/^[a-z0-9_-]+$/.test(q)) { msgSuggestFill([]); return; }
  const mine = msgSuggestLocal(q);
  msgSuggestFill(mine);                                   // yours at once; the chain's follow
  _msgSuggestTimer = setTimeout(async () => {
    const seq = ++_msgSuggestSeq;
    try {
      const d = await (await fetch(relayBase() + "/suggest?q=" + encodeURIComponent(q), { cache: "no-store" })).json();
      if (seq !== _msgSuggestSeq) return;                 // a later keystroke already asked: drop this stale answer
      msgSuggestFill([...mine, ...(d.aliases || []).map((a) => [a.name, a.address, "→ " + exShort(a.address, 10)]),
                      ...(d.addresses || []).map((a) => [a.address, a.address, rawToNado(BigInt(a.total || 0)) + " NADO"])]);
    } catch (e) { /* "To" works without suggestions */ }
  }, 150);
}
function msgSuggestInput(e) {
  // a suggestion picked from the list arrives as an input event with no typed character: open that conversation
  const v = ($("msgTo").value || "").trim().toLowerCase();
  if ((!e || !e.inputType || e.inputType === "insertReplacementText") && _msgSuggestTo.has(v)) {
    const addr = _msgSuggestTo.get(v);
    let hist = {};
    try { hist = msgHistLoad() || {}; } catch (x) {}
    state.msgActivePeer = hist[addr] ? addr : null;
    msgSuggestFill([]);
    renderMessages();
    $("msgTo").value = v;                                  // renderMessages must not lose what was picked
    $("msgBody").focus();
    return;
  }
  msgSuggest();
}

async function msgSend() {
  if (ml44Only(state.wallet, i18("sig.whatMsg", "Messaging"))) return;
  const m = await loadMessaging(); if (!m) return;
  const toRaw = ($("msgTo").value || "").trim().toLowerCase();
  const body = ($("msgBody").value || "").trim();
  if (!toRaw || !body) return;
  let addr = toRaw;
  if (!ADDR_RE_LOOSE.test(toRaw) && !MSIG_RE_I.test(toRaw)) {   // resolve an alias (msig… pays directly)
    const owner = await resolveAlias(toRaw.replace(/^@/, ""));
    if (!owner) { $("msgHint").textContent = i18("msg.noAlias", "No such alias:") + " " + toRaw; return; }
    addr = owner;
  }
  const id = msgIdentity(), ts = _nowSec();
  const hist = msgHistLoad();
  const conv = (hist[addr] = hist[addr] || { alias: (addr !== toRaw ? toRaw : null), messages: [] });
  const kemPub = await msgFetchKemPub(addr);
  if (!kemPub) {
    conv.messages.push({ id: "local-" + ts + "-" + Math.floor(Math.random() * 1e6), dir: "out", body, ts,
      status: "undelivered", reason: i18("msg.noKeyYet", "no messaging key on-chain yet — they need to open NADO once to publish it") });
    msgHistSave(hist); $("msgBody").value = ""; renderMessages(); return;
  }
  let res, mid;
  try {
    const env = msgSeal(m, id, addr, kemPub, { type: "msg", from: state.wallet.address, alias: myPrimaryAlias(), body, ts }, ts);
    mid = m.messageId(env);
    res = await (await fetch(relayBase() + "/message", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(env) })).json();
  } catch (e) { res = { result: false, reason: e && e.message || i18("msg.sendFail", "send failed") }; }
  conv.messages.push({ id: mid || ("local-" + ts), dir: "out", body, ts,
    status: (res && res.result) ? "sent" : "undelivered", reason: (res && res.result) ? null : (res && res.reason || i18("msg.sendFail", "send failed")) });
  msgHistSave(hist); $("msgBody").value = ""; renderMessages();
}

async function msgSendAck(m, id, toAddr, ackId) {
  const kemPub = await msgFetchKemPub(toAddr);
  if (!kemPub) return;
  const ts = _nowSec();
  let env; try { env = msgSeal(m, id, toAddr, kemPub, { type: "ack", from: state.wallet.address, ackId, ts }, ts); } catch (e) { return; }
  try { await fetch(relayBase() + "/message", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(env) }); } catch (e) {}
}

async function msgPoll() {
  const m = await loadMessaging(); if (!m || !state.wallet) return;
  const id = msgIdentity(); if (!id) return;
  let data;
  try { data = await (await fetch(relayBase() + "/tags?since=" + msgCursor(), { cache: "no-store" })).json(); }
  catch { return; }
  const hist = msgHistLoad();
  let maxSeq = msgCursor(), changed = false;
  for (const t of (data.tags || [])) {
    if (t.seq > maxSeq) maxSeq = t.seq;
    let env;
    try { env = (await (await fetch(relayBase() + "/message?id=" + t.id, { cache: "no-store" })).json()).message; } catch { continue; }
    if (!env) continue;
    let pt = null;
    if (env.v === 2 || env.v === 3) {                            // ratchet (v3 = hybrid): open against our sessions (commits state on success)
      const st = msgSessLoad();
      const r = m.ratchetOpen(id, st, env, _nowSec());
      if (r) { msgSessSave(st); pt = r.pt; }
    } else pt = m.tryOpen(id, env);                               // v1 legacy (pre-ratchet wallets)
    if (!pt) continue;                                            // not ours (or not decryptable)
    if (pt.type === "ack") {
      for (const c of Object.values(hist)) for (const msg of c.messages)
        if (msg.dir === "out" && msg.id === pt.ackId && msg.status !== "delivered") { msg.status = "delivered"; changed = true; }
    } else if (pt.type === "zbill" && typeof pt.code === "string" && pt.code.startsWith("zbill")) {
      // A shielded banknote delivered over the message channel. Banking it is LOCAL — it moves no funds
      // out and it only works if the note was committed to OUR shieldOwner — so it may auto-run, on the
      // same reasoning applyClaimRequest already uses for a #claim deep link. It still lands in the
      // conversation as a normal message so the transfer is visible rather than silent.
      const from = pt.from || env.sender;
      const conv = (hist[from] = hist[from] || { alias: pt.alias || null, messages: [] });
      if (pt.alias && !conv.alias) conv.alias = pt.alias;
      if (!conv.messages.some(x => x.id === t.id)) {
        const viewing = state.activeTab === "messages" && state.msgActivePeer === from;
        conv.messages.push({ id: t.id, dir: "in", ts: pt.ts || env.ts, status: "received", read: viewing,
          body: pt.body || (i18("shield.dmBody", "A private NADO banknote — open to claim:") + " " + claimLink(pt.code)) });
        changed = true;
        msgSendAck(m, id, from, t.id).catch(() => {});
        if (state.wallet && !state.locked && $("zrecvCode")) {
          $("zrecvCode").value = pt.code;
          doReceiveShielded().catch(() => {});   // already-held / not-yet-settled both report themselves
        }
      }
    } else {
      const from = pt.from || env.sender;
      const conv = (hist[from] = hist[from] || { alias: pt.alias || null, messages: [] });
      if (pt.alias && !conv.alias) conv.alias = pt.alias;
      if (!conv.messages.some(x => x.id === t.id)) {
        const viewing = state.activeTab === "messages" && state.msgActivePeer === from;
        conv.messages.push({ id: t.id, dir: "in", body: pt.body, ts: pt.ts || env.ts, status: "received", read: viewing });
        changed = true;
        msgSendAck(m, id, from, t.id).catch(() => {});           // confirm delivery to the sender
      }
    }
  }
  const now = _nowSec();
  for (const c of Object.values(hist)) for (const msg of c.messages)
    if (msg.dir === "out" && msg.status === "sent" && now - msg.ts > 7 * 86400) {
      msg.status = "undelivered"; msg.reason = "not delivered — hasn't come online in 7 days"; changed = true;
    }
  if (maxSeq > msgCursor()) msgSetCursor(maxSeq);
  if (changed) { msgHistSave(hist); if (state.activeTab === "messages") renderMessages(); }
  updateMsgBadge();
}

// ---- unread badge on the Messages tab ---------------------------------------------------------
function msgUnreadCount() {
  const hist = msgHistLoad(); let n = 0;
  for (const c of Object.values(hist)) for (const msg of c.messages) if (msg.dir === "in" && !msg.read) n++;
  return n;
}
function updateMsgBadge() {
  const el = $("msgBadge"); if (!el) return;
  const n = msgUnreadCount();
  if (n > 0) { el.textContent = n > 99 ? "99+" : String(n); el.classList.remove("hidden"); }
  else el.classList.add("hidden");
}
function msgMarkRead(peer) {
  const hist = msgHistLoad(); const c = hist[peer]; if (!c) return;
  let changed = false;
  for (const msg of c.messages) if (msg.dir === "in" && !msg.read) { msg.read = true; changed = true; }
  if (changed) { msgHistSave(hist); updateMsgBadge(); }
}

// Background messaging: derive identity, publish the prekey, and poll so the unread badge updates even
// while another tab is open. Starts once per session after the wallet is ready.
async function msgInitBackground() {
  if (state._msgBgStarted) return;
  const m = await loadMessaging(); if (!m || !state.wallet) return;
  state._msgBgStarted = true;
  if (state._msgPublished !== state.wallet.address) msgPublishPrekey().catch(() => {});
  msgPoll().catch(() => {});
  if (!state._msgPollTimer) state._msgPollTimer = setInterval(() => { msgPoll().catch(() => {}); }, 20000);
}

function _msgStatusLabel(msg) {
  if (msg.dir === "in") return "";
  if (msg.status === "delivered") return i18("msg.st.delivered", "✓ delivered");
  if (msg.status === "sent") return i18("msg.st.sent", "· sent");
  if (msg.status === "undelivered") return "✕ " + (msg.reason || i18("msg.st.undelivered", "not delivered"));
  return "";
}

function renderMessages() {
  const listEl = $("msgConvList"), threadEl = $("msgThread");
  if (!listEl || !threadEl) return;
  const hist = msgHistLoad();
  const peers = Object.keys(hist).sort((a, b) => _lastTs(hist[b]) - _lastTs(hist[a]));
  // conversation list
  if (!peers.length) {
    listEl.innerHTML = '<div class="small faint" style="padding:4px 0">' + escapeHtml(i18("msg.noConv", "No conversations yet — enter an alias or address above and say hi.")) + '</div>';
  } else {
    listEl.innerHTML = peers.map((p) => {
      const c = hist[p], last = c.messages[c.messages.length - 1];
      const name = c.alias ? "@" + escapeHtml(c.alias) : escapeHtml(p.slice(0, 18)) + "…";
      const active = state.msgActivePeer === p ? " msgconv-active" : "";
      const prev = last ? escapeHtml((last.dir === "out" ? i18("msg.youPrefix", "You: ") : "") + last.body).slice(0, 46) : "";
      return `<button class="msgconv${active}" data-peer="${escapeHtml(p)}"><b>${name}</b><span class="small faint">${prev}</span></button>`;
    }).join("");
    listEl.querySelectorAll(".msgconv").forEach((b) => b.onclick = () => {
      state.msgActivePeer = b.dataset.peer;
      const c = hist[b.dataset.peer];
      $("msgTo").value = c && c.alias ? c.alias : b.dataset.peer;
      msgMarkRead(b.dataset.peer);
      renderMessages();
    });
  }
  // active thread
  const peer = state.msgActivePeer;
  if (!peer || !hist[peer]) {
    threadEl.innerHTML = '<div class="msgempty">' +
      escapeHtml(i18("msg.pick", "Select a conversation, or enter an alias/address above and send a message.")) + '</div>';
    return;
  }
  threadEl.innerHTML = hist[peer].messages.map((msg) => {
    const cls = msg.dir === "out" ? "msgbubble out" : "msgbubble in";
    const status = _msgStatusLabel(msg);
    return `<div class="${cls}"><div class="msgtext">${escapeHtml(msg.body)}</div>` +
      `<div class="msgmeta small faint">${_msgTime(msg.ts)}${status ? " · " + escapeHtml(status) : ""}</div></div>`;
  }).join("");
  threadEl.scrollTop = threadEl.scrollHeight;
}
function _msgTime(ts) { try { return new Date(ts * 1000).toLocaleString(); } catch { return ""; } }

/* ----------------------------------------------------------------------------------------------
 * Treasury Quorum tab (doc/treasury.md §3.3/§3.6): the treasury is spent ONLY when bonded stakers approve.
 * Propose a spend + vote (a fee-bearing treasury_vote whose approval weight is snapshotted), and execute a
 * proposal once it passes the 2/3 activated-stake quorum. pid is computed client-side (byte-identical to the
 * node's hashing.treasury_proposal_id — verified), so a vote binds to EXACTLY the displayed spend.
 * -------------------------------------------------------------------------------------------- */
const TREASURY_PROPOSAL_TTL = 43200;   // default proposal lifetime in blocks (must be <= node TREASURY_PROPOSAL_MAX_TTL)
function treasuryProposalId(recipient, amount, memo, nonce, expiry) {
  return blake2bHash(["treasury_spend", recipient, amount, memo || "", nonce, expiry]);
}
async function submitTreasurySpend(kind, recipient, amountRaw, memo, nonce, expiry, choice) {
  const latest = await getLatestBlock();
  if (!latest || typeof latest.block_number !== "number") throw new RelayUnreachable("relay unavailable");
  const exp = (expiry != null) ? expiry : latest.block_number + TREASURY_PROPOSAL_TTL;   // propose -> fresh window
  const spend = { recipient, amount: amountRaw, memo: memo || "", nonce, expiry: exp };
  const data = { pid: treasuryProposalId(recipient, amountRaw, memo, nonce, exp), spend };
  if (kind === "treasury_vote") data.choice = choice || "yes";   // yes=approve, no=oppose/withdraw (re-vote overwrites)
  const draft = { sender: state.wallet.address, recipient: kind, amount: 0, timestamp: nowSeconds(),
    data,
    nonce: randNonce(), public_key: state.wallet.publicKey,
    max_block: latest.block_number + 8, chain_id: CHAIN_ID };
  return submitTransaction(await finalizeTransaction(draft, state.wallet, MIN_TX_FEE));
}
async function proposeSpend() {
  const msg = $("qPropMsg");
  try {
    let to = ($("qPropRecipient").value || "").trim().toLowerCase();
    if (to !== "faucet" && looksLikeAlias(to)) {                  // accept a human-readable alias, resolve to its owner
      msg.textContent = i18("quorum.resolving", "Resolving alias…");   // ("faucet" is the reserved prize bank, never an alias)
      const owner = await resolveAlias(to);
      if (!owner) throw new Error(i18("quorum.aliasErr", "Alias not found."));
      to = owner;
    }
    if (to !== "faucet" && (to.length !== ADDR_LEN || !ADDR_RE.test(to))) throw new Error(i18("quorum.badAddr", "Enter a valid NADO address, a registered alias, or 'faucet'."));
    const amtRaw = nadoToRaw($("qPropAmount").value || "");
    if (!(amtRaw > 0n)) throw new Error(i18("quorum.badAmount", "Enter a positive amount."));
    const memo = ($("qPropMemo").value || "").slice(0, 256);
    msg.textContent = i18("quorum.submitting", "Submitting…");
    const res = await submitTreasurySpend("treasury_vote", to, Number(amtRaw), memo, randNonce(10));
    msg.textContent = res.ok ? i18("quorum.proposed", "Proposed + voted yes ✓") : ((res.data && res.data.message) || i18("quorum.rejected", "Rejected"));
    if (res.ok) { $("qPropRecipient").value = $("qPropAmount").value = $("qPropMemo").value = ""; setTimeout(() => renderQuorum().catch(() => {}), 1500); }
  } catch (e) { msg.textContent = e.message; }
}
async function _qAct(kind, p, choice, btn) {
  const label = btn ? btn.textContent : null;
  if (btn) { btn.disabled = true; btn.textContent = i18("quorum.sending", "Submitting…"); }
  try {
    const res = await submitTreasurySpend(kind, p.recipient, p.amount, p.memo, p.nonce, p.expiry, choice);
    if (res.ok) {
      toast(kind === "treasury_execute"
        ? i18("quorum.execOk", "Payout triggered ✓ — it settles on-chain in a few blocks.")
        : i18("quorum.voteOk", "Vote submitted ✓ — it counts in a few blocks."), "info", 6000);
      if (btn) btn.textContent = i18("quorum.pending", "Pending…");   // stays disabled until the re-render replaces it
      // a treasury tx confirms a few blocks later, so refresh several times instead of once
      [4000, 10000, 20000, 35000].forEach((t) => setTimeout(() => renderQuorum().catch(() => {}), t));
    } else {
      if (btn) { btn.disabled = false; btn.textContent = label; }
      uiAlert((res.data && res.data.message) || i18("quorum.rejected", "Rejected"));
    }
  } catch (e) {
    if (btn) { btn.disabled = false; btn.textContent = label; }
    uiAlert(e.message);
  }
}
async function renderQuorum() {
  const box = $("qProposals");
  if (!box) return;
  if ($("qPropBtn")) $("qPropBtn").onclick = proposeSpend;
  wireAutoVoteToggle();
  if ($("qPropMine")) $("qPropMine").onclick = () => { if (state.wallet) $("qPropRecipient").value = state.wallet.address; };
  let d;
  // Ask for OUR vote state alongside the tally. Without it a client cannot tell "nobody voted" from "I
  // already voted", which the auto-voter below needs as ground truth — localStorage is per-browser, so a
  // second device or a cleared cache would re-submit a fee-bearing vote on every refresh.
  const _me = (state.wallet && state.wallet.address) ? "?address=" + encodeURIComponent(state.wallet.address) : "";
  try { d = await (await fetch(relayBase() + "/treasury_status" + _me, { cache: "no-store" })).json(); }
  catch (e) { box.textContent = i18("quorum.loadErr", "Could not load treasury status."); return; }
  if ($("qTreasury")) $("qTreasury").textContent = rawToNado(BigInt(d.treasury || 0)) + " NADO";
  if ($("qMaxSpend")) $("qMaxSpend").textContent = rawToNado(BigInt(d.max_spend || 0)) + " NADO";
  if ($("qBurn")) $("qBurn").textContent = "#" + (d.next_burn_block || 0);
  // voter eligibility: only bonded (savings-lane) stake may propose or vote
  let bonded = 0n;
  try { const acc = await getAccount(state.wallet.address); bonded = BigInt((acc && acc.bonded) || 0); } catch (e) {}
  const canPropose = bonded >= B_MIN_RAW;
  const total = num(d.total_activated_shares) || 0;
  if ($("qPropBtn")) $("qPropBtn").disabled = !canPropose;
  if ($("qStatus")) {
    if (!canPropose) $("qStatus").innerHTML = '<span class="warn">' + i18("quorum.needBond2", "Proposing and voting need a bonded stake of at least {min} NADO — you have {have} NADO bonded. Bond more in the Savings tab (balance alone doesn't count).", { min: rawToNado(B_MIN_RAW), have: rawToNado(bonded) }) + "</span>";
    else if (total === 0) $("qStatus").innerHTML = '<span class="faint">' + i18("quorum.aging", "Bonded ✓ — your stake counts toward votes once it passes the activation window.") + "</span>";
    else $("qStatus").innerHTML = '<span class="ok">' + i18("quorum.canVote", "You can propose and vote (bonded ✓).") + "</span>";
  }
  const props = d.proposals || [];
  if (!props.length) { box.innerHTML = `<p class="small faint">${i18("quorum.none", "No proposals yet.")}</p>`; return; }
  // Deep link: /quorum#prop=<pid prefix> highlights + scrolls to that proposal (the #<pid> anchor on
  // each card copies its own such link). The pid comes from relay JSON, so it is hex-sanitized before
  // it reaches an id/href (H-5 pattern — never trust relay strings in an innerHTML sink).
  const hl = ((location.hash.match(/^#prop=([0-9a-f]{8,64})$/i) || [])[1] || "").toLowerCase();
  box.innerHTML = props.map((p, i) => {
    const appr = num(p.approving_shares) || 0;
    // NEVER ROUND UP ACROSS THE LINE (operator 2026-12-07: "payout not working … 67% of stake · needs 2/3" — 1,568 of 2,357
    // is 66.5%, short of the 1,572 that pass; Math.round showed 67%). Floored to a tenth, and an open proposal says how
    // many shares it still needs: passing is approving * 3 > total * 2 (ops/settlement_ops.treasury_justified), strictly.
    const pct = total > 0 ? Math.min(100, Math.floor(appr * 1000 / total) / 10) : 0;
    const need = total > 0 ? Math.max(0, Math.floor(total * 2 / 3) + 1 - appr) : 0;
    const stKey = p.status === "executed" ? "quorum.executed" : (p.status === "passed" ? "quorum.passed" : "quorum.open");
    const stEn = p.status === "executed" ? "paid ✓" : (p.status === "passed" ? "passed — ready" : "open");
    const canVote = canPropose && p.status === "open";
    const canExec = canPropose && p.status === "passed" && p.within_cap;
    const pid16 = String(p.pid || "").toLowerCase().replace(/[^0-9a-f]/g, "").slice(0, 16);
    const isHl = !!hl && !!pid16 && pid16.startsWith(hl);
    return `<div class="stat mt${isHl ? " prop-hl" : ""}"${pid16 ? ` id="prop-${pid16}"` : ""} style="text-align:left">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:center">
        <b>${rawToNado(BigInt(p.amount || 0))} NADO</b>
        <span style="display:flex;gap:8px;align-items:center">${pid16 ? `<a class="prop-link mono small" href="/quorum#prop=${pid16}" title="${escapeHtml(i18("quorum.linkTip", "Copy a shareable link to this proposal"))}">#${pid16.slice(0, 8)}</a>` : ""}<span class="badge ${p.status === "open" ? "idle" : "ok"}">${i18(stKey, stEn)}</span></span></div>
      <div class="small faint">→ ${exReservedOrAddr(p.recipient || "")}${p.memo ? " · " + escapeHtml(p.memo) : ""}</div>
      <div class="progress mt" style="position:relative"><span style="display:block;height:100%;width:${pct}%;background:var(--accent)"></span><span class="q-line" title="2/3" style="position:absolute;top:-3px;bottom:-3px;left:66.667%;width:2px;background:var(--text)"></span></div>
      <div class="small faint">${i18("quorum.tally", "{pct}% of stake · needs 2/3 · {v} voter(s)", { pct, v: Number(p.voters) || 0 })}${p.within_cap ? "" : " · " + i18("quorum.overCap", "over cap")}${p.status === "open" && need > 0 ? " · <b>" + escapeHtml(i18("quorum.short", "{n} more {n|one:share|other:shares} to pass", { n: need })) + "</b>" : ""}</div>
      ${canVote ? `<button class="accent mt small qvote" data-i="${i}" style="width:100%">${i18("quorum.voteYes", "Vote yes")}</button>` : ""}
      ${canVote ? `<button class="ghost mt small qoppose" data-i="${i}" style="width:100%">${i18("quorum.oppose", "Oppose / withdraw vote")}</button>` : ""}
      ${canExec ? `<button class="primary mt small qexec" data-i="${i}" style="width:100%">${i18("quorum.execute", "Execute payout")}</button>` : ""}</div>`;
  }).join("");
  if (hl && !renderQuorum._scrolled) {   // scroll once per page load, not on every refresh re-render
    const el = box.querySelector(".prop-hl");
    if (el) { renderQuorum._scrolled = true; el.scrollIntoView({ block: "center", behavior: "smooth" }); }
  }
  box.querySelectorAll(".qvote").forEach(b => b.onclick = () => _qAct("treasury_vote", props[+b.dataset.i], "yes", b));
  box.querySelectorAll(".qoppose").forEach(b => b.onclick = () => _qAct("treasury_vote", props[+b.dataset.i], "no", b));
  box.querySelectorAll(".qexec").forEach(b => b.onclick = () => _qAct("treasury_execute", props[+b.dataset.i], undefined, b));
  autoVoteYes(props, canPropose).catch(() => {});
}

/* AUTO-VOTE YES (opt-in, off by default).
 *
 * Votes yes on every OPEN proposal this wallet has not already voted on, while the wallet is open. This
 * approves real treasury money on spends the user has never read, so it is deliberately narrow:
 *
 *   • VOTES ONLY. It never executes a payout — that stays a manual button, because executing is what
 *     actually MOVES the money and is irreversible.
 *   • NEEDS `voted` FROM THE NODE. If the relay is too old to return the flag, the auto-voter stays off
 *     rather than guessing: a re-vote overwrites harmlessly but costs a fee every refresh, and
 *     renderQuorum re-runs on a timer. Silently burning fees in a loop is the worst failure here.
 *   • ONE AT A TIME, and never re-entrant — renderQuorum is called from several timers.
 *   • REMEMBERS WHAT IT SUBMITTED this session, because a vote takes a few blocks to confirm and the next
 *     refresh would otherwise see voted=false and submit again.
 */
const _autoVoted = new Set();          // pids submitted this session (confirmation lags by a few blocks)
let _autoVoting = false;
// SHIPPED DEFAULT: auto-approve treasury spends paying this address. ON by default, and deliberately
// RESTRICTED to this one recipient rather than "approve everything" — a default that approved any proposal
// would hand a yes vote to whoever proposed first.
// The user can clear the list (auto-approve every recipient), edit it, or switch the whole thing off; the
// Quorum tab states plainly that it is on, what it votes for, and that each vote costs a fee. It is a
// visible default, not a silent one — a wallet must never spend someone's fees or cast their governance
// vote in a way they cannot see.
// "faucet" ships alongside it: a treasury spend to the faucet refills the public prize bank that pays
// new miners, so it is the one recipient whose proposals are self-evidently in every holder's interest —
// and it is a RESERVED name, not an address anyone can claim, so it cannot be squatted or redirected.
// (The chain already treats it as the single reserved recipient a treasury spend may pay; account_ops
// routes it through BRIDGE_ESCROW so the coins have a real exit path.)
const AUTO_VOTE_DEFAULT_ALLOW = ["b7a08de8351e3af97f6f2bbcb19f2a8c722abad81c3460caf9", "faucet"];
// KEY IS VERSIONED, and that is not cosmetic. The first cut of this box wired `ta.onchange = ta.onblur`,
// and BLUR FIRES WITHOUT AN EDIT — so merely opening the Quorum tab and clicking away wrote "" to storage.
// Since "" legitimately means "the user cleared the list, approve any recipient", every wallet that had
// seen that build was indistinguishable from a deliberate clear, and the shipped default could never apply
// to it. Bumping the key retires those accidental writes exactly once; a real choice made under _v2 sticks.
// KEY STAYS AT v2 — deliberately. Bumping it would push the new shipped default to wallets already in
// the wild, but at the cost of WIPING every list a user had customised, and a customised allow-list is a
// governance preference, not chain state: it must survive. The upgrade below reaches the same wallets
// without destroying anything.
const AUTO_VOTE_ALLOW_KEY = "nado_auto_vote_allow_v2";
// The previous shipped default. A stored list EXACTLY equal to it was never actually customised — it is
// the default that got written to storage (an edit, or the accidental blur write described above) — so it
// may safely follow the default forward. Any other list is the user's own and is returned untouched.
// ONE LIST PER EARLIER SHIPPED DEFAULT. The gen-28 reroll moved the operator's address to format 2, so the gen-27 default
// (old address + "faucet") is itself now a never-customised default that must follow forward — an old 46-char address
// matches no proposal on a format-2 chain, and the list would silently approve only "faucet".
const AUTO_VOTE_PREV_DEFAULTS = [["27f2870bb2969a4d2b9d4eea303bedea996b9ccc93479f"],
                                 ["27f2870bb2969a4d2b9d4eea303bedea996b9ccc93479f", "faucet"]];
// THREE MODES, ONE CHOICE (operator 2026-11-21: "people will probably abuse this ... auto vote on whitelisted / auto vote
// on all / no auto vote"): "list" — yes on proposals paying a listed recipient (the default, as before); "all" — yes on
// every open proposal, a deliberate choice; "off". Until then a CLEARED recipient box meant "approve everyone", one
// stray delete away; now everyone is its own mode and an empty list in "list" mode approves no one. A wallet without a
// stored mode keeps what it had: switched off stays off, a deliberately cleared list (which meant everyone) is "all",
// anything else "list".
const AUTO_VOTE_MODES = ["list", "all", "off"];
function autoVoteMode() {
  try {
    const m = localStorage.getItem("nado_auto_vote_mode");
    if (AUTO_VOTE_MODES.includes(m)) return m;
    if (localStorage.getItem("nado_auto_vote_yes") === "0") return "off";
    if (localStorage.getItem(AUTO_VOTE_ALLOW_KEY) === "") return "all";
    return "list";
  } catch (e) { return "list"; }
}
function autoVoteEnabled() { return autoVoteMode() !== "off"; }
function autoVoteAllow() {
  try {
    const raw = localStorage.getItem(AUTO_VOTE_ALLOW_KEY);
    if (raw === null) return AUTO_VOTE_DEFAULT_ALLOW.slice();   // untouched -> the shipped default
    const list = raw.split(/[\s,]+/).filter(Boolean);           // "" means the user CLEARED it (autoVoteMode reads that as "all")
    // NON-DESTRUCTIVE UPGRADE: a stored list identical to the PREVIOUS shipped default was never a real
    // choice, so it follows the default forward and picks up "faucet". A list the user actually edited —
    // including one they cleared, and including one they deliberately removed faucet from — is returned
    // exactly as stored. Settings are preserved; only the un-customised default moves.
    if (AUTO_VOTE_PREV_DEFAULTS.some(prev => list.length === prev.length && list.every((x, i) => x === prev[i])))
      return AUTO_VOTE_DEFAULT_ALLOW.slice();
    return list;
  } catch (e) { return AUTO_VOTE_DEFAULT_ALLOW.slice(); }
}

/* WHICH proposals to auto-vote — pure, so the fee-safety rules are testable without a DOM or a chain.
 * Returns {pick:[...], reason} where reason is "" when pick is authoritative. Every rule here exists to
 * stop the wallet spending fees in a loop, which is the only way this feature can quietly hurt someone. */
function autoVotePicks(props, canPropose, submitted, allow, mode = "list") {
  if (!canPropose) return { pick: [], reason: "ineligible" };
  const open = (props || []).filter(p => p && p.status === "open");
  // A node that does not report `voted` cannot tell us what we already did. Voting anyway re-submits a
  // fee-bearing vote on EVERY refresh (a re-vote overwrites, so it is silent), and renderQuorum runs on a
  // timer — so refuse rather than guess.
  if (open.some(p => typeof p.voted !== "boolean")) return { pick: [], reason: "no_voted_flag" };
  // THE MODE (autoVoteMode): "all" approves every open proposal; "list" only those paying a listed recipient — an EMPTY
  // list approves no one (it meant everyone until "all" became its own choice, 2026-11-21); "off" nothing. `voted` is
  // "has cast a vote, yes OR no", so a deliberate no is never flipped to yes.
  if (mode === "off") return { pick: [], reason: "" };
  const wl = (allow || []).map(a => String(a).trim().toLowerCase()).filter(Boolean);
  const ok = (p) => mode === "all" || wl.indexOf(String(p.recipient || "").toLowerCase()) !== -1;
  return { pick: open.filter(p => !p.voted && !submitted.has(p.pid) && ok(p)), reason: "" };
}

async function autoVoteYes(props, canPropose) {
  const note = $("qAutoYesMsg");
  if (!autoVoteEnabled() || _autoVoting || !state.wallet) return;
  const { pick: todo, reason } = autoVotePicks(props, canPropose, _autoVoted, autoVoteAllow(), autoVoteMode());
  if (reason === "no_voted_flag") {
    if (note) note.innerHTML = '<span class="warn">' + i18("quorum.autoYesNoFlag",
      "Auto-vote is idle: this node doesn't report whether you've already voted, and voting blindly would resubmit a fee every refresh.") + "</span>";
    return;
  }
  if (reason) return;
  if (!todo.length) { if (note) note.textContent = ""; return; }
  _autoVoting = true;
  try {
    for (const p of todo) {
      _autoVoted.add(p.pid);           // mark BEFORE awaiting: a concurrent render must not queue it twice
      if (note) note.textContent = i18("quorum.autoYesSending", "Auto-voting yes on {n} proposal(s)…", { n: todo.length });
      try {
        const res = await submitTreasurySpend("treasury_vote", p.recipient, p.amount, p.memo, p.nonce, p.expiry, "yes");
        if (!res.ok) {
          _autoVoted.delete(p.pid);    // a rejection is not a vote — let a later pass retry
          if (note) note.innerHTML = '<span class="warn">' + escapeHtml((res.data && res.data.message) || i18("quorum.rejected", "Rejected")) + "</span>";
          break;                       // stop the batch: the next one almost certainly fails the same way
        }
      } catch (e) {
        _autoVoted.delete(p.pid);
        if (note) note.innerHTML = '<span class="warn">' + escapeHtml(String(e.message || e)) + "</span>";
        break;
      }
    }
    if (note && !note.querySelector(".warn")) {
      note.textContent = i18("quorum.autoYesDone", "Auto-voted yes ✓ — votes count in a few blocks.");
      [6000, 15000, 30000].forEach(t => setTimeout(() => renderQuorum().catch(() => {}), t));
    }
  } finally { _autoVoting = false; }
}
// FROM EVERY TAB, ON A TIMER (operator 2026-11-21: "default tab and all other tabs should also check periodically and
// vote"): autoVoteYes ran only when the Quorum view was drawn — opening that tab, or just after a vote there — so a wallet
// left on its home screen never voted, and "dex funding" sat at 73 of 1,354 shares. The wallet's poll (every tab) now
// asks once a minute: this wallet's bonded stake (no vote counts without it — an unbonded wallet asks nothing further),
// then the open proposals WITH its own vote state, and hands them to autoVoteYes — the same rules: votes only, never a
// payout; allow-listed recipients only, the list read fresh each pass (an address taken off the list gets no further
// vote, "unless of course an address was removed from the whitelist"); each proposal once; idle without the node's
// `voted` flag.
const AUTO_VOTE_EVERY_MS = 60000;
let _autoVoteAt = 0;
async function autoVoteTick(now = Date.now()) {
  if (!autoVoteEnabled() || !state.wallet || _autoVoting || now - _autoVoteAt < AUTO_VOTE_EVERY_MS) return false;
  _autoVoteAt = now;
  const acc = await getAccount(state.wallet.address);
  const canPropose = BigInt((acc && acc.bonded) || 0) >= B_MIN_RAW;
  if (!canPropose) return false;
  const d = await (await fetch(relayBase() + "/treasury_status?address=" + encodeURIComponent(state.wallet.address), { cache: "no-store" })).json();
  await autoVoteYes(d.proposals || [], canPropose);
  return true;
}
function wireAutoVoteToggle() {
  const el = $("qAutoMode");
  if (!el) return;
  el.value = autoVoteMode();           // "list" by default, scoped to AUTO_VOTE_DEFAULT_ALLOW
  const row = $("qAutoYesRow"), ta = $("qAutoYesAllow");
  const show = () => { if (row) row.classList.toggle("hidden", el.value !== "list"); };   // the recipients matter in "list" alone
  if (ta && !ta._wired) {
    ta._wired = true;
    ta.value = autoVoteAllow().join("\n");
    // `change` ONLY — never `blur`. A textarea's change event fires on blur *if the value was edited*;
    // blur fires regardless, which is how an untouched box silently persisted "" and looked like a
    // deliberate "approve any recipient".
    ta.onchange = () => {
      try { localStorage.setItem(AUTO_VOTE_ALLOW_KEY, (ta.value || "").trim()); } catch (e) {}
      renderQuorum().catch(() => {});
    };
  }
  show();
  el.onchange = () => {
    if (!AUTO_VOTE_MODES.includes(el.value)) return;
    try { localStorage.setItem("nado_auto_vote_mode", el.value); } catch (e) {}
    show();
    if (el.value !== "off") renderQuorum().catch(() => {});
    else { const n = $("qAutoYesMsg"); if (n) n.textContent = ""; }
  };
}

/* ----------------------------------------------------------------------------------------------
 * Shielded pool (doc/privacy.md, doc/stwo-migration.md §5.1) — deposit/withdraw against the exec layer's Stwo pool.
 * Notes are private, so the wallet keeps its OWN notes locally (localStorage per address); the pool never reveals
 * which note is whose.
 * -------------------------------------------------------------------------------------------- */
// ONE POOL (G6, doc/stwo-migration.md §9.5). The legacy, field and wide pools are closed and were measured EMPTY on the
// live chain (2026-10-25: 0 commitments, pool_value 0), their deposits refused by L1 and their spends by the exec layer
// from block 1 (gen 28's PRIVACY_PAUSE / WIDE_DEPOSIT_CLOSE / STWO_POOL gates, inlined), and a reroll refuses to carry a
// note in any of them. So the wallet builds Stwo notes and proofs only: no alghash2, no joinsplit2/3, no proof_rules.
// INVARIANT: never reintroduce a fallback to another pool — a deposit escrowed under another pool's owner lands in the
// Stwo pool where no key can ever spend it.
let _shieldTip = 0;
function ensureShielded() {}                      // kept for its callers: the Stwo module loads in refreshShieldRules
/* THE GATE: the Stwo pool is live from block 1 (gen 28's STWO_POOL_HEIGHT, 1 from gen 29, inlined in G9 — no longer in
 * /protocol.js). Judged at tip + 1, because a note or proof built now lands in a later block; BigInt() keeps the old
 * verdict on a tip that is not a number (it throws, and refreshShieldRules keeps what it knew). INVARIANT: the same
 * height the node uses (ExecState.rules_stwo_pool, execnode._stwo_pool_next). */
let _stwoGate = false, _stwo = null;
function stwoGateLive(tip) {
  return BigInt(tip) + 1n >= 1n;
}
async function _refreshStwo(tip) {
  _stwoGate = stwoGateLive(tip);
  if (_stwoGate && !_stwo) { try { _stwo = await import("./stark/stwo_js.js"); } catch (e) { _stwo = null; } }
}
// resolved once per action (awaited by every shielded entry point) and read synchronously after that, because the
// owner/address helpers are called from synchronous render paths
async function refreshShieldRules() {
  try {
    const st = await (await fetch(relayBase() + "/status", { cache: "no-store" })).json();
    _shieldTip = Number(st.latest_block_height || 0);
    await _refreshStwo(_shieldTip);
  } catch (e) { /* relay unreachable: keep what we knew; shieldPaused stops an action that cannot be built */ }
  return shieldStwo();
}
function shieldStwo() { return _stwoGate && !!_stwo; }
// THE GATE IS LIVE BUT THE MODULE DID NOT LOAD: every shielded action stops (shieldPaused) and the page says why.
function stwoMissing() { return _stwoGate && !_stwo; }
// Every shielded entry point that builds a transaction calls this right after refreshShieldRules().
function shieldPaused() {
  if (staleChain) { log("err", staleChainMsg(staleChain)); return true; }   // a stale tab proves and relays nothing (PAGE_CHAIN)
  if (stwoMissing()) { log("err", i18("shield.stwoLoadFail", "Private banknotes could not load on this page. Check your connection and reload.")); return true; }
  if (shieldStwo()) return false;
  log("err", i18("shield.paused", "Private banknotes are paused for a security upgrade. Your public balance is not affected."));
  return true;
}
// owner ids and commitments as the wire carries them: 64-hex digests (static/stark/stwo_js.js), passed through
function ownerStr(o) { return String(o); }
function ownerParse(str) { return String(str).toLowerCase(); }
function cmStr(cm) { return String(cm); }
function noteCommit(value, owner, rho) { return _stwo.commit(BigInt(value), owner, BigInt(rho)); }
function shieldStoreKey() { return "nado.shieldf." + (state.wallet ? state.wallet.address : "none"); }
// ONLY STWO NOTES ARE THIS WALLET'S BALANCE. A Stwo note carries an explicit pool tag (saveNotes stamps it): its cm is
// 64 hex like a wide note's, so without the tag a wide note would count. A wide or legacy note left in a browser's
// storage is never shown, summed or deleted (both pools were empty on chain when the wallet dropped them, so any such
// entry is one that never landed or was already spent) — saveNotes keeps it on disk untouched.
function _notePool(n) { return n && n.pool === "stwo" ? "stwo" : "other"; }
function loadNotes() {
  let all; try { all = JSON.parse(localStorage.getItem(shieldStoreKey()) || "[]"); } catch (e) { return []; }
  return all.filter((n) => _notePool(n) === "stwo");
}
// keep every other entry on disk untouched: saveNotes only ever receives the Stwo list
function saveNotes(notes) {
  try {
    let all = []; try { all = JSON.parse(localStorage.getItem(shieldStoreKey()) || "[]"); } catch (e) {}
    for (const n of notes) n.pool = "stwo";
    localStorage.setItem(shieldStoreKey(), JSON.stringify(all.filter((n) => _notePool(n) !== "stwo").concat(notes)));
  } catch (e) {}
}
// a note's randomness rho: a u64, exactly the range L1 admission (transaction_ops.field_shield_check) and the circuit
// (execnode/shielded_stwo.py: lo(rho), hi(rho)) take
function _randField() {
  const b = crypto.getRandomValues(new Uint8Array(8)); let x = 0n;
  for (const by of b) x = (x << 8n) | BigInt(by);
  return x.toString();
}
// THE STWO SPEND KEY (doc/stwo-migration.md §5.1): a 256-bit blake2b digest under ITS OWN domain (DOMAIN_SHIELD_NSK_STWO),
// taken whole as the circuit's eight u32 words — recoverable from the same recovery phrase, and independent of the
// retired pools' keys (DOMAIN_SHIELD_NSK, _WIDE). INVARIANT: never derive it from another pool's domain; one pool's leak
// must not open another's notes (review 2026-10-11). The Stwo owner is BLAKE2s(21, nsk) (static/stark/stwo_js.js
// ownerOf), a one-way image, and a Stwo proof is zero-knowledge.
function shieldNskStwo() { return blake2bHash([DOMAIN_SHIELD_NSK_STWO, state.wallet.privateKey]); }
// A FRESH OWNER PER DEPOSIT (ZK review 2026-10-11, tests/test_a_stwo_deposit_does_not_publish_the_owner_behind_the_wallets_zaddr.mjs).
// A deposit publishes its note's owner in the clear, next to the account that signs it. Under the one stable owner (the
// zaddr) that tied the zaddr — and every deposit, and every note ever paid to it — to the account. A deposit with
// randomness rho is owned by ownerOf(nsk_dep), nsk_dep = static/stark/stwo_js.js depositNsk(shieldNskStwo(), rho): one-way,
// so deposits share nothing an observer can compare, and the recovery phrase re-derives every nsk_dep from the rho its
// deposit transaction published (stwoRecoverDeposits). The note is marked `dep` and spent with nsk_dep (noteNskWire).
// KEYED ON RHO, NOT ON A COUNTER (review 2026-10-12, tests/test_every_stwo_deposit_is_restorable_from_the_recovery_phrase.mjs):
// a per-device deposit index was re-used by a second device of the same wallet (one published owner for two deposits),
// and refused sends burned indices past the restore's gap. rho is fresh per deposit and already public, so there is no
// state to keep or share.
// INVARIANT: doShield never publishes shieldOwner(), and never derives a deposit's key from device state.
function stwoDepositNsk(rho) { return _stwo.depositNsk(shieldNskStwo(), BigInt(rho)); }
// the spend key of THIS note: a deposit note is spent with its own nsk_dep; every other note (received payments,
// change) with the wallet's stable key, which its owner (the zaddr) is the image of
function noteNskWire(n) {
  if (n && n.dep) return stwoDepositNsk(n.rho);
  return shieldNskWire();
}
// ONE NULLIFIER, ONE NOTE (review 2026-10-11, "faerie gold"): the Stwo circuit leaves an output's rho free and
// nf = H(nsk, rho) does not depend on the note's position, so a sender can pay two notes to one owner with the SAME rho
// and the owner can only ever spend one of them. Received notes are counted by NULLIFIER: a note whose nullifier this
// wallet already holds (spent or not) is refused, so a payment is credited once and the receiver is told why.
// INVARIANT: every receive path goes through doReceiveShielded, which asks this before banking a note.
function shieldDuplicateNote(notes, rho, nskStwo, nullifierOf) {
  const nf = nullifierOf(nskStwo, BigInt(rho));
  // a deposit note (n.dep) is spent with its own nsk_dep, so its nullifier is not nf(nskStwo, rho): compare only stable-key notes
  return notes.some((n) => n.rho !== undefined && !n.dep && nullifierOf(nskStwo, BigInt(n.rho)) === nf);
}
// the spend key in the form the prover takes (wit.nsk): 64-hex
function shieldNskWire() { return shieldNskStwo(); }
function shieldOwner() { return _stwo.ownerOf(shieldNskStwo()); }
// a zaddr is the owner digest in base36, marked "zaddr_". The mark is what lets parseShieldAddr refuse an address of
// a retired pool (unmarked "zaddr" + base36): a note sent to it could never be spent.
const ZADDR_STWO = "zaddr_";
function shieldAddr() { return ZADDR_STWO + BigInt("0x" + shieldOwner()).toString(36); }
function _b36(s) { let x = 0n; for (const c of s.toLowerCase()) { const d = "0123456789abcdefghijklmnopqrstuvwxyz".indexOf(c); if (d < 0) throw new Error("bad shielded address"); x = x * 36n + BigInt(d); } return x; }
function parseShieldAddr(a) {
  a = String(a || "").trim();
  if (!a.startsWith("zaddr")) throw new Error("not a zaddr… shielded address");
  if (!a.startsWith(ZADDR_STWO)) throw new Error(i18("shield.zaddrPrevPool", "that zaddr… is from the previous pool"));
  const d = _b36(a.slice(ZADDR_STWO.length));
  if (d >= (1n << 256n)) throw new Error("bad shielded address");
  return d.toString(16).padStart(64, "0");   // -> the recipient's Stwo owner digest (64-hex)
}

// Shielded receive: amount-aware payment-link QR + link text (mirrors renderReceiveQR; the raw zaddr…
// address stays visible below for wallets that want the bare address).
function renderZaddrQR() {
  if (!state.wallet) return;
  ensureShielded();
  if (stwoMissing()) { if ($("zaddr")) $("zaddr").textContent = "—"; return; }   // never show the frozen pool's address
  const za = shieldAddr();
  if ($("zaddr")) $("zaddr").textContent = za;
  const link = payLink(za, currentZrecvAmount());
  if ($("zpayLink")) $("zpayLink").textContent = link;
  _drawQR($("zaddrQR"), $("zaddrQRNote"), link, 260);
}

// A SPEND IS CONFIRMED BY THE CHAIN, NOT BY THE RELAY TAKING THE BLOB (zk audit 2026-09-26, browser F1). L1 admits a
// shielded blob without checking its proof; the exec node judges it later and may refuse it (a stale proof, two tabs
// spending one note). The note used to be marked spent — and its change credited — the moment the blob reached the
// mempool, so a refused proof hid the note for good. Now a spend remembers its output commitments: once one appears in
// the tree the spend is confirmed; if none has appeared, its nullifier is unspent and the anchor window has passed
// (STWO_SPEND_LAND_GRACE_MS), the note is restored and the phantom change dropped. The tree and the spent set are read
// whole and searched here (as the claim path does), so the relay learns nothing.
function _markSpendPending(note, pr) {
  note.spentAt = Date.now();
  note.spentOuts = [pr && pr.cm_out1, pr && pr.cm_out2].filter(Boolean).map(String);
}
const STWO_SPEND_LAND_GRACE_MS = 3 * 3600 * 1000;   // past the anchor window (1024 blocks ~ 1.9 h at 6.8 s), with margin
async function reconcileSpentNotes() {
  const notes = loadNotes();
  const open = notes.filter((n) => n.spent && Array.isArray(n.spentOuts) && n.spentOuts.length);
  if (!open.length || !shieldStwo()) return 0;           // no Stwo module: no nullifier to judge by, so never restore
  let leaves;
  try { leaves = new Set(((await execJSON("/exec/field_leaves")).leaves || []).map(String)); } catch (e) { return 0; }
  // A RELAYED SPEND CAN LAND LATE (review 2026-10-12): its anchor is accepted for ANCHOR_BLOCKS (~2 h), so a relay (or a
  // stalled exec node) can land it long after a 20-minute grace (the retired pools' rule). Restoring the input then
  // deleted the change note for good. An input is restored only when its nullifier is NOT spent and the anchor window
  // has passed; a spent one keeps its outputs.
  let spentNf;
  try { spentNf = new Set(((await execJSON("/exec/stwo_nullifiers")).nullifiers || []).map(String)); } catch (e) { return 0; }
  let changed = false, restored = 0;
  for (const n of open) {
    if (n.spentOuts.some((c) => leaves.has(String(c)))) { delete n.spentOuts; delete n.spentAt; changed = true; continue; }
    let nf = null;
    try { nf = _stwo.nullifier(noteNskWire(n), BigInt(n.rho)); } catch (e) { continue; }     // cannot tell: never restore
    if (spentNf.has(nf)) { delete n.spentOuts; delete n.spentAt; changed = true; continue; }    // it landed: keep the change
    if (Date.now() - Number(n.spentAt || 0) < STWO_SPEND_LAND_GRACE_MS) continue;
    const outs = new Set(n.spentOuts.map(String));
    for (let i = notes.length - 1; i >= 0; i--) if (notes[i] !== n && outs.has(String(notes[i].cm))) notes.splice(i, 1);
    n.spent = false; delete n.spentOuts; delete n.spentAt; changed = true; restored++;
  }
  if (changed) saveNotes(notes);
  if (restored) log("info", i18("shield.restored", "{n} banknote(s) whose spend never landed on chain are back in your balance.", { n: String(restored) }));
  return restored;
}

// RESTORING DEPOSIT NOTES (fresh owner per deposit, stwoDepositNsk). A deposit note is not re-derivable from the zaddr,
// so a wallet restored on a new device finds its deposits the way it made them: for EVERY one of its own Stwo shield
// transactions (public: amount, owner, rho) it derives nsk_dep from its key and that rho, and keeps the deposit when
// ownerOf(nsk_dep) is the owner the transaction published — one note per transaction (never a map keyed by owner), no
// index, no gap, no counter. A note carried across a reroll has no transaction on the new chain, so the carried public
// records (/exec/stwo_carried_deposits, execnode/exec_genesis.py) are read the same way. Spent ones are marked by testing
// their nullifiers against the pool's whole spent set locally (/exec/stwo_nullifiers), so no node learns which notes
// are this wallet's.
// NEVER "ONCE" (review 2026-10-12): a deposit whose leaf the exec node has not applied yet (exec trails L1 by the
// finality depth) used to be skipped and the scan then marked done for good. Now the restore runs on every render and
// remembers what is SETTLED — each deposit banked or found not to be this wallet's (stwoRestoreKey) — and a block cursor
// behind which every deposit is settled, so a later render costs one short page of transactions. INVARIANT: the cursor
// only advances when no deposit of this wallet is still waiting for its leaf.
const STWO_RESTORE_MARGIN = 64;      // blocks the cursor stays behind the tip: deeper than finality (45), for reorgs
function stwoRestoreKey() { return "nado.stwoRestore." + (state.wallet ? state.wallet.address : "none"); }
function _stwoRestoreLoad() {
  try {
    const j = JSON.parse(localStorage.getItem(stwoRestoreKey()) || "null");
    if (j && Array.isArray(j.done)) return { done: new Set(j.done.map(String)), from: Math.max(0, Number(j.from) || 0) };
  } catch (e) { /* unreadable: start over, the scan is idempotent */ }
  return { done: new Set(), from: 0 };
}
function _stwoRestoreSave(r) {
  try { localStorage.setItem(stwoRestoreKey(), JSON.stringify({ done: [...r.done], from: r.from })); } catch (e) {}
}
// the public records of this account's deposit notes a reroll carried; null when the exec node cannot say (try later)
async function stwoCarriedDeposits(addr) {
  try {
    const j = await execJSON("/exec/stwo_carried_deposits?addr=" + encodeURIComponent(addr));
    return Array.isArray(j && j.deposits) ? j.deposits : [];
  } catch (e) { return null; }
}
// EVERY transaction of the account, exact. Two traps the first restore fell into (review 2026-10-12):
// - the endpoint returns at most ~1000 transactions per call (transaction_ops.get_transactions_of_account), so an active
//   account's later deposits were never read: page by min_block = the last block seen, deduped by txid;
// - JSON.parse turns an amount above 2^53 raw (~900,719 NADO) into a rounded double, the recomputed commitment then
//   matches no leaf and the deposit is silently not restored: every "amount" integer is quoted before parsing, so it
//   reaches BigInt as its exact digits. Returns null on a relay failure (the caller retries on a later render).
async function stwoOwnTransactions(addr, fromBlock = 0) {
  const out = [], seen = new Set();
  let minBlock = Math.max(0, Math.floor(Number(fromBlock) || 0));
  for (let page = 0; page < 200; page++) {
    let text, status;
    try {
      const res = await fetchWithTimeout(relayBase() + "/get_transactions_of_account?address=" + encodeURIComponent(addr)
                                         + "&min_block=" + minBlock, { method: "GET", cache: "no-store" }, 20000);
      status = res.status; text = await res.text();
    } catch (e) { return null; }
    if (status === 404) break;
    if (status !== 200) return null;
    let d;
    try { d = JSON.parse(text.replace(/("amount"\s*:\s*)(-?\d+)(?=\s*[,\x7d\x5d])/g, '$1"$2"')); } catch (e) { return null; }
    const txs = (d && Array.isArray(d.transactions)) ? d.transactions : [];
    let fresh = 0;
    for (const t of txs) {
      if (!t) continue;
      const key = typeof t.txid === "string" && t.txid ? t.txid : JSON.stringify(t);   // never drop a txid-less entry as a repeat
      if (seen.has(key)) continue;
      seen.add(key); out.push(t); fresh++;
    }
    // `more` + `last_block` (transaction_ops.get_transactions_of_account): the page stopped inside last_block, so the
    // next one starts AT it (deduped above). A node without paging sends neither and this reads one page, as before.
    if (!d.more || !fresh || !Number.isFinite(Number(d.last_block))) break;
    minBlock = Number(d.last_block);
  }
  return out;
}
async function stwoRecoverDeposits() {
  if (!state.wallet || !shieldStwo()) return 0;
  const addr = state.wallet.address, nsk = shieldNskStwo(), rs = _stwoRestoreLoad();
  let tip = null;
  try { const l = await getLatestBlock(); if (l && Number.isFinite(Number(l.block_number))) tip = Number(l.block_number); } catch (e) {}
  const txs = await stwoOwnTransactions(addr, rs.from);
  if (txs === null) return 0;                                // try again on a later render
  // SHADOW ACCOUNTS RETURN COINS BY DEPOSITING FROM THEMSELVES (doReturnShadow), so their deposits are this wallet's
  // too: scan the private games' shadow addresses on every render, and every official game's on a first restore
  // (a new device does not know yet which games were played privately)
  const senders = new Set([addr]);
  for (const o of (rs.from ? shadowOrigins() : shadowCandidateOrigins())) {
    const kp = shadowKeypair(o);
    if (!kp) continue;
    senders.add(kp.address);
    const more = await stwoOwnTransactions(kp.address, rs.from);
    if (more === null) return 0;                             // all or nothing: a partial scan must not advance the cursor
    txs.push(...more);
  }
  const carried = await stwoCarriedDeposits(addr);
  const cands = [];
  for (const t of txs) {
    if (!t || t.recipient !== "shield" || !senders.has(t.sender) || !t.data || t.data.pool !== "stwo" || typeof t.data.owner !== "string") continue;
    cands.push({ key: "tx:" + (typeof t.txid === "string" && t.txid ? t.txid : JSON.stringify(t)), amount: t.amount, owner: t.data.owner, rho: t.data.rho });
  }
  for (const r of carried || []) {
    if (r && typeof r.owner === "string") cands.push({ key: "carried:" + r.owner + ":" + r.rho, amount: r.amount, owner: r.owner, rho: r.rho });
  }
  const notes = loadNotes(), mine = [];
  let changed = false;
  for (const c of cands) {
    if (rs.done.has(c.key)) continue;
    let amount, rho, nskDep;
    try { amount = BigInt(c.amount); rho = BigInt(c.rho); nskDep = _stwo.depositNsk(nsk, rho); }
    catch (e) { rs.done.add(c.key); changed = true; continue; }          // not a u64 rho / amount: no note of ours
    const owner = _stwo.ownerOf(nskDep);
    if (owner !== String(c.owner).toLowerCase()) { rs.done.add(c.key); changed = true; continue; }   // not this wallet's
    // the commitment is recomputed from the public amount, owner and rho — never taken from the tx's data.cm
    const cm = _stwo.commit(amount, owner, rho);
    if (notes.some((n) => n.cm === cm)) { rs.done.add(c.key); changed = true; continue; }        // already in the wallet
    mine.push({ c, amount, rho, nskDep, cm });
  }
  let added = 0, waiting = 0;
  if (mine.length) {
    let leaves, spent;
    try {
      // the spent set FIRST, then the tree: a note whose leaf is read after its nullifier is never banked as unspent
      // when a spend of it applied between the two reads
      spent = new Set(((await execJSON("/exec/stwo_nullifiers")).nullifiers || []).map(String));
      leaves = new Set(((await execJSON("/exec/field_leaves")).leaves || []).map(String));
    } catch (e) { return 0; }
    for (const m of mine) {
      if (!leaves.has(m.cm)) { waiting++; continue; }         // not applied yet: banked on a later render
      notes.push({ value: m.amount.toString(), rho: m.rho.toString(), cm: m.cm, dep: true, ts: Date.now(),
                   spent: spent.has(_stwo.nullifier(m.nskDep, m.rho)) });
      rs.done.add(m.c.key); changed = true; added++;
    }
    if (added) saveNotes(notes);
  }
  // every deposit at or below tip - margin is settled now: the next render pages from there (never past a waiting one)
  if (!waiting && tip !== null && tip - STWO_RESTORE_MARGIN > rs.from) { rs.from = tip - STWO_RESTORE_MARGIN; changed = true; }
  if (changed) _stwoRestoreSave(rs);
  if (added) log("ok", i18("shield.recovered", "{n} private banknote(s) from your earlier deposits were restored.", { n: String(added) }));
  return added;
}

// THE OPEN TAB FOLLOWS THE POOL. A deposit or a received note lands only when the exec node applies a FINALIZED block
// (~45 blocks, ~5 min), long after the one re-render a deposit schedules — so the pool line and the banknote list sat
// stale until a reload (found by the gen-29 rehearsal's two-user walk, 2026-10-26). While the tab is open and visible,
// shieldTick reads only the pool summary and re-renders when it moved; a full re-render every tick would re-run the
// withdrawal sweep (claimUnshields) each time. tests/test_the_shield_tab_follows_the_pool_while_open.mjs.
let _shieldPoolSeen = null, _shieldTickBusy = false;
async function shieldTick() {
  if (_shieldTickBusy || state.activeTab !== "shield" || !state.wallet || document.visibilityState !== "visible") return;
  _shieldTickBusy = true;
  try {
    const p = await execJSON("/exec/field_shielded");
    if (p && p.notes + ":" + p.root !== _shieldPoolSeen) await renderShield();
  } catch (e) { /* the next tick retries */ } finally { _shieldTickBusy = false; }
}

async function renderShield() {
  if (!state.wallet) return;
  ensureShielded(); await refreshShieldRules();
  await reconcileSpentNotes().catch(() => 0);
  await stwoRecoverDeposits().catch(() => 0);
  shadowClaimAll().catch(() => {});   // shadow accounts claim their own settled exits (fee-exempt)
  renderShadowCard().catch(() => {});
  renderZaddrQR();   // your reusable shielded receive address as a payment-link QR
  const notes = loadNotes();
  const bal = notes.filter((n) => !n.spent).reduce((s, n) => s + BigInt(n.value), 0n);
  $("shieldBal").textContent = rawToNado(bal) + " NADO";
  try {
    const p = await execJSON("/exec/field_shielded");
    _shieldPoolSeen = p.notes + ":" + p.root;   // what shieldTick compares against
    $("shieldPool").textContent = i18("shield.poolInfo", "{n} banknotes · root {r}", { n: p.notes, r: (p.root || "").slice(0, 10) + "…" });
  } catch (e) { $("shieldPool").textContent = "—"; }
  // PRIVACY PAUSE: say so where the pool is described, AFTER the pool line so it is not overwritten.
  if (stwoMissing()) $("shieldPool").textContent = i18("shield.stwoLoadFail", "Private banknotes could not load on this page. Check your connection and reload.");
  else if (!shieldStwo()) $("shieldPool").textContent = i18("shield.paused", "Private banknotes are paused for a security upgrade. Your public balance is not affected.");
  claimUnshields(true).catch(() => {});    // seamless: sweep any settled withdrawals into the balance automatically
  const box = $("shieldNotes"); box.innerHTML = "";
  const mine = notes.filter((n) => !n.spent);
  if (!mine.length) { box.innerHTML = '<div class="faint small">' + i18("shield.none", "No shielded banknotes yet.") + "</div>"; return; }
  for (const n of mine) {
    const row = document.createElement("div"); row.className = "ex-row";
    const l = document.createElement("div"); l.innerHTML = "<b>" + rawToNado(BigInt(n.value)) + " NADO</b>";
    const r = document.createElement("div"); r.className = "faint small mono"; r.textContent = "cm " + String(n.cm).slice(0, 12) + "…";
    row.appendChild(l); row.appendChild(r); box.appendChild(row);
  }
}

async function doShield() {
  if (!state.wallet) return;
  ensureShielded(); await refreshShieldRules(); if (shieldPaused()) return;
  const rawAmount = nadoToRaw($("shieldAmount").value || "0");
  if (rawAmount <= 0n) { log("err", i18("shield.badAmount", "Enter an amount to shield.")); return; }
  if (await shieldDeposit(rawAmount, state.wallet)) { $("shieldAmount").value = ""; setTimeout(() => renderShield().catch(() => {}), 1500); }
}
// ONE DEPOSIT, signed by `signer` (the active account, or a shadow account returning its coins to the pool), the note
// owned by THIS wallet's private keys (a fresh owner from its rho) and banked in this wallet's notes. true on success.
async function shieldDeposit(rawAmount, signer) {
  // THE POOL IS CHECKED HERE, for every caller (doShield, and doReturnShadow which skips doShield): a deposit built with
  // no Stwo module loaded, or below the gate, has no pool to go to
  if (!shieldStwo()) { shieldPaused(); return false; }
  const rho = _randField();
  // a fresh owner per deposit, from its own rho (stwoDepositNsk) — never the stable owner the zaddr encodes
  const owner = _stwo.ownerOf(stwoDepositNsk(rho));
  const cm = noteCommit(rawAmount, owner, BigInt(rho));
  try {
    const latest = await getLatestBlock(); const target = latest.block_number + 8;
    // C-2: send (owner, rho) so the exec node BINDS the note value to the escrowed amount by recomputing
    // commit(amount, owner, rho) itself. `cm` is kept for local reference only; the node does not trust it.
    const data = { field: true, owner: ownerStr(owner), rho: rho.toString(), cm: cmStr(cm) };
    // A STWO DEPOSIT SAYS SO: a wide owner and a Stwo owner are both 64-hex, so L1 cannot tell a deposit from a page that
    // predates the pool (it would land in the Stwo pool under an owner no key spends). L1 refuses an untagged deposit
    // from the gate (tests/test_a_stwo_deposit_must_name_its_pool.py).
    data.pool = "stwo";
    const tx = await buildTransferTx(signer, "shield", rawAmount, MIN_TX_FEE, target, data, nowSeconds());
    const res = await submitTransaction(tx);
    if (res.data && res.data.result) {
      const notes = loadNotes();
      notes.push({ value: rawAmount.toString(), rho, cm: cmStr(cm), spent: false, ts: Date.now(), dep: true });
      saveNotes(notes);
      log("ok", i18("shield.done", "Shielded {a} NADO ✓ (the banknote appears once the exec node applies it)", { a: rawToNado(rawAmount) }));
      return true;
    }
    log("err", i18("shield.rej", "Shield rejected: {m}", { m: (res.data && res.data.message) || "" }));
  } catch (e) { log("err", i18("shield.err", "Shielded-pool error: {m}", { m: e.message })); }
  return false;
}

// ---- SHADOW ACCOUNTS: fund, collect, return (see shadowKeypair) ----------------------------------------------------
// whether a relay may be paid by a spend's fee in the block a spend lands in: from block 1 (gen 28's STWO_FEE_TO_HEIGHT,
// 1 from gen 29, inlined in G9; the node's ExecState.rules_stwo_fee_to)
function stwoFeeToLive() { return BigInt(_shieldTip || 0) + 1n >= 1n; }
// the node config a spend is proven at: the one of the block it lands in — CFG_128 (56 queries) from block 1, CFG_340
// only at height 0 (gen 28's STWO_JS_128_HEIGHT, 1 from gen 29, inlined in G9; stwo_js_native.config_id_at). The node
// picks it from the height and refuses a proof at the other, so the wallet must match;
// tests/test_a_stwo_spend_proves_at_the_config_of_the_height_it_lands_at.mjs.
// From protocol STWO_JS_GRIND_HEIGHT the config grinds before the LogUp elements and the composition coefficient too
// (CFG_128G). INVARIANT: execnode/stwo_js_native.config_id_at is the same function of the landing height.
function stwoCfgId() {
  const h = BigInt(_shieldTip || 0) + 1n;
  return h >= BigInt(P.STWO_JS_GRIND_HEIGHT) ? _stwo.CFG_128G : h >= 1n ? _stwo.CFG_128 : _stwo.CFG_340;
}
// FUND a game's shadow account from this wallet's private balance: one relayed spend per banknote, each paying the
// relay by its fee (fee_to) and sending the rest of the amount to the shadow address. Nothing is signed by this
// account or by the shadow account; the shadow account then claims its exits itself (shadowClaimAll).
async function doFundShadow(origin, rawAmount) {
  if (!state.wallet) return false;
  ensureShielded(); await refreshShieldRules(); if (shieldPaused()) return false;
  if (!shieldStwo() || !stwoFeeToLive()) { log("err", i18("shadow.notYet", "Private accounts open once the network accepts relay-paid withdrawals. Try again later.")); return false; }
  const kp = shadowKeypair(origin);
  if (!kp || rawAmount <= 0n) return false;
  const relays = await stwoRelays();
  if (!relays.length) { log("err", i18("shield.relayNone", "No relay node can publish a private payment right now. Nothing was sent — try again in a minute.")); return false; }
  const fee = BigInt(relays[0].fee);
  let picks = selectNotesFor(rawAmount);
  for (let i = 0; picks && i < 8; i++) {
    const again = selectNotesFor(rawAmount + fee * BigInt(picks.length));
    if (!again || again.length === picks.length) { picks = again; break; }
    picks = again;
  }
  if (!picks) { log("err", insufficientMsg(rawAmount + fee)); return false; }
  const ok = await uiConfirm({
    title: i18("shadow.fundTitle", "Fund a private account"),
    rows: [
      { k: i18("dlg.amount", "Amount"), v: rawToNado(rawAmount) + " NADO" },
      { k: i18("shadow.game", "App"), v: origin.replace(/^https:\/\//, "") },
      { k: i18("shield.relayFee", "Relay fee"), v: rawToNado(fee * BigInt(picks.length)) + " NADO" },
    ],
    body: i18("shadow.fundBody", "The app sees a separate account that nothing on chain ties to this wallet. Its activity and balance are public; who it belongs to is not. Only its NADO returns to your private balance: sell tokens and close loans first."),
    confirmText: i18("shadow.fundOk", "Fund privately") });
  if (!ok) { log("info", i18("msg.cancelled", "Cancelled.")); return false; }
  let done = 0n;
  const owner = shieldOwner();
  for (const pk of picks) {
    const notes = loadNotes();
    const note = notes.find((n) => n.cm === pk.cm && !n.spent);
    if (!note) continue;
    const room = BigInt(note.value) - fee;
    if (room <= 0n) continue;
    const take = room < rawAmount - done ? room : rawAmount - done;
    const change = BigInt(note.value) - take - fee;
    const r1 = _randField(), r2 = _randField();
    const wit = { cm: note.cm, nsk: noteNskWire(note), value_in: note.value, rho_in: note.rho,
      v1: change.toString(), o1: ownerStr(owner), r1, v2: "0", o2: ownerStr(owner), r2,
      public_value: (-take).toString(), fee: fee.toString(), withdraw_addr: kp.address, fee_to_relays: relays };
    const pr = await proveTransfer2(wit);
    if (pr.error || !pr.ok) {
      log("err", i18("shield.proveErr", "Proof failed: {m}", { m: pr.error || pr.applied || "" }));
      return done > 0n;
    }
    note.spent = true;
    _markSpendPending(note, pr);
    if (change > 0n) notes.push({ value: change.toString(), rho: r1, cm: pr.cm_out1, spent: false, ts: Date.now() });
    saveNotes(notes);
    done += take;
    if (done >= rawAmount) break;
  }
  log("ok", i18("shadow.funded", "{a} NADO is on its way to your private account for {g}. It arrives once the network settles (a few minutes).",
    { a: rawToNado(done), g: origin.replace(/^https:\/\//, "") }));
  return done > 0n;
}
// COLLECT: every shadow account claims its own settled exits (fee-exempt, self-signed), so funded coins become its
// spendable balance without the user doing anything
// THE CARD: a game picker + amount + Fund (turns private play on for that game), and one row per private game with
// its shadow balance, Return (to the private balance) and Stop (that game signs with the active account again)
async function renderShadowCard() {
  const card = $("shadowCard");
  if (!card) return;
  const live = shieldStwo() && stwoFeeToLive();
  card.classList.toggle("hidden", !live || !state.wallet);
  if (!live || !state.wallet) return;
  const sel = $("shadowGame");
  if (sel && !sel.dataset.wired) {
    sel.dataset.wired = "1";
    for (const o of EXEC_SIGN_ALLOW) { const op = document.createElement("option"); op.value = o; op.textContent = o.replace(/^https:\/\//, ""); sel.appendChild(op); }
    $("btnShadowFund").onclick = async () => {
      const o = sel.value, amt = nadoToRaw($("shadowAmount").value || "0");
      if (!o || amt <= 0n) { log("err", i18("shield.badAmount", "Enter an amount to shield.")); return; }
      const b = $("btnShadowFund"); b.disabled = true;
      try { if (await doFundShadow(o, amt)) { setShadowOn(o, true); $("shadowAmount").value = ""; renderShadowCard().catch(() => {}); } }
      finally { b.disabled = false; }
    };
  }
  const list = $("shadowList");
  if (!list) return;
  list.textContent = "";
  for (const o of shadowOrigins()) {
    const kp = shadowKeypair(o);
    if (!kp) continue;
    let bal = "…";
    try { const a = await rpcJSON("/get_account?address=" + encodeURIComponent(kp.address)); bal = rawToNado(BigInt(String((a.data && a.data.balance) || 0).split(".")[0])); } catch (e) {}
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px";
    const name = document.createElement("span"); name.className = "small"; name.style.flex = "1";
    name.textContent = i18("shadow.row", "{g}: {b} NADO", { g: o.replace(/^https:\/\//, ""), b: bal });
    const ret = document.createElement("button"); ret.className = "ghost small"; ret.textContent = i18("shadow.returnOk", "Return");
    ret.onclick = async () => { if (await doReturnShadow(o)) setTimeout(() => renderShield().catch(() => {}), 1500); };
    const stop = document.createElement("button"); stop.className = "ghost small"; stop.textContent = i18("shadow.stop", "Stop");
    stop.onclick = async () => {
      const ok = await uiConfirm({ title: i18("shadow.stopTitle", "Stop using it privately?"),
        body: i18("shadow.stopBody", "{g} will see your wallet's own account again. Return the private account's balance first if you want it back in your private balance.", { g: o.replace(/^https:\/\//, "") }),
        confirmText: i18("shadow.stop", "Stop") });
      if (ok) { setShadowOn(o, false); renderShadowCard().catch(() => {}); }
    };
    row.append(name, ret, stop);
    list.appendChild(row);
  }
}
async function shadowClaimAll() {
  for (const o of shadowOrigins()) { const kp = shadowKeypair(o); if (kp) await claimUnshields(true, kp).catch(() => {}); }
}
// RETURN a shadow account's balance to this wallet's private balance: a deposit signed by the shadow account, its
// note owned by this wallet (a fresh owner). The deposit is public (shadow -> pool); nothing links it to this wallet.
async function doReturnShadow(origin) {
  const kp = shadowKeypair(origin);
  if (!kp) return false;
  let bal = 0n;
  try { const a = await rpcJSON("/get_account?address=" + encodeURIComponent(kp.address)); bal = BigInt(String((a.data && a.data.balance) || 0).split(".")[0]); } catch (e) {}
  const amount = bal - BigInt(MIN_TX_FEE);
  if (amount <= 0n) { log("info", i18("shadow.empty", "That private account holds nothing to return.")); return false; }
  const ok = await uiConfirm({ title: i18("shadow.returnTitle", "Return to private balance"),
    rows: [{ k: i18("dlg.amount", "Amount"), v: rawToNado(amount) + " NADO" }, { k: i18("shadow.game", "App"), v: origin.replace(/^https:\/\//, "") }],
    confirmText: i18("shadow.returnOk", "Return") });
  if (!ok) return false;
  return shieldDeposit(amount, kp);
}

/* ---- AUTOMATIC NOTE MANAGEMENT ---------------------------------------------------------------------
 *
 * "No single banknote covers that amount yet (splitting across banknotes isn't supported here)."
 *
 * That message described a real limit, not a missing feature: joinsplit2.prove_transfer takes ONE input
 * note (one value_in/rho_in, one nullifier) and produces TWO outputs. The circuit can SPLIT a note and can
 * never MERGE two — so there is no "consolidate first" move available, and a wallet that has accumulated
 * change notes gets permanently stuck below its own balance. Receiving three payments of 4 leaves you
 * unable to spend 5 despite holding 12.
 *
 * The way out with a 1-in circuit is to spend SEVERAL notes in sequence, one proof each. That is what these
 * helpers pick, and it is why the loops below are written to survive a failure partway: each proof is
 * independent and already applied, so aborting after two of three leaves the wallet CONSISTENT (spent notes
 * marked, change banked) and the transfer merely PARTIAL. Silently reporting success for a partial payment
 * would be the real bug, so both callers report what actually went through.
 *
 * LARGEST FIRST. Each proof is ~15 s of on-device work, so the goal is the fewest notes that cover the
 * amount, not the tidiest change. It also leaves small notes behind rather than shredding a large one into
 * more dust.
 */
function spendableNotes() {
  return loadNotes().filter((n) => !n.spent && BigInt(n.value) > 0n);
}

function totalSpendable() {
  return spendableNotes().reduce((a, n) => a + BigInt(n.value), 0n);
}

function selectNotesFor(rawAmount) {
  // Returns the chosen notes (largest first) or null when the WHOLE balance cannot cover it.
  const av = spendableNotes().sort((a, b) => {
    const x = BigInt(a.value), y = BigInt(b.value);
    return y > x ? 1 : y < x ? -1 : 0;
  });
  const picks = [];
  let acc = 0n;
  for (const n of av) {
    if (acc >= rawAmount) break;
    picks.push(n);
    acc += BigInt(n.value);
  }
  return acc >= rawAmount ? picks : null;
}

function insufficientMsg(rawAmount) {
  const have = totalSpendable(), n = spendableNotes().length;
  return i18("shield.insufficient",
             "Not enough shielded balance: you hold {h} NADO across {n} banknote(s), and this needs {a}.",
             { h: rawToNado(have), n: String(n), a: rawToNado(rawAmount) });
}

async function doUnshield() {
  if (!state.wallet) return;
  ensureShielded(); await refreshShieldRules(); if (shieldPaused()) return;
  const rawAmount = nadoToRaw($("unshieldAmount").value || "0");
  const to = $("unshieldTo").value.trim() || state.wallet.address;
  if (rawAmount <= 0n) { log("err", i18("shield.badAmount", "Enter an amount to unshield.")); return; }
  if (!ADDR_RE_I.test(to)) { log("err", i18("shield.badAddr", "Enter a valid address.")); return; }
  // WHO PUBLISHES IT. An account that can pay the L1 fee publishes its own withdrawal, as it always did. One that CANNOT
  // — everything it holds arrived privately, which is exactly a recipient's case — could never withdraw: its blob was
  // refused for the fee and the page said only "Proof failed:" (the gen-29 rehearsal's two-user walk, 2026-10-26). Such a
  // withdrawal is published by a relay node instead and pays the relay's fee out of the banknote — the fee_to path a
  // shadow account is funded by (STWO_FEE_TO_HEIGHT: the proof binds the relay's address as the fee's payee).
  let relays = null, fee = 0n;
  const accNow = await getAccount(state.wallet.address).catch(() => null);
  if (BigInt((accNow && accNow.balance) || 0) < BigInt(MIN_TX_FEE)) {
    relays = await stwoRelays();
    if (!relays.length) { log("err", i18("shield.relayNone", "No relay node can publish a private payment right now. Nothing was sent — try again in a minute.")); return; }
    fee = BigInt(relays[0].fee);
  }
  let picks = selectNotesFor(rawAmount);
  for (let i = 0; relays && picks && i < 8; i++) {        // each banknote spent pays the relay once
    const again = selectNotesFor(rawAmount + fee * BigInt(picks.length));
    if (!again || again.length === picks.length) { picks = again; break; }
    picks = again;
  }
  if (!picks) { log("err", insufficientMsg(rawAmount + fee)); return; }
  if (relays) {
    const okr = await uiConfirm({ title: i18("shield.unshieldRelayTitle", "Withdraw through a relay"),
      rows: [{ k: i18("dlg.amount", "Amount"), v: rawToNado(rawAmount) + " NADO" }, { k: i18("dlg.to", "To"), v: to },
             { k: i18("shield.relayFee", "Relay fee"), v: rawToNado(fee * BigInt(picks.length)) + " NADO" }],
      body: i18("shield.unshieldRelayBody", "This account has no public NADO to pay the network fee, so a relay node publishes the withdrawal and takes its fee from your private balance."),
      confirmText: i18("shield.unshield", "Unshield") });
    if (!okr) { log("info", i18("msg.cancelled", "Cancelled.")); return; }
  }
  // A WITHDRAWAL THIS ACCOUNT PUBLISHES names it: to one's own address that reveals nothing new; to SOMEONE ELSE's it
  // tells everyone this account paid them. Said once per account, before the first such withdrawal (operator decision
  // 2026-10-11) — a private payment (Send shielded) is the unlinked way. A relayed withdrawal does not name the account.
  if (!relays && to !== state.wallet.address) {
    const seen = "nado.stwoPublicPayWarned." + state.wallet.address;
    let warned = false; try { warned = !!localStorage.getItem(seen); } catch (e) {}
    if (!warned) {
      const okw = await uiConfirm({ title: i18("shield.unshieldPublicTitle", "This withdrawal is public"),
        body: i18("shield.unshieldPublicBody", "Withdrawing to someone else's address is published by your own account, so anyone can see that this payment came from you. To pay privately, use {b} instead.", { b: i18("shield.zsend", "Send shielded") }),
        confirmText: i18("shield.unshieldPublicOk", "Withdraw anyway") });
      if (!okw) { log("info", i18("msg.cancelled", "Cancelled.")); return; }
      try { localStorage.setItem(seen, "1"); } catch (e) {}
    }
  }
  const _ub = $("btnUnshield");
  if (_ub) { _ub.disabled = true; _ub.textContent = i18("shield.provingBtn", "🔐 Proving…"); }
  let done = 0n;
  try {
    const owner = shieldOwner();                             // change comes back to this wallet
    for (let i = 0; i < picks.length; i++) {
      // Re-read on every pass: each proof mutates storage (spent flag + change note), and holding one
      // stale array across a multi-minute loop is how a change note gets dropped.
      const notes = loadNotes();
      const note = notes.find((n) => n.cm === picks[i].cm && !n.spent);
      if (!note) continue;                                   // already spent by a concurrent tab
      const room = BigInt(note.value) - fee;                 // a relayed withdrawal pays the relay out of this note
      if (room <= 0n) continue;
      const take = room < (rawAmount - done) ? room : (rawAmount - done);
      const change = BigInt(note.value) - take - fee;
      const r1 = _randField(), r2 = _randField();
      $("shieldStatus").innerHTML = '<span class="spin">◐</span> ' + (picks.length > 1
        ? i18("shield.provingN", "Generating proof {i} of {n}… (~15s each — this amount spans several banknotes)",
              { i: String(i + 1), n: String(picks.length) })
        : i18("shield.proving", "Generating your zero-knowledge proof… (~15s, one-time per withdrawal)"));
      // withdrawal = a 2-output join-split with a public exit: out1 = change (back to me), out2 = empty note,
      // public_value = -amount (the coins leaving the pool). Uses the SAME on-device prover as a shielded send.
      const wit = {
        cm: note.cm, nsk: noteNskWire(note), value_in: note.value, rho_in: note.rho,
        v1: change.toString(), o1: ownerStr(owner), r1,
        v2: "0", o2: ownerStr(owner), r2,
        public_value: (-take).toString(), fee: fee.toString(), withdraw_addr: to,
        ...(relays ? { fee_to_relays: relays } : {}),
      };
      const pr = await proveTransfer2(wit);
      if (pr.error || !pr.ok) {
        // STOP, and say how far we got. Everything proved so far is already applied and irreversible;
        // continuing would risk compounding the failure, and claiming success would be a lie.
        log("err", done > 0n
          ? i18("shield.partial", "Withdrew {d} of {a} NADO, then a proof failed: {m}. The rest is still " +
                                  "in the pool — retry for the remainder.",
                { d: rawToNado(done), a: rawToNado(rawAmount), m: pr.error || pr.applied || "" })
          : i18("shield.proveErr", "Proof failed: {m}", { m: pr.error || pr.applied || "" }));
        $("shieldStatus").textContent = "";
        return;
      }
      // The proof (on-device or delegated) was applied; the withdrawal settles on L1 via the bonded-quorum root.
      // Nothing else to submit — just track the change note + auto-claim.
      note.spent = true;
      _markSpendPending(note, pr);        // confirmed by its outputs landing, or restored (reconcileSpentNotes)
      if (change > 0n) notes.push({ value: change.toString(), rho: r1, cm: pr.cm_out1, spent: false, ts: Date.now() });
      saveNotes(notes);
      done += take;
      if (done >= rawAmount) break;
    }
    log("ok", picks.length > 1
      ? i18("shield.unshieldSentN", "Unshield proved ✓ — {a} NADO across {n} banknotes will arrive once " +
                                    "the exec root settles.", { a: rawToNado(done), n: String(picks.length) })
      : i18("shield.unshieldSent", "Unshield proved ✓ — {a} NADO will arrive once the exec root settles.",
            { a: rawToNado(done) }));
    $("shieldStatus").textContent = i18("shield.pending", "Pending: {a} NADO → {t} (settling…).", { a: rawToNado(rawAmount), t: to.slice(0, 12) + "…" });
    $("unshieldAmount").value = "";
    setTimeout(() => { renderShield().catch(() => {}); claimUnshields().catch(() => {}); }, 2000);
  } catch (e) { log("err", i18("shield.err", "Shielded-pool error: {m}", { m: e.message })); $("shieldStatus").textContent = ""; }
  finally { if (_ub) { _ub.disabled = false; _ub.textContent = i18("shield.unshield", "Unshield"); } }
}

// (The 1-output on-device path was dead code and had the same silent-fallback key-leak as proveTransfer2 did;
// removed. All shielded sends/withdrawals go through proveTransfer2, which fails closed when on-device is on.)
function _b36enc(x) { x = BigInt(x); if (x === 0n) return "0"; const D = "0123456789abcdefghijklmnopqrstuvwxyz"; let s = ""; while (x > 0n) { s = D[Number(x % 36n)] + s; x /= 36n; } return s; }

// DA-only submission (betanet — no legacy single-operator path): publish the ~1-4MB proof to the DA layer
// (too big for a 16KB blob), then submit an L1 blob carrying ONLY the proof's commitment. Every exec node
// resolves the proof by that commitment from DA and applies it in L1 ORDER — so the shielded pool is
// reconstructible by the whole bonded quorum. Throws (no fallback) if DA publish or the relay is unavailable.
async function _daSubmitFieldTransfer(bundle, execBase) {
  // Same treatment as the reads: a 200 carrying an HTML error page would otherwise reach .json() and
  // surface as "Unexpected token '<'" through the generic shielded-pool catch.
  const commitment = (await execJSON("/da/publish", { base: execBase, method: "POST",
                                                      body: JSON.stringify(bundle) })).commitment;
  if (!commitment) throw new Error("DA publish returned no commitment");
  if (!state.wallet) throw new Error("no wallet loaded");
  const latest = await getLatestBlock();
  if (!latest) throw new Error("relay unavailable");
  const tx = await buildBlobTx(state.wallet, { op: "field_transfer", proof_da: commitment },
    latest.block_number + 8, MIN_TX_FEE, nowSeconds(),
    guardFrom(latest.block_number));   // propagation delay (anti-reorg)
  const res = await submitTransaction(tx);
  const ok = !!(res.data && res.data.result);
  // A REFUSAL SAYS WHY: callers read `error` — this returned only `message`, so a refused withdrawal showed the user
  // "Proof failed:" and nothing else (the gen-29 rehearsal's walk: an account with no public NADO for the fee)
  return { ok, da: true, commitment, txid: tx.txid, message: res.data && res.data.message,
           error: ok ? undefined : ((res.data && res.data.message) || i18("shield.publishRefused", "the network refused the withdrawal")) };
}

// ON-DEVICE prover: the Merkle path is built here from the pool's leaves and the proof made in the browser (the Stwo
// WASM, in a Worker), so the node never sees the witness. The leaves and the pool tag come from one exec-node answer.
async function _onDeviceProve2(wit, execBase) {
  await refreshShieldRules();
  if (!shieldStwo()) throw new Error(stwoMissing()
    ? i18("shield.stwoLoadFail", "Private banknotes could not load on this page. Check your connection and reload.")
    : i18("shield.paused", "Private banknotes are paused for a security upgrade. Your public balance is not affected."));
  const lv = await execJSON("/exec/field_leaves", { base: execBase });
  if (lv.pool !== "stwo") throw new Error(i18("shield.poolDisagree", "the exec node and the relay disagree on which pool is live — retry in a moment"));
  return _onDeviceProveStwo(wit, execBase, lv.leaves || []);
}
/* PRIVATE STWO SPENDS ARE PUBLISHED BY A RELAY NODE, NEVER BY THIS ACCOUNT (ZK review 2026-10-11, operator decision
 * "nodes relay spends"; ops/stwo_relay.py). The proof hides the spent note and its owner; a `field_transfer` blob signed
 * by this account would put the account's name on it, and every nullifier with it. So a private payment is proved with
 * unshield = the relay's fee and withdraw_addr = the relay node's address (the proof binds both), and POSTed to that
 * node's /stwo/relay, which checks it and publishes it under ITS OWN key. If a relay fails, the next one from the relay
 * pool is tried (a fresh proof: each binds its own relay's address). INVARIANT: a private spend that no relay takes is
 * an ERROR shown to the user — it never falls back to _daSubmitFieldTransfer with this account. Only a withdrawal (an
 * unshield to a public address, which is public anyway) is still published by the account itself. */
const STWO_RELAY_TRIES = 3;
async function stwoRelayInfo(url) {
  const res = await fetchWithTimeout(url + "/stwo/relay_info", { method: "GET", cache: "no-store" }, 6000);
  if (!res.ok) return null;
  const j = await res.json();
  if (!j || j.available !== true || typeof j.address !== "string" || !ADDR_RE_I.test(j.address)) return null;
  if (!/^[0-9]+$/.test(String(j.fee))) return null;
  return { url, address: j.address, fee: BigInt(j.fee) };
}
// the relays to try, in order: the one this wallet talks to, home, then the relay pool — all answering available,
// all asking the SAME fee as the first (the fee the user confirms; a proof's change depends on it)
async function stwoRelays() {
  // OTHER RELAYS FIRST (review 2026-10-12): relayBase() is the node this wallet reads its ACCOUNT through, so relaying the
  // spend there lets one node join the spend to the account by IP and timing. It is tried last, as the fallback.
  const urls = [], mine = relayBase();
  for (const u of [...((relayPool.list || []).map((c) => c.url)), homeRelay(), mine]) if (u && !urls.includes(u)) urls.push(u);
  if (urls.length > 1 && urls[0] === mine) urls.push(urls.shift());
  const out = [];
  for (const u of urls) {
    try { const i = await stwoRelayInfo(u); if (i && (!out.length || i.fee === out[0].fee)) out.push(i); } catch (e) { /* next */ }
    if (out.length >= STWO_RELAY_TRIES) break;
  }
  return out;
}
async function _stwoRelayPost(url, bundle) {
  const res = await fetchWithTimeout(url + "/stwo/relay", { method: "POST", cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bundle }) }, 180000);
  let j = null; try { j = await res.json(); } catch (e) { /* not JSON */ }
  return { ok: !!(res.ok && j && j.ok), status: res.status, txid: j && j.txid, commitment: j && j.commitment,
           reason: (j && j.reason) || ("HTTP " + res.status) };
}
// STWO on-device prover (STWO_POOL_HEIGHT): the Merkle path is built here over the pool's leaves, the proof is made by
// the Stwo WASM in a Worker (static/stark/stwo_js.js proveSpend — never on the main thread), checked against this page's
// own note algebra, and published: a PRIVATE spend (wit.relays) through a relay node, a withdrawal (wit.withdraw_addr,
// public_value < 0) through the DA path under this account. The proof binds the destination (aux) and the public
// unshield + fee. Same shape of result.
async function _onDeviceProveStwo(wit, execBase, leaves) {
  const pos = leaves.findIndex((l) => String(l) === String(wit.cm));
  if (pos < 0) throw new Error(i18("shield.stwoNotInPool", "that banknote is not in the pool yet: try again in a minute"));
  const pv = BigInt(wit.public_value);                 // the wallet's sign: negative = coins leaving the pool
  const spend = (unshield, dest, feeTo) => _stwo.proveSpend({ nsk: wit.nsk, vIn: wit.value_in, rho: wit.rho_in, v1: wit.v1,
    o1: wit.o1, r1: wit.r1, v2: wit.v2, o2: wit.o2, r2: wit.r2, unshield: unshield.toString(), fee: wit.fee, dest, feeTo,
    cfg: stwoCfgId() }, leaves, pos);
  if (pv < 0n && wit.fee_to_relays) {
    // A WITHDRAWAL A RELAY PUBLISHES (STWO_FEE_TO_HEIGHT; shadow accounts): the relay is paid by the spend's fee
    // (fee_to = the relay), the payout goes to withdraw_addr, and neither this account nor the payee signs anything.
    // The fee is the relay's, already in wit.fee (the outputs were balanced against it).
    const relays = wit.fee_to_relays.filter((rl) => rl && String(rl.fee) === String(wit.fee));
    if (!relays.length) return { ok: false, error: i18("shield.relayNeeded", "A private payment is published only by a relay node, never from your own account, and no relay was available. Nothing was sent.") };
    let last = "";
    for (const rl of relays) {
      const r = await spend(-pv, wit.withdraw_addr, rl.address);
      let res;
      try { res = await _stwoRelayPost(rl.url, r.bundle); } catch (e) { res = { ok: false, status: 0, reason: e.message }; }
      if (res.ok) return { ok: true, relayed: rl.url, txid: res.txid, commitment: res.commitment, cm_out1: r.cm1, cm_out2: r.cm2 };
      last = res.reason;
      if (res.status === 400 || res.status === 409) break;
    }
    return { ok: false, error: i18("shield.relayAllFailed", "No relay node could publish this private payment ({m}). Nothing was sent from your account — try again in a minute.", { m: last }) };
  }
  if (pv >= 0n) {
    // A PRIVATE SPEND: a relay node publishes it (see above). Never this account.
    const relays = (wit.relays || []).filter((rl) => rl && rl.fee === wit.relayFee);
    if (!relays.length) return { ok: false, error: i18("shield.relayNeeded", "A private payment is published only by a relay node, never from your own account, and no relay was available. Nothing was sent.") };
    let last = "";
    for (const rl of relays) {
      const r = await spend(rl.fee, rl.address);
      let res;
      try { res = await _stwoRelayPost(rl.url, r.bundle); } catch (e) { res = { ok: false, status: 0, reason: e.message }; }
      if (res.ok) return { ok: true, relayed: rl.url, txid: res.txid, commitment: res.commitment, cm_out1: r.cm1, cm_out2: r.cm2 };
      last = res.reason;
      // the spend itself was refused (spent, stale, malformed): another relay would refuse it too
      if (res.status === 400 || res.status === 409) break;
    }
    return { ok: false, error: i18("shield.relayAllFailed", "No relay node could publish this private payment ({m}). Nothing was sent from your account — try again in a minute.", { m: last }) };
  }
  const r = await spend(-pv, wit.withdraw_addr || "");
  const res = await _daSubmitFieldTransfer(r.bundle, execBase);
  return { ok: res.ok, applied: res.applied, da: res.da, commitment: res.commitment, cm_out1: r.cm1, cm_out2: r.cm2 };
}
if (typeof window !== "undefined") window.nadoProve2 = _onDeviceProve2;

async function proveTransfer2(wit) {   // 2-output proof (send + change) — ALWAYS generated on THIS device
  // The shielded spend key (nsk) and the amounts live in `wit`. The delegated "let the node prove it" option
  // has been removed entirely: it necessarily handed the spend key to the exec node, and even a fail-closed
  // fallback (H-6) is a footgun. Proving is now on-device only — the node never receives the witness, it only
  // verifies + applies the finished proof. If WebAssembly is unavailable the proof simply can't be made here.
  if (!window.nadoProve2) throw new Error(i18("shield.ondeviceUnavail", "Private proving needs WebAssembly — open this in a modern browser to send or withdraw shielded."));
  return await window.nadoProve2(wit, execBase());
}

// SHIELDED TRANSFER — a private note→note payment INSIDE the pool (public_value=0, no on-chain amount). Sends
// any amount and keeps the change (1-in/2-out); the recipient reconstructs their note from a claim code.
async function doSendShielded() {
  if (!netAdopted) await refreshNetIdentity();   // never sign with an unconfirmed chain_id
  if (!state.wallet) return; ensureShielded(); await refreshShieldRules(); if (shieldPaused()) return;
  let recipientOwner;
  try { recipientOwner = parseShieldAddr($("zsendTo").value); }
  catch (e) { log("err", i18("shield.badZaddr", "Enter a valid zaddr… shielded address.")); return; }
  const rawAmount = nadoToRaw($("zsendAmount").value || "0");
  if (rawAmount <= 0n) { log("err", i18("shield.badAmount", "Enter an amount to send.")); return; }
  // STWO: a relay node publishes the payment (stwoRelays / _onDeviceProveStwo) and is paid its fee once per banknote
  // spent, out of the banknote — so the notes must cover the amount PLUS one fee each, and the user confirms the fee.
  const relays = await stwoRelays();
  if (!relays.length) { log("err", i18("shield.relayNone", "No relay node can publish a private payment right now. Nothing was sent — try again in a minute.")); return; }
  const relayFee = relays[0].fee;
  let picks = selectNotesFor(rawAmount);
  for (let i = 0; picks && i < 8; i++) {
    const need = rawAmount + relayFee * BigInt(picks.length), again = selectNotesFor(need);
    if (!again || again.length === picks.length) { picks = again; break; }
    picks = again;
  }
  if (!picks) { log("err", insufficientMsg(rawAmount + relayFee)); return; }
  const okc = await uiConfirm({
    title: i18("shield.zsendTitle", "Send privately"),
    rows: [
      { k: i18("dlg.amount", "Amount"), v: rawToNado(rawAmount) + " NADO" },
      { k: i18("dlg.to", "To"), v: String($("zsendTo").value || "").trim().slice(0, 18) + "…" },
      { k: i18("shield.relayFee", "Relay fee"), v: rawToNado(relayFee * BigInt(picks.length)) + " NADO" },
      { k: i18("shield.relayBy", "Published by"), v: relayHost(relays[0].url) },
    ],
    note: i18("shield.zsendNote", "A relay node publishes this payment under its own account, so it is not linked to yours. Its fee comes out of your private balance."),
  });
  if (!okc) { log("info", i18("msg.cancelled", "Cancelled.")); return; }
  const _sb = $("btnZsend"); if (_sb) { _sb.disabled = true; _sb.textContent = i18("shield.provingBtn", "🔐 Proving…"); }
  try {
    // ONE CLAIM CODE PER NOTE SPENT. The circuit is 1-in/2-out, so an amount spanning several banknotes
    // becomes several transfers, and the recipient banks one code for each. doReceiveShielded is already
    // idempotent per commitment, so re-claiming a code they already hold is harmless.
    const codes = [];
    let done = 0n;
    for (let i = 0; i < picks.length; i++) {
      const notes = loadNotes();                          // re-read: each pass mutates stored notes
      const note = notes.find((n) => n.cm === picks[i].cm && !n.spent);
      if (!note) continue;
      const avail = BigInt(note.value) - relayFee;         // what this banknote can pay once the relay's fee is out
      if (avail <= 0n) continue;
      const take = avail < (rawAmount - done) ? avail : (rawAmount - done);
      const change = avail - take;
      const r1 = _randField(), r2 = _randField();          // recipient-note rho, change-note rho
      $("shieldStatus").innerHTML = '<span class="spin">◐</span> ' + (picks.length > 1
        ? i18("shield.provingN", "Generating proof {i} of {n}… (~15s each — this amount spans several banknotes)",
              { i: String(i + 1), n: String(picks.length) })
        : i18("shield.proving", "Generating your zero-knowledge proof…"));
      const wit = {
        cm: note.cm, nsk: noteNskWire(note), value_in: note.value, rho_in: note.rho,
        v1: take.toString(), o1: ownerStr(recipientOwner), r1,
        v2: change.toString(), o2: ownerStr(shieldOwner()), r2,
        public_value: "0", fee: "0",
        relays, relayFee,                                  // published by one of these relays, never this account
      };
      const pr = await proveTransfer2(wit);
      if (pr.error || !pr.ok) {
        // Everything proved so far is applied and irreversible. Hand over the codes already earned rather
        // than dropping them on the floor, and say plainly that the transfer is short.
        if (codes.length) {
          $("zsendCode").textContent = codes.join(" ");
          show("zsendCodeBox", true);
        }
        log("err", codes.length
          ? i18("shield.partialSend", "Sent {d} of {a} NADO, then a proof failed: {m}. The claim code(s) " +
                                      "below are valid — deliver them and retry the remainder.",
                { d: rawToNado(done), a: rawToNado(rawAmount), m: pr.error || pr.applied || "" })
          : i18("shield.proveErr", "Proof failed: {m}", { m: pr.error || pr.applied || "" }));
        $("shieldStatus").textContent = "";
        return;
      }
      note.spent = true;
      _markSpendPending(note, pr);        // confirmed by its outputs landing, or restored (reconcileSpentNotes)
      if (change > 0n) notes.push({ value: change.toString(), rho: r2, cm: pr.cm_out2, spent: false, ts: Date.now() });
      saveNotes(notes);
      // the recipient reconstructs their note from (amount, r1) + THEIR key -> a claim code to deliver to them
      codes.push("zbill" + _b36enc(take) + "." + _b36enc(r1));
      done += take;
      if (done >= rawAmount) break;
    }
    const code = codes[0];
    $("zsendCode").textContent = codes.join(" ");
    // A QR and a single link can only carry ONE banknote. With several, showing the first would look like
    // the whole payment and quietly short-change the recipient, so list every link and drop the QR.
    if ($("zsendLink")) $("zsendLink").textContent = codes.map(claimLink).join("\n");
    show("zsendCodeBox", true);
    // Deliver over NADO instead of copy-pasting. A zaddr we have sent to before already knows its contact,
    // so that case needs no typing at all; a first-time zaddr just gets the field focused, never auto-sent
    // to a guess. The mapping is sender-local (see LS_ZADDR_CONTACTS) and never leaves this device.
    state._lastZaddrSent = String($("zsendTo").value || "").trim();
    const _known = zaddrContactGet(state._lastZaddrSent);
    if ($("zsendDeliverTo")) $("zsendDeliverTo").value = _known || "";
    if ($("zsendDeliverHint")) $("zsendDeliverHint").textContent = "";
    if (_known) doDeliverZbill().catch(() => {});
    if (codes.length === 1) _drawQR($("zsendCodeQR"), null, claimLink(code), 260);  // scanning banks the banknote
    else if ($("zsendCodeQR")) { const _c = $("zsendCodeQR").getContext("2d"); if (_c) _c.clearRect(0, 0, $("zsendCodeQR").width, $("zsendCodeQR").height); }
    $("shieldStatus").textContent = "";
    log("ok", codes.length > 1
      ? i18("shield.sentN", "Sent {a} NADO privately across {n} banknotes ✓ — the recipient needs ALL {n} " +
                            "claim codes below.", { a: rawToNado(done), n: String(codes.length) })
      : i18("shield.sent", "Sent {a} NADO privately ✓ — give the recipient the claim link below.",
            { a: rawToNado(done) }));
    setTimeout(() => renderShield().catch(() => {}), 1500);
  } catch (e) { log("err", i18("shield.err", "Shielded-pool error: {m}", { m: e.message })); $("shieldStatus").textContent = ""; }
  finally { if (_sb) { _sb.disabled = false; _sb.textContent = i18("shield.zsend", "Send shielded"); } }
}

/* ---- DELIVERING A CLAIM CODE WITHOUT COPY-PASTE ---------------------------------------------------
 *
 * "copypasting claims is a bit clunky, could it not be automated?" — it can, over NADO's own encrypted
 * messaging, which already exists end to end (msgkey binds an ML-KEM pubkey to an account on-chain,
 * makeEnvelope seals to it, msgPoll trial-decrypts every envelope in the gossiped pool).
 *
 * WHY DELIVERY IS ADDRESSED BY ACCOUNT AND NOT BY zaddr. The obvious move is to make `zaddr`
 * self-addressing so the claim code can be sent to it directly. It is the wrong move: shieldOwner() is
 * BLAKE2s(nsk) (stwo_js ownerOf) — a ONE-WAY hash, not a KEM public key — so nothing can be sealed to it,
 * and the two ways to fix that both undo the point of a shielded address. Embedding the transparent
 * address publishes the link between the two identities to everyone the zaddr is ever given to;
 * registering shieldOwner -> kem_pub on-chain publishes the same link, permanently, in consensus state.
 * Embedding the kem_pub itself is merely impractical (ML-KEM-768 is 1184 bytes, ~1830 base36 chars).
 *
 * NOR MAY THE CODE GO OUT IN THE CLEAR. It is not bearer — doReceiveShielded rebuilds
 * commit(value, THEIR shieldOwner, rho), so only the intended recipient can bank it, and the HTML says as
 * much. But broadcasting (value, rho) tagged by owner would publicly assert "this zaddr received X NADO",
 * which is exactly what the on-chain commitment hides. Safe from theft is not the same as private.
 *
 * So: seal it to the recipient's ACCOUNT, and keep the zaddr -> contact mapping in the SENDER'S OWN
 * storage, never on-chain and never inside the address. Repeat sends to a known zaddr then deliver with
 * no typing at all, which is the actual complaint, and nothing about the shielded address changes.
 */
const LS_ZADDR_CONTACTS = "nado_zaddr_contacts_v1";   // sender-local only: { "<zaddr>": "<addr-or-@alias>" }

function zaddrContacts() { try { return JSON.parse(localStorage.getItem(LS_ZADDR_CONTACTS) || "{}") || {}; } catch { return {}; } }
function zaddrContactGet(za) { return zaddrContacts()[String(za || "").trim()] || ""; }
function zaddrContactSet(za, who) {
  za = String(za || "").trim(); who = String(who || "").trim();
  if (!za || !who) return;
  const m = zaddrContacts(); m[za] = who;
  try { localStorage.setItem(LS_ZADDR_CONTACTS, JSON.stringify(m)); } catch {}
}

// Seal a claim code to a recipient's account and drop it in the message pool. Returns a status string.
async function deliverZbill(code, toRaw, zaddrUsed) {
  const m = await loadMessaging();
  if (!m) return i18("shield.deliverNoCrypto", "Messaging bundle unavailable — reload the page.");
  const id = msgIdentity();
  if (!id) return i18("shield.deliverNoId", "Unlock your wallet to send encrypted messages.");
  let addr = String(toRaw || "").trim().toLowerCase();
  if (!addr) return "";
  if (!ADDR_RE_LOOSE.test(addr) && !MSIG_RE_I.test(addr)) {
    const owner = await resolveAlias(addr.replace(/^@/, ""));
    if (!owner) return i18("msg.noAlias", "No such alias:") + " " + toRaw;
    addr = owner;
  }
  const kemPub = await msgFetchKemPub(addr);
  if (!kemPub) return i18("msg.noKeyYet", "no messaging key on-chain yet — they need to open NADO once to publish it");
  const ts = _nowSec();
  // `body` carries the claim link so a wallet that does NOT understand type "zbill" still shows something
  // openable, rather than an empty chat bubble. Older wallets fall through to the plain-message branch.
  let env;
  try {
    env = msgSeal(m, id, addr, kemPub,
      { type: "zbill", from: state.wallet.address, alias: myPrimaryAlias(), code, ts,
        body: i18("shield.dmBody", "A private NADO banknote — open to claim:") + " " + claimLink(code) }, ts);
  } catch (e) { return (e && e.message) || i18("msg.sendFail", "send failed"); }
  const res = await (await fetch(relayBase() + "/message", { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(env) })).json();
  if (!res || !res.result) return (res && res.reason) || i18("msg.sendFail", "send failed");
  zaddrContactSet(zaddrUsed, toRaw);
  return "";
}

async function doDeliverZbill() {
  // zsendCode may hold SEVERAL codes (an amount spanning several banknotes is several transfers, one code
  // each). Delivering only the first would hand over part of the payment and look like all of it.
  const codes = ($("zsendCode") && $("zsendCode").textContent || "").trim().split(/\s+/).filter(Boolean);
  const to = ($("zsendDeliverTo") && $("zsendDeliverTo").value || "").trim();
  const hint = $("zsendDeliverHint");
  if (!codes.length) return;
  if (!to) { if (hint) hint.textContent = i18("shield.deliverNeedTo", "Enter the recipient's address or @alias."); return; }
  const btn = $("btnZdeliver");
  if (btn) btn.disabled = true;
  if (hint) hint.textContent = i18("shield.delivering", "Sending…");
  try {
    let err = "";
    let sent = 0;
    for (const c of codes) {
      err = await deliverZbill(c, to, state._lastZaddrSent);
      if (err) break;
      sent++;
    }
    if (hint) hint.textContent = err
      ? (i18("shield.deliverFail", "Not delivered:") + " " + err
         + (sent ? ` (${sent}/${codes.length} sent)` : ""))
      : (codes.length > 1
         ? i18("shield.deliveredN", "Delivered all {n} ✓ — their wallet banks them automatically.",
               { n: String(codes.length) })
         : i18("shield.delivered", "Delivered ✓ — their wallet banks it automatically."));
  } catch (e) {
    if (hint) hint.textContent = i18("shield.deliverFail", "Not delivered:") + " " + (e && e.message || e);
  } finally { if (btn) btn.disabled = false; }
}

async function doReceiveShielded() {
  if (!state.wallet) return; ensureShielded(); await refreshShieldRules(); if (shieldPaused()) return;
  const code = String($("zrecvCode").value || "").trim();
  if (!code.startsWith("zbill") || code.indexOf(".") < 0) { log("err", i18("shield.badCode", "Paste a zbill… claim code.")); return; }
  try {
    const [vB, rB] = code.slice(5).split(".");
    const value = _b36(vB), rho = _b36(rB);
    const cm = noteCommit(value, shieldOwner(), rho);           // reconstruct the note with YOUR key
    // LOOK IT UP LOCALLY, NOT BY ASKING (review 2026-09-24): querying field_shielded by cm told the relay exactly which
    // note this wallet was claiming, linking the requester to the note. Fetch every leaf (the spend path already does)
    // and search here, so the relay learns nothing but "this wallet read the pool".
    const lv = await execJSON("/exec/field_leaves");
    const _mine = cmStr(cm);
    const _pos = (lv.leaves || []).findIndex((l) => String(l) === _mine);
    const info = { pos: _pos < 0 ? null : _pos };
    if (info.pos === null || info.pos === undefined) { log("err", i18("shield.noteNotFound", "That banknote isn't in the pool yet — ask the sender to confirm it settled, then retry.")); return; }
    const notes = loadNotes();
    if (notes.some((n) => n.cm === cmStr(cm))) { log("info", i18("shield.already", "You already have that banknote.")); return; }
    if (shieldDuplicateNote(notes, rho, shieldNskStwo(), _stwo.nullifier)) {
      log("err", i18("shield.stwoSameNf", "This banknote shares its spending tag with one you already hold, so only one of them could ever be spent. It was not added — ask the sender for a new one."));
      return;
    }
    notes.push({ value: value.toString(), rho: rho.toString(), cm: cmStr(cm), spent: false, ts: Date.now() });
    saveNotes(notes);
    $("zrecvCode").value = "";
    log("ok", i18("shield.received", "Received {a} NADO privately ✓", { a: rawToNado(BigInt(value)) }));
    renderShield().catch(() => {});
  } catch (e) { log("err", i18("shield.badCodeReason", "Invalid claim code: {m}", { m: e.message })); }
}

async function claimUnshields(silent, kp) {
  // kp: the account whose exits to claim (a shadow account's own, shadowClaimAll); default the active account. A claim
  // is self-claimed (L1 requires data.addr == sender), so it is signed by that account and never names another
  const w = kp || state.wallet;
  if (!w) return;
  try {
    const r = await execJSON("/exec/unshields?addr=" + encodeURIComponent(w.address));
    // only exits L1 has NOT released (nado.py /unshield_claimed): the exec node lists every exit it ever recorded, so
    // claiming from that list alone re-sent a refused claim for each past exit on every render and then said "still
    // settling" (loopback walk 2026-10-12). A relay without the endpoint answers nothing and the list is used as before.
    let pending = r.unshields || [];
    if (pending.length) {
      try {
        const q = pending.slice(0, 500).map((u) => String(u.nonce)).join(",");
        const c = await (await fetch(relayBase() + "/unshield_claimed?addr=" + encodeURIComponent(w.address)
                                     + "&nonces=" + encodeURIComponent(q), { cache: "no-store" })).json();
        if (c && Array.isArray(c.claimed)) { const done = new Set(c.claimed.map(String)); pending = pending.filter((u) => !done.has(String(u.nonce))); }
      } catch (e) { /* an older relay: claim from the whole list, as before */ }
    }
    if (!pending.length) { if (!silent) $("shieldStatus").textContent = i18("shield.noClaims", "No pending withdrawals for this address."); return; }
    let claimed = 0, refusal = "";
    // Prove against the SETTLED root (root=) — L1 verifies unshield exits against it, and the exec
    // node's live root has usually moved past it (see claimPendingDividends). Older exec nodes ignore
    // the param; the claim then only lands when the live root happens to be the settled one (old behavior).
    let settledRoot = null;
    try { const st = await (await fetch(relayBase() + "/get_settled", { cache: "no-store" })).json(); settledRoot = st && st.state_root; } catch (e) {}
    for (const u of pending) {
      const pr = await execJSON("/exec/unshield_proof?nonce=" + encodeURIComponent(u.nonce) + (settledRoot ? "&root=" + encodeURIComponent(settledRoot) : ""));
      if (pr.error || !pr.proof) continue;
      const latest = await getLatestBlock(); const target = latest.block_number + 8;
      const data = { addr: pr.addr, amount: pr.amount, nonce: pr.nonce, proof: pr.proof };
      const tx = await buildTransferTx(w, "unshield", 0n, 0n, target, data, nowSeconds());
      const res = await submitTransaction(tx);
      if (res.data && res.data.result) claimed++;
      else refusal = (res.data && res.data.message) || refusal;
    }
    if (claimed) $("shieldStatus").textContent = i18("shield.claimed", "Received {n} withdrawal(s) ✓ — coins are in your balance.", { n: claimed });
    // A REFUSED CLAIM SAYS SO: "still settling" was shown for a claim the network had refused ("Empty account", gen-29
    // rehearsal walk) — a statement about the chain that was false, and a wait that would never end
    else if (refusal && !silent) $("shieldStatus").textContent = i18("shield.claimRefused", "The network refused the withdrawal claim: {m}", { m: refusal });
    else if (!silent) $("shieldStatus").textContent = i18("shield.notSettled", "Still settling on L1 — it'll arrive automatically in a few minutes.");
    setTimeout(() => { refreshDashboard().catch(() => {}); renderShield().catch(() => {}); }, 1800);
  } catch (e) { log("err", i18("shield.err", "Shielded-pool error: {m}", { m: e.message })); }
}

/* Pre-wallet view: no tabs, ONE decision. Settings (relay URL etc.) stay behind an "Advanced" disclosure
 * on the onboarding card — a first-time visitor should not meet dApp trust switches before they have a key. */
function enterOnboarding() {
  show("booting", false);
  show("tabbar", false);
  document.querySelectorAll("[data-tab]").forEach((el) => show(el.id, false));
  show("settingsCard", false);
  show("logCard", false);
  show("savePrompt", false);
  // The import fields may have been moved into Settings by openImportExisting(); onboarding's Import key needs them back.
  { const box = $("importBox"), ob = $("onboard"); if (box && ob && box.parentNode !== ob) ob.appendChild(box); }
  show("onboard", true);
  const adv = $("onboardAdvanced");
  if (adv && !adv.dataset.wired) { adv.dataset.wired = "1"; adv.onclick = (e) => { e.preventDefault();
    const on = $("settingsCard").classList.contains("hidden"); show("settingsCard", on); adv.textContent = (on ? "Hide advanced settings" : "Advanced settings") + " ›"; }; }
}

/* ----------------------------------------------------------------------------------------------
 * Wire up the UI
 * -------------------------------------------------------------------------------------------- */
function wireEvents() {
  $("btnGenerate").onclick = () => {
    try { adoptWallet(newKeypair(mainDefaultAlg()), { needsSavePrompt: true }); }
    catch (e) { log("err", "Key generation failed: " + e.message); }
  };
  $("btnShowImport").onclick = () => show("importBox", !$("importBox").classList.contains("hidden") ? false : true);
  $("btnImport").onclick = async () => {
    try {
      const raw = $("importKey").value.trim();
      // accept EITHER a 64-hex seed OR a 24-word recovery phrase
      const priv = looksLikeMnemonic(raw) ? _hex(await mnemonicToSeed(raw)) : raw;
      const kp = await mainKeypairForSeed(priv);        // the phrase names no scheme: the chain does
      if (!(await clearToReplaceWith(kp))) return;      // REPLACE GUARD — never overwrite a wallet without its backup
      adoptWallet(kp, { needsSavePrompt: false });
      $("importKey").value = "";                        // the pasted secret must not linger in a Settings field
      show("importBox", false);
    } catch (e) { uiAlert(i18("import.pasteFailed", "Import failed:") + " " + e.message); }
  };
  if ($("btnImportExisting")) $("btnImportExisting").onclick = () => openImportExisting();
  // ONBOARDING PULSE HANDOFF: the save screen guides the eye through its steps — the Download button
  // pulses first (static pulse-ready class in the HTML); downloading hands the pulse to the ack toggle;
  // acking hands it to Continue (whose own pulse-ready arms via :not(:disabled) the moment it enables).
  $("ackSave").onchange = (e) => {
    $("btnConfirmSave").disabled = !e.target.checked;
    $("ackSave").classList.toggle("pulse-ready",
      !e.target.checked && !$("btnDlKeySave").classList.contains("pulse-ready"));
  };
  $("btnConfirmSave").onclick = () => {
    state.wallet = pendingWallet; pendingWallet = null;
    persistWallet(state.wallet);
    showWalletUI();
    walletAdopted();
    log("info", i18("log.walletCreated", "New wallet created & stored: {a}", {a: state.wallet.address}));
    refreshDashboard().catch(() => {});
    // SETUP STEP: prove the device right away (one tap), so the mining page can say what this phone is
    // before the first registration instead of failing it later.
    setTimeout(() => { if (window.verifyDevicePreview) window.verifyDevicePreview().catch(() => {}); }, 600);
  };

  // DEVICE ATTESTATION preview (doc/device-attestation.md): ask the platform authenticator for a
  // hardware-attested credential over a fresh challenge and let the relay parse it. Runs from Settings, from
  // the wallet-setup step, and its result is shown on the mining page (renderDeviceStatus).
  const _devBtn = $("btnDeviceVerify");
  window.verifyDevicePreview = async () => {
    const st = $("deviceStatus");
    const say = (t, cls) => { if (st) { st.textContent = t; st.className = "small mt " + (cls || ""); } };
    if (!window.PublicKeyCredential || !navigator.credentials || !navigator.credentials.create) {
      const stU = { ok: false, reason: "unsupported" };
      say(i18("device.unsupported", "This browser cannot attest a device (no WebAuthn platform authenticator).") + "\n" + deviceHint(stU), "err");
      setDeviceStatus(stU); return;
    }
    if (_devBtn) _devBtn.disabled = true;
    try {
      const chal = new Uint8Array(32); crypto.getRandomValues(chal);
      const uid = new Uint8Array(16); crypto.getRandomValues(uid);
      const cred = await createAttestedCredential({
        challenge: chal, rp: { name: "NADO", id: location.hostname },
        user: { id: uid, name: (state.wallet && state.wallet.address) || "nado", displayName: "NADO identity" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        attestation: "direct", timeout: 60000 });
      const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
      const body = { att: b64(cred.response.attestationObject), cdj: b64(cred.response.clientDataJSON), cid: b64(cred.rawId) };
      const r = await fetch(relayBase() + "/device_attest_probe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!d.ok) { say(i18("device.probeFailed", "The relay could not parse the attestation: {e}", { e: d.error || r.status }), "err"); return; }
      const s = d.summary || {}; const ad = s.auth_data || {};
      const good = s.format_accepted && s.root_pinned !== false;   // None = root not in x5c (tpm/trezor/ledger): the kernel decides
      const stObj = { ok: good, fmt: s.fmt, aaguid: ad.aaguid || "", format_accepted: !!s.format_accepted, root_pinned: !!s.root_pinned, reason: good ? "ok" : (s.root_pinned ? "format" : "root") };
      const hint = deviceHint(stObj);
      say((good ? i18("device.ok", "Real device attested") : i18("device.weak", "Attestation present but not a pinned vendor root"))
          + ` · fmt=${s.fmt} · chain=${s.x5c_count} · aaguid=${(ad.aaguid || "").slice(0, 8)} · root ${s.root_pinned ? "pinned" : "unknown"}` + (hint ? "\n" + hint : ""), good ? "ok" : "warn");
      log(good ? "ok" : "warn", `Device attestation: fmt=${s.fmt}, ${s.x5c_count} certs, root ${s.root_pinned ? "pinned vendor root" : "not pinned"}` + (hint ? " — " + hint : ""));
      setDeviceStatus(stObj);
    } catch (e) {
      say(i18("device.failed", "Attestation failed: {e}", { e: (e && e.message) || String(e) }), "err");
      setDeviceStatus({ ok: false, reason: (e && e.message) || String(e) });
    } finally { if (_devBtn) _devBtn.disabled = false; }
  };
  if (_devBtn) _devBtn.onclick = window.verifyDevicePreview;

  $("btnMine").onclick = () => {
    if (state.starting && $("btnMine").disabled) return;   // in flight (disabled spinner) → ignore; an ENABLED button always acts
    if (state.mining) { stopMining(); return; }  // active mining → Stop (never re-triggers registration)
    // ONE BUTTON (operator, 2026-09-08: "start mining and register this device should be handled automatically as
    // needed in ONE BUTTON"): the press arms the one device prompt; the loop spends it only if a lease is needed.
    state.tapArmed = true;
    startMining();
  };
  $("btnCancelPow").onclick = () => { stopMining(); };  // escape hatch while the main button is disabled
  // HARDWARE WALLETS: the connect must run inside the click (WebHID/WebUSB need a user gesture); the attestation
  // itself happens later in attestDevice() over the kept handle. Choosing one arms the tap like Start does.
  const hwPick = async (kind) => {
    try {
      const hw = await import("./hwattest.js");   // never a literal version: the server stamps it (ops/static_versions.py)
      state.hwDevice = await hw.connect(kind);
      state.attestVia = kind;
      try { localStorage.setItem("nado_attest_via", kind); } catch (e) {}
      log("ok", i18("hw.connected", "{n} connected — it will vouch for this identity at registration.", { n: state.hwDevice.name }));
      state.tapArmed = true;                     // the hardware button IS the register click (no gesture needed later)
      if (!state.mining) startMining();
    } catch (e) { log("err", i18("hw.failed", "{n}: {e}", { n: kind, e: (e && e.message) || String(e) })); }
  };
  // REGISTER: the one click that opens the device prompt (Windows Hello / Android). Start alone never does.
  if ($("btnHwLedger")) $("btnHwLedger").onclick = () => hwPick("ledger");
  if ($("btnHwTrezor")) $("btnHwTrezor").onclick = () => hwPick("trezor");
  if ($("btnHwRemote")) $("btnHwRemote").onclick = () => {
    state.hwDevice = null; state.attestVia = "remote"; state.tapArmed = false;
    try { localStorage.setItem("nado_attest_via", "remote"); } catch (e) {}
    log("info", i18("remote.on", "This wallet will be vouched for by another device. On that device open Collecting → \"Attest another wallet or node\" and paste: {a}", { a: state.wallet ? state.wallet.address : "" }));
    if (!state.mining) startMining();
  };
  try { if (localStorage.getItem("nado_attest_via") === "remote") state.attestVia = "remote"; } catch (e) {}
  if ($("btnHwNone")) $("btnHwNone").onclick = () => { state.hwDevice = null; state.attestVia = "platform"; state.tapArmed = false; try { localStorage.removeItem("nado_attest_via"); } catch (e) {} log("info", i18("hw.useThis", "This device's own hardware will attest again.")); };
  if ($("btnAliasReg")) $("btnAliasReg").onclick = () => doAliasOp("register");
  if ($("btnInviteCreate")) $("btnInviteCreate").onclick = () => createInvite().catch((e) => setMsg("inviteMsg", e.message, "err"));
  // (#earn reached without a reload — a link inside the page, or the lobby in the same tab — scrolls to the card too)
  window.addEventListener("hashchange", () => { if (location.hash === "#earn" && $("inviteCard") && !$("inviteCard").classList.contains("hidden")) $("inviteCard").scrollIntoView({ behavior: "smooth", block: "start" }); });
  if ($("btnAliasUnreg")) $("btnAliasUnreg").onclick = () => doAliasOp("unregister");
  if ($("btnAliasXfer")) $("btnAliasXfer").onclick = () => doAliasOp("transfer");
  if ($("exGo")) $("exGo").onclick = () => exSearch();
  if ($("exQ")) $("exQ").addEventListener("keydown", (e) => { if (e.key === "Enter") exSearch(); });
  if ($("exQ")) $("exQ").addEventListener("input", exSuggestInput);   // address autocomplete (/suggest)
  if ($("msgTo")) $("msgTo").addEventListener("input", msgSuggestInput);   // Messages: conversations, contacts, then /suggest
  if (!window._exploreTimer) window._exploreTimer = setInterval(exTick, 6000);   // no-op unless Explore is open + visible
  // Stats live-refresh: the whole tab (headline, charts, nodes table, zkVM vitals, geo map) was rendered
  // ONCE on open and then sat frozen — heights and versions drifted stale the moment anything moved
  // on-chain. Same guard pattern as exTick: only while the tab is open and the page visible; geo is
  // server-side TTL-cached so the periodic repaint costs the relay nothing new.
  if (!window._statsTimer) window._statsTimer = setInterval(() => {
    if (window._statsTickBusy || state.activeTab !== "stats" || document.visibilityState !== "visible") return;
    window._statsTickBusy = true;
    Promise.resolve(renderStats()).catch(() => {}).finally(() => { window._statsTickBusy = false; });
  }, 15000);   // blocks land every ~6s; 15s keeps the panel current without hammering the relay
  if (!window._shieldTimer) window._shieldTimer = setInterval(() => { shieldTick(); }, 15000);   // no-op unless Shield is open + visible
  document.addEventListener("click", (e) => {           // delegated explorer links (module-safe)
    const a = e.target.closest && e.target.closest("a.ex-link[data-exk]");
    if (a) {
      e.preventDefault();
      if (state.activeTab !== "explore") showTab("explore");   // navigate to the Explore tab so the result is visible
      exOpen(a.dataset.exk, a.dataset.exv);
    }
    const pl = e.target.closest && e.target.closest("a.prop-link[href]");
    if (pl) {                                           // share a proposal: copy its /quorum#prop=<pid> deep link
      e.preventDefault();
      const href = pl.getAttribute("href"), url = location.origin + href;
      try { history.replaceState(null, "", href); } catch (err) {}   // the URL bar now IS the shareable link
      renderQuorum().catch(() => {});                   // re-render so the highlight follows the new hash
      const manual = () => uiPrompt({ title: i18("quorum.linkTip", "Copy a shareable link to this proposal"), value: url });
      if (navigator.clipboard && navigator.clipboard.writeText)
        navigator.clipboard.writeText(url).then(() => toast(i18("quorum.linkCopied", "Proposal link copied ✓"), "info", 5000), manual);
      else manual();
    }
    const p = e.target.closest && e.target.closest("a.addrpick[data-to]");
    if (p) { e.preventDefault(); showTab("send"); $("sendTo").value = p.dataset.to; validateSendTo(); }
    const ed = e.target.closest && e.target.closest("a.ab-edit[data-abaddr]");
    if (ed) { e.preventDefault(); const cur = (addrBookLoad().find((x) => x.addr === ed.dataset.abaddr) || {}).label || "";
      uiPrompt({ title: i18("ab.rename", "Rename contact:"), value: cur, placeholder: "nickname" }).then((v) => { if (v !== null) addrBookSetLabel(ed.dataset.abaddr, v); }); }
    const dl2 = e.target.closest && e.target.closest("a.ab-del[data-abaddr]");
    if (dl2) { e.preventDefault(); addrBookRemove(dl2.dataset.abaddr); }
  });
  // re-render dynamic (JS-set) strings — badges, mining status — when the language changes
  window.addEventListener("nado-lang", () => {
    if (state.wallet) refreshDashboard().catch(() => {});
    if (state.mining) setStartBtnMining(true);                 // re-apply the translated labels (a full rebuild)
  });

  // --- full-wallet wiring ---
  $("btnDlKey").onclick = () => { markBackupSeen(); downloadKeyFile().catch(() => {}); };
  $("btnDlKeySave").onclick = () => {
    downloadKeyFile().catch(() => {});
    // key saved -> hand the onboarding pulse from Download to the "I have saved it" toggle
    $("btnDlKeySave").classList.remove("pulse-ready");
    if (!$("ackSave").checked) $("ackSave").classList.add("pulse-ready");
  };
  if ($("btnSwapLock")) $("btnSwapLock").onclick = () => swapLock();
  if ($("btnSwapClaim")) $("btnSwapClaim").onclick = () => swapClaim();
  if ($("btnShield")) $("btnShield").onclick = () => doShield();
  if ($("btnUnshield")) $("btnUnshield").onclick = () => doUnshield();
  if ($("btnClaimUnshield")) $("btnClaimUnshield").onclick = () => claimUnshields();
  if ($("btnZsend")) $("btnZsend").onclick = () => doSendShielded();
  if ($("btnZrecv")) $("btnZrecv").onclick = () => doReceiveShielded();
  if ($("btnZaddrShare")) $("btnZaddrShare").onclick = () => shareZpayLink();
  if ($("zrecvAmount")) $("zrecvAmount").oninput = () => renderZaddrQR();   // live-update the shielded QR + payment link
  if ($("btnZcodeShare")) $("btnZcodeShare").onclick = () => shareZcodeLink();
  if ($("btnZdeliver")) $("btnZdeliver").onclick = () => doDeliverZbill().catch(() => {});
  if ($("zsendDeliverTo")) $("zsendDeliverTo").onkeydown = (e) => {
    if (e.key === "Enter") { e.preventDefault(); doDeliverZbill().catch(() => {}); }
  };
  $("btnDlKeySettings").onclick = () => downloadKeyFile().catch(() => {});
  if ($("btnCollectDiv")) $("btnCollectDiv").onclick = () => collectDividend();
  if ($("btnRenewLease")) $("btnRenewLease").onclick = () => renewLeaseManually();
  wireAuthButtons();
  if ($("btnExecCashOut")) $("btnExecCashOut").onclick = () => cashOutExec();
  if ($("btnMsigDerive")) $("btnMsigDerive").onclick = () => msigDerive();
  if ($("btnMsigPropose")) $("btnMsigPropose").onclick = () => msigPropose();
  if ($("btnMsigSign")) $("btnMsigSign").onclick = () => msigSign();
  if ($("btnMsigSubmit")) $("btnMsigSubmit").onclick = () => msigSubmit();
  if ($("btnMsigCopyBlob")) $("btnMsigCopyBlob").onclick = async () => {
    try { await navigator.clipboard.writeText($("msigBlob").value); setMsg("msigMsg", i18("msig.copied", "Proposal copied — send it to a co-signer."), "ok"); }
    catch (e) { $("msigBlob").select(); document.execCommand && document.execCommand("copy"); }
  };
  if ($("msigBlob")) $("msigBlob").addEventListener("input", () => msigRefreshStatus());
  if ($("btnImportFile")) $("btnImportFile").onclick = () => $("importFile").click();
  if ($("importFile")) $("importFile").onchange = (e) => {
    importKeyFile(e.target.files && e.target.files[0]);
    e.target.value = "";                               // allow re-selecting the same file later
  };

  document.querySelectorAll("#tabbar .tab").forEach((b) => {
    if (!b.dataset.tabbtn) return;                       // plain links in the bar (e.g. Web ↗) keep their default
    b.onclick = () => { showTab(b.dataset.tabbtn); b.blur(); tgCloseAll(true); };
  });

  /* Tab-group dropdowns: CSS :hover alone was flaky — a pixel of pointer drift (or the button→menu gap)
   * snapped the menu shut, so in practice they had to be clicked. JS-managed `.open` fixes that:
   * open instantly on mouseenter, close only after a 350ms grace on mouseleave (survives drift/gap),
   * click/tap toggles for touch and click-first users, a picked tab folds the menu (`.closing` outranks
   * :hover while the cursor is still on it), and outside-click/Escape dismiss. */
  const tgGroups = [...document.querySelectorAll("#tabbar .tabgroup")];
  function tgCloseAll(instant) {
    tgGroups.forEach((g) => {
      g.classList.remove("open");
      if (instant && g.matches(":hover")) {              // fold even under the cursor; re-arm on next entry
        g.classList.add("closing");
        g.addEventListener("mouseleave", () => g.classList.remove("closing"), { once: true });
      }
    });
  }
  tgGroups.forEach((g) => {
    let closeT = null;
    g.addEventListener("mouseenter", () => {
      clearTimeout(closeT);
      g.classList.remove("closing");
      tgGroups.forEach((o) => { if (o !== g) o.classList.remove("open"); });
      g.classList.add("open");
    });
    g.addEventListener("mouseleave", () => {
      clearTimeout(closeT);
      closeT = setTimeout(() => g.classList.remove("open"), 350);
    });
    const btn = g.querySelector(".tabgroup-btn");
    if (btn) btn.onclick = () => {                       // tap/click toggle (touch has no hover)
      const was = g.classList.contains("open");
      tgCloseAll(false);
      g.classList.remove("closing");
      g.classList.toggle("open", !was);
    };
  });
  document.addEventListener("click", (e) => { if (!e.target.closest("#tabbar .tabgroup")) tgCloseAll(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") tgCloseAll(true); });

  $("btnSend").onclick = () => doSend();
  if ($("btnSendAll")) $("btnSendAll").onclick = () => sendAllToAmount();
  if ($("btnSaveContact")) $("btnSaveContact").onclick = () => saveCurrentContact();
  $("sendTo").oninput = validateSendTo;
  $("btnBond").onclick = () => doBond("bond");
  $("btnUnbond").onclick = () => doBond("unbond");
  if ($("btnApy")) $("btnApy").onclick = () => estimateSavingsApy();
  if ($("autoBondPct")) {
    const apply = () => { const p = setAutoBondPct($("autoBondPct").value); $("autoBondPct").value = String(p); };
    $("autoBondPct").onchange = apply;
    $("autoBondPct").oninput = () => setAutoBondPct($("autoBondPct").value); // live note, no reformat mid-type
  }
  if ($("autoBondPctMine")) {   // the same control on the mining card (kept in sync via setAutoBondPct)
    $("autoBondPctMine").onchange = () => { const p = setAutoBondPct($("autoBondPctMine").value); $("autoBondPctMine").value = String(p); };
    $("autoBondPctMine").oninput = () => setAutoBondPct($("autoBondPctMine").value);
  }
  $("btnRefreshHist").onclick = () => loadHistory().catch(() => {});

  $("recvAmount").oninput = () => renderReceiveQR();   // live-update the QR + payment link
  $("btnSharePay").onclick = () => sharePayLink();
  if ($("btnShareMiner")) $("btnShareMiner").onclick = () => shareMiner();

  $("btnSaveRelay").onclick = () => applyRelay($("relayUrl").value.trim());
  if ($("relaySel")) $("relaySel").onchange = () => { applyRelay($("relaySel").value); if ($("relayUrl")) $("relayUrl").value = $("relaySel").value; };
  if ($("relayAuto")) {
    $("relayAuto").checked = relayAutoAllowed();
    $("relayAuto").onchange = () => {
      try { localStorage.setItem(LS_RELAY_AUTO, $("relayAuto").checked ? "1" : "0"); } catch (e) {}
      if (!$("relayAuto").checked && relayPool.auto) adoptRelay(null, null);   // back home now; no more silent moves
      log("info", $("relayAuto").checked ? i18("log.relayAutoOn", "Automatic relay failover is on (a failover relay must match your home relay's finalized chain).")
                                         : i18("log.relayAutoOff", "Automatic relay failover is off — this wallet talks only to its home relay."));
    };
  }
  renderRelaySelect();
  // measure the relays when the user is about to choose (focus / tap on the dropdown), at most once a minute
  if ($("relaySel")) $("relaySel").addEventListener("focus", () => {
    if (!relayPool.probedAt || Date.now() - relayPool.probedAt > 60000) { relayPool.probedAt = Date.now(); probeRelayList().catch(() => {}); }
  });

  $("btnSelfTest").onclick = () => { runSelfTest().then(() => show("selftestCard", true)).catch((e) => log("err", "Self-test error: " + e.message)); };

  // --- wallet encryption + auto-lock wiring ---
  const _btn = (id, fn) => { if ($(id)) $(id).onclick = fn; };
  _btn("btnEncrypt", async () => {
    if (!state.wallet) return;
    const pw = await uiPrompt({ title: i18("sec.setPass", "Set a wallet password (min 8 characters):"), password: true, newPassword: true });
    if (pw == null) return;
    if (pw.length < 8) { uiAlert(i18("sec.tooShort", "Password must be at least 8 characters.")); return; }
    if (await uiPrompt({ title: i18("sec.confirmPass", "Confirm the password:"), password: true, newPassword: true }) !== pw) { uiAlert(i18("sec.mismatch", "Passwords don't match.")); return; }
    try { await enableEncryption(pw); log("ok", i18("sec.encrypted", "Wallet encrypted ✓")); renderSecurity(); }
    catch (e) { log("err", i18("sec.encErr", "Encryption failed: {m}", { m: e.message })); }
  });
  _btn("btnRemoveEnc", async () => {
    const pw = await uiPrompt({ title: i18("sec.enterPass", "Enter your wallet password:"), password: true });
    if (pw == null) return;
    try { await disableEncryption(pw); log("ok", i18("sec.removed", "Password removed — key stored in plain text.")); renderSecurity(); }
    catch (e) { uiAlert(i18("sec.wrongPass", "Wrong password.")); }
  });
  _btn("btnLockNow", () => lockWallet());
  _btn("btnDlEnc", () => downloadEncryptedWallet());
  if ($("autolockSel")) $("autolockSel").onchange = (e) => {
    try { localStorage.setItem(LS_AUTOLOCK, String(parseInt(e.target.value, 10) || 0)); } catch (x) {}
    armAutolock();
  };
  _btn("btnUnlock", async () => {
    const pw = $("unlockPass").value;
    try { await unlockWallet(pw); } catch (e) { $("unlockErr").textContent = i18("unlock.wrong", "Wrong password — try again."); }
  });
  if ($("unlockPass")) $("unlockPass").onkeydown = (e) => { if (e.key === "Enter") $("btnUnlock").click(); };
  _btn("btnUnlockSaveRelay", () => {
    const v = (($("unlockRelayUrl") || {}).value || "").trim();
    state.relay = v || null;
    if (v) localStorage.setItem(LS_RELAY, v); else localStorage.removeItem(LS_RELAY);
    if ($("relayUrl")) $("relayUrl").value = v;              // keep the Settings-tab field in sync
    relayPool.auto = null; relayPool.fails = 0; renderRelayTag();
    log("info", i18("log.relaySet", "Relay set to {u}", { u: relayBase() }));
    netAdopted = false; refreshNetIdentity().catch(() => {});
    refreshUnlockLease();                                    // retry the "still mining" banner with the new relay
  });
  _btn("btnUnlockRemove", async () => {
    const pw = $("unlockPass").value;
    if (!(await uiConfirm(i18("unlock.removeConfirm", "Remove the password and store the key UNENCRYPTED on this device?")))) return;
    try { await unlockRemovePassword(pw); log("ok", i18("sec.removed", "Password removed — key stored in plain text.")); }
    catch (e) { $("unlockErr").textContent = i18("unlock.wrong", "Wrong password — try again."); }
  });
  _btn("btnUnlockRestore", () => { state.locked = false; show("unlockCard", false); enterOnboarding(); if ($("btnShowImport")) show("importBox", true); });

  // reset the auto-lock countdown on any interaction
  ["click", "keydown", "touchstart"].forEach((ev) => document.addEventListener(ev, bumpAutolock, { passive: true }));
  $("btnClearLog").onclick = () => { $("log").innerHTML = ""; };
  $("btnForget").onclick = async () => {
    const okForget = await uiConfirm({
      title: i18("dlg.forgetTitle", "Forget this wallet?"),
      body: i18("dlg.forgetBody", "Make sure you've saved the private key first — this can't be undone."),
      confirmText: i18("dlg.forget", "Forget wallet"), danger: true,
    });
    if (!okForget) return;
    stopMining();
    localStorage.removeItem(LS_WALLET);
    state.wallet = null;
    state.activeTab = "wallet";
    enterOnboarding();
    log("info", i18("log.walletForgotten", "Wallet forgotten."));
  };

  document.querySelectorAll("[data-copy]").forEach((btn) => {
    btn.onclick = async () => {
      const src = $(btn.getAttribute("data-copy")), txt = (src.dataset && src.dataset.full) || src.textContent;   // a shortened box copies the whole
      const ok = await copyToClipboard(txt);   // secure-context clipboard, execCommand fallback over http
      if (ok) { btn.textContent = i18("copy.copied", "Copied ✓"); setTimeout(() => (btn.textContent = i18("btn.copy", "Copy")), 1200); }
      else { btn.textContent = i18("copy.select", "select & copy"); setTimeout(() => (btn.textContent = i18("btn.copy", "Copy")), 1600); }
    };
  });
}

/* ----------------------------------------------------------------------------------------------
 * Boot
 * -------------------------------------------------------------------------------------------- */
async function boot() {
  // THEME FIRST, before any paint: applying it later means a flash of the default accent on every load.
  try { applyTheme(localStorage.getItem(LS_THEME) || "teal"); } catch (e) {}
  renderThemePicker();
  bgExecTriageEarly();   // hidden-iframe sign request we can't autosign silently → bounce to the redirect NOW, before the crypto load
  // relay
  state.relay = localStorage.getItem(LS_RELAY) || null;
  $("relayUrl").value = state.relay || "";
  $("relayUrl").placeholder = location.origin;
  // EARLY LOCK GATE: if the stored wallet is encrypted, show the unlock screen on the FIRST paint — before the
  // async dependency load below (~1s). Otherwise the default-visible Settings card + the reward flash for a
  // second and then get replaced by the unlock prompt. (boot() re-affirms this after deps load; idempotent.)
  { const w0 = loadWallet(); if (w0 && w0.enc) { state.locked = true; showUnlock(); } }

  // auto-bond preference (persisted %); reflect it into the Stake-tab control + the status note
  try {
    // No saved preference at all -> the protocol default (AUTO_BOND_DEFAULT_PCT; auto-bond on out of the box). A stored value
    // (including "0" for explicit off) is honoured verbatim.
    const raw = localStorage.getItem(LS_AUTOBOND);
    const saved = raw === null ? AUTO_BOND_DEFAULT_PCT : (parseInt(raw, 10) || 0);
    const p = setAutoBondPct(saved);
    if ($("autoBondPct")) $("autoBondPct").value = String(p);
    // the placeholders in interface.html are only first paint; the default they show is the protocol's
    for (const id of ["autoBondPct", "autoBondPctMine"]) if ($(id)) $(id).placeholder = String(AUTO_BOND_DEFAULT_PCT);
  } catch (e) {}

  try {
    await loadDeps();
  } catch (e) {
    show("booting", false);
    show("bootError", true);
    $("bootErrorMsg").textContent = "Could not load crypto (local vendor bundle + CDN both failed): " + (e && e.message || e);
    return;
  }

  await loadQR(); // optional, vendored QR generator (Receive tab degrades gracefully if absent)

  wireEvents();

  // run the self-test automatically on boot (also logs to console)
  // not awaited: its sign round-trips run in the signing worker, and the wallet need not wait for them to appear
  runSelfTest().then((ok) => { if (!ok) log("err", "Self-test: MISMATCH — see Self-test card"); })   // a passing self-test is not an event worth a log line
    .catch((e) => log("err", "Self-test crashed: " + e.message));

  // load existing wallet or onboard
  const w = loadWallet();
  let resumedMining = false;
  if (w && w.enc) {
    state.locked = true;
    showUnlock();                     // encrypted at rest — require the password before anything
  } else if (w && w.address) {
    state.wallet = w;
    if (!BGSVC) showWalletUI();   // the hidden signer service renders no dashboard
    log("info", i18("log.walletLoadedDevice", "Loaded wallet from this device: {a}", {a: w.address}));
    // AUTO-RESUME across a browser refresh: the in-memory mining flag is lost on reload, but the intent is
    // persisted, so we resume without a re-click. This won't double anything — the node dedups heartbeats
    // one-per-(address,epoch) and won't re-register an already-registered (lease-valid) identity. NEVER in the
    // hidden signer service — that would spin up a duplicate miner in an invisible iframe.
    if (!BGSVC && localStorage.getItem(LS_MINING) === "1") {
      log("info", i18("log.resuming", "Resuming collecting after refresh (no re-click needed)…"));
      startMining();
      resumedMining = true;
    }
  } else if (!BGSVC) {
    // NO PRIVATE-KEY CEREMONY FOR A NEWCOMER (operator 2026-09-13): "just generate a wallet by default and
    // show them the landing page with the 'start mining' button". A first visit used to land on a
    // Generate/Import choice, then a save screen — phrase, raw key, download, an acknowledgement toggle,
    // Continue — before anything worked. Now the wallet exists the moment the page does, and the first
    // thing a person sees is Start mining. Everything the old screen offered is still one disclosure
    // away (Wallet -> Reveal / export), Import is still reachable from Settings and the lock screen, and
    // the key never leaves this browser — nothing about custody changed, only the order of the doors.
    // The hidden signer service creates nothing: an iframe must never mint an identity of its own.
    const fresh = newKeypair(mainDefaultAlg());
    state.wallet = fresh;
    persistWallet(fresh);
    try { localStorage.setItem(LS_AUTO_WALLET, "1"); } catch (e) {}
    showWalletUI();
    log("info", i18("log.walletAuto", "A new wallet was created for you on this device: {a}", { a: fresh.address }));
    refreshDashboard().catch(() => {});
  } else {
    enterOnboarding();
  }

  // BACKGROUND-SIGN SERVICE: a game loaded this wallet in a hidden iframe as its persistent signer. Install the
  // postMessage sign handler, announce readiness (the ~1s boot is paid once), and SKIP everything else —
  // no pay/claim deep links, no dashboard poll, no net tag. Just be a signer.
  installBgSignListener();
  if (BGSVC) { try { window.parent.postMessage({ nadoBgReady: 1 }, "*"); } catch (e) {} return; }

  // payment-request deep link (#pay?to=…&amount=…): prefill a Send if a wallet exists, else stash it
  // and resume after onboarding. Never auto-submits — the user still reviews + confirms.
  try { consumePayRequest(); } catch (e) { log("err", "Pay-link error: " + e.message); }
  try { consumeClaimRequest(); } catch (e) { log("err", "Claim-link error: " + e.message); }
  try { consumeInviteRequest() || renderInviteBanner(); } catch (e) { log("err", "Invite-link error: " + e.message); }
  // An invite link opened in a tab that already shows the wallet changes only the #fragment — no reload, no boot.
  window.addEventListener("hashchange", () => { try { consumeInviteRequest(); } catch (e) {} });

  // initial connectivity + dashboard (startMining already kicks a poll when we auto-resumed)
  if (!resumedMining) pollOnce().catch(() => setConn(false));
  // keep the tip + dashboard LIVE for an idle (non-mining) wallet too: without the loop the single
  // boot-time poll froze the header until a manual page refresh (startPollLoop() is idempotent).
  if (!state.pollTimer) startPollLoop();
  initNetTag().catch(() => {});
}

// A persistent signer: handle exec-sign requests delivered by postMessage from our own game subdomains
// (the reusable hidden iframe), reusing the same decision + sign path as the URL/redirect flow. Each request
// posts its result (or {needui}) back to the game via resumePendingExecSign's bg `back`.
let _bgSignListening = false;
function installBgSignListener() {
  if (_bgSignListening) return; _bgSignListening = true;
  window.addEventListener("message", (e) => {
    const d = e.data;
    if (!d || d.nadoExecSignReq !== 1) return;
    const trusted = originAllowed(e.origin) || localStorage.getItem("nado_skip_origin_check") === "1";
    if (!trusted) { try { e.source && e.source.postMessage({ nadoExecSign: 1, needui: 1, reason: "untrusted" }, e.origin); } catch (err) {} return; }
    // The answer goes back to the SENDER, whatever `ret` it names: taking d.ret let an untrusted sender (with "trust
    // any site" on) name a trusted game and inherit its autosign (audit 2026-09-25).
    pendingExecSign = { payload: d.payload, ret: e.origin + "/", app: d.app || "a game", bg: true, caller: e.origin };
    resumePendingExecSign();
  });
}

/* Network tag (header, upper right): which chain this wallet signs for. The relay's /status is the source of
 * truth — the wallet ADOPTS its chain_id at boot, so chain upgrades resolve automatically (no more
 * "betanet-N ≠ betanet-M" limbo after a reroll). The fallback literal only covers the pre-fetch window;
 * a failed fetch keeps the fallback and the next signed tx surfaces any real problem via the node's own
 * "Wrong or missing chain id" rejection. */
// Re-adopt the relay's AUTHORITATIVE network identity (chain_id + finality window) from /status.
// The wallet adopts these once at boot, but a chain reroll while a tab stays open (a phone mining for
// hours) would leave a LONG-LIVED / BACKGROUND signer — auto-bond, epoch duty — signing with the stale
// boot-time chain_id, which the node then rejects ("Wrong or missing chain id"), silently forfeiting the
// bonded lane. Automated signers call this immediately before building so the tx binds to the chain the
// relay is actually on right now (and the duty reveal window uses the live finality_depth). Best-effort:
// a fetch blip keeps the current values, and the next signed tx surfaces any real mismatch via the node's
// own rejection. Returns the (possibly updated) CHAIN_ID. Non-consensus: it only re-reads identity, never
// touches the canonical/crypto encoders the self-test vectors pin.
async function refreshNetIdentity() {
  try {
    const st = (await rpcJSON("/status")).data;
    noteRelayExecPort(relayBase(), st);             // where this relay's exec node answers (execBase)
    if (st && typeof st.chain_id === "string" && st.chain_id) {
      if (!relayOnPageChain(st.chain_id)) return CHAIN_ID;   // a rerolled chain: this page's rules are not its rules
      CHAIN_ID = st.chain_id;                       // == PAGE_CHAIN (relayOnPageChain)
      netAdopted = true;
      try { localStorage.setItem(LS_CHAIN_ID, CHAIN_ID); } catch (e) {}   // next boot shows THIS, not a literal
      const el = $("netTag"); if (el) el.textContent = CHAIN_ID;
    }
    // ADOPT THE CONSENSUS CONSTANTS TOO. These are hardcoded above with a "MUST match protocol.py"
    // comment and drifted anyway (FINALITY_DEPTH sat at 12 against the node's 45, putting the RANDAO
    // reveal window 33 blocks late so a browser-signed reveal was rejected). Taking them from the relay
    // makes the pair self-healing instead of relying on someone remembering to edit two files.
    if (st && Number.isInteger(st.finality_depth) && st.finality_depth > 0) FINALITY_DEPTH = st.finality_depth;
    if (st && Number.isInteger(st.posw_lease_epochs) && st.posw_lease_epochs > 0) POSW_LEASE_EPOCHS = st.posw_lease_epochs;
    if (st && st.lease_epochs_by_class && typeof st.lease_epochs_by_class === "object") LEASE_BY_CLASS = st.lease_epochs_by_class;
    if (st && Number.isInteger(st.fidelity_min_gap_epochs) && st.fidelity_min_gap_epochs > 0) FIDELITY_MIN_GAP_EPOCHS = st.fidelity_min_gap_epochs;
  } catch (e) {}
  return CHAIN_ID;
}

async function initNetTag() {
  const el = $("netTag");
  if (el) {
    // Show what this browser has actually seen (the last adopted chain), or nothing at all — never the
    // compile-time literal, which is exactly the thing that goes stale across rerolls.
    el.textContent = CHAIN_ID_SAVED ? CHAIN_ID : "…";
    el.title = i18("net.tagTip", "The network this wallet signs for.");
  }
  renderRelayTag();
  // Lease truth, in plain words, next to the countdown (Discord 2026-08-31: people saved seed phrases expecting
  // hundreds of addresses to "mine forever"): the wallet renews ONLY while this tab is open.
  // One short visible line; the full wording moves into the ⓘ tooltip of the lease label (2026-09-08 UX pass).
  if ($("leaseWarn")) {
    $("leaseWarn").textContent = i18("lease.short", "Renews only while this wallet is open and unlocked.");
    const full = i18("lease.warn",
      "Collecting stays eligible until the lease expires. Reopen and unlock this wallet before then — it renews only while it is open and unlocked (a phone may suspend a background tab); a saved seed phrase does not renew itself.");
    const h = document.querySelector('#leaseWrap .hint'); if (h) h.title = (h.title || "") + "\n\n" + full;
  }
  await refreshNetIdentity();
  if (!netAdopted) netIdentityRetryLoop();      // detached: boot must not wait on a relay that is down
  else refreshRelayPool(true).catch(() => {});
}

// A fresh browser whose first /status lost a race with a busy relay used to keep the fallback for the whole
// session (only a reload fixed it). Retry with backoff until a relay has actually answered; pollOnce keeps
// nudging too, so this is belt and braces for the pre-mining boot window. One loop at a time.
let _netRetryRunning = false;
async function netIdentityRetryLoop() {
  if (_netRetryRunning) return;
  _netRetryRunning = true;
  try {
    let delay = 3000;
    while (!netAdopted) {
      await new Promise((r) => setTimeout(r, delay));
      await refreshNetIdentity();
      delay = Math.min(60000, delay * 2);
    }
    refreshRelayPool(true).catch(() => {});
  } finally { _netRetryRunning = false; }
}

boot();


// Upgrade every <select> once the page exists, and again whenever a render fills one in: the picker is
// idempotent (it marks what it has done), so this is cheap and keeps dynamically built lists searchable.
if (typeof document !== "undefined") autoEnhanceSelects();
