//! #247 stage 3: stwo's DEEP quotient (pcs::quotients::fri_answers) written the way the AIR will
//! compute it, as a plain-Rust model to hold the DEEP component to (fri_ref.rs did this for the folds). Per query q,
//! with p the lifting domain's point at bitrev(q), and per sample batch z (one point, the columns sampled there):
//!   answer(q) = SUM_z dinv_z(p) * ( cz * S_z(q) - p.y * A_z - B_z ),   S_z(q) = SUM_{i in z} r_i * f_i(p)
//! where r_i is the column's random-coefficient power, cz = conj(z).y - z.y, A_z = SUM r_i a_i and B_z = SUM r_i b_i
//! over stwo's line coefficients (statement constants: they depend on the sampled values, never on q), and
//! dinv_z(p) = 1 / ((Re z.x - p.x) * Im z.y - (Re z.y - p.y) * Im z.x), a CM31 that is LINEAR in p before the inverse.
//! So the per-query work is: the point from q's bits (the fold's POINT chain, over every bit, then a conditional
//! conjugate for bit 0), one linear CM31 and its inverse per batch, and the inner products S_z (one M31 x QM31
//! multiply-add per sampled column: a Horner chain in the AIR).
//! `capture` replays upstream verify_ex up to fri_answers on a REAL proof and returns stwo's own answers beside the
//! inputs, so the model is compared with stwo, not with itself.
use itertools::Itertools;
use num_traits::Zero;
use stwo::core::air::{Component, Components};
use stwo::core::channel::{Blake2sChannel, Channel, MerkleChannel};
use stwo::core::circle::{CirclePoint, Coset};
use stwo::core::fields::cm31::CM31;
use stwo::core::fields::m31::BaseField;
use stwo::core::fields::qm31::SecureField;
use stwo::core::fields::{ComplexConjugate, FieldExpOps};
use stwo::core::fri::{CirclePolyDegreeBound, FriVerifier};
use stwo::core::pcs::quotients::{
    ColumnSampleBatch, PointSample, build_samples_with_randomness_and_periodicity, fri_answers, quotient_constants,
};
use stwo::core::pcs::{CommitmentSchemeVerifier, TreeVec};
use stwo::core::poly::circle::CanonicCoset;
use stwo::core::proof::StarkProof;
use stwo::core::vcs_lifted::blake2_merkle::{Blake2sMerkleChannel, Blake2sMerkleHasher};
use stwo::core::verifier::{COMPOSITION_LOG_SPLIT, VerificationError};
use stwo::core::fields::qm31::SECURE_EXTENSION_DEGREE;

/// What the DEEP step reads: the statement constants and, per query, the opened row (every column of every tree,
/// stwo's flattened order) at the query's position.
pub struct DeepInputs {
    pub lifting_log: u32,
    pub positions: Vec<usize>,
    pub rows: Vec<Vec<BaseField>>,
    pub column_log_sizes: TreeVec<Vec<u32>>,
    pub samples: TreeVec<Vec<Vec<PointSample>>>,
    pub random_coeff: SecureField,
    /// stwo's fri_answers on these inputs: the first FRI layer's values at the queries
    pub stwo: Vec<SecureField>,
    /// stage 4: every tree's openings as shipped (root, height, its own positions, values, shared witness)
    pub trees: Vec<super::merkle_ref::TreeOpen>,
}

/// Upstream verify_ex (include_all_preprocessed_columns = false) up to fri_answers. The caller has committed every
/// tree but the composition's, exactly as before `verify`; the proof must already have been verified.
pub fn capture(
    components: &[&dyn Component],
    channel: &mut Blake2sChannel,
    cs: &mut CommitmentSchemeVerifier<Blake2sMerkleChannel>,
    proof: StarkProof<Blake2sMerkleHasher>,
) -> Result<DeepInputs, String> {
    let n_pre = cs.trees[0].column_log_sizes.len();
    let comps = Components { components: components.to_vec(), n_preprocessed_columns: n_pre };
    let split = comps.composition_log_degree_bound() - COMPOSITION_LOG_SPLIT;
    let lifting_log = cs.config.min_lifting_log_size.max(split + cs.config.fri_config.log_blowup_factor);
    let mld = lifting_log - cs.config.fri_config.log_blowup_factor;
    let _composition_coeff = channel.draw_secure_felt();
    cs.commit(*proof.commitments.last().ok_or("no commitments")?, &[mld; 2 * SECURE_EXTENSION_DEGREE], channel);
    let oods_point = CirclePoint::<SecureField>::get_random_point(channel);
    let mut sp = comps.mask_points(oods_point, mld, false);
    sp.push(vec![vec![oods_point]; 2 * SECURE_EXTENSION_DEGREE]);
    capture_sampled(channel, cs, proof, sp, lifting_log)
}

