//! The PROVER half (cargo feature `prover`, nightly Rust): the trace, the LogUp interaction trace, `prove`.
//! The verifier half is `crate::verify` (stable).

use crate::air::*;
use crate::layout::*;
use crate::*;
use itertools::Itertools;
use num_traits::Zero;
use stwo::core::channel::{Blake2sChannel, Channel};
use stwo::core::fields::m31::BaseField;
use stwo::core::fields::qm31::SecureField;
use stwo::core::pcs::PcsConfig;
use stwo::core::poly::circle::CanonicCoset;
use stwo::core::utils::{bit_reverse_index, coset_index_to_circle_domain_index};
use stwo::core::vcs_lifted::blake2_merkle::{Blake2sMerkleChannel, Blake2sMerkleHasher};
use stwo::prover::backend::simd::SimdBackend;
use stwo::prover::backend::simd::column::BaseColumn;
use stwo::prover::backend::simd::m31::{LOG_N_LANES, PackedM31};
use stwo::prover::backend::simd::qm31::PackedSecureField;
use stwo::prover::poly::BitReversedOrder;
use stwo::prover::poly::circle::{CircleEvaluation, PolyOps};
use stwo::prover::{CommitmentSchemeProver, prove};
use stwo_constraint_framework::{LogupTraceGenerator, Relation, TraceLocationAllocator};

type Eval = CircleEvaluation<SimdBackend, BaseField, BitReversedOrder>;

fn s0(x: u32) -> u32 {
    x.rotate_right(2) ^ x.rotate_right(13) ^ x.rotate_right(22)
}
fn s1(x: u32) -> u32 {
    x.rotate_right(6) ^ x.rotate_right(11) ^ x.rotate_right(25)
}
fn g0(x: u32) -> u32 {
    x.rotate_right(7) ^ x.rotate_right(18) ^ (x >> 3)
}
fn g1(x: u32) -> u32 {
    x.rotate_right(17) ^ x.rotate_right(19) ^ (x >> 10)
}
fn lo(x: u32) -> u64 {
    (x & 0xffff) as u64
}
fn hi(x: u32) -> u64 {
    (x >> 16) as u64
}

/// Natural-order row index -> the index Stwo stores it at (bit-reversed circle-domain order).
fn row_map(log: u32) -> Vec<usize> {
    (0..1usize << log).map(|r| bit_reverse_index(coset_index_to_circle_domain_index(r, log), log)).collect()
}
fn to_evals(cols: Vec<Vec<u32>>, log: u32) -> Vec<Eval> {
    let map = row_map(log);
    let domain = CanonicCoset::new(log).circle_domain();
    cols.into_iter()
        .map(|c| {
            let mut v = vec![BaseField::zero(); c.len()];
            for (r, x) in c.into_iter().enumerate() {
                v[map[r]] = BaseField::from_u32_unchecked(x);
            }
            CircleEvaluation::new(domain, BaseColumn::from_iter(v))
        })
        .collect()
}
fn prep_evals(cols: Vec<Vec<BaseField>>, log: u32) -> Vec<Eval> {
    let map = row_map(log);
    let domain = CanonicCoset::new(log).circle_domain();
    cols.into_iter()
        .map(|c| {
            let mut v = vec![BaseField::zero(); c.len()];
            for (r, x) in c.into_iter().enumerate() {
                v[map[r]] = x;
            }
            CircleEvaluation::new(domain, BaseColumn::from_iter(v))
        })
        .collect()
}

fn fe(x: i64) -> u32 {
    (x.rem_euclid(0x7fff_ffff)) as u32
}

