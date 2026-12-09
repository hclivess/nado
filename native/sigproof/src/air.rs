//! The AIR: the SHA-256 component (68 rows per compression) and the DIGITS component (one row per WOTS+ message).
//!
//! SHA-256, one round per row, every word as 32 bit columns. Row 4 + t of a compression holds round t's new a and e,
//! the message word W_t and the helpers; rows 0..3 hold the input state (a[0..3] = D, C, B, A, the same for e), so
//! round t reads a, b, c, d at offsets -1, -2, -3, -4 and the schedule reads W at -2, -7, -15, -16. Rows 64..67 add
//! the input state (offset -64) to the final one: the compression's output, written to the LogUp relation.
//!
//! EVERY CONSTRAINT HAS DEGREE <= 2 (log blowup 1 is enough). The trick that keeps the round additions at degree 2:
//! their terms (Ch, Maj, the Sigmas) are degree-2 expressions of bit columns, so gating them by a selector would be
//! degree 3. Instead each addition has a FIX column, free on rows where the addition is not a round and constrained
//! to zero on rows where it is (selector * fix = 0). The same for the schedule.
//!
//! Bits are also why the trace is wide (299 columns) and the circuit sound without lookups: an XOR is x + y - 2xy,
//! Ch(e, f, g) = g + e (f - g), Maj = ab + c (a + b - 2 ab) with ab a column, rotations are re-indexing, and every
//! 16-bit packing of 16 boolean columns is range-checked by construction.

use crate::layout::{CBit, Kind, Layout, PubKey, Role, Src, DIG_BASE, PUB_BASE, ROWS};
use crate::*;
use num_traits::{One, Zero};
use stwo::core::fields::m31::BaseField;
use stwo::core::fields::qm31::SecureField;
use stwo::core::fields::FieldExpOps;
use stwo_constraint_framework::preprocessed_columns::PreProcessedColumnId;
use stwo_constraint_framework::{
    EvalAtRow, FrameworkComponent, FrameworkEval, ORIGINAL_TRACE_IDX, Relation, RelationEntry, relation,
};

relation!(Wire, 2);

pub fn m31(x: u32) -> BaseField {
    BaseField::from_u32_unchecked(x % 0x7fff_ffff)
}
pub fn m31i(x: i64) -> BaseField {
    let p = 0x7fff_ffffi64;
    BaseField::from_u32_unchecked(x.rem_euclid(p) as u32)
}

// ------------------------------------------------------------------------------------------------ SHA component

/// LogUp entries of a SHA row, in order: the value each carries.
pub const SHA_ENTRIES: [&str; 14] =
    ["w_hi", "w_lo", "a_hi", "a_lo", "st_a_hi", "st_a_lo", "st_e_hi", "st_e_lo", "out_a_hi", "out_a_lo", "out_e_hi", "out_e_lo", "cbit", "dig"];
/// Preprocessed selectors and constants of a SHA row.
pub const SHA_PREP: [&str; 21] = [
    "is_round", "is_sched", "is_out", "k_hi", "k_lo", "cf_hi", "cf_lo", "cv_hi", "cv_lo", "nd_hi", "nd_lo", "lam_hi", "lam_lo",
    "mu_hi", "mu_lo", "sg_hi", "sg_lo", "same_c", "is_chk", "pos", "noc",
];
pub const DIG_PREP: [&str; 10] = ["active", "root0", "root1", "root2", "root3", "root4", "root5", "root6", "root7", "dbase"];

pub fn pid(name: &str) -> PreProcessedColumnId {
    PreProcessedColumnId { id: format!("sigproof_{name}") }
}
/// Every preprocessed column id, in commitment order: the SHA component's, then DIGITS'.
pub fn preprocessed_ids() -> Vec<PreProcessedColumnId> {
    let mut v: Vec<PreProcessedColumnId> = SHA_PREP.iter().map(|n| pid(n)).collect();
    for e in SHA_ENTRIES {
        v.push(pid(&format!("addr_{e}")));
        v.push(pid(&format!("mult_{e}")));
    }
    v.extend(DIG_PREP.iter().map(|n| pid(&format!("dig_{n}"))));
    v
}
pub fn n_sha_prep() -> usize {
    SHA_PREP.len() + 2 * SHA_ENTRIES.len()
}

