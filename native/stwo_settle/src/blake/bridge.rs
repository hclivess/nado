//! #247 stage 8b: THE PRIVATE LEAF BRIDGE. The chain proof reads every opened Merkle leaf as Blake message words, and
//! the DEEP proof reads the same leaves as M31 cells; until now the verifier supplied both sides as public terms. The
//! bridge sources both from ONE witness word, so in the merged proof neither side's terms stay public:
//!   * one row per leaf half-block (the chain's MSGA / MSGB of one hash row): it yields the chain's
//!     (tag, row, 16 limbs) on ChainPubElements, exactly the tuple public_sum puts there for a leaf;
//!   * per real word of the row, (TF, DEEP query, DEEP column, value) on FoldElements, with the DEEP reader count as
//!     its multiplicity: exactly the term deep_public_sum puts there for that cell;
//!   * the word is 31 boolean columns (lo = bits 0..15, hi = bits 16..30) and an inverse witness of (31 - sum bits), so
//!     lo + 2^16 hi is a canonical M31 (never 2^31 - 1, which is 0 as a cell and a different word to Blake) and hi
//!     never reaches 0x8000: the limbs Blake reads and the cell DEEP reads are one number;
//!   * a padded word (blocks() fills a leaf's last block with zeros) is constant 0 and yields no cell.
//! The wiring (which row, which word, which cell) is record::bridge_map. INVARIANT: the yields here are the public terms
//! they replace, term for term; a change to public_sum's leaf tuples or deep_public_sum's TF tuples is a change here.
//!
//! #247 stage 12: the wiring is no longer preprocessed. It follows the inner proof's shape, so a preprocessed root
//! could never be pinned and a stable node would need the prover to rebuild it. The 35 wiring columns are witness
//! columns now, beside a row id, and every real row CONSUMES the public tuple (BRIDGE_FAM, id, its wiring) on
//! ShapeElements with multiplicity `real`; the verifier produces each tuple of bridge_shape once (bridge_shape_sum).
//! So the real rows are exactly the shape's rows, each used once, in whatever order. INVARIANT: every wiring column is
//! in the tuple (a column outside it is free for the prover), `real` is boolean, and a row with real = 0 yields no
//! cell — its chain term already has multiplicity real, and (1 - real) * readers = 0 holds the cell terms.
use std::collections::HashMap;

#[cfg(feature = "prover")]
use itertools::Itertools;
use num_traits::{One, Zero};
use stwo::core::air::Component;
use stwo::core::channel::{Blake2sChannel, Channel};
use stwo::core::fields::FieldExpOps;
use stwo::core::fields::m31::BaseField;
use stwo::core::fields::qm31::SecureField;
use stwo::core::pcs::{CommitmentSchemeVerifier, PcsConfig, TreeVec};
#[cfg(feature = "prover")]
use stwo::core::poly::circle::CanonicCoset;
use stwo::core::proof::StarkProof;
use stwo::core::vcs_lifted::blake2_merkle::{Blake2sMerkleChannel, Blake2sMerkleHasher};
use stwo::core::verifier::verify;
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
    EvalAtRow, FrameworkComponent, FrameworkEval, InfoEvaluator, PREPROCESSED_TRACE_IDX, Relation, RelationEntry,
    TraceLocationAllocator, relation,
};

use super::LOG_N_LANES;
use super::chain::{ChainPubElements, N_PUB, Statement, TAG_MSGA, TAG_MSGB, VerifyError, blocks, leaf_rows, limbs};
use super::fold::{DeepStatement, FW, FoldElements, TF, tup};
#[cfg(feature = "prover")]
use super::path::pos;
use super::record::{InnerShape, bridge_map};

const NW: usize = 8; // words per row: one half of a 16-word block
const NBITS: usize = 31;
const WC: usize = NBITS + 1; // per word: 31 bits, then the inverse of (31 - sum bits)
const NT: usize = NW * WC;
// the wiring: real, tag, chain row, then per word: wreal, DEEP query, DEEP column, DEEP reader count
const NS: usize = 3 + 4 * NW;
const S_REAL: usize = 0;
const S_TAG: usize = 1;
const S_ROW: usize = 2;
const fn p_w(j: usize) -> usize {
    3 + 4 * j
}
// a base row: the wiring, the row id, then the words
const S_ID: usize = NS;
const W0: usize = NS + 1;
const NB: usize = W0 + NT;

