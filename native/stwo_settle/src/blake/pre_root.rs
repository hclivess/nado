//! #247: the preprocessed-tree root of a folded settlement, computed on STABLE Rust with stwo::core alone.
//!
//! chain::verify_merged_in checks `commitments[0]` against the preprocessed root, and that root was rebuilt with
//! CommitmentSchemeProver<SimdBackend>, which needs upstream Stwo's `prover` feature and so the nightly toolchain. A fleet
//! node builds this crate on stable without the prover, so the verifier needs the same root from plain code: each column
//! interpolated from its canonic circle domain, evaluated on the domain `log_blowup_factor` larger, and committed as the
//! lifted Blake2s Merkle tree. The steps are Stwo's CpuBackend PolyOps (prover/backend/cpu/circle.rs) and lifted Merkle
//! (prover/backend/cpu/merkle_lifted.rs) at rev 826591c, ported line for line.
//!
//! INVARIANT: this must equal the prover's root bit for bit, on every shape. fold_check asserts it on the honest bundle
//! (tests/test_a_folded_stwo_settle_verifies_one_shared_stark_and_refuses_every_forgery.py); a Stwo bump re-runs it
//! before anything else. The order of `columns` is the prover's extend_evals order: the leaf hash folds ties of one size
//! in that order, so a reordered column list is another root.

use stwo::core::circle::{CirclePoint, Coset};
use stwo::core::fft::{butterfly, ibutterfly};
use stwo::core::fields::m31::BaseField;
use stwo::core::pcs::PcsConfig;
use stwo::core::poly::circle::{CanonicCoset, CircleDomain};
use stwo::core::poly::utils::domain_line_twiddles_from_tree;
use stwo::core::utils::bit_reverse;
use stwo::core::vcs_lifted::blake2_merkle::Blake2sMerkleHasher;
use stwo::core::vcs_lifted::merkle_hasher::MerkleHasherLifted;

pub type Hash = <Blake2sMerkleHasher as MerkleHasherLifted>::Hash;

/// One preprocessed column: its log size and its values in bit-reversed order on CanonicCoset(log).circle_domain().
pub type Column = (u32, Vec<BaseField>);

struct Twiddles {
    root: Coset,
    fwd: Vec<BaseField>,
    inv: Vec<BaseField>,
}

impl Twiddles {
    // CpuBackend::precompute_twiddles without the chunked batch inverse: the same values, inverted one by one
    fn new(root: Coset) -> Self {
        let mut fwd = Vec::with_capacity(root.size());
        let mut coset = root;
        for _ in 0..coset.log_size() {
            let i0 = fwd.len();
            fwd.extend(coset.iter().take(coset.size() / 2).map(|p| p.x));
            bit_reverse(&mut fwd[i0..]);
            coset = coset.double();
        }
        fwd.push(BaseField::from(1));
        let inv = fwd.iter().map(|t| t.inverse()).collect();
        Self { root, fwd, inv }
    }
}

fn fft_layer_loop(values: &mut [BaseField], i: usize, h: usize, t: BaseField, f: impl Fn(&mut BaseField, &mut BaseField, BaseField)) {
    for l in 0..(1 << i) {
        let idx0 = (h << (i + 1)) + l;
        let idx1 = idx0 + (1 << i);
        let (mut v0, mut v1) = (values[idx0], values[idx1]);
        f(&mut v0, &mut v1, t);
        (values[idx0], values[idx1]) = (v0, v1);
    }
}

// layer 0 from layer 1: a size-4 circle coset in bit-reversed order is [(x,y), (-x,-y), (y,-x), (-y,x)]
fn circle_twiddles(first_line: &[BaseField]) -> Vec<BaseField> {
    first_line.chunks_exact(2).flat_map(|c| [c[1], -c[1], -c[0], c[0]]).collect()
}

fn interpolate(domain: CircleDomain, mut values: Vec<BaseField>, tw: &Twiddles) -> Vec<BaseField> {
    assert!(domain.half_coset.is_doubling_of(tw.root));
    if domain.log_size() == 1 {
        let y = domain.half_coset.initial.y;
        let n = BaseField::from(2);
        let yn_inv = (y * n).inverse();
        let (y_inv, n_inv) = (yn_inv * n, yn_inv * y);
        let (mut v0, mut v1) = (values[0], values[1]);
        ibutterfly(&mut v0, &mut v1, y_inv);
        return vec![v0 * n_inv, v1 * n_inv];
    }
    if domain.log_size() == 2 {
        let CirclePoint { x, y } = domain.half_coset.initial;
        let n = BaseField::from(4);
        let xyn_inv = (x * y * n).inverse();
        let (x_inv, y_inv, n_inv) = (xyn_inv * y * n, xyn_inv * x * n, xyn_inv * x * y);
        let (mut v0, mut v1, mut v2, mut v3) = (values[0], values[1], values[2], values[3]);
        ibutterfly(&mut v0, &mut v1, y_inv);
        ibutterfly(&mut v2, &mut v3, -y_inv);
        ibutterfly(&mut v0, &mut v2, x_inv);
        ibutterfly(&mut v1, &mut v3, x_inv);
        return vec![v0 * n_inv, v1 * n_inv, v2 * n_inv, v3 * n_inv];
    }
    let line = domain_line_twiddles_from_tree(domain, &tw.inv);
    for (h, t) in circle_twiddles(line[0]).into_iter().enumerate() {
        fft_layer_loop(&mut values, 0, h, t, ibutterfly);
    }
    for (layer, lt) in line.iter().enumerate() {
        for (h, &t) in lt.iter().enumerate() {
            fft_layer_loop(&mut values, layer + 1, h, t, ibutterfly);
        }
    }
    let inv = BaseField::from(domain.size() as u32).inverse();
    values.iter_mut().for_each(|v| *v *= inv);
    values
}

