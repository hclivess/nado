//! AIR for blake2s and blake3.
//! See <https://en.wikipedia.org/wiki/BLAKE_(hash_function)>

use std::fmt::Debug;
use std::ops::{Add, AddAssign, Mul, Sub};
#[cfg(feature = "prover")]
use std::simd::u32x16;

use num_traits::One;
use stwo::core::channel::Channel;
use stwo::core::fields::FieldExpOps;
use stwo::core::fields::m31::BaseField;
#[cfg(feature = "prover")]
use stwo::prover::backend::simd::m31::PackedBaseField;
#[cfg(feature = "prover")]
use stwo::prover::backend::simd::qm31::PackedSecureField;
use stwo_constraint_framework::{EvalAtRow, RelationEntry, relation};
#[cfg(feature = "prover")]
use stwo_constraint_framework::Relation;
#[cfg(feature = "prover")]
use xor_table::{xor4, xor7, xor8, xor9, xor12};

#[cfg(feature = "prover")]
mod air;
pub mod grind;
mod preprocessed_columns;
mod round;
mod scheduler;
#[cfg_attr(not(feature = "prover"), allow(dead_code))]
pub mod path;
#[cfg(feature = "prover")]
pub mod settle;
pub mod vm_air;
mod xor_table;
// #247 THE FOLDED SETTLEMENT (dormant: protocol.STWO_FOLD_HEIGHT): one stark that verifies a settle proof — its
// transcript (chain), DEEP quotients (fold::deep), leaf bridge (bridge) and FRI folds (fold) in one shared trace, behind
// record::verify_folded_merged. #247 step 2b: the modules build on stable, as a fleet node builds this crate (no
// prover feature), and only the items that make a trace or a proof are gated inside them, item by item; the
// preprocessed roots come from pre_root. INVARIANT: L1 reaches verify_folded_merged on the stable build, never by
// turning the prover on for the fleet — tests/test_the_stwo_settle_verifier_builds_on_stable_without_the_prover.py
// builds it so. The witness builders the gated provers call are dead code on stable, hence the allow.
#[cfg_attr(not(feature = "prover"), allow(dead_code))]
pub mod chain;
#[cfg_attr(not(feature = "prover"), allow(dead_code))]
pub mod fold;
pub mod fri_ref;
pub mod deep_ref;
pub mod record;
#[cfg_attr(not(feature = "prover"), allow(dead_code))]
pub mod bridge;
pub mod merkle_ref;
pub mod pre_root;
pub mod folded_wire;

/// The SIMD backend's lane count (log2), which sets the smallest trace a component may have. A verifier needs the same
/// number to recompute a shape's log sizes, and the backend is prover-only, so it is restated here.
// INVARIANT: equal to stwo's, asserted at compile time wherever the prover is built.
pub(crate) const LOG_N_LANES: u32 = 4;
#[cfg(feature = "prover")]
const _: () = assert!(LOG_N_LANES == stwo::prover::backend::simd::m31::LOG_N_LANES);

const STATE_SIZE: usize = 16;
const MESSAGE_SIZE: usize = 16;
const N_FELTS_IN_U32: usize = 2;
const N_ROUND_INPUT_FELTS: usize = (STATE_SIZE + STATE_SIZE + MESSAGE_SIZE) * N_FELTS_IN_U32;

// Parameters for Blake2s. Change these for blake3.
const N_ROUNDS: usize = 10;
/// A splitting N_ROUNDS into several powers of 2.
const ROUND_LOG_SPLIT: [u32; 2] = [3, 1];

#[cfg(feature = "prover")]
#[derive(Default)]
struct XorAccums {
    xor12: xor12::XorAccumulator<12, 4>,
    xor9: xor9::XorAccumulator<9, 2>,
    xor8: xor8::XorAccumulator<8, 2>,
    xor7: xor7::XorAccumulator<7, 2>,
    xor4: xor4::XorAccumulator<4, 0>,
}
#[cfg(feature = "prover")]
impl XorAccums {
    fn add_input(&mut self, w: u32, a: u32x16, b: u32x16) {
        match w {
            12 => self.xor12.add_input(a, b),
            9 => self.xor9.add_input(a, b),
            8 => self.xor8.add_input(a, b),
            7 => self.xor7.add_input(a, b),
            4 => self.xor4.add_input(a, b),
            _ => panic!("Invalid w"),
        }
    }
}

