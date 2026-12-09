//! NADO signature proofs (doc/signature-proofs.md): one Stwo STARK stating that SLH-DSA-SHA2-128f signatures verify.
//!
//! SHADOW ONLY. Nothing in consensus reads a proof made here; the crate exists to measure what it costs to let a
//! proof stand in for the signatures the wallets already make (operator 2026-12-09, after Starknet L1's design notes
//! section 8: "implement those two concepts"). No new signature scheme: the circuit verifies FIPS 205
//! slh_verify_internal for the SHA2-128f parameter set, the exact bytes native/pqsig accepts (id 5).
//!
//! WHAT IS PROVEN, AND WHAT IS LEFT OUTSIDE. For a statement (PK.seed, PK.root, digest):
//!   * every F, H and T_l call of FIPS 205 Algorithms 17 (fors_pkFromSig), 8 (wots_pkFromSig), 11 (xmss_pkFromSig)
//!     and 13 (ht_verify) is a SHA-256 compression constrained bit by bit in the AIR, under the SHA2 instantiation
//!     (section 11.2.1: SHA-256(PK.seed || 0^48 || ADRSc || M), the PK.seed block being one fixed midstate);
//!   * the WOTS+ digits of each layer are the base-16 digits (and checksum) of the node the layer below computed,
//!     decomposed in the circuit, and each chain starts at its digit;
//!   * the last XMSS root equals PK.root.
//! The digest H_msg(R, PK.seed, PK.root, M) (MGF1-SHA-256, two dozen compressions over the whole message) is NOT in
//! the circuit: the verifier computes it from (pk, message, R) itself and the statement binds it, so a proof record
//! carries R (16 bytes) beside the proof. Everything the digest decides (the FORS indices, idx_tree, idx_leaf, hence
//! every ADRS and every Merkle direction) enters as public input through the LogUp sum. The signature's other
//! 17,072 bytes are witness: the proof shows that SOME signature with this R verifies, which is what verification
//! means.
//!
//! SHAPE. A circuit has a fixed shape and a WOTS+ chain runs a number of steps its digit chooses, so (as in Starknet
//! L1's slh_circuit.rs, which does it for BLAKE2s) every chain gets all w - 1 = 15 compressions at hash addresses
//! 0..14; position p takes the signature value when p <= digit and the previous position's output otherwise, so the
//! output of position 14 is the chain's end for every digit. 12,076 compressions per signature, 68 trace rows each.

pub mod air;
pub mod layout;
#[cfg(feature = "prover")]
pub mod prover;

use sha2::Digest;

// ------------------------------------------------------------------------------------------------ SLH-DSA-SHA2-128f

pub const N: usize = 16;
pub const H_FULL: usize = 66;
pub const D: usize = 22;
pub const HP: usize = 3;
pub const A: usize = 6;
pub const K: usize = 33;
pub const W: usize = 16;
pub const LEN1: usize = 32;
pub const LEN2: usize = 3;
pub const LEN: usize = LEN1 + LEN2;
pub const M_BYTES: usize = 34;
pub const SIG_BYTES: usize = N + K * (1 + A) * N + (H_FULL + D * LEN) * N; // 17,088
pub const PK_BYTES: usize = 2 * N;

pub const IV: [u32; 8] = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
pub const KC: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
    0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
    0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
    0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/// One SHA-256 compression (the sha2 crate's), the function every trace row group evaluates.
pub fn compress(state: &[u32; 8], block: &[u32; 16]) -> [u32; 8] {
    let mut bytes = [0u8; 64];
    for (i, w) in block.iter().enumerate() {
        bytes[4 * i..4 * i + 4].copy_from_slice(&w.to_be_bytes());
    }
    let mut s = *state;
    sha2::compress256(&mut s, &[*sha2::digest::generic_array::GenericArray::from_slice(&bytes)]);
    s
}