/// Columns of a SHA row, in the order `evaluate` reads them.
pub const SHA_COLS: usize = 32 * 8 + 6 + 6 + 4 + 6 + 4 + 4 + 2 + 2 + 1 + 2 + 1 + 1 + 4 + 2;
pub mod col {
    pub const A: usize = 0;
    pub const E: usize = 32;
    pub const W: usize = 64;
    pub const S0X: usize = 96;
    pub const S1X: usize = 128;
    pub const AB: usize = 160;
    pub const G0X: usize = 192;
    pub const G1X: usize = 224;
    pub const CA: usize = 256; // 6
    pub const CE: usize = 262; // 6
    pub const CW: usize = 268; // 4
    pub const FIX: usize = 272; // a_lo a_hi e_lo e_hi w_lo w_hi
    pub const OUT: usize = 278; // out_a_hi out_a_lo out_e_hi out_e_lo
    pub const OC: usize = 282; // 4
    pub const AV: usize = 286; // hi lo
    pub const SV: usize = 288; // hi lo
    pub const C: usize = 290;
    pub const CS: usize = 291; // hi lo
    pub const CC: usize = 293;
    pub const DIG: usize = 294;
    pub const DB: usize = 295; // 4
    pub const EV: usize = 299; // hi lo: the a-side output limbs as readers read them
    pub const END: usize = 301;
}

fn pack<F: Clone + Zero + std::ops::Add<F, Output = F> + std::ops::Mul<BaseField, Output = F>>(bits: &[F], lo: usize) -> F {
    let mut s = F::zero();
    for (i, b) in bits[lo..lo + 16].iter().enumerate() {
        s = s + b.clone() * m31(1 << i);
    }
    s
}

pub struct ShaEval {
    pub log: u32,
    pub rel: Wire,
}