/// #247 the VM settle proof's capture: grind::verify_grinding's own head (grind::grinding_head), then the SAME tail as
/// `capture`. The caller has committed every tree but the composition's, exactly as before verify_grinding.
pub fn capture_grinding(
    components: &[&dyn Component],
    channel: &mut Blake2sChannel,
    cs: &mut CommitmentSchemeVerifier<Blake2sMerkleChannel>,
    proof: StarkProof<Blake2sMerkleHasher>,
    nonces: super::grind::TailNonces,
) -> Result<DeepInputs, String> {
    let at = super::grind::grinding_head(components, channel, cs, &proof, nonces).map_err(|e| format!("{e:?}"))?;
    let lifting_log = at.mld + cs.config.fri_config.log_blowup_factor;
    capture_sampled(channel, cs, proof, at.points, lifting_log)
}

/// stwo's CommitmentSchemeVerifier::verify_values up to the query positions: the sampled values mixed, the DEEP
/// coefficient, the FRI commitments and folds, the query grind. Answers (the coefficient, the positions).
// INVARIANT: ONE copy, for the fold's capture and for L1's replay of a folded proof (vm_air::replay_vm); what it leaves
// out of verify_values (the openings, the DEEP answers, the folds) is what the shared stark proves.
pub fn queries<MC: MerkleChannel<H = Blake2sMerkleHasher>>(
    channel: &mut MC::C,
    cs: &CommitmentSchemeVerifier<MC>,
    proof: &StarkProof<Blake2sMerkleHasher>,
    lifting_log: u32,
) -> Result<(SecureField, Vec<usize>), VerificationError> {
    channel.mix_felts(&proof.sampled_values.clone().flatten_cols());
    let random_coeff = channel.draw_secure_felt();
    if cs.trees.last().map(|t| t.height) != Some(lifting_log) {
        return Err(VerificationError::InvalidStructure("the composition is not committed at the lifting size".into()));
    }
    let bound = CirclePolyDegreeBound::new(lifting_log - cs.config.fri_config.log_blowup_factor);
    let mut fv = FriVerifier::<MC>::commit(channel, cs.config.fri_config, proof.fri_proof.clone(), bound)?;
    if !channel.verify_pow_nonce(cs.config.pow_bits, proof.proof_of_work) {
        return Err(VerificationError::ProofOfWork);
    }
    channel.mix_u64(proof.proof_of_work);
    Ok((random_coeff, fv.sample_query_positions(channel)))
}