/// The 16-bit limbs of a state or a block, most significant first (byte order): limb 2i = word i >> 16.
pub fn limbs_of(words: &[u32]) -> Vec<u32> {
    words.iter().flat_map(|w| [w >> 16, w & 0xffff]).collect()
}

/// ADRSc, the 22-byte compressed address of the SHA2 instantiation (FIPS 205 section 11.2):
/// layer (1) || tree address low 8 bytes || type (1) || key pair || chain / height || hash / index.
pub fn adrsc(layer: u32, tree: u64, typ: u32, w1: u32, w2: u32, w3: u32) -> [u8; 22] {
    let mut a = [0u8; 22];
    a[0] = layer as u8;
    a[1..9].copy_from_slice(&tree.to_be_bytes());
    a[9] = typ as u8;
    a[10..14].copy_from_slice(&w1.to_be_bytes());
    a[14..18].copy_from_slice(&w2.to_be_bytes());
    a[18..22].copy_from_slice(&w3.to_be_bytes());
    a
}
pub const WOTS_HASH: u32 = 0;
pub const WOTS_PK: u32 = 1;
pub const TREE: u32 = 2;
pub const FORS_TREE: u32 = 3;
pub const FORS_ROOTS: u32 = 4;

/// What a proof is about: the public key and the message digest. The verifier builds it from (pk, message, R).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Statement {
    pub pk_seed: [u8; N],
    pub pk_root: [u8; N],
    pub digest: [u8; M_BYTES],
}

impl Statement {
    /// H_msg(R, PK.seed, PK.root, M) = MGF1-SHA-256(R || PK.seed || SHA-256(R || PK.seed || PK.root || M), m)
    /// (FIPS 205 section 11.2.1), computed natively: the circuit takes the digest as given.
    pub fn new(pk: &[u8; PK_BYTES], msg: &[u8], r: &[u8; N]) -> Self {
        let (seed, root) = (&pk[..N], &pk[N..]);
        let inner = sha2::Sha256::new().chain_update(r).chain_update(seed).chain_update(root).chain_update(msg).finalize();
        let mut out = Vec::with_capacity(64);
        for ctr in 0u32..2 {
            out.extend_from_slice(
                &sha2::Sha256::new().chain_update(r).chain_update(seed).chain_update(inner).chain_update(ctr.to_be_bytes()).finalize(),
            );
        }
        let mut digest = [0u8; M_BYTES];
        digest.copy_from_slice(&out[..M_BYTES]);
        Statement { pk_seed: seed.try_into().unwrap(), pk_root: root.try_into().unwrap(), digest }
    }
    /// base_2b(md, a, k) (FIPS 205 Algorithm 4): the FORS leaf indices, big-endian bit chunks of the first 25 bytes.
    pub fn fors_indices(&self) -> [u32; K] {
        let md = &self.digest[..(K * A).div_ceil(8)];
        let (mut total, mut bits, mut i) = (0u64, 0u32, 0usize);
        std::array::from_fn(|_| {
            while bits < A as u32 {
                total = (total << 8) | md[i] as u64;
                i += 1;
                bits += 8;
            }
            bits -= A as u32;
            ((total >> bits) & ((1 << A) - 1)) as u32
        })
    }
    pub fn idx_tree(&self) -> u64 {
        let o = (K * A).div_ceil(8);
        u64::from_be_bytes(self.digest[o..o + 8].try_into().unwrap()) & ((1u64 << (H_FULL - H_FULL / D)) - 1)
    }
    pub fn idx_leaf(&self) -> u32 {
        let o = (K * A).div_ceil(8) + 8;
        (self.digest[o] as u32) & ((1 << (H_FULL / D)) - 1)
    }
    /// ht_verify's tree address and leaf index at layer l (FIPS 205 Algorithm 13).
    pub fn tree(&self, l: usize) -> u64 {
        if l * HP >= 64 { 0 } else { self.idx_tree() >> (l * HP) }
    }
    pub fn leaf(&self, l: usize) -> u32 {
        if l == 0 { self.idx_leaf() } else { (self.tree(l - 1) & ((1 << HP) - 1)) as u32 }
    }
    /// The SHA-256 state after the PK.seed || 0^48 block: the start state of every F, H and T.
    pub fn midstate(&self) -> [u32; 8] {
        let mut b = [0u32; 16];
        for i in 0..4 {
            b[i] = u32::from_be_bytes(self.pk_seed[4 * i..4 * i + 4].try_into().unwrap());
        }
        compress(&IV, &b)
    }
    pub fn root_limbs(&self) -> [u32; 8] {
        std::array::from_fn(|k| u16::from_be_bytes([self.pk_root[2 * k], self.pk_root[2 * k + 1]]) as u32)
    }
}

