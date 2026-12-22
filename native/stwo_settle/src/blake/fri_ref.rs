//! #247: stwo's FRI query check written the way the AIR will compute it, as a plain-Rust model to
//! hold the AIR to. stwo's verifier asks the domain for each point (`index_at`, a table lookup on the index); an AIR has
//! no table of 2^20 points, so here every point comes from the query's own BITS:
//!   * a subset's first point P is the domain's initial point plus, for each set bit of the bit-reversed subset start,
//!     a constant point: a chain of conditional circle additions, each degree 2 in (bit, P);
//!   * every butterfly inside the subset is P plus a CONSTANT offset, so its y (the circle fold) or x (the line folds)
//!     is LINEAR in (P.x, P.y); a later fold level doubles that x (2x^2 - 1).
//! `check` runs a real stwo FriProof through this model and returns the per-query last-layer values; the example
//! compares them with the proof's last-layer polynomial and with stwo's own FriVerifier on the same proof.
use stwo::core::circle::{CirclePoint, CirclePointIndex, Coset};
use stwo::core::fields::m31::BaseField;
use stwo::core::fields::qm31::SecureField;
use stwo::core::fri::FriConfig;
use stwo::core::poly::circle::CanonicCoset;
use stwo::core::utils::bit_reverse_index;

/// A subset's first point from the bits of its start `s` (a multiple of 2^fold_step) in a domain of 2^log points:
/// index = bitrev(s, log); point = initial + sum over set bits of index of 2^b * step. For the circle layer `coset`
/// is the domain's half coset (log-1): s has its low bit clear, so the index's top bit is clear and the point is
/// never in the conjugate half.
pub fn subset_point(coset: &Coset, log: u32, s: usize) -> CirclePoint<BaseField> {
    let mut p = coset.initial;
    for b in 0..log {
        // bit b of s is bit (log-1-b) of the bit-reversed index
        if (s >> b) & 1 == 1 {
            let k = log - 1 - b;
            p = p + (coset.step_size * (1usize << k)).to_point();
        }
    }
    p
}

fn ibutterfly(f0: SecureField, f1: SecureField, itw: BaseField) -> (SecureField, SecureField) {
    (f0 + f1, (f0 - f1) * itw)
}

/// One fold of 2^n values on the line coset starting at P with step g (log n): stwo's fold_coset, with each level's x
/// taken from P + bitrev(j)*g and doubled once per level.
fn fold_line_from(p: CirclePoint<BaseField>, n: u32, mut eval: Vec<SecureField>, alpha: SecureField) -> SecureField {
    let g = CirclePointIndex::subgroup_gen(n);
    let mut a = alpha;
    for lvl in 0..n {
        let m = n - lvl;
        for j in (0..1usize << m).step_by(2) {
            // the level-`lvl` domain is the base coset doubled lvl times; its j-th point (bit-reversed in m bits) is
            // the base coset's point bitrev(j, m) doubled lvl times
            let mut x = (p + (g * bit_reverse_index(j, m)).to_point()).x;
            for _ in 0..lvl {
                x = CirclePoint::double_x(x);
            }
            let (f0, f1) = ibutterfly(eval[j], eval[j + 1], x.inverse());
            eval[j >> 1] = f0 + a * f1;
        }
        a = a * a;
    }
    eval[0]
}

/// The first layer: 2^fold_step values on the circle subset at P (a CircleDomain of half-coset log fold_step-1):
/// circle -> line with y, then the line folds with alpha^2.
fn fold_circle_from(p: CirclePoint<BaseField>, fold_step: u32, eval: &[SecureField], alpha: SecureField) -> SecureField {
    let g = CirclePointIndex::subgroup_gen(fold_step - 1);
    let half: Vec<SecureField> = (0..eval.len() / 2)
        .map(|i| {
            // bitrev(2i) in fold_step bits has its top bit clear: always the half coset, never its conjugate
            let q = p + (g * bit_reverse_index(i << 1, fold_step)).to_point();
            let (f0, f1) = ibutterfly(eval[2 * i], eval[2 * i + 1], q.y.inverse());
            f0 + alpha * f1
        })
        .collect();
    if fold_step == 1 { half[0] } else { fold_line_from(p, fold_step - 1, half, alpha * alpha) }
}