/// The SHA component's trace in natural row order (SHA_COLS columns), and the value of each LogUp entry per row.
pub fn sha_trace(lay: &Layout, w: &Witness) -> (Vec<Vec<u32>>, Vec<Vec<u32>>) {
    let rows = 1usize << lay.log_rows();
    let nreal = lay.comps.len() * ROWS;
    let (mut aw, mut ew, mut ww) = (vec![0u32; rows], vec![0u32; rows], vec![0u32; rows]);
    let mut t = vec![vec![0u32; rows]; col::END];
    for (ci, (comp, cw)) in lay.comps.iter().zip(&w.comps).enumerate() {
        let r0 = ci * ROWS;
        for i in 0..4 {
            aw[r0 + i] = cw.state[3 - i];
            ew[r0 + i] = cw.state[7 - i];
        }
        let mut wt = [0u32; 64];
        wt[..16].copy_from_slice(&cw.block);
        for k in 16..64 {
            wt[k] = g1(wt[k - 2]).wrapping_add(wt[k - 7]).wrapping_add(g0(wt[k - 15])).wrapping_add(wt[k - 16]);
        }
        for k in 0..64 {
            let r = r0 + 4 + k;
            let (a, b, c, d) = (aw[r - 1], aw[r - 2], aw[r - 3], aw[r - 4]);
            let (e, f, g, h) = (ew[r - 1], ew[r - 2], ew[r - 3], ew[r - 4]);
            let t1 = h.wrapping_add(s1(e)).wrapping_add((e & f) ^ (!e & g)).wrapping_add(KC[k]).wrapping_add(wt[k]);
            let t2 = s0(a).wrapping_add((a & b) ^ (a & c) ^ (b & c));
            aw[r] = t1.wrapping_add(t2);
            ew[r] = d.wrapping_add(t1);
            ww[r] = wt[k];
        }
        // output rows
        for o in 0..4 {
            let r = r0 + 64 + o;
            for (side, (x, y)) in [(aw[r], aw[r0 + o]), (ew[r], ew[r0 + o])].into_iter().enumerate() {
                let s = x.wrapping_add(y);
                let cl = (lo(x) + lo(y)) >> 16;
                let ch = (hi(x) + hi(y) + cl) >> 16;
                t[col::OUT + 2 * side][r] = s >> 16;
                t[col::OUT + 2 * side + 1][r] = s & 0xffff;
                t[col::OC + 2 * side][r] = cl as u32;
                t[col::OC + 2 * side + 1][r] = ch as u32;
            }
        }
        debug_assert_eq!(
            (0..8).map(|i| if i < 4 { aw[r0 + 67 - i].wrapping_add(cw.state[i]) } else { ew[r0 + 71 - i].wrapping_add(cw.state[i]) }).collect_vec(),
            cw.out.to_vec()
        );
        // what readers read of the a-side output, and a chain end's digit-15 check
        for o in 0..4 {
            let r = r0 + 64 + o;
            let word = cw.read[3 - o];
            t[col::EV][r] = word >> 16;
            t[col::EV + 1][r] = word & 0xffff;
        }
        if let Kind::Chain { p, .. } = comp.kind {
            if p as usize == W - 2 {
                let c15 = (cw.digit as usize == W - 1) as u32;
                for o in 0..4 {
                    t[col::C][r0 + 64 + o] = c15;
                }
                let r = r0 + 64;
                t[col::CC][r] = c15;
                t[col::DIG][r] = cw.digit;
                let pos = (W - 1) as u32;
                let diff = if c15 == 1 { cw.digit - pos } else { pos - cw.digit - 1 };
                for b in 0..4 {
                    t[col::DB + b][r] = (diff >> b) & 1;
                }
            }
        }
        // node limbs: A, S, c, cs; the digit check on the first node row
        let mut first: Option<usize> = None;
        let mut last = 0;
        for (x, src) in comp.msg.iter().enumerate() {
            if let Src::Node { role, .. } = *src {
                let r = r0 + 4 + x / 2;
                let h = x % 2;
                t[col::AV + h][r] = cw.a[x];
                t[col::SV + h][r] = cw.s[x];
                let sg: i64 = match role {
                    Role::Chain | Role::Left => 1,
                    Role::Right => -1,
                    Role::Leaf => 0,
                };
                t[col::CS + h][r] = fe(sg * cw.c as i64);
                first.get_or_insert(x / 2);
                last = x / 2;
            }
        }
        if let Some(t0) = first {
            for k in t0..=last {
                t[col::C][r0 + 4 + k] = cw.c;
            }
            if let CBit::Digit { p, .. } = comp.cbit {
                let r = r0 + 4 + t0;
                t[col::CC][r] = cw.c;
                t[col::DIG][r] = cw.digit;
                let diff = if cw.c == 1 { cw.digit - p } else { p - cw.digit - 1 };
                for b in 0..4 {
                    t[col::DB + b][r] = (diff >> b) & 1;
                }
            }
        }
    }
    // every row: bits, the helpers from the actual neighbours, and the additions with carry or fix
    let prev = |r: usize, k: usize| (r + rows - k) % rows;
    for r in 0..rows {
        let j = r % ROWS;
        let real = r < nreal;
        let is_round = real && j >= 4;
        let is_sched = real && j >= 20;
        let k = if is_round { KC[j - 4] } else { 0 };
        let (a1, a2, a3, a4) = (aw[prev(r, 1)], aw[prev(r, 2)], aw[prev(r, 3)], aw[prev(r, 4)]);
        let (e1, e2, e3, e4) = (ew[prev(r, 1)], ew[prev(r, 2)], ew[prev(r, 3)], ew[prev(r, 4)]);
        let (w2, w7, w15, w16) = (ww[prev(r, 2)], ww[prev(r, 7)], ww[prev(r, 15)], ww[prev(r, 16)]);
        let s0x = a1.rotate_right(2) ^ a1.rotate_right(13);
        let s1x = e1.rotate_right(6) ^ e1.rotate_right(11);
        let g0x = w15.rotate_right(7) ^ w15.rotate_right(18);
        let g1x = w2.rotate_right(17) ^ w2.rotate_right(19);
        for i in 0..32 {
            t[col::A + i][r] = (aw[r] >> i) & 1;
            t[col::E + i][r] = (ew[r] >> i) & 1;
            t[col::W + i][r] = (ww[r] >> i) & 1;
            t[col::S0X + i][r] = (s0x >> i) & 1;
            t[col::S1X + i][r] = (s1x >> i) & 1;
            t[col::AB + i][r] = ((a1 & a2) >> i) & 1;
            t[col::G0X + i][r] = (g0x >> i) & 1;
            t[col::G1X + i][r] = (g1x >> i) & 1;
        }
        let ch = (e1 & e2) ^ (!e1 & e3);
        let maj = (a1 & a2) ^ (a1 & a3) ^ (a2 & a3);
        let t1l = lo(e4) + lo(s1(e1)) + lo(ch) + lo(k) + lo(ww[r]);
        let t1h = hi(e4) + hi(s1(e1)) + hi(ch) + hi(k) + hi(ww[r]);
        let (sal, sah) = (t1l + lo(s0(a1)) + lo(maj), t1h + hi(s0(a1)) + hi(maj));
        let (sel, seh) = (lo(a4) + t1l, hi(a4) + t1h);
        let wsl = lo(g1(w2)) + lo(w7) + lo(g0(w15)) + lo(w16);
        let wsh = hi(g1(w2)) + hi(w7) + hi(g0(w15)) + hi(w16);
        // (sum lo, sum hi, target, carry columns, carry bits per half, fix columns, gated?)
        for (sl, sh, target, cc, nb, fx, gated) in [
            (sal, sah, aw[r], col::CA, 3, col::FIX, is_round),
            (sel, seh, ew[r], col::CE, 3, col::FIX + 2, is_round),
            (wsl, wsh, ww[r], col::CW, 2, col::FIX + 4, is_sched),
        ] {
            if gated {
                let cl = (sl - lo(target)) >> 16;
                assert_eq!(sl - (cl << 16), lo(target), "a round addition does not close at row {r}");
                let chh = (sh + cl - hi(target)) >> 16;
                assert_eq!(sh + cl - (chh << 16), hi(target));
                for b in 0..nb {
                    t[cc + b][r] = ((cl >> b) & 1) as u32;
                    t[cc + nb + b][r] = ((chh >> b) & 1) as u32;
                }
            } else {
                t[fx][r] = fe(lo(target) as i64 - sl as i64);
                t[fx + 1][r] = fe(hi(target) as i64 - sh as i64);
            }
        }
    }
    // the value of each LogUp entry (SHA_ENTRIES order), natural rows
    let pk = |r: usize, base: usize, off: usize| (0..16).map(|i| t[base + off + i][r] << i).sum::<u32>();
    let mut vals = vec![vec![0u32; rows]; SHA_ENTRIES.len()];
    for r in 0..rows {
        let v = [
            pk(r, col::W, 16),
            pk(r, col::W, 0),
            t[col::AV][r],
            t[col::AV + 1][r],
            pk(r, col::A, 16),
            pk(r, col::A, 0),
            pk(r, col::E, 16),
            pk(r, col::E, 0),
            t[col::EV][r],
            t[col::EV + 1][r],
            t[col::OUT + 2][r],
            t[col::OUT + 3][r],
            t[col::C][r],
            t[col::DIG][r],
        ];
        for (i, x) in v.into_iter().enumerate() {
            vals[i][r] = x;
        }
    }
    (t, vals)
}