/// Everything after the OODS point, shared by both captures: FRI, the queries, the openings and stwo's own answers.
fn capture_sampled(
    channel: &mut Blake2sChannel,
    cs: &mut CommitmentSchemeVerifier<Blake2sMerkleChannel>,
    proof: StarkProof<Blake2sMerkleHasher>,
    sp: TreeVec<Vec<Vec<CirclePoint<SecureField>>>>,
    lifting_log: u32,
) -> Result<DeepInputs, String> {
    let (random_coeff, positions) = queries(channel, cs, &proof, lifting_log).map_err(|e| format!("{e:?}"))?;
    let p = proof.0;
    let samples = sp.zip_cols(p.sampled_values).map_cols(|(pts, vals)| pts.into_iter().zip(vals).map(|(point, value)| PointSample { point, value }).collect_vec());
    let column_log_sizes = TreeVec::new(cs.trees.iter().map(|t| t.column_log_sizes.clone()).collect());
    let pre_pos = stwo::core::pcs::utils::prepare_preprocessed_query_positions(&positions, lifting_log, cs.trees[0].height);
    let trees = cs.trees.iter().zip(p.queried_values.iter()).zip(p.decommitments.iter()).enumerate()
        .map(|(i, ((t, qv), d))| {
            let pos = if i == 0 { pre_pos.clone() } else { positions.clone() };
            super::merkle_ref::TreeOpen {
                root: crate::csmt_ref::words(&t.root.0),
                height: t.height,
                log_sizes: t.column_log_sizes.clone(),
                values: (0..pos.len()).map(|q| qv.iter().map(|c| c[q].0).collect()).collect(),
                positions: pos,
                witness: d.hash_witness.iter().map(|h| crate::csmt_ref::words(&h.0)).collect(),
            }
        })
        .collect();
    let flat = p.queried_values.clone().flatten();
    let rows = (0..positions.len()).map(|i| flat.iter().map(|c| c[i]).collect()).collect();
    let stwo = fri_answers(column_log_sizes.clone(), samples.clone(), random_coeff, &positions, p.queried_values, lifting_log)
        .map_err(|e| format!("{e:?}"))?;
    Ok(DeepInputs { lifting_log, positions, rows, column_log_sizes, samples, random_coeff, stwo, trees })
}

/// One sample batch in the AIR's form: the point z, cz, A_z, B_z and the (column, r_i) pairs of S_z.
pub struct Batch {
    pub z: CirclePoint<SecureField>,
    pub cz: SecureField,
    pub a: SecureField,
    pub b: SecureField,
    pub terms: Vec<(usize, SecureField)>,
}

/// The statement constants: per batch, everything that does not depend on the query.
pub fn batches(inp: &DeepInputs) -> Vec<Batch> {
    let swr = build_samples_with_randomness_and_periodicity(
        &inp.samples,
        inp.column_log_sizes.0.iter().map(|v| v.clone().into_iter()).collect(),
        inp.lifting_log,
        inp.random_coeff,
    );
    let sb = ColumnSampleBatch::new_vec(&swr.iter().flatten().collect::<Vec<_>>());
    let qc = quotient_constants(&sb);
    sb.iter()
        .zip(&qc.line_coeffs)
        .map(|(b, lc)| Batch {
            z: b.point,
            cz: b.point.complex_conjugate().y - b.point.y,
            a: lc.iter().map(|x| x.0).sum(),
            b: lc.iter().map(|x| x.1).sum(),
            terms: b.cols_vals_randpows.iter().map(|n| (n.column_index, n.random_coeff)).collect(),
        })
        .collect()
}

/// The terms in random-power order (stwo's: tree, then column, then the column's samples, a periodicity sample first):
/// term i is (flattened column, batch) and carries r^i. This is what lets the AIR run ONE Horner chain in r over every
/// term instead of a sum of products with 3k statement coefficients: answer = SUM_i r^i w_{z(i)} f_{c(i)} - SUM_z
/// dinv_z (y A_z + B_z), with w_z = cz * dinv_z. None if the powers are not 1, r, r^2, ... in this order.
pub fn order(inp: &DeepInputs, bs: &[Batch]) -> Option<Vec<(usize, usize)>> {
    let swr = build_samples_with_randomness_and_periodicity(
        &inp.samples,
        inp.column_log_sizes.0.iter().map(|v| v.clone().into_iter()).collect(),
        inp.lifting_log,
        inp.random_coeff,
    );
    let mut out = vec![];
    let mut pw = SecureField::from(BaseField::from(1));
    for (c, col) in swr.iter().flatten().enumerate() {
        for (s, r) in col {
            if *r != pw {
                return None;
            }
            out.push((c, bs.iter().position(|b| b.z == s.point)?));
            pw *= inp.random_coeff;
        }
    }
    Some(out)
}

/// The lifting domain's point at bitrev(q) from q's bits: the half coset's initial point plus, for each bit b >= 1 of
/// q, the constant step * 2^(L-1-b), then the conjugate when bit 0 is set (CircleDomain::at: the second half is the
/// negated half coset, and bit 0 of q is the top bit of bitrev(q)).
pub fn point_from_bits(log: u32, q: usize) -> CirclePoint<BaseField> {
    let half: Coset = CanonicCoset::new(log).half_coset();
    let mut p = half.initial;
    for b in 1..log {
        if (q >> b) & 1 == 1 {
            p = p + (half.step_size * (1usize << (log - 1 - b))).to_point();
        }
    }
    if q & 1 == 1 { p.conjugate() } else { p }
}

