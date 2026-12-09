//! The circuit's wiring: which compressions exist, what each one reads and who reads what it writes.
//!
//! A Layout is STATEMENT-INDEPENDENT (it decides the preprocessed columns, so one pinned commitment serves every
//! proof of its size). Values that depend on the statement enter as PUBLIC limbs: the trace consumes them from the
//! LogUp relation and the verifier puts them back in, computed from the statement by `pub_value`.
//!
//! Every value crosses between compressions as a 16-bit limb at an address: output limb k of compression c is
//! address `c * 16 + k`, a public limb is `PUB_BASE + index`, a WOTS+ digit is `dig_addr(signature, layer, chain)`.
//! A producer adds -m / (z - (addr, value)) for its m readers and each reader +1 / (z - (addr, value)), so the sum
//! over the trace and the public side is zero only when every read value is the value written at its address.

use crate::*;
use std::collections::HashMap;

pub const PUB_BASE: u32 = 1 << 27;
pub const DIG_BASE: u32 = 1 << 26;
pub fn dig_addr(s: u32, l: u32, i: u32) -> u32 {
    DIG_BASE + (s * D as u32 + l) * 64 + i
}
/// Rows per compression: 4 rows holding the input state, then one per round.
pub const ROWS: usize = 68;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Kind {
    /// WOTS+ chain `i` of layer `l`, hash address `p`
    Chain { l: u32, i: u32, p: u32 },
    /// block `b` of T_len over layer `l`'s chain ends
    TLen { l: u32, b: u32 },
    /// XMSS auth level `k` of layer `l`
    Xmss { l: u32, k: u32 },
    ForsLeaf { i: u32 },
    ForsNode { i: u32, j: u32 },
    /// block `b` of T_k over the FORS roots
    TFors { b: u32 },
    /// a standalone compression (the SHA-256 tests): everything public
    Free { c: u32 },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum PubKey {
    /// limb k of signature s's PK.seed midstate
    Mid { s: u32, k: u32 },
    /// limb `limb` of compression `c`'s ADRSc
    Adrs { c: u32, limb: u32 },
    /// the Merkle direction bit of H-compression `c`
    HBit { c: u32 },
    /// limb k of signature s's PK.root (read by the verifier)
    Root { s: u32, k: u32 },
    /// standalone compressions: input state, block, output (read by the verifier)
    In { c: u32, limb: u32 },
    Msg { c: u32, limb: u32 },
    Out { c: u32, limb: u32 },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Role {
    /// W = c ? S : A (the chain input: the signature value at and before the digit, the previous output after)
    Chain,
    /// W = S (a FORS secret value)
    Leaf,
    /// W = c ? S : A, and Right is W = c ? A : S (H's two children, c the direction bit)
    Left,
    Right,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Src {
    Const(u32),
    Pub(u32),
    Link { c: u32, k: u32 },
    Node { role: Role, j: u32 },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CBit {
    None,
    /// chain position p of (l, i): c = (p <= digit), checked against the digit in the circuit
    Digit { s: u32, l: u32, i: u32, p: u32 },
    /// a public bit (the H direction)
    Pub(u32),
}

#[derive(Clone, Debug)]
pub struct Comp {
    pub kind: Kind,
    /// which signature of the proof this compression verifies
    pub sig: u32,
    pub state: [Src; 16],
    pub msg: [Src; 32],
    /// the compression whose output limbs 0..7 a Node limb reads as A (None: A is not read)
    pub a_src: Option<u32>,
    pub cbit: CBit,
}

#[derive(Clone, Debug)]
pub struct DigitRow {
    pub s: u32,
    pub l: u32,
    /// the compression whose output limbs 0..7 are this layer's WOTS+ message
    pub root: u32,
}

#[derive(Clone, Debug, Default)]
pub struct Layout {
    pub comps: Vec<Comp>,
    pub digits: Vec<DigitRow>,
    /// public limbs in address order, with the verifier's multiplicity: -n for a value the trace reads n times,
    /// +1 for a value the trace writes and the verifier reads
    pub pubs: Vec<(PubKey, i64)>,
    /// the address of each public limb: PUB_BASE + index for a limb the verifier supplies, the producer's output
    /// address for a limb it reads
    pub pub_addr: Vec<u32>,
    pub pub_index: HashMap<PubKey, u32>,
    /// readers of each output limb (the producer's multiplicity)
    pub out_mult: Vec<[u32; 16]>,
    /// the signature the builder is laying out
    cur: u32,
}

impl Layout {
    fn pub_src(&mut self, key: PubKey) -> Src {
        let n = self.pubs.len() as u32;
        let idx = *self.pub_index.entry(key).or_insert(n);
        if idx == n {
            self.pubs.push((key, 0));
            self.pub_addr.push(PUB_BASE + n);
        }
        self.pubs[idx as usize].1 -= 1;
        Src::Pub(idx)
    }
    fn read(&mut self, c: u32, k: u32) -> Src {
        self.out_mult[c as usize][k as usize] += 1;
        Src::Link { c, k }
    }
    /// the verifier reads output limb k of compression c as public `key`
    pub fn pub_read(&mut self, key: PubKey, c: u32, k: u32) {
        let n = self.pubs.len() as u32;
        assert!(!self.pub_index.contains_key(&key));
        self.pub_index.insert(key, n);
        self.pubs.push((key, 1));
        self.pub_addr.push(c * 16 + k);
        self.out_mult[c as usize][k as usize] += 1;
    }
    fn push(&mut self, comp: Comp) -> u32 {
        self.comps.push(comp);
        self.out_mult.push([0; 16]);
        (self.comps.len() - 1) as u32
    }
    fn mid_state(&mut self) -> [Src; 16] {
        let s = self.cur;
        std::array::from_fn(|k| self.pub_src(PubKey::Mid { s, k: k as u32 }))
    }
    fn adrs(&mut self, c: u32) -> [Src; 11] {
        std::array::from_fn(|limb| self.pub_src(PubKey::Adrs { c, limb: limb as u32 }))
    }
    /// SHA-256 padding of a message of `bytes` bytes after the 64-byte PK.seed block, as limbs from `from`.
    fn pad(msg_limbs: usize, bytes: usize) -> Vec<Src> {
        let total = (bytes + 9).div_ceil(64) * 32;
        let mut v = vec![Src::Const(0); total - msg_limbs];
        v[0] = Src::Const(0x8000);
        let bits = ((64 + bytes) * 8) as u64;
        let n = v.len();
        for q in 0..4 {
            v[n - 4 + q] = Src::Const(((bits >> (48 - 16 * q)) & 0xffff) as u32);
        }
        v
    }
    /// F or H: one block after the midstate, ADRSc then 1 or 2 nodes.
    fn fh(&mut self, kind: Kind, roles: &[Role], a_src: Option<u32>, cbit_pub: bool) -> u32 {
        let c = self.comps.len() as u32;
        let state = self.mid_state();
        let mut msg: Vec<Src> = self.adrs(c).to_vec();
        for r in roles {
            msg.extend((0..8).map(|j| Src::Node { role: *r, j }));
        }
        let bytes = 22 + 16 * roles.len();
        msg.extend(Self::pad(msg.len(), bytes));
        assert_eq!(msg.len(), 32);
        if let Some(a) = a_src {
            // each Node limb that reads A reads output limb j of a_src: Left and Right both read it (two readers)
            for r in roles {
                if *r != Role::Leaf {
                    for j in 0..8 {
                        self.out_mult[a as usize][j] += 1;
                    }
                }
            }
        }
        let cbit = match kind {
            Kind::Chain { l, i, p } => CBit::Digit { s: self.cur, l, i, p },
            _ if cbit_pub => match self.pub_src(PubKey::HBit { c }) {
                Src::Pub(x) => CBit::Pub(x),
                _ => unreachable!(),
            },
            _ => CBit::None,
        };
        let sig = self.cur;
        self.push(Comp { kind, sig, state, msg: msg.try_into().unwrap(), a_src, cbit })
    }
    /// T_l: ADRSc then the nodes (each the output limbs 0..7 of a compression), as many blocks as it takes.
    fn t(&mut self, kind: impl Fn(u32) -> Kind, nodes: &[u32]) -> u32 {
        let c0 = self.comps.len() as u32;
        let mut stream: Vec<Src> = self.adrs(c0).to_vec();
        for n in nodes {
            for j in 0..8 {
                let s = self.read(*n, j);
                stream.push(s);
            }
        }
        let bytes = 22 + 16 * nodes.len();
        stream.extend(Self::pad(stream.len(), bytes));
        let mut prev: Option<u32> = None;
        for (b, block) in stream.chunks(32).enumerate() {
            let state: [Src; 16] = match prev {
                None => self.mid_state(),
                Some(p) => std::array::from_fn(|k| self.read(p, k as u32)),
            };
            let c = self.push(Comp {
                kind: kind(b as u32),
                sig: self.cur,
                state,
                msg: block.to_vec().try_into().unwrap(),
                a_src: None,
                cbit: CBit::None,
            });
            prev = Some(c);
        }
        prev.unwrap()
    }

    /// The whole of slh_verify_internal for SLH-DSA-SHA2-128f, once per signature (each with its own statement).
    pub fn slh(sigs: usize) -> Layout {
        let mut lay = Layout::default();
        for s in 0..sigs as u32 {
            lay.cur = s;
            // FORS (Algorithm 17)
            let mut roots = vec![];
            for i in 0..K as u32 {
                let mut cur = lay.fh(Kind::ForsLeaf { i }, &[Role::Leaf], None, false);
                for j in 0..A as u32 {
                    cur = lay.fh(Kind::ForsNode { i, j }, &[Role::Left, Role::Right], Some(cur), true);
                }
                roots.push(cur);
            }
            let mut node = lay.t(|b| Kind::TFors { b }, &roots);
            // the hypertree (Algorithms 8, 11, 13)
            for l in 0..D as u32 {
                lay.digits.push(DigitRow { s, l, root: node });
                for j in 0..8 {
                    lay.out_mult[node as usize][j] += 1;
                }
                let mut ends = vec![];
                for i in 0..LEN as u32 {
                    let mut prev: Option<u32> = None;
                    for p in 0..(W - 1) as u32 {
                        prev = Some(lay.fh(Kind::Chain { l, i, p }, &[Role::Chain], prev, false));
                    }
                    ends.push(prev.unwrap());
                }
                let mut cur = lay.t(|b| Kind::TLen { l, b }, &ends);
                for k in 0..HP as u32 {
                    cur = lay.fh(Kind::Xmss { l, k }, &[Role::Left, Role::Right], Some(cur), true);
                }
                node = cur;
            }
            for k in 0..8 {
                lay.pub_read(PubKey::Root { s, k }, node, k);
            }
        }
        lay
    }

    /// `n` standalone compressions with public inputs and outputs (the SHA-256 component's own tests).
    pub fn free(n: usize) -> Layout {
        let mut lay = Layout::default();
        for c in 0..n as u32 {
            let state = std::array::from_fn(|k| lay.pub_src(PubKey::In { c, limb: k as u32 }));
            let msg = std::array::from_fn(|k| lay.pub_src(PubKey::Msg { c, limb: k as u32 }));
            lay.push(Comp { kind: Kind::Free { c }, sig: 0, state, msg, a_src: None, cbit: CBit::None });
            for k in 0..16 {
                lay.pub_read(PubKey::Out { c, limb: k }, c, k);
            }
        }
        lay
    }

    pub fn n_rows(&self) -> usize {
        self.comps.len() * ROWS
    }
    pub fn log_rows(&self) -> u32 {
        (self.n_rows().next_power_of_two().ilog2()).max(4)
    }
    pub fn log_digit_rows(&self) -> u32 {
        (self.digits.len().next_power_of_two().ilog2()).max(4)
    }
}

/// Values of public limbs.
pub trait PubValues {
    fn value(&self, lay: &Layout, key: &PubKey) -> u32;
}

/// The ADRSc of compression `c` under statement `st` (FIPS 205 Algorithms 8, 11, 13, 17 and section 11.2).
pub fn adrs_of(kind: Kind, st: &Statement) -> [u8; 22] {
    match kind {
        Kind::Chain { l, i, p } => {
            adrsc(l, st.tree(l as usize), WOTS_HASH, st.leaf(l as usize), i, p)
        }
        Kind::TLen { l, .. } => adrsc(l, st.tree(l as usize), WOTS_PK, st.leaf(l as usize), 0, 0),
        Kind::Xmss { l, k } => adrsc(l, st.tree(l as usize), TREE, 0, k + 1, st.leaf(l as usize) >> (k + 1)),
        Kind::ForsLeaf { i } => {
            let x = st.fors_indices()[i as usize];
            adrsc(0, st.tree(0), FORS_TREE, st.idx_leaf(), 0, i * (1 << A) + x)
        }
        Kind::ForsNode { i, j } => {
            let x = st.fors_indices()[i as usize];
            adrsc(0, st.tree(0), FORS_TREE, st.idx_leaf(), j + 1, (i * (1 << A) + x) >> (j + 1))
        }
        Kind::TFors { .. } => adrsc(0, st.tree(0), FORS_ROOTS, st.idx_leaf(), 0, 0),
        Kind::Free { .. } => [0; 22],
    }
}

/// The direction bit of an H compression: 1 when the node it carries is the RIGHT child.
pub fn hbit_of(kind: Kind, st: &Statement) -> u32 {
    match kind {
        Kind::ForsNode { i, j } => (st.fors_indices()[i as usize] >> j) & 1,
        Kind::Xmss { l, k } => (st.leaf(l as usize) >> k) & 1,
        _ => 0,
    }
}

impl PubValues for Vec<Statement> {
    fn value(&self, lay: &Layout, key: &PubKey) -> u32 {
        match *key {
            PubKey::Mid { s, k } => limbs_of(&self[s as usize].midstate())[k as usize],
            PubKey::Adrs { c, limb } => {
                let a = adrs_of(lay.comps[c as usize].kind, &self[lay.comps[c as usize].sig as usize]);
                u16::from_be_bytes([a[2 * limb as usize], a[2 * limb as usize + 1]]) as u32
            }
            PubKey::HBit { c } => hbit_of(lay.comps[c as usize].kind, &self[lay.comps[c as usize].sig as usize]),
            PubKey::Root { s, k } => self[s as usize].root_limbs()[k as usize],
            _ => panic!("not an SLH-DSA public limb: {key:?}"),
        }
    }
}

/// Inputs and outputs of standalone compressions (`Layout::free`).
pub struct FreeValues(pub Vec<([u32; 8], [u32; 16], [u32; 8])>);
impl PubValues for FreeValues {
    fn value(&self, _: &Layout, key: &PubKey) -> u32 {
        match *key {
            PubKey::In { c, limb } => limbs_of(&self.0[c as usize].0)[limb as usize],
            PubKey::Msg { c, limb } => limbs_of(&self.0[c as usize].1)[limb as usize],
            PubKey::Out { c, limb } => limbs_of(&self.0[c as usize].2)[limb as usize],
            _ => panic!("not a standalone public limb: {key:?}"),
        }
    }
}

/// One compression as the trace carries it.
#[derive(Clone, Debug, Default)]
pub struct CompW {
    pub state: [u32; 8],
    pub block: [u32; 16],
    pub out: [u32; 8],
    /// what readers of the output read: `out`, except a WOTS+ chain's last position when the digit is 15 (the chain
    /// has no step, its end is the signature value: words 0..3 are then that value)
    pub read: [u32; 8],
    /// per message limb: the A and S values a Node limb chose between (zero elsewhere)
    pub a: [u32; 32],
    pub s: [u32; 32],
    pub c: u32,
    pub digit: u32,
}

#[derive(Clone, Debug, Default)]
pub struct Witness {
    pub comps: Vec<CompW>,
    pub digits: Vec<[u32; 8]>,
}

/// Evaluate the layout: every compression in order, as the prover fills the trace and as slh_verify would compute
/// it. Returns the witness and the value of every limb the verifier reads (PK.root's eight for SLH).
pub fn evaluate(lay: &Layout, pv: &dyn PubValues, sigs: &[&[u8]]) -> (Witness, HashMap<PubKey, u32>) {
    let pubval: Vec<u32> = lay.pubs.iter().map(|(k, _)| pv.value(lay, k)).collect();
    let mut w = Witness::default();
    let mut digits: HashMap<(u32, u32), [u32; LEN]> = HashMap::new();
    let sig16 = |which: u32, off: usize, j: usize| -> u32 {
        let s = sigs[which as usize];
        u16::from_be_bytes([s[off + 2 * j], s[off + 2 * j + 1]]) as u32
    };
    let mut di = 0;
    for comp in lay.comps.iter() {
        // a layer's digits are known once its message (the node below) is computed
        while di < lay.digits.len() && (lay.digits[di].root as usize) < w.comps.len() {
            let r = &w.comps[lay.digits[di].root as usize];
            let node: [u32; 8] = limbs_of(&r.read[..4]).try_into().unwrap();
            digits.insert((lay.digits[di].s, lay.digits[di].l), wots_digits(&node));
            w.digits.push(node);
            di += 1;
        }
        let mut cw = CompW::default();
        let get = |s: &Src, w: &Witness| -> Option<u32> {
            match *s {
                Src::Const(v) => Some(v),
                Src::Pub(i) => Some(pubval[i as usize]),
                Src::Link { c, k } => Some(limbs_of(&w.comps[c as usize].read)[k as usize]),
                Src::Node { .. } => None,
            }
        };
        let st: Vec<u32> = comp.state.iter().map(|s| get(s, &w).unwrap()).collect();
        for i in 0..8 {
            cw.state[i] = (st[2 * i] << 16) | st[2 * i + 1];
        }
        cw.c = match comp.cbit {
            CBit::None => 0,
            CBit::Pub(i) => pubval[i as usize],
            CBit::Digit { s, l, i, p } => {
                let d = digits[&(s, l)][i as usize];
                cw.digit = d;
                (p <= d) as u32
            }
        };
        let s_off = match comp.kind {
            Kind::Chain { l, i, .. } => Some(sig_offset_wots(l as usize, i as usize)),
            Kind::ForsLeaf { i } => Some(sig_offset_fors_sk(i as usize)),
            Kind::ForsNode { i, j } => Some(sig_offset_fors_auth(i as usize, j as usize)),
            Kind::Xmss { l, k } => Some(sig_offset_xmss_auth(l as usize, k as usize)),
            _ => None,
        };
        let mut m = [0u32; 32];
        for (x, s) in comp.msg.iter().enumerate() {
            m[x] = match *s {
                Src::Node { role, j } => {
                    let a = comp.a_src.map(|c| limbs_of(&w.comps[c as usize].read)[j as usize]).unwrap_or(0);
                    let sv = sig16(comp.sig, s_off.unwrap(), j as usize);
                    cw.a[x] = a;
                    cw.s[x] = sv;
                    match role {
                        Role::Chain | Role::Left => if cw.c == 1 { sv } else { a },
                        Role::Right => if cw.c == 1 { a } else { sv },
                        Role::Leaf => sv,
                    }
                }
                _ => get(s, &w).unwrap(),
            };
        }
        for i in 0..16 {
            cw.block[i] = (m[2 * i] << 16) | m[2 * i + 1];
        }
        cw.out = compress(&cw.state, &cw.block);
        cw.read = cw.out;
        if let Kind::Chain { p, .. } = comp.kind {
            if p as usize == W - 2 && cw.digit as usize == W - 1 {
                for q in 0..4 {
                    cw.read[q] = (sig16(comp.sig, s_off.unwrap(), 2 * q) << 16) | sig16(comp.sig, s_off.unwrap(), 2 * q + 1);
                }
            }
        }
        w.comps.push(cw);
    }
    let mut read = HashMap::new();
    for (i, (key, mult)) in lay.pubs.iter().enumerate() {
        if *mult > 0 {
            let a = lay.pub_addr[i];
            read.insert(*key, limbs_of(&w.comps[(a / 16) as usize].read)[(a % 16) as usize]);
        }
    }
    (w, read)
}

/// slh_verify_internal by the layout: the computed root equals PK.root. The circuit proves exactly this computation.
pub fn verify_by_layout(lay: &Layout, pk: &[u8; PK_BYTES], msg: &[u8], sig: &[u8]) -> bool {
    if sig.len() != SIG_BYTES {
        return false;
    }
    let st = vec![Statement::new(pk, msg, sig[..N].try_into().unwrap())];
    let (_, read) = evaluate(lay, &st, &[sig]);
    (0..8).all(|k| read[&PubKey::Root { s: 0, k }] == st[0].root_limbs()[k as usize])
}
