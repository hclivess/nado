//! #247: the HASH-CHAIN component. Plain BLAKE2s-256 (unkeyed, unpersonalised: stwo's channel and
//! Merkle hash) of messages of any length, one compression per row, over the same scheduler / rounds / XOR tables as
//! path.rs. What path.rs fixes as constants, this reads:
//!   * the chaining value h: the constant H0 on a hash's first block (`first`), the PREVIOUS row's digest otherwise
//!     (`cont`, mask -1);
//!   * v12 = IV4 ^ t, v13 = IV5 ^ t>>32, v14 = IV6 or !IV6 (last block): preprocessed, because a message's length fixes
//!     its byte counters and its last block, and the lengths are public;
//!   * digest = out[i] ^ out[i+8] ^ h[i], bytewise, with h a VARIABLE third operand.
//! TRANSCRIPT MODE: the rows are a Blake2sChannel's operations in order. A mix hashes (channel digest || data) and its
//! digest becomes the channel's next digest (an EPOCH); a draw hashes (digest || counter || 0u8), 37 bytes, and leaves
//! the digest alone. The digest each operation starts from is a LogUp link: the last row of the mix that produced epoch
//! e emits it with multiplicity = its consumers, the first row of every operation consumes (epoch it reads, m[0..8]).
//! The verifier is the source of epoch 0 (32 zero bytes, a fresh channel) and the consumer of the final digest.
//! MERKLE MODE, in the same trace after the transcript: each query's opening is a path of rows. The leaf is BLAKE2s
//! over the opened values (4 LE bytes each, stwo's update_leaf), any number of blocks; then one row per layer hashes
//! (left || right) in one compression. The child side is the PREVIOUS row's digest, on the left when the trace bit is
//! 0 and on the right when it is 1; the other half is the sibling, the prover's to supply (a wrong one cannot reach
//! the root). The position is a trace value: a node's parent index p satisfies child = 2p + bit, and the top row has
//! p = 0, which also bounds the leaf position below 2^height with no range check.
//! PROTOTYPE: the mixed data, the draws, the final digest, the opened values, the query positions and the roots are
//! public terms here; in the recursion they become links between the transcript, Merkle, DEEP and FRI parts, and then
//! the zero padding of a partial block needs its own constraint.
// #247 step 2b: the verifier half of this file builds on stable (no `prover` feature); every item that makes a trace or
// a proof is gated, item by item. INVARIANT: nothing a verify_* function reaches may sit behind the gate —
// tests/test_the_stwo_settle_verifier_builds_on_stable_without_the_prover.py builds this file without it.
#[cfg(feature = "prover")]
use std::simd::u32x16;

use itertools::{Itertools, chain};
#[cfg(feature = "prover")]
use itertools::multiunzip;
use num_traits::{One, Zero};
use stwo::core::air::Component;
use stwo::core::channel::{Blake2sChannel, Channel, MerkleChannel};
use stwo::core::fields::FieldExpOps;
use stwo::core::fields::m31::BaseField;
use stwo::core::fields::qm31::SecureField;
use stwo::core::pcs::{CommitmentSchemeVerifier, PcsConfig, TreeVec};
#[cfg(feature = "prover")]
use stwo::core::poly::circle::CanonicCoset;
use stwo::core::proof::StarkProof;
use stwo::core::vcs_lifted::blake2_merkle::{Blake2sMerkleChannel, Blake2sMerkleHasher};
use stwo::core::verifier::{VerificationError, verify};
#[cfg(feature = "prover")]
use stwo::prover::backend::simd::SimdBackend;
#[cfg(feature = "prover")]
use stwo::prover::backend::simd::column::BaseColumn;
#[cfg(feature = "prover")]
use stwo::prover::backend::simd::m31::PackedBaseField;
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
use super::preprocessed_columns::XorTable;
use super::round::{BlakeRoundComponent, BlakeRoundEval, RoundElements, blake_round_info};
use super::scheduler::{BlakeElements, BlakeSchedulerComponent, BlakeSchedulerEval, blake_scheduler_info};
#[cfg(feature = "prover")]
use super::scheduler::{self, BlakeInput};
use super::xor_table::{xor4, xor7, xor8, xor9, xor12};
use super::{BlakeXorElements, Fu32, N_ROUNDS};
#[cfg(feature = "prover")]
use super::{XorAccums, round};
use crate::csmt_ref::{IV, rounds};

pub const N_PUB: usize = 34;
relation!(ChainPubElements, N_PUB);
pub(super) const TAG_MSGA: u32 = 1;
pub(super) const TAG_MSGB: u32 = 2;
const TAG_DRAW: u32 = 3;
const TAG_CHAN: u32 = 4;
const TAG_POS: u32 = 5;
const TAG_ROOT: u32 = 6;

// the shape columns by name (stage 12: only "idx" is preprocessed, as chain_seq; the rest are trace columns)
#[allow(dead_code)]
const PRE: [&str; 32] = [
    "real", "first", "cont", "idx", "v12l", "v12h", "v13l", "v13h", "v14l", "v14h", "isdraw", "ctr", "puba", "pubb", "epin", "epout", "srcn",
    "chin", "lfirst", "lcont", "node", "top", "qkey", "felt", "retry", "pow1", "pow2", "zm0", "zm1", "zm2", "zm3", "ryld",
];
const C_REAL: usize = 0;
const C_FIRST: usize = 1;
const C_CONT: usize = 2;
const C_IDX: usize = 3;
const C_V: usize = 4; // v12l .. v14h: 4..10
const C_DRAW: usize = 10;
const C_CTR: usize = 11;
const C_PUBA: usize = 12;
const C_PUBB: usize = 13;
const C_EPIN: usize = 14;
const C_EPOUT: usize = 15;
const C_SRCN: usize = 16;
const C_CHIN: usize = 17; // a transcript op's first row: consumes the epoch it reads
const C_LFIRST: usize = 18; // a leaf's first row: its position is public (keyed by the global query index)
const C_LCONT: usize = 19; // a leaf's later rows: the position carries over
const C_NODE: usize = 20;
const C_TOP: usize = 21; // the root row of a path: position 0, digest = the tree's root
const C_QKEY: usize = 22;
const C_FELT: usize = 23; // a draw stwo takes as field elements: it must be ACCEPTED (every word < 2P)
const C_RETRY: usize = 24; // a draw draw_base_felts discards: it must be REJECTED (some word >= 2P)
const C_POW1: usize = 25; // a PoW check's first hash: (PREFIX, 0, 0, 0, the epoch it reads, n_bits = ctr)
const C_POW2: usize = 26; // its second hash: (the previous row's digest, the nonce: public)
const C_ZM: usize = 27; // zm0..zm3: 27..31, the trailing-zero multipliers on the second hash's first word (pow_zm)
const C_RYLD: usize = 31; // stage 7b: a linked root's mix row yields (TAG_ROOT, tree = qkey, m[8..16]) this many times
const N_PRE: usize = 32;
/// #247 stage 12: the chain's shape is witness (ChainEval.sel, drawn with the chain's Elements, standalone and merged
/// alike). Every column of PRE but `idx` is a trace column; `idx` becomes the preprocessed `seq`, the logical row
/// number of EVERY row, which depends on the log size alone, so the preprocessed tree no longer depends on the
/// transcript's shape. Each real row consumes
/// (CHAIN_FAM, seq, its 30 shape values) on ShapeElements and the verifier produces one tuple per shape row
/// (chain_shape_sum). INVARIANT: every PRE column other than REAL and IDX is in the tuple (a column outside it is free
/// for the prover); REAL is boolean and a row with REAL = 0 has every other shape column zero, so padding is inert as
/// it was. Because `seq` is fixed per row, the only row that can consume shape row r's tuple is row r: the real rows
/// are exactly the shape's rows, in the shape's order, which is what the -1 masks (h, pos) rely on.
/// The family tags on ShapeElements: BRIDGE 1, BFLY 2, FOLD_PT 3, DEEP_PT 4, H 5, W 6, LINE 7, CHAIN 8.
pub(super) const CHAIN_FAM: u32 = 8;
const N_SHAPE: usize = N_PRE - 2; // the tuple's shape values: PRE without REAL and IDX
// a tuple wider than the shared ShapeElements would be truncated by resize, leaving columns outside the binding
const _: () = assert!(2 + N_SHAPE <= SW);
fn shape_cols() -> impl Iterator<Item = usize> {
    (0..N_PRE).filter(|c| *c != C_REAL && *c != C_IDX)
}
fn pid(n: &str) -> PreProcessedColumnId {
    PreProcessedColumnId { id: format!("chain_{n}") }
}
fn h0() -> [u32; 8] {
    let mut h = IV;
    h[0] ^= 0x0101_0020;
    h
}
fn f(x: u32) -> BaseField {
    BaseField::from_u32_unchecked(x)
}
fn cst<E: EvalAtRow>(x: u32) -> E::F {
    E::F::from(f(x))
}
pub(super) fn limbs(w: &[u32]) -> Vec<u32> {
    w.iter().flat_map(|x| [x & 0xffff, x >> 16]).collect()
}

/// One channel operation: a mix of u32 words (mix_root / mix_u32s / mix_felts / mix_u64 are all this), or a draw.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TOp {
    Mix(Vec<u32>),
    Draw,
    /// #247 stage 6e: stwo's verify_pow_nonce(n_bits, nonce) on the current digest (core/channel/blake2s.rs):
    /// p = BLAKE2s(POW_PREFIX || 12 zero bytes || digest || n_bits), 52 bytes; r = BLAKE2s(p || nonce), 40 bytes;
    /// r as a little-endian u128 has >= n_bits trailing zeros. Two rows; the digest is untouched (stwo mixes the
    /// nonce with a separate mix_u64 after it). n_bits <= 32 here: the zeros are all in r's first word.
    Pow(u32, u64),
}

/// stwo's Blake2sChannel::POW_PREFIX.
pub const POW_PREFIX: u32 = 0x1234_5678;

/// What fixes an operation's rows: a mix's word count, a draw, or a proof-of-work check's n_bits.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum OpS {
    Mix(usize),
    Draw,
    Pow(u32),
}

/// stwo's check, outside the AIR: the two hashes and the trailing-zero count.
pub fn pow_ok(digest: &[u32; 8], bits: u32, nonce: u64) -> bool {
    let r = pow_hashes(digest, bits, nonce).1;
    bits <= 32 && (bits == 0 || r[0].trailing_zeros() >= bits)
}
fn pow_words(digest: &[u32; 8], bits: u32) -> Vec<u32> {
    chain![[POW_PREFIX, 0, 0, 0], *digest, [bits]].collect()
}
fn pow_hashes(digest: &[u32; 8], bits: u32, nonce: u64) -> ([u32; 8], [u32; 8]) {
    let mut sink = vec![];
    let p = hash_rows(&pow_words(digest, bits), 52, &mut sink, 0, 0, None);
    let r = hash_rows(&chain![p, [nonce as u32, (nonce >> 32) as u32]].collect_vec(), 40, &mut sink, 0, 0, None);
    (p, r)
}
/// The multiplier m_j on byte j of r's first word: byte = m_j·k_j with k_j a byte forces its low log2(m_j) bits to
/// zero (m_j = 256 forces the byte to zero: 256·k < 2^16 < P, and the byte is < 256). zm_j = m_j − 1, so a row that
/// is not a proof-of-work check (zm_j = 0) has k_j = the byte.
fn pow_zm(bits: u32) -> [u32; 4] {
    std::array::from_fn(|j| (1u32 << bits.saturating_sub(8 * j as u32).min(8)) - 1)
}

/// #247 stage 5: what the verifier does with a draw. stwo's draw_base_felts (core/channel/blake2s.rs) keeps a draw
/// only when all 8 words are < 2P = 2^32 - 2 and otherwise draws again; draw_u32s (the query positions) keeps every
/// draw. The AIR proves each FELT draw accepted and each RETRY draw rejected, so a transcript can neither take a field
/// element stwo would have discarded nor discard one stwo would have taken (choosing its alpha among several draws).
/// A rejected word is 0xFFFFFFFE or 0xFFFFFFFF; an accepted word's value mod P is its limbs' sum in M31, with no
/// reduction step. The SEQUENCE of roles (RETRY* FELT per field element) is the verifier's to check from the
/// structure it replays: it is public, in the statement and the preprocessed columns.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Role {
    Bits,
    Felt,
    Retry,
}

/// stwo's acceptance test for one draw (draw_base_felts).
pub fn accepted(d: &[u32; 8]) -> bool {
    d.iter().all(|&w| w < 2 * ((1u32 << 31) - 1))
}

/// One Merkle tree's openings: its root and height, and per query the leaf position and the opened row's values in
/// stwo's leaf order (columns sorted by log size).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Opening {
    pub root: [u32; 8],
    pub height: u32,
    pub queries: Vec<(u32, Vec<u32>)>,
}

/// The prover's side of a tree: its columns (equal length 2^height, stwo's leaf order) and the queried positions.
pub struct TreeIn {
    pub cols: Vec<Vec<u32>>,
    pub queries: Vec<u32>,
}

