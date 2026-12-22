# L2 settlement & ultimate scaling — design note

**Status: DESIGN, building on BUILT primitives.** Phase-2a settlement (bonded-stake quorum) and the
Merkle bridge are already implemented and tested (`ops/settlement_ops.py`, `execnode/`, `tests/test_settlement.py`,
`tests/test_bridge.py`). This note takes those primitives and draws the path to **ultimate scaling**: NADO L1
as a **shared settlement + data-availability + ordering layer** for many execution layers ("rollups"), where
L1 work per settlement is **O(1) in the number of L2 transactions**. It extends
[`execution-layer.md`](execution-layer.md) (Phase 1/2 architecture) and
[`rolling-mode-and-da.md`](rolling-mode-and-da.md) (DA + pruning).

The one-line thesis: **NADO never executes L2 transactions — it orders their data, guarantees availability,
and verifies one proof per batch.** Aggregate throughput then scales with the number of execution nodes, not
with anything L1 does. Phones stay first-class (headers + DA sampling), exactly as today.

---

## 1. What already exists (the settlement substrate is live)

| Primitive | Where | What it does |
|---|---|---|
| `blob` recipient | `protocol.RESERVED_RECIPIENTS`, `MAX_BLOB_BYTES_PER_BLOCK = 1 MiB` | opaque, size-capped, fee-metered byte carrier — L1 orders it, never decodes it |
| `execnode` | `execnode/execnode.py`, `state.py`, `zkvm2.py` | tails **finalized** L1 blocks, decodes blobs → exec txs, runs the zkVM, maintains a state store (BLAKE2s root over a compressed sparse tree, `exec_root_b2.py`) |
| `settle` tx | `construct_settle_tx` → `{exec_cursor, state_root}`, fee-exempt | a bonded validator running an exec node attests "at cursor C the exec state root is R" |
| settlement verifier | `settlement_ops.settlement_justified(cursor, root, reg)` | a root is **SETTLED** when attesting bonded shares `> SETTLE_NUM/SETTLE_DEN` (2/3). `latest_settled()` derives the highest justified `(cursor, root)`; exposed at `/get_settled` |
| trust-minimized bridge | `bridge` / `bridge_withdraw` recipients; `/exec/withdrawal_proof?nonce=` (`ExecState.record_proof_at`) | L1 deposit escrows NADO → exec credit → exec burn → **Merkle proof against the settled root** → L1 releases escrow |

Two properties of this substrate matter for everything below:

- **`settlement_justified()` is a pluggable seam.** Today it counts bonded stake (a committee). Phase-2b
  replaces the body of that one predicate with **verification of a single succinct validity proof** — the
  signature and every caller stay identical. `execnode.py` already caps POST bodies at 16 MB with the comment
  *"proofs are ~1–4 MB; each apply verifies a ~1 MB proof"* — the code is written in anticipation of this.
- **Settled state is revert-safe.** `latest_settled()` is *derived* from attestations, not a stored
  watermark, and L1's `FINALITY_DEPTH = 45` floor means a settled root anchored below finality can never be
  reorged out. Settlement inherits L1 finality for free.

So NADO is already a settlement layer for **one** execution layer. Ultimate scaling is: make it **many**, and
make each settlement **a proof instead of a vote**.

---

## 2. The settlement interface, generalized to N rollups

Today `settle` carries `{exec_cursor, state_root}` plus a **namespace** `ns` (default `DEFAULT_NS`, the single
canonical exec layer), and L1 keeps a settled pointer per `ns` (`latest_settled(ns)`). Generalized fully, the
tuple becomes:

```
settle : { ns, prev_cursor, new_cursor, prev_root, new_root, proof? }
```

- `ns` — a rollup namespace (a registered id, or simply the deploy address / code hash of the rollup's state
  machine). L1 keeps one settled-root pointer **per `ns`** (`latest_settled(ns)`).
