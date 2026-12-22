mod constraints;
#[cfg(feature = "prover")]
mod trace_gen;

use constraints::eval_blake_scheduler_constraints;
use num_traits::Zero;
use stwo::core::fields::qm31::SecureField;
use stwo_constraint_framework::{
    EvalAtRow, FrameworkComponent, FrameworkEval, InfoEvaluator, relation,
};
#[cfg(feature = "prover")]
pub use trace_gen::{BlakeInput, gen_interaction_trace, gen_trace};

use super::N_ROUND_INPUT_FELTS;
use super::round::RoundElements;

pub type BlakeSchedulerComponent = FrameworkComponent<BlakeSchedulerEval>;

relation!(BlakeElements, N_ROUND_INPUT_FELTS);

#[allow(dead_code)]
pub struct BlakeSchedulerEval {
    pub log_size: u32,
    pub blake_lookup_elements: BlakeElements,
    pub round_lookup_elements: RoundElements,
    /// #247: a row consumes its rounds `mult` times instead of once (constraints.rs), so padding needs no round rows. The
    /// chain sets it; the VM proof and the settlement paths keep the plain layout, whose columns the fold pays to hash.
    pub selective: bool,
    // TODO(first): validate logup.
    pub claimed_sum: SecureField,
}
impl FrameworkEval for BlakeSchedulerEval {
    fn log_size(&self) -> u32 {
        self.log_size
    }
    fn max_constraint_log_degree_bound(&self) -> u32 {
        self.log_size + 1
    }
    fn evaluate<E: EvalAtRow>(&self, mut eval: E) -> E {
        eval_blake_scheduler_constraints(
            &mut eval,
            &self.blake_lookup_elements,
            &self.round_lookup_elements,
            self.selective,
        );
        eval
    }
}

pub fn blake_scheduler_info() -> InfoEvaluator {
    let component = BlakeSchedulerEval {
        log_size: 1,
        blake_lookup_elements: BlakeElements::dummy(),
        round_lookup_elements: RoundElements::dummy(),
        // the layout is the same either way: only a multiplicity differs
        selective: false,
        claimed_sum: SecureField::zero(),
    };
    component.evaluate(InfoEvaluator::empty())
}

#[cfg(all(test, feature = "prover"))]
mod tests {
    use std::simd::Simd;

    use itertools::Itertools;
    use stwo::prover::backend::Column;
    use stwo_constraint_framework::FrameworkEval;

    use crate::blake::round::RoundElements;
    use crate::blake::scheduler::trace_gen::{BlakeInput, gen_interaction_trace, gen_trace};
    use crate::blake::scheduler::{BlakeElements, BlakeSchedulerEval};

    #[test]
    fn test_blake_scheduler() {
        use stwo::core::pcs::TreeVec;

        const LOG_SIZE: u32 = 10;

        let (trace, lookup_data, _round_inputs) = gen_trace(
            LOG_SIZE,
            &(0..(1 << LOG_SIZE))
                .map(|_| BlakeInput {
                    v: std::array::from_fn(|i| Simd::splat(i as u32)),
                    m: std::array::from_fn(|i| Simd::splat((i + 1) as u32)),
                    mult: Simd::splat(1),
                })
                .collect_vec(),
            false,
        );

        let round_lookup_elements = RoundElements::dummy();
        let blake_lookup_elements = BlakeElements::dummy();
        let (interaction_trace, claimed_sum) = gen_interaction_trace(
            LOG_SIZE,
            lookup_data,
            &round_lookup_elements,
            &blake_lookup_elements,
            false,
        );

        let trace = TreeVec::new(vec![
            vec![],
            trace.into_iter().map(|x| x.values.to_cpu()).collect(),
            interaction_trace.into_iter().map(|x| x.values.to_cpu()).collect(),
        ]);
        let trace = &trace.as_ref();
        let trace = trace.into();

        let component = BlakeSchedulerEval {
            log_size: LOG_SIZE,
            blake_lookup_elements,
            round_lookup_elements,
            selective: false,
            claimed_sum,
        };
        stwo_constraint_framework::assert_constraints_on_trace(
            &trace,
            LOG_SIZE,
            |eval| {
                component.evaluate(eval);
            },
            claimed_sum,
        )
    }
}
