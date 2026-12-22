//! #247: the FRI FOLD components, the AIR form of fri_ref.rs (which is held to stwo's FriVerifier).
//! Every query folds its own opened subsets, layer by layer, down to the last layer's constant. No domain table: the
//! points come from the query's bits.
//!   * POINT rows, per (query, layer): a start row pinned to the layer coset's initial point, one row per position bit
//!     above the fold step multiplying by (1,0) or by a constant point K_b (the bit chooses, degree 2), then doubling
//!     rows. Every row is out = in (x) M, a circle product; M is (1,0)/K_b by the bit on an add row and `in` itself on a
//!     doubling row, both written degree 2 with preprocessed selectors folded into the constants. Rows emit Q = 2^l P
//!     with a multiplicity = the butterflies that read it.
//!   * BUTTERFLY rows, one per fold of two values: the twiddle coordinate z is LINEAR in Q (Q plus a constant offset,
//!     x for a line fold, y for the circle fold), t = 1/z by z*t = 1, d = (f0 - f1)*t, g = f0 + f1 + a*d (QM31).
//!     Inputs and output are LogUp links keyed (query, layer, level, index); the last level emits the layer's result as
//!     a CARRY keyed (query, next layer).
//! Public terms of a fold proven ALONE (verify_fold): the opened values, the alphas, the query bits and the last-layer
//! constant; the carry is checked against the public opened value at the query's index in the next layer (the last
//! constant after the last layer). In the merged proof the opened values are ALSO what the chain's path trees open under
//! each layer's commitment (record::verify_folded_merged appends those openings; root_ops, fri_opens below), and the
//! alphas and queries are the transcript's own draws.
use itertools::{Itertools, chain};
use num_traits::{One, Zero};
use stwo::core::air::Component;
use stwo::core::channel::{Blake2sChannel, Channel};
use stwo::core::circle::{CirclePoint, CirclePointIndex, Coset};
use stwo::core::fields::FieldExpOps;
use stwo::core::fields::m31::BaseField;
use stwo::core::fields::qm31::SecureField;
use stwo::core::fri::FriConfig;
use stwo::core::pcs::{CommitmentSchemeVerifier, PcsConfig, TreeVec};
use stwo::core::poly::circle::CanonicCoset;
use stwo::core::proof::StarkProof;
use stwo::core::utils::bit_reverse_index;
use stwo::core::vcs_lifted::verifier::LOG_PACKED_LEAF_SIZE;
use stwo::core::vcs_lifted::blake2_merkle::{Blake2sMerkleChannel, Blake2sMerkleHasher};
use stwo::core::verifier::{VerificationError, verify};
// #247 step 2b: as chain.rs, the verifier half builds on stable and only trace and proof builders are gated.
#[cfg(feature = "prover")]
use stwo::prover::backend::simd::SimdBackend;
#[cfg(feature = "prover")]
use stwo::prover::backend::simd::column::BaseColumn;
#[cfg(feature = "prover")]
use stwo::prover::backend::simd::qm31::PackedSecureField;
#[cfg(feature = "prover")]
use stwo::prover::poly::BitReversedOrder;
#[cfg(feature = "prover")]
use stwo::prover::poly::circle::{CircleEvaluation, PolyOps};
#[cfg(feature = "prover")]
use stwo::prover::{CommitmentSchemeProver, ComponentProver, prove};
use stwo_constraint_framework::preprocessed_columns::PreProcessedColumnId;
#[cfg(feature = "prover")]
use stwo_constraint_framework::LogupTraceGenerator;
use stwo_constraint_framework::{
    EvalAtRow, FrameworkComponent, FrameworkEval, ORIGINAL_TRACE_IDX, PREPROCESSED_TRACE_IDX, Relation, RelationEntry,
    TraceLocationAllocator, relation,
};

use super::LOG_N_LANES;
use super::bridge::{SW, ShapeElements};
use super::path::pos;

pub(super) const FW: usize = 9;
relation!(FoldElements, FW);
const TB: u32 = 1; // a query bit: (query, bit index) -> bit
const TQ: u32 = 2; // a subset point: (query, layer, doubling level) -> (x, y)
const TV: u32 = 3; // a fold value: (query, layer, level, index) -> QM31
const TA: u32 = 4; // an alpha power: (layer, level) -> QM31
const TC: u32 = 5; // a layer's result: (query, next layer) -> QM31

// a point row's shape columns: s, ns, u, w, fi, fx, fy, cont, bmul, qi, bidx, qmul, layer, qlvl
const P_S: usize = 0;
const P_NS: usize = 1;
const P_U: usize = 2;
const P_W: usize = 3;
const P_FI: usize = 4;
const P_FX: usize = 5;
const P_FY: usize = 6;
const P_CONT: usize = 7;
const P_BMUL: usize = 8;
const P_QI: usize = 9;
const P_BIDX: usize = 10;
const P_QMUL: usize = 11;
const P_LAYER: usize = 12;
const P_QLVL: usize = 13;
const NPP: usize = 14;
// a butterfly's shape columns: a1, a2, qi, layer, lvl, o, qlvl, inmul, vmul, cmul
const B_A1: usize = 0;
const B_A2: usize = 1;
const B_QI: usize = 2;
const B_LAYER: usize = 3;
const B_LVL: usize = 4;
const B_O: usize = 5;
const B_QLVL: usize = 6;
const B_IN: usize = 7;
const B_VMUL: usize = 8;
const B_CMUL: usize = 9;
const NPB: usize = 10;
const NTP: usize = 7; // inx, iny, bit, mx, my, outx, outy
const NTB: usize = 24; // f0[4], f1[4], qx, qy, z, t, d[4], a[4], g[4]
// #247 stage 12: a butterfly's shape columns (PB) are witness, beside a row id and `real`, then its NTB values. Every
// real row CONSUMES the public tuple (BFLY_FAM, id, its PB) on ShapeElements; the verifier produces one per butterfly
// of the shape (bfly_shape_sum), so the rows are the shape's rows, each once, with the shape's constants.
const B_ID: usize = NPB;
const B_REAL: usize = NPB + 1;
const B_T: usize = NPB + 2;
const NBF: usize = B_T + NTB;
// INVARIANT: every family consuming ShapeElements has its own tag (the bridge is 1), so one family's row can never
// consume a tuple the verifier produced for another family's row.
pub(super) const BFLY_FAM: u32 = 2;
// #247 stage 12: a point row likewise: its PP columns, id, real, then its NTP values. The fold's point rows and the
// DEEP proof's are one AIR over different shapes, so each carries its own tag (same INVARIANT as above).
const P_ID: usize = NPP;
const P_REAL: usize = NPP + 1;
const P_T: usize = NPP + 2;
const NPF: usize = P_T + NTP;
pub(super) const FOLD_PT_FAM: u32 = 3;
pub(super) const DEEP_PT_FAM: u32 = 4;
pub(super) const DEEP_H_FAM: u32 = 5;
pub(super) const DEEP_W_FAM: u32 = 6;
pub(super) const DEEP_L_FAM: u32 = 7;

fn f(x: u32) -> BaseField {
    BaseField::from_u32_unchecked(x)
}
fn qm(v: SecureField) -> [BaseField; 4] {
    v.to_m31_array()
}

/// The fold widths stwo's FriVerifier uses for a column of 2^column_log values: the first (circle) layer folds by
/// fold_step, every inner layer by fold_step, the last by what is left above the last layer's degree.
pub fn steps(config: FriConfig, column_log: u32) -> Option<Vec<u32>> {
    let fs = config.fold_step;
    let d = column_log.checked_sub(config.log_blowup_factor)?;
    let mut d = d.checked_sub(fs)?;
    if d < config.log_last_layer_degree_bound {
        return None;
    }
    let mut out = vec![fs];
    while d > config.log_last_layer_degree_bound {
        let s = fs.min(d - config.log_last_layer_degree_bound);
        out.push(s);
        d -= s;
    }
    Some(out)
}

#[derive(Clone, Debug)]
pub struct FoldStatement {
    pub column_log: u32,
    pub alphas: Vec<SecureField>,
    /// stwo's query positions on the first layer's column (distinct)
    pub queries: Vec<usize>,
    /// per query, per layer: the 2^step values of the subset holding the query in that layer
    pub opened: Vec<Vec<Vec<SecureField>>>,
    /// the last layer's polynomial, a constant (log_last_layer_degree_bound 0)
    pub last: SecureField,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FoldShape {
    pub column_log: u32,
    pub steps: Vec<u32>,
    pub n_queries: usize,
}

impl FoldStatement {
    pub fn shape(&self, config: FriConfig) -> Option<FoldShape> {
        if config.log_last_layer_degree_bound != 0 || self.column_log > 28 {
            return None;
        }
        let steps = steps(config, self.column_log)?;
        let ok = self.alphas.len() == steps.len()
            && !self.queries.is_empty()
            && self.queries.iter().all(|&q| q < 1 << self.column_log)
            && self.queries.iter().all_unique()
            && self.opened.len() == self.queries.len()
            && self.opened.iter().all(|o| o.len() == steps.len() && o.iter().zip(&steps).all(|(v, &s)| v.len() == 1 << s));
        ok.then(|| FoldShape { column_log: self.column_log, steps, n_queries: self.queries.len() })
    }
    pub(super) fn mix_into(&self, ch: &mut impl Channel) {
        ch.mix_u32s(&[self.column_log, self.queries.len() as u32]);
        ch.mix_u32s(&self.queries.iter().map(|&q| q as u32).collect_vec());
        ch.mix_felts(&self.alphas);
        for o in &self.opened {
            for v in o {
                ch.mix_felts(v);
            }
        }
        ch.mix_felts(&[self.last]);
    }
}

/// The opened leaves of every FRI layer's Merkle tree, written from the fold statement alone: layer k's tree holds the
/// layer's values, four to a leaf when stwo packs them (a domain of at least four values and a step above one), and
/// each query opens the leaves of its whole subset. The roots are zero: the caller links them to the transcript's
/// layer mixes (FriDraws::root_ops). None when the statement has no shape.
// INVARIANT: the VERIFIER writes these openings from the values the fold folds; it never reads them from a bundle. They
// are what ties each folded value to the layer commitment its alpha was drawn after: without them a prover folds any
// values it likes, because the fold by itself only relates one layer to the next.
pub fn fri_opens(st: &FoldStatement, config: FriConfig) -> Option<Vec<super::chain::Opening>> {
    let shape = st.shape(config)?;
    let (mut log, mut below) = (st.column_log, 0u32);
    let mut out = vec![];
    for (k, &step) in shape.steps.iter().enumerate() {
        let leaf_log = if log >= LOG_PACKED_LEAF_SIZE && step > 1 { LOG_PACKED_LEAF_SIZE } else { 0 };
        let mut queries = vec![];
        for (q, opened) in st.queries.iter().zip(&st.opened) {
            let first = ((q >> below) >> step) << (step - leaf_log);
            for (j, leaf) in opened[k].chunks(1 << leaf_log).enumerate() {
                queries.push(((first + j) as u32, leaf.iter().flat_map(|v| v.to_m31_array()).map(|m| m.0).collect()));
            }
        }
        out.push(super::chain::Opening { root: [0; 8], height: log - leaf_log, queries });
        log -= step;
        below += step;
    }
    Some(out)
}

/// TEST ONLY: a dishonest witness.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tamper {
    None,
    /// the first add row of query 0 uses the other bit (its point follows it consistently)
    FlipBit,
    /// one butterfly divides by a twiddle that is not 1/z
    WrongTwiddle,
    /// one butterfly's output is not f0 + f1 + a*d
    WrongFold,
    /// stage 12: one butterfly row, or one point row, made dishonest (RowTamper)
    Bfly(RowTamper),
    Point(RowTamper),
    /// stage 12: butterfly row r's twiddle constant is not the shape's, its z/t/d/g re-made consistently with it
    BShape(usize),
}

/// TEST ONLY (#247 stage 12): a row of a family whose shape columns are witness, made dishonest.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RowTamper {
    /// row r laid out as padding
    Pad(usize),
    /// row r marked padding but still linking
    Free(usize),
    /// row r a copy of row r - 1 (its id and tuple twice)
    Dup(usize),
    /// row r claiming row r + 1's id
    Id(usize),
    /// a padding row (linking nothing, consuming no tuple) inserted before row r, carrying row r - 1's id and passing
    /// its values through, so row r's own constraints and its id step still hold. Harmless where no row reads its
    /// neighbour; a point row continuing from it would continue from a row no tuple holds to the shape.
    Splice(usize),
    /// point rows only: the first add row at or after r whose bit is 0 gets other (u, w). They multiply the bit, so
    /// every constraint and every TB/TQ entry still holds; only the shape tuple, which the verifier makes from the
    /// honest shape, holds the constants to it.
    Shape(usize),
}
/// `splice` makes the inserted row from its predecessor.
fn row_tamper<const N: usize>(
    rows: &mut Vec<[BaseField; N]>, t: RowTamper, pad: [BaseField; N], id: usize, real: usize, splice: impl Fn(&[BaseField; N]) -> [BaseField; N],
) {
    match t {
        RowTamper::Pad(r) => rows[r] = pad,
        RowTamper::Free(r) => rows[r][real] = BaseField::zero(),
        RowTamper::Dup(r) => rows[r] = rows[r - 1],
        RowTamper::Id(r) => rows[r][id] = f(r as u32 + 1),
        RowTamper::Splice(r) => {
            let mut s = splice(&rows[r - 1]);
            s[id] = rows[r - 1][id];
            rows.insert(r, s);
        }
        RowTamper::Shape(_) => unreachable!("point rows only (pt_rows); a butterfly constant is Tamper::BShape"),
    }
}

#[derive(Default)]
struct Walk {
    prow: Vec<[BaseField; NPP]>,
    ptr: Vec<[BaseField; NTP]>,
    brow: Vec<[BaseField; NPB]>,
    btr: Vec<[BaseField; NTB]>,
}

