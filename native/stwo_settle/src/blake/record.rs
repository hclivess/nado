//! #247 stage 6: the inner proof's WHOLE verifier transcript as chain operations. Every
//! Fiat-Shamir value the recursion uses (the LogUp elements, the composition coefficient, the OODS point, the DEEP
//! coefficient, the FRI alphas, the query positions) is a draw of stwo's Blake2s channel over the proof's own
//! commitments. `RecChannel` runs stwo's real verifier (core::verifier::verify) on a channel that records each
//! operation as a chain::TOp, with the role the draw has for stwo, so the chain AIR can prove the same transcript and
//! the DEEP and fold statements can take their constants from it instead of carrying them.
//!   mix_u32s(w)      -> Mix(w)
//!   mix_u64(v)       -> Mix([lo, hi])                            (stwo: mix_u32s of the two halves)
//!   mix_felts(f)     -> Mix(the M31 words of f, in order)         (the same bytes as mix_u32s)
//!   mix_root(r)      -> Mix(r as 8 LE words)                      (Blake2sMerkleChannel: blake2s(digest || root))
//!   draw_u32s        -> Draw, role Bits
//!   draw_base_felts  -> Draw, role Retry while a word is >= 2P, then Draw, role Felt   (stwo's draw_base_felts)
//! The proof-of-work check hashes the digest without changing it; it is RECORDED (digest, bits, nonce) for the
//! recursion to prove separately, and its mix_u64(nonce) is an ordinary Mix.
use stwo::core::channel::{Blake2sChannel, Channel, MerkleChannel};
use stwo::core::fields::FieldExpOps;
use stwo::core::fields::m31::{BaseField, P};
use stwo::core::fields::qm31::SecureField;
use stwo::core::vcs::blake2_hash::Blake2sHash;
use stwo::core::vcs_lifted::blake2_merkle::Blake2sMerkleHasher;

use super::chain::{Role, TOp};

/// One draw of field elements as stwo took it: the index of its accepted Draw among the transcript's draws, and the
/// value (QM31 for draw_secure_felt, the accepted words reduced for draw_secure_felts).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FeltDraw {
    pub at_draw: usize,
    pub words: [u32; 8],
}

#[derive(Clone, Debug, Default)]
pub struct Recording {
    pub ops: Vec<TOp>,
    pub roles: Vec<Role>,
    /// every draw's raw words, in order (the chain statement's draws must equal these)
    pub draws: Vec<[u32; 8]>,
    /// every accepted field-element draw, in order
    pub felts: Vec<FeltDraw>,
    /// every proof-of-work check: (the digest it hashed, n_bits, nonce)
    pub pow: Vec<([u32; 8], u32, u64)>,
}

/// A transcript whose hashing somebody else proves: the draws come from this list, in order, instead of from Blake2s.
/// The chain part of the folded proof shows the list IS what the recorded ops hash to.
#[derive(Debug, Default)]
pub struct Playback {
    draws: Vec<[u32; 8]>,
    next: usize,
    /// a draw past the end of the list was asked for (answered with zeros, so the caller's loops end)
    short: bool,
}

/// Blake2s with every op recorded; with `play`, the same recording without the hashing (record::replay).
#[derive(Clone, Debug, Default)]
pub struct RecChannel {
    pub ch: Blake2sChannel,
    pub rec: std::rc::Rc<std::cell::RefCell<Recording>>,
    pub play: Option<std::rc::Rc<std::cell::RefCell<Playback>>>,
}

fn words(h: &Blake2sHash) -> [u32; 8] {
    std::array::from_fn(|i| u32::from_le_bytes(h.0[4 * i..4 * i + 4].try_into().unwrap()))
}

/// Run a verifier on `draws` instead of on Blake2s and return what it mixed, drew and ground, in order.
/// None: the verifier did not take exactly these draws.
// INVARIANT: this proves nothing by itself. Its Recording is a CLAIM until the chain proof (chain::verify_shared) shows
// that these ops hash to these draws and that every recorded grind holds; no caller may accept on a replay alone.
pub fn replay<E>(draws: Vec<[u32; 8]>, run: impl FnOnce(RecChannel) -> Result<(), E>) -> Result<Option<Recording>, E> {
    let play = std::rc::Rc::new(std::cell::RefCell::new(Playback { draws, next: 0, short: false }));
    let ch = RecChannel { play: Some(play.clone()), ..Default::default() };
    let rec = ch.rec.clone();
    run(ch)?;
    let p = play.borrow();
    Ok((!p.short && p.next == p.draws.len()).then(|| rec.take()))
}