impl FrameworkEval for ShaEval {
    fn log_size(&self) -> u32 {
        self.log
    }
    fn max_constraint_log_degree_bound(&self) -> u32 {
        self.log + 1
    }
    fn evaluate<E: EvalAtRow>(&self, mut e: E) -> E {
        let one = || E::F::one();
        let xor = |x: &E::F, y: &E::F| x.clone() + y.clone() - x.clone() * y.clone() * m31(2);
        let boolean = |e: &mut E, x: &E::F| e.add_constraint(x.clone() * (x.clone() - one()));

        // ---- read the trace
        let am: Vec<[E::F; 6]> = (0..32).map(|_| e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-64, -4, -3, -2, -1, 0])).collect();
        let em: Vec<[E::F; 6]> = (0..32).map(|_| e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-64, -4, -3, -2, -1, 0])).collect();
        let wm: Vec<[E::F; 5]> = (0..32).map(|_| e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-16, -15, -7, -2, 0])).collect();
        let rd = |e: &mut E, n: usize| (0..n).map(|_| e.next_trace_mask()).collect::<Vec<E::F>>();
        let (s0x, s1x, ab, g0x, g1x) = (rd(&mut e, 32), rd(&mut e, 32), rd(&mut e, 32), rd(&mut e, 32), rd(&mut e, 32));
        let (ca, ce, cw) = (rd(&mut e, 6), rd(&mut e, 6), rd(&mut e, 4));
        let fix = rd(&mut e, 6);
        let out = rd(&mut e, 4);
        let oc = rd(&mut e, 4);
        let av = rd(&mut e, 2);
        let sv = rd(&mut e, 2);
        let [c_prev, c] = e.next_interaction_mask(ORIGINAL_TRACE_IDX, [-1, 0]);
        let cs = rd(&mut e, 2);
        let cc = e.next_trace_mask();
        let dig = e.next_trace_mask();
        let db = rd(&mut e, 4);
        let ev = rd(&mut e, 2);

        let p: Vec<E::F> = SHA_PREP.iter().map(|n| e.get_preprocessed_column(pid(n))).collect();
        let (is_round, is_sched, is_out, k_hi, k_lo) = (p[0].clone(), p[1].clone(), p[2].clone(), p[3].clone(), p[4].clone());
        let (cf, cv, nd) = ([p[5].clone(), p[6].clone()], [p[7].clone(), p[8].clone()], [p[9].clone(), p[10].clone()]);
        let (lam, mu, sg) = ([p[11].clone(), p[12].clone()], [p[13].clone(), p[14].clone()], [p[15].clone(), p[16].clone()]);
        let (same_c, is_chk, pos, noc) = (p[17].clone(), p[18].clone(), p[19].clone(), p[20].clone());
        let mut addr = vec![];
        let mut mult = vec![];
        for n in SHA_ENTRIES {
            addr.push(e.get_preprocessed_column(pid(&format!("addr_{n}"))));
            mult.push(e.get_preprocessed_column(pid(&format!("mult_{n}"))));
        }

        // offsets: 0 = -64, 1 = -4 (d / h), 2 = -3 (c / g), 3 = -2 (b / f), 4 = -1 (a / e), 5 = 0 (new)
        let a_at = |o: usize| am.iter().map(|x| x[o].clone()).collect::<Vec<_>>();
        let e_at = |o: usize| em.iter().map(|x| x[o].clone()).collect::<Vec<_>>();
        let w_at = |o: usize| wm.iter().map(|x| x[o].clone()).collect::<Vec<_>>();
        let (a64, a4, a3, a2, a1, a0) = (a_at(0), a_at(1), a_at(2), a_at(3), a_at(4), a_at(5));
        let (e64, e4, e3, e2, e1, e0) = (e_at(0), e_at(1), e_at(2), e_at(3), e_at(4), e_at(5));
        let (w16, w15, w7, w2, w0) = (w_at(0), w_at(1), w_at(2), w_at(3), w_at(4));

        // ---- booleans
        for v in [&a0, &e0, &w0, &s0x, &s1x, &g0x, &g1x, &ca, &ce, &cw, &oc, &db] {
            for x in v.iter() {
                boolean(&mut e, x);
            }
        }
        boolean(&mut e, &c);

        // ---- round helpers (ungated: the prover fills them from the actual neighbours on every row)
        let mut sig0 = vec![];
        let mut sig1 = vec![];
        let mut ch = vec![];
        let mut maj = vec![];
        for i in 0..32 {
            e.add_constraint(s0x[i].clone() - xor(&a1[(i + 2) % 32], &a1[(i + 13) % 32]));
            sig0.push(xor(&s0x[i], &a1[(i + 22) % 32]));
            e.add_constraint(s1x[i].clone() - xor(&e1[(i + 6) % 32], &e1[(i + 11) % 32]));
            sig1.push(xor(&s1x[i], &e1[(i + 25) % 32]));
            ch.push(e3[i].clone() + e1[i].clone() * (e2[i].clone() - e3[i].clone()));
            e.add_constraint(ab[i].clone() - a1[i].clone() * a2[i].clone());
            maj.push(ab[i].clone() + a3[i].clone() * (a1[i].clone() + a2[i].clone() - ab[i].clone() * m31(2)));
        }
        let t16 = m31(1 << 16);
        let carry3 = |v: &[E::F]| v[0].clone() + v[1].clone() * m31(2) + v[2].clone() * m31(4);
        // a' = h + S1 + Ch + K + W + S0 + Maj ; e' = d + h + S1 + Ch + K + W
        let t1 = |lo: usize, k: &E::F| pack(&e4, lo) + pack(&sig1, lo) + pack(&ch, lo) + k.clone() + pack(&w0, lo);
        let t2 = |lo: usize| pack(&sig0, lo) + pack(&maj, lo);
        let (cal, cah) = (carry3(&ca[0..3]), carry3(&ca[3..6]));
        e.add_constraint(t1(0, &k_lo) + t2(0) + fix[0].clone() - pack(&a0, 0) - cal.clone() * t16);
        e.add_constraint(t1(16, &k_hi) + t2(16) + cal + fix[1].clone() - pack(&a0, 16) - cah * t16);
        let (cel, ceh) = (carry3(&ce[0..3]), carry3(&ce[3..6]));
        e.add_constraint(pack(&a4, 0) + t1(0, &k_lo) + fix[2].clone() - pack(&e0, 0) - cel.clone() * t16);
        e.add_constraint(pack(&a4, 16) + t1(16, &k_hi) + cel + fix[3].clone() - pack(&e0, 16) - ceh * t16);
        for f in &fix[0..4] {
            e.add_constraint(is_round.clone() * f.clone());
        }

        // ---- message schedule: W = s1(W-2) + W-7 + s0(W-15) + W-16
        let mut ss0 = vec![];
        let mut ss1 = vec![];
        for i in 0..32 {
            e.add_constraint(g0x[i].clone() - xor(&w15[(i + 7) % 32], &w15[(i + 18) % 32]));
            ss0.push(if i + 3 < 32 { xor(&g0x[i], &w15[i + 3]) } else { g0x[i].clone() });
            e.add_constraint(g1x[i].clone() - xor(&w2[(i + 17) % 32], &w2[(i + 19) % 32]));
            ss1.push(if i + 10 < 32 { xor(&g1x[i], &w2[i + 10]) } else { g1x[i].clone() });
        }
        let cwl = cw[0].clone() + cw[1].clone() * m31(2);
        let cwh = cw[2].clone() + cw[3].clone() * m31(2);
        let ws = |lo: usize| pack(&ss1, lo) + pack(&w7, lo) + pack(&ss0, lo) + pack(&w16, lo);
        e.add_constraint(ws(0) + fix[4].clone() - pack(&w0, 0) - cwl.clone() * t16);
        e.add_constraint(ws(16) + cwl + fix[5].clone() - pack(&w0, 16) - cwh * t16);
        for f in &fix[4..6] {
            e.add_constraint(is_sched.clone() * f.clone());
        }

        // ---- output: state_in (offset -64) + final state
        e.add_constraint(is_out.clone() * (pack(&a0, 0) + pack(&a64, 0) - out[1].clone() - oc[0].clone() * t16));
        e.add_constraint(is_out.clone() * (pack(&a0, 16) + pack(&a64, 16) + oc[0].clone() - out[0].clone() - oc[1].clone() * t16));
        e.add_constraint(is_out.clone() * (pack(&e0, 0) + pack(&e64, 0) - out[3].clone() - oc[2].clone() * t16));
        e.add_constraint(is_out.clone() * (pack(&e0, 16) + pack(&e64, 16) + oc[2].clone() - out[2].clone() - oc[3].clone() * t16));

        // ---- a WOTS+ chain's end: the last position's output, or (digit 15: no step at all) the signature value.
        // On the out rows of a chain's last position c is (digit == 15), checked like a position-15 c below; on every
        // other out row c is zero (noc), so readers read the output.
        for x in 0..2 {
            e.add_constraint((is_out.clone() - c.clone()) * (ev[x].clone() - out[x].clone()));
        }
        e.add_constraint(noc * c.clone());

        // ---- the message word's limbs: constants, and node limbs chosen between A and S by c
        let wl = [pack(&w0, 16), pack(&w0, 0)];
        for x in 0..2 {
            e.add_constraint(cf[x].clone() * (wl[x].clone() - cv[x].clone()));
            e.add_constraint(cs[x].clone() - sg[x].clone() * c.clone());
            e.add_constraint(
                nd[x].clone() * wl[x].clone()
                    - lam[x].clone() * av[x].clone()
                    - mu[x].clone() * sv[x].clone()
                    - cs[x].clone() * (sv[x].clone() - av[x].clone()),
            );
        }
        e.add_constraint(same_c * (c.clone() - c_prev));
        // a chain position p takes S exactly when p <= digit: c (p <= d) and the 4-bit difference d - p or p - d - 1
        e.add_constraint(cc.clone() * (one() - is_chk.clone()));
        e.add_constraint(is_chk.clone() * (c.clone() - cc.clone()));
        let diff = db[0].clone() + db[1].clone() * m31(2) + db[2].clone() * m31(4) + db[3].clone() * m31(8);
        e.add_constraint(
            is_chk.clone() * diff
                - (cc.clone() * (dig.clone() - pos.clone()) + (is_chk - cc) * (pos - dig.clone() - one())),
        );

        // ---- LogUp: one fraction per entry
        let vals = [
            wl[0].clone(),
            wl[1].clone(),
            av[0].clone(),
            av[1].clone(),
            pack(&a0, 16),
            pack(&a0, 0),
            pack(&e0, 16),
            pack(&e0, 0),
            ev[0].clone(),
            ev[1].clone(),
            out[2].clone(),
            out[3].clone(),
            c,
            dig,
        ];
        for (i, v) in vals.into_iter().enumerate() {
            e.add_to_relation(RelationEntry::new(&self.rel, E::EF::from(mult[i].clone()), &[addr[i].clone(), v]));
        }
        e.finalize_logup();
        e
    }
}