relation!(XorElements12, 3);
relation!(XorElements9, 3);
relation!(XorElements8, 3);
relation!(XorElements7, 3);
relation!(XorElements4, 3);

#[derive(Clone)]
pub struct BlakeXorElements {
    xor12: XorElements12,
    xor9: XorElements9,
    xor8: XorElements8,
    xor7: XorElements7,
    xor4: XorElements4,
}
impl BlakeXorElements {
    fn draw(channel: &mut impl Channel) -> Self {
        Self {
            xor12: XorElements12::draw(channel),
            xor9: XorElements9::draw(channel),
            xor8: XorElements8::draw(channel),
            xor7: XorElements7::draw(channel),
            xor4: XorElements4::draw(channel),
        }
    }
    fn dummy() -> Self {
        Self {
            xor12: XorElements12::dummy(),
            xor9: XorElements9::dummy(),
            xor8: XorElements8::dummy(),
            xor7: XorElements7::dummy(),
            xor4: XorElements4::dummy(),
        }
    }

    // TODO(alont): Generalize this to variable sizes batches if ever used.
    fn use_relation<E: EvalAtRow>(&self, eval: &mut E, w: u32, values: [&[E::F]; 2]) {
        match w {
            12 => {
                eval.add_to_relation(RelationEntry::new(&self.xor12, E::EF::one(), values[0]));
                eval.add_to_relation(RelationEntry::new(&self.xor12, E::EF::one(), values[1]));
            }
            9 => {
                eval.add_to_relation(RelationEntry::new(&self.xor9, E::EF::one(), values[0]));
                eval.add_to_relation(RelationEntry::new(&self.xor9, E::EF::one(), values[1]));
            }
            8 => {
                eval.add_to_relation(RelationEntry::new(&self.xor8, E::EF::one(), values[0]));
                eval.add_to_relation(RelationEntry::new(&self.xor8, E::EF::one(), values[1]));
            }
            7 => {
                eval.add_to_relation(RelationEntry::new(&self.xor7, E::EF::one(), values[0]));
                eval.add_to_relation(RelationEntry::new(&self.xor7, E::EF::one(), values[1]));
            }
            4 => {
                eval.add_to_relation(RelationEntry::new(&self.xor4, E::EF::one(), values[0]));
                eval.add_to_relation(RelationEntry::new(&self.xor4, E::EF::one(), values[1]));
            }
            _ => panic!("Invalid w"),
        };
    }

    #[cfg(feature = "prover")]
    fn combine(&self, w: u32, values: &[PackedBaseField]) -> PackedSecureField {
        match w {
            12 => self.xor12.combine(values),
            9 => self.xor9.combine(values),
            8 => self.xor8.combine(values),
            7 => self.xor7.combine(values),
            4 => self.xor4.combine(values),
            _ => panic!("Invalid w"),
        }
    }
}

/// Utility for representing a u32 as two field elements, for constraint evaluation.
#[derive(Clone, Debug)]
struct Fu32<F>
where
    F: FieldExpOps
        + Clone
        + Debug
        + AddAssign<F>
        + Add<F, Output = F>
        + Sub<F, Output = F>
        + Mul<BaseField, Output = F>,
{
    l: F,
    h: F,
}
impl<F> Fu32<F>
where
    F: FieldExpOps
        + Clone
        + Debug
        + AddAssign<F>
        + Add<F, Output = F>
        + Sub<F, Output = F>
        + Mul<BaseField, Output = F>,
{
    fn into_felts(self) -> [F; 2] {
        [self.l, self.h]
    }
}

/// Utility for splitting a u32 into 2 field elements in trace generation.
#[cfg(feature = "prover")]
fn to_felts(x: &u32x16) -> [PackedBaseField; 2] {
    [unsafe { PackedBaseField::from_simd_unchecked(x & u32x16::splat(0xffff)) }, unsafe {
        PackedBaseField::from_simd_unchecked(x >> 16)
    }]
}