impl RecChannel {
    pub fn digest(&self) -> [u32; 8] {
        words(&self.ch.digest())
    }
    fn mix(&mut self, w: Vec<u32>) {
        if self.play.is_none() {
            self.ch.mix_u32s(&w);
        }
        self.rec.borrow_mut().ops.push(TOp::Mix(w));
    }
    /// The next draw's words, recorded under the role `role` gives them.
    fn draw(&mut self, role: impl Fn(&[u32; 8]) -> Role) -> [u32; 8] {
        let d: [u32; 8] = match &self.play {
            None => self.ch.draw_u32s().try_into().unwrap(),
            Some(p) => {
                let mut p = p.borrow_mut();
                let d = p.draws.get(p.next).copied();
                p.next += 1;
                p.short |= d.is_none();
                d.unwrap_or_default()
            }
        };
        let mut r = self.rec.borrow_mut();
        r.ops.push(TOp::Draw);
        r.roles.push(role(&d));
        r.draws.push(d);
        d
    }
    /// stwo's draw_base_felts, with each attempt's role recorded
    fn base_felts(&mut self) -> [BaseField; 8] {
        loop {
            let d = self.draw(|d| if super::chain::accepted(d) { Role::Felt } else { Role::Retry });
            if super::chain::accepted(&d) {
                let mut r = self.rec.borrow_mut();
                let at_draw = r.draws.len() - 1;
                r.felts.push(FeltDraw { at_draw, words: d });
                return d.map(|x| BaseField::reduce(x as u64));
            }
        }
    }
}

impl Channel for RecChannel {
    const BYTES_PER_HASH: usize = 32;
    fn verify_pow_nonce(&self, n_bits: u32, nonce: u64) -> bool {
        // stage 6e: the check is an op of the transcript, proven by the chain AIR's two PoW rows
        let mut r = self.rec.borrow_mut();
        r.pow.push((self.digest(), n_bits, nonce));
        r.ops.push(TOp::Pow(n_bits, nonce));
        // under playback the digest is not known here: the chain AIR's PoW rows are the check
        self.play.is_some() || self.ch.verify_pow_nonce(n_bits, nonce)
    }
    fn mix_u32s(&mut self, data: &[u32]) {
        self.mix(data.to_vec());
    }
    fn mix_felts(&mut self, felts: &[SecureField]) {
        self.mix(felts.iter().flat_map(|f| f.to_m31_array()).map(|m| m.0).collect());
    }
    fn mix_u64(&mut self, v: u64) {
        self.mix(vec![v as u32, (v >> 32) as u32]);
    }
    fn draw_secure_felt(&mut self) -> SecureField {
        let f = self.base_felts();
        SecureField::from_m31_array([f[0], f[1], f[2], f[3]])
    }
    fn draw_secure_felts(&mut self, n: usize) -> Vec<SecureField> {
        let mut out = vec![];
        let mut buf: Vec<BaseField> = vec![];
        while out.len() < n {
            if buf.len() < 4 {
                buf.extend(self.base_felts());
            }
            out.push(SecureField::from_m31_array([buf[0], buf[1], buf[2], buf[3]]));
            buf.drain(..4);
        }
        out
    }
    fn draw_u32s(&mut self) -> Vec<u32> {
        self.draw(|_| Role::Bits).to_vec()
    }
}

/// The field-element draws a PROVEN chain statement carries: its Felt draws, in order. Equal to a recording's `felts`
/// iff the proven transcript hands the recursion the same constants stwo's verifier used.
pub fn felts_of(st: &super::chain::Statement) -> Vec<FeltDraw> {
    st.roles.iter().zip(&st.draws).enumerate()
        .filter(|(_, (r, _))| **r == Role::Felt)
        .map(|(i, (_, d))| FeltDraw { at_draw: i, words: *d })
        .collect()
}

/// A field-element draw as stwo's QM31 (its first four words reduced).
pub fn qm31(f: &FeltDraw) -> SecureField {
    SecureField::from_m31_array(std::array::from_fn(|k| BaseField::reduce(f.words[k] as u64)))
}

