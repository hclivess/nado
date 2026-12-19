//! Device attestation verifier — doc/device-attestation.md.
//!
//! verify(attestationObject, clientDataJSON, expected_challenge, pinned_roots_der, rp_ids, now_unix)
//!   -> JSON {"ok", "fmt", "aaguid", "cred_id", "reason", "chain", "security_level", "root_sha256", "tpm_manufacturer"}
//! Deterministic: same bytes + same roots + same time -> same answer on every node. No network, no clock other
//! than the caller's (the block timestamp), no revocation fetch.
//!
//! Layout: `chain` (certificate chain + signatures), `authdata` (authenticator data + COSE keys), `tpm`
//! (TPM 2.0 structures), `formats::*` (one module per accepted statement format), and this file: the
//! attestation-object parse, the checks every format shares, the dispatch, and the C ABI.

mod authdata;
mod chain;
mod ek;
mod formats;
mod tpm;

use authdata::parse_auth_data;
use base64::Engine;
use chain::verify_chain_opts;
use ciborium::value::Value;
use formats::{cbor_bytes, cbor_get};
use sha2::{Digest, Sha256};
use std::os::raw::c_char;
use x509_parser::prelude::*;

/// The JSON verdict of `f`, or a REFUSAL if anything under it panics. The bytes these entry points parse come from the
/// network (x509-parser, der-parser, ciborium on a submitted statement), and a panic crossing the C ABI aborts the
/// whole node: one malformed statement would be a remote kill (2026-12-18 audit, F1).
// INVARIANT: a panic is a deterministic REFUSAL of the input, never -1. -1 raises AttestKernelUnavailable in
// ops/attest_native.py, which is "this machine has no kernel", not a verdict; every node that panics on the same bytes
// must refuse them the same way (tests/test_the_attest_kernel_refuses_rather_than_aborts_on_a_panic.py).
fn guarded(f: impl FnOnce() -> Vec<u8>) -> Vec<u8> {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(f))
        .unwrap_or_else(|_| b"{\"ok\":false,\"reason\":\"the attestation kernel could not parse this input\"}".to_vec())
}

#[cfg(test)]
mod guarded_tests {
    #[test]
    fn a_panic_under_an_entry_point_is_a_refusal_not_an_abort() {
        let js = super::guarded(|| panic!("a parser panicked"));
        let v: serde_json::Value = serde_json::from_slice(&js).unwrap();
        assert_eq!(v["ok"], false);
        assert_eq!(super::guarded(|| b"{\"ok\":true}".to_vec()), b"{\"ok\":true}".to_vec());
    }

    // re-audit F7: a (len || DER) blob that does not parse exactly is refused whole, never verified as its prefix
    #[test]
    fn a_truncated_roots_or_chain_blob_is_refused_not_read_as_its_prefix() {
        let call = |chain: &[u8], roots: &[u8]| -> serde_json::Value {
            let mut out = vec![0u8; 4096];
            let n = super::nado_ek_verify(chain.as_ptr(), chain.len(), roots.as_ptr(), roots.len(), 0, out.as_mut_ptr(), out.len());
            serde_json::from_slice(&out[..n as usize]).unwrap()
        };
        let entry = |d: &[u8]| -> Vec<u8> { let mut v = (d.len() as u32).to_be_bytes().to_vec(); v.extend_from_slice(d); v };
        let good = entry(b"\x30\x00");
        let mut cut = good.clone(); cut.extend_from_slice(&entry(b"\x30\x03abc")[..5]);   // a second entry cut short
        let stub = [0u8, 0, 0];                                                          // a length header cut short
        for (c, r) in [(&good[..], &cut[..]), (&cut[..], &good[..]), (&good[..], &stub[..])] {
            let v = call(c, r);
            assert_eq!(v["ok"], false);
            assert_eq!(v["reason"], "malformed (len || DER) blob");
        }
        // a well-formed blob still reaches the verifier (refused there, for its own reason)
        assert_ne!(call(&good, &good)["reason"], "malformed (len || DER) blob");
    }
}

#[derive(serde::Serialize, Default)]
pub struct Out {
    pub ok: bool,
    pub fmt: String,
    pub aaguid: String,
    pub cred_id: String,
    pub reason: String,
    pub chain: Vec<String>,
    pub security_level: i64,
    pub root_sha256: String,
    pub tpm_manufacturer: String,
    /// the credential's COSE public key (hex) from authenticator data — what a later signature renewal verifies against
    pub cred_pub: String,
}

pub fn fail(mut o: Out, why: &str) -> Out {
    o.ok = false;
    o.reason = why.to_string();
    o
}

