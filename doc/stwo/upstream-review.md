# Upstream review: what changed in Stwo since our pin

NADO pins `starkware-libs/stwo` at **826591c6c371376810ca8213b5812d5daf6d5092**, the last commit of that repository.
Stwo's development moved to `starkware-libs/proving`, so a verifier fix made after our pin exists only there, and neither
repository publishes advisories. This page records how far that history has been read, and the verdict on each change
that concerns a verifier (#99). `tests/test_the_pinned_stwo_is_the_one_the_upstream_review_covers.py` fails when a crate's
pin and this page disagree, so moving the pin means repeating the review.

**Reviewed up to:** `starkware-libs/proving` 27d1eff8e5cb5bc122382062a49d119fbee8e148 (2026-12-20), 454 commits since
2026-08-13. Read: every commit that touches `crates/stwo/src/core` (verifier, FRI, PCS, Merkle trees, channel) or
`crates/constraint-framework`, and those elsewhere whose message speaks of soundness, bounds, overflow or grinding. The
prover-speed commits were not read one by one: a prover change can make an honest proof fail, not a false one pass.

## Verdicts

| Upstream change | What it does | Verdict for NADO |
|---|---|---|
| f0bf0195 | a proof of work before the out-of-domain point is drawn | **covered**: `native/stwo_settle/src/blake/grind.rs` does it for the settlement proof; the join-split's is built and waits for `STWO_JS_GRIND_HEIGHT` |
| 1a7e2fcb, f949fbfd | checks how often each lookup relation is used | **taken over**: `Components::uses_fit` in `native/stwo_settle/src/blake/vm_air.rs`, asked by the plain and the folded verifier of the sizes they were given |
| 20c0706b | verify against the canonical FRI configuration, not the proof's | **covered**: every verifier of ours refuses a proof whose configuration is not the node's |
| 38d36327 | blinding rows raised to queries + 10 | **covered**: ours are 3 x queries + 8 per component ([zk-argument.md](zk-argument.md)) |
| 6f7ab7c6 | states the actual lifting size instead of a minimum | **covered**: our sizes come from the statement and the pinned configuration |
| 3552f27e, e45cb4a3 | checked arithmetic on layer and domain sizes | **not applicable**: they are in the circuit verifier, which we do not use. Our sizes are fixed, the statement's, or range-checked before use |
| 5106a192 | degree of preprocessed columns in `ExprEvaluator` | **not applicable**: we do not use it |
| a8d1b1e2, 860e36c8 | optional grinding in the FRI folding rounds | **optional**, off by default upstream; it changes proof bytes, so it is decided when the pin next moves |
| 98f027bb, f3ec23b3, 54a8d822, 50596446 | the transcript also absorbs the configuration, and the FRI grind moves into the FRI proof | **format only**: no defect in our pin; they arrive with the pin |
| Cairo, bootloader, registry and aggregator commits | StarkWare's own programs | **not applicable** |

Nothing in the reviewed range asks for the pin to move now.

## Moving the pin

A new Stwo changes proof bytes, so the pin moves only at a height gate or a reroll ([reroll.md](../reroll.md)), in every
`native/*/Cargo.toml` that names it at once, with the browser prover rebuilt in the same release.

## Repeating the review

```bash
git clone --filter=blob:none https://github.com/starkware-libs/proving && cd proving
git log --oneline 27d1eff8..HEAD -- crates/stwo/src/core crates/constraint-framework
git log --oneline 27d1eff8..HEAD -i -E --grep='sound|overflow|bound|grind|pow|forge|relation use'
```

Give each verifier change one of the verdicts above, then update the "Reviewed up to" line.