/// The DIGITS component's trace (DIG_COLS columns).
pub fn digits_trace(lay: &Layout, w: &Witness) -> Vec<Vec<u32>> {
    let rows = 1usize << lay.log_digit_rows();
    let mut t = vec![vec![0u32; rows]; DIG_COLS];
    for (r, node) in w.digits.iter().enumerate() {
        for k in 0..8 {
            for b in 0..16 {
                t[16 * k + b][r] = (node[k] >> b) & 1;
            }
        }
        let csum: u32 = wots_digits(node)[..LEN1].iter().map(|x| 15 - x).sum();
        for b in 0..12 {
            t[128 + b][r] = (csum >> b) & 1;
        }
    }
    t
}

fn packed(col: &BaseColumn, vr: usize) -> PackedM31 {
    col.data[vr]
}

/// One LogUp column per entry (batch size 1, as `finalize_logup`), from data-ordered value / address / multiplicity.
fn interaction(log: u32, rel: &Wire, entries: &[(BaseColumn, BaseColumn, BaseColumn)]) -> (Vec<Eval>, SecureField) {
    let mut g = LogupTraceGenerator::new(log);
    for (val, addr, mult) in entries {
        let mut c = g.new_col();
        for vr in 0..(1 << (log - LOG_N_LANES)) {
            let q: PackedSecureField = rel.combine(&[packed(addr, vr), packed(val, vr)]);
            c.write_frac(vr, PackedSecureField::from(packed(mult, vr)), q);
        }
        c.finalize_col();
    }
    g.finalize_last()
}
fn column(v: &[u32], log: u32) -> BaseColumn {
    let map = row_map(log);
    let mut d = vec![BaseField::zero(); v.len()];
    for (r, x) in v.iter().enumerate() {
        d[map[r]] = BaseField::from_u32_unchecked(*x);
    }
    BaseColumn::from_iter(d)
}
fn fcolumn(v: &[BaseField], log: u32) -> BaseColumn {
    let map = row_map(log);
    let mut d = vec![BaseField::zero(); v.len()];
    for (r, x) in v.iter().enumerate() {
        d[map[r]] = *x;
    }
    BaseColumn::from_iter(d)
}