fn evaluate(coeffs: &[BaseField], domain: CircleDomain, tw: &Twiddles) -> Vec<BaseField> {
    assert!(domain.half_coset.is_doubling_of(tw.root));
    let mut b = vec![BaseField::from(0); domain.size()];
    b[..coeffs.len()].copy_from_slice(coeffs);
    if domain.log_size() == 1 {
        let (mut v0, mut v1) = (b[0], b[1]);
        butterfly(&mut v0, &mut v1, domain.half_coset.initial.y);
        return vec![v0, v1];
    }
    if domain.log_size() == 2 {
        let (mut v0, mut v1, mut v2, mut v3) = (b[0], b[1], b[2], b[3]);
        let CirclePoint { x, y } = domain.half_coset.initial;
        butterfly(&mut v0, &mut v2, x);
        butterfly(&mut v1, &mut v3, x);
        butterfly(&mut v0, &mut v1, y);
        butterfly(&mut v2, &mut v3, -y);
        return vec![v0, v1, v2, v3];
    }
    let line = domain_line_twiddles_from_tree(domain, &tw.fwd);
    for (layer, lt) in line.iter().enumerate().rev() {
        for (h, &t) in lt.iter().enumerate() {
            fft_layer_loop(&mut b, layer + 1, h, t, butterfly);
        }
    }
    for (h, t) in circle_twiddles(line[0]).into_iter().enumerate() {
        fft_layer_loop(&mut b, 0, h, t, butterfly);
    }
    b
}

// MerkleOpsLifted::build_leaves for CpuBackend: `columns` sorted by size, smaller columns lifted by repeating
// (idx >> (ratio+1) << 1) + (idx & 1), sixteen values per update_leaf call (a Blake2s block)
fn build_leaves(columns: &[&Vec<BaseField>], lifting_log_size: u32) -> Vec<Hash> {
    let hasher = Blake2sMerkleHasher::default();
    if columns.is_empty() {
        return vec![hasher.finalize()];
    }
    assert!(columns[0].len() >= 2, "A column must be of length >= 2.");
    let mut prev: Vec<Blake2sMerkleHasher> = vec![hasher; 2];
    let mut prev_log: u32 = 1;
    let mut i = 0;
    while i < columns.len() {
        let log_size = columns[i].len().ilog2();
        let j = i + columns[i..].iter().take_while(|c| c.len().ilog2() == log_size).count();
        let ratio = log_size - prev_log;
        prev = (0..1usize << log_size).map(|idx| prev[(idx >> (ratio + 1) << 1) + (idx & 1)].clone()).collect();
        const COLS_PER_CHUNK: usize = 16;
        let mut buf = [BaseField::from(0); COLS_PER_CHUNK];
        for chunk in columns[i..j].chunks(COLS_PER_CHUNK) {
            let vals = &mut buf[..chunk.len()];
            for (r, h) in prev.iter_mut().enumerate() {
                for (dst, col) in vals.iter_mut().zip(chunk) {
                    *dst = col[r];
                }
                h.update_leaf(vals);
            }
        }
        prev_log = log_size;
        i = j;
    }
    let ratio = lifting_log_size - prev_log;
    if ratio > 0 {
        prev = (0..1usize << lifting_log_size).map(|idx| prev[(idx >> (ratio + 1) << 1) + (idx & 1)].clone()).collect();
    }
    prev.into_iter().map(|h| h.finalize()).collect()
}

/// The root CommitmentSchemeProver commits for these columns (extend_evals + commit), on stable.
pub fn root(columns: &[Column], config: PcsConfig) -> Hash {
    // MerkleProverLifted::commit: no columns is one leaf (the empty hash) and no layers above it, whatever the lifting
    // size. The standalone fold and DEEP proofs commit exactly this tree.
    if columns.is_empty() {
        return build_leaves(&[], 0)[0];
    }
    let blowup = config.fri_config.log_blowup_factor;
    let max_ext = columns.iter().map(|(l, _)| l + blowup).max().unwrap_or_default();
    let tw = Twiddles::new(CanonicCoset::new(max_ext.max(1)).circle_domain().half_coset);
    let evals: Vec<Vec<BaseField>> = columns
        .iter()
        .map(|(log, v)| {
            assert_eq!(v.len(), 1usize << log, "a preprocessed column is its domain's size");
            let coeffs = interpolate(CanonicCoset::new(*log).circle_domain(), v.clone(), &tw);
            evaluate(&coeffs, CanonicCoset::new(log + blowup).circle_domain(), &tw)
        })
        .collect();
    let lifting = config.min_lifting_log_size.max(max_ext);
    // a stable sort, as itertools' sorted_by_key: ties keep the extend_evals order
    let mut sorted: Vec<&Vec<BaseField>> = evals.iter().collect();
    sorted.sort_by_key(|c| c.len());
    let mut layer = build_leaves(&sorted, lifting);
    for _ in 0..lifting {
        layer = (0..layer.len() / 2).map(|i| Blake2sMerkleHasher::hash_children((layer[2 * i], layer[2 * i + 1]))).collect();
    }
    layer[0]
}