// ------------------------------------------------------------------------------------------------ DIGITS component

pub const DIG_COLS: usize = 128 + 12;

pub struct DigitsEval {
    pub log: u32,
    pub rel: Wire,
}
impl FrameworkEval for DigitsEval {
    fn log_size(&self) -> u32 {
        self.log
    }
    fn max_constraint_log_degree_bound(&self) -> u32 {
        self.log + 1
    }
    fn evaluate<E: EvalAtRow>(&self, mut e: E) -> E {
        let bits: Vec<E::F> = (0..128).map(|_| e.next_trace_mask()).collect();
        let cb: Vec<E::F> = (0..12).map(|_| e.next_trace_mask()).collect();
        let p: Vec<E::F> = DIG_PREP.iter().map(|n| e.get_preprocessed_column(pid(&format!("dig_{n}")))).collect();
        let active = p[0].clone();
        for b in bits.iter().chain(cb.iter()) {
            e.add_constraint(b.clone() * (b.clone() - E::F::one()));
        }
        let nib = |b: &[E::F]| b[0].clone() + b[1].clone() * m31(2) + b[2].clone() * m31(4) + b[3].clone() * m31(8);
        let mut d = vec![];
        for k in 0..8 {
            for q in 0..4 {
                let lo = 16 * k + 12 - 4 * q;
                d.push(nib(&bits[lo..lo + 4]));
            }
        }
        let mut csum = E::F::zero();
        for x in &d {
            csum = csum + x.clone();
        }
        let mut cbv = E::F::zero();
        for (k, b) in cb.iter().enumerate() {
            cbv = cbv + b.clone() * m31(1 << k);
        }
        // csum = sum (15 - d_i) over the 32 message digits
        e.add_constraint(active.clone() * (E::F::from(m31(15 * LEN1 as u32)) - csum) - cbv);
        d.push(nib(&cb[8..12]));
        d.push(nib(&cb[4..8]));
        d.push(nib(&cb[0..4]));
        for k in 0..8 {
            e.add_to_relation(RelationEntry::new(&self.rel, E::EF::from(active.clone()), &[p[1 + k].clone(), pack(&bits, 16 * k)]));
        }
        for (i, x) in d.into_iter().enumerate() {
            e.add_to_relation(RelationEntry::new(
                &self.rel,
                E::EF::from(active.clone() * -m31(W as u32)),
                &[p[9].clone() + E::F::from(m31(i as u32)), x],
            ));
        }
        e.finalize_logup();
        e
    }
}