/// The rows of both components in order. Preprocessed rows depend on the shape only; trace rows need the statement.
fn walk(shape: &FoldShape, st: Option<&FoldStatement>, tamper: Tamper) -> Walk {
    let mut w = Walk::default();
    let z = BaseField::zero();
    let one = BaseField::one();
    for qi in 0..shape.n_queries {
        for (k, &step) in shape.steps.iter().enumerate() {
            let off: u32 = shape.steps[..k].iter().sum();
            let log_k = shape.column_log - off;
            let circle = k == 0;
            // the layer's domain: the canonic circle domain's half coset (every subset start has its low bit clear, so
            // its point is never in the conjugate half), or stwo's line domain, half_odds of the layer size
            let coset = if circle { CanonicCoset::new(log_k).half_coset() } else { Coset::half_odds(log_k) };
            let qlvl = |lvl: u32| if circle { lvl.saturating_sub(1) } else { lvl };
            let n_bf = |lvl: u32| 1u32 << (step - 1 - lvl);
            let nd = qlvl(step - 1);
            let qmul = |ql: u32| (0..step).filter(|&l| qlvl(l) == ql).map(n_bf).sum::<u32>();
            let ql = st.map(|s| s.queries[qi] >> off).unwrap_or(0);
            let mut p = coset.initial;
            let mut qpts: Vec<CirclePoint<BaseField>> = vec![];
            let n_add = log_k - step;
            let mut pre = [z; NPP];
            pre[P_NS] = one;
            pre[P_FI] = one;
            pre[P_FX] = p.x;
            pre[P_FY] = p.y;
            pre[P_QI] = f(qi as u32);
            pre[P_LAYER] = f(k as u32);
            pre[P_QMUL] = if n_add == 0 { f(qmul(0)) } else { z };
            w.prow.push(pre);
            w.ptr.push([p.x, p.y, z, one, z, p.x, p.y]);
            for (i, b) in (step..log_k).enumerate() {
                let kp = (coset.step_size * (1usize << (log_k - 1 - b))).to_point();
                let mut bit = (ql >> b) & 1 == 1;
                if tamper == Tamper::FlipBit && qi == 0 && k == 0 && i == 0 {
                    bit = !bit;
                }
                let mut pre = [z; NPP];
                pre[P_NS] = one;
                pre[P_U] = kp.x - one;
                pre[P_W] = kp.y;
                pre[P_CONT] = one;
                pre[P_BMUL] = one;
                pre[P_QI] = f(qi as u32);
                pre[P_BIDX] = f(b + off);
                pre[P_LAYER] = f(k as u32);
                pre[P_QMUL] = if i + 1 == n_add as usize { f(qmul(0)) } else { z };
                w.prow.push(pre);
                let m = if bit { kp } else { CirclePoint { x: one, y: z } };
                let out = p + m;
                w.ptr.push([p.x, p.y, if bit { one } else { z }, m.x, m.y, out.x, out.y]);
                p = out;
            }
            qpts.push(p);
            for i in 1..=nd {
                let mut pre = [z; NPP];
                pre[P_S] = one;
                pre[P_CONT] = one;
                pre[P_QI] = f(qi as u32);
                pre[P_LAYER] = f(k as u32);
                pre[P_QMUL] = f(qmul(i));
                pre[P_QLVL] = f(i);
                w.prow.push(pre);
                let out = p + p;
                w.ptr.push([p.x, p.y, z, p.x, p.y, out.x, out.y]);
                p = out;
                qpts.push(p);
            }

            let alpha = st.map(|s| s.alphas[k]).unwrap_or_else(SecureField::zero);
            let mut vals: Vec<SecureField> = st.map(|s| s.opened[qi][k].clone()).unwrap_or_else(|| vec![SecureField::zero(); 1 << step]);
            let mut a = alpha;
            for lvl in 0..step {
                let q = qpts[qlvl(lvl) as usize];
                let mut next = vec![];
                for o in 0..n_bf(lvl) as usize {
                    let (a1, a2) = if circle && lvl == 0 {
                        // the circle fold: y of P + g*bitrev(2o), g the generator of the subset's half coset
                        let c = (CirclePointIndex::subgroup_gen(step - 1) * bit_reverse_index(2 * o, step)).to_point();
                        (c.y, c.x)
                    } else {
                        // a line fold at level l of n: x of 2^l (P + g_n*bitrev(2o, n-l)) = x of Q_l + 2^l g_n*bitrev(..)
                        let n = if circle { step - 1 } else { step };
                        let l = if circle { lvl - 1 } else { lvl };
                        let c = ((CirclePointIndex::subgroup_gen(n) * bit_reverse_index(2 * o, n - l)) * (1usize << l)).to_point();
                        (c.x, -c.y)
                    };
                    let last = lvl + 1 == step;
                    w.brow.push([a1, a2, f(qi as u32), f(k as u32), f(lvl), f(o as u32), f(qlvl(lvl)), one, if last { z } else { one }, if last { one } else { z }]);
                    let zz = q.x * a1 + q.y * a2;
                    let mut t = if st.is_some() { zz.inverse() } else { z };
                    if tamper == Tamper::WrongTwiddle && qi == 1 && k == 1 && lvl == 1 && o == 0 {
                        t += one;
                    }
                    let (f0, f1) = (vals[2 * o], vals[2 * o + 1]);
                    let d = (f0 - f1) * t;
                    let mut g = f0 + f1 + a * d;
                    if tamper == Tamper::WrongFold && qi == 2 && k == 0 && lvl == 2 && o == 1 {
                        g += SecureField::one();
                    }
                    next.push(g);
                    let row: Vec<BaseField> = chain![qm(f0), qm(f1), [q.x, q.y, zz, t], qm(d), qm(a), qm(g)].collect();
                    w.btr.push(row.try_into().unwrap());
                }
                vals = next;
                a = a * a;
            }
        }
    }
    w
}

fn logs(w: &Walk) -> (u32, u32) {
    let lg = |n: usize| (n.next_power_of_two().trailing_zeros()).max(LOG_N_LANES);
    (lg(w.prow.len()), lg(w.brow.len()))
}
fn pad_p() -> [BaseField; NPP] {
    let mut p = [BaseField::zero(); NPP];
    p[P_NS] = BaseField::one();
    p
}
fn pad_b() -> [BaseField; NPB] {
    let mut p = [BaseField::zero(); NPB];
    p[B_A1] = BaseField::one();
    p
}
fn pad_bt() -> [BaseField; NTB] {
    let mut t = [BaseField::zero(); NTB];
    t[8] = BaseField::one(); // qx
    t[10] = BaseField::one(); // z
    t[11] = BaseField::one(); // t
    t
}
fn pad_pt() -> [BaseField; NTP] {
    let mut t = [BaseField::zero(); NTP];
    t[3] = BaseField::one(); // mx
    t
}

/// stage 12: a butterfly's base row, its shape columns, id, real and values.
fn bf_row(p: &[BaseField; NPB], id: u32, real: bool, t: &[BaseField; NTB]) -> [BaseField; NBF] {
    let mut r = [BaseField::zero(); NBF];
    r[..NPB].copy_from_slice(p);
    r[B_ID] = f(id);
    r[B_REAL] = if real { BaseField::one() } else { BaseField::zero() };
    r[B_T..].copy_from_slice(t);
    r
}
/// A padding row: real = 0, no multiplicity, z = t = 1 so its arithmetic holds.
fn pad_bf() -> [BaseField; NBF] {
    bf_row(&pad_b(), 0, false, &pad_bt())
}
/// The butterflies as base rows, row i with id i, and the stage-12 tampers applied.
fn bf_rows(w: &Walk, tamper: Tamper) -> Vec<[BaseField; NBF]> {
    let mut rows = w.brow.iter().zip(&w.btr).enumerate().map(|(i, (p, t))| bf_row(p, i as u32, true, t)).collect_vec();
    let qf = |r: &[BaseField; NBF], i: usize| SecureField::from_m31_array(r[B_T + i..B_T + i + 4].try_into().unwrap());
    match tamper {
        Tamper::Bfly(t) => row_tamper(&mut rows, t, pad_bf(), B_ID, B_REAL, |_| pad_bf()),
        Tamper::BShape(r) => {
            let row = &mut rows[r];
            row[B_A1] += BaseField::one();
            let z = row[B_T + 8] * row[B_A1] + row[B_T + 9] * row[B_A2];
            let t = z.inverse();
            let (f0, f1, a) = (qf(row, 0), qf(row, 4), qf(row, 16));
            let d = (f0 - f1) * t;
            let g = f0 + f1 + a * d;
            row[B_T + 10] = z;
            row[B_T + 11] = t;
            row[B_T + 12..B_T + 16].copy_from_slice(&qm(d));
            row[B_T + 20..B_T + 24].copy_from_slice(&qm(g));
        }
        _ => {}
    }
    rows
}
/// A butterfly's public tuple: what the verifier produces and what the row consumes.
fn bf_tuple(id: BaseField, p: &[BaseField]) -> [BaseField; SW] {
    let mut t = [BaseField::zero(); SW];
    t[0] = f(BFLY_FAM);
    t[1] = id;
    t[2..2 + NPB].copy_from_slice(&p[..NPB]);
    t
}
/// #247 stage 12: the tuples the verifier produces, one per point row and one per butterfly of the shape. The fold's
/// claimed sums carry MINUS this, so it is added where the fold's sum is closed.
pub(super) fn fold_shape_sum(shape: &FoldShape, sel: &ShapeElements) -> SecureField {
    let w = walk(shape, None, Tamper::None);
    let bf: SecureField = w
        .brow
        .iter()
        .enumerate()
        .map(|(i, p)| <ShapeElements as Relation<BaseField, SecureField>>::combine(sel, &bf_tuple(f(i as u32), p)).inverse())
        .sum();
    bf + pt_shape_sum(&w.prow, FOLD_PT_FAM, sel)
}
/// A butterfly row's entries, (multiplicity, denominator), in the order BflyEval adds them.
fn bf_entries(r: &[BaseField; NBF], el: &FoldElements, sel: &ShapeElements) -> Vec<(BaseField, SecureField)> {
    let p: &[BaseField; NPB] = r[..NPB].try_into().unwrap();
    let t: &[BaseField; NTB] = r[B_T..].try_into().unwrap();
    chain![
        b_entries(p, t).into_iter().map(|(m, tt)| (m, <FoldElements as Relation<BaseField, SecureField>>::combine(el, &tt))),
        [(-r[B_REAL], <ShapeElements as Relation<BaseField, SecureField>>::combine(sel, &bf_tuple(r[B_ID], p)))]
    ]
    .collect()
}
/// The butterflies' LogUp columns: their entries span two relations, so each is combined before pairing.
#[cfg(feature = "prover")]
fn bf_interaction(rows: &[[BaseField; NBF]], log: u32, el: &FoldElements, sel: &ShapeElements) -> (Evals, SecureField) {
    combined_interaction(&in_storage(rows, pad_bf(), log, |r| bf_entries(r, el, sel)), log)
}

/// stage 12: a point row's base row, its shape columns, id, real and values.
fn pt_row(p: &[BaseField; NPP], id: u32, real: bool, t: &[BaseField; NTP]) -> [BaseField; NPF] {
    let mut r = [BaseField::zero(); NPF];
    r[..NPP].copy_from_slice(p);
    r[P_ID] = f(id);
    r[P_REAL] = if real { BaseField::one() } else { BaseField::zero() };
    r[P_T..].copy_from_slice(t);
    r
}
/// A padding row: real = 0, cont = 0, no multiplicity; M = (1, 0), so its out is its in.
fn pad_ptf() -> [BaseField; NPF] {
    pt_row(&pad_p(), 0, false, &pad_pt())
}
/// The point rows (fold or DEEP) as base rows, row i with id i, and the stage-12 tampers applied.
fn pt_rows(prow: &[[BaseField; NPP]], ptr: &[[BaseField; NTP]], log: u32, tamper: Option<RowTamper>) -> Result<Vec<[BaseField; NPF]>, String> {
    let mut rows = prow.iter().zip(ptr).enumerate().map(|(i, (p, t))| pt_row(p, i as u32, true, t)).collect_vec();
    if let Some(t) = tamper {
        // a spliced row passes its predecessor's out through as its own in and out
        let splice = |prev: &[BaseField; NPF]| {
            let mut s = pad_ptf();
            let (ox, oy) = (prev[P_T + 5], prev[P_T + 6]);
            s[P_T..].copy_from_slice(&[ox, oy, BaseField::zero(), BaseField::one(), BaseField::zero(), ox, oy]);
            s
        };
        if let RowTamper::Shape(r) = t {
            let k = (r..rows.len()).find(|&k| rows[k][P_NS] == BaseField::one() && rows[k][P_T + 2] == BaseField::zero())
                .ok_or("no add row with a zero bit")?;
            rows[k][P_U] += BaseField::one();
            rows[k][P_W] += BaseField::one();
        } else {
            row_tamper(&mut rows, t, pad_ptf(), P_ID, P_REAL, splice);
        }
    }
    if rows.len() > 1 << log {
        return Err("no room for the spliced row".into());
    }
    Ok(rows)
}
/// A point row's public tuple under family `fam`.
fn pt_tuple(fam: u32, id: BaseField, p: &[BaseField]) -> [BaseField; SW] {
    let mut t = [BaseField::zero(); SW];
    t[0] = f(fam);
    t[1] = id;
    t[2..2 + NPP].copy_from_slice(&p[..NPP]);
    t
}
fn pt_shape_sum(prow: &[[BaseField; NPP]], fam: u32, sel: &ShapeElements) -> SecureField {
    prow.iter()
        .enumerate()
        .map(|(i, p)| <ShapeElements as Relation<BaseField, SecureField>>::combine(sel, &pt_tuple(fam, f(i as u32), p)).inverse())
        .sum()
}
/// A point row's entries, in the order PointEval adds them.
fn pt_entries(r: &[BaseField; NPF], el: &FoldElements, sel: &ShapeElements, fam: u32) -> Vec<(BaseField, SecureField)> {
    let p: &[BaseField; NPP] = r[..NPP].try_into().unwrap();
    let t: &[BaseField; NTP] = r[P_T..].try_into().unwrap();
    chain![
        p_entries(p, t).into_iter().map(|(m, tt)| (m, <FoldElements as Relation<BaseField, SecureField>>::combine(el, &tt))),
        [(-r[P_REAL], <ShapeElements as Relation<BaseField, SecureField>>::combine(sel, &pt_tuple(fam, r[P_ID], p)))]
    ]
    .collect()
}
#[cfg(feature = "prover")]
fn pt_interaction(rows: &[[BaseField; NPF]], log: u32, el: &FoldElements, sel: &ShapeElements, fam: u32) -> (Evals, SecureField) {
    combined_interaction(&in_storage(rows, pad_ptf(), log, |r| pt_entries(r, el, sel, fam)), log)
}
/// #247 stage 12: the tuples the verifier produces for the DEEP proof's point, W and H rows (its L rows stay preprocessed).
pub(super) fn deep_shape_sum(shape: &DeepShape, sel: &ShapeElements) -> SecureField {
    let w = deep_walk(shape, None, DeepTamper::None);
    let comb = |t: &[BaseField; SW]| <ShapeElements as Relation<BaseField, SecureField>>::combine(sel, t).inverse();
    pt_shape_sum(&w.prow, DEEP_PT_FAM, sel) + w.hrow.iter().enumerate().map(|(i, p)| comb(&h_tuple(f(i as u32), p))).sum::<SecureField>()
        + w.wrow.iter().enumerate().map(|(i, p)| comb(&w_tuple(f(i as u32), p))).sum::<SecureField>()
        + w.lrow.iter().enumerate().map(|(i, p)| comb(&l_tuple(f(i as u32), p))).sum::<SecureField>()
}

/// Every row's entries (logical order, padded with `pad`), in STORAGE order.
fn in_storage<const N: usize, T: Clone>(rows: &[[BaseField; N]], pad: [BaseField; N], log: u32, ent: impl Fn(&[BaseField; N]) -> Vec<T>) -> Vec<Vec<T>> {
    let n = 1usize << log;
    let mut out = vec![vec![]; n];
    for r in 0..n {
        out[pos(r, log)] = ent(rows.get(r).unwrap_or(&pad));
    }
    out
}
/// LogUp columns of entries already combined, (multiplicity, denominator), paired as finalize_logup_in_pairs pairs them.
#[cfg(feature = "prover")]
fn combined_interaction(ent: &[Vec<(BaseField, SecureField)>], log: u32) -> (Evals, SecureField) {
    let mut lg = LogupTraceGenerator::new(log);
    let n_ent = ent[0].len();
    let packed = |vr: usize, j: usize| -> (PackedSecureField, PackedSecureField) {
        let at = |l: usize| ent[(vr << LOG_N_LANES) + l][j];
        (
            PackedSecureField::from_array(std::array::from_fn(|l| SecureField::from(at(l).0))),
            PackedSecureField::from_array(std::array::from_fn(|l| at(l).1)),
        )
    };
    let mut j = 0;
    while j < n_ent {
        let mut col = lg.new_col();
        for vr in 0..(1usize << (log - LOG_N_LANES)) {
            let (n0, d0) = packed(vr, j);
            if j + 1 < n_ent {
                let (n1, d1) = packed(vr, j + 1);
                col.write_frac(vr, n0 * d1 + n1 * d0, d0 * d1);
            } else {
                col.write_frac(vr, n0, d0);
            }
        }
        col.finalize_col();
        j += 2;
    }
    lg.finalize_last()
}