pub fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn verify_inner(att: &[u8], cdj: &[u8], challenge: &[u8], roots: &[Vec<u8>], rp_ids: &[String], now: i64, strict: bool) -> Out {
    let mut out = Out::default();
    let v: Value = match ciborium::de::from_reader(att) {
        Ok(v) => v,
        Err(e) => return fail(out, &format!("cbor: {e}")),
    };
    let m = match v {
        Value::Map(m) => m,
        _ => return fail(out, "attestationObject is not a map"),
    };
    let fmt = match cbor_get(&m, "fmt") {
        Some(Value::Text(t)) => t.clone(),
        _ => return fail(out, "no fmt"),
    };
    out.fmt = fmt.clone();
    // HARDWARE WALLETS (trezor / ledger): no WebAuthn authenticator data, no rp id — the statement is the vendor's
    // own genuineness protocol carried in attStmt, bound to OUR challenge; clientData.type is "nado.hw".
    if fmt == "trezor" || fmt == "ledger" {
        let st = match cbor_get(&m, "attStmt") {
            Some(Value::Map(s)) => s.clone(),
            _ => return fail(out, "no attStmt"),
        };
        let cd: serde_json::Value = match serde_json::from_slice(cdj) {
            Ok(v) => v,
            Err(_) => return fail(out, "clientDataJSON is not JSON"),
        };
        if cd.get("type").and_then(|t| t.as_str()) != Some("nado.hw") {
            return fail(out, "clientData.type is not nado.hw");
        }
        let chal_b64 = cd.get("challenge").and_then(|c| c.as_str()).unwrap_or("");
        let chal = match base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(chal_b64) {
            Ok(c) => c,
            Err(_) => return fail(out, "challenge is not base64url"),
        };
        if chal != challenge {
            return fail(out, "challenge mismatch");
        }
        let res = match fmt.as_str() {
            "trezor" => formats::trezor::verify(&st, challenge, roots, now, &mut out),
            _ => formats::ledger::verify(&st, challenge, roots, &mut out),
        };
        if let Err(why) = res {
            return fail(out, &why);
        }
        out.ok = true;
        out.reason = "ok".into();
        return out;
    }
    let ad = match cbor_bytes(&m, "authData") {
        Some(b) => b,
        None => return fail(out, "no authData"),
    };
    let st = match cbor_get(&m, "attStmt") {
        Some(Value::Map(s)) => s.clone(),
        _ => return fail(out, "no attStmt"),
    };
    let a = match parse_auth_data(&ad) {
        Ok(a) => a,
        Err(e) => return fail(out, e),
    };
    out.aaguid = hex(&a.aaguid);
    out.cred_id = hex(&a.cred_id);
    out.cred_pub = hex(&a.cred_pubkey_cose);
    if a.flags & 0x01 == 0 {
        return fail(out, "user not present");
    }
    if !rp_ids.iter().any(|r| Sha256::digest(r.as_bytes()).as_slice() == a.rp_id_hash.as_slice()) {
        return fail(out, "rpIdHash does not match an accepted rp id");
    }
    // client data: type + challenge
    let cd: serde_json::Value = match serde_json::from_slice(cdj) {
        Ok(v) => v,
        Err(_) => return fail(out, "clientDataJSON is not JSON"),
    };
    if cd.get("type").and_then(|t| t.as_str()) != Some("webauthn.create") {
        return fail(out, "clientData.type is not webauthn.create");
    }
    let chal_b64 = cd.get("challenge").and_then(|c| c.as_str()).unwrap_or("");
    let chal = match base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(chal_b64) {
        Ok(c) => c,
        Err(_) => return fail(out, "challenge is not base64url"),
    };
    if chal != challenge {
        return fail(out, "challenge mismatch");
    }
    let cdj_hash: [u8; 32] = Sha256::digest(cdj).into();
    // certificate chain to a pinned root (every format we accept carries one; self-attestation has none)
    let x5c: Vec<Vec<u8>> = match cbor_get(&st, "x5c") {
        Some(Value::Array(items)) => items.iter().filter_map(|i| if let Value::Bytes(b) = i { Some(b.clone()) } else { None }).collect(),
        _ => return fail(out, "attStmt has no x5c"),
    };
    if x5c.is_empty() {
        return fail(out, "x5c empty");
    }
    if let Err(e) = verify_chain_opts(&x5c, roots, now, strict, &mut out) {
        return fail(out, &e);
    }
    let (_, leaf) = match X509Certificate::from_der(&x5c[0]) {
        Ok(c) => c,
        Err(_) => return fail(out, "leaf parse"),
    };
    let ctx = formats::Ctx { st: &st, ad: &ad, cdj_hash, a: &a, leaf: &leaf };
    let res = match fmt.as_str() {
        "apple" => formats::apple::verify(&ctx, &mut out),
        "android-key" => formats::android_key::verify(&ctx, &mut out),
        "packed" => formats::packed::verify(&ctx, &mut out),
        "tpm" => formats::tpm::verify(&ctx, &mut out),
        _ => Err("unsupported attestation format".into()),
    };
    if let Err(why) = res {
        return fail(out, &why);
    }
    out.ok = true;
    out.reason = "ok".into();
    out
}