- `blob` payloads likewise carry `ns` so each rollup's ordered input stream is separable.
- Everything else is unchanged: L1 orders the blobs (per-`ns` sequence = L1 `txid`-sorted in-block order,
  CO-8), guarantees their availability for the DA window, and advances `latest_settled(ns)` when the `ns`
  batch is justified.

This is the whole generalization. NADO becomes a **shared** ordering + DA + settlement layer: any number of
execution layers post blobs and settle roots under distinct namespaces, all secured by the same L1 finality,
with **zero new consensus-critical surface per rollup** — a rollup is just data under a namespace plus one
verifier call, not a core change.

---

## 3. The three settlement regimes (increasing trust-minimization)

The `settlement_justified(ns, cursor, root, …)` seam admits exactly three implementations. Ship left-to-right;
each is a strictly stronger security claim behind the same predicate.

| Regime | `settlement_justified` body | Trust | Status |
|---|---|---|---|
| **2a — bonded quorum** | 2/3 of bonded stake attested `(ns, cursor, root)` | a validator committee is honest | **BUILT** |
| **2b — validity proof** | one succinct **STARK** proves `apply(blobs[prev..new]) : prev_root → new_root` verifies | cryptographic soundness only | on-chain settle-with-proof **BUILT** (`doc/stwo-migration.md`, `kv_ops.settlement_proven` marker), and the marker **is honoured** by `settlement_justified` (`SETTLE_PROOF_TRUSTLESS = True`); in practice the bonded quorum settles until the Stwo settlement prover (`doc/stwo-migration.md`) |
| **2c — recursive aggregation** | one STARK proves **many** rollups' batches at once (proof-of-proofs) | cryptographic; **O(1) L1 cost for the whole ecosystem** | **in progress**: one Stwo settle proof folds into a smaller one (`STWO_FOLD_HEIGHT`, dormant); many statements in one proof come next |

**2b — single validity proof (the trust flip).** The exec layer periodically posts `new_root` + a STARK that
re-executing the ordered blobs from `prev_root` yields `new_root`. L1 verifies the proof; it never re-executes
a contract and never trusts a committee. This is the payoff of the RISC-V → ZK lineage
([`execution-layer.md`](execution-layer.md) §5.4). **PQ-soundness is mandatory:** the proof system must be
**hash-based (STARK/FRI), never a pairing-SNARK** (Groth16/PLONK-KZG) — a pairing wrapper reintroduces a
quantum-breakable primitive into a PQ chain and is disqualified
([`quantum-resistance-and-vms.md`](quantum-resistance-and-vms.md)). The verifier must be **phone-irrelevant but
full-node-cheap**: a few ms and a few hundred KB, run only by full nodes, never by phones.

**2c — recursive aggregation (the "ultimate" lever).** A proof-aggregation step (run off-L1 by a prover
market) folds the batch proofs of *many* rollups over a settlement epoch into **one** recursive STARK. L1
verifies a **single** proof per epoch and advances every `latest_settled(ns)` it covers. Now L1's settlement
cost is **constant regardless of how many rollups exist or how many transactions they processed** — the
verification cost is decoupled from aggregate throughput entirely. This is the mechanism by which "ordering +
DA + one proof" scales without bound on the execution side.

