//! Proving tests. The SHA-256 component on its own (Layout::free: public inputs and outputs), then whole signatures.

use super::*;
use crate::tests::{keypair, sign};

/// Fast settings for the tests: a test proves soundness of the AIR, not the production security level.
fn test_cfg() -> PcsConfig {
    crate::config(1, 20, 8)
}

fn xorshift(s: &mut u64) -> u32 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    (*s >> 16) as u32
}

fn free_case(n: usize, seed: u64) -> (Layout, Witness, Vec<u32>, FreeValues) {
    let lay = Layout::free(n);
    let mut s = seed;
    let io: Vec<([u32; 8], [u32; 16], [u32; 8])> = (0..n)
        .map(|_| {
            let st: [u32; 8] = std::array::from_fn(|_| xorshift(&mut s));
            let b: [u32; 16] = std::array::from_fn(|_| xorshift(&mut s));
            (st, b, compress(&st, &b))
        })
        .collect();
    let fv = FreeValues(io);
    let (w, _) = evaluate(&lay, &fv, None);
    let values = public_values(&lay, &fv);
    (lay, w, values, fv)
}

/// Every (address, value) the trace and the verifier put into the relation balances: the LogUp sum, natively, with
/// the first unbalanced address named (a debugging aid that also pins the wiring without proving).
pub(crate) fn unbalanced(lay: &Layout, w: &Witness, values: &[u32]) -> Vec<(u32, u32, i64)> {
    use std::collections::HashMap;
    let (_, vals) = sha_trace(lay, w);
    let (sp, dp) = preprocessed(lay);
    let fe2i = |x: BaseField| -> i64 { let v = x.0 as i64; if v > 1 << 30 { v - 0x7fff_ffff } else { v } };
    let mut bal: HashMap<(u32, u32), i64> = HashMap::new();
    for (i, v) in vals.iter().enumerate() {
        let a = SHA_PREP.len() + 2 * i;
        for r in 0..v.len() {
            let m = fe2i(sp[a + 1][r]);
            if m != 0 {
                *bal.entry((sp[a][r].0, v[r])).or_default() += m;
            }
        }
    }
    let dig = digits_trace(lay, w);
    for r in 0..dp[0].len() {
        let m = fe2i(dp[0][r]);
        if m == 0 {
            continue;
        }
        for k in 0..8 {
            let v: u32 = (0..16).map(|b| dig[16 * k + b][r] << b).sum();
            *bal.entry((dp[1 + k][r].0, v)).or_default() += m;
        }
        let node: [u32; 8] = std::array::from_fn(|k| (0..16).map(|b| dig[16 * k + b][r] << b).sum());
        for (i, d) in wots_digits(&node).iter().enumerate() {
            *bal.entry((dp[9][r].0 + i as u32, *d)).or_default() -= W as i64;
        }
    }
    for (i, (_, m)) in lay.pubs.iter().enumerate() {
        *bal.entry((lay.pub_addr[i], values[i])).or_default() += *m;
    }
    let mut bad: Vec<(u32, u32, i64)> = bal.into_iter().filter(|(_, m)| *m != 0).map(|((a, v), m)| (a, v, m)).collect();
    bad.sort();
    bad
}

#[test]
fn the_wiring_balances_for_standalone_compressions() {
    let (lay, w, values, _) = free_case(3, 5);
    let bad = unbalanced(&lay, &w, &values);
    assert!(bad.is_empty(), "{} unbalanced, first {:?}", bad.len(), &bad[..bad.len().min(8)]);
}

/// The whole signature's wiring balances for a valid signature (every read value is the value written, PK.root
/// included), and for a forgery exactly PK.root's reads do not: the LogUp sum is the check that catches it.
#[test]
fn the_signature_wiring_balances_for_a_valid_signature_and_not_for_a_forgery() {
    let lay = Layout::slh(1);
    let (sk, pk) = keypair(2);
    let msg = [0x5au8; 32];
    let sig = sign(&sk, &msg, 1);
    let st = Statement::new(&pk, &msg, sig[..N].try_into().unwrap());
    let values = public_values(&lay, &st);
    let (w, _) = evaluate(&lay, &st, Some(&sig));
    let bad = unbalanced(&lay, &w, &values);
    assert!(bad.is_empty(), "{} unbalanced, first {:?}", bad.len(), &bad[..bad.len().min(8)]);
    let mut forged = sig.clone();
    forged[sig_offset_fors_sk(17) + 2] ^= 1;
    let (w, _) = evaluate(&lay, &st, Some(&forged));
    let bad = unbalanced(&lay, &w, &values);
    let root_addr: Vec<u32> = (0..8).map(|k| lay.pub_addr[lay.pub_index[&PubKey::Root(k)] as usize]).collect();
    assert!(!bad.is_empty() && bad.iter().all(|(a, _, _)| root_addr.contains(a)), "{bad:?}");
}

#[test]
fn the_sha256_component_proves_random_compressions_as_the_sha2_crate_computes_them() {
    let (lay, w, values, fv) = free_case(8, 7);
    // the witness IS the sha2 crate's compression
    for (cw, (st, b, out)) in w.comps.iter().zip(&fv.0) {
        assert_eq!((&cw.state, &cw.block, &cw.out), (st, b, out));
    }
    let cfg = test_cfg();
    let root = preprocessed_root(&lay, cfg);
    let (p, _) = prove_layout(&lay, &w, &values, cfg).expect("an honest trace proves");
    crate::verify_layout(&lay, &values, p, cfg, root).expect("an honest proof verifies");
}