#[cfg(feature = "prover")]
type Evals = Vec<CircleEvaluation<SimdBackend, BaseField, BitReversedOrder>>;
/// Columns of `rows` (logical order, padded with `pad`) in storage order at 2^log rows.
#[cfg(feature = "prover")]
fn cols<const N: usize>(rows: &[[BaseField; N]], pad: [BaseField; N], log: u32) -> Evals {
    let n = 1usize << log;
    let dom = CanonicCoset::new(log).circle_domain();
    (0..N)
        .map(|c| {
            let mut out = vec![BaseField::zero(); n];
            for r in 0..n {
                out[pos(r, log)] = rows.get(r).unwrap_or(&pad)[c];
            }
            CircleEvaluation::new(dom, out.into_iter().collect::<BaseColumn>())
        })
        .collect()
}

pub(super) fn tup(tag: u32, keys: [BaseField; 4], vals: [BaseField; 4]) -> [BaseField; FW] {
    let mut t = [BaseField::zero(); FW];
    t[0] = f(tag);
    t[1..5].copy_from_slice(&keys);
    t[5..9].copy_from_slice(&vals);
    t
}

/// The LogUp entries of a point row, in the order PointEval adds them.
fn p_entries(p: &[BaseField; NPP], t: &[BaseField; NTP]) -> Vec<(BaseField, [BaseField; FW])> {
    let z = BaseField::zero();
    vec![
        (-p[P_BMUL], tup(TB, [p[P_QI], p[P_BIDX], z, z], [t[2], z, z, z])),
        (p[P_QMUL], tup(TQ, [p[P_QI], p[P_LAYER], p[P_QLVL], z], [t[5], t[6], z, z])),
    ]
}
/// The LogUp entries of a butterfly row, in the order BflyEval adds them.
fn b_entries(p: &[BaseField; NPB], t: &[BaseField; NTB]) -> Vec<(BaseField, [BaseField; FW])> {
    let z = BaseField::zero();
    let v = |i: usize| -> [BaseField; 4] { t[i..i + 4].try_into().unwrap() };
    let j0 = p[B_O] + p[B_O];
    vec![
        (-p[B_IN], tup(TV, [p[B_QI], p[B_LAYER], p[B_LVL], j0], v(0))),
        (-p[B_IN], tup(TV, [p[B_QI], p[B_LAYER], p[B_LVL], j0 + BaseField::one()], v(4))),
        (-p[B_IN], tup(TQ, [p[B_QI], p[B_LAYER], p[B_QLVL], z], [t[8], t[9], z, z])),
        (-p[B_IN], tup(TA, [p[B_LAYER], p[B_LVL], z, z], v(16))),
        (p[B_VMUL], tup(TV, [p[B_QI], p[B_LAYER], p[B_LVL] + BaseField::one(), p[B_O]], v(20))),
        (p[B_CMUL], tup(TC, [p[B_QI], p[B_LAYER] + BaseField::one(), z, z], v(20))),
    ]
}

/// `ns` prefixes the preprocessed column ids. #247 stage 11: the shared trace holds the DEEP proof's PointEval AND the
/// fold's; with one id set both would resolve to the first one's columns (the allocator maps an id to one column).
// INVARIANT: every PointEval placed in one allocator has its own `ns`, and its pre ids are made with it. (BflyEval has
// no preprocessed columns since stage 12.)
pub struct PointEval {
    pub log_size: u32,
    pub el: FoldElements,
    pub sel: ShapeElements,
    /// stage 12: the family tag its rows consume tuples under (FOLD_PT_FAM or DEEP_PT_FAM)
    pub fam: u32,
    pub claimed_sum: SecureField,
}
pub struct BflyEval {
    pub log_size: u32,
    pub el: FoldElements,
    pub sel: ShapeElements,
    pub claimed_sum: SecureField,
}
pub type PointComponent = FrameworkComponent<PointEval>;
pub type BflyComponent = FrameworkComponent<BflyEval>;

fn etup<E: EvalAtRow>(tag: u32, keys: [E::F; 4], vals: [E::F; 4]) -> Vec<E::F> {
    chain![[E::F::from(f(tag))], keys, vals].collect()
}

impl FrameworkEval for PointEval {
    fn log_size(&self) -> u32 {
        self.log_size
    }
    fn max_constraint_log_degree_bound(&self) -> u32 {
        self.log_size + 1
    }
    fn evaluate<E: EvalAtRow>(&self, mut e: E) -> E {
        // stage 12: the shape columns are witness, held to the verifier's tuples by the ShapeElements entry below
        let p: Vec<E::F> = (0..NPP).map(|_| e.next_trace_mask()).collect();
        let [idp, id] = e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0]);
        let [realp, real] = e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0]);
        e.add_constraint(real.clone() * (real.clone() - E::F::one()));
        // INVARIANT: a row that consumes no tuple links nothing (as BflyEval)
        for m in [P_BMUL, P_QMUL] {
            e.add_constraint((E::F::one() - real.clone()) * p[m].clone());
        }
        // INVARIANT: a continued row continues from the shape's row before it, not from whichever row is above. Each
        // real row consumes its own (id, shape) once, so a real row above with id - 1 IS that row; without these a
        // padding row (consuming nothing) could sit above it and start the chain from any point it likes.
        e.add_constraint(p[P_CONT].clone() * (id.clone() - idp - E::F::one()));
        e.add_constraint(p[P_CONT].clone() * (E::F::one() - realp));
        let inx = e.next_trace_mask();
        let iny = e.next_trace_mask();
        let bit = e.next_trace_mask();
        let mx = e.next_trace_mask();
        let my = e.next_trace_mask();
        let [oxp, ox] = e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0]);
        let [oyp, oy] = e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0]);
        e.add_constraint(bit.clone() * (bit.clone() - E::F::one()));
        // M: `in` on a doubling row (s), (1,0) + bit*(K - (1,0)) on an add row (ns = 1, u = K.x - 1, w = K.y)
        e.add_constraint(mx.clone() - (p[P_S].clone() * inx.clone() + p[P_NS].clone() + p[P_U].clone() * bit.clone()));
        e.add_constraint(my.clone() - (p[P_S].clone() * iny.clone() + p[P_W].clone() * bit.clone()));
        e.add_constraint(ox.clone() - (inx.clone() * mx.clone() - iny.clone() * my.clone()));
        e.add_constraint(oy.clone() - (inx.clone() * my + iny.clone() * mx));
        // a chain starts at the coset's initial point and every later row continues from the previous row's out
        e.add_constraint(p[P_FI].clone() * inx.clone() - p[P_FX].clone());
        e.add_constraint(p[P_FI].clone() * iny.clone() - p[P_FY].clone());
        e.add_constraint(p[P_CONT].clone() * (inx - oxp));
        e.add_constraint(p[P_CONT].clone() * (iny - oyp));
        let z = || E::F::zero();
        e.add_to_relation(RelationEntry::new(&self.el, -E::EF::from(p[P_BMUL].clone()),
            &etup::<E>(TB, [p[P_QI].clone(), p[P_BIDX].clone(), z(), z()], [bit, z(), z(), z()])));
        e.add_to_relation(RelationEntry::new(&self.el, E::EF::from(p[P_QMUL].clone()),
            &etup::<E>(TQ, [p[P_QI].clone(), p[P_LAYER].clone(), p[P_QLVL].clone(), z()], [ox, oy, z(), z()])));
        let mut st: Vec<E::F> = chain![[E::F::from(f(self.fam)), id], p].collect();
        st.resize(SW, z());
        e.add_to_relation(RelationEntry::new(&self.sel, -E::EF::from(real), &st));
        e.finalize_logup_in_pairs();
        e
    }
}

impl FrameworkEval for BflyEval {
    fn log_size(&self) -> u32 {
        self.log_size
    }
    fn max_constraint_log_degree_bound(&self) -> u32 {
        self.log_size + 1
    }
    fn evaluate<E: EvalAtRow>(&self, mut e: E) -> E {
        // stage 12: the shape columns are witness, held to the verifier's tuples by the ShapeElements entry below
        let p: Vec<E::F> = (0..NPB).map(|_| e.next_trace_mask()).collect();
        let id = e.next_trace_mask();
        let real = e.next_trace_mask();
        e.add_constraint(real.clone() * (real.clone() - E::F::one()));
        // INVARIANT: a row that consumes no tuple links nothing; without this a padding row could yield fold values
        // with any constants it likes
        for m in [B_IN, B_VMUL, B_CMUL] {
            e.add_constraint((E::F::one() - real.clone()) * p[m].clone());
        }
        let mut q4 = || -> [E::F; 4] { std::array::from_fn(|_| e.next_trace_mask()) };
        let f0 = q4();
        let f1 = q4();
        let [qx, qy, z, t] = q4();
        let d = q4();
        let a = q4();
        let g = q4();
        // the twiddle coordinate is linear in the subset point; its inverse is a column
        e.add_constraint(z.clone() - (qx.clone() * p[B_A1].clone() + qy.clone() * p[B_A2].clone()));
        e.add_constraint(z * t.clone() - E::F::one());
        for i in 0..4 {
            e.add_constraint(d[i].clone() - (f0[i].clone() - f1[i].clone()) * t.clone());
        }
        let ef = |v: &[E::F; 4]| E::combine_ef(v.clone());
        e.add_constraint(ef(&g) - (ef(&f0) + ef(&f1) + ef(&a) * ef(&d)));
        let zero = || E::F::zero();
        let one = || E::F::one();
        let j0 = p[B_O].clone() + p[B_O].clone();
        let inm = || -E::EF::from(p[B_IN].clone());
        e.add_to_relation(RelationEntry::new(&self.el, inm(), &etup::<E>(TV, [p[B_QI].clone(), p[B_LAYER].clone(), p[B_LVL].clone(), j0.clone()], f0)));
        e.add_to_relation(RelationEntry::new(&self.el, inm(), &etup::<E>(TV, [p[B_QI].clone(), p[B_LAYER].clone(), p[B_LVL].clone(), j0 + one()], f1)));
        e.add_to_relation(RelationEntry::new(&self.el, inm(), &etup::<E>(TQ, [p[B_QI].clone(), p[B_LAYER].clone(), p[B_QLVL].clone(), zero()], [qx, qy, zero(), zero()])));
        e.add_to_relation(RelationEntry::new(&self.el, inm(), &etup::<E>(TA, [p[B_LAYER].clone(), p[B_LVL].clone(), zero(), zero()], a)));
        e.add_to_relation(RelationEntry::new(&self.el, E::EF::from(p[B_VMUL].clone()),
            &etup::<E>(TV, [p[B_QI].clone(), p[B_LAYER].clone(), p[B_LVL].clone() + one(), p[B_O].clone()], g.clone())));
        e.add_to_relation(RelationEntry::new(&self.el, E::EF::from(p[B_CMUL].clone()),
            &etup::<E>(TC, [p[B_QI].clone(), p[B_LAYER].clone() + one(), zero(), zero()], g)));
        let mut st: Vec<E::F> = chain![[E::F::from(f(BFLY_FAM)), id], p].collect();
        st.resize(SW, zero());
        e.add_to_relation(RelationEntry::new(&self.sel, -E::EF::from(real), &st));
        e.finalize_logup_in_pairs();
        e
    }
}

// stage 12: the point rows' and the butterflies' shapes are both in the base trace (pt_rows, bf_rows), so the fold
// has no preprocessed column left; the tree stays (empty) so the proof keeps stwo's tree layout.
#[cfg(feature = "prover")]
fn pre_tree() -> Evals {
    vec![]
}

pub(super) struct Components {
    point: PointComponent,
    bfly: BflyComponent,
}
impl Components {
    fn new(lp: u32, lb: u32, el: &FoldElements, sel: &ShapeElements, s: &[SecureField]) -> Self {
        Self::new_in(&mut TraceLocationAllocator::default(), (lp, lb), el, sel, s)
    }
    /// #247 stage 11: placed by the shared trace's allocator.
    pub(super) fn new_in(alloc: &mut TraceLocationAllocator, (lp, lb): (u32, u32), el: &FoldElements, sel: &ShapeElements, s: &[SecureField]) -> Self {
        Self {
            point: PointComponent::new(alloc, PointEval { log_size: lp, el: el.clone(), sel: sel.clone(), fam: FOLD_PT_FAM, claimed_sum: s[0] }, s[0]),
            bfly: BflyComponent::new(alloc, BflyEval { log_size: lb, el: el.clone(), sel: sel.clone(), claimed_sum: s[1] }, s[1]),
        }
    }
    pub(super) fn components(&self) -> Vec<&dyn Component> {
        vec![&self.point, &self.bfly]
    }
    #[cfg(feature = "prover")]
    pub(super) fn provers(&self) -> Vec<&dyn ComponentProver<SimdBackend>> {
        vec![&self.point, &self.bfly]
    }
}

/// #247 stage 11: a fold proof's trees as parts, committed beside the chain's, the DEEP proof's and the bridge's in
/// ONE stark (as DeepParts). The fold keeps its own relation, drawn separately from the DEEP proof's FoldElements:
/// both emit TB/TQ entries keyed (query, ...) and with one set of elements a DEEP row could consume a fold row's yield.
#[cfg(feature = "prover")]
pub(super) struct FoldParts {
    pub(super) ls: (u32, u32),
    pub(super) pre: Evals,
    pub(super) base: Evals,
    pt: Vec<[BaseField; NPF]>,
    bf: Vec<[BaseField; NBF]>,
}
#[cfg(feature = "prover")]
pub(super) fn fold_parts(st: &FoldStatement, fri: FriConfig, tamper: Tamper) -> Result<FoldParts, String> {
    let shape = st.shape(fri).ok_or("the statement is not one FRI query shape")?;
    let w = walk(&shape, Some(st), tamper);
    let (lp, lb) = logs(&w);
    let pt = pt_rows(&w.prow, &w.ptr, lp, if let Tamper::Point(t) = tamper { Some(t) } else { None })?;
    let bf = bf_rows(&w, tamper);
    let base = chain![cols(&pt, pad_ptf(), lp), cols(&bf, pad_bf(), lb)].collect_vec();
    Ok(FoldParts { ls: (lp, lb), pre: pre_tree(), base, pt, bf })
}
#[cfg(feature = "prover")]
impl FoldParts {
    pub(super) fn inter(&self, el: &FoldElements, sel: &ShapeElements) -> (Evals, Vec<SecureField>) {
        let (lp, lb) = self.ls;
        let (ip, sp) = pt_interaction(&self.pt, lp, el, sel, FOLD_PT_FAM);
        let (ib, sb) = bf_interaction(&self.bf, lb, el, sel);
        (chain![ip, ib].collect_vec(), vec![sp, sb])
    }
}
/// What a verifier of the parts needs without a witness: the logs, the preprocessed columns (none since stage 12), and
/// the column sizes.
pub(super) fn fold_verify_parts(shape: &FoldShape) -> ((u32, u32), Vec<super::pre_root::Column>, TreeVec<Vec<u32>>) {
    let w = walk(shape, None, Tamper::None);
    let (lp, lb) = logs(&w);
    ((lp, lb), vec![], log_sizes(lp, lb))
}
/// The fold's public terms, for a verifier closing them in a shared sum.
pub(super) fn fold_public_sum(st: &FoldStatement, shape: &FoldShape, el: &FoldElements) -> SecureField {
    public_sum(st, shape, el)
}

fn log_sizes(lp: u32, lb: u32) -> TreeVec<Vec<u32>> {
    let el = FoldElements::dummy();
    let ip = PointEval { log_size: lp, el: el.clone(), sel: ShapeElements::dummy(), fam: 0, claimed_sum: SecureField::zero() }.evaluate(stwo_constraint_framework::InfoEvaluator::empty());
    let ib = BflyEval { log_size: lb, el, sel: ShapeElements::dummy(), claimed_sum: SecureField::zero() }
        .evaluate(stwo_constraint_framework::InfoEvaluator::empty());
    let mut out = TreeVec::concat_cols([ip.mask_offsets.as_cols_ref().map_cols(|_| lp), ib.mask_offsets.as_cols_ref().map_cols(|_| lb)].into_iter());
    out[PREPROCESSED_TRACE_IDX] = vec![];
    out
}