/// One query's path as the Merkle rows consume it: the position the statement CLAIMS, the position the path climbs
/// (equal unless a test tampers), the leaf's words in leaf order, and the siblings bottom-up.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct QueryPath {
    pub claimed: u32,
    pub pos: u32,
    pub leaf: Vec<u32>,
    pub siblings: Vec<[u32; 8]>,
}

/// #247 stage 4: a tree known only by its openings — a REAL stwo proof's, rebuilt from its shared witness by
/// merkle_ref::paths. The Merkle rows need no columns: the leaf words and a sibling per layer are the whole witness,
/// and the root is the commitment the proof was verified against.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PathTree {
    pub root: [u32; 8],
    pub height: u32,
    pub queries: Vec<QueryPath>,
}

impl PathTree {
    /// From stwo's openings of one tree (merkle_ref); None if stwo would refuse them.
    pub fn from_open(t: &super::merkle_ref::TreeOpen) -> Option<PathTree> {
        let ps = super::merkle_ref::paths(t).ok()?;
        Some(PathTree {
            root: t.root,
            height: t.height,
            queries: ps.into_iter()
                .map(|p| QueryPath { claimed: p.pos as u32, pos: p.pos as u32, leaf: p.leaf, siblings: p.siblings })
                .collect(),
        })
    }
}

impl TreeIn {
    /// Every queried path, from the full columns. WrongPos (the first query only) climbs the NEIGHBOUR's honest path
    /// and claims the query's position, exactly as the column form always did.
    fn paths(&self, wrong_pos: bool) -> PathTree {
        let layers = tree_layers(&self.cols);
        let height = (layers.len() - 1) as u32;
        let queries = self.queries.iter().enumerate()
            .map(|(i, &p0)| {
                let p = if wrong_pos && i == 0 { p0 ^ 1 } else { p0 };
                QueryPath {
                    claimed: p0,
                    pos: p,
                    leaf: self.cols.iter().map(|c| c[p as usize]).collect(),
                    siblings: (0..height as usize).map(|l| layers[l][((p >> l) ^ 1) as usize]).collect(),
                }
            })
            .collect();
        PathTree { root: layers[height as usize][0], height, queries }
    }
}

/// The public statement (prototype): the operations, the draws and the final digest; the Merkle openings.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Statement {
    pub ops: Vec<TOp>,
    pub draws: Vec<[u32; 8]>,
    /// one per draw (stage 5)
    pub roles: Vec<Role>,
    pub fin: [u32; 8],
    pub opens: Vec<Opening>,
    /// #247 stage 7b: per tree, the op that mixes its root (empty: the roots are public, the old statement). A linked
    /// root is PRIVATE: that op's words and the opening's root are not inputs (mix_into skips them, public_sum has no
    /// term for them); the trace links the mix row's root to every path's top row instead.
    /// Tree 0 is the exception (public_root): its root is linked AND a public input.
    pub root_ops: Vec<usize>,
}

/// Whether tree `t`'s linked root is a public input as well: tree 0 is the inner proof's PREPROCESSED commitment, a constant
/// of the inner AIR that L1 knows, so the statement names it.
// INVARIANT: a private tree-0 root would let a prover commit preprocessed columns of its own (another XOR table).
pub fn public_root(t: usize) -> bool {
    t == 0
}

/// What fixes the rows and the preprocessed columns: the op lengths, the draws' roles, and per tree (height, columns,
/// queries).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Shape {
    ops: Vec<OpS>,
    roles: Vec<Role>,
    trees: Vec<(u32, usize, usize)>,
    root_ops: Vec<usize>,
}

impl Statement {
    /// Op `i` mixes a linked root the statement does not name.
    fn private_root(&self, i: usize) -> bool {
        self.root_ops.iter().position(|&r| r == i).is_some_and(|t| !public_root(t))
    }
    /// The first `bridged` trees' leaf words stay out: only their number and position are the statement's.
    // INVARIANT: the same trees public_sum_with leaves out. Their words are committed in the base trace before any
    // element is drawn, so the challenges depend on them already; a verifier that mixed them would have to be sent them.
    pub(super) fn mix_into(&self, ch: &mut impl Channel, bridged: usize) {
        ch.mix_u64(self.ops.len() as u64);
        ch.mix_u64(self.root_ops.len() as u64);
        ch.mix_u32s(&self.root_ops.iter().map(|&i| i as u32).collect_vec());
        let linked = !self.root_ops.is_empty();
        for (i, o) in self.ops.iter().enumerate() {
            match o {
                // a linked root: its length only (the words are the trace's, never the statement's)
                TOp::Mix(w) if self.private_root(i) => ch.mix_u64(w.len() as u64),
                TOp::Mix(w) => {
                    ch.mix_u64(w.len() as u64);
                    ch.mix_u32s(w);
                }
                TOp::Draw => ch.mix_u64(u64::MAX),
                TOp::Pow(bits, nonce) => {
                    ch.mix_u64(u64::MAX - 1);
                    ch.mix_u64(*bits as u64);
                    ch.mix_u64(*nonce);
                }
            }
        }
        for d in &self.draws {
            ch.mix_u32s(d);
        }
        ch.mix_u64(self.roles.len() as u64);
        ch.mix_u32s(&self.roles.iter().map(|r| *r as u32).collect_vec());
        ch.mix_u32s(&self.fin);
        ch.mix_u64(self.opens.len() as u64);
        for (ti, t) in self.opens.iter().enumerate() {
            if !linked {
                ch.mix_u32s(&t.root);
            }
            ch.mix_u64(t.height as u64);
            ch.mix_u64(t.queries.len() as u64);
            for (p, vals) in &t.queries {
                ch.mix_u64(*p as u64);
                ch.mix_u64(vals.len() as u64);
                if ti >= bridged {
                    ch.mix_u32s(vals);
                }
            }
        }
    }
    /// None when the openings are not of one rectangular shape per tree (every query opens the same columns).
    pub fn shape(&self) -> Option<Shape> {
        let ops: Vec<OpS> = self.ops.iter().map(|o| op_shape(o)).collect();
        if self.roles.len() != ops.iter().filter(|o| **o == OpS::Draw).count() || ops.iter().any(|o| matches!(o, OpS::Pow(b) if *b > 32)) {
            return None;
        }
        let mut trees = vec![];
        for t in &self.opens {
            let nc = t.queries.first()?.1.len();
            if nc == 0 || t.height == 0 || t.height > 30 || t.queries.iter().any(|(_, v)| v.len() != nc) {
                return None;
            }
            trees.push((t.height, nc, t.queries.len()));
        }
        // a linked root is one 8-word mix (one block: the digest, then the root at m[8..16]), one per tree, distinct
        if !self.root_ops.is_empty()
            && (self.root_ops.len() != self.opens.len()
                || self.root_ops.iter().any(|&i| !matches!(self.ops.get(i), Some(TOp::Mix(w)) if w.len() == 8))
                || self.root_ops.iter().collect::<std::collections::BTreeSet<_>>().len() != self.root_ops.len())
        {
            return None;
        }
        Some(Shape { ops, roles: self.roles.clone(), trees, root_ops: self.root_ops.clone() })
    }
}

/// A message's byte length: the digest, then the data (a mix) or the counter and a zero byte (a draw).
fn msg_len(op: &OpS) -> usize {
    match op { OpS::Mix(n) => 32 + 4 * n, OpS::Draw => 37, OpS::Pow(_) => unreachable!("two hashes: pow_rows") }
}
fn op_shape(o: &TOp) -> OpS {
    match o { TOp::Mix(w) => OpS::Mix(w.len()), TOp::Draw => OpS::Draw, TOp::Pow(b, _) => OpS::Pow(*b) }
}
fn op_rows(o: &OpS) -> usize {
    match o { OpS::Pow(_) => 2, o => msg_len(o).div_ceil(64) }
}

/// A message as 64-byte blocks of 16 LE words (zero-padded).
pub(super) fn blocks(words: &[u32]) -> Vec<[u32; 16]> {
    let n = words.len().div_ceil(16).max(1);
    (0..n).map(|b| std::array::from_fn(|i| words.get(b * 16 + i).copied().unwrap_or(0))).collect()
}

/// The common part of a hash block's row: real, first / cont, its index, and v12..v14 from the message length.
fn block_row(len: usize, b: usize, r: usize) -> [u32; N_PRE] {
    let nb = len.div_ceil(64).max(1);
    let t = (len.min(b * 64 + 64)) as u64;
    let v12 = IV[4] ^ t as u32;
    let v13 = IV[5] ^ (t >> 32) as u32;
    let v14 = if b == nb - 1 { !IV[6] } else { IV[6] };
    let mut row = [0u32; N_PRE];
    row[C_REAL] = 1;
    row[C_FIRST] = (b == 0) as u32;
    row[C_CONT] = (b > 0) as u32;
    row[C_IDX] = r as u32;
    row[C_V..C_V + 6].copy_from_slice(&[v12 & 0xffff, v12 >> 16, v13 & 0xffff, v13 >> 16, v14 & 0xffff, v14 >> 16]);
    row
}

/// The preprocessed values of each row, in logical order: a function of the SHAPE alone.
fn pre_logical(shape: &Shape, log: u32) -> Vec<Vec<u32>> {
    let n = 1usize << log;
    let mut cols = vec![vec![0u32; n]; N_PRE];
    let mut put = |r: usize, row: [u32; N_PRE]| {
        for (c, v) in cols.iter_mut().zip(row) {
            c[r] = v;
        }
    };
    // consumers of each epoch: every op reads the current epoch; the verifier reads the last one
    let is_mix = |o: &OpS| matches!(o, OpS::Mix(_));
    let n_ep = 1 + shape.ops.iter().filter(|o| is_mix(o)).count();
    let mut cons = vec![0u32; n_ep];
    let mut ep = 0usize;
    for o in &shape.ops {
        cons[ep] += 1;
        if is_mix(o) {
            ep += 1;
        }
    }
    cons[ep] += 1;
    let (mut r, mut ep, mut ctr, mut di) = (0usize, 0usize, 0u32, 0usize);
    for (oi, o) in shape.ops.iter().enumerate() {
        if let OpS::Pow(bits) = *o {
            // the first hash reads the current epoch at m[4..12] (C_POW1's own consumer term, not C_CHIN)
            let mut row = block_row(52, 0, r);
            row[C_POW1] = 1;
            row[C_CTR] = bits;
            row[C_EPIN] = ep as u32;
            put(r, row);
            let mut row = block_row(40, 0, r + 1);
            row[C_POW2] = 1;
            row[C_PUBB] = 1;
            row[C_ZM..C_ZM + 4].copy_from_slice(&pow_zm(bits));
            put(r + 1, row);
            r += 2;
            continue;
        }
        let len = msg_len(o);
        let nb = len.div_ceil(64);
        let draw = *o == OpS::Draw;
        let role = if draw { di += 1; shape.roles[di - 1] } else { Role::Bits };
        for b in 0..nb {
            let mut row = block_row(len, b, r);
            row[C_DRAW] = draw as u32;
            // a draw is one block (37 bytes), so its row's digest IS the draw
            row[C_FELT] = (role == Role::Felt) as u32;
            row[C_RETRY] = (role == Role::Retry) as u32;
            row[C_CTR] = if draw { ctr } else { 0 };
            row[C_PUBA] = (b > 0) as u32;
            row[C_PUBB] = (!draw) as u32;
            row[C_CHIN] = (b == 0) as u32;
            row[C_EPIN] = if b == 0 { ep as u32 } else { 0 };
            if !draw && b == nb - 1 {
                row[C_EPOUT] = (ep + 1) as u32;
                row[C_SRCN] = cons[ep + 1];
            }
            // INVARIANT (stage 7b): a private root's row has NO public term for m[8..16] (public_root); every linked
            // root's row, tree 0's public one too, yields the root to the paths of its tree, once per query (each
            // path's top row consumes one)
            if let Some(t) = shape.root_ops.iter().position(|&i| i == oi) {
                row[C_PUBB] = public_root(t) as u32;
                row[C_RYLD] = shape.trees[t].2 as u32;
                row[C_QKEY] = t as u32;
            }
            put(r, row);
            r += 1;
        }
        if draw { ctr += 1 } else { ctr = 0; ep += 1 }
    }
    // Merkle paths: per query, the leaf's blocks (every word public), then one node row per layer
    let mut q = 0u32;
    for (ti, &(height, ncols, nq)) in shape.trees.iter().enumerate() {
        let len = 4 * ncols;
        for _ in 0..nq {
            for b in 0..len.div_ceil(64) {
                let mut row = block_row(len, b, r);
                row[C_PUBA] = 1;
                row[C_PUBB] = 1;
                row[C_LFIRST] = (b == 0) as u32;
                row[C_LCONT] = (b > 0) as u32;
                row[C_QKEY] = q;
                put(r, row);
                r += 1;
            }
            for l in 0..height {
                let mut row = block_row(64, 0, r);
                row[C_NODE] = 1;
                row[C_TOP] = (l == height - 1) as u32;
                row[C_QKEY] = ti as u32;
                put(r, row);
                r += 1;
            }
            q += 1;
        }
    }
    // stage 12: seq numbers every row, padding too (block_row already wrote the real rows' r), so the one preprocessed
    // column is a function of the log size alone
    for (r, v) in cols[C_IDX].iter_mut().enumerate() {
        *v = r as u32;
    }
    cols
}