/// C ABI. roots: concatenation of (u32 big-endian length || DER) entries. rp_ids: NUL-separated UTF-8.
/// Writes JSON into out (up to out_cap bytes) and returns its length, or -1 on a caller error.
#[no_mangle]
pub extern "C" fn nado_attest_verify(
    att: *const u8, att_len: usize, cdj: *const u8, cdj_len: usize, chal: *const u8, chal_len: usize,
    roots: *const u8, roots_len: usize, rp_ids: *const c_char, now_unix: i64, out: *mut u8, out_cap: usize,
) -> i64 {
    attest_verify_c(att, att_len, cdj, cdj_len, chal, chal_len, roots, roots_len, rp_ids, now_unix, out, out_cap, false)
}

/// nado_attest_verify with the strict issuer rules (chain::verify_chain_opts; protocol.ATTEST_CHAIN_STRICT_HEIGHT). A NEW
/// SYMBOL, NOT A NEW ARGUMENT: ops/attest_native binds argtypes by name, so a Python tree and a library one commit apart
/// would otherwise call one function with the other's arguments. INVARIANT: never change an exported signature in place.
#[no_mangle]
pub extern "C" fn nado_attest_verify_strict(
    att: *const u8, att_len: usize, cdj: *const u8, cdj_len: usize, chal: *const u8, chal_len: usize,
    roots: *const u8, roots_len: usize, rp_ids: *const c_char, now_unix: i64, out: *mut u8, out_cap: usize,
) -> i64 {
    attest_verify_c(att, att_len, cdj, cdj_len, chal, chal_len, roots, roots_len, rp_ids, now_unix, out, out_cap, true)
}

#[allow(clippy::too_many_arguments)]
fn attest_verify_c(
    att: *const u8, att_len: usize, cdj: *const u8, cdj_len: usize, chal: *const u8, chal_len: usize,
    roots: *const u8, roots_len: usize, rp_ids: *const c_char, now_unix: i64, out: *mut u8, out_cap: usize, strict: bool,
) -> i64 {
    if att.is_null() || cdj.is_null() || chal.is_null() || out.is_null() {
        return -1;
    }
    let att = unsafe { std::slice::from_raw_parts(att, att_len) };
    let cdj = unsafe { std::slice::from_raw_parts(cdj, cdj_len) };
    let chal = unsafe { std::slice::from_raw_parts(chal, chal_len) };
    let roots_raw = if roots.is_null() { &[][..] } else { unsafe { std::slice::from_raw_parts(roots, roots_len) } };
    let mut root_list = Vec::new();
    let mut i = 0usize;
    while i + 4 <= roots_raw.len() {
        let n = u32::from_be_bytes([roots_raw[i], roots_raw[i + 1], roots_raw[i + 2], roots_raw[i + 3]]) as usize;
        i += 4;
        if i + n > roots_raw.len() {
            return -1;
        }
        root_list.push(roots_raw[i..i + n].to_vec());
        i += n;
    }
    let rp_str = if rp_ids.is_null() { String::new() } else { unsafe { std::ffi::CStr::from_ptr(rp_ids) }.to_string_lossy().into_owned() };
    let rp_list: Vec<String> = rp_str.split('\0').filter(|s| !s.is_empty()).map(|s| s.to_string()).collect();
    // INVARIANT (F1): the parse runs under guarded(), so a panic is a refusal, never a process abort
    let js = guarded(|| {
        let o = verify_inner(att, cdj, chal, &root_list, &rp_list, now_unix, strict);
        serde_json::to_vec(&o).unwrap_or_else(|_| b"{\"ok\":false,\"reason\":\"serialize\"}".to_vec())
    });
    let n = js.len().min(out_cap);
    unsafe { std::ptr::copy_nonoverlapping(js.as_ptr(), out, n) };
    n as i64
}