/// The constants of the inner proof's tail, as stwo's verify_ex draws them after the interaction root:
///   Draw+ (composition coefficient), Mix(composition root, 8), Draw+ (OODS t), Mix(sampled values), Draw+ (DEEP
///   coefficient), then the FRI segment with its proof-of-work nonce (fold::fri_draws_pow), to the END of the ops.
/// "Draw+" is stwo's draw_base_felts: rejected draws, then the first accepted one, whose first 4 words are the QM31.
/// Every position is structural (n_layers and n_queries come from the config, never from the values), and the FRI
/// segment must end the transcript: an op after the queries is a transcript stwo's verifier did not run.
#[derive(Clone, Debug)]
pub struct Tail {
    pub composition_coeff: SecureField,
    pub oods_t: SecureField,
    pub oods: stwo::core::circle::CirclePoint<SecureField>,
    /// the sampled values exactly as mixed (QM31s flattened to M31 words, stwo's flatten_cols order)
    pub sampled: Vec<u32>,
    pub random_coeff: SecureField,
    pub fri: super::fold::FriDraws,
    /// the draw index of the composition coefficient's first attempt, and every tail draw's role from there
    pub first_draw: usize,
    pub roles: Vec<Role>,
    /// the (composition, OODS) grind nonces, when the tail is a grinding one (verifier_tail_grinding)
    pub nonces: Option<(u64, u64)>,
}

pub fn verifier_tail(ops: &[TOp], draws: &[[u32; 8]], column_log: u32, n_layers: usize, n_queries: usize) -> Result<Tail, super::fold::LinkError> {
    verifier_tail_with(ops, draws, column_log, n_layers, n_queries, None)
}

/// #247: the VM settle proof's tail, as grind::verify_grinding runs it — a composition grind before the composition
/// coefficient and an OODS grind before the OODS point, at the grind module's pinned bits (never the proof's).
pub fn verifier_tail_grinding(ops: &[TOp], draws: &[[u32; 8]], column_log: u32, n_layers: usize, n_queries: usize) -> Result<Tail, super::fold::LinkError> {
    verifier_tail_with(ops, draws, column_log, n_layers, n_queries,
                       Some((super::grind::COMPOSITION_POW_BITS, super::grind::OODS_POW_BITS)))
}

