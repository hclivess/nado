//! Building and signing NADO transactions, from the client side.
//!
//! THIS FILE MUST AGREE WITH THE CHAIN BYTE FOR BYTE OR NOTHING IT PRODUCES IS ACCEPTED. Two encodings
//! carry that weight and both are pinned by tests/txvectors.rs against vectors the Python node itself
//! generated:
//!
//!   canonical_bytes  `json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=True)`
//!                    — sorted keys, no whitespace, ASCII-escaped.
//!   txid             blake2b-256, hex, over the canonical encoding of the body with `public_key`
//!                    REMOVED. The key is a recoverable authentication witness, not identity, so a
//!                    later transaction may omit it and hash the same.
//!
//! The signature is ML-DSA-44 in FIPS 204 *internal* mode (no context string), over the 32 RAW bytes
//! of the txid — not over its hex. It is hedged, so it is deliberately not byte-reproducible; the
//! chain checks `verify() == true`, never signature equality, which is why using the same `ml-dsa`
//! crate as the node's own backend is what matters rather than matching bytes.

use blake2::digest::{Update, VariableOutput};
use blake2::Blake2bVar;
use ml_dsa::{B32, Keypair, MlDsa44, SigningKey};
use serde_json::{Map, Value};

/// The chain's canonical encoding. serde_json emits compact separators already; the sorting is ours,
/// and it has to be recursive because a transaction's `data` is itself an object.
pub fn canonical_bytes(v: &Value) -> Vec<u8> {
    let mut out = Vec::new();
    write_canonical(v, &mut out);
    out
}

fn write_canonical(v: &Value, out: &mut Vec<u8>) {
    match v {
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            out.push(b'{');
            for (i, k) in keys.iter().enumerate() {
                if i > 0 {
                    out.push(b',');
                }
                write_string(k, out);
                out.push(b':');
                write_canonical(&map[*k], out);
            }
            out.push(b'}');
        }
        Value::Array(items) => {
            out.push(b'[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(b',');
                }
                write_canonical(item, out);
            }
            out.push(b']');
        }
        Value::String(s) => write_string(s, out),
        Value::Null => out.extend_from_slice(b"null"),
        Value::Bool(b) => out.extend_from_slice(if *b { b"true" } else { b"false" }),
        Value::Number(n) => out.extend_from_slice(n.to_string().as_bytes()),
    }
}

/// Python's `json.dumps(..., ensure_ascii=True)` escaping. Everything this client sends is hex, an
/// address, or a small integer, so the non-ASCII path is never exercised in practice — it is written
/// out anyway because "never exercised in practice" is how encodings diverge silently.
fn write_string(s: &str, out: &mut Vec<u8>) {
    out.push(b'"');
    for c in s.chars() {
        match c {
            '"' => out.extend_from_slice(b"\\\""),
            '\\' => out.extend_from_slice(b"\\\\"),
            '\n' => out.extend_from_slice(b"\\n"),
            '\r' => out.extend_from_slice(b"\\r"),
            '\t' => out.extend_from_slice(b"\\t"),
            c if (c as u32) < 0x20 => {
                out.extend_from_slice(format!("\\u{:04x}", c as u32).as_bytes())
            }
            c if (c as u32) < 0x7f => out.push(c as u8),
            c => {
                // ensure_ascii escapes astral characters as a surrogate pair, exactly like Python.
                let cp = c as u32;
                if cp > 0xFFFF {
                    let v = cp - 0x10000;
                    out.extend_from_slice(
                        format!("\\u{:04x}\\u{:04x}", 0xD800 + (v >> 10), 0xDC00 + (v & 0x3FF))
                            .as_bytes(),
                    );
                } else {
                    out.extend_from_slice(format!("\\u{:04x}", cp).as_bytes());
                }
            }
        }
    }
    out.push(b'"');
}

/// The 32 bytes a chip certifies for a `register`: blake2b-256 of [chain id, sender, anchor block hash, landing
/// height], as ops/transaction_ops.register_device_challenge computes them. COMPUTED HERE, never taken from a relay:
/// these bytes are the only thing that names WHICH address the chip vouches for, and an `ek` binding is for life.
pub fn register_challenge(chain_id: &str, sender: &str, anchor: &str, max_block: i64) -> Vec<u8> {
    let v = Value::Array(vec![chain_id.into(), sender.into(), anchor.into(), max_block.into()]);
    unhex(&blake2b_hex(&canonical_bytes(&v), 32)).expect("our own hex")
}