/// A WebAuthn ASSERTION by a credential the chain already holds (protocol.LEASE_ASSERT_CLASSES — the signature
/// renewal, doc/device-attestation.md §"Leases per class"). Deterministic like verify_inner: no roots, no clock.
/// Checks: rpIdHash ∈ rp_ids, user present, clientData.type "webauthn.get" with OUR challenge, and the signature
/// over authenticatorData || sha256(clientDataJSON) with the COSE key (ES256 / RS256).
fn assert_inner(cose: &[u8], ad: &[u8], cdj: &[u8], challenge: &[u8], sig: &[u8], rp_ids: &[String]) -> serde_json::Value {
    let fail = |why: &str| serde_json::json!({"ok": false, "reason": why});
    if ad.len() < 37 {
        return fail("authData too short");
    }
    let rp_id_hash = &ad[..32];
    if ad[32] & 0x01 == 0 {
        return fail("user not present");
    }
    if !rp_ids.iter().any(|r| Sha256::digest(r.as_bytes()).as_slice() == rp_id_hash) {
        return fail("rpIdHash does not match an accepted rp id");
    }
    let cd: serde_json::Value = match serde_json::from_slice(cdj) {
        Ok(v) => v,
        Err(_) => return fail("clientDataJSON is not JSON"),
    };
    if cd.get("type").and_then(|t| t.as_str()) != Some("webauthn.get") {
        return fail("clientData.type is not webauthn.get");
    }
    let chal_b64 = cd.get("challenge").and_then(|c| c.as_str()).unwrap_or("");
    match base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(chal_b64) {
        Ok(c) if c == challenge => {}
        Ok(_) => return fail("challenge mismatch"),
        Err(_) => return fail("challenge is not base64url"),
    }
    let mut msg = ad.to_vec();
    msg.extend_from_slice(&Sha256::digest(cdj));
    match authdata::verify_cose_signature(cose, &msg, sig) {
        Ok(alg) => serde_json::json!({"ok": true, "reason": "ok", "alg": alg}),
        Err(why) => fail(&why),
    }
}

/// C ABI for assert_inner. rp_ids: NUL-separated UTF-8. Writes JSON into out and returns its length, or -1.
#[no_mangle]
pub extern "C" fn nado_attest_assert(
    cose: *const u8, cose_len: usize, ad: *const u8, ad_len: usize, cdj: *const u8, cdj_len: usize,
    sig: *const u8, sig_len: usize, chal: *const u8, chal_len: usize, rp_ids: *const c_char,
    out: *mut u8, out_cap: usize,
) -> i64 {
    if cose.is_null() || ad.is_null() || cdj.is_null() || sig.is_null() || chal.is_null() || out.is_null() {
        return -1;
    }
    let cose = unsafe { std::slice::from_raw_parts(cose, cose_len) };
    let ad = unsafe { std::slice::from_raw_parts(ad, ad_len) };
    let cdj = unsafe { std::slice::from_raw_parts(cdj, cdj_len) };
    let sig = unsafe { std::slice::from_raw_parts(sig, sig_len) };
    let chal = unsafe { std::slice::from_raw_parts(chal, chal_len) };
    let rp_str = if rp_ids.is_null() { String::new() } else { unsafe { std::ffi::CStr::from_ptr(rp_ids) }.to_string_lossy().into_owned() };
    let rp_list: Vec<String> = rp_str.split('\0').filter(|s| !s.is_empty()).map(|s| s.to_string()).collect();
    // INVARIANT (F1): the parse runs under guarded(), so a panic is a refusal, never a process abort
    let js = guarded(|| serde_json::to_vec(&assert_inner(cose, ad, cdj, chal, sig, &rp_list))
        .unwrap_or_else(|_| b"{\"ok\":false,\"reason\":\"serialize\"}".to_vec()));
    let n = js.len().min(out_cap);
    unsafe { std::ptr::copy_nonoverlapping(js.as_ptr(), out, n) };
    n as i64
}

/// C ABI for endorsement-certificate verification — the vendor's word that a chip is genuine, which is the
/// whole basis of the CA-free attestation path (doc/tpm-attestation-without-a-ca.md). Separate entry point
/// from nado_attest_verify because it answers a different question: not "is this statement valid" but "is this
/// endorsement key one a silicon vendor certified".
///
/// `chain` and `roots` are both concatenations of (u32 big-endian length || DER) entries.
#[no_mangle]
pub extern "C" fn nado_ek_verify(
    chain: *const u8, chain_len: usize, roots: *const u8, roots_len: usize, now_unix: i64,
    out: *mut u8, out_cap: usize,
) -> i64 {
    ek_verify_c(chain, chain_len, roots, roots_len, now_unix, out, out_cap, false)
}

