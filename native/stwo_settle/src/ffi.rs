//! THE NODE'S ENTRY POINT (stable build, no prover): verify a settlement VM proof against a statement. execnode/stark/
//! stwo_settle_native.py binds it with ctypes; the statement is vm::parse_statement's text, which the node's verifier
//! (execnode/settle_b2.py) builds itself from its replay, and the proof is wire::encode's bytes, the prover's.
//!
//! rc 0: the proof verifies. rc 1: refused (the reason in `out`). rc 2: bad arguments or an unparsable statement (a
//! caller error, not a verdict). A panic on adversarial bytes is a refusal (catch_unwind, panic = "unwind" in Cargo.toml's
//! release profile, the default), never a crash of the node.
use std::panic::{AssertUnwindSafe, catch_unwind};

use crate::blake::vm_air::{node_config, verify_vm};
use crate::{vm, wire};

pub const RC_OK: i32 = 0;
pub const RC_REFUSED: i32 = 1;
pub const RC_BAD_ARGS: i32 = 2;

unsafe fn bytes<'a>(p: *const u8, n: usize) -> &'a [u8] {
    if n == 0 { &[] } else { unsafe { std::slice::from_raw_parts(p, n) } }
}

/// The verdict for (statement text, proof bytes), with its reason.
pub fn verify_bytes(stmt: &[u8], proof: &[u8]) -> (i32, String) {
    let Ok(text) = std::str::from_utf8(stmt) else { return (RC_BAD_ARGS, "statement is not UTF-8".into()) };
    let st = match vm::parse_statement(text) {
        Ok(st) => st,
        Err(e) => return (RC_BAD_ARGS, format!("statement: {e}")),
    };
    let p = match wire::decode(proof) {
        Ok(p) => p,
        Err(e) => return (RC_REFUSED, format!("decode {e:?}")),
    };
    match catch_unwind(AssertUnwindSafe(|| verify_vm(&st, p, node_config()))) {
        Ok(Ok(())) => (RC_OK, String::new()),
        Ok(Err(e)) => (RC_REFUSED, format!("{e:?}")),
        Err(_) => (RC_REFUSED, "verifier panicked".into()),
    }
}

/// `out`/`out_cap`: a buffer for the reason (UTF-8, truncated to fit; may be null with cap 0).
#[unsafe(no_mangle)]
pub extern "C" fn nado_stwo_settle_verify(stmt: *const u8, stmt_len: usize, proof: *const u8, proof_len: usize,
                                          out: *mut u8, out_cap: usize) -> i32 {
    if (stmt.is_null() && stmt_len != 0) || (proof.is_null() && proof_len != 0) || (out.is_null() && out_cap != 0) {
        return RC_BAD_ARGS;
    }
    let (rc, why) = match catch_unwind(AssertUnwindSafe(|| verify_bytes(unsafe { bytes(stmt, stmt_len) },
                                                                          unsafe { bytes(proof, proof_len) }))) {
        Ok(r) => r,
        Err(_) => (RC_REFUSED, "verifier panicked".into()),
    };
    let n = why.len().min(out_cap);
    if n > 0 {
        unsafe { std::ptr::copy_nonoverlapping(why.as_ptr(), out, n) };
    }
    rc
}