pub fn blake2b_hex(data: &[u8], size: usize) -> String {
    let mut h = Blake2bVar::new(size).expect("blake2b size");
    h.update(data);
    let mut buf = vec![0u8; size];
    h.finalize_variable(&mut buf).expect("blake2b finalize");
    hex(&buf)
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

pub fn unhex(s: &str) -> Result<Vec<u8>, String> {
    if s.len() % 2 != 0 {
        return Err("odd-length hex".into());
    }
    // HEX DIGITS ONLY, CHECKED BEFORE ANY SLICE. The text is a relay's, and a multi-byte character put a two-byte slice
    // inside it — a panic, not an error — while from_str_radix alone also took "+f" as a byte. INVARIANT: unhex
    // returns Err for anything that is not an even run of [0-9a-fA-F], and never panics.
    if !s.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("not hex".into());
    }
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).map_err(|e| e.to_string()))
        .collect()
}

/// The transaction identity: blake2b-256 over the canonical body with `public_key` excluded.
pub fn create_txid(tx: &Map<String, Value>) -> String {
    let mut body = tx.clone();
    body.remove("public_key");
    blake2b_hex(&canonical_bytes(&Value::Object(body)), 32)
}

/// ADDRESS_PREFIX + the first ADDRESS_BODY hex chars of the public key + a 4-hex checksum.
///
/// THE CHECKSUM IS BLAKE2B WITH AN OUTPUT LENGTH OF 2 BYTES — not the first two bytes of a 32-byte
/// digest. blake2b keys its output length into the IV, so those are different values, and slicing a
/// long hash yields a checksum that rejects every valid address. And the input is the CANONICAL
/// encoding of the body string, quotes included, because that is what the node hashes.
pub fn make_address(public_key: &str) -> String { make_address_alg(public_key, "mldsa44") }

/// The address of a key of scheme `alg`: ML-DSA-44's exactly as before; any other scheme's body commits to the scheme,
/// ["nado-address-v2", alg, key] (ops/address_ops.address_body_v2) — the same bytes as another scheme's key name
/// another account. Before 2026-12-14 this crate derived every key as ML-DSA-44, so a node key of another scheme
/// silently enrolled a different address (CLAUDE.md rule 12; tests/test_tpm_client_tx.py runs every scheme).
pub fn make_address_alg(public_key: &str, alg: &str) -> String {
    // FORMAT 2 (gen 28, protocol.ADDRESS_FORMAT): the body is blake2b over the canonical ["nado-address-v2", <lowercase
    // key hex>], 21 bytes — the WHOLE key, because format 1's first 21 bytes are the key's rho, which a forger chooses.
    // The format is the CHAIN'S, learned from the relay's /status (set_address_format) before any key is derived.
    // A key of another scheme exists only on a format-2 chain (SIG_SCHEME_KEYS_HEIGHT came after gen 28), so its address
    // is format 2 whatever has been learned so far.
    let v2 = alg != "mldsa44" || ADDRESS_FORMAT.load(Ordering::Relaxed) >= 2;
    let body: String = if v2 {
        let mut parts = vec![Value::String("nado-address-v2".into())];
        if alg != "mldsa44" { parts.push(Value::String(alg.into())); }
        parts.push(Value::String(public_key.to_ascii_lowercase()));
        blake2b_hex(&canonical_bytes(&Value::Array(parts)), 21)
    } else {
        public_key.chars().take(42).collect()
    };
    // format 2 carries a 4-byte checksum (a 50-char address), so a format-1 address is rejected by shape everywhere
    let checksum = blake2b_hex(&canonical_bytes(&Value::String(body.clone())), if v2 { 4 } else { 2 });
    format!("{body}{checksum}")
}

/// Whether `a` is a well-formed address, checksum included (the node's ops/address_ops rule): 42 hex of body and a
/// 4-byte (format 2) or 2-byte (format 1) blake2b checksum over the body's canonical encoding. Either format is taken,
/// so the answer does not depend on whether a relay has answered yet; the chain refuses the wrong one by shape. An
/// address typed on the command line is the one a chip's certify names for life, so it is checked before anything
/// else runs (2026-12-18 app review: --vouch took any string).
pub fn address_ok(a: &str) -> bool {
    let n = match a.len() { 50 => 4, 46 => 2, _ => return false };
    if !a.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
        return false;
    }
    let (body, sum) = a.split_at(42);
    blake2b_hex(&canonical_bytes(&Value::String(body.to_string())), n) == sum
}

use std::sync::atomic::{AtomicU8, Ordering};
static ADDRESS_FORMAT: AtomicU8 = AtomicU8::new(1);

/// The chain's address format, as its relay reports it in /status (`address_format`; a relay that predates the field
/// is format 1). Only 1 and 2 exist; anything else is ignored.
pub fn set_address_format(v: &Value) {
    if let Some(f) = v.get("address_format").and_then(|x| x.as_u64()) {
        if f == 1 || f == 2 {
            ADDRESS_FORMAT.store(f as u8, Ordering::Relaxed);
        }
    }
}