**Status (2026-12-22).** Settlement proofs are Stwo's (`execnode/settle_b2.py`, `native/stwo_settle`). A shadow job proves
and verifies the live chain's settled spans off-chain; consensus reads no such proof until the operator sets
`STWO_SETTLE_HEIGHT`. One statement folds into a smaller proof behind `STWO_FOLD_HEIGHT`, dormant too. Folding a single
statement does not pay by itself, and few spans carry a call, so the cheaper gain was the witness: one cut tree instead of
a proof per key took a call-free span from 109 KB to 26 KB (#247). The first
recursion, over the Goldilocks field, was deleted in G9: [`release-notes-archive.md`](release-notes-archive.md).

---

## 3a. Cost: the bonded quorum and the settlement proof, measured

NADO settles with a bonded quorum and may keep it. A proof buys one thing: the settled root no longer rests on two thirds
of the bonded stake being honest. That is the assumption every NADO balance already rests on, so a proof matters for
rollups worth more than the stake behind them, or run by people who hold none.

| | **Bonded quorum (2a, live)** | **Settlement proof (2b, shadow)** |
|---|---|---|
| Work to settle a 60-block span | run its calls once, as every exec node does anyway, and attest the root | prove the calls: median 15 s, 95 % under 25 s, worst 95 s; about 1 s when the span has no call |
| Hardware | any node | a server's CPU (12 cores here), no GPU |
| L1 check | add up the attesting stake and compare (`settlement_justified`) | verify the proof: median 43 ms, worst 0.83 s; about 10 ms without a call |
| Bytes | the attestations | about 1.2 MB of proof when the span has calls, plus a witness (26 KB without a call; a call adds its log) |
| Code a reviewer must read | the VM and the quorum predicate | the same, plus `native/stwo_settle`, `execnode/settle_b2.py` and the Stwo library |
| Trust | two thirds of bonded stake | cryptography only |

Measured by the shadow job (`tools/settle_b2_shadow.py`) on the live chain, December 2026: the last 400 spans that
contained contract calls (median 3 calls, 65 VM steps; worst 86,000 steps).

A fraud proof, which needs one honest watcher instead of two thirds, would be the lighter path to stronger trust if the
proof were ever dropped. The `settlement_justified` predicate admits any of the three.

---

## 3b. Who checks each execution rule

A settle can become the settled root in two ways, and they check different things.

- **The bonded quorum** (what settles today): each bonded exec node applies every block with the full rules and attests the
  root. L1 checks only the stake behind the root, so under this path every rule below rests on two thirds of the
  attesting bonded stake.
- **A settlement proof** (dormant until `STWO_SETTLE_HEIGHT`): L1 needs no attester's word. It replays the span of its own
  blocks over a witness, and one Stwo proof covers the contract calls. The table says which of the two checks each rule.

"Replayed" means L1 runs the exec node's own transition code (`execnode/block_apply.py`) on the entries the witness opens.

| rule | proven in the settlement proof | checked by L1 outside the proof | enforced in | pinned by |
|---|---|---|---|---|
| Every VM step of a contract call follows its opcode | yes, the VM circuit | | `execnode/settle_b2.py::_vm_verify` | `test_a_stwo_proof_of_contract_execution_proves_its_io_log_and_refuses_forgeries.py` |
| A call ran the code, method, arguments, caller, value, height and time the chain gave it | yes, they are the proof's public statement | the replay computes the statement; the prover's copy is never used | `execnode/settle_b2.py::vm_statement_text` | `test_a_stwo_settlement_of_a_span_replays_the_exec_transition_and_refuses_forgeries.py` |
| A call that reverts moves nothing, and reverts for a real reason | yes, the revert and its step | replayed for the four reasons the circuit cannot judge: PAY, ABURN, BHASH, BEACON | `execnode/settle_b2.py::_walk` | `test_a_stwo_settlement_of_a_span_replays_the_exec_transition_and_refuses_forgeries.py` |
| A call stays inside the step limit | yes, the step count | replayed (1 to `GAS_LIMIT`) | `execnode/settle_b2.py::run` | `test_a_stwo_proof_of_contract_execution_proves_its_io_log_and_refuses_forgeries.py` |
| Storage reads return the state's values, writes land in it | that the call made exactly these reads and writes | replayed against the opened entries | `execnode/settle_b2.py::_walk` | `test_a_stwo_settlement_of_a_span_replays_the_exec_transition_and_refuses_forgeries.py` |
| Payouts, asset transfers, mints and burns balance | that the call asked for exactly these | replayed by the exec node's own ledger code | `execnode/state.py::apply_blob` | `test_a_stwo_settlement_of_a_span_replays_the_exec_transition_and_refuses_forgeries.py` |
| Block hashes and beacons a call reads are the chain's | that the call read this value | read from L1's own state | `ops/settle_chain.py::chain_for_span` | `test_l1_derives_the_settlement_chain_inputs_the_exec_node_reads.py` |
| Every blob, deposit and call in the span is applied, in order, once | | replayed from L1's own blocks, with no gap allowed | `execnode/settle_b2.py::_replay` | `test_a_stwo_settlement_of_a_span_replays_the_exec_transition_and_refuses_forgeries.py` |
| Dividends accrue each epoch from the right inflow and weights, with the carry | | inflow and weights from L1's state, the carry from the pre root | `ops/settle_chain.py::l1_chain` | `test_l1_derives_the_settlement_chain_inputs_the_exec_node_reads.py` |
| Each opened entry is the pre root's exact record | | tree proofs and one canonical spelling | `execnode/settle_b2.py::_verifier_store` | `test_a_settlement_opening_must_be_the_exact_state_record.py` |
| An asset id claimed unused is unused | | absence proof in the tree | `execnode/settle_b2.py::_verifier_store` | `test_a_settlement_proves_an_asset_absent_from_the_asset_id_gate.py` |
| An entry the prover leaves out cannot pass as a skipped transaction | | the replay stops the whole span | `execnode/settle_b2.py::Unprovable` | `test_a_stwo_settlement_of_a_span_replays_the_exec_transition_and_refuses_forgeries.py` |
| The post root is the pre root plus exactly the span's changes | | recomputed on the pre root's cut tree | `execnode/csmt_partial.py::PartialTree` | `test_a_stwo_settlement_of_a_span_replays_the_exec_transition_and_refuses_forgeries.py` |
| The span starts at the settled tip and ends below the judging block | | read from L1's state | `ops/transaction_ops.py::_stwo_settle_check` | `test_a_stwo_settle_lands_proven_from_its_gate_and_l1_refuses_forged_spans.py` |
| The proof's bytes are available | | a missing bundle defers the block and is never read as a refusal | `ops/transaction_ops.py::_stwo_settle_check` | `test_a_stwo_settle_lands_proven_from_its_gate_and_l1_refuses_forged_spans.py` |
| A root with no proof carries two thirds of the attesting stake | | counted from the bond registry | `ops/settlement_ops.py::settlement_justified` | `test_settlement.py` |
| One small bond is never the whole quorum | | the stake floor and the activity anchor | `ops/settlement_ops.py::active_settler_shares` | `test_lone_settler_cannot_settle.py` |

### Gaps

What a settlement proof does not cover. A span that contains one of the first three is refused as unprovable and settles by
the quorum, as every span does today; none of them lets an unchecked root through.

| gap | what stands in for it | what closes it |
|---|---|---|
| Shielded pools and private calls: the root commits their state as digests, so a witness cannot open single entries | the quorum | per-entry records for the pool in the exec root (a gated change, no height set) |
| Deliveries from another namespace, and every namespace but the default one | the quorum of that namespace | a proof per namespace (phase 2 in section 8) |
| Contract storage that is not an integer slot (KVX records) | the quorum | none planned: contracts on zkvm2 write integer slots only |
| A proof in a block buried deeper than `FINALITY_DEPTH` is not verified again (`SETTLE_PROOF_DEPTH_GATED`) | the nodes that judged the block at the tip; its structure is still checked | proofs cheap enough to re-verify through a full sync (folding, `STWO_FOLD_HEIGHT`) |
| The first settlement of a namespace has no settled tip to extend | the quorum | by design |

`tests/test_every_settlement_rule_names_the_code_that_enforces_it_and_its_test.py` fails when a row names code or a test that
does not exist, or no test at all.

---

## 4. Where the throughput actually comes from

Per settlement epoch, **L1's total work is bounded and independent of L2 transaction count**:

1. **Carry blobs** — capped at `MAX_BLOB_BYTES_PER_BLOCK` (1 MiB/block today; a consensus constant tuned to
   keep slot-time relay phone-feasible). This bounds *DA bytes*, not computation.
2. **Verify one proof** — in 2c, a single recursive STARK for the whole ecosystem.

Everything expensive happens **off L1**: contract execution, state growth, and proving all live in execution
nodes and a prover market. Aggregate TPS therefore scales with **the number and capacity of execution nodes**,
throttled on L1 only by the DA byte budget — which is itself relieved by §5. The base layer stays exactly what
it is today: a bounded, phone-validatable ordering layer.

**Concretely, L1 gains no new per-transaction cost.** A rollup doing 10k TPS and one doing 10 TPS impose the
*same* settlement load on L1 (one proof, capped blob). That is the definition of a settlement layer.

---

## 5. Data availability at scale (the real bottleneck)

Verifying a proof says the transition is *correct*; it does **not** say the inputs are *available* for others
to reconstruct L2 state. DA is where scaling actually strains, and it is designed in
[`rolling-mode-and-da.md`](rolling-mode-and-da.md) §4.2 — pulled in here as a hard dependency:

- **Erasure-code each block's blob data** (Reed–Solomon, ~2× expansion) and spread coded chunks across the
  validator set so **any ~50% reconstruct the whole**. A phone stores only its assigned chunks.
- **Hash-based Data Availability Sampling.** Phones verify availability by random-sampling a few chunks
  against a **Merkle/FRI commitment in the block header — NOT KZG** (PQ constraint, same as the proof system).
- **Availability challenge window + voluntary archival.** During the retention window anyone can challenge a
  missing chunk; after the window + finalization + reconstruction guarantee, blob bodies are prunable
  (`HISTORY_RETENTION_BLOCKS`). Longevity beyond the window = archive nodes / external DA pinning.

DA is what lets L1 raise `MAX_BLOB_BYTES` (more rollup throughput) **without** forcing phones to store more —
they sample, they don't store. Rolling mode and the blob cap must be tuned together; they share one budget.

---

## 6. The bridge is still the crux

Every rollup exposes a trust-minimized two-way bridge, escrow held per-`ns` at the `bridge` reserved address:

- **Deposit:** L1 `bridge` tx escrows NADO against `ns`; the exec node credits it exec-side (already built).
- **Withdraw:** exec-side burn → `/exec/withdrawal_proof?nonce=` (`ExecState.record_proof_at`) → L1 `bridge_withdraw` with a **Merkle
  proof against `latest_settled(ns)`** (2a) or an inclusion claim under a **validity-proven** root (2b). L1
  releases escrow only against a settled root, so a bad exec-layer state can never drain the bridge.
- **Escape hatch (censorship resistance) — to design.** A forced-withdrawal path: if a rollup's sequencer/prover
  stalls, users must be able to exit against the last settled root via L1 alone. Historically where rollups
  fail; gets its own review.

Security invariants that must hold at every regime: settled roots sit **below the finality floor** (no reorg);
the proof system and DA commitments are **PQ-sound hash-based**; the bridge honors **only** settled roots; and
`latest_settled` stays **derived** (revert-symmetric) so a reorg of a `settle`/proof tx cleanly recomputes.

---

## 7. Sequencing & composability (open, but shaped by L1)

- **Free shared sequencing.** L1 already imposes a canonical, deterministic order on everything in a block
  (`txid`-sorted, CO-8). Using that as each `ns`'s input order makes NADO a **based rollup** substrate: the
  NADO block producer *is* the sequencer, so there is no separate sequencer to trust or decentralize, and
  cross-rollup ordering is globally consistent by construction.
- **Cross-rollup messaging.** Because all namespaces settle to the same L1 and read the same ordered stream, a
  message from rollup A to rollup B can be a blob A emits that B consumes, finalized against A's settled root.
  Full composability semantics (atomicity, latency) are an open design item.
- **Prover market.** 2b/2c need someone to produce proofs. In 2a proving is a fee-exempt bonded-validator duty
  (`maybe_settle`, every `SETTLE_EVERY` blocks); at scale, proving should become an **open, incentivized
  market** (post a valid proof, collect a bounty), decoupled from block production.

---

## 8. Phasing

1. **2a — bonded-quorum settlement + Merkle bridge. DONE.** Single namespace, committee trust.
2. **Namespaces.** `settle` already carries `ns` with a per-`ns` settled pointer; what remains is per-`ns`
   blobs and bridge escrow. Pure extension, no new consensus surface.
3. **2b — single STARK validity proof. BUILT, in shadow.** Every settled span is proven and verified off-chain
   (section 3a); `STWO_SETTLE_HEIGHT` turns it on. 2a stays as the fallback, so a missing proof delays nothing.
4. **DA hardening.** Reed–Solomon + hash-based DAS + challenge window (unlocks higher `MAX_BLOB_BYTES`).
5. **2c — recursive aggregation + prover market. STARTED** (one statement folds, #247). One proof settles the whole ecosystem per epoch → constant
   L1 cost. Open, incentivized proving.
6. **Escape hatch + cross-rollup messaging.** Censorship resistance and composability.

---

## 9. Open problems

- **Proof cost & latency** — prover hardware, batch cadence vs. settlement latency, and keeping the FRI
  verifier full-node-cheap while phone-irrelevant.
- **Prover / sequencer decentralization** — based sequencing removes the sequencer problem but not the prover
  problem; the market design and its liveness under censorship.
- **Escape hatch** — the forced-exit path against the last settled root when a rollup stalls.
- **Namespace governance** — registration, spam/DoS on the shared blob budget, per-`ns` fair DA allocation.
- **Cross-rollup atomicity** — messaging semantics and settlement-epoch alignment across namespaces.
- **DA weight** — 1D Reed–Solomon + hash sampling is the right stage; full 2D-DAS is deferred until throughput
  demands it.

---

## 10. Decision summary

- **NADO is a settlement layer, not an execution layer.** It orders blobs, guarantees availability, and
  verifies one proof per batch — it never runs an L2 transaction.
- **The primitives are already live** (`blob`, `settle`, bonded-quorum `settlement_justified`, Merkle bridge);
  scaling is *generalize to namespaces* + *swap the verifier for a proof* + *aggregate proofs*.
- **Ultimate scaling = recursive proof aggregation (2c):** one hash-based STARK settles many rollups per epoch,
  so L1 cost is constant in aggregate L2 throughput.
- **PQ-soundness is non-negotiable:** STARK/FRI proofs and Merkle/FRI DA commitments — never KZG/Groth16.
- **Phones stay first-class:** headers + DA sampling, capped blob bytes, snapshot bootstrap — the identity is
  untouched at any chain age.
- **The bridge is the crux;** review concentrates there, and settled roots ride L1 finality so they can't be
  reorged.

> Cross-references: [`execution-layer.md`](execution-layer.md) (Phase 1/2, RISC-V VM, PQ proof system),
> [`rolling-mode-and-da.md`](rolling-mode-and-da.md) (DA, erasure coding, hash-based DAS, pruning),
> [`quantum-resistance-and-vms.md`](quantum-resistance-and-vms.md) (why proofs/DA must be hash-based),
> `ops/settlement_ops.py` (`settlement_justified` seam, `latest_settled`), `execnode/` (tailing node,
> `maybe_settle`, `h_withdrawal_proof`), `protocol.py` (`RESERVED_RECIPIENTS`, `SETTLE_NUM/DEN`,
> `MAX_BLOB_BYTES_PER_BLOCK`, `HISTORY_RETENTION_BLOCKS`). Settlement 2a + bridge, the `ns` field on
> `settle` and the proof-marker path are implemented; per-`ns` blobs/escrow, a landing validity prover,
> aggregation on the L1 path, and DA hardening are design.