/// #247 stage 12: the family tag of a shape tuple, so one family's tuple is never another's.
pub(super) const BRIDGE_FAM: u32 = 1;
/// A shape tuple: the family tag, the row id, and the wiring columns after `real` (which is the multiplicity).
pub(super) const SW: usize = 2 + NS - 1;
relation!(ShapeElements, SW);

#[cfg(feature = "prover")]
type Evals = Vec<CircleEvaluation<SimdBackend, BaseField, BitReversedOrder>>;

fn f(x: u32) -> BaseField {
    BaseField::from_u32_unchecked(x)
}

/// One row's wiring: the chain tag and row, and per word its DEEP cell (query, column, readers) when the word is real.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Half {
    pub tag: u32,
    pub row: u32,
    pub cells: [Option<(u32, u32, u32)>; NW],
}

/// The bridge's rows for a statement pair, from the shapes only (record::bridge_map) and the DEEP reader counts. None
/// when the map is not a bijection between the leaf words and the cells (bridge_map's invariant).
pub fn bridge_shape(st: &Statement, inner: &InnerShape, ds: &DeepStatement) -> Option<Vec<Half>> {
    let map = bridge_map(st, inner)?;
    let dshape = ds.shape()?;
    let mut per_col = vec![0u32; dshape.n_cols];
    for &(c, _) in &dshape.terms {
        *per_col.get_mut(c)? += 1;
    }
    let at: HashMap<(usize, usize), (usize, usize)> = map.iter().map(|&(r, w, q, c)| ((r, w), (q, c))).collect();
    let first = leaf_rows(st)?;
    let mut out = vec![];
    let mut used = 0usize;
    // INVARIANT: the inner proof's PCS trees only, like bridge_map, bridge_words and chain::public_sum_with's `bridged`:
    // the FRI layer trees after them (fold::fri_opens) have public leaves and no DEEP cell
    for (t, o) in st.opens.iter().enumerate().take(inner.column_log_sizes.len()) {
        for (i, (_, vals)) in o.queries.iter().enumerate() {
            for b in 0..blocks(vals).len() {
                let row = first[t][i] + b;
                for (h, tag) in [(0usize, TAG_MSGA), (1, TAG_MSGB)] {
                    let mut cells = [None; NW];
                    for (j, cell) in cells.iter_mut().enumerate() {
                        if b * 16 + h * NW + j < vals.len() {
                            let &(q, c) = at.get(&(row, h * NW + j))?;
                            *cell = Some((q as u32, c as u32, *per_col.get(c)?));
                            used += 1;
                        }
                    }
                    out.push(Half { tag, row: row as u32, cells });
                }
            }
        }
    }
    let cells: usize = ds.rows.iter().map(|r| r.len()).sum();
    (used == map.len() && map.len() == cells && at.len() == map.len()).then_some(out)
}

/// The words of each row, in bridge_shape's order (a padded word is 0).
fn bridge_words(st: &Statement, inner: &InnerShape) -> Vec<[u32; NW]> {
    st.opens
        .iter()
        .take(inner.column_log_sizes.len())
        .flat_map(|o| o.queries.iter())
        .flat_map(|(_, vals)| blocks(vals))
        .flat_map(|blk| [blk[..NW].try_into().unwrap(), blk[NW..].try_into().unwrap()])
        .collect()
}

/// The 31 bit columns of a word. A word at or above 2^31 (never a cell, so never an honest leaf) folds its top bit into
/// bit 30 as 2 or 3, which the boolean constraint refuses: the honest encoding of a dishonest word is refused, and so
/// is every other.
fn bits_of(w: u32) -> [u32; NBITS] {
    std::array::from_fn(|k| if k == NBITS - 1 { w >> 30 } else { (w >> k) & 1 })
}

fn wiring(h: &Half) -> [BaseField; NS] {
    let mut p = [BaseField::zero(); NS];
    p[S_REAL] = f(1);
    p[S_TAG] = f(h.tag);
    p[S_ROW] = f(h.row);
    for (j, c) in h.cells.iter().enumerate() {
        if let Some((q, col, k)) = *c {
            p[p_w(j)..p_w(j) + 4].copy_from_slice(&[f(1), f(q), f(col), f(k)]);
        }
    }
    p
}

/// A shape row's public tuple: what the verifier produces, and what the row consumes.
fn shape_tuple(id: BaseField, s: &[BaseField]) -> [BaseField; SW] {
    let mut t = [BaseField::zero(); SW];
    t[0] = f(BRIDGE_FAM);
    t[1] = id;
    t[2..].copy_from_slice(&s[S_REAL + 1..NS]);
    t
}