/// WOTS+ message digits: the 32 base-16 digits of the node and the three of its checksum (FIPS 205 Algorithm 8).
pub fn wots_digits(node_limbs: &[u32; 8]) -> [u32; LEN] {
    let mut d = [0u32; LEN];
    for k in 0..8 {
        for q in 0..4 {
            d[4 * k + q] = (node_limbs[k] >> (12 - 4 * q)) & 0xf;
        }
    }
    let csum: u32 = d[..LEN1].iter().map(|x| 15 - x).sum();
    d[32] = (csum >> 8) & 0xf;
    d[33] = (csum >> 4) & 0xf;
    d[34] = csum & 0xf;
    d
}

/// Where the 16-byte value a compression reads as S sits in the signature.
pub fn sig_offset_wots(l: usize, i: usize) -> usize {
    N + K * (1 + A) * N + l * (LEN + HP) * N + i * N
}
pub fn sig_offset_xmss_auth(l: usize, k: usize) -> usize {
    N + K * (1 + A) * N + l * (LEN + HP) * N + LEN * N + k * N
}
pub fn sig_offset_fors_sk(i: usize) -> usize {
    N + i * (1 + A) * N
}
pub fn sig_offset_fors_auth(i: usize, j: usize) -> usize {
    N + i * (1 + A) * N + (1 + j) * N
}

// ------------------------------------------------------------------------------------------------ proof and verifier

use stwo::core::channel::{Blake2sChannel, Channel};
use stwo::core::fields::qm31::SecureField;
use stwo::core::fri::FriConfig;
use stwo::core::pcs::{CommitmentSchemeVerifier, PcsConfig};
use stwo::core::proof::StarkProof;
use stwo::core::vcs_lifted::blake2_merkle::{Blake2sMerkleChannel, Blake2sMerkleHasher};
use stwo::core::vcs_lifted::merkle_hasher::MerkleHasherLifted;
use stwo_constraint_framework::TraceLocationAllocator;

pub type Root = <Blake2sMerkleHasher as MerkleHasherLifted>::Hash;

#[derive(Clone)]
pub struct SigProof {
    pub stark: StarkProof<Blake2sMerkleHasher>,
    /// the LogUp claimed sums of the SHA and DIGITS components
    pub claimed: [SecureField; 2],
}
impl SigProof {
    pub fn size_bytes(&self) -> usize {
        self.stark.size_estimate() + 2 * 16
    }
}

/// The PCS configuration: blowup 2^log_blowup, n_queries FRI queries, pow_bits of grinding. Stwo's conjectured
/// security is n_queries * log_blowup + pow_bits.
pub fn config(log_blowup: u32, n_queries: usize, pow_bits: u32) -> PcsConfig {
    PcsConfig { pow_bits, fri_config: FriConfig::new(0, log_blowup, n_queries, 1), min_lifting_log_size: 0 }
}

/// The statement enters the transcript before anything is committed: the configuration, the layout's size and every
/// public limb (PK.seed's midstate, every ADRS, every Merkle direction, PK.root), so the LogUp challenges depend on
/// all of it.
pub fn mix_statement(channel: &mut Blake2sChannel, lay: &layout::Layout, values: &[u32], cfg: PcsConfig) {
    cfg.mix_into(channel);
    channel.mix_u32s(&[lay.comps.len() as u32, lay.digits.len() as u32, values.len() as u32]);
    channel.mix_u32s(values);
}

