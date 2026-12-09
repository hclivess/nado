//! Native tests: the layout computes exactly slh_verify_internal (differential against the slh-dsa crate, the one
//! native/pqsig verifies with). The proving tests are in prover.rs.

use crate::layout::*;
use crate::*;
use sha2::Digest;
use slh_dsa::signature::Keypair as _;
use slh_dsa::{Sha2_128f, SigningKey};

pub(crate) fn keypair(seed: u8) -> (SigningKey<Sha2_128f>, [u8; PK_BYTES]) {
    let s: Vec<u8> = (0..48u8).map(|i| i.wrapping_mul(31).wrapping_add(seed)).collect();
    let sk = SigningKey::<Sha2_128f>::slh_keygen_internal(&s[..16], &s[16..32], &s[32..48]);
    let pk: [u8; PK_BYTES] = sk.verifying_key().to_vec().try_into().unwrap();
    (sk, pk)
}
pub(crate) fn sign(sk: &SigningKey<Sha2_128f>, msg: &[u8], rnd: u8) -> Vec<u8> {
    sk.slh_sign_internal(msg, Some(&[rnd; 16])).to_vec()
}
fn reference(pk: &[u8; PK_BYTES], msg: &[u8], sig: &[u8]) -> bool {
    let vk = slh_dsa::VerifyingKey::<Sha2_128f>::try_from(&pk[..]).unwrap();
    let Ok(s) = slh_dsa::Signature::<Sha2_128f>::try_from(sig) else { return false };
    vk.slh_verify_internal(msg, &s).is_ok()
}

#[test]
fn the_layout_has_the_shape_of_slh_dsa_sha2_128f() {
    let lay = Layout::slh(1);
    // FORS: 33 x (1 leaf + 6 H) + 9 blocks of T_k; per layer 35 x 15 chain steps + 10 blocks of T_len + 3 H
    assert_eq!(lay.comps.len(), K * (1 + A) + 9 + D * (LEN * (W - 1) + 10 + HP));
    assert_eq!(lay.comps.len(), 12_076);
    assert_eq!(lay.digits.len(), D);
    assert_eq!(SIG_BYTES, 17_088);
    // every output limb somebody reads is read only at a limb that exists; no compression output is read twice by T
    assert!(lay.out_mult.iter().all(|m| m.iter().all(|x| *x <= 2)));
}

#[test]
fn the_layout_computes_slh_verify_exactly_as_the_reference_does() {
    let lay = Layout::slh(1);
    for seed in 0..3u8 {
        let (sk, pk) = keypair(seed);
        for rnd in 0..2u8 {
            let msg: Vec<u8> = (0..32u8).map(|i| i ^ seed ^ (rnd << 4)).collect();
            let sig = sign(&sk, &msg, rnd);
            assert!(reference(&pk, &msg, &sig));
            assert!(verify_by_layout(&lay, &pk, &msg, &sig), "valid signature refused (seed {seed}, rnd {rnd})");
            // forgeries: one flipped byte in each region, another message, another key
            for off in [0usize, 20, sig_offset_fors_auth(5, 3) + 1, sig_offset_wots(7, 11) + 9, sig_offset_xmss_auth(21, 2), SIG_BYTES - 1] {
                let mut bad = sig.clone();
                bad[off] ^= 0x10;
                assert_eq!(verify_by_layout(&lay, &pk, &msg, &bad), reference(&pk, &msg, &bad), "flip at {off}");
                assert!(!verify_by_layout(&lay, &pk, &msg, &bad));
            }
            let mut other = msg.clone();
            other[0] ^= 1;
            assert!(!verify_by_layout(&lay, &pk, &other, &sig));
            let (_, pk2) = keypair(seed + 100);
            assert!(!verify_by_layout(&lay, &pk2, &msg, &sig));
        }
    }
}

#[test]
fn the_compression_is_sha256() {
    // two blocks of "abc" padding through compress() == the sha2 crate's digest
    let mut b = [0u32; 16];
    b[0] = 0x61626380;
    b[15] = 24;
    let out = compress(&IV, &b);
    let want = sha2::Sha256::digest(b"abc");
    let got: Vec<u8> = out.iter().flat_map(|w| w.to_be_bytes()).collect();
    assert_eq!(&got[..], &want[..]);
}