fn verifier_tail_with(ops: &[TOp], draws: &[[u32; 8]], column_log: u32, n_layers: usize, n_queries: usize,
                      grinds: Option<(u32, u32)>) -> Result<Tail, super::fold::LinkError> {
    use super::fold::LinkError;
    let is_draw = |i: usize| ops.get(i) == Some(&TOp::Draw);
    let mix_len = |i: usize| match ops.get(i) { Some(TOp::Mix(w)) => Some(w.len()), _ => None };
    // back from the end to the first layer's root: the queries, the nonce, the last layer, n_layers x (root, Draw+)
    let mut i = ops.len();
    for _ in 0..n_queries.div_ceil(8) {
        i = i.checked_sub(1).filter(|&j| is_draw(j)).ok_or(LinkError::Ops(i))?;
    }
    // the nonce's mix, the PoW check before it (stage 6e), the last layer's mix
    i = i.checked_sub(1).filter(|&j| mix_len(j) == Some(2)).ok_or(LinkError::Ops(i))?;
    i = i.checked_sub(1).filter(|&j| matches!(ops.get(j), Some(TOp::Pow(..)))).ok_or(LinkError::Ops(i))?;
    i = i.checked_sub(1).filter(|&j| mix_len(j) == Some(4)).ok_or(LinkError::Ops(i))?;
    // INVARIANT: a group "Mix, Draw+" walked backwards needs AT LEAST one Draw; zero would merge two groups
    let back_group = |mut i: usize| -> Result<(usize, usize), LinkError> {
        let end = i;
        while i > 0 && is_draw(i - 1) {
            i -= 1;
        }
        if i == end || i == 0 {
            return Err(LinkError::Ops(i));
        }
        Ok((i - 1, end)) // (the Mix before the group, one past its last Draw)
    };
    for _ in 0..n_layers {
        let (m, _) = back_group(i)?;
        if mix_len(m) != Some(8) {
            return Err(LinkError::Ops(m));
        }
        i = m;
    }
    let at = i;
    let (sv, deep_end) = back_group(at)?;
    // #247 THE GRINDING TAIL (grind::verify_grinding): before each of the composition and OODS draws, the verifier
    // checks a nonce on the digest (Pow) and mixes it (mix_u64 = a two-word Mix). INVARIANT: the Pow op and the mixed
    // nonce are the SAME nonce at the CONFIGURED bits, or the AIR would prove the work of one nonce (or of fewer bits)
    // and draw the coefficient of another; a transcript without the grind is refused when one is required.
    let grind = |m: usize, want_bits: u32| -> Result<(usize, u64), LinkError> {
        let n = match ops.get(m) {
            Some(TOp::Mix(w)) if w.len() == 2 => w[0] as u64 | (w[1] as u64) << 32,
            _ => return Err(LinkError::Ops(m)),
        };
        let p = m.checked_sub(1).ok_or(LinkError::Ops(m))?;
        match ops.get(p) {
            Some(TOp::Pow(b, c)) if *b == want_bits && *c == n => {}
            _ => return Err(LinkError::Ops(p)),
        }
        Ok((p.checked_sub(1).ok_or(LinkError::Ops(p))?, n))
    };
    let (mut nonces, (cr, oods_end)) = (None, back_group(sv)?);
    let (cr, ir, comp_end) = match grinds {
        None => {
            let (ir, comp_end) = back_group(cr)?;
            (cr, ir, comp_end)
        }
        Some((comp_bits, oods_bits)) => {
            let (cr, oods_nonce) = grind(cr, oods_bits)?;
            let (ir, comp_end) = back_group(cr)?;
            let (ir, comp_nonce) = grind(ir, comp_bits)?;
            nonces = Some((comp_nonce, oods_nonce));
            (cr, ir, comp_end)
        }
    };
    if mix_len(cr) != Some(8) || mix_len(ir) != Some(8) || mix_len(sv).is_none_or(|n| n == 0 || n % 4 != 0) {
        return Err(LinkError::Ops(cr));
    }
    let di = |op: usize| ops[..op].iter().filter(|o| **o == TOp::Draw).count();
    let mut roles = vec![];
    // a Draw+ group: every draw but the last rejected, the last accepted (stwo's draw_base_felts)
    let mut felt = |from: usize, to: usize| -> Result<SecureField, LinkError> {
        let (a, b) = (di(from), di(to));
        for k in a..b {
            let d = draws.get(k).ok_or(LinkError::Ops(from))?;
            let ok = super::chain::accepted(d);
            if ok != (k + 1 == b) {
                return Err(LinkError::Skipped(from));
            }
            roles.push(if ok { Role::Felt } else { Role::Retry });
        }
        Ok(SecureField::from_m31_array(std::array::from_fn(|w| BaseField::reduce(draws[b - 1][w] as u64))))
    };
    let composition_coeff = felt(ir + 1, comp_end)?;
    let oods_t = felt(cr + 1, oods_end)?;
    let random_coeff = felt(sv + 1, deep_end)?;
    let fri = super::fold::fri_draws_pow(ops, draws, at, column_log, n_layers, n_queries)?;
    if fri.end != ops.len() {
        return Err(LinkError::Ops(fri.end));
    }
    roles.extend(fri.roles.iter().copied());
    let t2 = oods_t * oods_t;
    let inv = (t2 + SecureField::from(BaseField::from(1u32))).inverse();
    let oods = stwo::core::circle::CirclePoint {
        x: (SecureField::from(BaseField::from(1u32)) - t2) * inv,
        y: (oods_t + oods_t) * inv,
    };
    let sampled = match &ops[sv] { TOp::Mix(w) => w.clone(), _ => unreachable!() };
    Ok(Tail { composition_coeff, oods_t, oods, sampled, random_coeff, fri, first_draw: di(ir + 1), roles, nonces })
}

/// Stage 6c: every sample point of the inner proof is the OODS point plus a SHIFT that depends only on the AIR's
/// masks and column sizes (stwo's mask_points: oods + offset * the column domain's step), never on the transcript.
/// The shifts are the recursion's public shape; the OODS point and the values come from the proven tail.
pub type Shifts = Vec<Vec<Vec<stwo::core::circle::CirclePoint<SecureField>>>>;

pub fn shifts(inp: &super::deep_ref::DeepInputs) -> Option<Shifts> {
    let oods = inp.samples.last()?.first()?.first()?.point;
    Some(inp.samples.iter().map(|t| t.iter().map(|c| c.iter().map(|s| s.point - oods).collect()).collect()).collect())
}

#[derive(Debug, PartialEq, Eq)]
pub enum DeepError {
    /// the proven sampled values are not one canonical value per shift
    Values,
    /// the shape's samples have no DEEP order
    Terms,
}