#[derive(Clone, Debug)]
pub struct Timings {
    pub witness_s: f64,
    pub trace_s: f64,
    pub prove_s: f64,
}

/// Prove that the layout's computation holds for the witness. `values` are the public limbs (address order).
pub fn prove_layout(lay: &Layout, w: &Witness, values: &[u32], cfg: PcsConfig) -> Result<(crate::SigProof, Timings), String> {
    prove_layout_tampered(lay, w, values, cfg, None)
}

/// As `prove_layout`, with one trace cell (column, natural row) changed after the honest trace is built: a test of
/// the AIR's soundness, never a production path.
pub fn prove_layout_tampered(lay: &Layout, w: &Witness, values: &[u32], cfg: PcsConfig, tamper: Option<(usize, usize, u32)>) -> Result<(crate::SigProof, Timings), String> {
    let t0 = std::time::Instant::now();
    let (log, dlog) = (lay.log_rows(), lay.log_digit_rows());
    let (mut sha, sha_vals) = sha_trace(lay, w);
    if let Some((c, r, v)) = tamper {
        sha[c][r] = v;
    }
    let dig = digits_trace(lay, w);
    let (sp, dp) = preprocessed(lay);
    let trace_s = t0.elapsed().as_secs_f64();

    let t1 = std::time::Instant::now();
    let twiddles = SimdBackend::precompute_twiddles(CanonicCoset::new(log + 1 + cfg.fri_config.log_blowup_factor).circle_domain().half_coset);
    let channel = &mut Blake2sChannel::default();
    crate::mix_statement(channel, lay, values, cfg);
    let mut cs = CommitmentSchemeProver::<SimdBackend, Blake2sMerkleChannel>::new(cfg, &twiddles);

    // entry columns, data-ordered (before the preprocessed columns move into the commitment)
    let n_ent = SHA_ENTRIES.len();
    let sha_entries: Vec<(BaseColumn, BaseColumn, BaseColumn)> = (0..n_ent)
        .map(|i| {
            let a = SHA_PREP.len() + 2 * i;
            (column(&sha_vals[i], log), fcolumn(&sp[a], log), fcolumn(&sp[a + 1], log))
        })
        .collect();
    drop(sha_vals);
    let drows = 1usize << dlog;
    let mut dig_entries = vec![];
    for k in 0..8 {
        let v: Vec<u32> = (0..drows).map(|r| (0..16).map(|b| dig[16 * k + b][r] << b).sum()).collect();
        dig_entries.push((column(&v, dlog), fcolumn(&dp[1 + k], dlog), fcolumn(&dp[0], dlog)));
    }
    let neg15: Vec<BaseField> = dp[0].iter().map(|a| *a * -m31(W as u32)).collect();
    for i in 0..LEN {
        let v: Vec<u32> = (0..drows)
            .map(|r| {
                let nib = |lo: usize| (0..4).map(|b| dig[lo + b][r] << b).sum::<u32>();
                if i < LEN1 {
                    nib(16 * (i / 4) + 12 - 4 * (i % 4))
                } else {
                    nib(128 + [8, 4, 0][i - LEN1])
                }
            })
            .collect();
        let addr: Vec<BaseField> = dp[9].iter().map(|b| *b + m31(i as u32)).collect();
        dig_entries.push((column(&v, dlog), fcolumn(&addr, dlog), fcolumn(&neg15, dlog)));
    }

    let mut tb = cs.tree_builder();
    tb.extend_evals(prep_evals(sp, log).into_iter().chain(prep_evals(dp, dlog)).collect_vec());
    tb.commit(channel);
    let mut tb = cs.tree_builder();
    tb.extend_evals(to_evals(sha, log).into_iter().chain(to_evals(dig, dlog)).collect_vec());
    tb.commit(channel);

    let rel = Wire::draw(channel);
    let (it_sha, c_sha) = interaction(log, &rel, &sha_entries);
    let (it_dig, c_dig) = interaction(dlog, &rel, &dig_entries);
    drop(sha_entries);
    channel.mix_felts(&[c_sha, c_dig]);
    let mut tb = cs.tree_builder();
    tb.extend_evals(it_sha.into_iter().chain(it_dig).collect_vec());
    tb.commit(channel);

    let alloc = &mut TraceLocationAllocator::new_with_preprocessed_columns(&preprocessed_ids());
    let csha = ShaComponent::new(alloc, ShaEval { log, rel: rel.clone() }, c_sha);
    let cdig = DigitsComponent::new(alloc, DigitsEval { log: dlog, rel }, c_dig);
    // Stwo's prover refuses a trace whose constraints do not hold (ConstraintsNotSatisfied): a dishonest trace has
    // no proof at all; the verifier's checks are what a dishonest PROVER meets (the tests make both)
    let stark = prove::<SimdBackend, Blake2sMerkleChannel>(&[&csha, &cdig], channel, cs).map_err(|e| format!("{e:?}"))?;
    let prove_s = t1.elapsed().as_secs_f64();
    Ok((crate::SigProof { stark, claimed: [c_sha, c_dig] }, Timings { witness_s: 0.0, trace_s, prove_s }))
}