#[cfg(feature = "prover")]
fn twiddles_for(lp: u32, lb: u32, config: PcsConfig) -> stwo::prover::poly::twiddles::TwiddleTree<SimdBackend> {
    SimdBackend::precompute_twiddles(CanonicCoset::new(lp.max(lb) + 1 + config.fri_config.log_blowup_factor).circle_domain().half_coset)
}

/// #247 step 2b: on stable, through blake::pre_root. The fold commits an empty preprocessed tree (the lone empty leaf);
/// prove_fold commits it through the prover, so an honest verify_fold proves the two agree.
pub fn preprocessed_root(shape: &FoldShape, config: PcsConfig) -> super::pre_root::Hash {
    super::pre_root::root(&fold_verify_parts(shape).1, config)
}

#[derive(Clone)]
pub struct FoldProof {
    pub sums: Vec<SecureField>,
    pub stark: StarkProof<Blake2sMerkleHasher>,
}

/// Prove that every query of `st` folds to the last layer's constant. `fri` is the FRI config the statement was
/// made under (its fold widths); `config` the config of this proof.
#[cfg(feature = "prover")]
pub fn prove_fold(st: &FoldStatement, fri: FriConfig, config: PcsConfig, tamper: Tamper) -> Result<FoldProof, String> {
    let parts = fold_parts(st, fri, tamper)?;
    let (lp, lb) = parts.ls;
    let tw = twiddles_for(lp, lb, config);
    let channel = &mut Blake2sChannel::default();
    config.mix_into(channel);
    st.mix_into(channel);
    let mut cs = CommitmentSchemeProver::<SimdBackend, Blake2sMerkleChannel>::new(config, &tw);
    cs.set_store_polynomials_coefficients();
    let mut tb = cs.tree_builder();
    tb.extend_evals(parts.pre.clone());
    tb.commit(channel);
    let mut tb = cs.tree_builder();
    tb.extend_evals(parts.base.clone());
    tb.commit(channel);
    let el = FoldElements::draw(channel);
    // stage 12: drawn after the base trace, like the fold's elements (verify_fold draws in this order)
    let sel = ShapeElements::draw(channel);
    let (inter, sums) = parts.inter(&el, &sel);
    let mut tb = cs.tree_builder();
    tb.extend_evals(inter);
    channel.mix_felts(&sums);
    tb.commit(channel);
    let comps = Components::new(lp, lb, &el, &sel, &sums);
    let stark = prove::<SimdBackend, Blake2sMerkleChannel>(&comps.provers(), channel, cs).map_err(|e| format!("{e:?}"))?;
    Ok(FoldProof { sums, stark })
}

/// The terms the trace leaves open, closed by the verifier from the statement: it SOURCES every query bit, every
/// opened value at level 0, every alpha power (once per butterfly reading it), and CONSUMES each layer's carry: the
/// opened value at the query's index in the next layer, or the last layer's constant.
fn public_sum(st: &FoldStatement, shape: &FoldShape, el: &FoldElements) -> SecureField {
    let term = |t: [BaseField; FW]| <FoldElements as Relation<BaseField, SecureField>>::combine(el, &t).inverse();
    let z = BaseField::zero();
    let n = |x: usize| f(x as u32);
    let mut s = SecureField::zero();
    let nl = shape.steps.len();
    for (qi, &q) in st.queries.iter().enumerate() {
        for (k, &step) in shape.steps.iter().enumerate() {
            let off: u32 = shape.steps[..k].iter().sum();
            let log_k = shape.column_log - off;
            for b in step..log_k {
                s += term(tup(TB, [n(qi), f(b + off), z, z], [f(((q >> (b + off)) & 1) as u32), z, z, z]));
            }
            for (j, v) in st.opened[qi][k].iter().enumerate() {
                s += term(tup(TV, [n(qi), n(k), z, n(j)], qm(*v)));
            }
            let expect = if k + 1 < nl {
                let off1 = off + step;
                st.opened[qi][k + 1][(q >> off1) & ((1 << shape.steps[k + 1]) - 1)]
            } else {
                st.last
            };
            s -= term(tup(TC, [n(qi), n(k + 1), z, z], qm(expect)));
        }
    }
    for (k, &step) in shape.steps.iter().enumerate() {
        let mut a = st.alphas[k];
        for lvl in 0..step {
            let count = shape.n_queries << (step - 1 - lvl);
            s += term(tup(TA, [n(k), f(lvl), z, z], qm(a))) * SecureField::from(n(count));
            a = a * a;
        }
    }
    s
}

#[derive(Debug)]
pub enum VerifyError {
    Shape,
    Preprocessed,
    Sum,
    Stark(VerificationError),
}

pub fn verify_fold(st: &FoldStatement, fri: FriConfig, proof: FoldProof, config: PcsConfig) -> Result<(), VerifyError> {
    let shape = st.shape(fri).ok_or(VerifyError::Shape)?;
    let w = walk(&shape, None, Tamper::None);
    let (lp, lb) = logs(&w);
    if proof.stark.config != config || proof.sums.len() != 2 || proof.stark.commitments.len() != 4 {
        return Err(VerifyError::Shape);
    }
    if proof.stark.commitments[0] != preprocessed_root(&shape, config) {
        return Err(VerifyError::Preprocessed);
    }
    let channel = &mut Blake2sChannel::default();
    config.mix_into(channel);
    st.mix_into(channel);
    let mut cs = CommitmentSchemeVerifier::<Blake2sMerkleChannel>::new(config);
    let sizes = log_sizes(lp, lb);
    cs.commit(proof.stark.commitments[0], &sizes[0], channel);
    cs.commit(proof.stark.commitments[1], &sizes[1], channel);
    let el = FoldElements::draw(channel);
    let sel = ShapeElements::draw(channel);
    channel.mix_felts(&proof.sums);
    cs.commit(proof.stark.commitments[2], &sizes[2], channel);
    // stage 12: plus the butterflies' shape tuples, which the rows consume
    if proof.sums.iter().copied().sum::<SecureField>() + public_sum(st, &shape, &el) + fold_shape_sum(&shape, &sel) != SecureField::zero() {
        return Err(VerifyError::Sum);
    }
    let comps = Components::new(lp, lb, &el, &sel, &proof.sums);
    verify(&comps.components(), channel, &mut cs, proof.stark).map_err(VerifyError::Stark)
}

/// STAGE 2 (#247): the alphas and the query positions are not the prover's to choose. They are what stwo's FriVerifier
/// draws from the Blake2s channel over the FRI commitments, and chain.rs proves that channel's operations. This reads
/// the FRI segment of a proven transcript (chain::Statement ops and draws, from the op at `at`) in FriVerifier's order:
///   per layer: Mix(root, 8 words), then Draws until one is ACCEPTED: stwo's draw_base_felts retries while any of the
///     8 words is >= 2P, and alpha = the first 4 words reduced mod P;
///   Mix(the last layer's constant, 4 words), then ceil(n_queries / 8) Draws: each word & (2^column_log - 1) is a raw
///     position, the first n_queries of them, sorted and deduplicated (stwo's Queries::new).
/// INVARIANT: the alpha is the FIRST acceptable draw after the root, and nothing but the next root may follow it: a
/// segment that skipped an acceptable draw would let a prover pick its alpha among as many draws as it likes, which is
/// grinding the fold for free.
/// PROTOTYPE: the draws are public terms here (verifier-side); in the recursion the rejection test is a constraint on
/// the chain rows (stage 5) and the segment is linked by LogUp, not parsed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FriDraws {
    /// the op that mixes each layer's root: where record::verify_folded_merged links the layer's tree (fri_opens)
    pub root_ops: Vec<usize>,
    pub alphas: Vec<SecureField>,
    pub queries: Vec<usize>,
    pub last: SecureField,
    /// the op index after the segment
    pub end: usize,
    /// stage 5: the segment's draws from index `first_draw`, with the role each has for stwo (Retry / Felt for the
    /// alpha draws, Bits for the query draws). The chain statement must carry exactly these: its AIR proves each
    /// Felt draw accepted and each Retry draw rejected, so the alphas are stwo's without trusting the draw values.
    pub first_draw: usize,
    pub roles: Vec<super::chain::Role>,
    /// stage 6: the proof-of-work nonce stwo mixed between the last layer and the queries (fri_draws_pow)
    pub nonce: Option<u64>,
    /// the PoW check's n_bits (fri_draws_pow): the verifier compares it with its config's pow_bits
    pub pow_bits: Option<u32>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum LinkError {
    /// the ops are not the FRI segment's shape at this position
    Ops(usize),
    /// a Draw after the accepted one: the segment tried to skip an alpha stwo would have taken
    Skipped(usize),
    /// the chain statement's draw roles are not the segment's
    Roles,
    /// the statement's alphas, queries or last constant are not the drawn ones
    Alphas,
    Queries,
    Last,
    /// a query's first-layer value is not the DEEP proof's answer for it (answers_link)
    Answers,
}

const P2: u32 = 2 * ((1u32 << 31) - 1);

pub fn fri_draws(ops: &[super::chain::TOp], draws: &[[u32; 8]], at: usize, column_log: u32, n_layers: usize, n_queries: usize) -> Result<FriDraws, LinkError> {
    fri_segment(ops, draws, at, column_log, n_layers, n_queries, false)
}

/// The segment as stwo's verify_ex runs it: after the last layer, channel.mix_u64(proof_of_work) = Mix([lo, hi]),
/// then the queries. INVARIANT: the nonce Mix is REQUIRED here, not optional; a transcript without it draws queries
/// stwo never drew.
pub fn fri_draws_pow(ops: &[super::chain::TOp], draws: &[[u32; 8]], at: usize, column_log: u32, n_layers: usize, n_queries: usize) -> Result<FriDraws, LinkError> {
    fri_segment(ops, draws, at, column_log, n_layers, n_queries, true)
}

/// The number of FRI layer roots stwo's FriVerifier mixes for a column on a domain of 2^column_log, from the CONFIG:
/// the first layer folds by fold_step, every inner layer but the last by fold_step, and the last by what is left
/// (1..=fold_step) down to log_last_layer_degree_bound. A layer count read from the proof would be the prover's choice.
pub fn fri_layers(config: &FriConfig, column_log: u32) -> usize {
    let line = column_log - config.log_blowup_factor - config.fold_step;
    1 + (line - config.log_last_layer_degree_bound).div_ceil(config.fold_step) as usize
}

fn fri_segment(ops: &[super::chain::TOp], draws: &[[u32; 8]], at: usize, column_log: u32, n_layers: usize, n_queries: usize, pow: bool) -> Result<FriDraws, LinkError> {
    use super::chain::{Role, TOp};
    // the draw index of op i: the Draws before it
    let mut di = ops[..at.min(ops.len())].iter().filter(|o| **o == TOp::Draw).count();
    let mut i = at;
    let mut out = FriDraws { root_ops: vec![], alphas: vec![], queries: vec![], last: SecureField::zero(), end: 0, first_draw: di, roles: vec![], nonce: None, pow_bits: None };
    for _ in 0..n_layers {
        match ops.get(i) {
            Some(TOp::Mix(w)) if w.len() == 8 => out.root_ops.push(i),
            _ => return Err(LinkError::Ops(i)),
        }
        i += 1;
        loop {
            if ops.get(i) != Some(&TOp::Draw) {
                return Err(LinkError::Ops(i));
            }
            let d = draws.get(di).ok_or(LinkError::Ops(i))?;
            i += 1;
            di += 1;
            let ok = d.iter().all(|&x| x < P2);
            out.roles.push(if ok { Role::Felt } else { Role::Retry });
            if ok {
                out.alphas.push(SecureField::from_m31_array(std::array::from_fn(|k| BaseField::reduce(d[k] as u64))));
                break;
            }
        }
        // INVARIANT (above): an accepted draw ends the layer; a further Draw is an attempt to skip it
        if ops.get(i) == Some(&TOp::Draw) {
            return Err(LinkError::Skipped(i));
        }
    }
    match ops.get(i) {
        Some(TOp::Mix(w)) if w.len() == 4 && w.iter().all(|&x| x < (1u32 << 31) - 1) => {
            out.last = SecureField::from_m31_array(std::array::from_fn(|k| f(w[k])))
        }
        _ => return Err(LinkError::Ops(i)),
    }
    i += 1;
    if pow {
        // stage 6e: stwo checks the nonce on the digest after the last layer, then mixes it. INVARIANT: the Pow op and
        // the mixed nonce are the SAME nonce, or the AIR would prove the work of one nonce and draw the queries of another
        let (bits, checked) = match ops.get(i) {
            Some(TOp::Pow(b, n)) => (*b, *n),
            _ => return Err(LinkError::Ops(i)),
        };
        i += 1;
        match ops.get(i) {
            Some(TOp::Mix(w)) if w.len() == 2 && (w[0] as u64 | (w[1] as u64) << 32) == checked => {
                out.nonce = Some(checked);
                out.pow_bits = Some(bits);
            }
            _ => return Err(LinkError::Ops(i)),
        }
        i += 1;
    }
    let mask = (1usize << column_log) - 1;
    let mut raw = vec![];
    while raw.len() < n_queries {
        if ops.get(i) != Some(&TOp::Draw) {
            return Err(LinkError::Ops(i));
        }
        let d = draws.get(di).ok_or(LinkError::Ops(i))?;
        raw.extend(d.iter().map(|&w| w as usize & mask).take(n_queries - raw.len()));
        out.roles.push(Role::Bits);
        i += 1;
        di += 1;
    }
    out.queries = raw.into_iter().sorted().dedup().collect();
    out.end = i;
    Ok(out)
}

/// The chain statement labels the segment's draws as stwo uses them (stage 5): what makes its AIR's rejection
/// constraints apply to exactly the alpha draws.
pub fn check_roles(chain_roles: &[super::chain::Role], d: &FriDraws) -> Result<(), LinkError> {
    if chain_roles.get(d.first_draw..d.first_draw + d.roles.len()) != Some(&d.roles[..]) {
        return Err(LinkError::Roles);
    }
    Ok(())
}

/// The fold statement is the one the transcript drew: its alphas, its queries and its last constant.
pub fn check_link(st: &FoldStatement, d: &FriDraws) -> Result<(), LinkError> {
    if st.alphas != d.alphas {
        return Err(LinkError::Alphas);
    }
    if st.queries != d.queries {
        return Err(LinkError::Queries);
    }
    if st.last != d.last {
        return Err(LinkError::Last);
    }
    Ok(())
}