/// The DEEP statement the proven tail DETERMINES: samples = (tail.oods + shift, the tail's sampled value) in stwo's
/// flatten_cols order, r = the tail's DEEP coefficient, queries = the tail's. Its rows are zeros of the shape's width:
/// the opened cells are the trace's (Statements), and only their number is public.
/// INVARIANT: nothing in the batches comes from a bundle; a prover who picks z, cz, A or B picks the quotient, which is
/// the whole soundness of DEEP.
fn tail_deep(tail: &Tail, inner: &InnerShape, answers: Vec<SecureField>) -> Result<super::fold::DeepStatement, DeepError> {
    use stwo::core::pcs::TreeVec;
    use stwo::core::pcs::quotients::PointSample;
    let n: usize = inner.shifts.iter().flatten().map(|c| c.len()).sum();
    if tail.sampled.len() != 4 * n || tail.sampled.iter().any(|&w| w >= P) {
        return Err(DeepError::Values);
    }
    let mut vals = tail.sampled.chunks(4).map(|w| {
        SecureField::from_m31_array(std::array::from_fn(|k| BaseField::from_u32_unchecked(w[k])))
    });
    let samples = TreeVec::new(inner.shifts.iter().map(|t| t.iter().map(|c| c.iter().map(|s| PointSample {
        point: tail.oods + *s,
        value: vals.next().unwrap(),
    }).collect()).collect()).collect());
    let n_cols = inner.column_log_sizes.iter().map(|t| t.len()).sum();
    super::fold::deep_statement(&super::deep_ref::DeepInputs {
        lifting_log: inner.lifting_log,
        positions: tail.fri.queries.clone(),
        rows: vec![vec![BaseField::from_u32_unchecked(0); n_cols]; tail.fri.queries.len()],
        column_log_sizes: inner.column_log_sizes.clone(),
        samples,
        random_coeff: tail.random_coeff,
        stwo: answers,
        trees: vec![],
    }).ok_or(DeepError::Terms)
}

/// Blake2sMerkleChannel over the recording channel: the same roots, mixed as 8 words.
#[derive(Default)]
pub struct RecMerkleChannel;
impl MerkleChannel for RecMerkleChannel {
    type C = RecChannel;
    type H = Blake2sMerkleHasher;
    fn mix_root(channel: &mut RecChannel, root: Blake2sHash) {
        channel.mix(words(&root).to_vec());
    }
}

/// #247 stage 6f: the outer statement's transcript begins with the inner statement's entry (chain::entry_ops). Err(the
/// first op that differs): another inner statement, another config, or an entry with an op added or dropped. Without
/// this the outer proof proves SOME verification, not the verification of the statement the L1 is settling.
pub fn entry_link(outer_ops: &[TOp], entry: &[TOp]) -> Result<(), super::fold::LinkError> {
    match entry.iter().zip(outer_ops).position(|(a, b)| a != b) {
        Some(i) => Err(super::fold::LinkError::Ops(i)),
        None if outer_ops.len() < entry.len() => Err(super::fold::LinkError::Ops(outer_ops.len())),
        None => Ok(()),
    }
}

// ---------------------------------------------------------------------------------------------------------------
// STAGE 7e (#247): ONE entry point for the folded verification. The one stark has three parts, and the verifier builds
// every public statement they are checked against (statements):
//   the transcript's ops and draws, starting with A's statement entry (entry_link)  --verifier_tail_with--> the constants
//   chain: the transcript, the roles its draws have, and A's Merkle paths at the tail's queries, roots linked
//   DEEP: the tail's point, sampled values, coefficient and queries; its answers are the fold's first-layer values
//   fold: the tail's alphas, queries and last constant, over the bundle's opened values; its layer trees are climbed too
// The opened leaves are in none of them: they are the trace's, tied to the DEEP cells by the leaf bridge.
// Everything not a proof is a pure function of the transcript, the opened FRI values and the INNER SHAPE (the inner
// AIR's tree heights, column sizes, sample shifts and where its commitments are mixed), which no inner proof moves.

