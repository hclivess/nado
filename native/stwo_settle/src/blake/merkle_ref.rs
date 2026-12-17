//! #247 stage 4: stwo's lifted Merkle decommitment (vcs_lifted::verifier) written the way the
//! chain AIR's MERKLE MODE computes it, as a plain-Rust model to hold that mode to. Per tree and per query:
//!   leaf  = BLAKE2s-256 (unkeyed) over the opened values as 4 LE bytes each, the columns SORTED BY LOG SIZE (stable),
//!           i.e. ceil(4n/64) compressions with the byte counter and last-block flag of an n*4-byte message;
//!   node  = BLAKE2s-256 of (left || right): one compression, counter 64, last block;
//!   path  = `height` nodes, the child on the left when the position's bit is 0, the sibling on the other side.
//! stwo ships ONE witness for all queries of a tree (shared nodes are sent once, in layer order, only where neither
//! child is already known); the AIR needs a full sibling path per query. `paths` replays stwo's verifier, records every
//! node it learns, and returns each query's siblings, refusing anything stwo refuses (short/long witness, wrong root,
//! one position opened with two different rows). The preprocessed tree is opened at its OWN positions
//! (pcs::utils::prepare_preprocessed_query_positions); every other tree at the query positions.
//! BINDING (what stage 4 adds to the DEEP statement): the row DEEP reads at query i, column c of tree t, is the leaf
//! value of tree t at query i in sorted position `leaf_slot(t)[c]`; `bind` checks every one of them, so the values the
//! DEEP AIR consumes are the values the roots commit to, not the prover's choice.
use std::collections::HashMap;

use crate::csmt_ref::{IV, rounds};

/// BLAKE2s-256 of `words` as 4*len LE bytes, block by block: the same chaining, counters and last-block flag the chain
/// AIR's rows use (an empty message is one all-zero block with counter 0).
pub fn blake2s_words(words: &[u32]) -> [u32; 8] {
    let len = 4 * words.len() as u64;
    let nb = words.len().div_ceil(16).max(1);
    let mut h = IV;
    h[0] ^= 0x0101_0020;
    for b in 0..nb {
        let m: [u32; 16] = std::array::from_fn(|i| words.get(b * 16 + i).copied().unwrap_or(0));
        let t = len.min(64 * (b as u64 + 1));
        let v0 = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], IV[0], IV[1], IV[2], IV[3], IV[4] ^ t as u32,
            IV[5] ^ (t >> 32) as u32, if b == nb - 1 { !IV[6] } else { IV[6] }, IV[7]];
        let v = rounds(v0, &m);
        h = std::array::from_fn(|i| h[i] ^ v[i] ^ v[i + 8]);
    }
    h
}

pub fn node(l: &[u32; 8], r: &[u32; 8]) -> [u32; 8] {
    blake2s_words(&[l.as_slice(), r.as_slice()].concat())
}

/// One tree's openings as stwo ships them.
#[derive(Clone, Debug)]
pub struct TreeOpen {
    pub root: [u32; 8],
    pub height: u32,
    pub log_sizes: Vec<u32>,
    pub positions: Vec<usize>,
    /// per query, the opened values in stwo's COLUMN order (unsorted, as queried_values holds them)
    pub values: Vec<Vec<u32>>,
    pub witness: Vec<[u32; 8]>,
}

/// One query's path, the AIR's input: position, leaf values in LEAF order (sorted by log size), siblings bottom-up.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Path {
    pub pos: usize,
    pub leaf: Vec<u32>,
    pub siblings: Vec<[u32; 8]>,
}

