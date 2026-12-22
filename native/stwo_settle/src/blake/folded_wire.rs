//! #247 step 3: the folded settlement's byte format, and the decode L1 runs on bytes it did not make: the plain proof's
//! public part (vm_air::VmPublic) and record::MergedFolded WITHOUT the transcript's ops, roles and root positions. Those
//! are not the prover's to say: vm_air::verify_folded_vm derives them from the statement.
//!
//! FORMAT: bincode 1 (fixed-int, little-endian) of the tuple below, every struct as a tuple of its fields in declaration
//! order, every usize as a u64, the grind nonces as (interaction, composition, oods), a CirclePoint as (x, y).
//! The DEEP rows are not in it: record::folded_links reads them back from the opened leaves.
//!
//! DECODE IS STRICT, by the rules of crate::wire::decode (the settle proof's format):
//!  - the input length is capped (MAX_BYTES) before anything is allocated;
//!  - trailing bytes are refused;
//!  - every FIELD element (the DEEP rows, every SecureField, the stark) must be a canonical M31, and the FRI last
//!    layer's size field must be canonical (crate::wire::canonical, last_layer_canonical). Hash words, draws and
//!    leaf words are raw u32s and are not;
//!  - the decoded bundle must re-encode to the SAME bytes, so one bundle has one encoding.
// INVARIANT: a change to VmPublic, MergedFolded or any struct they hold changes this format; vm_prove (VM_FOLD=1)
// verifies the honest bundle through it and refuses each forged one
// (tests/test_a_stwo_proof_of_contract_execution_proves_its_io_log_and_refuses_forgeries.py, checks 2g-2h).

use stwo::core::circle::CirclePoint;
use stwo::core::fields::qm31::SecureField;
use stwo::core::proof::StarkProof;
use stwo::core::vcs_lifted::blake2_merkle::Blake2sMerkleHasher;

use super::chain::{MergedProof, Opening, Statement};
use super::fold::{DeepStatement, FoldStatement};
use super::grind::TailNonces;
use super::record::MergedFolded;
use super::vm_air::VmPublic;
use crate::wire::{DecodeError, canonical, last_layer_canonical};

/// Refuse anything bigger before decoding: the honest bundle at the node config is ~1 MB of stark plus its statements.
pub const MAX_BYTES: usize = 16 << 20;

type W8 = [u32; 8];
type PublicW = (Vec<u32>, Vec<SecureField>, (u64, u64, u64), u64);
type OpeningW = (W8, u32, Vec<(u32, Vec<u32>)>);
type ChainW = (Vec<W8>, W8, Vec<OpeningW>);
type BatchW = ((SecureField, SecureField), SecureField, SecureField, SecureField);
type DeepW = (u32, Vec<u64>, SecureField, Vec<BatchW>, Vec<(u64, u64)>, Vec<SecureField>,
              Vec<(u64, u64)>, Vec<SecureField>);
type MergedW = (u32, Vec<SecureField>, Vec<SecureField>, SecureField, Vec<SecureField>, StarkProof<Blake2sMerkleHasher>);
type FoldW = (u32, Vec<SecureField>, Vec<u64>, Vec<Vec<Vec<SecureField>>>, SecureField);
type BundleW = (PublicW, ChainW, DeepW, MergedW, FoldW);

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

fn to_w<'a>(p: &VmPublic, b: &'a MergedFolded) -> (PublicW, ChainW, DeepW, (u32, &'a [SecureField], &'a [SecureField], SecureField, &'a [SecureField], &'a StarkProof<Blake2sMerkleHasher>), FoldW) {
    let c = &b.chain;
    let public = (p.tab_mult.clone(), p.sums.clone(), (p.interaction_nonce, p.tail.composition, p.tail.oods), p.proof_of_work);
    let chain = (c.draws.clone(), c.fin, c.opens.iter().map(|o| (o.root, o.height, o.queries.clone())).collect());
    let d = &b.deep;
    let deep = (d.lifting_log, us(&d.queries), d.random_coeff,
                d.batches.iter().map(|(p, cz, a, bz)| ((p.x, p.y), *cz, *a, *bz)).collect(), pairs_w(&d.terms),
                d.values.clone(), pairs_w(&d.lterms), d.answers.clone());
    let m = &b.merged_proof;
    let merged = (m.log_size, &m.chain_sums[..], &m.deep_sums[..], m.bridge_sum, &m.fold_sums[..], &m.stark);
    let f = &b.fold;
    let fold = (f.column_log, f.alphas.clone(), us(&f.queries), f.opened.clone(), f.last);
    (public, chain, deep, merged, fold)
}

pub fn encode(public: &VmPublic, b: &MergedFolded) -> Vec<u8> {
    bincode::serialize(&to_w(public, b)).expect("serialize")
}

/// The bundle's entry, chain.ops, chain.roles, chain.root_ops and deep.rows come back EMPTY: the verifier derives them.
pub fn decode(bytes: &[u8]) -> Result<(VmPublic, MergedFolded), DecodeError> {
    use bincode::Options;
    if bytes.len() > MAX_BYTES {
        return Err(DecodeError::TooLarge);
    }
    let (public, chain, deep, merged, fold): BundleW = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .with_little_endian()
        .with_limit(bytes.len() as u64)
        .reject_trailing_bytes()
        .deserialize(bytes)
        .map_err(|e| DecodeError::Malformed(format!("{e}")))?;
    // the field parts only: the public part (its nonces are u64s), the DEEP rows and every SecureField, the stark (hash words, draws and leaf words are u32s)
    canonical(&(&public.0, &public.1))?;
    canonical(&(&deep.2, &deep.3, &deep.5, &deep.7))?;
    canonical(&(&merged.1, &merged.2, &merged.3, &merged.4, &merged.5))?;
    canonical(&(&fold.1, &fold.3, &fold.4))?;
    last_layer_canonical(&merged.5)?;
    let (tab_mult, sums, (interaction_nonce, composition, oods), proof_of_work) = public;
    let public = VmPublic { tab_mult, sums, interaction_nonce, tail: TailNonces { composition, oods }, proof_of_work };
    let (draws, fin, opens) = chain;
    let chain = Statement {
        ops: vec![],
        draws,
        roles: vec![],
        fin,
        opens: opens.into_iter().map(|(root, height, queries)| Opening { root, height, queries }).collect(),
        root_ops: vec![],
    };
    let (lifting_log, queries, random_coeff, batches, terms, values, lterms, answers) = deep;
    let deep = DeepStatement {
        lifting_log,
        queries: queries.into_iter().map(u).collect::<Result<_, _>>()?,
        rows: vec![],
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
    let b = MergedFolded { entry: vec![], chain, deep, merged_proof, fold };
    // ONE ENCODING PER BUNDLE: what decodes must be what encodes, byte for byte
    if encode(&public, &b) != bytes {
        return Err(DecodeError::NonCanonical);
    }
    Ok((public, b))
}