/// stage 12: the tuple a real row consumes: (CHAIN_FAM, seq, the shape values of shape_cols), zero-padded to SW.
fn shape_tuple(pre: &[u32]) -> Vec<u32> {
    let mut t = vec![CHAIN_FAM, pre[C_IDX]];
    t.extend(shape_cols().map(|c| pre[c]));
    t.resize(SW, 0);
    t
}

/// stage 12: the verifier's side of the chain's shape: one produced tuple per real row of the shape, in its order.
fn chain_shape_sum(lens: &Shape, sel: &ShapeElements) -> SecureField {
    let log = log_for(lens);
    let pre = pre_logical(lens, log);
    (0..1usize << log)
        .map(|r| pre.iter().map(|c| c[r]).collect_vec())
        .filter(|row| row[C_REAL] == 1)
        .map(|row| <ShapeElements as Relation<BaseField, SecureField>>::combine(sel, &shape_tuple(&row).into_iter().map(f).collect_vec()).inverse())
        .sum()
}
fn n_rows(shape: &Shape) -> usize {
    shape.ops.iter().map(op_rows).sum::<usize>()
        + shape.trees.iter().map(|&(h, nc, nq)| nq * ((4 * nc).div_ceil(64) + h as usize)).sum::<usize>()
}
fn log_for(shape: &Shape) -> u32 {
    (n_rows(shape).next_power_of_two().trailing_zeros()).max(LOG_N_LANES)
}

/// #247: log sizes of the round tables: just enough rows for the ten rounds of every REAL compression (padding rows of the
/// scheduler use none), as at most three power-of-two tables. The scheduler hands its rounds over a SIMD row at a time,
/// so the count is in packed rows. The rounds are ~87 % of the chain's cells, so this is what sets the fold's time and
/// memory: with one round table set per padded row, 19,958 compressions paid for 32,768.
// INVARIANT: a function of the statement's shape alone (n_rows). The verifier derives the same sizes from the statement it
// holds, and never reads them from the proof.
fn round_logs(rows: usize) -> Vec<u32> {
    const MAX_TABLES: usize = 3;
    let need = (rows.div_ceil(1 << LOG_N_LANES) * N_ROUNDS).max(1);
    let (mut rest, mut logs) = (need, vec![]);
    while rest > 0 {
        let up = rest.next_power_of_two();
        // another table costs its own ~640 opened columns: take it only when rounding up would waste over 1/16
        let l = if logs.len() + 1 == MAX_TABLES || (up - rest) * 16 <= need { up.ilog2() } else { rest.ilog2() };
        logs.push(l + LOG_N_LANES);
        rest = rest.saturating_sub(1 << l);
    }
    logs
}
/// The largest table of the chain's component set, the 2^16-row xor tables included.
#[cfg(feature = "prover")]
fn log_top(log: u32, rounds: &[u32]) -> u32 {
    rounds.iter().copied().fold(log.max(16), u32::max)
}

#[cfg(feature = "prover")]
type Evals = Vec<CircleEvaluation<SimdBackend, BaseField, BitReversedOrder>>;
#[cfg(feature = "prover")]
fn evals(cols: Vec<Vec<BaseField>>, log: u32) -> Evals {
    let dom = CanonicCoset::new(log).circle_domain();
    cols.into_iter().map(|c| CircleEvaluation::new(dom, c.into_iter().collect::<BaseColumn>())).collect()
}
/// stage 12: the chain's one preprocessed column, seq (the logical row number at its stored position): no shape in it.
fn seq_col(log: u32) -> Vec<BaseField> {
    let n = 1usize << log;
    let mut out = vec![BaseField::zero(); n];
    for r in 0..n {
        out[pos(r, log)] = f(r as u32);
    }
    out
}
#[cfg(feature = "prover")]
fn pre_evals(log: u32) -> Evals {
    evals(vec![seq_col(log)], log)
}

/// #247 step 2b: the chain's preprocessed columns as stored, on stable — the five xor tables' (a, b, a^b) columns,
/// then seq — for blake::pre_root. pre_tree builds the same columns through XorTable::generate_constant_trace.
// INVARIANT: the same values in the same order as pre_tree. fold_check holds the stable root to the prover's, and the
// honest proof verifies only if they agree.
fn pre_cols(log: u32) -> Vec<super::pre_root::Column> {
    let mut out = vec![];
    for (w, e) in [(12, 4), (9, 2), (8, 2), (7, 2), (4, 0)] {
        let t = XorTable::new(w, e, 0);
        let (limb, bits) = (t.limb_bits(), t.column_bits());
        let at = |g: fn(u32, u32) -> u32| (0..1u32 << bits).map(|i| f(g(i >> limb, i & ((1 << limb) - 1)))).collect();
        out.push((bits, at(|a, _| a)));
        out.push((bits, at(|_, b| b)));
        out.push((bits, at(|a, b| a ^ b)));
    }
    out.push((log, seq_col(log)));
    out
}

pub struct ChainEval {
    pub log_size: u32,
    pub blake: BlakeElements,
    pub xor: BlakeXorElements,
    pub pubs: ChainPubElements,
    pub sel: ShapeElements,
    pub claimed_sum: SecureField,
}
pub type ChainComponent = FrameworkComponent<ChainEval>;

impl FrameworkEval for ChainEval {
    fn log_size(&self) -> u32 {
        self.log_size
    }
    fn max_constraint_log_degree_bound(&self) -> u32 {
        self.log_size + 1
    }
    fn evaluate<E: EvalAtRow>(&self, mut e: E) -> E {
        // stage 12: seq is preprocessed, every other shape column is witness, held to the shape by the tuple consumed
        // below. INVARIANT: the trace order here is shape_cols() order, as row_entries writes it
        let seq = e.get_preprocessed_column(pid("seq"));
        let p: Vec<E::F> = (0..N_PRE).map(|c| if c == C_IDX { seq.clone() } else { e.next_trace_mask() }).collect();
        e.add_constraint(p[C_REAL].clone() * (p[C_REAL].clone() - E::F::one()));
        for c in shape_cols() {
            e.add_constraint((E::F::one() - p[C_REAL].clone()) * p[c].clone());
        }
        let mut st = vec![cst::<E>(CHAIN_FAM), seq];
        st.extend(shape_cols().map(|c| p[c].clone()));
        st.resize(SW, E::F::zero());
        e.add_to_relation(RelationEntry::new(&self.sel, -E::EF::from(p[C_REAL].clone()), &st));
        let h: Vec<Fu32<E::F>> = (0..8).map(|_| Fu32 { l: e.next_trace_mask(), h: e.next_trace_mask() }).collect();
        let m: Vec<Fu32<E::F>> = (0..16).map(|_| Fu32 { l: e.next_trace_mask(), h: e.next_trace_mask() }).collect();
        let out: Vec<Fu32<E::F>> = (0..16).map(|_| Fu32 { l: e.next_trace_mask(), h: e.next_trace_mask() }).collect();
        // Merkle: the position (previous row's too), the side bit, and the two side selectors (node·(1−bit), node·bit)
        // as columns, so every constraint below stays degree 2
        let [pos_p, pos] = e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0]);
        let bit = e.next_trace_mask();
        let sl = e.next_trace_mask();
        let sr = e.next_trace_mask();
        e.add_constraint(bit.clone() * (bit.clone() - E::F::one()));
        e.add_constraint(sl.clone() - p[C_NODE].clone() * (E::F::one() - bit.clone()));
        e.add_constraint(sr.clone() - p[C_NODE].clone() * bit.clone());
        e.add_constraint(p[C_NODE].clone() * (pos_p.clone() - pos.clone() - pos.clone() - bit.clone()));
        e.add_constraint(p[C_LCONT].clone() * (pos.clone() - pos_p));
        e.add_constraint(p[C_TOP].clone() * pos.clone());

        // 1. the scheduler's compression: start = h || IV0..3 || IV4^t, IV5^t>>32, IV6 or !IV6 (preprocessed) || IV7
        let ivl = |w: u32| [cst::<E>(w & 0xffff), cst::<E>(w >> 16)];
        let start: Vec<E::F> = chain![
            h.iter().flat_map(|x| [x.l.clone(), x.h.clone()]),
            (0..4).flat_map(|j| ivl(IV[j])),
            (C_V..C_V + 6).map(|c| p[c].clone()),
            ivl(IV[7])
        ]
        .collect();
        let entry: Vec<E::F> = chain![start, out.iter().flat_map(|x| [x.l.clone(), x.h.clone()]), m.iter().flat_map(|x| [x.l.clone(), x.h.clone()])].collect();
        e.add_to_relation(RelationEntry::new(&self.blake, -E::EF::from(p[C_REAL].clone()), &entry));

        // 2. message limbs into bytes, range-checked through XOR-8 (b ^ 0 = b)
        let byte = f(256);
        for w in m.iter() {
            for limb in [w.l.clone(), w.h.clone()] {
                let hi = e.next_trace_mask();
                let lo = limb - hi.clone() * E::F::from(byte);
                self.xor.use_relation(&mut e, 8, [&[lo.clone(), E::F::zero(), lo], &[hi.clone(), E::F::zero(), hi]]);
            }
        }

        // 3. digest = out[i] ^ out[i+8] ^ h[i], bytewise; digest bytes masked at [-1, 0] (the next row's h)
        let hz = h0();
        let mut dg: Vec<E::F> = vec![];
        // the first digest word's bytes, little-endian: where a PoW check's trailing zeros are
        let mut zb: Vec<E::F> = vec![];
        for i in 0..8 {
            for (limb, (a, b, c)) in [(out[i].l.clone(), out[i + 8].l.clone(), h[i].l.clone()), (out[i].h.clone(), out[i + 8].h.clone(), h[i].h.clone())]
                .into_iter()
                .enumerate()
            {
                let ah = e.next_trace_mask();
                let al = a - ah.clone() * E::F::from(byte);
                let bh = e.next_trace_mask();
                let bl = b - bh.clone() * E::F::from(byte);
                let tl = e.next_trace_mask();
                let th = e.next_trace_mask();
                self.xor.use_relation(&mut e, 8, [&[al, bl, tl.clone()], &[ah, bh, th.clone()]]);
                let chb = e.next_trace_mask();
                let cl = c.clone() - chb.clone() * E::F::from(byte);
                let [dlp, dl] = e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0]);
                let [dhp, dh] = e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0]);
                self.xor.use_relation(&mut e, 8, [&[tl, cl, dl.clone()], &[th, chb, dh.clone()]]);
                // the chaining value: H0 on a first block, the previous row's digest on every later one
                let hw = (hz[i] >> (16 * limb)) & 0xffff;
                e.add_constraint(p[C_FIRST].clone() * (c.clone() - cst::<E>(hw)));
                let prev = dlp + dhp * E::F::from(byte);
                e.add_constraint(p[C_CONT].clone() * (c - prev.clone()));
                // a Merkle node: the child half of its message is the previous row's digest (the leaf, or the layer
                // below on the same path); the bit says which half
                let k = 2 * i + limb;
                let (ml, mr) = (if k % 2 == 0 { m[k / 2].l.clone() } else { m[k / 2].h.clone() },
                                if k % 2 == 0 { m[8 + k / 2].l.clone() } else { m[8 + k / 2].h.clone() });
                // a PoW check's second hash starts its message with the first hash's digest (the previous row's)
                e.add_constraint(p[C_POW2].clone() * (ml.clone() - prev.clone()));
                e.add_constraint(sl.clone() * (ml - prev.clone()));
                e.add_constraint(sr.clone() * (mr - prev));
                if i == 0 {
                    zb.extend([dl.clone(), dh.clone()]);
                }
                dg.push(dl + dh * E::F::from(byte));
            }
        }

        // 4. a draw's message after the digest is (counter, 0u8, zero padding): fixed, not the prover's
        e.add_constraint(p[C_DRAW].clone() * (m[8].l.clone() - p[C_CTR].clone()));
        e.add_constraint(p[C_DRAW].clone() * m[8].h.clone());
        for w in m[9..16].iter() {
            e.add_constraint(p[C_DRAW].clone() * w.l.clone());
            e.add_constraint(p[C_DRAW].clone() * w.h.clone());
        }

        // 4b. #247 stage 5, draw rejection. Per digest word k (limbs lo = dg[2k], hi = dg[2k+1], each 16 bits by the
        //     XOR-8 checks above) a flag ek = [word >= 2P] = [hi = 0xFFFF and lo in {0xFFFE, 0xFFFF}]:
        //       qk = (lo - 0xFFFE)(lo - 0xFFFF)            ek = 1  forces  hi = 0xFFFF and qk = 0
        //       ek(ek - 1) = 0                             ek = 0  forces  (0xFFFF - hi)·xk + qk·yk = 1,
        //       ek·(0xFFFF - hi) = 0, ek·qk = 0                    so hi != 0xFFFF or qk != 0
        //     sound in M31: both factors of qk are below 2^16 in size, so qk = 0 mod P only when one IS zero. The flags
        //     hold on every row (each row's digest has exactly one answer), so they need no selector and stay degree 2.
        //     A FELT draw has no flag set (s = Σek = 0); a RETRY draw has one (s·v = 1, through t = s·v).
        let mut s = E::F::zero();
        for k in 0..8 {
            let (lo, hi) = (dg[2 * k].clone(), dg[2 * k + 1].clone());
            let ek = e.next_trace_mask();
            let qk = e.next_trace_mask();
            let xk = e.next_trace_mask();
            let yk = e.next_trace_mask();
            let d = cst::<E>(0xffff) - hi;
            e.add_constraint(qk.clone() - (lo.clone() - cst::<E>(0xfffe)) * (lo - cst::<E>(0xffff)));
            e.add_constraint(ek.clone() * (ek.clone() - E::F::one()));
            e.add_constraint(ek.clone() * d.clone());
            e.add_constraint(ek.clone() * qk.clone());
            e.add_constraint(E::F::one() - ek.clone() - d * xk - qk * yk);
            s += ek;
        }
        let v = e.next_trace_mask();
        let t = e.next_trace_mask();
        e.add_constraint(t.clone() - s.clone() * v);
        e.add_constraint(p[C_FELT].clone() * s);
        e.add_constraint(p[C_RETRY].clone() * (t - E::F::one()));

        // 4c. #247 stage 6e, the proof-of-work check. The first hash's message is fixed but for the digest it reads:
        //     (POW_PREFIX, 0, 0, 0, digest, n_bits, 0, 0, 0), n_bits = ctr (preprocessed: the shape's). Its digest
        //     feeds the second hash (4 above), whose message tail (nonce, zeros) is public (MSGB). The second hash's
        //     first word, byte j = (1 + zm_j)·k_j with k_j range-checked as a byte: its low bits are zero (pow_zm).
        //     INVARIANT: every byte of the first word is range-checked (the XOR-8 outputs dl / dh above), which is what
        //     makes 256·k_j = byte force zero; and the PoW rows stay adjacent (pow2 reads pow1's digest at mask -1).
        let pw: [u32; 16] = std::array::from_fn(|k| match k { 0 => POW_PREFIX, _ => 0 });
        for (k, w) in m.iter().enumerate() {
            if (4..12).contains(&k) {
                continue;
            }
            let (want_l, want_h) = if k == 12 { (p[C_CTR].clone(), E::F::zero()) } else { (cst::<E>(pw[k] & 0xffff), cst::<E>(pw[k] >> 16)) };
            e.add_constraint(p[C_POW1].clone() * (w.l.clone() - want_l));
            e.add_constraint(p[C_POW1].clone() * (w.h.clone() - want_h));
        }
        let ks: Vec<E::F> = (0..4).map(|_| e.next_trace_mask()).collect();
        for j in 0..4 {
            e.add_constraint(zb[j].clone() - (E::F::one() + p[C_ZM + j].clone()) * ks[j].clone());
        }
        for j in [0, 2] {
            self.xor.use_relation(&mut e, 8, [&[ks[j].clone(), E::F::zero(), ks[j].clone()], &[ks[j + 1].clone(), E::F::zero(), ks[j + 1].clone()]]);
        }

        // 5. terms: the data words (public here), the draws, and the epoch links (source on a mix's last row with its
        //    consumer count, consumer on every operation's first row: the digest it starts from is m[0..8])
        let tup = |tag: u32, key: E::F, vals: Vec<E::F>| {
            let mut t = vec![cst::<E>(tag), key];
            t.extend(vals);
            t.resize(N_PUB, E::F::zero());
            t
        };
        let ml = m.iter().flat_map(|x| [x.l.clone(), x.h.clone()]).collect_vec();
        let (ma, mb) = (ml[..16].to_vec(), ml[16..].to_vec());
        let idx = p[C_IDX].clone();
        e.add_to_relation(RelationEntry::new(&self.pubs, -E::EF::from(p[C_PUBA].clone()), &tup(TAG_MSGA, idx.clone(), ma.clone())));
        e.add_to_relation(RelationEntry::new(&self.pubs, -E::EF::from(p[C_PUBB].clone()), &tup(TAG_MSGB, idx.clone(), mb.clone())));
        e.add_to_relation(RelationEntry::new(&self.pubs, E::EF::from(p[C_RYLD].clone()), &tup(TAG_ROOT, p[C_QKEY].clone(), mb)));
        e.add_to_relation(RelationEntry::new(&self.pubs, -E::EF::from(p[C_DRAW].clone()), &tup(TAG_DRAW, idx, dg.clone())));
        e.add_to_relation(RelationEntry::new(&self.pubs, E::EF::from(p[C_SRCN].clone()), &tup(TAG_CHAN, p[C_EPOUT].clone(), dg.clone())));
        e.add_to_relation(RelationEntry::new(&self.pubs, -E::EF::from(p[C_CHIN].clone()), &tup(TAG_CHAN, p[C_EPIN].clone(), ma)));
        e.add_to_relation(RelationEntry::new(&self.pubs, -E::EF::from(p[C_POW1].clone()), &tup(TAG_CHAN, p[C_EPIN].clone(), ml[8..24].to_vec())));
        // Merkle: each query's leaf position, and the root each path reaches (keyed by its tree)
        e.add_to_relation(RelationEntry::new(&self.pubs, -E::EF::from(p[C_LFIRST].clone()), &tup(TAG_POS, p[C_QKEY].clone(), vec![pos])));
        e.add_to_relation(RelationEntry::new(&self.pubs, -E::EF::from(p[C_TOP].clone()), &tup(TAG_ROOT, p[C_QKEY].clone(), dg)));
        e.finalize_logup_in_pairs();
        e
    }
}