/// The DEEP proof's answers ARE the fold's first-layer values: per query, the answer equals the opened layer-0 value
/// at the query's slot in its subset (q mod 2^step0). While the two are separate proofs this is what joins them; a
/// DEEP proof of honest answers next to a fold of other first-layer values would otherwise both verify.
// INVARIANT: the same query order on both sides (stwo's), and the slot taken from the query's low bits exactly as the
// DEEP W rows key their TV entry (query, layer 0, level 0, q mod 2^(NJ+1)).
pub fn answers_link(fst: &FoldStatement, ds: &DeepStatement, config: FriConfig) -> Result<(), LinkError> {
    let shape = fst.shape(config).ok_or(LinkError::Queries)?;
    if fst.queries != ds.queries || ds.answers.len() != fst.queries.len() {
        return Err(LinkError::Queries);
    }
    let step0 = shape.steps[0];
    for (qi, &q) in fst.queries.iter().enumerate() {
        let layer0 = &fst.opened[qi][0];
        if layer0.len() != 1 << step0 || layer0[q & ((1 << step0) - 1)] != ds.answers[qi] {
            return Err(LinkError::Answers);
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------------------------
// STAGE 3 (#247): the DEEP quotient. The first FRI layer's value at each query is stwo's fri_answers over the opened
// row, and deep_ref.rs holds the form below to stwo's own output (equal on all 54 queries of a real proof):
//   answer(q) = SUM_i r^i w_{z(i)} f_{c(i)}  -  SUM_z dinv_z(p) (y A_z + B_z),   w_z = cz_z dinv_z(p)
// i runs over the terms in random-power order (deep_ref::order), so ONE Horner chain in r covers every column of every
// batch, and the per-query work outside it is one CM31 inverse per batch.
//   * POINT rows (PointEval, unchanged): the query's own point over bits 1..L-1, keyed layer DL, read by every W row.
//   * W rows, per (query, batch z): y = the point's y, conjugated by bit 0; den = k0 - px*iy + y*ix (z's constants,
//     LINEAR in the point); den * dinv = 1; w = cz*dinv (emitted for the H rows, once per term of z); the constant part
//     accumulated over the query's batches; the last row reads the Horner end and emits answer = h - acc as the fold's
//     TV entry (query, layer 0, level 0, q mod 16), the index taken from the query's low bits.
//   * H rows, per (query, term) in reverse power order: acc = acc_prev * r + w_{z(i)} * f_{c(i)}.
// PROTOTYPE: the opened values are public TF terms here (stage 4 binds them to the Merkle leaves), and the batch
// constants and r are statement values (stage 6 draws them through the chain).

use stwo::core::fields::cm31::CM31;

pub(super) const TF: u32 = 6; // an opened value: (query, flattened column) -> M31
const TW: u32 = 7; // a batch weight cz * dinv: (query, batch) -> QM31
const TH: u32 = 8; // a query's Horner end: (query) -> QM31
/// the POINT chain key of a query's own point, apart from every fold layer's key
const DL: u32 = 31;
/// the most sample batches a statement may have (one selector column each)
const NB: usize = 16;
/// the low query bits the W row turns into the subset index: the first layer folds by 4 (node_config)
const NJ: usize = 3;
// a W row's shape columns: qi, zi, first, last, twmul, real, then the NB batch selectors
const W_QI: usize = 0;
const W_ZI: usize = 1;
const W_FIRST: usize = 2;
const W_LAST: usize = 3;
const W_TWMUL: usize = 4;
const W_REAL: usize = 5;
const W_SEL: usize = 6;
const NPW: usize = 6 + NB;
const NTW: usize = 35; // px py b0 y den[2] dinv[2] w[4] e[4] acc[4] h[4] jb[3] V[4] A[4]
// #247 stage 12: a W row's shape (PW with `real`, then the NB selectors) is witness, then its id, then its NTW values.
// Every real row CONSUMES (DEEP_W_FAM, id, its shape) on ShapeElements; the verifier produces one per row of the shape.
const W_ID: usize = NPW;
const W_T: usize = NPW + 1;
const NWF: usize = W_T + NTW;
// an H row's shape columns: qi, col, zi, first, last, real
const H_QI: usize = 0;
const H_COL: usize = 1;
const H_ZI: usize = 2;
const H_FIRST: usize = 3;
const H_LAST: usize = 4;
const H_REAL: usize = 5;
const NPH: usize = 6;
const NTH: usize = 9; // f, cw[4], acc[4]
// #247 stage 12: an H row's shape (PH, `real` last) is witness, then its id, then its NTH values. Every real row
// CONSUMES (DEEP_H_FAM, id, its PH) on ShapeElements; the verifier produces one per row of the shape.
const H_ID: usize = NPH;
const H_T: usize = NPH + 1;
const NHF: usize = H_T + NTH;
// STAGE 7c (#247): the LINE rows. A_z and B_z are no longer statement constants: per batch (deep_ref::line_sums)
//   V_z = SUM r^i v_i,  Vbar_z = SUM r^i conj(v_i),  A_z = Vbar_z - V_z,  B_z = c_z V_z - z.y A_z
// over the batch's line terms, v_i a SAMPLED value (the transcript's sampled-values mix, a TS term here). The rows
// are the terms sorted by (batch, power), so ONE pair of accumulators restarts at each batch; the power r^i of the
// row's term comes from a power chain the same rows run in plain row order (row k holds r^k and sources it once).
// The batch's last row emits (V_z, A_z) once per query; each W row consumes its batch's pair and computes
// y A_z + B_z = A_z (y - z.y) + c_z V_z itself.
const TP: u32 = 9; // a power of the DEEP coefficient: (k) -> r^k
const TS: u32 = 10; // a sampled value: (flat index) -> QM31
const TLV: u32 = 11; // a batch's V_z: (batch) -> QM31
const TLA: u32 = 12; // a batch's A_z: (batch) -> QM31
// a LINE row's shape columns: k, ti, vi, zi, first, bstart, bend, real
const L_K: usize = 0;
const L_TI: usize = 1;
const L_VI: usize = 2;
const L_ZI: usize = 3;
const L_FIRST: usize = 4;
const L_BSTART: usize = 5;
const L_BEND: usize = 6;
const L_REAL: usize = 7;
const NPL: usize = 8;
const NTL: usize = 28; // pw[4] tp[4] v[4] c[4] cb[4] V[4] Vb[4]
// #247 stage 12: a LINE row's shape (PL, `real` last) is witness, then its id, then its NTL values. Every real row
// CONSUMES (DEEP_L_FAM, id, its PL) on ShapeElements; the verifier produces one per term of the shape. Only the real
// rows are the shape's: a padding row restarts the power chain (first = 1, pw = 1) and links nothing.
const L_ID: usize = NPL;
const L_T: usize = NPL + 1;
const NLF: usize = L_T + NTL;

#[derive(Clone, Debug)]
pub struct DeepStatement {
    pub lifting_log: u32,
    /// the FRI query positions on the lifting domain (distinct)
    pub queries: Vec<usize>,
    /// per query, every opened column (flattened, stwo's tree order) at that position
    pub rows: Vec<Vec<BaseField>>,
    pub random_coeff: SecureField,
    /// per sample batch: the point z, cz, A_z, B_z (deep_ref::Batch). Stage 7c: A_z and B_z are NOT read by the
    /// proof (the LINE rows compute them from `values`); they stay for deep_link's comparison with stwo.
    pub batches: Vec<(CirclePoint<SecureField>, SecureField, SecureField, SecureField)>,
    /// the terms in random-power order: (flattened column, batch)
    pub terms: Vec<(usize, usize)>,
    /// stage 7c: the sampled values in the transcript's order (deep_ref::flat_values)
    pub values: Vec<SecureField>,
    /// stage 7c: the line terms in the same power order: (index into values, batch) (deep_ref::line_terms)
    pub lterms: Vec<(usize, usize)>,
    /// the claim: the first layer's value at each query
    pub answers: Vec<SecureField>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DeepShape {
    pub lifting_log: u32,
    pub n_queries: usize,
    pub n_cols: usize,
    pub nb: usize,
    pub terms: Vec<(usize, usize)>,
    pub n_values: usize,
    pub lterms: Vec<(usize, usize)>,
}

impl DeepStatement {
    pub fn shape(&self) -> Option<DeepShape> {
        let nq = self.queries.len();
        let nc = self.rows.first()?.len();
        let nb = self.batches.len();
        let ok = (NJ as u32 + 2..=28).contains(&self.lifting_log)
            && nq > 0
            && self.queries.iter().all(|&q| q < 1 << self.lifting_log)
            && self.queries.iter().all_unique()
            && self.rows.len() == nq
            && self.rows.iter().all(|r| r.len() == nc)
            && self.answers.len() == nq
            && (1..=NB).contains(&nb)
            && !self.terms.is_empty()
            && self.terms.iter().all(|&(c, z)| c < nc && z < nb)
            // a batch point equal to its conjugate has no line through it (stwo asserts the same)
            && self.batches.iter().all(|(z, ..)| z.y.1 != CM31::zero() || z.x.1 != CM31::zero())
            // stage 7c: one line term per Horner term, in the same power order, and every batch has one (its last
            // row is what emits (V_z, A_z) for the W rows)
            && !self.values.is_empty()
            && self.lterms.len() == self.terms.len()
            && self.lterms.iter().zip(&self.terms).all(|(&(v, z), &(_, tz))| v < self.values.len() && z == tz)
            && (0..nb).all(|b| self.lterms.iter().any(|t| t.1 == b));
        ok.then(|| DeepShape {
            lifting_log: self.lifting_log,
            n_queries: nq,
            n_cols: nc,
            nb,
            terms: self.terms.clone(),
            n_values: self.values.len(),
            lterms: self.lterms.clone(),
        })
    }
    pub(super) fn mix_into(&self, ch: &mut impl Channel) {
        ch.mix_u32s(&[self.lifting_log, self.queries.len() as u32, self.rows[0].len() as u32, self.batches.len() as u32]);
        ch.mix_u32s(&self.queries.iter().map(|&q| q as u32).collect_vec());
        ch.mix_u32s(&self.terms.iter().flat_map(|&(c, z)| [c as u32, z as u32]).collect_vec());
        ch.mix_felts(&[self.random_coeff]);
        // INVARIANT (7c): A_z and B_z are not mixed and not read; what fixes them is `values` through the LINE rows
        for (z, cz, ..) in &self.batches {
            ch.mix_felts(&[z.x, z.y, *cz]);
        }
        ch.mix_u32s(&[self.values.len() as u32]);
        ch.mix_u32s(&self.lterms.iter().flat_map(|&(v, z)| [v as u32, z as u32]).collect_vec());
        ch.mix_felts(&self.values);
        for r in &self.rows {
            ch.mix_u32s(&r.iter().map(|v| v.0).collect_vec());
        }
        ch.mix_felts(&self.answers);
    }
    /// per batch: k0 = Re z.x * Im z.y - Re z.y * Im z.x, Im z.x, Im z.y; den(p) = k0 - p.x Im z.y + p.y Im z.x
    fn lines(&self) -> Vec<(CM31, CM31, CM31)> {
        self.batches.iter().map(|(z, ..)| (z.x.0 * z.y.1 - z.y.0 * z.x.1, z.x.1, z.y.1)).collect()
    }
}

/// stwo's inputs to fri_answers, as a DEEP statement claiming stwo's answers.
pub fn deep_statement(inp: &super::deep_ref::DeepInputs) -> Option<DeepStatement> {
    let bs = super::deep_ref::batches(inp);
    let terms = super::deep_ref::order(inp, &bs)?;
    let lterms = super::deep_ref::line_terms(inp, &bs)?;
    Some(DeepStatement {
        values: super::deep_ref::flat_values(inp),
        lterms,
        lifting_log: inp.lifting_log,
        queries: inp.positions.clone(),
        rows: inp.rows.clone(),
        random_coeff: inp.random_coeff,
        batches: bs.iter().map(|b| (b.z, b.cz, b.a, b.b)).collect(),
        terms,
        answers: inp.stwo.clone(),
    })
}

/// TEST ONLY: a dishonest DEEP witness.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DeepTamper {
    None,
    /// query 0's point chain takes the other bit 1 (its point follows it consistently)
    FlipBit,
    /// one batch's dinv is not the inverse of its denominator
    WrongInverse,
    /// one Horner step adds one
    WrongHorner,
    /// one LINE row's product r^i v_i is off by one (the batch's A_z, B_z follow it)
    WrongLine,
    /// one LINE row takes the power of another term
    WrongPower,
    /// stage 12: one point row made dishonest
    Point(RowTamper),
    /// stage 12: one H row made dishonest
    H(RowTamper),
    /// stage 12: one W row made dishonest
    W(RowTamper),
    /// stage 12: one LINE row made dishonest
    L(RowTamper),
}

#[derive(Default)]
struct DeepWalk {
    lrow: Vec<[BaseField; NPL]>,
    ltr: Vec<[BaseField; NTL]>,
    prow: Vec<[BaseField; NPP]>,
    ptr: Vec<[BaseField; NTP]>,
    wrow: Vec<[BaseField; NPW]>,
    wtr: Vec<[BaseField; NTW]>,
    hrow: Vec<[BaseField; NPH]>,
    htr: Vec<[BaseField; NTH]>,
}

fn deep_walk(shape: &DeepShape, st: Option<&DeepStatement>, tamper: DeepTamper) -> DeepWalk {
    let mut w = DeepWalk::default();
    let z = BaseField::zero();
    let one = BaseField::one();
    let l = shape.lifting_log;
    let n = shape.terms.len();
    let count_z = |b: usize| shape.terms.iter().filter(|t| t.1 == b).count() as u32;
    let lines = st.map(|s| s.lines()).unwrap_or_default();
    // LINE rows: the line terms sorted by (batch, power); row k also runs the power chain r^k in plain row order
    let r = st.map(|s| s.random_coeff).unwrap_or_else(SecureField::zero);
    let mut sorted: Vec<(usize, usize, usize)> = shape.lterms.iter().enumerate().map(|(i, &(v, zb))| (zb, i, v)).collect();
    sorted.sort();
    let ll = (sorted.len().next_power_of_two().trailing_zeros()).max(LOG_N_LANES);
    let mut pows = vec![SecureField::one()];
    while pows.len() < 1 << ll {
        let p = *pows.last().unwrap() * r;
        pows.push(p);
    }
    let mut vz = vec![SecureField::zero(); shape.nb];
    let mut az = vec![SecureField::zero(); shape.nb];
    let (mut va, mut vba) = (SecureField::zero(), SecureField::zero());
    // stage 12: the shape's rows only; l_rows pads with pad_lf, which restarts the chain rather than running it
    for k in 0..sorted.len() {
        let mut pre = [z; NPL];
        pre[L_K] = f(k as u32);
        pre[L_FIRST] = if k == 0 { one } else { z };
        pre[L_BSTART] = one;
        let mut row = [z; NTL];
        row[0..4].copy_from_slice(&qm(pows[k]));
        if let Some(&(zb, i, vi)) = sorted.get(k) {
            let bstart = k == 0 || sorted[k - 1].0 != zb;
            let bend = k + 1 == sorted.len() || sorted[k + 1].0 != zb;
            pre[L_TI] = f(i as u32);
            pre[L_VI] = f(vi as u32);
            pre[L_ZI] = f(zb as u32);
            pre[L_BSTART] = if bstart { one } else { z };
            pre[L_BEND] = if bend { one } else { z };
            pre[L_REAL] = one;
            let mut tp = pows[i];
            if tamper == DeepTamper::WrongPower && k == 5 {
                tp = pows[(i + 1) % sorted.len()];
            }
            let v = st.map(|s| s.values[vi]).unwrap_or_else(SecureField::zero);
            let mut c = tp * v;
            if tamper == DeepTamper::WrongLine && k == 7 {
                c += SecureField::one();
            }
            let cb = tp * SecureField::from_partial_evals([v.0.0, v.0.1, -v.1.0, -v.1.1].map(SecureField::from));
            if bstart {
                (va, vba) = (c, cb);
            } else {
                (va, vba) = (va + c, vba + cb);
            }
            if bend {
                vz[zb] = va;
                az[zb] = vba - va;
            }
            row[4..8].copy_from_slice(&qm(tp));
            row[8..12].copy_from_slice(&qm(v));
            row[12..16].copy_from_slice(&qm(c));
            row[16..20].copy_from_slice(&qm(cb));
            row[20..24].copy_from_slice(&qm(va));
            row[24..28].copy_from_slice(&qm(vba));
        }
        w.lrow.push(pre);
        w.ltr.push(row);
    }
    for qi in 0..shape.n_queries {
        let q = st.map(|s| s.queries[qi]).unwrap_or(0);
        // the query's point over bits 1..L-1: PointEval's add rows, from the lifting domain's half coset
        let coset = CanonicCoset::new(l).half_coset();
        let mut p = coset.initial;
        let mut pre = [z; NPP];
        pre[P_NS] = one;
        pre[P_FI] = one;
        pre[P_FX] = p.x;
        pre[P_FY] = p.y;
        pre[P_QI] = f(qi as u32);
        pre[P_LAYER] = f(DL);
        w.prow.push(pre);
        w.ptr.push([p.x, p.y, z, one, z, p.x, p.y]);
        for (i, b) in (1..l).enumerate() {
            let kp = (coset.step_size * (1usize << (l - 1 - b))).to_point();
            let mut bit = (q >> b) & 1 == 1;
            if tamper == DeepTamper::FlipBit && qi == 0 && i == 0 {
                bit = !bit;
            }
            let mut pre = [z; NPP];
            pre[P_NS] = one;
            pre[P_U] = kp.x - one;
            pre[P_W] = kp.y;
            pre[P_CONT] = one;
            pre[P_BMUL] = one;
            pre[P_QI] = f(qi as u32);
            pre[P_BIDX] = f(b);
            pre[P_LAYER] = f(DL);
            pre[P_QMUL] = if i + 2 == l as usize { f(shape.nb as u32) } else { z };
            w.prow.push(pre);
            let m = if bit { kp } else { CirclePoint { x: one, y: z } };
            let out = p + m;
            w.ptr.push([p.x, p.y, if bit { one } else { z }, m.x, m.y, out.x, out.y]);
            p = out;
        }
        let b0 = q & 1 == 1;
        let y = if b0 { -p.y } else { p.y };
        // per batch: den, its inverse, the weight and the constant part
        let mut dinvs = vec![];
        let mut ws = vec![];
        for zb in 0..shape.nb {
            let (k0, ix, iy) = lines.get(zb).copied().unwrap_or((CM31::zero(), CM31::zero(), CM31::zero()));
            let den = k0 - CM31::from(p.x) * iy + CM31::from(y) * ix;
            let mut dinv = if st.is_some() { den.inverse() } else { CM31::zero() };
            if tamper == DeepTamper::WrongInverse && qi == 1 && zb == 2 {
                dinv += CM31::from(one);
            }
            dinvs.push((den, dinv));
            ws.push(st.map(|s| s.batches[zb].1.mul_cm31(dinv)).unwrap_or_else(SecureField::zero));
        }
        // the Horner chain, highest power first
        let mut h = SecureField::zero();
        for i in (0..n).rev() {
            let (c, zb) = shape.terms[i];
            let fv = st.map(|s| s.rows[qi][c]).unwrap_or(z);
            h = if i + 1 == n { ws[zb] * fv } else { h * r + ws[zb] * fv };
            if tamper == DeepTamper::WrongHorner && qi == 3 && i == n / 2 {
                h += SecureField::one();
            }
            w.hrow.push([f(qi as u32), f(c as u32), f(zb as u32), if i + 1 == n { one } else { z }, if i == 0 { one } else { z }, one]);
            w.htr.push(chain![[fv], qm(ws[zb]), qm(h)].collect_vec().try_into().unwrap());
        }
        let mut acc = SecureField::zero();
        for zb in 0..shape.nb {
            let (den, dinv) = dinvs[zb];
            // 7c: y A_z + B_z from the LINE rows' (V_z, A_z), never from the statement's A, B
            let e = st.map(|s| az[zb] * (SecureField::from(y) - s.batches[zb].0.y) + s.batches[zb].1 * vz[zb]).unwrap_or_else(SecureField::zero);
            acc += e.mul_cm31(dinv);
            let mut pre = [z; NPW];
            pre[W_QI] = f(qi as u32);
            pre[W_ZI] = f(zb as u32);
            pre[W_FIRST] = if zb == 0 { one } else { z };
            pre[W_LAST] = if zb + 1 == shape.nb { one } else { z };
            pre[W_TWMUL] = f(count_z(zb));
            pre[W_REAL] = one;
            pre[W_SEL + zb] = one;
            w.wrow.push(pre);
            let jb = (1..=NJ).map(|b| if (q >> b) & 1 == 1 { one } else { z });
            let row: Vec<BaseField> = chain![[p.x, p.y, if b0 { one } else { z }, y, den.0, den.1, dinv.0, dinv.1], qm(ws[zb]), qm(e), qm(acc), qm(h), jb, qm(vz[zb]), qm(az[zb])].collect();
            w.wtr.push(row.try_into().unwrap());
        }
    }
    w
}

fn pad_w() -> [BaseField; NPW] {
    let mut p = [BaseField::zero(); NPW];
    p[W_FIRST] = BaseField::one();
    p
}
fn pad_wt() -> [BaseField; NTW] {
    // a padding row's den is 1 (the (1 - real) term), so its dinv is 1
    let mut t = [BaseField::zero(); NTW];
    t[4] = BaseField::one();
    t[6] = BaseField::one();
    t
}
fn pad_h() -> [BaseField; NPH] {
    let mut p = [BaseField::zero(); NPH];
    p[H_FIRST] = BaseField::one();
    p
}
fn pad_ht() -> [BaseField; NTH] {
    [BaseField::zero(); NTH]
}
fn w_row(p: &[BaseField; NPW], id: u32, t: &[BaseField; NTW]) -> [BaseField; NWF] {
    let mut r = [BaseField::zero(); NWF];
    r[..NPW].copy_from_slice(p);
    r[W_ID] = f(id);
    r[W_T..].copy_from_slice(t);
    r
}
/// A padding row: real = 0, first = 1, no selector (its den is the (1 - real) term, 1), no multiplicity.
fn pad_wf() -> [BaseField; NWF] {
    w_row(&pad_w(), 0, &pad_wt())
}
/// The W rows as base rows, row i with id i, and the stage-12 tampers applied.
fn w_rows(w: &DeepWalk, log: u32, tamper: Option<RowTamper>) -> Result<Vec<[BaseField; NWF]>, String> {
    let mut rows = w.wrow.iter().zip(&w.wtr).enumerate().map(|(i, (p, t))| w_row(p, i as u32, t)).collect_vec();
    if let Some(t) = tamper {
        if matches!(t, RowTamper::Shape(_)) {
            return Err("Shape is a point-row tamper".into());
        }
        // a spliced row starts a chain (first = 1) with no selector: den = 1, dinv = 1, cz = z.y = 0, so with y = 1
        // its e = A_z = its predecessor's acc and its acc = e, and the row after it computes what it would have
        let splice = |prev: &[BaseField; NWF]| {
            let mut s = pad_wf();
            let acc: [BaseField; 4] = prev[W_T + 16..W_T + 20].try_into().unwrap();
            s[W_T + 1] = BaseField::one();
            s[W_T + 3] = BaseField::one();
            for o in [12, 16, 31] {
                s[W_T + o..W_T + o + 4].copy_from_slice(&acc);
            }
            s
        };
        row_tamper(&mut rows, t, pad_wf(), W_ID, W_REAL, splice);
    }
    if rows.len() > 1 << log {
        return Err("no room for the spliced row".into());
    }
    Ok(rows)
}
fn w_tuple(id: BaseField, p: &[BaseField]) -> [BaseField; SW] {
    let mut t = [BaseField::zero(); SW];
    t[0] = f(DEEP_W_FAM);
    t[1] = id;
    t[2..2 + NPW].copy_from_slice(&p[..NPW]);
    t
}
#[cfg(feature = "prover")]
fn w_interaction(rows: &[[BaseField; NWF]], log: u32, el: &FoldElements, sel: &ShapeElements) -> (Evals, SecureField) {
    let ent = |r: &[BaseField; NWF]| -> Vec<(BaseField, SecureField)> {
        let p: &[BaseField; NPW] = r[..NPW].try_into().unwrap();
        let t: &[BaseField; NTW] = r[W_T..].try_into().unwrap();
        chain![
            w_entries(p, t).into_iter().map(|(m, tt)| (m, <FoldElements as Relation<BaseField, SecureField>>::combine(el, &tt))),
            [(-r[W_REAL], <ShapeElements as Relation<BaseField, SecureField>>::combine(sel, &w_tuple(r[W_ID], p)))]
        ]
        .collect()
    };
    combined_interaction(&in_storage(rows, pad_wf(), log, ent), log)
}
fn h_row(p: &[BaseField; NPH], id: u32, t: &[BaseField; NTH]) -> [BaseField; NHF] {
    let mut r = [BaseField::zero(); NHF];
    r[..NPH].copy_from_slice(p);
    r[H_ID] = f(id);
    r[H_T..].copy_from_slice(t);
    r
}
/// A padding row: real = 0, first = 1 (its acc is cw * f = 0), no multiplicity.
fn pad_hf() -> [BaseField; NHF] {
    h_row(&pad_h(), 0, &pad_ht())
}
/// The H rows as base rows, row i with id i, and the stage-12 tampers applied.
fn h_rows(w: &DeepWalk, log: u32, tamper: Option<RowTamper>) -> Result<Vec<[BaseField; NHF]>, String> {
    let mut rows = w.hrow.iter().zip(&w.htr).enumerate().map(|(i, (p, t))| h_row(p, i as u32, t)).collect_vec();
    if let Some(t) = tamper {
        if matches!(t, RowTamper::Shape(_)) {
            return Err("Shape is a point-row tamper".into());
        }
        // a spliced row starts a chain (first = 1) whose acc = cw * 1 is its predecessor's acc, so the row after it
        // computes exactly what it would have from the real predecessor
        let splice = |prev: &[BaseField; NHF]| {
            let mut s = pad_hf();
            s[H_FIRST] = BaseField::one();
            s[H_T] = BaseField::one();
            s[H_T + 1..H_T + 5].copy_from_slice(&prev[H_T + 5..H_T + 9]);
            s[H_T + 5..H_T + 9].copy_from_slice(&prev[H_T + 5..H_T + 9]);
            s
        };
        row_tamper(&mut rows, t, pad_hf(), H_ID, H_REAL, splice);
    }
    if rows.len() > 1 << log {
        return Err("no room for the spliced row".into());
    }
    Ok(rows)
}
fn h_tuple(id: BaseField, p: &[BaseField]) -> [BaseField; SW] {
    let mut t = [BaseField::zero(); SW];
    t[0] = f(DEEP_H_FAM);
    t[1] = id;
    t[2..2 + NPH].copy_from_slice(&p[..NPH]);
    t
}
#[cfg(feature = "prover")]
fn h_interaction(rows: &[[BaseField; NHF]], log: u32, el: &FoldElements, sel: &ShapeElements) -> (Evals, SecureField) {
    let ent = |r: &[BaseField; NHF]| -> Vec<(BaseField, SecureField)> {
        let p: &[BaseField; NPH] = r[..NPH].try_into().unwrap();
        let t: &[BaseField; NTH] = r[H_T..].try_into().unwrap();
        chain![
            h_entries(p, t).into_iter().map(|(m, tt)| (m, <FoldElements as Relation<BaseField, SecureField>>::combine(el, &tt))),
            [(-r[H_REAL], <ShapeElements as Relation<BaseField, SecureField>>::combine(sel, &h_tuple(r[H_ID], p)))]
        ]
        .collect()
    };
    combined_interaction(&in_storage(rows, pad_hf(), log, ent), log)
}
fn l_row(p: &[BaseField; NPL], id: u32, t: &[BaseField; NTL]) -> [BaseField; NLF] {
    let mut r = [BaseField::zero(); NLF];
    r[..NPL].copy_from_slice(p);
    r[L_ID] = f(id);
    r[L_T..].copy_from_slice(t);
    r
}
/// A padding row: real = 0, first = bstart = 1, pw = 1 (its power chain restarts), every product zero, no emission.
fn pad_lf() -> [BaseField; NLF] {
    let mut p = [BaseField::zero(); NPL];
    p[L_FIRST] = BaseField::one();
    p[L_BSTART] = BaseField::one();
    let mut t = [BaseField::zero(); NTL];
    t[0] = BaseField::one();
    l_row(&p, 0, &t)
}
/// The LINE rows as base rows, row i with id i, and the stage-12 tampers applied.
fn l_rows(w: &DeepWalk, log: u32, tamper: Option<RowTamper>) -> Result<Vec<[BaseField; NLF]>, String> {
    let mut rows = w.lrow.iter().zip(&w.ltr).enumerate().map(|(i, (p, t))| l_row(p, i as u32, t)).collect_vec();
    if let Some(t) = tamper {
        if matches!(t, RowTamper::Shape(_)) {
            return Err("Shape is a point-row tamper".into());
        }
        // a spliced row starts a chain (first = 1) carrying its predecessor's power and accumulators (bstart = 0,
        // no product), so the row after it computes exactly what it would have from the real predecessor; after
        // row 0 its pw = 1 even satisfies its own restart
        let splice = |prev: &[BaseField; NLF]| {
            let mut s = pad_lf();
            s[L_BSTART] = BaseField::zero();
            s[L_T..L_T + 4].copy_from_slice(&prev[L_T..L_T + 4]);
            s[L_T + 20..L_T + 28].copy_from_slice(&prev[L_T + 20..L_T + 28]);
            s
        };
        row_tamper(&mut rows, t, pad_lf(), L_ID, L_REAL, splice);
    }
    if rows.len() > 1 << log {
        return Err("no room for the spliced row".into());
    }
    Ok(rows)
}
fn l_tuple(id: BaseField, p: &[BaseField]) -> [BaseField; SW] {
    let mut t = [BaseField::zero(); SW];
    t[0] = f(DEEP_L_FAM);
    t[1] = id;
    t[2..2 + NPL].copy_from_slice(&p[..NPL]);
    t
}
#[cfg(feature = "prover")]
fn l_interaction(rows: &[[BaseField; NLF]], log: u32, nq: u32, el: &FoldElements, sel: &ShapeElements) -> (Evals, SecureField) {
    let ent = |r: &[BaseField; NLF]| -> Vec<(BaseField, SecureField)> {
        let p: &[BaseField; NPL] = r[..NPL].try_into().unwrap();
        let t: &[BaseField; NTL] = r[L_T..].try_into().unwrap();
        chain![
            l_entries_nq(p, t, nq).into_iter().map(|(m, tt)| (m, <FoldElements as Relation<BaseField, SecureField>>::combine(el, &tt))),
            [(-r[L_REAL], <ShapeElements as Relation<BaseField, SecureField>>::combine(sel, &l_tuple(r[L_ID], p)))]
        ]
        .collect()
    };
    combined_interaction(&in_storage(rows, pad_lf(), log, ent), log)
}

/// The LogUp entries of a W row, in the order DeepWEval adds them.
fn w_entries(p: &[BaseField; NPW], t: &[BaseField; NTW]) -> Vec<(BaseField, [BaseField; FW])> {
    let z = BaseField::zero();
    let v = |i: usize| -> [BaseField; 4] { t[i..i + 4].try_into().unwrap() };
    let j = t[2] + t[24] * f(2) + t[25] * f(4) + t[26] * f(8);
    let ans: [BaseField; 4] = std::array::from_fn(|k| t[20 + k] - t[16 + k]);
    let mut out = vec![
        (-p[W_REAL], tup(TQ, [p[W_QI], f(DL), z, z], [t[0], t[1], z, z])),
        (-p[W_REAL], tup(TB, [p[W_QI], z, z, z], [t[2], z, z, z])),
        (p[W_TWMUL], tup(TW, [p[W_QI], p[W_ZI], z, z], v(8))),
        (-p[W_LAST], tup(TH, [p[W_QI], z, z, z], v(20))),
        (p[W_LAST], tup(TV, [p[W_QI], z, z, j], ans)),
    ];
    for b in 0..NJ {
        out.push((-p[W_LAST], tup(TB, [p[W_QI], f(b as u32 + 1), z, z], [t[24 + b], z, z, z])));
    }
    out.push((-p[W_REAL], tup(TLV, [p[W_ZI], z, z, z], v(27))));
    out.push((-p[W_REAL], tup(TLA, [p[W_ZI], z, z, z], v(31))));
    out
}
/// The LogUp entries of a LINE row, in the order DeepLEval adds them. `nq` = the queries (each W row of a batch
/// consumes its (V_z, A_z) once).
fn l_entries_nq(p: &[BaseField; NPL], t: &[BaseField; NTL], nq: u32) -> Vec<(BaseField, [BaseField; FW])> {
    let z = BaseField::zero();
    let v = |i: usize| -> [BaseField; 4] { t[i..i + 4].try_into().unwrap() };
    let a: [BaseField; 4] = std::array::from_fn(|k| t[24 + k] - t[20 + k]);
    vec![
        (p[L_REAL], tup(TP, [p[L_K], z, z, z], v(0))),
        (-p[L_REAL], tup(TP, [p[L_TI], z, z, z], v(4))),
        (-p[L_REAL], tup(TS, [p[L_VI], z, z, z], v(8))),
        (p[L_BEND] * f(nq), tup(TLV, [p[L_ZI], z, z, z], v(20))),
        (p[L_BEND] * f(nq), tup(TLA, [p[L_ZI], z, z, z], a)),
    ]
}
/// The LogUp entries of an H row, in the order DeepHEval adds them.
fn h_entries(p: &[BaseField; NPH], t: &[BaseField; NTH]) -> Vec<(BaseField, [BaseField; FW])> {
    let z = BaseField::zero();
    vec![
        (-p[H_REAL], tup(TF, [p[H_QI], p[H_COL], z, z], [t[0], z, z, z])),
        (-p[H_REAL], tup(TW, [p[H_QI], p[H_ZI], z, z], [t[1], t[2], t[3], t[4]])),
        (p[H_LAST], tup(TH, [p[H_QI], z, z, z], [t[5], t[6], t[7], t[8]])),
    ]
}

pub struct DeepWEval {
    pub log_size: u32,
    pub el: FoldElements,
    pub sel: ShapeElements,
    pub claimed_sum: SecureField,
    /// per batch: (k0, Im z.x, Im z.y), then (cz, z.y): A and B are links from the LINE rows (stage 7c)
    pub lines: Vec<(CM31, CM31, CM31)>,
    pub czy: Vec<(SecureField, SecureField)>,
}
pub struct DeepLEval {
    pub log_size: u32,
    pub el: FoldElements,
    pub sel: ShapeElements,
    pub claimed_sum: SecureField,
    pub r: SecureField,
    pub nq: u32,
}
pub type DeepLComponent = FrameworkComponent<DeepLEval>;

impl FrameworkEval for DeepLEval {
    fn log_size(&self) -> u32 {
        self.log_size
    }
    fn max_constraint_log_degree_bound(&self) -> u32 {
        self.log_size + 1
    }
    fn evaluate<E: EvalAtRow>(&self, mut e: E) -> E {
        // stage 12: the shape columns are witness, held to the verifier's tuples by the ShapeElements entry below
        let mut p: Vec<E::F> = (0..L_REAL).map(|_| e.next_trace_mask()).collect();
        let [realp, real_] = e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0]);
        let [idp, id] = e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0]);
        p.push(real_.clone());
        e.add_constraint(real_.clone() * (real_.clone() - E::F::one()));
        // INVARIANT: a row that consumes no tuple emits no batch sum (TP and TS already take +-real)
        e.add_constraint((E::F::one() - real_.clone()) * p[L_BEND].clone());
        // INVARIANT: a continued row (first = 0) continues the power chain AND the batch accumulators from the
        // shape's row before it, not from whichever row is above: a padding row there could hand it any power or
        // partial sum it likes. Only the shape's term 0 has first = 1, so the real rows are ONE chain, ids 0, 1, ..
        let cont = || E::F::one() - p[L_FIRST].clone();
        e.add_constraint(cont() * (id.clone() - idp - E::F::one()));
        e.add_constraint(cont() * (E::F::one() - realp));
        let pm: Vec<[E::F; 2]> = (0..4).map(|_| e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0])).collect();
        let mut q4 = || -> [E::F; 4] { std::array::from_fn(|_| e.next_trace_mask()) };
        let tp = q4();
        let v = q4();
        let c = q4();
        let cb = q4();
        let vm: Vec<[E::F; 2]> = (0..4).map(|_| e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0])).collect();
        let bm: Vec<[E::F; 2]> = (0..4).map(|_| e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0])).collect();
        let one = || E::F::one();
        let zero = || E::F::zero();
        let prev = |m: &[[E::F; 2]]| E::combine_ef([m[0][0].clone(), m[1][0].clone(), m[2][0].clone(), m[3][0].clone()]);
        let cur = |m: &[[E::F; 2]]| -> [E::F; 4] { std::array::from_fn(|k| m[k][1].clone()) };
        let ef = |x: &[E::F; 4]| E::combine_ef(x.clone());
        let (pw, va, vba) = (cur(&pm), cur(&vm), cur(&bm));
        let first = p[L_FIRST].clone();
        let bstart = p[L_BSTART].clone();
        // the power chain in plain row order: r^0 on the first row, then times r (padding rows continue it)
        e.add_constraint(ef(&pw) - E::EF::from(first.clone()) - prev(&pm) * (one() - first) * E::EF::from(self.r));
        // the term's products with its power: r^i v and r^i conj(v), conj(a + b u) = a - b u over CM31
        let vc = [v[0].clone(), v[1].clone(), -v[2].clone(), -v[3].clone()];
        e.add_constraint(ef(&c) - ef(&tp) * ef(&v));
        e.add_constraint(ef(&cb) - ef(&tp) * ef(&vc));
        // the batch's accumulators restart at its first row (INVARIANT: rows sorted by batch; bstart is in the tuple)
        e.add_constraint(ef(&va) - prev(&vm) * (one() - bstart.clone()) - ef(&c));
        e.add_constraint(ef(&vba) - prev(&bm) * (one() - bstart) - ef(&cb));
        let a: [E::F; 4] = std::array::from_fn(|k| vba[k].clone() - va[k].clone());
        let real = || E::EF::from(p[L_REAL].clone());
        let emit = || E::EF::from(p[L_BEND].clone() * f(self.nq));
        let key = |x: E::F| [x, zero(), zero(), zero()];
        e.add_to_relation(RelationEntry::new(&self.el, real(), &etup::<E>(TP, key(p[L_K].clone()), pw)));
        e.add_to_relation(RelationEntry::new(&self.el, -real(), &etup::<E>(TP, key(p[L_TI].clone()), tp)));
        e.add_to_relation(RelationEntry::new(&self.el, -real(), &etup::<E>(TS, key(p[L_VI].clone()), v)));
        e.add_to_relation(RelationEntry::new(&self.el, emit(), &etup::<E>(TLV, key(p[L_ZI].clone()), va)));
        e.add_to_relation(RelationEntry::new(&self.el, emit(), &etup::<E>(TLA, key(p[L_ZI].clone()), a)));
        let mut st: Vec<E::F> = chain![[E::F::from(f(DEEP_L_FAM)), id], p].collect();
        st.resize(SW, zero());
        e.add_to_relation(RelationEntry::new(&self.sel, -E::EF::from(real_), &st));
        e.finalize_logup_in_pairs();
        e
    }
}
pub struct DeepHEval {
    pub log_size: u32,
    pub el: FoldElements,
    pub sel: ShapeElements,
    pub claimed_sum: SecureField,
    pub r: SecureField,
}
pub type DeepWComponent = FrameworkComponent<DeepWEval>;
pub type DeepHComponent = FrameworkComponent<DeepHEval>;