pub type ShaComponent = FrameworkComponent<ShaEval>;
pub type DigitsComponent = FrameworkComponent<DigitsEval>;

// ------------------------------------------------------------------------------------------------ preprocessed

/// The preprocessed columns of a layout, in natural row order: SHA's, then DIGITS'.
pub fn preprocessed(lay: &Layout) -> (Vec<Vec<BaseField>>, Vec<Vec<BaseField>>) {
    let rows = 1usize << lay.log_rows();
    let np = n_sha_prep();
    let mut s = vec![vec![BaseField::zero(); rows]; np];
    let ent = |n: &str| SHA_PREP.len() + 2 * SHA_ENTRIES.iter().position(|x| *x == n).unwrap();
    let set = |s: &mut Vec<Vec<BaseField>>, name: usize, r: usize, v: BaseField| s[name][r] = v;
    let pidx = |n: &str| SHA_PREP.iter().position(|x| *x == n).unwrap();
    let pub_addr = |i: u32| m31(PUB_BASE + i);
    for (ci, comp) in lay.comps.iter().enumerate() {
        let r0 = ci * ROWS;
        let out_addr = |c: u32, k: u32| m31(c * 16 + k);
        // input state: init row i holds a word 3 - i and e word 7 - i
        for i in 0..4 {
            for (side, word) in [(0usize, 3 - i), (1, 7 - i)] {
                for (h, limb) in [(0usize, 2 * word), (1, 2 * word + 1)] {
                    let e = ent(["st_a_hi", "st_a_lo", "st_e_hi", "st_e_lo"][2 * side + h]);
                    let a = match comp.state[limb] {
                        Src::Pub(x) => pub_addr(x),
                        Src::Link { c, k } => out_addr(c, k),
                        _ => unreachable!(),
                    };
                    set(&mut s, e, r0 + i, a);
                    set(&mut s, e + 1, r0 + i, BaseField::one());
                }
            }
        }
        for t in 0..64 {
            let r = r0 + 4 + t;
            set(&mut s, pidx("is_round"), r, BaseField::one());
            if t >= 16 {
                set(&mut s, pidx("is_sched"), r, BaseField::one());
            }
            set(&mut s, pidx("k_hi"), r, m31(KC[t] >> 16));
            set(&mut s, pidx("k_lo"), r, m31(KC[t] & 0xffff));
            if t >= 60 {
                let o = t - 60;
                set(&mut s, pidx("is_out"), r, BaseField::one());
                match comp.kind {
                    Kind::Chain { l, i, p } if p as usize == W - 2 => {
                        if o == 0 {
                            set(&mut s, pidx("is_chk"), r, BaseField::one());
                            set(&mut s, pidx("pos"), r, m31((W - 1) as u32));
                            let e = ent("dig");
                            set(&mut s, e, r, m31(DIG_BASE + l * 64 + i));
                            set(&mut s, e + 1, r, BaseField::one());
                        } else {
                            set(&mut s, pidx("same_c"), r, BaseField::one());
                        }
                    }
                    _ => set(&mut s, pidx("noc"), r, BaseField::one()),
                }
                for (side, word) in [(0usize, 3 - o), (1, 7 - o)] {
                    for (h, limb) in [(0usize, 2 * word), (1, 2 * word + 1)] {
                        let e = ent(["out_a_hi", "out_a_lo", "out_e_hi", "out_e_lo"][2 * side + h]);
                        set(&mut s, e, r, out_addr(ci as u32, limb as u32));
                        set(&mut s, e + 1, r, -m31(lay.out_mult[ci][limb]));
                    }
                }
            }
        }
        // message limbs
        for (x, src) in comp.msg.iter().enumerate() {
            let r = r0 + 4 + x / 2;
            let h = x % 2; // 0 = hi, 1 = lo
            let we = ent(["w_hi", "w_lo"][h]);
            match *src {
                Src::Const(v) => {
                    set(&mut s, pidx(["cf_hi", "cf_lo"][h]), r, BaseField::one());
                    set(&mut s, pidx(["cv_hi", "cv_lo"][h]), r, m31(v));
                }
                Src::Pub(i) => {
                    set(&mut s, we, r, pub_addr(i));
                    set(&mut s, we + 1, r, BaseField::one());
                }
                Src::Link { c, k } => {
                    set(&mut s, we, r, out_addr(c, k));
                    set(&mut s, we + 1, r, BaseField::one());
                }
                Src::Node { role, j } => {
                    set(&mut s, pidx(["nd_hi", "nd_lo"][h]), r, BaseField::one());
                    let (lam, mu, sg): (u32, u32, i64) = match role {
                        Role::Chain | Role::Left => (1, 0, 1),
                        Role::Right => (0, 1, -1),
                        Role::Leaf => (0, 1, 0),
                    };
                    set(&mut s, pidx(["lam_hi", "lam_lo"][h]), r, m31(lam));
                    set(&mut s, pidx(["mu_hi", "mu_lo"][h]), r, m31(mu));
                    set(&mut s, pidx(["sg_hi", "sg_lo"][h]), r, m31i(sg));
                    if let Some(a) = comp.a_src {
                        if role != Role::Leaf {
                            let ae = ent(["a_hi", "a_lo"][h]);
                            set(&mut s, ae, r, out_addr(a, j));
                            set(&mut s, ae + 1, r, BaseField::one());
                        }
                    }
                }
            }
        }
        // the c bit spans the node rows: from the first (row 5) to the last
        let node_rows: Vec<usize> = comp.msg.iter().enumerate().filter(|(_, s)| matches!(s, Src::Node { .. })).map(|(x, _)| x / 2).collect();
        if let (Some(&t0), Some(&t1)) = (node_rows.first(), node_rows.last()) {
            for t in t0 + 1..=t1 {
                set(&mut s, pidx("same_c"), r0 + 4 + t, BaseField::one());
            }
            let r = r0 + 4 + t0;
            match comp.cbit {
                CBit::Digit { l, i, p } => {
                    set(&mut s, pidx("is_chk"), r, BaseField::one());
                    set(&mut s, pidx("pos"), r, m31(p));
                    let e = ent("dig");
                    set(&mut s, e, r, m31(DIG_BASE + l * 64 + i));
                    set(&mut s, e + 1, r, BaseField::one());
                }
                CBit::Pub(x) => {
                    let e = ent("cbit");
                    set(&mut s, e, r, pub_addr(x));
                    set(&mut s, e + 1, r, BaseField::one());
                }
                CBit::None => {}
            }
        }
    }
    let drows = 1usize << lay.log_digit_rows();
    let mut d = vec![vec![BaseField::zero(); drows]; DIG_PREP.len()];
    for (r, row) in lay.digits.iter().enumerate() {
        d[0][r] = BaseField::one();
        for k in 0..8 {
            d[1 + k][r] = m31(row.root * 16 + k as u32);
        }
        d[9][r] = m31(DIG_BASE + row.l * 64);
    }
    (s, d)
}

/// The verifier's side of the LogUp sum: the public limbs it supplies (read by the trace) and reads (written by it).
pub fn public_sum(lay: &Layout, rel: &Wire, values: &[u32]) -> SecureField {
    let q: Vec<SecureField> = lay
        .pubs
        .iter()
        .enumerate()
        .map(|(i, _)| <Wire as Relation<BaseField, SecureField>>::combine(rel, &[m31(lay.pub_addr[i]), m31(values[i])]))
        .collect();
    let inv = SecureField::batch_inverse(&q);
    lay.pubs.iter().zip(inv).map(|((_, m), x)| x * m31i(*m)).sum()
}

/// The public values of a layout under a statement, in address order.
pub fn public_values(lay: &Layout, pv: &dyn crate::layout::PubValues) -> Vec<u32> {
    lay.pubs.iter().map(|(k, _)| pv.value(lay, k)).collect()
}

pub fn root_key(k: u32) -> PubKey {
    PubKey::Root(k)
}