/// #247 THE FOLDED SETTLEMENT'S ENTRY POINT: verify a folded bundle (blake::folded_wire bytes, the prover's) against
/// L1's own inner shape (folded_wire::encode_shape bytes) and L1's own 32-byte statement digest. Additive: the settle
/// ABI above is unchanged, a caller looks this symbol up by name.
/// rc 0 verifies; rc 1 refused (the bundle's fault: undecodable, another statement, a failing proof); rc 2 L1's own
/// input is unusable (a shape that does not decode, a digest that is not 32 bytes): a caller error, not a verdict.
// INVARIANT: the shape and the digest come from L1, never from the bundle; the bundle decodes strictly BEFORE any
// proof is checked (fold check: "ffi:" lines, tests/test_a_folded_stwo_settle_verifies_one_shared_stark_and_refuses_every_forgery.py check 8).
pub fn verify_folded_bytes(shape: &[u8], expected: &[u8], bundle: &[u8]) -> (i32, String) {
    use crate::blake::{folded_wire, record::verify_folded_merged};
    let Ok(want) = <[u8; 32]>::try_from(expected) else { return (RC_BAD_ARGS, "the statement digest is not 32 bytes".into()) };
    let inner = match folded_wire::decode_shape(shape) {
        Ok(s) => s,
        Err(e) => return (RC_BAD_ARGS, format!("shape {e:?}")),
    };
    let b = match folded_wire::decode(bundle) {
        Ok(b) => b,
        Err(e) => return (RC_REFUSED, format!("decode {e:?}")),
    };
    match catch_unwind(AssertUnwindSafe(|| verify_folded_merged(b, &inner, &want, node_config()))) {
        Ok(Ok(())) => (RC_OK, String::new()),
        Ok(Err(e)) => (RC_REFUSED, format!("{e:?}")),
        Err(_) => (RC_REFUSED, "verifier panicked".into()),
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn nado_stwo_settle_verify_folded(shape: *const u8, shape_len: usize, expected: *const u8, expected_len: usize,
                                                 bundle: *const u8, bundle_len: usize, out: *mut u8, out_cap: usize) -> i32 {
    if (shape.is_null() && shape_len != 0) || (expected.is_null() && expected_len != 0)
        || (bundle.is_null() && bundle_len != 0) || (out.is_null() && out_cap != 0) {
        return RC_BAD_ARGS;
    }
    let (rc, why) = match catch_unwind(AssertUnwindSafe(|| verify_folded_bytes(unsafe { bytes(shape, shape_len) },
                                                                                unsafe { bytes(expected, expected_len) },
                                                                                unsafe { bytes(bundle, bundle_len) }))) {
        Ok(r) => r,
        Err(_) => (RC_REFUSED, "verifier panicked".into()),
    };
    let n = why.len().min(out_cap);
    if n > 0 {
        unsafe { std::ptr::copy_nonoverlapping(why.as_ptr(), out, n) };
    }
    rc
}

/// #247 step 3: L1's whole folded verdict from what L1 HOLDS. The statement text is the one the node builds from its
/// own replay; `blake_log` is the size the prover chose for its hashing component (carried beside the bundle). The
/// inner shape and the statement digest are computed HERE (vm_air::vm_inner_shape, vm_air::vm_entry_ops,
/// record::statement_digest), so no caller can hand in a shape that suits a bundle.
/// A blake_log outside the verifier's range is the bundle's fault (rc 1). An unparsable statement is the caller's (rc 2).
// INVARIANT: never take the shape or the digest from the bundle. Any in-range blake_log is sound: the prover picks it
// in the plain verifier too (vm_head), and the fold must then verify under the shape that log names.
pub fn verify_folded_statement_bytes(stmt: &[u8], blake_log: u32, bundle: &[u8]) -> (i32, String) {
    use crate::blake::{folded_wire, record::{statement_digest, verify_folded_merged}, vm_air::{vm_entry_ops, vm_inner_shape}};
    let Ok(text) = std::str::from_utf8(stmt) else { return (RC_BAD_ARGS, "statement is not UTF-8".into()) };
    let st = match vm::parse_statement(text) {
        Ok(st) => st,
        Err(e) => return (RC_BAD_ARGS, format!("statement: {e}")),
    };
    let cfg = node_config();
    let inner = match vm_inner_shape(&st, blake_log, cfg) {
        Ok(s) => s,
        Err(e) => return (RC_REFUSED, format!("shape {e:?}")),
    };
    let (_, entry_d) = vm_entry_ops(&st, cfg);
    let want = statement_digest(&entry_d, &inner);
    let b = match folded_wire::decode(bundle) {
        Ok(b) => b,
        Err(e) => return (RC_REFUSED, format!("decode {e:?}")),
    };
    match catch_unwind(AssertUnwindSafe(|| verify_folded_merged(b, &inner, &want, cfg))) {
        Ok(Ok(())) => (RC_OK, String::new()),
        Ok(Err(e)) => (RC_REFUSED, format!("{e:?}")),
        Err(_) => (RC_REFUSED, "verifier panicked".into()),
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn nado_stwo_settle_verify_folded_statement(stmt: *const u8, stmt_len: usize, blake_log: u32,
                                                           bundle: *const u8, bundle_len: usize, out: *mut u8, out_cap: usize) -> i32 {
    if (stmt.is_null() && stmt_len != 0) || (bundle.is_null() && bundle_len != 0) || (out.is_null() && out_cap != 0) {
        return RC_BAD_ARGS;
    }
    let (rc, why) = match catch_unwind(AssertUnwindSafe(|| verify_folded_statement_bytes(unsafe { bytes(stmt, stmt_len) }, blake_log,
                                                                                          unsafe { bytes(bundle, bundle_len) }))) {
        Ok(r) => r,
        Err(_) => (RC_REFUSED, "verifier panicked".into()),
    };
    let n = why.len().min(out_cap);
    if n > 0 {
        unsafe { std::ptr::copy_nonoverlapping(why.as_ptr(), out, n) };
    }
    rc
}

/// The ABI version: a caller refuses a library whose version it does not know.
#[unsafe(no_mangle)]
pub extern "C" fn nado_stwo_settle_abi() -> u32 {
    1
}