#[test]
fn the_sha256_component_refuses_a_wrong_output_and_a_tampered_trace() {
    let (lay, w, values, _) = free_case(4, 11);
    let cfg = test_cfg();
    let root = preprocessed_root(&lay, cfg);
    let (p, _) = prove_layout(&lay, &w, &values, cfg).unwrap();
    // claiming another output for compression 2, limb 5
    let mut lie = values.clone();
    let i = lay.pub_index[&PubKey::Out { c: 2, limb: 5 }] as usize;
    lie[i] ^= 1;
    assert!(crate::verify_layout(&lay, &lie, p.clone(), cfg, root).is_err(), "a wrong output was accepted");
    // and a wrong input
    let mut lie = values.clone();
    let i = lay.pub_index[&PubKey::Msg { c: 1, limb: 30 }] as usize;
    lie[i] ^= 0x100;
    assert!(crate::verify_layout(&lay, &lie, p, cfg, root).is_err(), "a wrong input was accepted");
    // one flipped bit anywhere in a round: a, e, W, a helper, a carry
    for (c, r) in [(col::A + 5, 68 + 30), (col::E + 31, 4 + 63), (col::W + 0, 2 * 68 + 4 + 40), (col::S0X + 9, 3 * 68 + 10), (col::CA + 1, 68 + 50)] {
        let old = sha_trace(&lay, &w).0[c][r];
        // the prover refuses to prove it; were it made anyway, the verifier's OODS check is what refuses it
        match prove_layout_tampered(&lay, &w, &values, cfg, Some((c, r, old ^ 1))) {
            Err(e) => assert!(e.contains("ConstraintsNotSatisfied"), "{e}"),
            Ok((p, _)) => assert!(crate::verify_layout(&lay, &values, p, cfg, root).is_err(), "a tampered cell ({c}, {r}) was accepted"),
        }
    }
    // another layout's preprocessed columns are refused
    let other = preprocessed_root(&Layout::free(5), cfg);
    let (p, _) = prove_layout(&lay, &w, &values, cfg).unwrap();
    assert!(crate::verify_layout(&lay, &values, p, cfg, other).is_err());
}

/// One whole signature: proves, verifies, and the same proof is refused for another message, another key, another R.
/// A forged signature has no proof (the honest prover stops) and a cheating prover's proof is refused.
#[test]
#[ignore = "a full SLH-DSA-SHA2-128f proof: 2^20 trace rows, minutes; run by tests/test_a_stark_proves_an_slh_dsa_128f_signature_and_refuses_forgeries.py"]
fn a_signature_is_proven_and_a_forgery_is_not() {
    let lay = Layout::slh(1);
    let cfg = test_cfg();
    let root = preprocessed_root(&lay, cfg);
    let (sk, pk) = keypair(3);
    let msg: Vec<u8> = (0..32u8).collect();
    let sig = sign(&sk, &msg, 9);
    let (r, p, t) = prove_signature(&lay, &pk, &msg, &sig, cfg).expect("a valid signature proves");
    eprintln!("proved in {:.1} s (witness {:.1} s, trace {:.1} s), {} bytes", t.prove_s, t.witness_s, t.trace_s, p.size_bytes());
    crate::verify_signature(&lay, &pk, &msg, &r, p.clone(), cfg, root).expect("the proof verifies");
    let mut other = msg.clone();
    other[3] ^= 1;
    assert!(crate::verify_signature(&lay, &pk, &other, &r, p.clone(), cfg, root).is_err(), "another message");
    let (_, pk2) = keypair(4);
    assert!(crate::verify_signature(&lay, &pk2, &msg, &r, p.clone(), cfg, root).is_err(), "another key");
    let mut r2 = r;
    r2[0] ^= 1;
    assert!(crate::verify_signature(&lay, &pk, &msg, &r2, p, cfg, root).is_err(), "another R");

    // a forgery: one flipped byte deep in the hypertree
    let mut bad = sig.clone();
    bad[sig_offset_wots(9, 4) + 3] ^= 0x40;
    assert!(prove_signature(&lay, &pk, &msg, &bad, cfg).is_none(), "the honest prover proved a forgery");
    // a cheating prover proves the forgery's computation anyway, claiming the real PK.root
    let st = Statement::new(&pk, &msg, &r);
    let (w, _) = evaluate(&lay, &st, Some(&bad));
    let values = public_values(&lay, &st);
    // (Stwo's prover itself refuses: the trace is honest SHA-256, but the LogUp sum with the real PK.root is not zero;
    // it proves anyway when only the sum is off, so the verifier's sum check is the guard)
    match prove_layout(&lay, &w, &values, cfg) {
        Err(e) => eprintln!("the prover refused the forgery: {e}"),
        Ok((p, _)) => assert!(crate::verify_signature(&lay, &pk, &msg, &r, p, cfg, root).is_err(), "a forgery's proof was accepted"),
    }
}