impl FrameworkEval for DeepWEval {
    fn log_size(&self) -> u32 {
        self.log_size
    }
    fn max_constraint_log_degree_bound(&self) -> u32 {
        self.log_size + 1
    }
    fn evaluate<E: EvalAtRow>(&self, mut e: E) -> E {
        // stage 12: the shape columns (with the batch selectors) are witness, held to the verifier's tuples by the
        // ShapeElements entry below
        let mut p: Vec<E::F> = (0..W_REAL).map(|_| e.next_trace_mask()).collect();
        let [realp, wreal] = e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0]);
        p.push(wreal.clone());
        let sel: Vec<E::F> = (0..NB).map(|_| e.next_trace_mask()).collect();
        let [idp, id] = e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0]);
        e.add_constraint(wreal.clone() * (wreal.clone() - E::F::one()));
        // INVARIANT: a row that consumes no tuple links nothing (TQ/TB/TLV/TLA already take -real)
        for m in [W_TWMUL, W_LAST] {
            e.add_constraint((E::F::one() - wreal.clone()) * p[m].clone());
        }
        // INVARIANT: a continued row (first = 0) continues from the shape's row before it, not from whichever row is
        // above: a padding row there could otherwise hand it any accumulator it likes (as PointEval, DeepHEval)
        e.add_constraint((E::F::one() - p[W_FIRST].clone()) * (id.clone() - idp - E::F::one()));
        e.add_constraint((E::F::one() - p[W_FIRST].clone()) * (E::F::one() - realp));
        let px = e.next_trace_mask();
        let py = e.next_trace_mask();
        let b0 = e.next_trace_mask();
        let y = e.next_trace_mask();
        let mut q2 = || -> [E::F; 2] { std::array::from_fn(|_| e.next_trace_mask()) };
        let den = q2();
        let dinv = q2();
        let mut q4 = || -> [E::F; 4] { std::array::from_fn(|_| e.next_trace_mask()) };
        let w = q4();
        let ev = q4();
        let am: Vec<[E::F; 2]> = (0..4).map(|_| e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0])).collect();
        let h: [E::F; 4] = std::array::from_fn(|_| e.next_trace_mask());
        let jb: [E::F; NJ] = std::array::from_fn(|_| e.next_trace_mask());
        let lv: [E::F; 4] = std::array::from_fn(|_| e.next_trace_mask());
        let la: [E::F; 4] = std::array::from_fn(|_| e.next_trace_mask());
        let one = || E::F::one();
        let zero = || E::F::zero();
        e.add_constraint(b0.clone() * (b0.clone() - one()));
        for j in &jb {
            e.add_constraint(j.clone() * (j.clone() - one()));
        }
        // bit 0 picks the conjugate half of the domain: y = py * (1 - 2 b0)
        e.add_constraint(y.clone() - (py.clone() - (b0.clone() + b0.clone()) * py.clone()));
        // the batch's line constants, selected by the row's batch (one selector per batch, preprocessed)
        let mut k = [zero(), zero(), zero(), zero(), zero(), zero()];
        for (zb, (k0, ix, iy)) in self.lines.iter().enumerate() {
            for (c, v) in [k0.0, k0.1, ix.0, ix.1, iy.0, iy.1].into_iter().enumerate() {
                k[c] = k[c].clone() + sel[zb].clone() * v;
            }
        }
        // den = k0 - px*Im z.y + y*Im z.x, LINEAR in the point; (1 - real) makes a padding row's den 1
        e.add_constraint(den[0].clone() - (k[0].clone() - px.clone() * k[4].clone() + y.clone() * k[2].clone() + one() - p[W_REAL].clone()));
        e.add_constraint(den[1].clone() - (k[1].clone() - px.clone() * k[5].clone() + y.clone() * k[3].clone()));
        e.add_constraint(den[0].clone() * dinv[0].clone() - den[1].clone() * dinv[1].clone() - one());
        e.add_constraint(den[0].clone() * dinv[1].clone() + den[1].clone() * dinv[0].clone());
        let dinv_ef = E::combine_ef([dinv[0].clone(), dinv[1].clone(), zero(), zero()]);
        let mut cz = E::EF::zero();
        let mut zy = E::EF::zero();
        for (zb, (c, y0)) in self.czy.iter().enumerate() {
            cz = cz + E::EF::from(*c) * sel[zb].clone();
            zy = zy + E::EF::from(*y0) * sel[zb].clone();
        }
        let ef = |v: &[E::F; 4]| E::combine_ef(v.clone());
        e.add_constraint(ef(&w) - cz.clone() * dinv_ef.clone());
        // 7c: y A_z + B_z = A_z (y - z.y) + c_z V_z, with (V_z, A_z) consumed from the LINE rows below
        e.add_constraint(ef(&ev) - ef(&la) * (E::EF::from(y.clone()) - zy) - cz * ef(&lv));
        let prev = E::combine_ef([am[0][0].clone(), am[1][0].clone(), am[2][0].clone(), am[3][0].clone()]);
        let acc = [am[0][1].clone(), am[1][1].clone(), am[2][1].clone(), am[3][1].clone()];
        e.add_constraint(ef(&acc) - prev * (one() - p[W_FIRST].clone()) - ef(&ev) * dinv_ef);
        let j = b0.clone() + jb[0].clone() * f(2) + jb[1].clone() * f(4) + jb[2].clone() * f(8);
        let ans: [E::F; 4] = std::array::from_fn(|i| h[i].clone() - acc[i].clone());
        let real = || -E::EF::from(p[W_REAL].clone());
        let last = || E::EF::from(p[W_LAST].clone());
        let qi = || p[W_QI].clone();
        e.add_to_relation(RelationEntry::new(&self.el, real(), &etup::<E>(TQ, [qi(), E::F::from(f(DL)), zero(), zero()], [px, py, zero(), zero()])));
        e.add_to_relation(RelationEntry::new(&self.el, real(), &etup::<E>(TB, [qi(), zero(), zero(), zero()], [b0, zero(), zero(), zero()])));
        e.add_to_relation(RelationEntry::new(&self.el, E::EF::from(p[W_TWMUL].clone()), &etup::<E>(TW, [qi(), p[W_ZI].clone(), zero(), zero()], w)));
        e.add_to_relation(RelationEntry::new(&self.el, -last(), &etup::<E>(TH, [qi(), zero(), zero(), zero()], h)));
        e.add_to_relation(RelationEntry::new(&self.el, last(), &etup::<E>(TV, [qi(), zero(), zero(), j], ans)));
        for (b, jbit) in jb.into_iter().enumerate() {
            e.add_to_relation(RelationEntry::new(&self.el, -last(), &etup::<E>(TB, [qi(), E::F::from(f(b as u32 + 1)), zero(), zero()], [jbit, zero(), zero(), zero()])));
        }
        e.add_to_relation(RelationEntry::new(&self.el, real(), &etup::<E>(TLV, [p[W_ZI].clone(), zero(), zero(), zero()], lv)));
        e.add_to_relation(RelationEntry::new(&self.el, real(), &etup::<E>(TLA, [p[W_ZI].clone(), zero(), zero(), zero()], la)));
        let mut st: Vec<E::F> = chain![[E::F::from(f(DEEP_W_FAM)), id], p, sel].collect();
        st.resize(SW, zero());
        e.add_to_relation(RelationEntry::new(&self.sel, -E::EF::from(wreal), &st));
        e.finalize_logup_in_pairs();
        e
    }
}