// ---- a direct, byte-level slh_verify_internal (FIPS 205 Algorithms 8, 11, 13, 16, 17, 19): the layout's oracle
fn th(st: &Statement, adrs: [u8; 22], m: &[u8]) -> [u8; N] {
    let h = sha2::Sha256::new().chain_update(st.pk_seed).chain_update([0u8; 48]).chain_update(adrs).chain_update(m).finalize();
    h[..N].try_into().unwrap()
}
pub(crate) fn direct_fors_pk(st: &Statement, sig: &[u8]) -> [u8; N] {
    let idx = st.fors_indices();
    let mut roots = vec![];
    for i in 0..K {
        let x = idx[i];
        let off = sig_offset_fors_sk(i);
        let mut node = th(st, adrsc(0, st.tree(0), FORS_TREE, st.idx_leaf(), 0, (i as u32) * 64 + x), &sig[off..off + N]);
        for j in 0..A {
            let auth = &sig[sig_offset_fors_auth(i, j)..sig_offset_fors_auth(i, j) + N];
            let a = adrsc(0, st.tree(0), FORS_TREE, st.idx_leaf(), j as u32 + 1, ((i as u32) * 64 + x) >> (j + 1));
            node = if (x >> j) & 1 == 0 { th(st, a, &[&node[..], auth].concat()) } else { th(st, a, &[auth, &node[..]].concat()) };
        }
        roots.extend_from_slice(&node);
    }
    th(st, adrsc(0, st.tree(0), FORS_ROOTS, st.idx_leaf(), 0, 0), &roots)
}
pub(crate) fn direct_layer(st: &Statement, sig: &[u8], l: usize, msg: &[u8; N]) -> [u8; N] {
    let limbs: [u32; 8] = std::array::from_fn(|k| u16::from_be_bytes([msg[2 * k], msg[2 * k + 1]]) as u32);
    let d = wots_digits(&limbs);
    let mut ends = vec![];
    for i in 0..LEN {
        let off = sig_offset_wots(l, i);
        let mut v: [u8; N] = sig[off..off + N].try_into().unwrap();
        for p in d[i]..15 {
            v = th(st, adrsc(l as u32, st.tree(l), WOTS_HASH, st.leaf(l), i as u32, p), &v);
        }
        ends.extend_from_slice(&v);
    }
    let mut node = th(st, adrsc(l as u32, st.tree(l), WOTS_PK, st.leaf(l), 0, 0), &ends);
    let idx = st.leaf(l);
    for k in 0..HP {
        let auth = &sig[sig_offset_xmss_auth(l, k)..sig_offset_xmss_auth(l, k) + N];
        let a = adrsc(l as u32, st.tree(l), TREE, 0, k as u32 + 1, idx >> (k + 1));
        node = if (idx >> k) & 1 == 0 { th(st, a, &[&node[..], auth].concat()) } else { th(st, a, &[auth, &node[..]].concat()) };
    }
    node
}
fn direct_verify(pk: &[u8; PK_BYTES], msg: &[u8], sig: &[u8]) -> bool {
    let st = Statement::new(pk, msg, sig[..N].try_into().unwrap());
    let mut node = direct_fors_pk(&st, sig);
    for l in 0..D {
        node = direct_layer(&st, sig, l, &node);
    }
    node == st.pk_root
}

#[test]
fn the_direct_oracle_is_the_reference() {
    let (sk, pk) = keypair(1);
    let msg = [7u8; 32];
    let sig = sign(&sk, &msg, 2);
    assert!(reference(&pk, &msg, &sig));
    assert!(direct_verify(&pk, &msg, &sig));
}

#[test]
fn the_layout_matches_the_direct_oracle_compression_by_compression() {
    let lay = Layout::slh(1);
    let (sk, pk) = keypair(1);
    let msg = [7u8; 32];
    let sig = sign(&sk, &msg, 2);
    let st = Statement::new(&pk, &msg, sig[..N].try_into().unwrap());
    let (w, _) = evaluate(&lay, &vec![st.clone()], &[&sig[..]]);
    let node_of = |c: usize| -> [u8; N] { w.comps[c].out[..4].iter().flat_map(|x| x.to_be_bytes()).collect::<Vec<u8>>().try_into().unwrap() };
    let tf = lay.comps.iter().rposition(|c| matches!(c.kind, Kind::TFors { .. })).unwrap();
    assert_eq!(node_of(tf), direct_fors_pk(&st, &sig), "FORS pk");
    let mut node = direct_fors_pk(&st, &sig);
    for l in 0..D {
        node = direct_layer(&st, &sig, l, &node);
        let top = lay.comps.iter().rposition(|c| c.kind == Kind::Xmss { l: l as u32, k: 2 }).unwrap();
        assert_eq!(node_of(top), node, "layer {l} root");
    }
}