/// The signature schemes a key may be (protocol.py SIG_SCHEMES_OFFERED), and the one a NEW key is made in — the scheme
/// new wallets use (CLAUDE.md rule 12). A key already stored keeps its scheme.
pub const SCHEMES: [&str; 5] = ["mldsa44", "mldsa65", "mldsa87", "slhdsa128s", "slhdsa128f"];
pub const NEW_SCHEME: &str = "slhdsa128f";
fn pqsig_id(alg: &str) -> Option<u32> {
    match alg {
        "mldsa65" => Some(nado_pqsig::ALG_MLDSA65), "mldsa87" => Some(nado_pqsig::ALG_MLDSA87),
        "slhdsa128s" => Some(nado_pqsig::ALG_SLHDSA128S), "slhdsa128f" => Some(nado_pqsig::ALG_SLHDSA128F), _ => None,
    }
}

pub struct Keys {
    pub seed: [u8; 32],
    pub address: String,
    pub public_key: String,
    /// "mldsa44" or another offered scheme; a transaction of any other names it in its body (`alg`)
    pub alg: String,
    sk: Vec<u8>,
}

impl Keys {
    /// A key of scheme `alg` (absent, empty or "mldsa44" = ML-DSA-44). ML-DSA-44 through this crate's own signer below;
    /// the others through the node's own native/pqsig — the same keygen from the same 32-byte seed, so a seed is one
    /// key everywhere (renew_key_vectors.json and tests/test_tpm_client_tx.py check it against the node).
    pub fn from_seed_alg(seed_hex: &str, alg: Option<&str>) -> Result<Self, String> {
        let alg = alg.filter(|a| !a.is_empty()).unwrap_or("mldsa44");
        if alg == "mldsa44" { return Self::from_seed_hex(seed_hex); }
        let id = pqsig_id(alg).ok_or_else(|| format!("unknown signature scheme {alg}"))?;
        let seed = unhex(seed_hex)?;
        let s: [u8; 32] = seed.as_slice().try_into().map_err(|_| format!("a seed must be exactly 32 bytes, got {}", seed.len()))?;
        let (pk, sk) = nado_pqsig::keygen(id, &s).ok_or("keygen")?;
        let public_key = hex(&pk);
        Ok(Keys { seed: s, address: make_address_alg(&public_key, alg), public_key, alg: alg.into(), sk })
    }

    /// The 32-byte seed alone IS the identity: the node stores nothing else and re-derives the
    /// keypair on every use, so a client that holds the seed can sign exactly what the owner can.
    pub fn from_seed_hex(seed_hex: &str) -> Result<Self, String> {
        let seed = unhex(seed_hex)?;
        if seed.len() != 32 {
            return Err(format!("ML-DSA seed must be exactly 32 bytes, got {}", seed.len()));
        }
        let mut s = [0u8; 32];
        s.copy_from_slice(&seed);
        let b = B32::try_from(&s[..]).map_err(|_| "seed")?;
        let sk = SigningKey::<MlDsa44>::from_seed(&b);
        let public_key = hex(sk.verifying_key().encode().as_slice());
        Ok(Keys { seed: s, address: make_address(&public_key), public_key, alg: "mldsa44".into(), sk: vec![] })
    }

    /// Sign the RAW txid bytes, FIPS 204 / 205 internal mode, hedged. Not byte-reproducible by design.
    pub fn sign_txid(&self, txid: &str) -> Result<String, String> {
        let msg = unhex(txid)?;
        if let Some(id) = pqsig_id(&self.alg) {
            let mut rnd = [0u8; 32];
            crate::rand_bytes(&mut rnd);
            return nado_pqsig::sign(id, &self.sk, &msg, &rnd).map(|s| hex(&s)).ok_or_else(|| "sign".into());
        }
        let b = B32::try_from(&self.seed[..]).map_err(|_| "seed")?;
        let sk = SigningKey::<MlDsa44>::from_seed(&b);
        let mut rnd = [0u8; 32];
        crate::rand_bytes(&mut rnd);
        let r = B32::try_from(&rnd[..]).map_err(|_| "rnd")?;
        // sign_internal takes message PARTS that get concatenated; one part == the whole message,
        // matching the node's own backend and dilithium-py's single-message _sign_internal.
        // sign_internal lives on the EXPANDED key, which is the same path the node's own backend
        // takes (native/mldsa44) — deliberately, so the client and the verifier are one implementation.
        #[allow(deprecated)]
        let esk = sk.expanded_key();
        let sig = esk.sign_internal(&[&msg], &r);
        Ok(hex(sig.encode().as_slice()))
    }
}