/// The AIR's arithmetic: dinv linear in p then inverted, S_z a sum of M31 x QM31 terms.
pub fn answer(bs: &[Batch], log: u32, q: usize, row: &[BaseField]) -> SecureField {
    let p = point_from_bits(log, q);
    let mut out = SecureField::zero();
    for b in bs {
        let (rx, ix, ry, iy) = (b.z.x.0, b.z.x.1, b.z.y.0, b.z.y.1);
        let den: CM31 = (rx - CM31::from(p.x)) * iy - (ry - CM31::from(p.y)) * ix;
        let s: SecureField = b.terms.iter().map(|&(c, r)| r * row[c]).sum();
        out += (b.cz * s - b.a * p.y - b.b).mul_cm31(den.inverse());
    }
    out
}

// STAGE 7c (#247): A_z and B_z are not constants to carry. stwo's complex_conjugate_line_coeffs gives, per term with
// value v and coefficient r, a = r (conj v - v) and b = r (c_z v - (conj v - v) z.y), so per batch
//   A_z = Vbar_z - V_z,   B_z = c_z V_z - z.y A_z,   V_z = SUM r^i v_i,   Vbar_z = SUM r^i conj(v_i)
// over that batch's terms: ONE power chain in r over the sampled values, in the transcript's own order (the
// sampled-values mix is flatten_cols, tree then column then sample). A column with two samples adds a periodicity
// term FIRST that reuses its LAST value (build_samples_with_randomness_and_periodicity), so a value can feed two terms.

/// The sampled values in the order the verifier mixes them (channel.mix_felts(sampled_values.flatten_cols())).
pub fn flat_values(inp: &DeepInputs) -> Vec<SecureField> {
    inp.samples.iter().flatten().flatten().map(|s| s.value).collect()
}

/// Per line term in power order: (index into flat_values, batch). None if stwo's terms do not take their value from
/// the flat position this walk assigns (the periodicity rule changed), or a term's point is in no batch.
pub fn line_terms(inp: &DeepInputs, bs: &[Batch]) -> Option<Vec<(usize, usize)>> {
    let swr = build_samples_with_randomness_and_periodicity(
        &inp.samples,
        inp.column_log_sizes.0.iter().map(|v| v.clone().into_iter()).collect(),
        inp.lifting_log,
        inp.random_coeff,
    );
    let flat = flat_values(inp);
    let mut k = 0;
    let mut out = vec![];
    for (tree, cols) in inp.samples.iter().zip(swr.iter()) {
        for (col, terms) in tree.iter().zip(cols) {
            let mut idx: Vec<usize> = (k..k + col.len()).collect();
            if col.len() == 2 {
                idx.insert(0, k + 1);
            }
            if idx.len() != terms.len() {
                return None;
            }
            for (i, (s, _)) in idx.into_iter().zip(terms) {
                if flat[i] != s.value {
                    return None;
                }
                out.push((i, bs.iter().position(|b| b.z == s.point)?));
            }
            k += col.len();
        }
    }
    Some(out)
}

/// A_z and B_z per batch from the flat values alone (the power chain above).
pub fn line_sums(flat: &[SecureField], terms: &[(usize, usize)], r: SecureField, bs: &[Batch]) -> Vec<(SecureField, SecureField)> {
    let mut v = vec![SecureField::zero(); bs.len()];
    let mut vb = vec![SecureField::zero(); bs.len()];
    let mut pw = SecureField::from(BaseField::from(1));
    for &(i, z) in terms {
        v[z] += pw * flat[i];
        vb[z] += pw * flat[i].complex_conjugate();
        pw *= r;
    }
    bs.iter().enumerate().map(|(z, b)| {
        let a = vb[z] - v[z];
        (a, b.cz * v[z] - b.z.y * a)
    }).collect()
}