/// A base row: its wiring, its id, and its words' bits and inverses.
fn base_row(s: [BaseField; NS], id: u32, words: &[u32; NW]) -> [BaseField; NB] {
    let mut t = [BaseField::zero(); NB];
    t[..NS].copy_from_slice(&s);
    t[S_ID] = f(id);
    for (j, &w) in words.iter().enumerate() {
        let b = bits_of(w);
        for k in 0..NBITS {
            t[W0 + j * WC + k] = f(b[k]);
        }
        let n = f(31) - b.iter().map(|&x| f(x)).sum::<BaseField>();
        // an all-ones word has no inverse: 0 here, and the constraint refuses the row
        t[W0 + j * WC + NBITS] = if n.is_zero() { n } else { n.inverse() };
    }
    t
}
/// A padding row: real = 0, no wiring, zero words.
fn pad_row() -> [BaseField; NB] {
    base_row([BaseField::zero(); NS], 0, &[0; NW])
}

/// A word's limbs from its bit columns, as the AIR reads them.
fn split(t: &[BaseField; NB], j: usize) -> (BaseField, BaseField) {
    let b = &t[W0 + j * WC..W0 + j * WC + NBITS];
    let lo = (0..16).map(|k| b[k] * f(1 << k)).sum::<BaseField>();
    let hi = (16..NBITS).map(|k| b[k] * f(1 << (k - 16))).sum::<BaseField>();
    (lo, hi)
}

/// A row's LogUp entries, (multiplicity, denominator), in the order BridgeEval adds them.
fn entries(t: &[BaseField; NB], pubs: &ChainPubElements, el: &FoldElements, sel: &ShapeElements) -> Vec<(BaseField, SecureField)> {
    let z = BaseField::zero();
    let mut ct = vec![t[S_TAG], t[S_ROW]];
    for j in 0..NW {
        let (lo, hi) = split(t, j);
        ct.extend([lo, hi]);
    }
    ct.resize(N_PUB, z);
    let mut out = vec![(t[S_REAL], <ChainPubElements as Relation<BaseField, SecureField>>::combine(pubs, &ct))];
    for j in 0..NW {
        let (lo, hi) = split(t, j);
        let tt = tup(TF, [t[p_w(j) + 1], t[p_w(j) + 2], z, z], [lo + hi * f(1 << 16), z, z, z]);
        out.push((t[p_w(j) + 3], <FoldElements as Relation<BaseField, SecureField>>::combine(el, &tt)));
    }
    out.push((-t[S_REAL], <ShapeElements as Relation<BaseField, SecureField>>::combine(sel, &shape_tuple(t[S_ID], &t[..NS]))));
    out
}

pub struct BridgeEval {
    pub log_size: u32,
    pub pubs: ChainPubElements,
    pub el: FoldElements,
    pub sel: ShapeElements,
    pub claimed_sum: SecureField,
}
pub type BridgeComponent = FrameworkComponent<BridgeEval>;

