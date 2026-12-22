//! #247 step 3: the folded settlement's byte format, and the decode L1 runs on bytes it did not make: the plain proof's
//! public part (vm_air::VmPublic) and record::MergedFolded WITHOUT its entry and ops, which are not the prover's to say:
//! vm_air::verify_folded_vm derives them from the statement. The inner proof's opened leaves are not in it either: they
//! are the shared trace's own (record::statements).
//!
//! FORMAT: bincode 1 (fixed-int, little-endian) of the tuple below, every struct as a tuple of its fields in declaration
//! order, the grind nonces as (interaction, composition, oods).
//!
//! DECODE IS STRICT, by the rules of crate::wire::decode (the settle proof's format):
//!  - the input length is capped (MAX_BYTES) before anything is allocated;
//!  - trailing bytes are refused;
//!  - every FIELD element (every SecureField, the stark) must be a canonical M31, and the FRI last
//!    layer's size field must be canonical (crate::wire::canonical, last_layer_canonical). Hash words and
//!    draws are raw u32s and are not;
//!  - the decoded bundle must re-encode to the SAME bytes, so one bundle has one encoding.
// INVARIANT: a change to VmPublic, MergedFolded or any struct they hold changes this format; vm_prove (VM_FOLD=1)
// verifies the honest bundle through it and refuses each forged one
// (tests/test_a_stwo_proof_of_contract_execution_proves_its_io_log_and_refuses_forgeries.py, checks 2g-2h).

use stwo::core::fields::qm31::SecureField;
use stwo::core::proof::StarkProof;
use stwo::core::vcs_lifted::blake2_merkle::Blake2sMerkleHasher;

use super::chain::MergedProof;
use super::grind::TailNonces;
use super::record::MergedFolded;
use super::vm_air::VmPublic;
use crate::wire::{DecodeError, canonical, last_layer_canonical};

/// Refuse anything bigger before decoding: the honest bundle at the node config is ~1 MB of stark plus its statements.
pub const MAX_BYTES: usize = 16 << 20;

type W8 = [u32; 8];
type PublicW = (Vec<u32>, Vec<SecureField>, (u64, u64, u64), u64, Vec<SecureField>, SecureField);
type TranscriptW = (Vec<W8>, W8);
type OpenedW = Vec<Vec<Vec<SecureField>>>;
type MergedW = (u32, Vec<SecureField>, Vec<SecureField>, SecureField, Vec<SecureField>, StarkProof<Blake2sMerkleHasher>);
type BundleW = (PublicW, TranscriptW, OpenedW, MergedW);

pub fn encode(p: &VmPublic, b: &MergedFolded) -> Vec<u8> {
    let m = &b.merged_proof;
    let public = (&p.tab_mult, &p.sums, (p.interaction_nonce, p.tail.composition, p.tail.oods), p.proof_of_work, &p.sampled, p.last);
    let merged = (m.log_size, &m.chain_sums, &m.deep_sums, m.bridge_sum, &m.fold_sums, &m.stark);
    bincode::serialize(&(public, (&b.draws, b.fin), &b.opened, merged)).expect("serialize")
}

/// The bundle's entry and ops come back EMPTY: the verifier derives them.
pub fn decode(bytes: &[u8]) -> Result<(VmPublic, MergedFolded), DecodeError> {
    use bincode::Options;
    if bytes.len() > MAX_BYTES {
        return Err(DecodeError::TooLarge);
    }
    let (public, (draws, fin), opened, merged): BundleW = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .with_little_endian()
        .with_limit(bytes.len() as u64)
        .reject_trailing_bytes()
        .deserialize(bytes)
        .map_err(|e| DecodeError::Malformed(format!("{e}")))?;
    // the field parts only: the multiplicities, hash words and draws are u32s, the nonces u64s
    canonical(&(&public.1, &public.4, &public.5))?;
    canonical(&opened)?;
    canonical(&(&merged.1, &merged.2, &merged.3, &merged.4, &merged.5))?;
    last_layer_canonical(&merged.5)?;
    let (tab_mult, sums, (interaction_nonce, composition, oods), proof_of_work, sampled, last) = public;
    let public = VmPublic { tab_mult, sums, interaction_nonce, tail: TailNonces { composition, oods }, proof_of_work, sampled, last };
    let (log_size, chain_sums, deep_sums, bridge_sum, fold_sums, stark) = merged;
    let merged_proof = MergedProof { log_size, chain_sums, deep_sums, bridge_sum, fold_sums, stark };
    let b = MergedFolded { entry: vec![], ops: vec![], draws, fin, opened, merged_proof };
    // ONE ENCODING PER BUNDLE: what decodes must be what encodes, byte for byte
    if encode(&public, &b) != bytes {
        return Err(DecodeError::NonCanonical);
    }
    Ok((public, b))
}
