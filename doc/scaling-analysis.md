# Scaling analysis — will NADO scale, and the fixes

**Status: analysis + change log.** Grounded in the code as of commit-time. Verdict:
NADO scales fine **as a lean settlement base at modest validator counts**, and the
separate execution layer (`doc/execution-layer.md`) is the correct throughput answer —
but a deliberately lean L1 still has **two structural walls**, plus several **fixable
implementation bottlenecks**. The distinction is everything: implementation bottlenecks
are optimizations; structural ones need design changes.

## Verdict in one line

For what NADO is today — fair-launch, phone-mineable, low-TPS, modest validator set — it
holds up. As a design meant for high throughput **or a large validator set** in its
current configuration, **no** — and the binding constraint is the product of three things:
**non-aggregatable PQ signatures × O(N) per-epoch on-chain consensus messages × pure-Python
crypto.**

---

## Implementation bottlenecks (fixable without design change)

### 1. Pure-Python ML-DSA — the single biggest throughput cost — ✅ seam + NATIVE BACKEND SHIPPED
`signatures.py` ran ML-DSA-44 via `dilithium-py` (pure Python); signature *verification*
dominates block validation. Native ML-DSA is a 10–100× win — but a blind swap would (a)
break the deliberate "runs on anything / a phone / a 386" pure-Python design goal, and (b)
hit an **interop trap**: the chain (node + browser `@noble/post-quantum`) signs with ML-DSA
**internal** (no context wrapping), while standard native APIs (e.g. liboqs/`oqs`) wrap a
domain-separation context — producing signatures that **won't cross-verify**.

**Shipped:** a **pluggable backend** in `signatures.py`. Default = pure-Python (unchanged,
so phones keep working and the suite stays green). An operator can set
`NADO_PQ_NATIVE_MODULE=<module>` to a native ML-DSA exposing the FIPS-204 *internal*
primitives; it is adopted **only if it passes a startup interop self-test** (cross-verify
against pure-Python both directions), else it falls back loudly. This buys the speed where a
native lib is available **without** sacrificing the pure-Python default or risking a
consensus split. The production path (a native lib exposing *internal* functions, or a
coordinated node+browser migration to external+fixed-ctx ML-DSA) is documented in the
module header.

### 2. O(N²) mempool merge — ✅ FIXED
`memserver.merge_transaction` built `transaction_pool.copy() + tx_buffer.copy() +
user_tx_buffer.copy()` on **every** call just to length-check the cap → O(N) per tx, O(N²)
under flood. **Fixed:** the cap check is now an O(1) sum of the three lengths; the combined
view is built lazily (and without the redundant per-pool `.copy()`, since `+` already yields
a fresh list) only once a tx clears the cheap rejects and actually needs membership /
single-spend. Already-present txs now return a benign `{"result": True, "Already present"}`
(was an implicit `None`), aligning with the fee-exempt-`register` (PoSW recert) "already present =
success" handling.

### 3. Binary wire/storage encoding for signatures — ASSESSED, mostly already handled
ML-DSA-44 carries `public_key` (1312 B) + `signature` (2420 B) per tx, stored as **hex** in
the canonical body (~7.5 KB hex/tx). But: block bodies are already `zstd(msgpack)`
(`ops/block_ops.py`) and block transport uses msgpack, so **zstd already recovers most of
the hex 2× at rest and on the wire**. The remaining win — raw bytes in the *canonical* tx
body — is **consensus-bound** (the txid hashes the body) and browser-reproducibility-bound,
so changing it is a real consensus change for modest marginal benefit. **Recommendation: do
not change the canonical encoding;** the cheap win is already in place.