impl FrameworkEval for DeepHEval {
    fn log_size(&self) -> u32 {
        self.log_size
    }
    fn max_constraint_log_degree_bound(&self) -> u32 {
        self.log_size + 1
    }
    fn evaluate<E: EvalAtRow>(&self, mut e: E) -> E {
        // stage 12: the shape columns are witness, held to the verifier's tuples by the ShapeElements entry below
        let mut p: Vec<E::F> = (0..H_REAL).map(|_| e.next_trace_mask()).collect();
        let [realp, real] = e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0]);
        let [idp, id] = e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0]);
        p.push(real.clone());
        e.add_constraint(real.clone() * (real.clone() - E::F::one()));
        // INVARIANT: a row that consumes no tuple yields no Horner result (TF/TW already take -real)
        e.add_constraint((E::F::one() - real.clone()) * p[H_LAST].clone());
        // INVARIANT: a continued row (first = 0) continues from the shape's row before it, not from whichever row is
        // above: a padding row there could otherwise hand it any accumulator it likes (as PointEval)
        let cont = || E::F::one() - p[H_FIRST].clone();
        e.add_constraint(cont() * (id.clone() - idp - E::F::one()));
        e.add_constraint(cont() * (E::F::one() - realp));
        let fv = e.next_trace_mask();
        let cw: [E::F; 4] = std::array::from_fn(|_| e.next_trace_mask());
        let am: Vec<[E::F; 2]> = (0..4).map(|_| e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0])).collect();
        let prev = E::combine_ef([am[0][0].clone(), am[1][0].clone(), am[2][0].clone(), am[3][0].clone()]);
        let acc = [am[0][1].clone(), am[1][1].clone(), am[2][1].clone(), am[3][1].clone()];
        // one Horner step in r; a chain's first row (the highest power) starts from zero
        e.add_constraint(E::combine_ef(acc.clone()) - prev * (E::F::one() - p[H_FIRST].clone()) * E::EF::from(self.r)
            - E::combine_ef(cw.clone()) * fv.clone());
        let zero = || E::F::zero();
        let used = || -E::EF::from(p[H_REAL].clone());
        e.add_to_relation(RelationEntry::new(&self.el, used(), &etup::<E>(TF, [p[H_QI].clone(), p[H_COL].clone(), zero(), zero()], [fv, zero(), zero(), zero()])));
        e.add_to_relation(RelationEntry::new(&self.el, used(), &etup::<E>(TW, [p[H_QI].clone(), p[H_ZI].clone(), zero(), zero()], cw)));
        e.add_to_relation(RelationEntry::new(&self.el, E::EF::from(p[H_LAST].clone()), &etup::<E>(TH, [p[H_QI].clone(), zero(), zero(), zero()], acc)));
        let mut st: Vec<E::F> = chain![[E::F::from(f(DEEP_H_FAM)), id], p].collect();
        st.resize(SW, zero());
        e.add_to_relation(RelationEntry::new(&self.sel, -E::EF::from(real), &st));
        e.finalize_logup_in_pairs();
        e
    }
}