impl FrameworkEval for BridgeEval {
    fn log_size(&self) -> u32 {
        self.log_size
    }
    fn max_constraint_log_degree_bound(&self) -> u32 {
        self.log_size + 1
    }
    fn evaluate<E: EvalAtRow>(&self, mut e: E) -> E {
        let s: Vec<E::F> = (0..NS).map(|_| e.next_trace_mask()).collect();
        let id = e.next_trace_mask();
        let one = || E::F::one();
        let zero = || E::F::zero();
        let real = s[S_REAL].clone();
        // INVARIANT (stage 12): real is 0 or 1, and a row that consumes no tuple yields no cell
        e.add_constraint(real.clone() * (real.clone() - one()));
        for j in 0..NW {
            e.add_constraint((one() - real.clone()) * s[p_w(j) + 3].clone());
        }
        let mut ws = vec![];
        for j in 0..NW {
            let b: Vec<E::F> = (0..NBITS).map(|_| e.next_trace_mask()).collect();
            let inv = e.next_trace_mask();
            let mut lo = zero();
            let mut hi = zero();
            let mut n = E::F::from(f(31));
            for (k, bit) in b.iter().enumerate() {
                e.add_constraint(bit.clone() * (bit.clone() - one()));
                if k < 16 {
                    lo = lo + bit.clone() * f(1 << k);
                } else {
                    hi = hi + bit.clone() * f(1 << (k - 16));
                }
                n = n - bit.clone();
            }
            // not all ones: lo + 2^16 hi != 2^31 - 1, so the cell is the word and not the word minus p
            e.add_constraint(n * inv - one());
            let val = lo.clone() + hi.clone() * f(1 << 16);
            // a padded word is the zero blocks() put there
            e.add_constraint((one() - s[p_w(j)].clone()) * val.clone());
            ws.push((lo, hi, val));
        }
        let mut ct = vec![s[S_TAG].clone(), s[S_ROW].clone()];
        for (lo, hi, _) in &ws {
            ct.extend([lo.clone(), hi.clone()]);
        }
        ct.resize(N_PUB, zero());
        e.add_to_relation(RelationEntry::new(&self.pubs, E::EF::from(real.clone()), &ct));
        for (j, (_, _, val)) in ws.into_iter().enumerate() {
            let tt: Vec<E::F> = vec![E::F::from(f(TF)), s[p_w(j) + 1].clone(), s[p_w(j) + 2].clone(), zero(), zero(), val, zero(), zero(), zero()];
            debug_assert_eq!(tt.len(), FW);
            e.add_to_relation(RelationEntry::new(&self.el, E::EF::from(s[p_w(j) + 3].clone()), &tt));
        }
        let mut st: Vec<E::F> = vec![E::F::from(f(BRIDGE_FAM)), id];
        st.extend(s[S_REAL + 1..NS].iter().cloned());
        debug_assert_eq!(st.len(), SW);
        e.add_to_relation(RelationEntry::new(&self.sel, -E::EF::from(real), &st));
        e.finalize_logup_in_pairs();
        e
    }
}

fn log_for(n: usize) -> u32 {
    (n.next_power_of_two().trailing_zeros()).max(LOG_N_LANES)
}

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