enum Rel {
    Blake,
    Xor8,
    Pub,
    Shape,
}

/// TEST ONLY: a dishonest witness.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tamper {
    None,
    /// a later block restarts from H0 instead of the previous digest (its own compression stays consistent)
    BreakChain,
    /// the second mix starts from the channel's PREVIOUS epoch digest (skips a mix), every hash after it consistent
    StaleDigest,
    /// the first path's layer-1 node hashes a forged sibling (the statement keeps the honest root)
    WrongSibling,
    /// the first path's layer-0 node puts the child on the wrong side, its bit consistent with the swap
    SwapSide,
    /// the first query's values are the NEIGHBOURING leaf's, opened by that leaf's honest path, claimed at the query
    WrongPos,
    /// stage 12: row 0's qkey set to 1 — a shape column no constraint reads on a transcript row, so only the shape
    /// tuple can refuse it
    ShapeFree,
    /// stage 12: the last real row laid out as padding (real and every shape column 0)
    RealAsPad,
    /// stage 12: the first padding row marked real (its shape all zero, its compression honest)
    PadAsReal,
    /// selective rounds: the first row publishes its compression while its ten rounds are yielded zero times
    UnprovenRounds,
}

struct RowW {
    h: [u32; 8],
    m: [u32; 16],
    v: [u32; 16],
    pos: u32,
    bit: u32,
}

/// One hash's rows: its blocks from H0, each block's compression input, ending in the digest.
fn hash_rows(words: &[u32], len: usize, rows: &mut Vec<RowW>, pos: u32, bit: u32, break_at: Option<usize>) -> [u32; 8] {
    let bs = blocks(words);
    let mut h = h0();
    for (b, m) in bs.iter().enumerate() {
        if break_at == Some(b) {
            h = h0();
        }
        let t = (len.min(b * 64 + 64)) as u64;
        let mut v = [0u32; 16];
        v[..8].copy_from_slice(&h);
        v[8..].copy_from_slice(&IV);
        v[12] ^= t as u32;
        v[13] ^= (t >> 32) as u32;
        if b == bs.len() - 1 {
            v[14] = !v[14];
        }
        rows.push(RowW { h, m: *m, v, pos, bit });
        let out = rounds(v, m);
        h = std::array::from_fn(|i| out[i] ^ out[i + 8] ^ h[i]);
    }
    h
}

/// stwo's tree over `cols` (leaf = BLAKE2s of the row's values, node = BLAKE2s(left || right)): layers, leaves first.
fn tree_layers(cols: &[Vec<u32>]) -> Vec<Vec<[u32; 8]>> {
    let n = cols[0].len();
    let mut sink = vec![];
    let leaves: Vec<[u32; 8]> =
        (0..n).map(|i| { let w: Vec<u32> = cols.iter().map(|c| c[i]).collect(); sink.clear(); hash_rows(&w, 4 * w.len(), &mut sink, 0, 0, None) }).collect();
    let mut layers = vec![leaves];
    while layers.last().unwrap().len() > 1 {
        let up = layers.last().unwrap().chunks(2).map(|p| { sink.clear(); hash_rows(&[p[0], p[1]].concat(), 64, &mut sink, 0, 0, None) }).collect();
        layers.push(up);
    }
    layers
}

/// The rows, the draws and the final digest of `ops` run on a fresh channel; then each query's Merkle path.
fn witness(ops: &[TOp], trees: &[PathTree], tamper: Tamper) -> (Vec<RowW>, Vec<[u32; 8]>, [u32; 8], Vec<Opening>) {
    let mut rows = vec![];
    let mut draws = vec![];
    let (mut dig, mut older, mut ctr, mut n_mix) = ([0u32; 8], [0u32; 8], 0u32, 0);
    let mut broke = false;
    for o in ops {
        let start = if tamper == Tamper::StaleDigest && n_mix == 1 && matches!(o, TOp::Mix(_)) { older } else { dig };
        let words: Vec<u32> = match o {
            TOp::Mix(w) => start.iter().chain(w).copied().collect(),
            TOp::Draw => start.iter().copied().chain([ctr, 0]).collect(),
            TOp::Pow(bits, nonce) => {
                // two one-block hashes; the channel's digest and counter are untouched
                let p = hash_rows(&pow_words(&start, *bits), 52, &mut rows, 0, 0, None);
                hash_rows(&chain![p, [*nonce as u32, (*nonce >> 32) as u32]].collect_vec(), 40, &mut rows, 0, 0, None);
                continue;
            }
        };
        let len = msg_len(&op_shape(o));
        let brk = tamper == Tamper::BreakChain && !broke && len > 64;
        broke |= brk;
        let h = hash_rows(&words, len, &mut rows, 0, 0, brk.then_some(1));
        match o {
            TOp::Mix(_) => {
                older = dig;
                dig = h;
                ctr = 0;
                n_mix += 1;
            }
            TOp::Draw => {
                draws.push(h);
                ctr += 1;
            }
            TOp::Pow(..) => unreachable!(),
        }
    }
    let mut opens = vec![];
    let mut first = true;
    for t in trees {
        let height = t.height;
        let mut queries = vec![];
        for q in &t.queries {
            // the path climbs q.pos; the statement records q.claimed (they differ only under WrongPos)
            let (p0, mut p, vals) = (q.claimed, q.pos, q.leaf.clone());
            let mut child = hash_rows(&vals, 4 * vals.len(), &mut rows, p, 0, None);
            for l in 0..height as usize {
                let mut sib = q.siblings[l];
                if first && tamper == Tamper::WrongSibling && l == 1 {
                    sib[0] ^= 1;
                }
                let mut bit = p & 1;
                if first && tamper == Tamper::SwapSide && l == 0 {
                    bit ^= 1;
                }
                let m = if bit == 0 { [child, sib].concat() } else { [sib, child].concat() };
                p >>= 1;
                child = hash_rows(&m, 64, &mut rows, p, bit, None);
            }
            first = false;
            queries.push((p0, vals));
        }
        opens.push(Opening { root: t.root, height, queries });
    }
    (rows, draws, dig, opens)
}