pub(super) type DeepLogs = (u32, u32, u32, u32);
fn deep_logs(w: &DeepWalk) -> DeepLogs {
    let lg = |n: usize| (n.next_power_of_two().trailing_zeros()).max(LOG_N_LANES);
    (lg(w.prow.len()), lg(w.wrow.len()), lg(w.hrow.len()), lg(w.lrow.len()))
}
/// stage 12: every DEEP row's shape is in the base trace (pt_rows, w_rows, h_rows, l_rows); nothing is preprocessed.
pub(super) fn deep_pre_ids() -> Vec<PreProcessedColumnId> {
    vec![]
}
#[cfg(feature = "prover")]
fn deep_pre_tree(_: &DeepWalk, _: DeepLogs) -> Evals {
    vec![]
}

pub(super) struct DeepComponents {
    point: PointComponent,
    w: DeepWComponent,
    h: DeepHComponent,
    l: DeepLComponent,
}
impl DeepComponents {
    fn new(ls: DeepLogs, el: &FoldElements, sel: &ShapeElements, s: &[SecureField], st: Option<&DeepStatement>) -> Self {
        Self::new_in(&mut TraceLocationAllocator::new_with_preprocessed_columns(&deep_pre_ids()), ls, el, sel, s, st)
    }
    /// #247 stage 8a: placed by another proof's allocator (chain::prove_merged commits these beside the chain's).
    pub(super) fn new_in(alloc: &mut TraceLocationAllocator, (lp, lw, lh, ll): DeepLogs, el: &FoldElements, sel: &ShapeElements, s: &[SecureField], st: Option<&DeepStatement>) -> Self {
        let lines = st.map(|s| s.lines()).unwrap_or_default();
        let czy = st.map(|s| s.batches.iter().map(|b| (b.1, b.0.y)).collect()).unwrap_or_default();
        let r = st.map(|s| s.random_coeff).unwrap_or_else(SecureField::zero);
        let nq = st.map(|s| s.queries.len() as u32).unwrap_or(0);
        Self {
            point: PointComponent::new(alloc, PointEval { log_size: lp, el: el.clone(), sel: sel.clone(), fam: DEEP_PT_FAM, claimed_sum: s[0] }, s[0]),
            w:DeepWComponent::new(alloc, DeepWEval { log_size: lw, el: el.clone(), sel: sel.clone(), claimed_sum: s[1], lines, czy }, s[1]),
            h: DeepHComponent::new(alloc, DeepHEval { log_size: lh, el: el.clone(), sel: sel.clone(), claimed_sum: s[2], r }, s[2]),
            l: DeepLComponent::new(alloc, DeepLEval { log_size: ll, el: el.clone(), sel: sel.clone(), claimed_sum: s[3], r, nq }, s[3]),
        }
    }
    pub(super) fn components(&self) -> Vec<&dyn Component> {
        vec![&self.point, &self.w, &self.h, &self.l]
    }
    #[cfg(feature = "prover")]
    pub(super) fn provers(&self) -> Vec<&dyn ComponentProver<SimdBackend>> {
        vec![&self.point, &self.w, &self.h, &self.l]
    }
}

/// #247 stage 8a: a DEEP proof's trees as parts, for a proof that commits them beside its own in ONE stark (one
/// commitment per tree, one composition, one FRI). `pre`/`base` are trees 0/1; `inter` is tree 2 once the elements
/// are drawn. The DEEP components keep their own relation (FoldElements) until the leaves are bridged.
#[cfg(feature = "prover")]
pub(super) struct DeepParts {
    pub(super) ls: DeepLogs,
    pub(super) pre: Evals,
    pub(super) base: Evals,
    pt: Vec<[BaseField; NPF]>,
    w: Vec<[BaseField; NWF]>,
    h: Vec<[BaseField; NHF]>,
    l: Vec<[BaseField; NLF]>,
    nq: u32,
}
#[cfg(feature = "prover")]
pub(super) fn deep_parts(st: &DeepStatement, tamper: DeepTamper) -> Result<DeepParts, String> {
    let shape = st.shape().ok_or("the statement is not a DEEP shape")?;
    let w = deep_walk(&shape, Some(st), tamper);
    let ls = deep_logs(&w);
    let (lp, lw, lh, ll) = ls;
    let pre = deep_pre_tree(&w, ls);
    let pt = pt_rows(&w.prow, &w.ptr, lp, if let DeepTamper::Point(t) = tamper { Some(t) } else { None })?;
    let h = h_rows(&w, lh, if let DeepTamper::H(t) = tamper { Some(t) } else { None })?;
    let wr = w_rows(&w, lw, if let DeepTamper::W(t) = tamper { Some(t) } else { None })?;
    let l = l_rows(&w, ll, if let DeepTamper::L(t) = tamper { Some(t) } else { None })?;
    let base = chain![cols(&pt, pad_ptf(), lp), cols(&wr, pad_wf(), lw), cols(&h, pad_hf(), lh), cols(&l, pad_lf(), ll)]
        .collect_vec();
    Ok(DeepParts { ls, pre, base, pt, w: wr, h, l, nq: st.queries.len() as u32 })
}
#[cfg(feature = "prover")]
impl DeepParts {
    pub(super) fn inter(&self, el: &FoldElements, sel: &ShapeElements) -> (Evals, Vec<SecureField>) {
        let (lp, lw, lh, ll) = self.ls;
        let (ip, sp) = pt_interaction(&self.pt, lp, el, sel, DEEP_PT_FAM);
        let (iw, sw) = w_interaction(&self.w, lw, el, sel);
        let (ih, sh) = h_interaction(&self.h, lh, el, sel);
        let (il, sl) = l_interaction(&self.l, ll, self.nq, el, sel);
        (chain![ip, iw, ih, il].collect_vec(), vec![sp, sw, sh, sl])
    }
}
/// What a verifier of the parts needs without a witness: the logs, the preprocessed columns (none since stage 12), and
/// the column sizes.
pub(super) fn deep_verify_parts(shape: &DeepShape) -> (DeepLogs, Vec<super::pre_root::Column>, TreeVec<Vec<u32>>) {
    let w = deep_walk(shape, None, DeepTamper::None);
    let ls = deep_logs(&w);
    (ls, vec![], deep_log_sizes(ls))
}

fn deep_log_sizes((lp, lw, lh, ll): DeepLogs) -> TreeVec<Vec<u32>> {
    let el = FoldElements::dummy();
    let z = SecureField::zero();
    let info = stwo_constraint_framework::InfoEvaluator::empty;
    let ip = PointEval { log_size: lp, el: el.clone(), sel: ShapeElements::dummy(), fam: 0, claimed_sum: z }.evaluate(info());
    let iw = DeepWEval { log_size: lw, el: el.clone(), sel: ShapeElements::dummy(), claimed_sum: z, lines: vec![], czy: vec![] }.evaluate(info());
    let ih = DeepHEval { log_size: lh, el: el.clone(), sel: ShapeElements::dummy(), claimed_sum: z, r: z }.evaluate(info());
    let il = DeepLEval { log_size: ll, el, sel: ShapeElements::dummy(), claimed_sum: z, r: z, nq: 0 }.evaluate(info());
    let mut out = TreeVec::concat_cols(
        [
            ip.mask_offsets.as_cols_ref().map_cols(|_| lp),
            iw.mask_offsets.as_cols_ref().map_cols(|_| lw),
            ih.mask_offsets.as_cols_ref().map_cols(|_| lh),
            il.mask_offsets.as_cols_ref().map_cols(|_| ll),
        ]
        .into_iter(),
    );
    out[PREPROCESSED_TRACE_IDX] = vec![];
    out
}

#[cfg(feature = "prover")]
fn deep_twiddles((lp, lw, lh, ll): DeepLogs, config: PcsConfig) -> stwo::prover::poly::twiddles::TwiddleTree<SimdBackend> {
    SimdBackend::precompute_twiddles(CanonicCoset::new(lp.max(lw).max(lh).max(ll) + 1 + config.fri_config.log_blowup_factor).circle_domain().half_coset)
}

/// #247 step 2b: on stable, as fold::preprocessed_root (an empty tree; an honest verify_deep proves the agreement).
pub fn deep_preprocessed_root(shape: &DeepShape, config: PcsConfig) -> super::pre_root::Hash {
    super::pre_root::root(&deep_verify_parts(shape).1, config)
}

/// Prove that every query's first-layer value is the DEEP quotient of its opened row.
#[cfg(feature = "prover")]
pub fn prove_deep(st: &DeepStatement, config: PcsConfig, tamper: DeepTamper) -> Result<FoldProof, String> {
    let parts = deep_parts(st, tamper)?;
    let ls = parts.ls;
    let tw = deep_twiddles(ls, config);
    let channel = &mut Blake2sChannel::default();
    config.mix_into(channel);
    st.mix_into(channel);
    let mut cs = CommitmentSchemeProver::<SimdBackend, Blake2sMerkleChannel>::new(config, &tw);
    cs.set_store_polynomials_coefficients();
    let mut tb = cs.tree_builder();
    tb.extend_evals(parts.pre.clone());
    tb.commit(channel);
    let mut tb = cs.tree_builder();
    tb.extend_evals(parts.base.clone());
    tb.commit(channel);
    let el = FoldElements::draw(channel);
    // stage 12: drawn after the base trace (verify_deep draws in this order)
    let sel = ShapeElements::draw(channel);
    let (inter, sums) = parts.inter(&el, &sel);
    let mut tb = cs.tree_builder();
    tb.extend_evals(inter);
    channel.mix_felts(&sums);
    tb.commit(channel);
    let comps = DeepComponents::new(ls, &el, &sel, &sums, Some(st));
    let stark = prove::<SimdBackend, Blake2sMerkleChannel>(&comps.provers(), channel, cs).map_err(|e| format!("{e:?}"))?;
    Ok(FoldProof { sums, stark })
}

/// The terms the DEEP trace leaves open: it SOURCES every query bit (once per reader: the point chain reads bits
/// 1..L-1, every W row bit 0, the last W row bits 1..NJ) and every opened value (once per term reading its column), and
/// CONSUMES each query's answer at (query, layer 0, level 0, q mod 2^(NJ+1)), the claimed first-layer value.
pub(super) fn deep_public_sum(st: &DeepStatement, shape: &DeepShape, el: &FoldElements) -> SecureField {
    deep_public_sum_with(st, shape, el, true)
}

/// INVARIANT (8c): `cells == false` leaves out exactly the TF tuples bridge::BridgeEval yields (one per opened cell,
/// times its reader count), and nothing else; the merged verifier reads no opened cell.
pub(super) fn deep_public_sum_with(st: &DeepStatement, shape: &DeepShape, el: &FoldElements, cells: bool) -> SecureField {
    let term = |t: [BaseField; FW]| <FoldElements as Relation<BaseField, SecureField>>::combine(el, &t).inverse();
    let z = BaseField::zero();
    let n = |x: usize| f(x as u32);
    let mut per_col = vec![0u32; shape.n_cols];
    for &(c, _) in &shape.terms {
        per_col[c] += 1;
    }
    let mut s = SecureField::zero();
    for (qi, &q) in st.queries.iter().enumerate() {
        for b in 0..shape.lifting_log as usize {
            let readers = if b == 0 { shape.nb } else { 1 + usize::from(b <= NJ) };
            s += term(tup(TB, [n(qi), n(b), z, z], [n((q >> b) & 1), z, z, z])) * SecureField::from(n(readers));
        }
        for (c, &k) in per_col.iter().enumerate() {
            if cells && k > 0 {
                s += term(tup(TF, [n(qi), n(c), z, z], [st.rows[qi][c], z, z, z])) * SecureField::from(f(k));
            }
        }
        s -= term(tup(TV, [n(qi), z, z, n(q & ((1 << (NJ + 1)) - 1))], qm(st.answers[qi])));
    }
    // 7c: every sampled value, once per LINE row reading it (a periodicity term reads its column's last value twice)
    let mut per_val = vec![0u32; shape.n_values];
    for &(v, _) in &shape.lterms {
        per_val[v] += 1;
    }
    for (vi, &k) in per_val.iter().enumerate() {
        if k > 0 {
            s += term(tup(TS, [n(vi), z, z, z], qm(st.values[vi]))) * SecureField::from(f(k));
        }
    }
    s
}

pub fn verify_deep(st: &DeepStatement, proof: FoldProof, config: PcsConfig) -> Result<(), VerifyError> {
    let shape = st.shape().ok_or(VerifyError::Shape)?;
    let w = deep_walk(&shape, None, DeepTamper::None);
    let ls = deep_logs(&w);
    if proof.stark.config != config || proof.sums.len() != 4 || proof.stark.commitments.len() != 4 {
        return Err(VerifyError::Shape);
    }
    if proof.stark.commitments[0] != deep_preprocessed_root(&shape, config) {
        return Err(VerifyError::Preprocessed);
    }
    let channel = &mut Blake2sChannel::default();
    config.mix_into(channel);
    st.mix_into(channel);
    let mut cs = CommitmentSchemeVerifier::<Blake2sMerkleChannel>::new(config);
    let sizes = deep_log_sizes(ls);
    cs.commit(proof.stark.commitments[0], &sizes[0], channel);
    cs.commit(proof.stark.commitments[1], &sizes[1], channel);
    let el = FoldElements::draw(channel);
    let sel = ShapeElements::draw(channel);
    channel.mix_felts(&proof.sums);
    cs.commit(proof.stark.commitments[2], &sizes[2], channel);
    if proof.sums.iter().copied().sum::<SecureField>() + deep_public_sum(st, &shape, &el) + deep_shape_sum(&shape, &sel) != SecureField::zero() {
        return Err(VerifyError::Sum);
    }
    let comps = DeepComponents::new(ls, &el, &sel, &proof.sums, Some(st));
    verify(&comps.components(), channel, &mut cs, proof.stark).map_err(VerifyError::Stark)
}
