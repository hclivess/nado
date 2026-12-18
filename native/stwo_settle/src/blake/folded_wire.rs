//! #247 step 3: the folded settlement's byte format, and the decode L1 runs on bytes it did not make. The bundle is the
//! whole of record::MergedFolded: L1 brings only the statement digest and the inner shape (verify_folded_merged).
//!
//! FORMAT: bincode 1 (fixed-int, little-endian) of the tuple below, every struct as a tuple of its fields in declaration
//! order, every usize as a u64, a TOp as (tag 0 Mix / 1 Draw / 2 Pow, words, n_bits, nonce) with the unused fields
//! zero, a Role as 0 Bits / 1 Felt / 2 Retry, a CirclePoint as (x, y).
//!
//! DECODE IS STRICT, by the rules of crate::wire::decode (the settle proof's format):
//!  - the input length is capped (MAX_BYTES) before anything is allocated;
//!  - trailing bytes are refused;
//!  - every FIELD element (the DEEP rows, every SecureField, the stark) must be a canonical M31, and the FRI last
//!    layer's size field must be canonical (crate::wire::canonical, last_layer_canonical). Hash words, draws and
//!    leaf words are raw u32s and are not;
//!  - the decoded bundle must re-encode to the SAME bytes, so a tag out of range, a Draw carrying words or a Mix
//!    carrying a nonce is refused, and one bundle has one encoding.
// INVARIANT: a change to MergedFolded or any struct it holds changes this format; the fold check round-trips the honest
// bundle through it and refuses each forged encoding
// (tests/test_a_folded_stwo_settle_verifies_one_shared_stark_and_refuses_every_forgery.py, checks 7).

use stwo::core::circle::CirclePoint;
use stwo::core::fields::m31::BaseField;
use stwo::core::fields::qm31::SecureField;
use stwo::core::proof::StarkProof;
use stwo::core::vcs_lifted::blake2_merkle::Blake2sMerkleHasher;

use super::chain::{MergedProof, Opening, Role, Statement, TOp};
use super::fold::{DeepStatement, FoldStatement};
use super::record::{InnerShape, MergedFolded};
use crate::wire::{DecodeError, canonical, last_layer_canonical};

/// Refuse anything bigger before decoding: the honest bundle at the node config is ~1.1 MB of stark plus its statements.
pub const MAX_BYTES: usize = 16 << 20;

type W8 = [u32; 8];
type OpW = (u8, Vec<u32>, u32, u64);
type OpeningW = (W8, u32, Vec<(u32, Vec<u32>)>);
type StatementW = (Vec<OpW>, Vec<W8>, Vec<u8>, W8, Vec<OpeningW>, Vec<u64>);
type BatchW = ((SecureField, SecureField), SecureField, SecureField, SecureField);
type DeepW = (u32, Vec<u64>, Vec<Vec<BaseField>>, SecureField, Vec<BatchW>, Vec<(u64, u64)>, Vec<SecureField>,
              Vec<(u64, u64)>, Vec<SecureField>);
type MergedW = (u32, Vec<SecureField>, Vec<SecureField>, SecureField, Vec<SecureField>, StarkProof<Blake2sMerkleHasher>);
type FoldW = (u32, Vec<SecureField>, Vec<u64>, Vec<Vec<Vec<SecureField>>>, SecureField);
type BundleW = (Vec<OpW>, StatementW, DeepW, MergedW, FoldW);

fn op_w(o: &TOp) -> OpW {
    match o {
        TOp::Mix(w) => (0, w.clone(), 0, 0),
        TOp::Draw => (1, vec![], 0, 0),
        TOp::Pow(bits, nonce) => (2, vec![], *bits, *nonce),
    }
}
fn op_r((tag, w, bits, nonce): OpW) -> Result<TOp, DecodeError> {
    match tag {
        0 => Ok(TOp::Mix(w)),
        1 => Ok(TOp::Draw),
        2 => Ok(TOp::Pow(bits, nonce)),
        _ => Err(DecodeError::Malformed(format!("op tag {tag}"))),
    }
}
fn role_w(r: &Role) -> u8 {
    match r {
        Role::Bits => 0,
        Role::Felt => 1,
        Role::Retry => 2,
    }
}
fn role_r(t: u8) -> Result<Role, DecodeError> {
    match t {
        0 => Ok(Role::Bits),
        1 => Ok(Role::Felt),
        2 => Ok(Role::Retry),
        _ => Err(DecodeError::Malformed(format!("role tag {t}"))),
    }
}
fn us(v: &[usize]) -> Vec<u64> {
    v.iter().map(|&x| x as u64).collect()
}
fn u(x: u64) -> Result<usize, DecodeError> {
    usize::try_from(x).map_err(|_| DecodeError::Malformed("index out of range".into()))
}
fn pairs_w(v: &[(usize, usize)]) -> Vec<(u64, u64)> {
    v.iter().map(|&(a, b)| (a as u64, b as u64)).collect()
}
fn pairs_r(v: Vec<(u64, u64)>) -> Result<Vec<(usize, usize)>, DecodeError> {
    v.into_iter().map(|(a, b)| Ok((u(a)?, u(b)?))).collect()
}