#[cfg(feature = "prover")]
fn interaction(tr:&[[BaseField; NB]], log: u32, pubs: &ChainPubElements, el: &FoldElements, sel: &ShapeElements) -> (Evals, SecureField) {
    let n = 1usize << log;
    let pad = pad_row();
    let mut ent = vec![vec![]; n];
    for r in 0..n {
        ent[pos(r, log)] = entries(tr.get(r).unwrap_or(&pad), pubs, el, sel);
    }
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

fn log_sizes(log: u32) -> TreeVec<Vec<u32>> {
    let z = SecureField::zero();
    let info = BridgeEval { log_size: log, pubs: ChainPubElements::dummy(), el: FoldElements::dummy(), sel: ShapeElements::dummy(), claimed_sum: z }
        .evaluate(InfoEvaluator::empty());
    let mut out = info.mask_offsets.as_cols_ref().map_cols(|_| log);
    out[PREPROCESSED_TRACE_IDX] = vec![];
    out
}

#[cfg(feature = "prover")]
fn twiddles(log: u32, config: PcsConfig) -> stwo::prover::poly::twiddles::TwiddleTree<SimdBackend> {
    SimdBackend::precompute_twiddles(CanonicCoset::new(log + 1 + config.fri_config.log_blowup_factor).circle_domain().half_coset)
}

/// #247 stage 12: the tuples the verifier produces, one per row of the shape, from the statement pair alone. A proof's
/// trace consumes each once, so its claimed sum is the public terms it replaces MINUS this.
pub(super) fn bridge_shape_sum(shape: &[Half], sel: &ShapeElements) -> SecureField {
    shape
        .iter()
        .enumerate()
        .map(|(i, h)| <ShapeElements as Relation<BaseField, SecureField>>::combine(sel, &shape_tuple(f(i as u32), &wiring(h))).inverse())
        .sum()
}

/// The terms the bridge replaces, computed the way the verifier computes them today: the leaf tuples of public_sum
/// (from the chain statement's words) and the TF terms of deep_public_sum (from the DEEP statement's cells). The
/// standalone proof's claimed sum must equal this minus the shape tuples: one witness word per pair, so the two sides
/// are the same numbers.
pub fn bridge_public_sum(st: &Statement, ds: &DeepStatement, pubs: &ChainPubElements, el: &FoldElements) -> Option<SecureField> {
    let first = leaf_rows(st)?;
    let mut s = SecureField::zero();
    for (t, o) in st.opens.iter().enumerate() {
        for (i, (_, vals)) in o.queries.iter().enumerate() {
            for (b, blk) in blocks(vals).iter().enumerate() {
                for (tag, half) in [(TAG_MSGA, &blk[..NW]), (TAG_MSGB, &blk[NW..])] {
                    let mut ct = vec![f(tag), f((first[t][i] + b) as u32)];
                    ct.extend(limbs(half).into_iter().map(f));
                    ct.resize(N_PUB, BaseField::zero());
                    s += <ChainPubElements as Relation<BaseField, SecureField>>::combine(pubs, &ct).inverse();
                }
            }
        }
    }
    let shape = ds.shape()?;
    let mut per_col = vec![0u32; shape.n_cols];
    for &(c, _) in &shape.terms {
        per_col[c] += 1;
    }
    let z = BaseField::zero();
    for (qi, row) in ds.rows.iter().enumerate() {
        for (c, &k) in per_col.iter().enumerate() {
            if k > 0 {
                let tt = tup(TF, [f(qi as u32), f(c as u32), z, z], [row[c], z, z, z]);
                s += <FoldElements as Relation<BaseField, SecureField>>::combine(el, &tt).inverse() * SecureField::from(f(k));
            }
        }
    }
    Some(s)
}

pub struct BridgeProof {
    pub sum: SecureField,
    pub stark: StarkProof<Blake2sMerkleHasher>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BridgeTamper {
    None,
    /// the prover's witness word at this (row, word) is one more than the leaf's
    Value(usize, usize),
    /// the prover's wiring points two words of a row at each other's cells
    Swap(usize),
    /// stage 12: a real row laid out as padding (real = 0, no cells), so its tuple is left unconsumed
    Pad(usize),
    /// stage 12: a row marked padding that still yields its cells
    FreeYield(usize),
    /// stage 12: this row's wiring and id copied onto the next row, so one tuple is consumed twice and one never
    Dup(usize),
    /// stage 12: a row claiming another row's id (a tuple the verifier never produces)
    Id(usize),
}

fn channel(st: &Statement, ds: &DeepStatement, config: PcsConfig) -> Blake2sChannel {
    let mut ch = Blake2sChannel::default();
    config.mix_into(&mut ch);
    st.mix_into(&mut ch, 0);
    ds.mix_into(&mut ch, true);
    ch
}

/// #247 stage 8c: the bridge as parts (its base tree, and the interaction tree as a function of the drawn elements), so
/// chain::prove_merged commits them beside the chain's and the DEEP proof's in one stark. Since stage 12 it has no
/// preprocessed columns.
#[cfg(feature = "prover")]
pub(super) struct BridgeParts {
    pub(super) log: u32,
    rows: Vec<[BaseField; NB]>,
}
#[cfg(feature = "prover")]
pub(super) fn bridge_parts(st: &Statement, inner: &InnerShape, ds: &DeepStatement, tamper: BridgeTamper) -> Result<BridgeParts, String> {
    let mut shape = bridge_shape(st, inner, ds).ok_or("the map is not a bijection")?;
    let mut words = bridge_words(st, inner);
    match tamper {
        BridgeTamper::Value(r, j) => words[r][j] = words[r][j].wrapping_add(1),
        BridgeTamper::Swap(r) => shape[r].cells.swap(0, 1),
        _ => {}
    }
    let mut rows = shape.iter().zip(&words).enumerate().map(|(i, (h, w))| base_row(wiring(h), i as u32, w)).collect_vec();
    match tamper {
        BridgeTamper::Pad(r) => {
            rows[r][S_REAL] = BaseField::zero();
            for j in 0..NW {
                rows[r][p_w(j) + 3] = BaseField::zero();
            }
        }
        BridgeTamper::FreeYield(r) => rows[r][S_REAL] = BaseField::zero(),
        BridgeTamper::Dup(r) => {
            let (a, b) = rows.split_at_mut(r + 1);
            b[0][..W0].copy_from_slice(&a[r][..W0]);
        }
        BridgeTamper::Id(r) => rows[r][S_ID] += f(1),
        _ => {}
    }
    Ok(BridgeParts { log: log_for(shape.len()), rows })
}
#[cfg(feature = "prover")]
impl BridgeParts {
    pub(super) fn pre(&self) -> Evals {
        vec![]
    }
    pub(super) fn base(&self) -> Evals {
        cols(&self.rows, pad_row(), self.log)
    }
    pub(super) fn inter(&self, pubs: &ChainPubElements, el: &FoldElements, sel: &ShapeElements) -> (Evals, SecureField) {
        interaction(&self.rows, self.log, pubs, el, sel)
    }
}
pub(super) fn bridge_pre_ids() -> Vec<PreProcessedColumnId> {
    vec![]
}
/// What a verifier of the parts needs without a witness: the log, the (empty) preprocessed tree, and the column sizes.
pub(super) fn bridge_verify_parts(shape: &[Half]) -> (u32, Vec<super::pre_root::Column>, TreeVec<Vec<u32>>) {
    let log = log_for(shape.len());
    (log, vec![], log_sizes(log))
}
pub(super) fn bridge_component(
    alloc: &mut TraceLocationAllocator, log: u32, pubs: &ChainPubElements, el: &FoldElements, sel: &ShapeElements, sum: SecureField,
) -> BridgeComponent {
    BridgeComponent::new(alloc, BridgeEval { log_size: log, pubs: pubs.clone(), el: el.clone(), sel: sel.clone(), claimed_sum: sum }, sum)
}

/// Prove the bridge alone (stage 8b standalone): one witness word per leaf word, yielding both sides' terms. The
/// preprocessed tree is committed empty, so the stark keeps its four commitments.
#[cfg(feature = "prover")]
pub fn prove_bridge(st: &Statement, inner: &InnerShape, ds: &DeepStatement, config: PcsConfig, tamper: BridgeTamper) -> Result<BridgeProof, String> {
    let b = bridge_parts(st, inner, ds, tamper)?;
    let log = b.log;
    let tw = twiddles(log, config);
    let ch = &mut channel(st, ds, config);
    let mut cs = CommitmentSchemeProver::<SimdBackend, Blake2sMerkleChannel>::new(config, &tw);
    cs.set_store_polynomials_coefficients();
    let mut tb = cs.tree_builder();
    tb.extend_evals(b.pre());
    tb.commit(ch);
    let mut tb = cs.tree_builder();
    tb.extend_evals(b.base());
    tb.commit(ch);
    let pubs = ChainPubElements::draw(ch);
    let el = FoldElements::draw(ch);
    let sel = ShapeElements::draw(ch);
    let (inter, sum) = b.inter(&pubs, &el, &sel);
    let mut tb = cs.tree_builder();
    tb.extend_evals(inter);
    ch.mix_felts(&[sum]);
    tb.commit(ch);
    let alloc = &mut TraceLocationAllocator::new_with_preprocessed_columns(&bridge_pre_ids());
    let comp = bridge_component(alloc, log, &pubs, &el, &sel, sum);
    let provers: Vec<&dyn ComponentProver<SimdBackend>> = vec![&comp];
    let stark = prove::<SimdBackend, Blake2sMerkleChannel>(&provers, ch, cs).map_err(|e| format!("{e:?}"))?;
    Ok(BridgeProof { sum, stark })
}

pub fn verify_bridge(st: &Statement, inner: &InnerShape, ds: &DeepStatement, proof: BridgeProof, config: PcsConfig) -> Result<(), VerifyError> {
    let shape = bridge_shape(st, inner, ds).ok_or(VerifyError::Shape)?;
    let log = log_for(shape.len());
    if proof.stark.config != config || proof.stark.commitments.len() != 4 {
        return Err(VerifyError::Shape);
    }
    let ch = &mut channel(st, ds, config);
    let mut cs = CommitmentSchemeVerifier::<Blake2sMerkleChannel>::new(config);
    let sizes = log_sizes(log);
    cs.commit(proof.stark.commitments[0], &sizes[0], ch);
    cs.commit(proof.stark.commitments[1], &sizes[1], ch);
    let pubs = ChainPubElements::draw(ch);
    let el = FoldElements::draw(ch);
    let sel = ShapeElements::draw(ch);
    ch.mix_felts(&[proof.sum]);
    cs.commit(proof.stark.commitments[2], &sizes[2], ch);
    if Some(proof.sum) != bridge_public_sum(st, ds, &pubs, &el).map(|s| s - bridge_shape_sum(&shape, &sel)) {
        return Err(VerifyError::Sum);
    }
    let alloc = &mut TraceLocationAllocator::new_with_preprocessed_columns(&bridge_pre_ids());
    let comp = bridge_component(alloc, log, &pubs, &el, &sel, proof.sum);
    let comps: Vec<&dyn Component> = vec![&comp];
    verify::<Blake2sMerkleChannel>(&comps, ch, &mut cs, proof.stark).map_err(VerifyError::Stark)
}