fn row_entries(r: &RowW, pre: &[u32]) -> (Vec<u32>, Vec<(i64, Rel, Vec<u32>)>) {
    let mut cols = vec![];
    let mut ents = vec![];
    let real = pre[C_REAL] == 1;
    let out = if real { rounds(r.v, &r.m) } else { [0u32; 16] };
    // stage 12: the shape columns first, then the shape tuple as the first relation entry (the evaluator's order)
    // INVARIANT: every PRE column but IDX, in index order (REAL included): exactly the masks ChainEval reads into p
    cols.extend((0..N_PRE).filter(|c| *c != C_IDX).map(|c| pre[c]));
    ents.push((-(pre[C_REAL] as i64), Rel::Shape, shape_tuple(pre)));
    cols.extend(limbs(&r.h));
    cols.extend(limbs(&r.m));
    cols.extend(limbs(&out));
    let node = pre[C_NODE];
    cols.extend([r.pos, r.bit, node * (1 - r.bit), node * r.bit]);
    ents.push((-(pre[C_REAL] as i64), Rel::Blake, chain![limbs(&r.v), limbs(&out), limbs(&r.m)].collect()));
    for x in limbs(&r.m) {
        let (lo, hi) = (x & 0xff, x >> 8);
        cols.push(hi);
        ents.push((1, Rel::Xor8, vec![lo, 0, lo]));
        ents.push((1, Rel::Xor8, vec![hi, 0, hi]));
    }
    let mut dg = vec![];
    for i in 0..8 {
        for limb in 0..2 {
            let a = (out[i] >> (16 * limb)) & 0xffff;
            let b = (out[i + 8] >> (16 * limb)) & 0xffff;
            let c = (r.h[i] >> (16 * limb)) & 0xffff;
            let (al, ah, bl, bh, cl, ch) = (a & 0xff, a >> 8, b & 0xff, b >> 8, c & 0xff, c >> 8);
            let (tl, th) = (al ^ bl, ah ^ bh);
            let (dl, dh) = (tl ^ cl, th ^ ch);
            cols.extend([ah, bh, tl, th, ch, dl, dh]);
            ents.push((1, Rel::Xor8, vec![al, bl, tl]));
            ents.push((1, Rel::Xor8, vec![ah, bh, th]));
            ents.push((1, Rel::Xor8, vec![tl, cl, dl]));
            ents.push((1, Rel::Xor8, vec![th, ch, dh]));
            dg.push(dl | (dh << 8));
        }
    }
    // stage 5: the rejection flags and their inverse witnesses, in the evaluator's order (ek, qk, xk, yk per word; v, t)
    let inv = |x: BaseField| if x == BaseField::zero() { 0 } else { x.inverse().0 };
    let mut s = 0u32;
    for k in 0..8 {
        let (lo, hi) = (dg[2 * k], dg[2 * k + 1]);
        let q = (f(lo) - f(0xfffe)) * (f(lo) - f(0xffff));
        let d = f(0xffff) - f(hi);
        let ek = (d == BaseField::zero() && q == BaseField::zero()) as u32;
        let (x, y) = if ek == 1 { (0, 0) } else if d != BaseField::zero() { (inv(d), 0) } else { (0, inv(q)) };
        cols.extend([ek, q.0, x, y]);
        s += ek;
    }
    let v = inv(f(s));
    cols.extend([v, (f(s) * f(v)).0]);
    // stage 6e: k_j = byte_j / (1 + zm_j); a byte whose low bits are not zero has no byte k_j (a failed PoW): the
    // witness then writes the byte itself and the constraint byte = (1 + zm_j)·k_j fails
    let zbytes = [dg[0] & 0xff, dg[0] >> 8, dg[1] & 0xff, dg[1] >> 8];
    for j in 0..4 {
        let mult = 1 + pre[C_ZM + j];
        let k = if zbytes[j] % mult == 0 { zbytes[j] / mult } else { zbytes[j] };
        cols.push(k);
        ents.push((1, Rel::Xor8, vec![k, 0, k]));
    }
    let tup = |tag: u32, key: u32, vals: Vec<u32>| {
        let mut t = vec![tag, key];
        t.extend(vals);
        t.resize(N_PUB, 0);
        t
    };
    let idx = pre[C_IDX];
    ents.push((-(pre[C_PUBA] as i64), Rel::Pub, tup(TAG_MSGA, idx, limbs(&r.m[..8]))));
    ents.push((-(pre[C_PUBB] as i64), Rel::Pub, tup(TAG_MSGB, idx, limbs(&r.m[8..]))));
    ents.push((pre[C_RYLD] as i64, Rel::Pub, tup(TAG_ROOT, pre[C_QKEY], limbs(&r.m[8..]))));
    ents.push((-(pre[C_DRAW] as i64), Rel::Pub, tup(TAG_DRAW, idx, dg.clone())));
    ents.push((pre[C_SRCN] as i64, Rel::Pub, tup(TAG_CHAN, pre[C_EPOUT], dg.clone())));
    ents.push((-(pre[C_CHIN] as i64), Rel::Pub, tup(TAG_CHAN, pre[C_EPIN], limbs(&r.m[..8]))));
    ents.push((-(pre[C_POW1] as i64), Rel::Pub, tup(TAG_CHAN, pre[C_EPIN], limbs(&r.m[4..12]))));
    ents.push((-(pre[C_LFIRST] as i64), Rel::Pub, tup(TAG_POS, pre[C_QKEY], vec![r.pos])));
    ents.push((-(pre[C_TOP] as i64), Rel::Pub, tup(TAG_ROOT, pre[C_QKEY], dg)));
    (cols, ents)
}

fn signed(x: i64) -> BaseField {
    if x >= 0 { f(x as u32) } else { -f((-x) as u32) }
}

#[cfg(feature = "prover")]
struct Trace {
    trace: Evals,
    entries: Vec<Vec<(i64, Rel, Vec<u32>)>>,
}

#[cfg(feature = "prover")]
fn chain_trace(rows: &[RowW], lens: &Shape, log: u32, xor: &mut XorAccums, tamper: Tamper) -> Trace {
    let n = 1usize << log;
    let mut pre = pre_logical(lens, log);
    // TEST ONLY (stage 12): the shape is witness now, so a dishonest prover may lay it out however it likes
    match tamper {
        Tamper::ShapeFree => pre[C_QKEY][0] = 1,
        Tamper::RealAsPad => shape_cols().chain([C_REAL]).for_each(|c| pre[c][rows.len() - 1] = 0),
        Tamper::PadAsReal if rows.len() < n => pre[C_REAL][rows.len()] = 1,
        _ => {}
    }
    let pad = RowW { h: [0; 8], m: [0; 16], v: [0; 16], pos: 0, bit: 0 };
    let mut cols: Vec<Vec<BaseField>> = vec![];
    let mut entries: Vec<Vec<(i64, Rel, Vec<u32>)>> = (0..n).map(|_| vec![]).collect();
    let mut xa: Vec<Vec<(u32, u32)>> = vec![vec![]; n];
    for r in 0..n {
        let ps = pos(r, log);
        let sel: Vec<u32> = pre.iter().map(|c| c[r]).collect();
        let (rc, ents) = row_entries(rows.get(r).unwrap_or(&pad), &sel);
        if cols.is_empty() {
            cols = vec![vec![BaseField::zero(); n]; rc.len()];
        }
        for (c, v) in cols.iter_mut().zip(rc) {
            c[ps] = f(v);
        }
        xa[ps] = ents.iter().filter(|e| matches!(e.1, Rel::Xor8)).map(|e| (e.2[0], e.2[1])).collect();
        entries[ps] = ents;
    }
    for vr in 0..(n >> LOG_N_LANES) {
        for j in 0..xa[0].len() {
            let a = u32x16::from_array(std::array::from_fn(|l| xa[(vr << LOG_N_LANES) + l][j].0));
            let b = u32x16::from_array(std::array::from_fn(|l| xa[(vr << LOG_N_LANES) + l][j].1));
            xor.add_input(8, a, b);
        }
    }
    Trace { trace: evals(cols, log), entries }
}