/// Column c's slot in the leaf: stwo sorts the columns by log size, stably.
pub fn leaf_slot(log_sizes: &[u32]) -> Vec<usize> {
    let mut order: Vec<usize> = (0..log_sizes.len()).collect();
    order.sort_by_key(|&c| log_sizes[c]);
    let mut slot = vec![0; log_sizes.len()];
    for (s, &c) in order.iter().enumerate() {
        slot[c] = s;
    }
    slot
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum MerkleError {
    WitnessTooShort,
    WitnessTooLong,
    RootMismatch,
    ConflictingRows(usize),
    Shape,
}

/// stwo's verifier, replayed, keeping every node: Ok(one Path per query, in query order) iff stwo would accept.
pub fn paths(t: &TreeOpen) -> Result<Vec<Path>, MerkleError> {
    if t.values.len() != t.positions.len() || t.values.iter().any(|v| v.len() != t.log_sizes.len()) {
        return Err(MerkleError::Shape);
    }
    let slot = leaf_slot(&t.log_sizes);
    let leaf_of = |v: &Vec<u32>| {
        let mut l = vec![0u32; v.len()];
        for (c, &x) in v.iter().enumerate() {
            l[slot[c]] = x;
        }
        l
    };
    let mut leaves: HashMap<usize, Vec<u32>> = HashMap::new();
    for (&p, v) in t.positions.iter().zip(&t.values) {
        let l = leaf_of(v);
        if let Some(old) = leaves.get(&p) {
            if *old != l {
                return Err(MerkleError::ConflictingRows(p));
            }
        }
        leaves.insert(p, l);
    }
    // layer 0 = the leaves' hashes; layer k = the nodes stwo learns at height k (computed or from the witness)
    let mut known: Vec<HashMap<usize, [u32; 8]>> = vec![leaves.iter().map(|(&p, l)| (p, blake2s_words(l))).collect()];
    let mut wit = t.witness.iter();
    let mut cur: Vec<(usize, [u32; 8])> = {
        let mut v: Vec<_> = known[0].iter().map(|(&p, &h)| (p, h)).collect();
        v.sort_by_key(|x| x.0);
        v
    };
    for _ in 0..t.height {
        let mut next = vec![];
        let mut i = 0;
        while i < cur.len() {
            let (p, h) = cur[i];
            let (l, r) = if i + 1 < cur.len() && cur[i + 1].0 == p ^ 1 {
                i += 1;
                (h, cur[i].1)
            } else {
                let w = *wit.next().ok_or(MerkleError::WitnessTooShort)?;
                known.last_mut().unwrap().insert(p ^ 1, w);
                if p & 1 == 0 { (h, w) } else { (w, h) }
            };
            next.push((p >> 1, node(&l, &r)));
            i += 1;
        }
        known.push(next.iter().copied().collect());
        cur = next;
    }
    if wit.next().is_some() {
        return Err(MerkleError::WitnessTooLong);
    }
    if cur.len() != 1 || cur[0].1 != t.root {
        return Err(MerkleError::RootMismatch);
    }
    Ok(t.positions
        .iter()
        .map(|&p0| Path {
            pos: p0,
            leaf: leaves[&p0].clone(),
            siblings: (0..t.height as usize).map(|k| known[k][&((p0 >> k) ^ 1)]).collect(),
        })
        .collect())
}

/// The AIR's view of one path: hash the leaf, climb with the position's bits, land on the root.
pub fn root_of(height: u32, p: &Path) -> [u32; 8] {
    let mut h = blake2s_words(&p.leaf);
    for k in 0..height as usize {
        h = if (p.pos >> k) & 1 == 0 { node(&h, &p.siblings[k]) } else { node(&p.siblings[k], &h) };
    }
    h
}

/// The compressions the Merkle mode spends on these paths (leaf blocks + one per layer), per query, summed.
pub fn compressions(height: u32, ps: &[Path]) -> usize {
    ps.iter().map(|p| p.leaf.len().div_ceil(16).max(1) + height as usize).sum()
}

/// STAGE 4 BINDING: DEEP's row at query i (stwo's flattened column order, tree by tree) equals the committed leaves.
/// `rows[i]` concatenates every tree's columns; tree t's columns start at the sum of the earlier trees' widths.
pub fn bind(trees: &[TreeOpen], paths: &[Vec<Path>], rows: &[Vec<u32>]) -> Result<(), String> {
    let mut off = 0;
    for (ti, (t, ps)) in trees.iter().zip(paths).enumerate() {
        let slot = leaf_slot(&t.log_sizes);
        for (i, row) in rows.iter().enumerate() {
            for (c, &s) in slot.iter().enumerate() {
                if row.get(off + c) != Some(&ps[i].leaf[s]) {
                    return Err(format!("tree {ti} query {i} column {c}: DEEP reads a value the root does not commit"));
                }
            }
        }
        off += t.log_sizes.len();
    }
    if rows.iter().any(|r| r.len() != off) {
        return Err("DEEP reads columns no tree commits".into());
    }
    Ok(())
}