### 4. Idle-account GC — see `doc/rolling-mode-and-da.md` (consensus-critical)
Idle-account GC is **IMPLEMENTED** (`ops/gc_ops.py` — deterministic in-block sweeps at epoch boundaries; see rolling-mode-and-da.md §3); presence itself is now self-bounding — the old per-epoch
heartbeat rows are gone, replaced by the device-attested **recert lease** (`recerts` / `recert_by_epoch`), which
an identity must renew each lease (36 h–7 days by device class, `LEASE_EPOCHS_BY_CLASS`) or lapse — and idle **account-row** GC is now shipped (`ops/gc_ops.py`).
Pruning an account row changes the **state root**, so it must be deterministic and applied identically
by every node *inside block processing* — not a local maintenance sweep, which would fork
the chain. It is therefore designed (not blind-wired) as the state-pruning section of
`doc/rolling-mode-and-da.md`.

---

## Structural bottlenecks (need design, not just optimization)

### A. PQ signatures don't aggregate
Ethereum compresses thousands of attestations into one BLS signature. **ML-DSA has no
aggregation** — every attestation/recert/vote is a full ~3.7 KB signature, stored and
verified individually. PQ security and BLS-style compression are fundamentally at odds, and
NADO correctly chose PQ. There is no drop-in fix; the escape is §B — and it is now IMPLEMENTED
(the merged committee-gated `duty` tx, [consensus-aggregation.md](consensus-aggregation.md)).

### B. Consensus emits O(N) on-chain messages per epoch — ✅ FIXED (merged committee-gated `duty`)
**Was:** every bonded validator broadcast **1 attestation + 1 commit + 1 reveal per epoch**, so ~3N
full PQ-signed pure-consensus txs/epoch, each pure-Python-verified, competing with user payments —
`O(N) messages × non-aggregatable PQ sig × pure-Python verify`, the scaling envelope (30k+ overhead
txs/epoch at 10k validators).
**Now** (`loops/validator_duties.py maybe_epoch_duty`, [consensus-aggregation.md](consensus-aggregation.md)):
the three duties merge into ONE fee-exempt `duty` tx (3N → N), and only a beacon-sampled,
stake-weighted **duty committee** of `DUTY_COMMITTEE_SEATS` (128) posts them (N → O(seats), constant
in N). FFG justification counts committee seats, so the seat supermajority IS a stake supermajority.
Combined with the native verify backend (§1), consensus overhead is now constant-count + fast-verify.

(The OPEN lane is **no longer** a per-epoch cost. The old per-epoch heartbeat tx was removed:
OPEN-lane presence is now a renewable device-attested **recert lease** (`register` tx), renewed only once per
lease (36 h–7 days by device class), so the open-lane message load amortizes to ≈ N_open / lease-epochs
per epoch — negligible next to the bonded ~3N. The dominant O(N)-per-epoch term is the bonded
attest/commit/reveal set.)

**The design fix — aggregate the per-epoch consensus load** instead of posting N messages:
- **Presence/attestation root.** Collect recert/attestation signatures off-chain within an epoch;
  commit a **single root** (Merkle root of present/attesting validators + their stake)
  per epoch on-chain, instead of N individual txs. Validators gossip their signed
  presence to an aggregator role; the block commits the root; the heavy per-sig
  verification moves off the critical block-validation path.
- **Or a succinct proof of the threshold.** A single STARK/SNARK proving *"≥⅔ of bonded
  stake attested checkpoint X"* — one proof per epoch replaces N attestation txs. This is
  **the same proving machinery the execution-layer research explores** (`doc/execution-
  layer-vm-research.md`), and is arguably **more valuable applied here, to L1 consensus
  overhead, than to contracts.** It must be PQ-sound (hash-based, no pairing wrapper) — same
  constraint as Phase-2 settlement.
- **Aggregation tier for ML-DSA.** Since ML-DSA can't aggregate natively, the proof-of-
  threshold approach is the PQ-compatible substitute for BLS aggregation: prove the set of
  valid signatures once, rather than verify N of them on every node.