/// The commitment root of a layout's preprocessed columns: what a verifier pins (one constant per layout and config).
pub fn preprocessed_root(lay: &Layout, cfg: PcsConfig) -> <Blake2sMerkleHasher as stwo::core::vcs_lifted::merkle_hasher::MerkleHasherLifted>::Hash {
    let (log, dlog) = (lay.log_rows(), lay.log_digit_rows());
    let twiddles = SimdBackend::precompute_twiddles(CanonicCoset::new(log + 1 + cfg.fri_config.log_blowup_factor).circle_domain().half_coset);
    let channel = &mut Blake2sChannel::default();
    let mut cs = CommitmentSchemeProver::<SimdBackend, Blake2sMerkleChannel>::new(cfg, &twiddles);
    let (sp, dp) = preprocessed(lay);
    let mut tb = cs.tree_builder();
    tb.extend_evals(prep_evals(sp, log).into_iter().chain(prep_evals(dp, dlog)).collect_vec());
    tb.commit(channel);
    cs.roots()[0]
}

/// Prove SLH-DSA-SHA2-128f signatures, one statement each: [(pk, message, signature)] -> (their R, proof).
/// None if one of them does not verify (the honest prover proves only what verifies).
pub fn prove_signatures(lay: &Layout, items: &[(&[u8; PK_BYTES], &[u8], &[u8])], cfg: PcsConfig) -> Option<(Vec<[u8; N]>, crate::SigProof, Timings)> {
    if items.len() != lay.digits.len() / D || items.iter().any(|(_, _, s)| s.len() != SIG_BYTES) {
        return None;
    }
    let t0 = std::time::Instant::now();
    let rs: Vec<[u8; N]> = items.iter().map(|(_, _, s)| s[..N].try_into().unwrap()).collect();
    let st: Vec<Statement> = items.iter().zip(&rs).map(|((pk, msg, _), r)| Statement::new(pk, msg, r)).collect();
    let sigs: Vec<&[u8]> = items.iter().map(|(_, _, s)| *s).collect();
    let (w, read) = evaluate(lay, &st, &sigs);
    for (s, x) in st.iter().enumerate() {
        if (0..8).any(|k| read[&PubKey::Root { s: s as u32, k }] != x.root_limbs()[k as usize]) {
            return None;
        }
    }
    let values = public_values(lay, &st);
    let witness_s = t0.elapsed().as_secs_f64();
    let (p, mut t) = prove_layout(lay, &w, &values, cfg).ok()?;
    t.witness_s = witness_s;
    Some((rs, p, t))
}

#[cfg(test)]
mod tests;