fn to_w(b: &MergedFolded) -> (Vec<OpW>, StatementW, DeepW, (u32, &[SecureField], &[SecureField], SecureField, &[SecureField], &StarkProof<Blake2sMerkleHasher>), FoldW) {
    let c = &b.chain;
    let chain = (c.ops.iter().map(op_w).collect(), c.draws.clone(), c.roles.iter().map(role_w).collect(), c.fin,
                 c.opens.iter().map(|o| (o.root, o.height, o.queries.clone())).collect(), us(&c.root_ops));
    let d = &b.deep;
    let deep = (d.lifting_log, us(&d.queries), d.rows.clone(), d.random_coeff,
                d.batches.iter().map(|(p, cz, a, bz)| ((p.x, p.y), *cz, *a, *bz)).collect(), pairs_w(&d.terms),
                d.values.clone(), pairs_w(&d.lterms), d.answers.clone());
    let m = &b.merged_proof;
    let merged = (m.log_size, &m.chain_sums[..], &m.deep_sums[..], m.bridge_sum, &m.fold_sums[..], &m.stark);
    let f = &b.fold;
    let fold = (f.column_log, f.alphas.clone(), us(&f.queries), f.opened.clone(), f.last);
    (b.entry.iter().map(op_w).collect(), chain, deep, merged, fold)
}

pub fn encode(b: &MergedFolded) -> Vec<u8> {
    bincode::serialize(&to_w(b)).expect("serialize")
}

pub fn decode(bytes: &[u8]) -> Result<MergedFolded, DecodeError> {
    use bincode::Options;
    if bytes.len() > MAX_BYTES {
        return Err(DecodeError::TooLarge);
    }
    let (entry, chain, deep, merged, fold): BundleW = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .with_little_endian()
        .with_limit(bytes.len() as u64)
        .reject_trailing_bytes()
        .deserialize(bytes)
        .map_err(|e| DecodeError::Malformed(format!("{e}")))?;
    // the field parts only: the DEEP rows and every SecureField, the stark (hash words, draws and leaf words are u32s)
    canonical(&(&deep.2, &deep.3, &deep.4, &deep.6, &deep.8))?;
    canonical(&(&merged.1, &merged.2, &merged.3, &merged.4, &merged.5))?;
    canonical(&(&fold.1, &fold.3, &fold.4))?;
    last_layer_canonical(&merged.5)?;
    let (ops, draws, roles, fin, opens, root_ops) = chain;
    let chain = Statement {
        ops: ops.into_iter().map(op_r).collect::<Result<_, _>>()?,
        draws,
        roles: roles.into_iter().map(role_r).collect::<Result<_, _>>()?,
        fin,
        opens: opens.into_iter().map(|(root, height, queries)| Opening { root, height, queries }).collect(),
        root_ops: root_ops.into_iter().map(u).collect::<Result<_, _>>()?,
    };
    let (lifting_log, queries, rows, random_coeff, batches, terms, values, lterms, answers) = deep;
    let deep = DeepStatement {
        lifting_log,
        queries: queries.into_iter().map(u).collect::<Result<_, _>>()?,
        rows,
        random_coeff,
        batches: batches.into_iter().map(|((x, y), cz, a, bz)| (CirclePoint { x, y }, cz, a, bz)).collect(),
        terms: pairs_r(terms)?,
        values,
        lterms: pairs_r(lterms)?,
        answers,
    };
    let (log_size, chain_sums, deep_sums, bridge_sum, fold_sums, stark) = merged;
    let merged_proof = MergedProof { log_size, chain_sums, deep_sums, bridge_sum, fold_sums, stark };
    let (column_log, alphas, fqueries, opened, last) = fold;
    let fold = FoldStatement { column_log, alphas, queries: fqueries.into_iter().map(u).collect::<Result<_, _>>()?, opened, last };
    let b = MergedFolded { entry: entry.into_iter().map(op_r).collect::<Result<_, _>>()?, chain, deep, merged_proof, fold };
    // ONE ENCODING PER BUNDLE: what decodes must be what encodes, byte for byte (a Draw with words, a Mix with a nonce)
    if encode(&b) != bytes {
        return Err(DecodeError::NonCanonical);
    }
    Ok(b)
}

/// The inner shape is L1's OWN input (derived from the settlement it is asked to accept, never the bundle's), so the
/// cap is small; the decode is as strict as the bundle's all the same: one encoding per shape.
pub const MAX_SHAPE_BYTES: usize = 1 << 20;

type ShapeW = (u32, Vec<u32>, Vec<Vec<u32>>, Vec<Vec<Vec<(SecureField, SecureField)>>>, Vec<u64>, Option<(u32, u32)>);

pub fn encode_shape(s: &InnerShape) -> Vec<u8> {
    let w: ShapeW = (s.lifting_log, s.heights.clone(), s.column_log_sizes.iter().cloned().collect(),
                     s.shifts.iter().map(|t| t.iter().map(|c| c.iter().map(|p| (p.x, p.y)).collect()).collect()).collect(),
                     us(&s.root_ops), s.grinds);
    bincode::serialize(&w).expect("serialize")
}

pub fn decode_shape(bytes: &[u8]) -> Result<InnerShape, DecodeError> {
    use bincode::Options;
    if bytes.len() > MAX_SHAPE_BYTES {
        return Err(DecodeError::TooLarge);
    }
    let (lifting_log, heights, cls, shifts, root_ops, grinds): ShapeW = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .with_little_endian()
        .with_limit(bytes.len() as u64)
        .reject_trailing_bytes()
        .deserialize(bytes)
        .map_err(|e| DecodeError::Malformed(format!("{e}")))?;
    canonical(&shifts)?;
    let s = InnerShape {
        lifting_log,
        heights,
        column_log_sizes: stwo::core::pcs::TreeVec::new(cls),
        shifts: shifts.into_iter().map(|t| t.into_iter().map(|c| c.into_iter().map(|(x, y)| CirclePoint { x, y }).collect()).collect()).collect(),
        root_ops: root_ops.into_iter().map(u).collect::<Result<_, _>>()?,
        grinds,
    };
    if encode_shape(&s) != bytes {
        return Err(DecodeError::NonCanonical);
    }
    Ok(s)
}