/// One FRI layer's opened subsets: (subset start in that layer's bit-reversed order, its 2^fold_step values).
pub type Subsets = Vec<(usize, Vec<SecureField>)>;

/// Fold every query through every layer. `layers[0]` is the first (circle) layer, the rest the inner (line) layers;
/// each holds the subsets that layer opens. The value a query carries into layer k+1 must equal that layer's opened
/// value at the folded position: checked here, as the AIR will link it. Returns the values reaching the last layer,
/// one per distinct last-layer position, or the first layer whose opened value disagrees.
pub fn check(
    config: FriConfig,
    column_log: u32,
    alphas: &[SecureField],
    queries: &[usize],
    layers: &[Subsets],
) -> Result<Vec<(usize, SecureField)>, usize> {
    let fs = config.fold_step;
    let mut log = column_log;
    let mut qs: Vec<usize> = queries.to_vec();
    let mut carried: Vec<Option<SecureField>> = vec![None; qs.len()];
    for (k, subsets) in layers.iter().enumerate() {
        let step = if k == 0 || k + 1 < layers.len() { fs } else { log - config.log_last_layer_degree_bound - config.log_blowup_factor };
        let mut next = vec![];
        for (qi, &q) in qs.iter().enumerate() {
            let s = (q >> step) << step;
            let (_, vals) = subsets.iter().find(|(st, _)| *st == s).ok_or(k)?;
            if let Some(v) = carried[qi] {
                if vals[q - s] != v {
                    return Err(k);
                }
            }
            let folded = fold_subset(k, log, step, s, &vals, alphas[k]);
            next.push((q >> step, folded));
        }
        qs = next.iter().map(|x| x.0).collect();
        carried = next.iter().map(|x| Some(x.1)).collect();
        log -= step;
    }
    Ok(qs.into_iter().zip(carried.into_iter().map(|c| c.unwrap())).collect())
}

/// One fold of layer `layer` (a domain of 2^log values, the circle fold for the first): the subset of 2^step values
/// starting at position `start`, folded to the one value the next layer holds.
// the layer's domain: the first is the canonic circle domain (its half coset, since every subset start has its low bits
// clear), the inner ones stwo's line domains, half_odds of the layer size
pub fn fold_subset(layer: usize, log: u32, step: u32, start: usize, values: &[SecureField], alpha: SecureField) -> SecureField {
    if layer == 0 {
        fold_circle_from(subset_point(&CanonicCoset::new(log).half_coset(), log, start), step, values, alpha)
    } else {
        fold_line_from(subset_point(&Coset::half_odds(log), log, start), step, values.to_vec(), alpha)
    }
}