/// Verify a proof of the layout's computation for public limbs `values`, against the pinned preprocessed root.
pub fn verify_layout(lay: &layout::Layout, values: &[u32], proof: SigProof, cfg: PcsConfig, prep_root: Root) -> Result<(), String> {
    use air::*;
    if proof.stark.config != cfg {
        return Err("unexpected PCS config".into());
    }
    if values.len() != lay.pubs.len() {
        return Err("wrong number of public limbs".into());
    }
    if proof.stark.commitments.len() < 3 || proof.stark.commitments[0] != prep_root {
        return Err("the preprocessed columns are not this layout's".into());
    }
    let (log, dlog) = (lay.log_rows(), lay.log_digit_rows());
    let channel = &mut Blake2sChannel::default();
    mix_statement(channel, lay, values, cfg);
    let cs = &mut CommitmentSchemeVerifier::<Blake2sMerkleChannel>::new(cfg);
    let sizes = |rel: Wire| {
        let alloc = &mut TraceLocationAllocator::new_with_preprocessed_columns(&preprocessed_ids());
        let a = ShaComponent::new(alloc, ShaEval { log, rel: rel.clone() }, SecureField::zero());
        let b = DigitsComponent::new(alloc, DigitsEval { log: dlog, rel }, SecureField::zero());
        let (sa, sb) = (stwo::core::air::Component::trace_log_degree_bounds(&a), stwo::core::air::Component::trace_log_degree_bounds(&b));
        (1..3).map(|t| sa[t].iter().chain(sb[t].iter()).copied().collect::<Vec<u32>>()).collect::<Vec<_>>()
    };
    let sz = sizes(Wire::dummy());
    let prep_sizes: Vec<u32> = std::iter::repeat_n(log, n_sha_prep()).chain(std::iter::repeat_n(dlog, DIG_PREP.len())).collect();
    cs.commit(proof.stark.commitments[0], &prep_sizes, channel);
    cs.commit(proof.stark.commitments[1], &sz[0], channel);
    let rel = Wire::draw(channel);
    let total = proof.claimed[0] + proof.claimed[1] + public_sum(lay, &rel, values);
    if total != SecureField::zero() {
        return Err("the LogUp sum is not zero: a value read is not the value written (or not the public one)".into());
    }
    channel.mix_felts(&proof.claimed);
    cs.commit(proof.stark.commitments[2], &sz[1], channel);
    let alloc = &mut TraceLocationAllocator::new_with_preprocessed_columns(&preprocessed_ids());
    let a = ShaComponent::new(alloc, ShaEval { log, rel: rel.clone() }, proof.claimed[0]);
    let b = DigitsComponent::new(alloc, DigitsEval { log: dlog, rel }, proof.claimed[1]);
    stwo::core::verifier::verify(&[&a, &b], channel, cs, proof.stark).map_err(|e| format!("{e:?}"))
}

/// Verify that `proof` (with each signature's R) shows valid SLH-DSA-SHA2-128f signatures: [(pk, message, R)].
pub fn verify_signatures(lay: &layout::Layout, items: &[(&[u8; PK_BYTES], &[u8], [u8; N])], proof: SigProof, cfg: PcsConfig, prep_root: Root) -> Result<(), String> {
    if items.len() != lay.digits.len() / D {
        return Err("the layout is for another number of signatures".into());
    }
    let st: Vec<Statement> = items.iter().map(|(pk, msg, r)| Statement::new(pk, msg, r)).collect();
    let values = air::public_values(lay, &st);
    verify_layout(lay, &values, proof, cfg, prep_root)
}

use num_traits::Zero;

#[cfg(test)]
mod tests;