/// The inner proof's shape: fixed by the inner AIR and config, the same for every inner proof of it.
#[derive(Clone, Debug)]
pub struct InnerShape {
    pub lifting_log: u32,
    pub heights: Vec<u32>,
    pub column_log_sizes: stwo::core::pcs::TreeVec<Vec<u32>>,
    pub shifts: Shifts,
    /// the transcript ops that mix each tree's root (chain::Statement::root_ops of an honest outer statement)
    pub root_ops: Vec<usize>,
    /// (composition, OODS) proof-of-work bits when the inner proof grinds before those draws (a VM settle proof:
    /// grind::COMPOSITION_POW_BITS, grind::OODS_POW_BITS), None when it does not. L1's OWN input like every field here.
    // INVARIANT: the verifier reads the tail the SHAPE names (verifier_tail_with in statements), never whichever parse
    // succeeds: a fold that could pick the grind-free reading would verify a VM proof with its grinds dropped.
    pub grinds: Option<(u32, u32)>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum FoldedError {
    Chain(String),
    Entry(super::fold::LinkError),
    Tail(super::fold::LinkError),
    Pow,
    /// the roots are not linked at the shape's commitment mixes
    Roots,
    Deep(DeepError),
    Fri(super::fold::LinkError),
    /// the bundle proves a statement whose digest is not the one L1 asked about
    Digest,
}

/// #247 stage 8b, the private leaf bridge's wiring: one entry per opened leaf word, (chain row, message word 0..16,
/// DEEP query, DEEP column). DEEP column off_t + j of query i is tree t's leaf word
/// slot[j] at query i. Depends on the shapes only, so it becomes preprocessed columns. INVARIANT: every DEEP cell has
/// exactly one source word and every leaf word exactly one DEEP cell (bridge_check measures it), so neither side can
/// carry a value the other does not read.
pub fn bridge_map(st: &super::chain::Statement, inner: &InnerShape) -> Option<Vec<(usize, usize, usize, usize)>> {
    let first = super::chain::leaf_rows(st)?;
    let mut out = vec![];
    let mut off = 0usize;
    if st.opens.len() < inner.column_log_sizes.len() {
        return None;
    }
    for (t, (o, logs)) in st.opens.iter().zip(inner.column_log_sizes.iter()).enumerate() {
        let slot = super::merkle_ref::leaf_slot(logs);
        for (i, _) in o.queries.iter().enumerate() {
            for (j, &s) in slot.iter().enumerate() {
                out.push((first[t][i] + s / 16, s % 16, i, off + j));
            }
        }
        off += slot.len();
    }
    Some(out)
}

/// #247 stage 11: the bundle with the chain proof, the DEEP proof, the leaf bridge AND the FRI fold as ONE stark
/// (chain::prove_shared). It carries the transcript's ops and draws, the FRI layers' opened values and the stark; the
/// three statements are built from those by the verifier (statements).
pub struct MergedFolded {
    pub entry: Vec<TOp>,
    pub ops: Vec<TOp>,
    pub draws: Vec<[u32; 8]>,
    pub fin: [u32; 8],
    /// per query, per FRI layer, the opened subset (fold::FoldStatement::opened)
    pub opened: Vec<Vec<Vec<SecureField>>>,
    pub merged_proof: super::chain::MergedProof,
}

/// A chain statement with the FRI layer trees' openings after the PCS trees' (fold::fri_opens), each linked to the op
/// that mixed its layer's root.
// INVARIANT: the verifier appends these itself, so no bundle can leave a layer's tree out or open it at another leaf.
pub fn with_fri_opens(
    mut st: super::chain::Statement, fold: &super::fold::FoldStatement, fri_roots: &[usize], config: stwo::core::pcs::PcsConfig,
) -> Option<super::chain::Statement> {
    st.opens.extend(super::fold::fri_opens(fold, config.fri_config)?);
    st.root_ops.extend(fri_roots);
    Some(st)
}

/// Prove one inner verification as a bundle: `trees` are the inner proof's PCS trees (rooted at inner.root_ops) and
/// `fri_trees` its FRI layer trees (fri_ref::fri_trees), rooted at `fri_roots` (the tail's FriDraws::root_ops).
#[cfg(feature = "prover")]
#[allow(clippy::too_many_arguments)]
pub fn prove_folded(
    entry: Vec<TOp>, ops: &[TOp], roles: &[Role], trees: &[super::chain::PathTree], fri_trees: &[super::chain::PathTree], fri_roots: &[usize],
    deep: &super::fold::DeepStatement, fold: super::fold::FoldStatement, inner: &InnerShape, config: stwo::core::pcs::PcsConfig,
    tamper: super::fold::Tamper,
) -> Result<MergedFolded, String> {
    let all = [trees, fri_trees].concat();
    let roots = [&inner.root_ops[..], fri_roots].concat();
    let (st, merged_proof) = super::chain::prove_shared(ops, roles, &all, &roots, deep, &fold, inner, config, tamper)?;
    Ok(MergedFolded { entry, ops: st.ops, draws: st.draws, fin: st.fin, opened: fold.opened, merged_proof })
}

/// Verify the merged bundle: build the statements from its transcript (statements), then check the one stark.
// #247 statement digest: `expected` is L1's, computed from the settlement it was asked to accept, never the bundle's.
// INVARIANT: the check runs BEFORE any proof; a bundle that verifies perfectly for another statement is still refused.
pub fn verify_folded_merged(b: MergedFolded, inner: &InnerShape, expected: &[u8; 32], config: stwo::core::pcs::PcsConfig) -> Result<(), FoldedError> {
    if statement_digest(&entry_digest(&b.entry), inner) != *expected {
        return Err(FoldedError::Digest);
    }
    let s = statements(b.ops, b.draws, b.fin, b.opened, &b.entry, inner, config)?;
    super::chain::verify_shared(&s.chain, &s.deep, &s.fold, inner, b.merged_proof, config).map_err(|e| FoldedError::Chain(format!("{e:?}")))
}

/// #247 the statement digest: the 32 bytes L1 compares against the settlement it is asked to accept. It binds the
/// inner statement through the transcript digest entry_ops returns AFTER the config and the statement are mixed (so
/// the config is bound too), and every field of the inner shape, each length-prefixed in a fixed order. A bundle
/// proving another statement, or the same statement against another shape, carries another digest.
// INVARIANT: canonical bytes only — u32/u64 little-endian, every list length-prefixed, the fields in the order below,
// no serde (an encoder's map order or a default it adds is a second digest for one statement on another build).
pub const STATEMENT_DIGEST_TAG: &[u8] = b"nado-fold-statement-v2";

/// The channel digest after the entry ops, replayed on a fresh Blake2sChannel exactly as stwo ran them (a Pow check
/// leaves the digest untouched; stwo mixes its nonce with a separate mix). Equals entry_ops(st, config).1.
pub fn entry_digest(entry: &[TOp]) -> [u32; 8] {
    let mut ch = Blake2sChannel::default();
    for op in entry {
        match op {
            TOp::Mix(w) => ch.mix_u32s(w),
            TOp::Draw => { ch.draw_u32s(); }
            TOp::Pow(..) => {}
        }
    }
    words(&ch.digest())
}

pub fn statement_digest(entry_digest: &[u32; 8], inner: &InnerShape) -> [u8; 32] {
    use blake2::{Blake2s256, Digest};
    let mut h = Blake2s256::new();
    let n = |h: &mut Blake2s256, v: usize| h.update((v as u64).to_le_bytes());
    let w = |h: &mut Blake2s256, v: u32| h.update(v.to_le_bytes());
    n(&mut h, STATEMENT_DIGEST_TAG.len());
    h.update(STATEMENT_DIGEST_TAG);
    entry_digest.iter().for_each(|&x| w(&mut h, x));
    w(&mut h, inner.lifting_log);
    n(&mut h, inner.heights.len());
    inner.heights.iter().for_each(|&x| w(&mut h, x));
    n(&mut h, inner.column_log_sizes.len());
    for t in inner.column_log_sizes.iter() {
        n(&mut h, t.len());
        t.iter().for_each(|&x| w(&mut h, x));
    }
    n(&mut h, inner.shifts.len());
    for t in &inner.shifts {
        n(&mut h, t.len());
        for c in t {
            n(&mut h, c.len());
            for p in c {
                p.x.to_m31_array().iter().chain(p.y.to_m31_array().iter()).for_each(|m| w(&mut h, m.0));
            }
        }
    }
    n(&mut h, inner.root_ops.len());
    inner.root_ops.iter().for_each(|&x| n(&mut h, x));
    // #247: whether the inner proof grinds, and at what bits — the same statement read with its grinds dropped is
    // another statement. 0 = none; 1 then (composition bits, OODS bits).
    match inner.grinds {
        None => n(&mut h, 0),
        Some((c, o)) => { n(&mut h, 1); w(&mut h, c); w(&mut h, o); }
    }
    h.finalize().into()
}

/// The roles of the draws before the tail. stwo's verifier draws nothing but field elements there (draw_secure_felt(s):
/// rejected attempts, then an accepted one, per base_felts call), so a draw's role is fixed by its value, and a run of
/// draws between two other ops must END accepted: a group ending in a rejected draw is not one stwo's verifier makes.
pub fn prefix_roles(ops: &[TOp], draws: &[[u32; 8]], upto: usize) -> Result<Vec<Role>, super::fold::LinkError> {
    use super::fold::LinkError;
    let mut roles = Vec::with_capacity(upto);
    for (i, op) in ops.iter().enumerate() {
        if roles.len() == upto {
            break;
        }
        if *op != TOp::Draw {
            continue;
        }
        let d = draws.get(roles.len()).ok_or(LinkError::Ops(i))?;
        let ok = super::chain::accepted(d);
        let last_of_group = ops.get(i + 1) != Some(&TOp::Draw) || roles.len() + 1 == upto;
        if last_of_group && !ok {
            return Err(LinkError::Skipped(i));
        }
        roles.push(if ok { Role::Felt } else { Role::Retry });
    }
    if roles.len() != upto {
        return Err(LinkError::Ops(ops.len()));
    }
    Ok(roles)
}

/// #247: what the statements of a folded verification are built from. Every public part of the three is a function of
/// the transcript (its ops and draws), the shape, and the FRI layers' opened values.
// INVARIANT: nothing else is the prover's to say. A role, a root, a query, a batch, an answer or an opened leaf that a
// bundle could carry is one the verifier would have to compare, and the comparison is what gets forgotten.
struct Statements {
    chain: super::chain::Statement,
    deep: super::fold::DeepStatement,
    fold: super::fold::FoldStatement,
}

/// Build the three statements the shared stark proves. The openings carry the tail's positions and ZERO leaves of the
/// shape's widths: a leaf's words are the trace's alone (the bridge ties the word Blake hashes to the cell DEEP reads),
/// and neither the transcript of the shared stark nor its public sum reads them (chain::merged_channel, public_sum_with).
fn statements(
    ops: Vec<TOp>, draws: Vec<[u32; 8]>, fin: [u32; 8], opened: Vec<Vec<Vec<SecureField>>>, entry: &[TOp], inner: &InnerShape,
    config: stwo::core::pcs::PcsConfig,
) -> Result<Statements, FoldedError> {
    use super::fold::{FoldStatement, LinkError, fri_layers};
    entry_link(&ops, entry).map_err(FoldedError::Entry)?;
    let n_layers = fri_layers(&config.fri_config, inner.lifting_log);
    // #247: the tail the shape names (InnerShape::grinds), the VM proof's grinds included.
    let tail = verifier_tail_with(&ops, &draws, inner.lifting_log, n_layers, config.fri_config.n_queries, inner.grinds)
        .map_err(FoldedError::Tail)?;
    if tail.fri.pow_bits != Some(config.pow_bits) {
        return Err(FoldedError::Pow);
    }
    // #247 draw-rejection: EVERY draw's role is the verifier's, derived from the public draws.
    // INVARIANT: the prefix too; deriving only the tail's would leave an accepted interaction-element draw open to being
    // proven as a Retry, and a later one taken as the LogUp challenge.
    let mut roles = prefix_roles(&ops, &draws, tail.first_draw).map_err(FoldedError::Tail)?;
    roles.extend(&tail.roles);
    // INVARIANT: the roots are PRIVATE and linked exactly at the shape's commitment mixes, the layers' at the tail's; a
    // path root linked to some other 8-word mix would leave the real commitment unbound to the opened leaves
    if inner.root_ops.len() != inner.heights.len() || inner.column_log_sizes.len() != inner.heights.len() || inner.heights.is_empty() {
        return Err(FoldedError::Roots);
    }
    let queries = &tail.fri.queries;
    let fold = FoldStatement { column_log: inner.lifting_log, alphas: tail.fri.alphas.clone(), queries: queries.clone(), opened, last: tail.fri.last };
    // The DEEP answers ARE the fold's first-layer values: per query, the opened layer-0 value at the query's slot in its
    // subset (q mod 2^step0).
    // INVARIANT: the same query order on both sides (stwo's), and the slot taken from the query's low bits exactly as
    // the DEEP W rows key their TV entry (query, layer 0, level 0, q mod 2^(NJ+1)).
    let step0 = fold.shape(config.fri_config).ok_or(FoldedError::Fri(LinkError::Queries))?.steps[0];
    let answers = queries.iter().zip(&fold.opened)
        .map(|(&q, layers)| layers.first().and_then(|l| l.get(q & ((1 << step0) - 1))).copied())
        .collect::<Option<Vec<_>>>().filter(|a| a.len() == queries.len()).ok_or(FoldedError::Fri(LinkError::Queries))?;
    let deep = tail_deep(&tail, inner, answers).map_err(FoldedError::Deep)?;
    let opens = inner.heights.iter().zip(inner.column_log_sizes.iter()).enumerate().map(|(t, (&height, logs))| {
        // tree 0 (preprocessed) is opened at stwo's preprocessed positions, the others at the queries
        let pos = if t == 0 {
            stwo::core::pcs::utils::prepare_preprocessed_query_positions(queries, inner.lifting_log, height)
        } else {
            queries.clone()
        };
        let queries = pos.into_iter().map(|p| (p as u32, vec![0; logs.len()])).collect();
        super::chain::Opening { root: [0; 8], height, queries }
    }).collect();
    let chain = super::chain::Statement { ops, draws, roles, fin, opens, root_ops: inner.root_ops.clone() };
    let chain = with_fri_opens(chain, &fold, &tail.fri.root_ops, config).ok_or(FoldedError::Fri(LinkError::Queries))?;
    Ok(Statements { chain, deep, fold })
}