/// #247 stage 6d: the fold statement of a REAL inner proof's FRI, rebuilt the way stwo's FriVerifier consumes it
/// (compute_decommitment_positions_and_rebuild_evals): per layer, the queries grouped by subset; in each subset a
/// queried position takes the value the query carries (layer 0: the DEEP answer; later: the fold of its subset one
/// layer up) and every other position takes the next fri_witness value, in order. Every witness must be used.
/// Returns, per query, per layer, its subset's values (FoldStatement.opened), and the last layer's constant.
pub fn opened_from_proof<H: stwo::core::vcs_lifted::merkle_hasher::MerkleHasherLifted>(
    config: FriConfig,
    column_log: u32,
    alphas: &[SecureField],
    queries: &[usize],
    first_evals: &[SecureField],
    proof: &stwo::core::fri::FriProof<H>,
) -> Result<(Vec<Vec<Vec<SecureField>>>, SecureField), String> {
    let fs = config.fold_step;
    let witnesses: Vec<&Vec<SecureField>> =
        std::iter::once(&proof.first_layer.fri_witness).chain(proof.inner_layers.iter().map(|l| &l.fri_witness)).collect();
    let n_layers = witnesses.len();
    if alphas.len() != n_layers || first_evals.len() != queries.len() {
        return Err("layer or query count".into());
    }
    let mut log = column_log;
    // the layer's distinct query positions and the value each carries in
    let mut lq: Vec<usize> = queries.to_vec();
    let mut lv: Vec<SecureField> = first_evals.to_vec();
    // which layer-k position each original query sits at
    let mut at: Vec<usize> = queries.to_vec();
    let mut opened = vec![vec![]; queries.len()];
    for k in 0..n_layers {
        let step = if k == 0 || k + 1 < n_layers { fs } else { log - config.log_last_layer_degree_bound - config.log_blowup_factor };
        let mut wit = witnesses[k].iter().copied();
        let mut subsets: Vec<(usize, Vec<SecureField>)> = vec![];
        let (mut nq, mut nv) = (vec![], vec![]);
        let mut i = 0;
        while i < lq.len() {
            let s = (lq[i] >> step) << step;
            let mut vals = vec![];
            for pos in s..s + (1 << step) {
                if i < lq.len() && lq[i] == pos {
                    vals.push(lv[i]);
                    i += 1;
                } else {
                    vals.push(wit.next().ok_or(format!("layer {k}: witness too short"))?);
                }
            }
            let folded = fold_subset(k, log, step, s, &vals, alphas[k]);
            nq.push(s >> step);
            nv.push(folded);
            subsets.push((s, vals));
        }
        if wit.next().is_some() {
            return Err(format!("layer {k}: witness too long"));
        }
        for (qi, a) in at.iter_mut().enumerate() {
            let s = (*a >> step) << step;
            opened[qi].push(subsets.iter().find(|x| x.0 == s).unwrap().1.clone());
            *a >>= step;
        }
        lq = nq;
        lv = nv;
        log -= step;
    }
    let last = proof.last_layer_poly.eval_at_point(SecureField::from(BaseField::from(7)));
    Ok((opened, last))
}

/// The FRI layer trees of a real inner proof, as the openings the chain climbs: the leaves are fold::fri_opens' (what
/// the verifier will write), the roots and sibling hashes the proof's. The trees follow the layers, first layer first.
#[cfg(feature = "prover")]
pub fn fri_trees(
    st: &super::fold::FoldStatement,
    config: FriConfig,
    proof: &stwo::core::fri::FriProof<stwo::core::vcs_lifted::blake2_merkle::Blake2sMerkleHasher>,
) -> Result<Vec<super::chain::PathTree>, String> {
    use crate::csmt_ref::words;
    let layers: Vec<_> = std::iter::once(&proof.first_layer).chain(&proof.inner_layers).collect();
    let opens = super::fold::fri_opens(st, config).ok_or("the fold statement has no shape")?;
    if opens.len() != layers.len() {
        return Err(format!("{} FRI layers, the config folds {}", layers.len(), opens.len()));
    }
    opens
        .into_iter()
        .zip(layers)
        .map(|(o, l)| {
            let (positions, values): (Vec<usize>, Vec<Vec<u32>>) = o.queries.into_iter().map(|(p, v)| (p as usize, v)).unzip();
            let open = super::merkle_ref::TreeOpen {
                root: words(&l.commitment.0),
                height: o.height,
                log_sizes: vec![o.height; values[0].len()],
                values,
                positions,
                witness: l.decommitment.hash_witness.iter().map(|h| words(&h.0)).collect(),
            };
            super::chain::PathTree::from_open(&open).ok_or_else(|| "stwo refuses a FRI layer opening".to_string())
        })
        .collect()
}