/// Read a transaction vector on stdin, print the txid and a signature over it.
///
/// THE POINT OF THIS COMMAND is that the chain, not this crate, gets to say whether the encoding is
/// right. tests/test_tpm_client_tx.py generates a transaction with the node's own code, runs it
/// through here, and asserts that the txid matches and that the node's verify() accepts the
/// signature. An encoding divergence would otherwise surface as transactions the relay silently
/// rejects, which looks like a network fault.
pub fn selftest() -> Result<(), String> {
    use std::io::Read;
    let mut input = String::new();
    std::io::stdin().read_to_string(&mut input).map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&input).map_err(|e| format!("stdin is not JSON: {e}"))?;
    let obj = v.as_object().ok_or("vector must be an object")?;
    let tx = obj.get("tx").and_then(|x| x.as_object()).ok_or("vector needs `tx`")?;
    // `seed` (+ optional `alg`), or `keys` — exactly what --keys takes (a keyfile path, `<hex>` or `<alg>:<hex>`), read
    // by the SAME read_keys the enrolment uses, so the test pins how a real keyfile of each scheme is understood.
    let keys = match obj.get("keys").and_then(|x| x.as_str()) {
        Some(k) => crate::enrol::read_keys(k)?,
        None => Keys::from_seed_alg(obj.get("seed").and_then(|x| x.as_str()).ok_or("vector needs `seed` or `keys`")?,
                                    obj.get("alg").and_then(|x| x.as_str()))?,
    };
    let mut tx = tx.clone();
    if keys.alg != "mldsa44" { tx.insert("alg".into(), Value::String(keys.alg.clone())); }
    let tx = &tx;
    let txid = create_txid(tx);
    let sig = keys.sign_txid(&txid)?;
    let canonical = {
        let mut body = tx.clone();
        body.remove("public_key");
        String::from_utf8_lossy(&canonical_bytes(&Value::Object(body))).into_owned()
    };
    let out = serde_json::json!({
        "txid": txid,
        "public_key": keys.public_key,
        "address": keys.address,
        "signature": sig,
        "canonical": canonical,
    });
    println!("{}", out);
    Ok(())
}


/// sha256, for identifying a certificate. Named so it is not mistaken for the chain's blake2b hashing.
pub fn blake2b_free_sha256(data: &[u8]) -> String {
    hex(&crate::sha::sha256(data))
}

#[cfg(test)]
mod address_tests {
    use super::*;

    #[test]
    fn unhex_refuses_what_is_not_hex_and_never_panics() {
        assert_eq!(unhex("0aFf").unwrap(), vec![0x0a, 0xff]);
        for bad in ["\u{e9}a", "a\u{e9}", "+f", "0x", "zz", "abc"] {
            assert!(unhex(bad).is_err(), "{bad:?}");
        }
    }

    /// A live answer of the node's /register_challenge (2026-12-16): the helper computes the same 32 bytes itself, so it
    /// never has to certify what a relay hands it.
    #[test]
    fn the_register_challenge_is_the_chains_own() {
        let c = register_challenge("betanet-10", "45fe74bcf9c7a0e40edae45e2f3f083ee43716c9f74e3d1170",
            "48613ca4778c8759a51fadec0ee18c66e44c7d2a4f8ce54cdad1f4337ecafca1", 711690);
        assert_eq!(hex(&c), "25f60326c0a4e2feb19dea98bfbaa379a59d97dc634ae1777d7c29ea86da1596");
        assert_ne!(c, register_challenge("betanet-10", "another", "48613ca4778c8759a51fadec0ee18c66e44c7d2a4f8ce54cdad1f4337ecafca1", 711690));
    }

    // Vectors from the node (ops/address_ops.py) for the key "AB" x 1312. Format 1 slices the key as given; format 2
    // hashes the LOWERCASED whole key — so the helper and the node derive the same address in both formats.
    const PK: &str = "AB";
    #[test]
    fn address_matches_the_node_in_both_formats() {
        let pk = PK.repeat(1312);
        ADDRESS_FORMAT.store(1, Ordering::Relaxed);
        assert_eq!(make_address(&pk), "ABABABABABABABABABABABABABABABABABABABABABf406");
        ADDRESS_FORMAT.store(2, Ordering::Relaxed);
        assert_eq!(make_address(&pk), "15229657b46158e93d7412385f721a4a145b9f14d1f610f218");
        set_address_format(&serde_json::json!({"address_format": 7}));      // not a format: ignored
        assert_eq!(make_address(&pk), "15229657b46158e93d7412385f721a4a145b9f14d1f610f218");
        set_address_format(&serde_json::json!({"address_format": 1}));
        assert_eq!(make_address(&pk), "ABABABABABABABABABABABABABABABABABABABABABf406");
    }
}