**IMPLEMENTED** ([consensus-aggregation.md](consensus-aggregation.md)): NADO ships §B's aggregation as
the **merged, committee-gated `duty` tx**. A validator's FFG attest + RANDAO commit + reveal ride in ONE
fee-exempt signed tx (3N → N), and only a beacon-sampled, stake-weighted **duty committee** of
`DUTY_COMMITTEE_SEATS` (128) may post them (N → O(seats), constant in validator count); FFG justification
counts committee seats, so the seat quorum converges on the stake quorum. Plus §A's constant factor: the
**native Rust ML-DSA verify backend** (`native/mldsa44`, ~55× faster verify, self-test-gated so it can never
split consensus). A succinct proof-of-threshold (one STARK replacing the ≤128 attestations) is the remaining
optional step — the committee already bounds the cost to a constant.

### C. Unbounded free-lane state — ✅ BOUNDED (idle-account GC shipped)
OPEN-lane `register` (recert) txs are fee-exempt and used to create permanent account state.
Now bounded by the deterministic in-block idle-account GC (`ops/gc_ops.py`, §4 /
`doc/rolling-mode-and-da.md` §3): trivially-empty docs sweep at `GC_IDLE_EPOCHS`, recert rows at
`RECERT_HISTORY_EPOCHS`, revert-safe, snapshot-root-identical on every node.

---

## What's already fine

- Block cadence is config-driven (`block_time` default 6 s, `EPOCH_LENGTH=60`) — headroom,
  not a bottleneck.
- LMDB single-atomic-`write_txn` per block is a sound commit model (no write-amplification
  pathology); block bodies are `zstd(codec)` records in append-only segment files
  (`ops/segment_store.py` — ~300 files/year, not one inode per block).
- Snapshot bootstrap exists (`snapshot_ops`, state-only `accounts.db` + Merkle `state_root`,
  80% peer quorum) so new nodes don't replay from genesis — the seed of rolling mode.
- The execution-layer plan correctly means L1 never has to be a high-TPS machine.

## Shipped 2026-07-12 (hot-path + state-growth pass)

- **Registry scans cached per committed-write generation** — `get_bonded_registry` /
  `get_open_registry` no longer full-scan the accounts table ~5× per produced/verified block
  (and per `/mining_status` poll); any LMDB commit invalidates, in-txn reads bypass.
- **Per-second mempool hashing is O(1) between pool changes** — the consensus loop's
  `transaction_pool_hash` / `upcoming_block_hash` are cached on pool identity+length
  (+ tip hash + write generation), instead of sorting + canonical-serializing the whole
  pool twice a second forever.
- **Mempool SET RECONCILIATION** — divergent peers exchange txid lists (`/transaction_ids`)
  and fetch only missing bodies (`POST /transactions_by_id`), replacing the
  O(peers × pool)/s full-pool re-download (~100× with ~7 KB ML-DSA txs).
- **Segment block store** — one inode per block → ~300 append-only files/year; whole-segment
  reclamation under rolling mode (see storage.md).
- **Idle-account GC** (§C above) and **exec-layer state-root growth bounds** (claimed exits +
  consumed outbox messages GC'd on their finalized L1 claims; field-nullifier set committed
  as one digest leaf) — with the exec **settled-checkpoint bootstrap** replacing genesis
  replay for cold exec nodes.

## Priority order

1. ~~**Native ML-DSA**~~ **DONE** — the native Rust backend (`native/mldsa44`, ~55× faster verify,
   interop-self-test-gated) ships; install.sh builds it on request.
2. ~~**Attack the O(N) consensus load** (§B / #2)~~ **DONE** — merged committee-gated `duty` tx
   (3N → O(seats)); succinct PQ proof-of-threshold is the optional further step.
3. ~~Binary encoding (#3)~~ — already handled by zstd; canonical change not worth the
   consensus risk.
4. **Idle-account GC + rolling history pruning** (#4 / §C) — `doc/rolling-mode-and-da.md`.
5. **Mempool O(N²)** — fixed (#5).

> Cross-references: `doc/execution-layer.md`, `doc/execution-layer-vm-research.md`,
> `doc/rolling-mode-and-da.md`, `doc/quantum-resistance-and-vms.md`, `signatures.py`
> (PQ backend seam), `loops/validator_duties.py` (per-epoch consensus txs).