/// nado_ek_verify with the strict issuer rules — a new symbol for the reason nado_attest_verify_strict is one.
#[no_mangle]
pub extern "C" fn nado_ek_verify_strict(
    chain: *const u8, chain_len: usize, roots: *const u8, roots_len: usize, now_unix: i64,
    out: *mut u8, out_cap: usize,
) -> i64 {
    ek_verify_c(chain, chain_len, roots, roots_len, now_unix, out, out_cap, true)
}

#[allow(clippy::too_many_arguments)]
fn ek_verify_c(
    chain: *const u8, chain_len: usize, roots: *const u8, roots_len: usize, now_unix: i64,
    out: *mut u8, out_cap: usize, strict: bool,
) -> i64 {
    if out.is_null() {
        return -1;
    }
    // INVARIANT (re-audit F7, 2026-12-18): a blob that does not parse EXACTLY into (len || DER) entries is refused
    // whole. It used to stop at the first entry that ran past the end and verify the prefix, so a truncated roots
    // blob silently verified against fewer roots (and a truncated chain against a shorter chain). Every caller packs
    // well-formed blobs (ops/device_attest), so honest input is unchanged; only a malformed packing now says so.
    let unpack = |p: *const u8, n: usize| -> Option<Vec<Vec<u8>>> {
        let raw = if p.is_null() { &[][..] } else { unsafe { std::slice::from_raw_parts(p, n) } };
        let mut v = Vec::new();
        let mut i = 0usize;
        while i < raw.len() {
            if i + 4 > raw.len() { return None; }
            let l = u32::from_be_bytes([raw[i], raw[i + 1], raw[i + 2], raw[i + 3]]) as usize;
            i += 4;
            if l > raw.len() - i { return None; }
            v.push(raw[i..i + l].to_vec());
            i += l;
        }
        Some(v)
    };
    let (chain_v, roots_v) = (unpack(chain, chain_len), unpack(roots, roots_len));
    // INVARIANT (F1): the parse runs under guarded(), so a panic is a refusal, never a process abort
    let js = guarded(|| {
        let (chain_v, roots_v) = match (chain_v, roots_v) {
            (Some(c), Some(r)) => (c, r),
            _ => return br#"{"ok":false,"reason":"malformed (len || DER) blob"}"#.to_vec(),
        };
        let js = match ek::verify_ek_opts(&chain_v, &roots_v, now_unix, strict) {
            Ok(e) => serde_json::json!({"ok": true, "ek_identity": e.identity,
                                        "manufacturer": e.manufacturer, "root_sha256": e.root_sha256}),
            Err(why) => serde_json::json!({"ok": false, "reason": why}),
        };
        serde_json::to_vec(&js).unwrap_or_else(|_| b"{\"ok\":false,\"reason\":\"serialize\"}".to_vec())
    });
    let n = js.len().min(out_cap);
    unsafe { std::ptr::copy_nonoverlapping(js.as_ptr(), out, n) };
    n as i64
}

/// Test-only view of ek::verify_ek so integration tests can exercise it without the C ABI.
pub fn ek_verify_for_test(chain: &[Vec<u8>], roots: &[Vec<u8>], now: i64) -> Result<(String, String, String), String> {
    ek::verify_ek(chain, roots, now).map(|e| (e.identity, e.manufacturer, e.root_sha256))
}

/// Test-only view of the chain walk, plain or strict.
pub fn chain_verify_for_test(x5c: &[Vec<u8>], roots: &[Vec<u8>], now: i64, strict: bool) -> Result<String, String> {
    let mut out = Out::default();
    chain::verify_chain_opts(x5c, roots, now, strict, &mut out).map(|_| out.root_sha256)
}

/// The endorsement key's SubjectPublicKeyInfo, in DER. The relay needs it to seal a credential and cannot
/// parse the certificate itself — real vendor certificates are not strictly DER.
#[no_mangle]
pub extern "C" fn nado_ek_public(cert: *const u8, cert_len: usize, out: *mut u8, out_cap: usize) -> i64 {
    if cert.is_null() || out.is_null() {
        return -1;
    }
    let der = unsafe { std::slice::from_raw_parts(cert, cert_len) };
    // INVARIANT (F1): a panic in the parser is "could not read", never a process abort
    let spki = match std::panic::catch_unwind(|| X509Certificate::from_der(der).map(|(_, c)| c.public_key().raw.to_vec())) {
        Ok(Ok(s)) => s,
        _ => return -1,
    };
    if spki.len() > out_cap {
        return -1;
    }
    unsafe { std::ptr::copy_nonoverlapping(spki.as_ptr(), out, spki.len()) };
    spki.len() as i64
}