#[cfg(feature = "prover")]
fn interaction(pt: &Trace, log: u32, el: &Elements) -> (Evals, SecureField) {
    let mut lg = LogupTraceGenerator::new(log);
    let n_ent = pt.entries[0].len();
    let packed = |vr: usize, j: usize| -> (PackedSecureField, PackedSecureField) {
        let lane = |l: usize| &pt.entries[(vr << LOG_N_LANES) + l][j];
        let num = PackedSecureField::from(PackedBaseField::from_array(std::array::from_fn(|l| signed(lane(l).0))));
        let width = lane(0).2.len();
        let vals: Vec<PackedBaseField> =
            (0..width).map(|k| PackedBaseField::from_array(std::array::from_fn(|l| f(lane(l).2[k])))).collect();
        let den: PackedSecureField = match lane(0).1 {
            Rel::Blake => el.blake.combine(&vals),
            Rel::Xor8 => el.xor.xor8.combine(&vals),
            Rel::Pub => el.pubs.combine(&vals),
            Rel::Shape => el.shape.combine(&vals),
        };
        (num, den)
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

fn pre_ids() -> Vec<PreProcessedColumnId> {
    let mut ids = vec![];
    for (w, e) in [(12, 4), (9, 2), (8, 2), (7, 2), (4, 0)] {
        for c in 0..3 {
            ids.push(XorTable::new(w, e, c).id());
        }
    }
    ids.push(pid("seq"));
    ids
}

struct Elements {
    blake: BlakeElements,
    round: RoundElements,
    xor: BlakeXorElements,
    pubs: ChainPubElements,
    /// stage 12: the chain's own shape elements. In the merged trace the other families use the merged `sel`; the
    /// chain's tuples close against chain_shape_sum on THESE, drawn after the base commit like every other relation's
    shape: ShapeElements,
}
impl Elements {
    fn draw(ch: &mut impl Channel) -> Self {
        Self {
            blake: BlakeElements::draw(ch),
            round: RoundElements::draw(ch),
            xor: BlakeXorElements::draw(ch),
            pubs: ChainPubElements::draw(ch),
            shape: ShapeElements::draw(ch),
        }
    }
}

struct Components {
    scheduler: BlakeSchedulerComponent,
    rounds: Vec<BlakeRoundComponent>,
    xor12: xor12::XorTableComponent<12, 4>,
    xor9: xor9::XorTableComponent<9, 2>,
    xor8: xor8::XorTableComponent<8, 2>,
    xor7: xor7::XorTableComponent<7, 2>,
    xor4: xor4::XorTableComponent<4, 0>,
    chain: ChainComponent,
}
impl Components {
    fn new(log: u32, rl: &[u32], el: &Elements, s: &[SecureField]) -> Self {
        Self::new_in(&mut TraceLocationAllocator::new_with_preprocessed_columns(&pre_ids()), log, rl, el, s)
    }
    /// #247 stage 8a: placed by an allocator shared with the DEEP components (prove_merged).
    fn new_in(alloc: &mut TraceLocationAllocator, log: u32, rl: &[u32], el: &Elements, s: &[SecureField]) -> Self {
        let scheduler = BlakeSchedulerComponent::new(
            alloc,
            BlakeSchedulerEval { log_size: log, blake_lookup_elements: el.blake.clone(), round_lookup_elements: el.round.clone(), selective: true, claimed_sum: s[0] },
            s[0],
        );
        let rounds = rl
            .iter()
            .enumerate()
            .map(|(i, &l)| {
                BlakeRoundComponent::new(
                    alloc,
                    BlakeRoundEval { log_size: l, xor_lookup_elements: el.xor.clone(), round_lookup_elements: el.round.clone(), selective: true, claimed_sum: s[1 + i] },
                    s[1 + i],
                )
            })
            .collect();
        let k = 1 + rl.len();
        Self {
            scheduler,
            rounds,
            xor12: xor12::XorTableComponent::new(alloc, xor12::XorTableEval { lookup_elements: el.xor.xor12.clone(), claimed_sum: s[k] }, s[k]),
            xor9: xor9::XorTableComponent::new(alloc, xor9::XorTableEval { lookup_elements: el.xor.xor9.clone(), claimed_sum: s[k + 1] }, s[k + 1]),
            xor8: xor8::XorTableComponent::new(alloc, xor8::XorTableEval { lookup_elements: el.xor.xor8.clone(), claimed_sum: s[k + 2] }, s[k + 2]),
            xor7: xor7::XorTableComponent::new(alloc, xor7::XorTableEval { lookup_elements: el.xor.xor7.clone(), claimed_sum: s[k + 3] }, s[k + 3]),
            xor4: xor4::XorTableComponent::new(alloc, xor4::XorTableEval { lookup_elements: el.xor.xor4.clone(), claimed_sum: s[k + 4] }, s[k + 4]),
            chain: ChainComponent::new(
                alloc,
                ChainEval { log_size: log, blake: el.blake.clone(), xor: el.xor.clone(), pubs: el.pubs.clone(), sel: el.shape.clone(), claimed_sum: s[k + 5] },
                s[k + 5],
            ),
        }
    }
    fn components(&self) -> Vec<&dyn Component> {
        chain![[&self.scheduler as &dyn Component], self.rounds.iter().map(|c| c as &dyn Component), [&self.xor12 as &dyn Component, &self.xor9, &self.xor8, &self.xor7, &self.xor4, &self.chain]].collect()
    }
    #[cfg(feature = "prover")]
    fn provers(&self) -> Vec<&dyn ComponentProver<SimdBackend>> {
        chain![
            [&self.scheduler as &dyn ComponentProver<SimdBackend>],
            self.rounds.iter().map(|c| c as &dyn ComponentProver<SimdBackend>),
            [&self.xor12 as &dyn ComponentProver<SimdBackend>, &self.xor9, &self.xor8, &self.xor7, &self.xor4, &self.chain]
        ]
        .collect()
    }
}

fn log_sizes(log: u32, rl: &[u32]) -> TreeVec<Vec<u32>> {
    let mut sizes = vec![];
    sizes.push(blake_scheduler_info().mask_offsets.as_cols_ref().map_cols(|_| log));
    for &l in rl {
        sizes.push(blake_round_info(true).mask_offsets.as_cols_ref().map_cols(|_| l));
    }
    sizes.push(xor12::trace_sizes::<12, 4>());
    sizes.push(xor9::trace_sizes::<9, 2>());
    sizes.push(xor8::trace_sizes::<8, 2>());
    sizes.push(xor7::trace_sizes::<7, 2>());
    sizes.push(xor4::trace_sizes::<4, 0>());
    let info = ChainEval { log_size: log, blake: BlakeElements::dummy(), xor: BlakeXorElements::dummy(), pubs: ChainPubElements::dummy(), sel: ShapeElements::dummy(), claimed_sum: SecureField::zero() }
        .evaluate(stwo_constraint_framework::InfoEvaluator::empty());
    sizes.push(info.mask_offsets.as_cols_ref().map_cols(|_| log));
    let mut out = TreeVec::concat_cols(sizes.into_iter());
    let mut pre: Vec<u32> = vec![];
    for (w, e) in [(12, 4), (9, 2), (8, 2), (7, 2), (4, 0)] {
        for c in 0..3 {
            pre.push(XorTable::new(w, e, c).column_bits());
        }
    }
    pre.push(log);
    out[PREPROCESSED_TRACE_IDX] = pre;
    out
}

#[cfg(feature = "prover")]
fn pre_tree(log: u32) -> Evals {
    chain![
        XorTable::new(12, 4, 0).generate_constant_trace(),
        XorTable::new(9, 2, 0).generate_constant_trace(),
        XorTable::new(8, 2, 0).generate_constant_trace(),
        XorTable::new(7, 2, 0).generate_constant_trace(),
        XorTable::new(4, 0, 0).generate_constant_trace(),
        pre_evals(log),
    ]
    .collect_vec()
}

#[derive(Clone)]
pub struct ChainProof {
    pub log_size: u32,
    pub sums: Vec<SecureField>,
    pub stark: StarkProof<Blake2sMerkleHasher>,
}

#[cfg(feature = "prover")]
fn twiddles_for(log: u32, rl: &[u32], config: PcsConfig) -> stwo::prover::poly::twiddles::TwiddleTree<SimdBackend> {
    let log_max = log_top(log, rl);
    SimdBackend::precompute_twiddles(CanonicCoset::new(log_max + 1 + config.fri_config.log_blowup_factor).circle_domain().half_coset)
}

/// #247 step 2b: on stable, through blake::pre_root (see pre_cols' INVARIANT).
pub fn preprocessed_root(lens: &Shape, config: PcsConfig) -> super::pre_root::Hash {
    super::pre_root::root(&pre_cols(log_for(lens)), config)
}

/// Prove the transcript `ops` and the openings of `trees`. With a Tamper the prover may refuse (Err) or emit a proof
/// the verifier must refuse.
#[cfg(feature = "prover")]
pub fn prove_chain(ops: &[TOp], trees: &[TreeIn], config: PcsConfig, tamper: Tamper) -> Result<(Statement, ChainProof), String> {
    let pts: Vec<PathTree> = trees.iter().map(|t| t.paths(tamper == Tamper::WrongPos)).collect();
    prove_chain_paths(ops, &pts, config, tamper)
}

/// #247 stage 4: prove the transcript and the openings of trees known only by their paths (a real stwo proof's,
/// PathTree::from_open). Same AIR, same statement; the Merkle rows read the given leaves and siblings.
#[cfg(feature = "prover")]
pub fn prove_chain_paths(ops: &[TOp], trees: &[PathTree], config: PcsConfig, tamper: Tamper) -> Result<(Statement, ChainProof), String> {
    let roles = vec![Role::Bits; ops.iter().filter(|o| matches!(o, TOp::Draw)).count()];
    prove_chain_roles(ops, &roles, trees, config, tamper)
}

/// #247 stage 5: as prove_chain_paths, with each draw's role (Felt / Retry / Bits). The witness is computed honestly
/// from the digests, so a role the draw does not have yields a proof the verifier refuses.
#[cfg(feature = "prover")]
pub fn prove_chain_roles(ops: &[TOp], roles: &[Role], trees: &[PathTree], config: PcsConfig, tamper: Tamper) -> Result<(Statement, ChainProof), String> {
    prove_chain_linked(ops, roles, trees, &[], config, tamper)
}

/// #247 stage 7b: as prove_chain_roles, with each tree's root mixed by the op `root_ops[t]` and linked in the trace
/// (the root is private: the statement carries neither that op's words nor the opening's root as inputs).
#[cfg(feature = "prover")]
pub fn prove_chain_linked(ops: &[TOp], roles: &[Role], trees: &[PathTree], root_ops: &[usize], config: PcsConfig, tamper: Tamper) -> Result<(Statement, ChainProof), String> {
    let p = chain_parts(ops, roles, trees, root_ops, tamper)?;
    let log = p.log;
    let tw = twiddles_for(log, &p.rl, config);
    let channel = &mut Blake2sChannel::default();
    config.mix_into(channel);
    p.st.mix_into(channel, 0);
    let mut cs = CommitmentSchemeProver::<SimdBackend, Blake2sMerkleChannel>::new(config, &tw);
    cs.set_store_polynomials_coefficients();
    let mut tb = cs.tree_builder();
    tb.extend_evals(p.pre);
    tb.commit(channel);
    channel.mix_u64(log as u64);
    let mut tb = cs.tree_builder();
    tb.extend_evals(p.base);
    tb.commit(channel);
    let el = Elements::draw(channel);
    let (inter, sums) = (p.inter)(&el);
    let mut tb = cs.tree_builder();
    tb.extend_evals(inter);
    channel.mix_felts(&sums);
    tb.commit(channel);
    let comps = Components::new(log, &p.rl, &el, &sums);
    let stark = prove::<SimdBackend, Blake2sMerkleChannel>(&comps.provers(), channel, cs).map_err(|e| format!("{e:?}"))?;
    Ok((p.st, ChainProof { log_size: log, sums, stark }))
}

/// #247 stage 8a: a linked chain proof's trees as parts (trees 0/1, and tree 2 as a function of the drawn elements),
/// so prove_merged can commit them beside the DEEP proof's in one stark.
#[cfg(feature = "prover")]
struct ChainParts {
    st: Statement,
    log: u32,
    /// the round tables' log sizes (round_logs)
    rl: Vec<u32>,
    pre: Evals,
    base: Evals,
    inter: Box<dyn FnOnce(&Elements) -> (Evals, Vec<SecureField>)>,
}

#[cfg(feature = "prover")]
fn chain_parts(ops: &[TOp], roles: &[Role], trees: &[PathTree], root_ops: &[usize], tamper: Tamper) -> Result<ChainParts, String> {
    let (rows, _, _, opens) = witness(ops, trees, tamper);
    let honest: Vec<PathTree> = trees.iter().cloned()
        .map(|mut t| { t.queries.iter_mut().for_each(|q| q.pos = q.claimed); t })
        .collect();
    let (_, draws, fin, _) = witness(ops, &honest, Tamper::None);
    let st = Statement { ops: ops.to_vec(), draws, roles: roles.to_vec(), fin, opens, root_ops: root_ops.to_vec() };
    let lens = st.shape().ok_or("the openings are not one rectangular shape per tree")?;
    let (log, rl) = (log_for(&lens), round_logs(n_rows(&lens)));
    let pre = pre_tree(log);

    let mut inputs = vec![];
    for ch in rows.chunks(1 << LOG_N_LANES) {
        let lane = |l: usize, w: usize, m: bool| ch.get(l).map(|r| if m { r.m[w] } else { r.v[w] }).unwrap_or(0);
        inputs.push(BlakeInput {
            v: std::array::from_fn(|w| u32x16::from_array(std::array::from_fn(|l| lane(l, w, false)))),
            m: std::array::from_fn(|w| u32x16::from_array(std::array::from_fn(|l| lane(l, w, true)))),
            mult: u32x16::from_array(std::array::from_fn(|l| (l < ch.len()) as u32)),
        });
    }
    let (sched_trace, sched_lookup, mut round_inputs) = scheduler::gen_trace(log, &inputs, true);
    if tamper == Tamper::UnprovenRounds {
        round_inputs[..N_ROUNDS].iter_mut().for_each(|r| r.mult.as_mut_array()[0] = 0);
    }
    let mut xa = XorAccums::default();
    let mut rest = &round_inputs[..];
    let (round_traces, round_lookup): (Vec<_>, Vec<_>) = multiunzip(rl.iter().map(|&l| {
        // the last table may be longer than what is left: generate_trace fills it with rounds of multiplicity 0
        let (cur, r) = rest.split_at(rest.len().min(1 << (l - LOG_N_LANES)));
        rest = r;
        round::generate_trace(l, cur, &mut xa, true)
    }));
    debug_assert!(rest.is_empty(), "round_logs covers every real round");
    let pt = chain_trace(&rows, &lens, log, &mut xa, tamper);
    let (x12, xl12) = xor12::generate_trace(xa.xor12);
    let (x9, xl9) = xor9::generate_trace(xa.xor9);
    let (x8, xl8) = xor8::generate_trace(xa.xor8);
    let (x7, xl7) = xor7::generate_trace(xa.xor7);
    let (x4, xl4) = xor4::generate_trace(xa.xor4);
    let base = chain![sched_trace, round_traces.into_iter().flatten(), x12, x9, x8, x7, x4, pt.trace.clone()].collect_vec();
    let logs = rl.clone();
    let inter = Box::new(move |el: &Elements| {
        let (s_tr, s_sum) = scheduler::gen_interaction_trace(log, sched_lookup, &el.round, &el.blake, true);
        let (r_tr, r_sums): (Vec<_>, Vec<_>) =
            multiunzip(logs.iter().zip(round_lookup).map(|(&l, ld)| round::generate_interaction_trace(l, ld, &el.xor, &el.round)));
        let (i12, s12) = xor12::generate_interaction_trace(xl12, &el.xor.xor12);
        let (i9, s9) = xor9::generate_interaction_trace(xl9, &el.xor.xor9);
        let (i8, s8) = xor8::generate_interaction_trace(xl8, &el.xor.xor8);
        let (i7, s7) = xor7::generate_interaction_trace(xl7, &el.xor.xor7);
        let (i4, s4) = xor4::generate_interaction_trace(xl4, &el.xor.xor4);
        let (c_tr, c_sum) = interaction(&pt, log, el);
        let sums: Vec<SecureField> = chain![[s_sum], r_sums, [s12, s9, s8, s7, s4, c_sum]].collect();
        (chain![s_tr, r_tr.into_iter().flatten(), i12, i9, i8, i7, i4, c_tr].collect_vec(), sums)
    });
    Ok(ChainParts { st, log, rl, pre, base, inter })
}

/// #247 stage 8a/8c: the linked chain proof, the DEEP proof and the private leaf bridge as ONE stark — one commitment
/// per tree holding all three component sets, one composition polynomial, one FRI. The bridge yields the leaf terms
/// the chain consumes and the cell terms the DEEP proof consumes, so neither leaves nor cells are public terms any
/// more, and the three sets close ONE sum together (verify_merged says why that is sound).
pub struct MergedProof {
    pub log_size: u32,
    pub chain_sums: Vec<SecureField>,
    pub deep_sums: Vec<SecureField>,
    pub bridge_sum: SecureField,
    /// #247 stage 11: the fold's two claimed sums when the fold is in the same trace (prove_shared), else empty
    pub fold_sums: Vec<SecureField>,
    pub stark: StarkProof<Blake2sMerkleHasher>,
}

#[cfg(feature = "prover")]
fn merged_twiddles(log: u32, rl: &[u32], (lp, lw, lh, ll): super::fold::DeepLogs, lb: u32, lf: u32, config: PcsConfig) -> stwo::prover::poly::twiddles::TwiddleTree<SimdBackend> {
    let log_max = log_top(log, rl).max(lp).max(lw).max(lh).max(ll).max(lb).max(lf);
    SimdBackend::precompute_twiddles(CanonicCoset::new(log_max + 1 + config.fri_config.log_blowup_factor).circle_domain().half_coset)
}

// stage 12: the fold has no preprocessed column (its shape is witness), so the layout is the same with or without it
fn merged_allocator() -> TraceLocationAllocator {
    TraceLocationAllocator::new_with_preprocessed_columns(
        &chain![pre_ids(), super::fold::deep_pre_ids(), super::bridge::bridge_pre_ids()].collect_vec(),
    )
}

// INVARIANT (stage 11): the fold statement is mixed BEFORE any commitment, like the chain's and the DEEP one's, so the
// fold's elements and the composition/FRI draws depend on the alphas, queries and opened values the fold proves.
// The opened leaves and the DEEP cells they become are the trace's (public_sum_with, deep_public_sum_with(cells: false)).
fn merged_channel(
    st: &Statement, ds: &super::fold::DeepStatement, fold: Option<&super::fold::FoldStatement>, inner: &super::record::InnerShape, config: PcsConfig,
) -> Blake2sChannel {
    let mut ch = Blake2sChannel::default();
    config.mix_into(&mut ch);
    st.mix_into(&mut ch, inner.column_log_sizes.len());
    ds.mix_into(&mut ch, false);
    if let Some(f) = fold {
        f.mix_into(&mut ch);
    }
    ch
}

/// Prove the merged stark. `tamper` lets a test make the bridge's witness or wiring dishonest (the proof must then be
/// refused).
#[cfg(feature = "prover")]
#[allow(clippy::too_many_arguments)]
pub fn prove_merged(
    ops: &[TOp], roles: &[Role], trees: &[PathTree], root_ops: &[usize], ds: &super::fold::DeepStatement,
    inner: &super::record::InnerShape, config: PcsConfig, tamper: super::bridge::BridgeTamper,
) -> Result<(Statement, MergedProof), String> {
    prove_merged_in(ops, roles, trees, root_ops, ds, None, inner, config, tamper)
}

/// #247 stage 11: ONE stark for the whole settlement — the chain, the DEEP quotients, the leaf bridge AND the FRI fold
/// in one trace (one commitment per tree, one composition, one FRI). `ftamper` makes the fold's witness dishonest.
#[cfg(feature = "prover")]
#[allow(clippy::too_many_arguments)]
pub fn prove_shared(
    ops: &[TOp], roles: &[Role], trees: &[PathTree], root_ops: &[usize], ds: &super::fold::DeepStatement,
    fold: &super::fold::FoldStatement, inner: &super::record::InnerShape, config: PcsConfig, ftamper: super::fold::Tamper,
) -> Result<(Statement, MergedProof), String> {
    prove_merged_in(ops, roles, trees, root_ops, ds, Some((fold, ftamper)), inner, config, super::bridge::BridgeTamper::None)
}

#[cfg(feature = "prover")]
#[allow(clippy::too_many_arguments)]
fn prove_merged_in(
    ops: &[TOp], roles: &[Role], trees: &[PathTree], root_ops: &[usize], ds: &super::fold::DeepStatement,
    fold: Option<(&super::fold::FoldStatement, super::fold::Tamper)>, inner: &super::record::InnerShape, config: PcsConfig,
    tamper: super::bridge::BridgeTamper,
) -> Result<(Statement, MergedProof), String> {
    let p = chain_parts(ops, roles, trees, root_ops, Tamper::None)?;
    let d = super::fold::deep_parts(ds, super::fold::DeepTamper::None)?;
    let b = super::bridge::bridge_parts(&p.st, inner, ds, tamper)?;
    let f = fold.map(|(fs, t)| super::fold::fold_parts(fs, config.fri_config, t)).transpose()?;
    let lf = f.as_ref().map_or(0, |f| f.ls.0.max(f.ls.1));
    let log = p.log;
    let tw = merged_twiddles(log, &p.rl, d.ls, b.log, lf, config);
    let channel = &mut merged_channel(&p.st, ds, fold.map(|x| x.0), inner, config);
    let mut cs = CommitmentSchemeProver::<SimdBackend, Blake2sMerkleChannel>::new(config, &tw);
    cs.set_store_polynomials_coefficients();
    let mut tb = cs.tree_builder();
    tb.extend_evals(chain![p.pre, d.pre.clone(), b.pre(), f.as_ref().map(|f| f.pre.clone()).unwrap_or_default()].collect_vec());
    tb.commit(channel);
    channel.mix_u64(log as u64);
    let mut tb = cs.tree_builder();
    tb.extend_evals(chain![p.base, d.base.clone(), b.base(), f.as_ref().map(|f| f.base.clone()).unwrap_or_default()].collect_vec());
    tb.commit(channel);
    let el = Elements::draw(channel);
    let fel = super::fold::FoldElements::draw(channel);
    // INVARIANT (stage 11): the fold's elements are drawn apart from the DEEP proof's (see FoldParts)
    let ffel = f.as_ref().map(|_| super::fold::FoldElements::draw(channel));
    // stage 12: the bridge's wiring is witness, bound to the tuples the verifier produces on these elements
    let sel = super::bridge::ShapeElements::draw(channel);
    let (c_inter, chain_sums) = (p.inter)(&el);
    let (d_inter, deep_sums) = d.inter(&fel, &sel);
    let (b_inter, bridge_sum) = b.inter(&el.pubs, &fel, &sel);
    let (f_inter, fold_sums) = match (&f, &ffel) {
        (Some(f), Some(e)) => f.inter(e, &sel),
        _ => (vec![], vec![]),
    };
    let mut tb = cs.tree_builder();
    tb.extend_evals(chain![c_inter, d_inter, b_inter, f_inter].collect_vec());
    channel.mix_felts(&chain![chain_sums.iter().copied(), deep_sums.iter().copied(), [bridge_sum], fold_sums.iter().copied()].collect_vec());
    tb.commit(channel);
    let alloc = &mut merged_allocator();
    let cc = Components::new_in(alloc, log, &p.rl, &el, &chain_sums);
    let dc = super::fold::DeepComponents::new_in(alloc, d.ls, &fel, &sel, &deep_sums, Some(ds));
    let bc = super::bridge::bridge_component(alloc, b.log, &el.pubs, &fel, &sel, bridge_sum);
    let fc = match (&f, &ffel) {
        (Some(f), Some(e)) => Some(super::fold::Components::new_in(alloc, f.ls, e, &sel, &fold_sums)),
        _ => None,
    };
    let provers = chain![cc.provers(), dc.provers(), [&bc as &dyn ComponentProver<SimdBackend>], fc.as_ref().map(|c| c.provers()).unwrap_or_default()]
        .collect_vec();
    let stark = prove::<SimdBackend, Blake2sMerkleChannel>(&provers, channel, cs).map_err(|e| format!("{e:?}"))?;
    Ok((p.st, MergedProof { log_size: log, chain_sums, deep_sums, bridge_sum, fold_sums, stark }))
}

/// Merkle root of the merged preprocessed tree (the chain's columns, then the DEEP shape's, then the bridge's, then
/// the fold's when it is in the trace).
/// #247 step 2: computed through blake::pre_root (stable Rust, no prover backend), so the verifier can leave the prover
/// feature.
// INVARIANT: the columns go in extend_evals order (pre_root's tie order). fold_check asserts this equals
// merged_preprocessed_root_prover on the honest bundle, and the honest verify passes only if it equals what the
// prover committed.
pub fn merged_preprocessed_root(
    lens: &Shape, dshape: &super::fold::DeepShape, bshape: &[super::bridge::Half], fshape: Option<&super::fold::FoldShape>, config: PcsConfig,
) -> super::pre_root::Hash {
    let (_, dpre, _) = super::fold::deep_verify_parts(dshape);
    let (_, bpre, _) = super::bridge::bridge_verify_parts(bshape);
    let fpre = fshape.map(|s| super::fold::fold_verify_parts(s).1).unwrap_or_default();
    let cols = chain![pre_cols(log_for(lens)), dpre, bpre, fpre].collect_vec();
    super::pre_root::root(&cols, config)
}

/// The same root through CommitmentSchemeProver<SimdBackend>, from the prover's own column builders (pre_tree and the
/// parts' pre trees): the reference fold_check holds pre_root and pre_cols to.
#[cfg(feature = "prover")]
pub fn merged_preprocessed_root_prover(
    lens: &Shape, dshape: &super::fold::DeepShape, bshape: &[super::bridge::Half], fshape: Option<&super::fold::FoldShape>, config: PcsConfig,
) -> <Blake2sMerkleHasher as stwo::core::vcs_lifted::merkle_hasher::MerkleHasherLifted>::Hash {
    let log = log_for(lens);
    let (ls, dpre, _) = super::fold::deep_verify_parts(dshape);
    let (lb, bpre, _) = super::bridge::bridge_verify_parts(bshape);
    let fv = fshape.map(super::fold::fold_verify_parts);
    let lf = fv.as_ref().map_or(0, |(l, _, _)| l.0.max(l.1));
    let tw = merged_twiddles(log, &round_logs(n_rows(lens)), ls, lb, lf, config);
    let mut cs = CommitmentSchemeProver::<SimdBackend, Blake2sMerkleChannel>::new(config, &tw);
    let mut tb = cs.tree_builder();
    // the DEEP, bridge and fold trees are empty since stage 12; only the chain's columns have a second builder to check
    let parts = chain![dpre, bpre, fv.map(|(_, p, _)| p).unwrap_or_default()]
        .flat_map(|(log, v)| evals(vec![v], log))
        .collect_vec();
    tb.extend_evals(chain![pre_tree(log), parts].collect_vec());
    tb.commit(&mut Blake2sChannel::default());
    cs.roots()[0]
}

pub fn verify_merged(st: &Statement, ds: &super::fold::DeepStatement, inner: &super::record::InnerShape, proof: MergedProof, config: PcsConfig) -> Result<(), VerifyError> {
    verify_merged_in(st, ds, None, inner, proof, config)
}

/// #247 stage 11: verify the one stark prove_shared made. The statements are the ones record::statements
/// builds from the transcript.
pub fn verify_shared(
    st: &Statement, ds: &super::fold::DeepStatement, fold: &super::fold::FoldStatement, inner: &super::record::InnerShape, proof: MergedProof,
    config: PcsConfig,
) -> Result<(), VerifyError> {
    verify_merged_in(st, ds, Some(fold), inner, proof, config)
}

fn verify_merged_in(
    st: &Statement, ds: &super::fold::DeepStatement, fold: Option<&super::fold::FoldStatement>, inner: &super::record::InnerShape, proof: MergedProof,
    config: PcsConfig,
) -> Result<(), VerifyError> {
    let lens = st.shape().ok_or(VerifyError::Shape)?;
    let dshape = ds.shape().ok_or(VerifyError::Shape)?;
    let bshape = super::bridge::bridge_shape(st, inner, ds).ok_or(VerifyError::Shape)?;
    let fshape = match fold {
        Some(f) => Some(f.shape(config.fri_config).ok_or(VerifyError::Shape)?),
        None => None,
    };
    let (log, rl) = (log_for(&lens), round_logs(n_rows(&lens)));
    // the same statement checks verify_chain_with makes (a position past its tree, draws the ops do not imply)
    let in_range = st.opens.iter().all(|t| t.queries.iter().all(|(p, _)| (*p as u64) < (1u64 << t.height)));
    if proof.stark.config != config || st.ops.is_empty() || !in_range
        || st.draws.len() != lens.ops.iter().filter(|o| **o == OpS::Draw).count()
        || proof.log_size != log
        || proof.chain_sums.len() != 1 + rl.len() + 6 || proof.deep_sums.len() != 4
        || proof.fold_sums.len() != if fold.is_some() { 2 } else { 0 }
        || proof.stark.commitments.len() != 4
    {
        return Err(VerifyError::Shape);
    }
    if proof.stark.commitments[0] != merged_preprocessed_root(&lens, &dshape, &bshape, fshape.as_ref(), config) {
        return Err(VerifyError::Preprocessed);
    }
    let (ls, _, dsizes) = super::fold::deep_verify_parts(&dshape);
    let (lb, _, bsizes) = super::bridge::bridge_verify_parts(&bshape);
    let fv = fshape.as_ref().map(super::fold::fold_verify_parts);
    let csizes = log_sizes(log, &rl);
    let channel = &mut merged_channel(st, ds, fold, inner, config);
    let mut cs = CommitmentSchemeVerifier::<Blake2sMerkleChannel>::new(config);
    let all = |i: usize| {
        let fs = fv.as_ref().map(|(_, _, s)| s[i].clone()).unwrap_or_default();
        chain![csizes[i].iter().copied(), dsizes[i].iter().copied(), bsizes[i].iter().copied(), fs].collect_vec()
    };
    cs.commit(proof.stark.commitments[0], &all(0), channel);
    channel.mix_u64(log as u64);
    cs.commit(proof.stark.commitments[1], &all(1), channel);
    let el = Elements::draw(channel);
    let fel = super::fold::FoldElements::draw(channel);
    let ffel = fold.map(|_| super::fold::FoldElements::draw(channel));
    let sel = super::bridge::ShapeElements::draw(channel);
    channel.mix_felts(
        &chain![proof.chain_sums.iter().copied(), proof.deep_sums.iter().copied(), [proof.bridge_sum], proof.fold_sums.iter().copied()].collect_vec(),
    );
    cs.commit(proof.stark.commitments[2], &all(2), channel);
    // INVARIANT (stage 11): the fold's relation shares no term with the others, so it closes ALONE against its own
    // public terms (the statement's query bits, opened values, alpha powers and layer results), as verify_fold does.
    // stage 12: plus its point rows' and butterflies' shape tuples. They are on ShapeElements, shared with the bridge and
    // the DEEP point rows, but tagged FOLD_PT_FAM / BFLY_FAM by the AIRs themselves, so no other row consumes one and
    // the fold still closes alone.
    if let (Some(f), Some(fs), Some(e)) = (fold, fshape.as_ref(), ffel.as_ref()) {
        let shape_terms = super::fold::fold_shape_sum(fs, &sel);
        if proof.fold_sums.iter().copied().sum::<SecureField>() + super::fold::fold_public_sum(f, fs, e) + shape_terms != SecureField::zero() {
            return Err(VerifyError::Sum);
        }
    }
    // INVARIANT (8c): ONE sum over both relations, and no leaf or cell term in it. The bridge's rows carry terms of
    // both relations, so neither closes alone any more. Closing them together is sound: every component's claimed sum
    // is pinned by its own LogUp columns (stark verify below), so the total is the trace's true imbalance, a fixed
    // rational function of each relation's challenges, and the two sets of challenges are drawn independently after
    // the base trees are committed: a nonzero imbalance in one relation cannot cancel one in the other except with
    // Schwartz-Zippel probability. Moving units between the claimed sums leaves the total unchanged and is refused by
    // the LogUp constraint of the component whose claimed sum moved.
    // stage 12: plus the bridge's and the DEEP point rows' shape tuples, which their rows consume (a third relation,
    // drawn apart like the others; each family under its own tag)
    let publics = public_sum_with(st, &el.pubs, inner.column_log_sizes.len()) + super::fold::deep_public_sum_with(ds, &dshape, &fel, false)
        + super::bridge::bridge_shape_sum(&bshape, &sel) + super::fold::deep_shape_sum(&dshape, &sel)
        // stage 12: and the chain's own rows, on the chain's elements (CHAIN_FAM)
        + chain_shape_sum(&lens, &el.shape);
    let claimed = proof.chain_sums.iter().copied().sum::<SecureField>() + proof.deep_sums.iter().copied().sum::<SecureField>() + proof.bridge_sum;
    if claimed + publics != SecureField::zero() {
        return Err(VerifyError::Sum);
    }
    let alloc = &mut merged_allocator();
    let cc = Components::new_in(alloc, log, &rl, &el, &proof.chain_sums);
    let dc = super::fold::DeepComponents::new_in(alloc, ls, &fel, &sel, &proof.deep_sums, Some(ds));
    let bc = super::bridge::bridge_component(alloc, lb, &el.pubs, &fel, &sel, proof.bridge_sum);
    let fc = match (&fv, &ffel) {
        (Some((fl, _, _)), Some(e)) => Some(super::fold::Components::new_in(alloc, *fl, e, &sel, &proof.fold_sums)),
        _ => None,
    };
    let comps = chain![cc.components(), dc.components(), [&bc as &dyn Component], fc.as_ref().map(|c| c.components()).unwrap_or_default()].collect_vec();
    verify::<Blake2sMerkleChannel>(&comps, channel, &mut cs, proof.stark).map_err(VerifyError::Stark)
}

fn public_sum(st: &Statement, pubs: &ChainPubElements) -> SecureField {
    public_sum_with(st, pubs, 0)
}

/// INVARIANT (8c): the first `bridged` trees leave out exactly the leaf MSGA / MSGB tuples bridge::BridgeEval yields, and
/// nothing else. The merged verifier passes the inner proof's PCS trees; the FRI layer trees after them (fold::fri_opens)
/// keep public leaves, the fold statement's own opened values.
fn public_sum_with(st: &Statement, pubs: &ChainPubElements, bridged: usize) -> SecureField {
    let term = |t: Vec<u32>| <ChainPubElements as Relation<BaseField, SecureField>>::combine(pubs, &t.into_iter().map(f).collect_vec()).inverse();
    let tup = |tag: u32, key: usize, vals: Vec<u32>| {
        let mut t = vec![tag, key as u32];
        t.extend(vals);
        t.resize(N_PUB, 0);
        t
    };
    let mut s = SecureField::zero();
    let (mut r, mut d) = (0usize, 0usize);
    let mut cons0 = 0u32;
    let mut seen_mix = false;
    for (oi, o) in st.ops.iter().enumerate() {
        if !seen_mix {
            cons0 += 1;
        }
        match o {
            // stage 7b: a private root is one row and no public term (pre_logical's C_RYLD row)
            TOp::Mix(_) if st.private_root(oi) => {
                r += 1;
                seen_mix = true;
            }
            TOp::Mix(w) => {
                // the digest words of the first block are a link, not public; everything else is
                let words: Vec<u32> = [0u32; 8].iter().chain(w).copied().collect();
                for (b, blk) in blocks(&words).iter().enumerate() {
                    if b > 0 {
                        s += term(tup(TAG_MSGA, r, limbs(&blk[..8])));
                    }
                    s += term(tup(TAG_MSGB, r, limbs(&blk[8..])));
                    r += 1;
                }
                seen_mix = true;
            }
            TOp::Draw => {
                s += term(tup(TAG_DRAW, r, limbs(&st.draws[d])));
                d += 1;
                r += 1;
            }
            TOp::Pow(_, nonce) => {
                // the first hash is all link and constants; the second's tail is the nonce and zero padding
                let tail = [*nonce as u32, (*nonce >> 32) as u32, 0, 0, 0, 0, 0, 0];
                s += term(tup(TAG_MSGB, r + 1, limbs(&tail)));
                r += 2;
            }
        }
    }
    if !seen_mix {
        cons0 += 1;
    }
    let n_ep = st.ops.iter().filter(|o| matches!(o, TOp::Mix(_))).count();
    // the verifier closes the links the trace leaves open, with the opposite sign to the trace's own terms: it is the
    // SOURCE of epoch 0 (a fresh channel's 32 zero bytes, read by every op before the first mix) and the last
    // CONSUMER of the final digest (the trace's source counts that read)
    s += term(tup(TAG_CHAN, 0, vec![0; 16])) * SecureField::from(f(cons0));
    s -= term(tup(TAG_CHAN, n_ep, limbs(&st.fin)));
    // Merkle: every leaf word (rows in the same order as pre_logical), each query's position, each path's root
    let mut q = 0usize;
    for (ti, t) in st.opens.iter().enumerate() {
        for (p, vals) in &t.queries {
            for blk in blocks(vals) {
                if ti >= bridged {
                    s += term(tup(TAG_MSGA, r, limbs(&blk[..8])));
                    s += term(tup(TAG_MSGB, r, limbs(&blk[8..])));
                }
                r += 1;
            }
            r += t.height as usize;
            s += term(tup(TAG_POS, q, vec![*p]));
            q += 1;
        }
        if st.root_ops.is_empty() {
            s += term(tup(TAG_ROOT, ti, limbs(&t.root))) * SecureField::from(f(t.queries.len() as u32));
        }
    }
    s
}

/// #247 stage 8b (the private leaf bridge), the trace side: per tree, per query, the chain row of the leaf's first
/// block (rows in pre_logical's order). Leaf word s of that query sits in row first + s/16, message word s%16.
pub fn leaf_rows(st: &Statement) -> Option<Vec<Vec<usize>>> {
    let lens = st.shape()?;
    let mut r: usize = lens.ops.iter().map(op_rows).sum();
    Some(st.opens.iter().map(|t| {
        t.queries.iter().map(|(_, vals)| {
            let first = r;
            r += (4 * vals.len()).div_ceil(64) + t.height as usize;
            first
        }).collect()
    }).collect())
}

#[derive(Debug)]
pub enum VerifyError {
    Shape,
    Preprocessed,
    Sum,
    Stark(VerificationError),
}

pub fn verify_chain(st: &Statement, proof: ChainProof, config: PcsConfig) -> Result<(), VerifyError> {
    verify_chain_in::<Blake2sMerkleChannel>(st, proof, config)
}

/// #247 stage 6: stwo's verifier of a chain proof, run on a recording channel. Ok(the whole Fiat-Shamir transcript)
/// iff the proof verifies; the transcript is what a chain proof of THIS verification has to prove.
pub fn record_verify(st: &Statement, proof: ChainProof, config: PcsConfig) -> Result<super::record::Recording, VerifyError> {
    let rec = std::rc::Rc::new(std::cell::RefCell::new(super::record::Recording::default()));
    let ch = super::record::RecChannel { rec: rec.clone(), ..Default::default() };
    verify_chain_with::<super::record::RecMerkleChannel>(st, proof, config, ch)?;
    Ok(rec.borrow().clone())
}

fn verify_chain_in<MC: MerkleChannel<H = Blake2sMerkleHasher>>(st: &Statement, proof: ChainProof, config: PcsConfig) -> Result<(), VerifyError> {
    verify_chain_with::<MC>(st, proof, config, MC::C::default())
}

fn verify_chain_with<MC: MerkleChannel<H = Blake2sMerkleHasher>>(st: &Statement, proof: ChainProof, config: PcsConfig, mut ch: MC::C) -> Result<(), VerifyError> {
    let lens = st.shape().ok_or(VerifyError::Shape)?;
    let (log, rl) = (log_for(&lens), round_logs(n_rows(&lens)));
    // a position the path cannot reach (>= 2^height) has no honest proof; refuse it before the sum
    let in_range = st.opens.iter().all(|t| t.queries.iter().all(|(p, _)| (*p as u64) < (1u64 << t.height)));
    if proof.stark.config != config || st.ops.is_empty() || !in_range
        || st.draws.len() != lens.ops.iter().filter(|o| **o == OpS::Draw).count()
        || proof.log_size != log
        || proof.sums.len() != 1 + rl.len() + 6 || proof.stark.commitments.len() != 4
    {
        return Err(VerifyError::Shape);
    }
    if proof.stark.commitments[0] != preprocessed_root(&lens, config) {
        return Err(VerifyError::Preprocessed);
    }
    let channel = &mut ch;
    config.mix_into(channel);
    st.mix_into(channel, 0);
    let mut cs = CommitmentSchemeVerifier::<MC>::new(config);
    let sizes = log_sizes(log, &rl);
    cs.commit(proof.stark.commitments[0], &sizes[0], channel);
    channel.mix_u64(log as u64);
    cs.commit(proof.stark.commitments[1], &sizes[1], channel);
    let el = Elements::draw(channel);
    channel.mix_felts(&proof.sums);
    cs.commit(proof.stark.commitments[2], &sizes[2], channel);
    // stage 12: the shape tuples the chain's rows consume are produced here, from the statement's shape
    if proof.sums.iter().copied().sum::<SecureField>() + public_sum(st, &el.pubs) + chain_shape_sum(&lens, &el.shape) != SecureField::zero() {
        return Err(VerifyError::Sum);
    }
    let comps = Components::new(log, &rl, &el, &proof.sums);
    verify::<MC>(&comps.components(), channel, &mut cs, proof.stark).map_err(VerifyError::Stark)
}

/// #247 stage 3: verify_chain's channel and commitments, then stwo's DEEP inputs and answers for this proof (the
/// proof is verified first, so the capture never describes one stwo would refuse).
pub fn capture_deep(st: &Statement, proof: ChainProof, config: PcsConfig) -> Result<super::deep_ref::DeepInputs, String> {
    verify_chain(st, proof.clone(), config).map_err(|e| format!("{e:?}"))?;
    let lens = st.shape().ok_or("shape")?;
    let (log, rl) = (log_for(&lens), round_logs(n_rows(&lens)));
    let channel = &mut Blake2sChannel::default();
    config.mix_into(channel);
    st.mix_into(channel, 0);
    let mut cs = CommitmentSchemeVerifier::<Blake2sMerkleChannel>::new(config);
    let sizes = log_sizes(log, &rl);
    cs.commit(proof.stark.commitments[0], &sizes[0], channel);
    channel.mix_u64(log as u64);
    cs.commit(proof.stark.commitments[1], &sizes[1], channel);
    let el = Elements::draw(channel);
    channel.mix_felts(&proof.sums);
    cs.commit(proof.stark.commitments[2], &sizes[2], channel);
    let comps = Components::new(log, &rl, &el, &proof.sums);
    super::deep_ref::capture(&comps.components(), channel, &mut cs, proof.stark)
}

#[allow(dead_code)]
fn _uses() -> SecureField {
    SecureField::one()
}

/// #247 stage 6f: how an inner statement enters its own transcript (config.mix_into, then the statement's mix), as the
/// ops a recording channel emits, and the channel digest they end at. The L1 holds the inner statement, so it recomputes
/// both without the proof; a folded proof's transcript must START with exactly these ops (record::entry_link), and
/// the digest is the one value of the inner statement the fold carries.
pub fn entry_ops(st: &Statement, config: PcsConfig) -> (Vec<TOp>, [u32; 8]) {
    let mut ch = super::record::RecChannel::default();
    config.mix_into(&mut ch);
    st.mix_into(&mut ch, 0);
    let d = ch.digest();
    let ops = ch.rec.borrow().ops.clone();
    (ops, d)
}
