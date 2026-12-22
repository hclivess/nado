# NADO: A Phone-Mineable, Fair-Launch, Post-Quantum Lightweight Blockchain

**2026, provisional draft.**

> **PROVISIONAL NOTICE.** This document is a provisional whitepaper for the NADO
> relaunch. It describes a design that is partly implemented and partly planned.
> Sections explicitly distinguish what is **live in code today** from what is
> **designed but not yet wired**. All numeric parameters are taken from
> `protocol.py`, the consensus source of truth, but are themselves marked
> *PROVISIONAL — simulate before lock-in* in code and may change before mainnet.
> NADO in its current form is a **testnet-stage alpha, not open-value-mainnet-safe**.
> Both waves of the consensus hardening plan **are now implemented**: the first wave
> (objective stake-weighted heaviest-chain fork-choice, an enforced finality floor,
> a grind-proof `cumulative_weight` header, a fail-loud epoch beacon, a detached
> optional winner block signature, and pubkey-once) **plus** the second wave —
> **equivocation slashing** (block-authorship *and* FFG-attestation double-votes),
> **enforced FFG stake-attested finality**, and a
> **commit-reveal RANDAO** mixed into the live beacon. A subsequent **adversarial
> security audit** (Section 7.4, `doc/security-audit.md`) found and **fixed every
> exploitable issue** it surfaced and confirmed the safety core sound, and the
> **unbond timelock is now enforced** (Section 4.4). Two honest caveats remain:
> (1) the **multi-node, epoch-crossing** behaviour of FFG and RANDAO is only
> *lightly exercised* empirically (unit-tested for correctness; the ~6 s/block
> cadence makes crossing 120+ blocks slow), and (2) a subset of **eclipse hardening**
> (ASN-level peer diversity, pinned multi-seed bootstrap, snapshot-bootstrap binding
> to a finalized signed checkpoint) is **still genuinely planned/post-launch**.
> Do not deploy this software to secure value of consequence yet. There is **no
> hardfork concern** — mainnet is not live. Where the older design docs
> (`doc/economics.md`, `doc/security-review.md`, `doc/mining.md`,
> `doc/determinism-and-chain-id.md`) disagree with this paper, the **code** is
> authoritative and those docs are known to be stale.

---

## Abstract

NADO is a lightweight blockchain built around a **seamless, one-click experience**:
every node serves a single **zero-install browser client** — **wallet, block
explorer, miner, and alias manager in one** — at its root URL, so full interaction
with the chain is one tap away from *any* device (a phone, a laptop, a kiosk), with
no app, no sync, and no seed ceremony. Under that surface, NADO is designed so that
an ordinary phone, running that pure-browser client with no full node, can
participate in block production for zero capital, on a fair launch with no premine,
secured by post-quantum signatures. It replaces grindable, hash-race mining with a **deterministic,
beacon-keyed weighted draw**: for each slot exactly one hash decides the
producer, so there is no nonce grinding and faster hardware confers no advantage
(ASIC/GPU-irrelevant). Production is split into two lanes per epoch — an **OPEN**
lane that anyone can win with zero coins, and a **BONDED** lane won in proportion
to locked, refundable stake. Because the lane split permutes *slot indices*
rather than per-identity weight, the zero-capital lane is a fixed fraction of
blocks (currently 30%) regardless of how many identities register, giving a
*population-independent* structural Sybil ceiling. Coins enter circulation only
through block rewards (a flat base subsidy plus a capped, fee-weighted elastic
term). A bonded block is winner-take-all (90/10 producer/treasury); an open block
pays a small producer tip and redistributes most of its reward as a **presence
dividend** — a steady, fidelity-weighted stream to *everyone mining the open lane*,
accrued off-L1 and collected on demand — so participation, not a rare jackpot, is
what an open miner feels. Consensus hashing is over canonical JSON so a vendored-crypto browser
client reproduces addresses, transaction IDs, and verification byte-for-byte.
Derived state lives in a single schemaless, memory-mapped, ACID **LMDB** key-value
store. Beyond payments, a **provable zkVM execution layer** settles to L1 against a
bonded-stake-quorum-justified state root and already runs a real ecosystem — **~20
provably-fair on-chain games**, a **shielded private-transfer pool**, and
**end-to-end-encrypted on-chain messaging** — with STARK-provable execution and single-proof
settlement built behind the same settlement predicate (Sections 6, 8). Both waves of
consensus hardening are now **live in code**: objective
stake-weighted fork-choice, an enforced finality floor, a grind-proof chain-weight
header, a fail-loud beacon, a detached optional winner signature, and pubkey-once,
**plus** equivocation slashing (block-authorship *and* FFG-attestation double-votes),
an enforced FFG stake-attested finality layer, and a commit-reveal RANDAO mixed into
the beacon. This paper documents the live
mechanism and is explicit about the two honest caveats that remain — the lightly-
exercised cross-epoch behaviour of FFG/RANDAO, and the post-launch eclipse-hardening
subset that is still unbuilt.

---

## 1. Motivation

Most "anyone-can-mine" claims fail in one of four ways: mining is captured by
specialized hardware; launches are not fair (premines, insider allocations);
the cryptography is not quantum-resistant; or a "light" client still depends on
trusted infrastructure. NADO targets all four simultaneously — and adds a fifth,
first-class goal: **the whole experience must be seamless.**

- **Seamless — one client, any device, one tap.** The chain should not feel like
  infrastructure. Every node serves, at its root URL, a **single browser page that
  is at once the wallet, the block explorer, the miner, and the alias manager** —
  no install, no extension, no full node, no account signup. Open the link on a
  phone and you can generate a post-quantum wallet, mine, send/receive, register a
  human-readable **alias** to receive to a name instead of a 49-char address,
  browse blocks and accounts, and see the live network — and, by design, **interact
  with contracts** (the separate execution layer, §Roadmap) — all in one place, all
  reproduced byte-for-byte in the browser. **Full interaction with the chain, one
  click away, from anything with a browser.** This is the organizing principle the
  rest of the design serves.

  Contrast a browser-extension wallet (MetaMask and its kin): it only *holds keys*,
  cannot mine, and gates every first action behind install-the-extension, back-up-a-
  seed, buy-gas, connect-to-a-dApp, switch-networks. NADO collapses that funnel to a
  URL. And because the whole thing is one shareable page with no install step,
  **onboarding is sending a link**: drop it in a group chat and whoever opens it is
  immediately a full participant — mining, transacting, resolving aliases — who can
  share it onward. The distance from "hears about it" to "is mining on it" is one tap;
  a single classroom becomes a school. Lowering the barrier to entry to a shared URL,
  and letting the network effect run, is a first-class design goal, not an afterthought.
- **Phone-mineable.** Block production is decided by a single hash per slot over
  a public beacon, not by a hash race. There is nothing to grind, so a phone
  competes on equal terms with a datacenter. A winner is credited *by address*,
  so a phone can win a slot while offline and a relay can assemble the block on
  its behalf.
- **Fair launch, no premine.** Genesis mints **zero** coins. There is no founder
  balance and no treasury seed; the chain bootstraps purely through the open
  mining lane.
- **Post-quantum.** Every signature is a NIST post-quantum standard, never
  elliptic-curve: ML-DSA-44/65/87 (FIPS 204, lattice-based) or SLH-DSA-128s/128f
  (FIPS 205, hash-based), chosen per account; new wallets make SLH-DSA-128f keys.
  Every transaction type takes every scheme. Nodes verify natively (Rust) and the
  browser signs with `@noble/post-quantum`, cross-validated byte for byte. The
  execution layer's proofs are Stwo Circle STARKs — hash-based too.
- **Lightweight and reproducible.** All consensus-hashed structures are integers
  and strings serialized as canonical JSON, so a browser client with BigInt-aware
  serialization reproduces every consensus byte. State is a single schemaless,
  memory-mapped key-value index (LMDB); block bodies are compact compressed blobs.

NADO was started by **hclivess** (GitHub: <https://github.com/hclivess/nado>, first commit
2022-07-31). The current network is a relaunch of that project; its name is the
`chain_id` field of any node's `/status`. There is no live legacy network to migrate. A rule change on
the running chain takes effect at an **activation height**: every such gate is written
`H if CHAIN_GENERATION == <live generation> else 1`, so the live chain switches at block `H` (set far enough out for
the whole fleet to update first, and blocks below it replay under the old rule) while a relaunched chain has the rule
from block 1. Every gate is listed in the GATE LEDGER in `protocol.py` and in `doc/reroll.md`.

---

## 2. Two-Lane Diligence Mining

### 2.1 Epochs, slots, and lanes

Time is divided into **epochs** of `EPOCH_LENGTH = 60` slots. Each epoch is
keyed by a per-epoch **beacon** (Section 3). Within an epoch, the 60 slots are
partitioned into two lanes:

- the **OPEN lane** — `K_OPEN = 18` slots (~30%), winnable by any registered,
  present identity for **zero capital**; and
- the **BONDED lane** — the remaining 48 slots, won in proportion to locked,
  refundable stake.

`lane_of()` assigns each slot to a lane by a **beacon-keyed permutation of slot
indices**: it ranks slots by `blake2b([beacon, "lane", j])` and labels the
`K_OPEN` lowest-ranked slots OPEN, the rest BONDED. *(implemented —
`ops/mining_ops.py`)*

### 2.2 The Sybil bound is structural and population-independent

The key property is that the split is over **slot indices, not per-identity
weight**. There are exactly `K_OPEN` open slots per epoch no matter how many
identities register. A zero-capital botnet of a million identities still cannot
win more than `OPEN_BPS = 3000` basis points (30%) of blocks. The Sybil defense
is therefore the **lane cap itself**, a fixed structural ceiling, not a puzzle
difficulty or an economic cost. `OPEN_BPS` is the project's central security
dial. *(implemented)*

### 2.3 No hash race: ASIC/GPU-irrelevance via draw-not-race

For a given slot, once the lane is fixed, a **single** `blake2b` hash over
`[beacon, slot]` selects the winner from that lane's registry via a
cumulative-weight band walk over canonically sorted addresses (Section 3.1).
There is **no multi-attempt hash race and no nonce grinding** — one hash decides
each slot. Consequently, faster hashing hardware confers *no advantage*: the
design is ASIC/GPU-irrelevant by construction, and the same draw is trivially
reproducible by a browser client. *(implemented)*

### 2.4 OPEN lane: free entry, diligence-weighted

Open-lane participation costs no coins. An identity:

1. **Registers** with a **hardware device attestation** — a `register` tx carries a statement from a real
   device (an Android hardware-backed key, a TPM, a Ledger or a Trezor) over a challenge bound to
   `sender ‖ hash(block[max_block − POSW_ANCHOR_OFFSET])`, a *finalized* anchor, verified in consensus by the
   native attestation kernel against **pinned vendor roots** (`ops/transaction_ops._validate_register`,
   [device-attestation.md](device-attestation.md)). One device binds one identity (the binding key is the
   per-device certificate, so a cloned certificate is never a second identity). A VM, an emulator, a virtual
   TPM or a desktop without hardware cannot attest. *(implemented — this replaced the earlier sequential
   PoSW and its rate-adaptive difficulty at the betanet-7 reroll; `posw` fields are ignored by validation.)*

   Registration is a **renewable presence lease**: a recert grants open-lane eligibility for the lease of its
   device class (`LEASE_EPOCHS_BY_CLASS`: 360 epochs ≈ 36 h for an Android key, 1680 epochs ≈ 7 days for a
   TPM or hardware wallet), recorded in a revert-safe `recerts` store; `get_open_registry` requires a recert
   within the lease. This converts a one-time entry into a **continuous per-identity upkeep** — every mask
   needs a real device and a renewal every lease. The structural `OPEN_BPS` lane cap remains the *hard*
   Sybil bound. *(implemented)*
The recert is the **single presence signal — there is no separate heartbeat.** `get_open_registry` includes
an identity iff it has a recert within its lease, derived from a revert-safe epoch-keyed index, so a locked
phone keeps its eligibility for the whole lease with no relay, no pre-signed heartbeats and no per-epoch
traffic. *(implemented)*

Continuity **fidelity** is driven by the recert: each *continuous* recert (gap ≤ the lease) adds
`FIDELITY_GAIN`, a lapse halves the streak (never below 1), and it ramps the open-lane weight to full over `FIDELITY_CAP`
consecutive recerts (≈ days) — so a churned/rotated Sybil cannot keep a ramp it stopped paying for.
*(implemented)*

> **Why no separate per-epoch heartbeat? (superseded design.)** An earlier design had one. But once the lease
> covers the whole ~1-day AFK window, a per-epoch heartbeat is co-terminal with the lease and carries
> no information the recert doesn't — it's redundant. Collapsing to one signal is strictly simpler: the recert
> **prices the identity *and* marks presence**, at ~daily granularity. The `OPEN_BPS` lane cap remains the
> hard Sybil bound regardless.

An open identity's selection weight is **capital-free**: a flat floor
`OPEN_BASE_FLOOR = 2` that every present identity always receives (never scaled
to zero), plus a **diligence bonus** that ramps linearly to `OPEN_FID_BONUS = 8`
over `FIDELITY_CAP = 30` consecutive recerts (≈ days of continuous presence) — an
overall range of **2..10**. The open registry reads a real on-chain `fidelity` column,
so this ramp is live. *(implemented)*

> **Continuity is a recert streak** *(implemented — `account_ops.apply_recert`)*. Fidelity
> is a **streak of consecutive recerts**: a recert that is *continuous* with the previous
> one (gap ≤ `POSW_LEASE_EPOCHS`) adds `FIDELITY_GAIN`, while a **lapse halves the streak** (never below 1; it reset it before betanet-5)
> to a single gain. So fidelity measures **continuous** presence, not merely cumulative
> attendance — a churned or rotated identity cannot keep a ramp it stopped renewing.
> Revert-symmetry (byte-identical rollback) is preserved via a revert record storing the
> exact fidelity net, and the recert rows are removed on rollback. It stays a ~10×
> open-weight booster, not the Sybil bound (the `OPEN_BPS` cap is).
>
> *(Superseded: an earlier design decayed fidelity **gradually** per absent epoch via a
> `FIDELITY_DECAY` constant applied inside a per-epoch `heartbeat`. Heartbeats are gone; the
> recert streak now **halves** on a lapse, so `FIDELITY_DECAY` no longer exists.)*

> **Per-IP onboarding budgets — retired (gen 25).** An earlier relay-admission cap priced `register`
> submissions by how close their source IP was to other recent registrants. It was never consensus (an IP
> cannot be one) and was retired with PoSW when registration moved to device attestation; no per-IP
> registration budget survives in the node (`tests/test_sybil_rules.py`). The **hard** Sybil bound remains
> the structural `OPEN_BPS` lane cap.

### 2.5 BONDED lane: split-neutral, whale-capped stake

`bond` and `unbond` transactions move spendable balance into and out of a
non-spendable `bonded` column. Bonded-lane selection weight is:

```
shares = bonded // B_MIN                     (0 below B_MIN; linear, no per-identity cap since 2026-08-25)
```

with `B_MIN = 10 NADO` per share and no per-identity cap. Two consequences:

- **Split-neutral.** Sharding capital across many addresses gives *zero*
  advantage — weight depends only on total bonded capital.
- **No per-identity cap.** The former `BOND_CAP`/`MAX_SHARES` (1,000 NADO / 100 shares) was removed
  2026-08-25: it was per key, so a second key restored linear weight; finality safety assumes 2/3 honest
  *stake* regardless of key count; it bound only honest single-key miners.

> **Bonded time-ramp (sudden-whale defense, implemented).** A freshly-bonded identity
> does **not** receive full producer weight immediately: its **producer-selection** weight
> ramps 0 → full over `BOND_RAMP_EPOCHS = 30`, keyed by a stake-weighted bond age
> (`bond_since`), so a whale that suddenly bonds a majority cannot control the very next
> epoch (Section 4.5, [`doc/takeover-resistance.md`](takeover-resistance.md)). This ramp is
> applied **only to the producer draw** — `total_bonded_shares` (fork-choice weight and the
> FFG/settlement quorum) stays ramp-free, so finality is never tenure-dependent. Separately,
> `get_bonded_registry` still passes `fidelity = None` to `selection_shares`, so the *older*
> per-identity **fidelity** ramp remains dormant on the bonded lane — the live time-dimension
> defense there is the `bond_since` producer ramp above. *(implemented)*

> **Bonded lane + FFG finality — now active (10-NADO entry).** With `B_MIN` at the old 1,000-NADO
> level no fair-launch miner could grind enough to reach the bonding threshold, so the bonded registry
> sat **empty** and every block fell back to the zero-stake OPEN lane — no economic weight behind
> blocks. Lowering `B_MIN` to **10 NADO** (the `BOND_CAP`/`MAX_SHARES` per-identity cap of that time was removed 2026-08-25)
> made the threshold reachable for an ordinary miner, and the registry populated immediately: blocks now
> produce on the **bonded lane** in stake-weighted proportion. Each lane carries distinct security — the
> OPEN lane is Sybil-capped *presence*, the BONDED lane is stake-weighted *capital* that both draws
> producers (this section) and backs finality. **Both** equivocation types are slashable: block-authorship
> (two signed blocks at the same height+parent) and **FFG-attestation** (two conflicting `attest` txs for
> one epoch) feed one portable double-sign proof (#15). **FFG** stake-attested epoch checkpoints —
> justifying at a strict **>2/3** quorum over the *active* bonded set (#6) — are now **enforced**: a
> finalized checkpoint is folded into the persisted rollback floor, so a >2/3-attested checkpoint is
> **objectively un-reorgable** (remote sync cannot adopt a conflicting heavier chain) rather than merely
> observed. **Honest scope (unchanged):** FFG does **not** reduce confirmation latency, and it normally
> *trails* the depth floor. Confirmation finality remains the depth-based floor
> `max(prev, tip − FINALITY_DEPTH)` (**~45 blocks**, #17); FFG is **epoch-granular** (`EPOCH_LENGTH = 60`)
> objective/long-range finality layered *on top of* the fast subjective floor, never a speedup, and it can
> never stall the chain — its quorum denominator is the **active** bonded set (an **inactivity leak**:
> validators dark for `INACTIVITY_WINDOW = 3` epochs lose their finality *vote*, not their bond), so a live
> attesting majority always finalizes (Sections 7.2–7.3). *(implemented)*

### 2.6 Empty-lane policy (one-directional, fail-closed)

If an OPEN slot has an empty open lane, it **falls back to the BONDED lane** (the
safe capital lane over-produces). If a BONDED slot has an empty bonded lane, it
is **skipped — never falling back to OPEN**. This asymmetry preserves the
`OPEN_BPS` ceiling: the free lane can never absorb bonded slots. *(implemented —
`select_producer_two_lane`)*

---

## 3. Producer Selection and Randomness

### 3.1 The deterministic weighted draw

For a slot, the winner is chosen by:

```
draw   = int(blake2b_hash([beacon, slot]), 16) % total_weight
winner = the address whose cumulative-weight band contains `draw`,
         walking addresses in canonical sorted order
```

This is a single integer-only computation over a public beacon — no signatures
feed the randomness, no grinding is possible, and any full node or browser client
reproduces the same winner. *(implemented — `_weighted_draw`)*

Selection integrity in the live system rests on **deterministic recomputation,
not a producer signature**: every verifier recomputes the winner from committed
parent state and the epoch beacon. A winner *may* additionally attach a **detached,
optional** ML-DSA signature (Section 7.2, #15), but that signature lives **outside**
the hashed block body and the validity/weight/reward path — it is never required, so
"win while offline" is preserved and block integrity never depends on it.

### 3.2 The live epoch beacon (finalized anchor + commit-reveal RANDAO)

The live beacon is **grind-resistant**, and now mixes a commit-reveal RANDAO into
the finalized anchor:

- Epochs 0–1 use a fixed `GENESIS_BEACON = blake2b_hash(["nado-genesis-beacon",
  CHAIN_ID])`.
- Epoch ≥ 2 mixes `GENESIS_BEACON` with the hash of the **first block of the
  previous epoch** (a deeply finalized, non-parent anchor at least one epoch back)
  **and the bonded validators' revealed RANDAO secrets for this epoch**:
  `epoch_beacon(E) = compute_beacon(GENESIS_BEACON, [anchor] + reveals)`. With **zero
  reveals** it falls back to the anchor-only value (liveness). Per-slot rotation comes
  from hashing `[beacon, slot]`.

Anchoring to a finalized prior-epoch block (rather than the parent block hash)
closes the grindable-seed weakness (audit item M6): a producer cannot grind the
parent hash to bias its own selection. Mixing in the reveals means **no single
anchor-producer controls the beacon** either (Section 3.3). The mix keeps the anchor
and is **non-recursive** (it does not chain `epoch_beacon(E−1)`), which keeps the
beacon snapshot-safe and the reveals immutable by the time block `E*EPOCH_LENGTH`
first needs it. *(implemented — `epoch_beacon`, `compute_beacon`)*

> **Now fail-loud.** `epoch_beacon` previously *silently* fell back to
> `GENESIS_BEACON` when the anchor block was missing locally — a consensus-split /
> eclipse hazard, since an under-synced node would draw a different producer set for
> the whole epoch. It now **raises instead of substituting** (a missing finalized
> anchor means this node is under-synced and must resync). The anchor is also kept
> un-reorgable by the **enforced** ordering `max_rollbacks (10) < FINALITY_DEPTH (12)
> < EPOCH_LENGTH (60)` (Section 7), so it is finalized before any epoch it governs
> goes live. *(implemented)*

### 3.3 Commit-reveal RANDAO (now wired into the live beacon)

The on-chain **commit-reveal RANDAO** is now wired (`#7`). Bonded validators publish
a `commit` (a secret's hash) in epoch **E−2** and a `reveal` (the secret) inside
epoch **E−1's finalized window** (the reveal's `target_block` is bounded to
`≤ E*EPOCH_LENGTH − FINALITY_DEPTH − 1`, so the seed is immutable before epoch E
begins). Both are fee-exempt, zero-amount transactions from bonded senders only;
`reveal` must open the sender's own prior `commit` (`beacon_commitment(secret) ==
commitment`), and `commit`/`reveal` are `UNIQUE(sender, target_epoch)`. The recorded
reveals are mixed into `epoch_beacon(E)` (Section 3.2), reveal-order-independent
because `compute_beacon` sorts its inputs. With zero reveals the beacon still advances
on the anchor alone (**liveness preserved**). Committing *before* the seeded beacon is
revealed kills just-in-time grinding, and because the fork-choice weight is already
**beacon-independent** (Section 7.2), a withholder cannot gain fork leverage by
declining to reveal. *(implemented — `commit`/`reveal` txns, `reflect_transaction`,
`compute_beacon`)*

**RANDAO participation is VOLUNTARY** (`RANDAO_ENFORCED = False` in `protocol.py`,
policy set 2026-07-06): every reveal that lands strengthens the beacon, but skipping
the duty costs nothing and the bonded-lane draw runs over the full registry. The
enforcement machinery (`randao_eligible_bonded`: the bonded-lane draw for epoch E only
admits validators that **revealed** their committed secret for E, applied identically
at candidate production, relay rebuild, and `validate_block_producer`) is implemented,
deterministic and replay-safe, unit-tested, and kept behind the flag — a mandatory
policy was briefly adopted (2026-07-05) and reverted for **scalability**: it forces
O(validators) commit+reveal transactions every epoch and makes bonded rewards hinge on
tx-inclusion latency, so beacon bookkeeping would crowd out user transactions as the
validator set grows. Under either policy: an all-withheld epoch still advances the
beacon on the anchor alone; fork-choice weight and the FFG/settlement quorums stay on
the **full** registry, so withholding can neither move fork-choice nor stall finality.
Both the node (`maybe_randao`, with in-window commit retry) and the browser interface
(for a bonded wallet, while its tab is open) contribute automatically.

> **Honest caveat.** The RANDAO primitives, the commit/reveal validation, recording,
> revert and snapshot paths, and the (flag-gated) eligibility filter are unit-tested for
> correctness (incl. reorg symmetry and the all-withheld → open-fallback path), but the
> **multi-node, epoch-crossing** dynamics (a commit in E−2, a reveal in E−1, the secret
> influencing E's draw) are only **lightly exercised** empirically. The remaining
> residual is the classic last-revealer bit: `m` colluding withholders choose among up
> to `2^m` beacon outcomes, each priced at `m` epochs of forfeited production and
> defeated whenever ≥1 honest secret is revealed after the anchor. *(implemented)*

---

## 4. Economics

`protocol.py` is the economic source of truth. All amounts are integers in raw
units where `1 NADO = DENOMINATION = 1e10` raw. A value that changes on the running chain does so at an
activation height (section 1, the GATE LEDGER in `protocol.py`); the values below are the ones in force now.

### 4.1 No premine

Genesis mints **zero** coins: `TREASURY_GENESIS = 0`. There is no founder
allocation and no treasury seed. The chain bootstraps purely through the open
mining lane — register for free, earn the base subsidy from block 1. *(implemented)*

> The testnet path may *seed bonded/open accounts* off-chain (from local files
> or env), but this does **not** alter the genesis block hash and is **not** a
> coin allocation: `TREASURY_GENESIS` stays 0. Account seeding must not be
> conflated with a balance premine.

### 4.2 Per-block reward: flat base × bond-elastic multiplier

The block reward is a **flat base subsidy scaled by a bond-elastic multiplier** —
**fee-independent**, with no fee-averaging term and no `REWARD_CAP` (both removed):

    minted = BASE_SUBSIDY · m(r)            # m(r) ∈ [m_min, 1], r = bonded / total_supply

- `BASE_SUBSIDY = 0.1 NADO/block` (~1,440 NADO/day at 6 s); since `m(r) ≤ 1` this is
  the **maximum** emission per block. Without it a no-premine chain would deadlock
  (0 coins → nothing to bond → no producers), so the floor `m_min·BASE_SUBSIDY ≈ 0.015
  NADO` is the fair-launch engine and the perpetual disinflationary tail.
- `m(r)` (`bond_elastic_mult_bps`, tuned `M_MIN=0.15, k=4`) **shrinks** emission as the
  bonded ratio rises — a better-secured chain mints less ("super hard money"). It is
  recomputed and enforced deterministically from committed state, so full and
  pruned/snapshot nodes agree. *(implemented; see [bond-elastic-emission.md](bond-elastic-emission.md))*

> `BASE_SUBSIDY` and the `m(r)` shape are *tunable*; **no halving schedule exists** —
> emission is a perpetual bond-elastic floor, not a scheduled decay. *(by design)*

### 4.3 Treasury tax + the lane-aware split

A **BONDED**-lane block is split **90% producer / 10% treasury** (`TREASURY_BPS =
1000`), winner-take-all. An **OPEN**-lane block is split **three ways**: a small
producer **tip** (`OPEN_TIP_BPS = 2000`, 20%), the treasury's 10%, and the rest
(~70%) into the **presence-dividend pool** (§4.4). `split_block_reward` /
`split_open_block_reward` floor the fixed cuts and give the remainder to the last
recipient, so incorporate and rollback subtract identical integers and never
desync (single source: `ops.reward_ops.credit_block_reward`, lane =
`lane_of(n, epoch_beacon(…))`). The treasury is a **reserved, keyless `treasury`
account** (like `dividend`/`bridge`) — **no private key exists for it** — so the
*only* way coins leave it is a quorum-approved spend (§4.3a). It starts empty and
fills only from the per-block cut. *(implemented)*

There is **no hard-coded founder cut**: the maintainer/founder is compensated only by
a **recurring, quorum-approved maintainer grant** (guideline ~1% of treasury inflow,
votable and revocable), so even the maintainer's reward is community-governed rather
than a protocol-level skim (doc/treasury.md §3.7).

### 4.3a Treasury governance: stake-quorum spending + anti-hoard burn *(implemented; doc/treasury.md)*

The treasury is spent **only** by a **2/3 bonded-stake vote** — no founder key, no
multisig; the bonded lane *is* the multisig, reusing the identical
`settlement_justified` quorum as finality. A `treasury_spend` proposal
(`pid = H(recipient, amount, memo, nonce)`) is approved by fee-bearing
`treasury_vote`s from bonded validators and paid out by a `treasury_execute` once
`treasury_justified` holds. Three properties make it safe: **(1)** each approval's
weight is *snapshotted at vote time*, and newly-bonded stake must age
`TREASURY_VOTE_ACTIVATION_EPOCHS` before it counts — so a flash top-up between vote
and execute cannot inflate an approval; **(2)** a per-proposal cap
`TREASURY_MAX_SPEND_BPS` (25 %) of the *current* balance makes the vault
drain-resistant; **(3)** one payout per `pid` (a nullifier), fully revert-symmetric.
An **anti-hoard self-burn** destroys `TREASURY_BURN_BPS` (1 %) of the idle balance
above a floor every `TREASURY_SPEND_PERIOD` (booked into the burned-supply counter,
revert-exact, paused when there is no activated electorate). The economic framing:
the 10 % is emission holders would receive anyway, but a *fully decentralized*
quorum + burn **forces it into the ecosystem — or destroys it**, so it can never
become a hoarded, founder-controlled war chest. Stakers propose and vote from the
wallet's **Quorum tab**. An adversarial 13-agent review found no way to drain it
without a genuine 2/3 quorum.

### 4.4 Presence dividend — open-lane redistribution *(implemented; doc/presence-dividend.md)*

Winner-take-all is a lottery: at populace scale any one open miner wins ~once every
`P` slots, so the lane *feels* empty even while it works. NADO instead pays the open
lane's ~70% pool as a **presence dividend** — a steady stream to **everyone present**,
weighted by fidelity, rather than a rare jackpot. Two hard constraints shape it, and
both are respected:

- **No `O(P)` L1 writes.** The dividend accrues to **one** reserved L1 account
  (`DIVIDEND_POOL`), so L1 stays `O(1)` per block no matter the population. All
  per-miner accounting happens **off-L1** on the execution node, which distributes
  each epoch's pool growth **only among the miners present that epoch** (stop mining
  and you stop accruing), pro-rata by fidelity, remainder carried so no unit is lost.
  The accrual is a **deterministic function of the finalized block stream**: L1 tracks
  the per-epoch pool inflow, and the exec node distributes `inflow(E)` over
  `weights_at_epoch(E)` once per completed epoch — so every node commits the identical
  dividend map regardless of how it batches blocks, which is what lets the layer settle.
- **Not a Sybil faucet.** A flat per-identity payout would reward headcount — exactly
  what the 30% cap, the device-attested lease and fidelity neutralize. Weighting by **fidelity**
  ties the dividend to the *same* continuous-presence signal a Sybil already has to pay
  for (a device-attested recert per mask, every lease), so it inherits the reward-capture bound —
  redistribution changes *who inside the capped 30% gets paid and how smoothly*, never
  its size.

Miners **collect on demand**: a `collect_dividend` blob burns the accrued balance into a
Merkle leaf; once the execution root carrying it is **settled by the bonded quorum**, a
fee-exempt `dividend_withdraw` releases the coins from the pool to the claimant, proven
against the settled root (a dividend nullifier prevents double-claims). Dust never bloats
L1 — it accumulates off-chain and materializes only when swept. The decimal floor is a
non-issue: with 10-decimal `NADO`, the per-miner share stays ≥ 1 raw up to ~1.5 **trillion**
miners, so the real bound is off-L1 bookkeeping, not precision.

### 4.5 Bonding, whale dampening, and fees

- **Bonding** is refundable locked stake: `bond` debits `amount + fee` from
  spendable balance and adds `amount` to the non-spendable `bonded` column.
  Releasing it is a **two-step, timelocked** flow (see "Unbond timelock"
  below), not an instant reversal. A guarded UPDATE keeps `bonded` non-negative
  (fails closed). *(implemented)*
- **Whale dampening (capital).** Selection weight is split-neutral and
  linear in stake (Section 2.5): `bonded // B_MIN`, no per-identity cap (removed
  2026-08-25). *(implemented)*
- **Whale dampening (time) — bonded producer ramp.** A freshly-bonded identity's
  **producer-selection** weight ramps linearly 0 → full over `BOND_RAMP_EPOCHS = 30`,
  keyed by a **stake-weighted bond age** (`bond_since`), so a top-up re-ramps the new
  stake (closing "age a cheap address, then dump") while auto-bond's tiny top-ups barely
  move it. A sudden whale therefore **cannot control the very next epoch** — it must
  accrue selection weight over ~30 epochs. Crucially the ramp is applied **only to the
  producer draw** (`mining_ops.bond_ramp_weight` in `select_producer_two_lane`), never to
  `total_bonded_shares`, so **fork-choice weight and the FFG/settlement quorum stay
  ramp-free — finality is never made tenure-dependent**, and a fresh whale counts its full
  stake toward slashing/finality the instant it bonds (genesis-seeded stake has an unset
  age = fully aged, so the lane never stalls at chain start). *(implemented —
  [`doc/takeover-resistance.md`](takeover-resistance.md), `tests/test_bond_ramp.py`)*
- **Unbond timelock (now enforced).** `BOND_UNLOCK_DELAY = 14400` blocks (one day) is now
  **enforced** via a two-step flow. `unbond` is a **release request**, not an
  instant refund: it records a maturity `release_block = current +
  BOND_UNLOCK_DELAY` and the requested amount, but the coins **stay in the
  `bonded` column and remain slashable**. A separate fee-exempt **`withdraw`**
  transaction then moves the matured amount to spendable balance, and is only
  valid once `target_block >= release_block` and its `data` (`amount`,
  `release_block`) matches the pending request. Keeping the stake bonded through
  the delay is precisely what keeps a **caught equivocator's stake slashable**
  while an unbond is in flight; at most one unbond may be pending per account.
  *(implemented — `unbond`/`withdraw` in `validate_transaction` / `reflect_transaction`)*
- **Fees** are **destroyed**, not paid to producers: they accumulate into each
  block's `cumulative_fees` header (which drives the elastic reward) rather than
  crediting any address. A deterministic integer floor `MIN_TX_FEE = 1000` raw
  applies to ordinary transfers and `bond`. (`register`/recert, `unbond`, and
  `withdraw` are **fee-exempt** — they move no coins out; `unbond`/`withdraw` only
  retime the sender's own stake — as are the reserved consensus/exec txns `slash`,
  `attest`, `commit`, `reveal`, `settle`, `bridge_withdraw`, and `dividend_withdraw`.)
  The legacy `burn` mechanic is entirely removed. *(implemented)*
- **No auto-bond faucet.** Free open-lane presence can never mint bonded stake.
  The only free→capital path is the block subsidy an open miner actually earns —
  itself capped at `OPEN_BPS` (30%). Genesis enforces this with an explicit
  faucet guard. *(implemented)*

### 4.6 Cross-chain atomic swaps (HTLC) *(implemented)*

NADO supports **trustless cross-chain atomic swaps** natively on L1 via
**hash-time-locked contracts** — no bridge, no custodian, no trusted third party.
Three reserved transaction types move coins through a keyless escrow account
(`HTLC_ESCROW = "htlc"`, so locked supply stays fully accounted):

- **`htlc_lock`** debits `amount + fee` from the sender and locks `amount` in escrow
  under a **SHA-256 hashlock** and an **absolute block-height timelock** (`expiry`,
  bounded to `[height + HTLC_MIN_TIMELOCK, height + HTLC_MAX_TIMELOCK]`). The lock's
  txid is its HTLC id.
- **`htlc_claim`** releases the escrow to the named claimant iff the revealed
  `preimage` satisfies `sha256(preimage) == hashlock` **and** the current height is
  still `< expiry`. Revealing the preimage on-chain is the swap's linchpin.
- **`htlc_refund`** lets the original sender reclaim an unclaimed lock **after `expiry`**.

SHA-256 is the cross-chain lingua franca (BTC/ETH HTLCs use the same primitive), so the
**same hashlock works on both chains**: claiming on NADO publishes the preimage, which
the counterparty uses to claim the mirrored lock on the other chain. The block-height
timelock is deterministic across nodes; parties pick expiries so the refund window on
each side is safely ordered (yours strictly later than the counterparty's). HTLC state
lives in a dedicated `htlcs` KV sub-DB and is revert-symmetric like every other
reserved-tx effect. *(implemented — `protocol.py` HTLC section, `ops/`,
`tests/test_htlc.py`)*

### 4.7 Multisig accounts (opt-in M-of-N) *(implemented)*

NADO supports **native M-of-N multisig** with no script language and no on-chain
registration — the address **is** the policy, the way a P2SH hash commits a script:

```
descriptor = {"threshold": M, "members": [sorted member addresses]}
address    = make_address(blake2b(["nado-msig-v1", M, members]))
```

Receiving needs nothing special (fund it like any address). A **spend** carries the
descriptor inside the signed body (committed by the txid) and a **list of member
signatures over the txid** in place of the single signature. Validation re-derives the
sender address from the descriptor (a wrong descriptor derives a different sender, so
the policy is unforgeable), then requires ≥ M valid signatures by **distinct** members,
each bound to its member address exactly like `proof_sender`. Because every entry signs
the txid — which commits recipient, amount, nonce and the descriptor itself — co-signers
sign **independently, in any order, over any channel**, and no signature can be replayed
onto a different spend.

Multisig accounts are **payment accounts only**: reserved recipients (bond, register,
votes, HTLC duties, …) are rejected, so every one-key-one-identity assumption in the
validator set is untouched. Fees pay a per-signature floor (each ~2.4 KB ML-DSA entry
prices the bytes + verification it adds). *(implemented — `ops/multisig_ops.py`,
`tests/test_multisig.py`; clients: Interface Multisig tab, CLI `msig-*`, `/msig_address`)*

---

## 5. Post-Quantum Cryptography and Determinism

NADO's consensus crypto rests on three live pillars.

### 5.1 Post-quantum signatures (ML-DSA and SLH-DSA, every scheme for every transaction)

Every account signs with one of the schemes in `protocol.SIG_SCHEMES_OFFERED`, all
final NIST post-quantum standards: **ML-DSA-44, ML-DSA-65, ML-DSA-87** (FIPS 204,
lattice-based) and **SLH-DSA-SHA2-128s, SLH-DSA-SHA2-128f** (FIPS 205, hash-based —
they rest on nothing but a hash function and survive a break of lattice
cryptography). The wallet makes a new wallet's Main account with **SLH-DSA-128f**;
a wallet made before keeps the scheme it was made with. *(implemented)*

**Every transaction type supports every scheme** (from `SIG_EVERYWHERE_HEIGHT`):
transfers, multisig members and auth keys, registration, bonding, validator duties,
the TPM ceremony and messaging keys. The single exception is `legacy_claim`
(`SIG_ML44_ONLY_AFTER`), because a format-1 address is a slice of an ML-DSA-44 key
and nothing else can prove it. A transaction names its scheme in `alg` (absent means
ML-DSA-44) and `alg` rides in the txid, so the signature binds it; a key the chain
stores for any scheme but ML-DSA-44 is `[alg, pubkey]`. The fee floor scales with
the witness size (Appendix: Constants). Full table and rules: `doc/signature-schemes.md`.

Signatures are handled in `signatures.py` — the algorithm is **not** Ed25519. Nodes
verify natively: ML-DSA-44 through the RustCrypto `ml-dsa` crate
(`nado_pq_native`), the other schemes through `native/pqsig`, each self-tested
at load before it is trusted (a library that fails is never used). Keys use a
**32-byte seed** from which the scheme's public key is deterministically regenerated.
Signing uses **INTERNAL** mode (FIPS 204/205 `*_internal`, no context) with a fresh
hedge, matching `@noble/post-quantum` so a browser client and a node interoperate.
`verify()` returns `False` on any exception (fail-closed). *(implemented)*

Crucially, consensus **only ever checks `verify(sig, pk, msg) == True`, never
signature-byte equality**. Hedged/randomized signatures therefore need not be
reproducible across implementations — only hashes and transaction IDs are
reproduced. Signatures authenticate registrations/reveals and transactions; they are
**deliberately never used as the randomness source** (a malleable
`(R,S)`-style signature would be grindable). *(implemented)*

### 5.2 Canonical serialization and hashing

All consensus hashing/signing inputs are serialized by `canonical_bytes()` =
compact, sorted-key, ASCII JSON with **no floats** (`json.dumps(..,
sort_keys=True, separators=(',',':'), ensure_ascii=True)`), replacing a prior
non-deterministic `repr()` encoding (audit M14). `blake2b_hash` (digest size 32)
hashes those bytes; `blake2b_hash_link(a, b)` hashes the two-element **list**
`[a, b]` (a list, not a tuple, for JSON/browser reproducibility). Because
serialization must be float-free, every consensus integer — amounts, fees,
timestamps, block numbers, rewards, cumulative fees — is a raw integer. A
browser reproduces identical bytes with BigInt-aware `JSON.stringify` over
recursively sorted keys (BigInt is required because raw amounts exceed JS's
`2**53` safe-integer limit). *(implemented)*

### 5.3 Addresses, transactions, and chain binding

- **Address** (format 2) = a 21-byte (42-hex) `blake2b` digest of the **whole** public key (domain
  `DOMAIN_ADDRESS_V2`) + an 8-hex (4-byte) checksum; total 50 chars, no prefix (multisig policy
  accounts carry `msig`). `validate_address` recomputes the checksum. The keyless
  reserved recipients `{bond, unbond, withdraw, register, slash, attest, commit,
  reveal, alias, blob, settle, bridge, bridge_withdraw, dividend, dividend_withdraw,
  htlc, htlc_lock, htlc_claim, htlc_refund}` bypass the checksum rule and are valid only as a
  recipient/target, never as a sender. A transfer's recipient may also be a
  **registered alias** (a human-readable name), resolved to its owner's address at
  apply time (§Aliases / `doc/aliases.md`). *(implemented)*
- **Transaction binding.** `txid = blake2b_hash(canonical body)`, including
  `CHAIN_ID` (the network name, changed at every reroll); the signature is taken over `unhex(txid)`.
  `validate_txid` independently recomputes the txid so any field tamper is
  rejected, and `validate_origin` checks both the signature and
  `make_address(public_key) == sender`. `CHAIN_ID` binding prevents
  cross-chain/pre-relaunch replay (audit M3). *(implemented)*
- **Validation.** The sender must be a real keyed address (`allow_reserved=False`);
  recipient/target must be checksum-valid *or* reserved; `amount` and `fee` must
  be integers (not bool, not float) with `amount >= 0`. Register requires a valid
  **hardware device attestation** (or a signature renewal) over the sender ‖ finalized-anchor
  challenge and is a renewable lease — re-registration (a recert) renews presence for its device
  class's lease; there is **no separate heartbeat transaction**. *(implemented)*

---

## 6. Storage, Serialization, and Clients

NADO separates three concerns that are easy to conflate.

### 6.1 Block bodies (local, non-consensus)

Block bodies are persisted as `zstd(codec)` records in **append-only segment files**
(`blocks/seg-<n>.dat`, 64 MB target, `ops/segment_store.py`) — roughly **300 files per
year** instead of one inode per block, with sequential reads for sync serving. Each
record is crc-guarded and self-describing (it carries its block hash), addressed by a
`hash → (segment, offset, len)` locator in a node-local, snapshot-excluded LMDB sub-DB
(`block_loc`) — a derived, rebuildable index. zstd recovers the ~2x redundancy of hex
signature/pubkey strings (important for PQ-sized signatures). Writes are crash-safe:
a record is appended + fsynced **before** its locator commits (a crash between the two
leaves inert unreferenced bytes, never a resolvable half-write); a torn tail is
truncated at startup; deletion is by **unreferencing** inside the caller's LMDB txn —
an aborted rollback restores the body reference. `child_hash` is not stored: it is
derived from the number→hash index at read time, which stays correct across reorgs by
construction. This on-disk format is **purely local**: the block hash is computed over
**canonical JSON**, never over the stored bytes, so the storage layout can change with
no fork. *(implemented)*

**Rolling mode (opt-in history pruning)** *(implemented, Phase 1)*. A node runs as an
**archive** node by default (`config.archive = true`, keeps every body forever — no
behaviour change) or as a **rolling/pruned** node (`archive = false` / `NADO_ARCHIVE=0`),
which UNREFERENCES finalized bodies older than `HISTORY_RETENTION_BLOCKS` (default 100 800
≈ 1 week at 6 s) while **always keeping** state and the tiny number↔hash indexes; whole
segment files are reclaimed once every body in them is unreferenced, with blob-bearing
bodies copied forward first (contract history stays replayable). The deepest consensus
read of a historical *body* today is rollback (within `FINALITY_DEPTH` of the tip) — the
beacon/FFG read *hashes* from the index, not bodies. `block_ops.prune_block_bodies`
floors retention at `REWARD_WINDOW + FINALITY_DEPTH + 1` internally, so a misconfig can
never break a legal rollback, and prunes incrementally via a `pruned_below` watermark. Since the
index is kept, a pruned node still validates and serves the beacon/FFG lookbacks. This is the
first phase of the rolling-mode + data-availability design ([rolling-mode-and-da.md](rolling-mode-and-da.md)).

### 6.2 State index (one schemaless LMDB key-value store)

Derived state lives in a single **schemaless, memory-mapped, ACID key-value store
(LMDB)** — `ops/kv_ops.py`, which **replaced** the prior SQLite index. There is one
LMDB environment (`index/state/`) with named sub-DBs: `accounts`, `totals`,
`block_by_num`, `block_by_hash`, `tx`, `tx_by_sender`, `tx_by_recipient`,
`recerts`/`recert_by_epoch` (the renewable-presence lease index, which **replaced** the
old `heartbeats` sub-DB), `htlcs`, `bond_since`, `meta` (plus `commits`, `reveals`,
`attestations`, `settlements`, `unbonds`, `aliases`; plus the node-local, snapshot-excluded
`block_loc` body locators and `gc_revert` idle-GC rollback records). Account/state records are
**schemaless codec documents with no columns** (`{balance, produced, bonded, registered, fidelity, …}`), so adding
a field — as the relaunch did with `registered`/`fidelity`/`public_key` — needs **no
DDL and no migration**. Integer keys are 8-byte big-endian so range scans
(`block_by_num`, `recert_by_epoch` lease window, `tx_by_*` history) preserve numeric
order; the `recerts`/`recert_by_epoch`, `tx_by_sender`, and `tx_by_recipient` sub-DBs
are `DUPSORT`, giving auto-deduped multi-value keys (one recert per `(address, epoch)`
enforced for free). `incorporate_block` and `rollback_one_block` wrap **all** of a block's
mutations — account docs, tx index, block index, totals, recerts — in **one**
`env.begin(write=True)` transaction, so a crash leaves a block either fully applied
or not at all; replay is idempotent (`block_already_indexed`), preventing
double-credit. Because LMDB is single-writer + copy-on-write and the document
encoding is canonicalized (deterministic field order), every revert returns a
document **byte-identical** to its pre-apply state. The KV store is a *derived,
rebuildable index* — block bodies and consensus hashing are not touched by it (6.1,
5.2). *(implemented)*

### 6.3 Wire transport vs. consensus preimage

The wire/transport encoding is the portable JSON codec (`ops/codec.py` — it replaced
msgpack, which cannot carry >64-bit integers; the `?compress=` values keep their names),
also used inside the zstd block-sync wire and the local block-body records — **never** as
the hashed preimage, which is always canonical JSON. A `POST /submit_transaction` endpoint was added because an ML-DSA-44
transaction (~7.8 KB) does not fit a GET URL; both GET and POST paths are
rate-limited (Section 7). *(implemented)*

### 6.4 The unified browser client — wallet + explorer + miner + aliases, one page

The seamless-experience principle (§1) is realized in **one** page:
`static/interface.html` + `static/interface.js`, which **every node serves at its root URL
`/`** (a redirect to the client) with no install, no full node, and no account. It
is simultaneously:

- a **wallet** — generate/import a post-quantum key, transfer, bond/unbond, QR +
  `#pay` deep links, history, key-file download, `localStorage` persistence;
- a **miner** — it reproduces the node's canonical encoding and crypto exactly
  (addresses, txids, ML-DSA and SLH-DSA signatures) and obtains the **device attestation** for
  registration from the platform authenticator; it registers and **auto-renews its presence
  lease** just before it lapses, and a relay assembles the crediting block. Because **one
  renewal buys a full lease** (36 h to 7 days by device class), the phone keeps earning while locked with **no heartbeats and no
  pre-signing** — a page left open re-registers itself and mines indefinitely;
- a **block explorer** (the *Explore* tab) — search by address / **alias** / block
  number / block hash / txid, browse recent blocks, and read live network + lane
  stats, all from the node's public JSON API;
- an **alias manager** (the *Aliases* tab) — register a human-readable name that
  resolves to your own address (so others send to `alice` instead of a 49-char
  `ndo…`), transfer it, or free it; and the Send field accepts an alias directly.

Crypto is **vendored** (`./vendor/nado-crypto.js`: blake2b, ML-DSA-44/65/87, SLH-DSA-128s/128f, ML-KEM-768) so it works
offline, with a CDN fallback only if the local bundle is absent; an in-page
self-test asserts byte-equality of the canonical encoding against live-repo vectors
on boot. It also surfaces the **live OPEN and BONDED lane participant counts**
(`/mining_status`) alongside the miner's own bonded shares. There is no separate
explorer deployment and no server-side templating — the single static client, read
byte-for-byte in the browser, *is* the full interface to the chain. *(implemented)*

> **Client caveats.** The private key is stored in browser `localStorage` in
> **plaintext** (explicitly disclosed in the UI). Permissive CORS
> (`Access-Control-Allow-Origin: *`) is emitted **only** by the static-asset
> handler; the JSON RPC endpoints set no CORS headers, so a custom cross-origin
> relay must be same-origin or add CORS itself (the wallet warns about this).
> *(partial)*

The browser is **one client among equals, not a privileged surface**. Every operation — transfer, open-lane
registration (with its device attestation), bond/unbond, alias, treasury propose/vote/execute, presence-dividend
collection, bridge deposit — is an ordinary **signed transaction** submitted to the single public
`/submit_transaction` endpoint; the browser merely constructs and signs it locally. So the same operations are
equally available from a terminal (`scripts/nado_cli.py`, which reuses the identical `construct_*` builders and
signs with the local key) or any script, with **no GUI dependency and no additional trust surface**: the node
validates a CLI transaction byte-for-byte as it validates a browser one. The node further runs the fair-launch
compounding **unattended** — auto-bonding a share of new rewards, auto-collecting its presence dividend, and
(opt-in) auto-renewing its open-lane lease — so a headless server participates fully without a wallet
attached (doc/cli.md). *(implemented)*

### 6.5 The schemaless KV storage migration (done)

The schemaless **LMDB** replacement for the SQLite index — so adding account fields
needs no DDL/migration while keeping one atomic write transaction per block — is
**implemented and live** in `ops/kv_ops.py` (6.2); the migration rationale and the
full sub-DB schema are in `doc/storage-kv-migration.md`. It is built on `py-lmdb`
(the same data model as MDBX, with a safe binding); `map_size` is provisioned large
(16 GiB) and a full map surfaces as a clean error, never corruption. Block bodies and
canonical hashing were explicitly **out of scope** for the migration and are
unchanged. *(implemented)*

---

## 7. Security Model

NADO's security rests on the two-lane selection design plus anti-DoS/anti-Sybil
hygiene. This section is explicit about what is **implemented** versus
**planned**, because the distinction is the difference between testnet-safe and
mainnet-safe. A deep **adversarial security audit** (Section 7.4,
[`doc/security-audit.md`](security-audit.md)) was run across six surfaces; **every
exploitable finding it surfaced is fixed and unit-tested**, and it confirmed the
safety core sound. The fixes are reflected throughout this section.

### 7.1 Threats and current posture

- **Sybil (zero-capital identity flooding).** Bounded *structurally* by the lane
  cap: the open lane is exactly `K_OPEN` slots/epoch regardless of identity count,
  so a free botnet can never exceed `OPEN_BPS` (30%) of blocks. The reward-capture
  bound (`≤ ~30%` of emission for any free/Sybil actor) is proven in
  [`doc/reward-capture-theorem.md`](reward-capture-theorem.md), **machine-checked** by
  `tests/test_open_cap_adversarial.py`, and the full anti-Nyzo takeover argument (the
  cheap lane hard-capped at ~30%, the ~70% bonded lane farm-neutral capital — a coin
  costs a coin to bot or human) is in
  [`doc/takeover-resistance.md`](takeover-resistance.md). **Strong, live.**
- **Grinding (biasing one's own selection).** Removed at the mining layer: one
  hash per slot, no nonce race; selection is seeded by a finalized prior-epoch
  anchor, not the grindable parent hash (audit M6), now **mixed with a commit-reveal
  RANDAO** so no single anchor-producer controls the beacon (Section 3.3). Signatures
  are never the randomness source, and the fork-choice weight is the *total* bonded
  registry weight (not the winner's share), so it is beacon-independent and cannot be
  ground. The beacon is also **fail-loud** (no silent fallback). **Live** (RANDAO
  cross-epoch dynamics only lightly exercised — Section 3.3).
- **Wash-to-mint / reward inflation.** The block reward is **recomputed and
  enforced for equality** in `verify_block` (not merely range-checked), so a
  producer cannot claim an arbitrary reward ≤ cap. **Live.**
- **Reward misattribution.** Fail-closed authorship (Section 7.2). **Live.**
- **DoS.** Per-IP sliding-window rate limits on the unauthenticated
  `/submit_transaction` (**30 requests / 60s**, GET+POST, HTTP 429 over the limit)
  **and** on `/announce_peer` (**10 requests / 60s**, an eclipse-flood throttle); a
  **hard mempool cap** of 150,000 rejects floods (including fee-exempt
  register/recert spam) before OOM. **Live.**
- **SSRF / internal-target seeding.** `check_ip` rejects the node's own IP and all
  non-globally-routable addresses (loopback, RFC1918, link-local, reserved,
  multicast, unspecified). The `NADO_TESTNET` env var bypasses this and the
  public-IP lookup and **must never be set on mainnet**. **Live but not uniformly
  applied** before all outbound probes (see 7.3). *(partial)*
- **51% / rollback / long-range / eclipse.** **Substantially hardened, not fully
  solved.** The fork-choice is the **objective stake-weighted heaviest chain** (peer
  IPs/trust carry zero weight), an **enforced finality floor** refuses to reorg below
  `tip − FINALITY_DEPTH`, and an **enforced FFG** stake-attested finality layer folds the
  stronger >2/3-bonded finalized checkpoint into that floor, making it objectively
  un-reorgable (Section 7.2). The depth floor is additionally **corroboration-gated**: it
  advances only while the peer-majority tip lies on the node's own canonical chain, so a
  node that briefly loses the majority and keeps producing does **not** self-finalize its
  minority fork (which would wedge it permanently below its own floor); and a node already
  wedged escalates, after a few failed weight-selected re-anchors, to re-anchor onto the
  strictly-heaviest chain even below its snapshot floor (every tail block re-verified). So a
  zero-bond Sybil/IP fleet cannot reorg honest nodes, a long-range reorg is capped
  below one epoch, and a partitioned honest node self-heals rather than wedging. What remains
  is a **subset of eclipse hardening** (ASN-level
  diversity, pinned multi-seed bootstrap, snapshot-bootstrap binding — 7.2–7.3), and
  the cross-epoch behaviour of FFG is only lightly exercised, so this paper does not
  yet claim complete 51%/eclipse resistance.

### 7.2 Implemented vs. Planned (consensus integrity)

**Implemented (live in production and verification paths):**

- **Two-lane producer selection** (`select_producer_two_lane`) wired into both
  block production (`get_block_candidate` / `rebuild_block`) and verification.
- **Structural Sybil bound** (lane cap) and **one-directional fail-closed
  empty-lane policy**.
- **Deterministic-winner fail-closed authorship.** `validate_block_producer`,
  called inside `verify_block` *before* `incorporate_block`, recomputes the
  two-lane winner from parent state + the epoch beacon and **rejects** any block
  whose `block_creator` is not that winner (and rejects when no eligible producer
  exists). This closes the old fail-OPEN "unknown set → allow" gap.
- **#16 — Objective stake-weighted heaviest-chain fork-choice.** The canonical tip
  is `argmax cumulative_weight` among tips whose chain contains the node's finalized
  block, switching only on **strictly-greater** weight (lowest-hash tie-break)
  (`consensus_loop.refresh_heaviest_tip` / `minority_block_consensus`). **Peer IPs,
  trust, and uptime carry exactly zero weight**, so a Sybil fleet of zero-bond IPs
  cannot reorg honest nodes. This **replaces** the old Sybil-swingable peer-IP
  plurality (`get_majority`); trust is demoted to an advisory transport hint in
  `qualifies_to_sync`.
- **#16/#17 — Grind-proof `cumulative_weight` header.** Committed **inside** the
  block-hash preimage as `parent.cumulative_weight + total_bonded_shares(as-of-
  parent) + 1` — the *total* bonded registry weight, not the slot winner's share, so it
  is **beacon-independent** (a proposer can't grind the beacon to inflate fork
  weight). Recomputed in `rebuild_block` and **verified for equality** as-of-parent
  in `verify_block`, so a relay cannot forge a heavier chain. The **`+1` height term**
  (`block_fork_weight`, `relaunch-3`) makes the weight **strictly increasing even with an
  empty bonded registry**: under the earlier shares-only rule a no-stake network froze at
  one weight, `argmax` degenerated to the lowest-hash tie-break, and a stalled node whose
  tip hash sorted low considered *itself* canonical and never resynced (observed live
  2026-07-05). The chain is pure longest-chain while nothing is bonded and
  stake-dominated once anything is (`shares ≫ 1`).
- **Advertised-tip DoS / Sybil-stall hardening.** An advertised `latest_block_weight`
  is a *hint*, never a verdict: acting on it means fetching the blocks, which
  `verify_block` re-derives and enforces. A heavier-advertised tip the peer cannot back
  with a valid chain (serves nothing, garbage, or forged blocks) is excluded via
  `rejected_tips` (bounded, auto-cleared ~30 s so a genuinely heavier tip that blipped is
  retried), and the exclusion is honoured at **every decision point**: the emergency sync
  loop rejects the tip on all failure paths and re-evaluates being-behind each pass, and
  the caught-up production gate (`peer_claims_heavier_tip`) skips rejected
  advertisements. Net effect: forked-away or lying clients cost ~one failed sync per
  30 s — never a production stall or an emergency-mode wedge. Peer admission is further
  gated on an exact `chain_id` match in `/status` (absent field = mismatch), so nodes
  from a different chain or an earlier relaunch never enter the consensus pools.
- **#17 — Enforced finality floor.** A block at height H finalizes everything
  at/below `H − FINALITY_DEPTH` (`FINALITY_DEPTH = 12`); the persisted, monotonic
  `finalized_height` (KV `meta`) is advanced by `incorporate_block` as
  `max(prev, tip − FINALITY_DEPTH)`, and `rollback_one_block` **raises
  `FinalityViolation`** rather than revert below it. The enforced ordering
  `max_rollbacks (10) < FINALITY_DEPTH (12) < EPOCH_LENGTH (60)` keeps honest reorgs
  clear of the floor while capping a long-range reorg below one epoch.
- **#18 — Fail-loud epoch beacon + commit-reveal RANDAO.** `epoch_beacon` mixes the
  hash of the first block of the previous epoch (a finalized, non-parent anchor) with
  the bonded validators' **revealed RANDAO secrets** for the epoch, and **raises
  instead of silently substituting** `GENESIS_BEACON` when the anchor is missing
  (Sections 3.2–3.3). Zero reveals → anchor-only fallback (liveness).
- **#7 — Commit-reveal RANDAO.** Fee-exempt bonded-only `commit` (epoch E−2) and
  `reveal` (E−1's finalized window) transactions, `UNIQUE(sender, target_epoch)`,
  routed through `reflect_transaction` to revert-symmetric `commits`/`reveals`
  sub-DBs; `reveal` must open the sender's prior `commit`. The recorded reveals seed
  `epoch_beacon(E)` (order-independent — `compute_beacon` sorts), so **no single
  anchor-producer controls the beacon**. *(Cross-epoch dynamics lightly exercised; no
  explicit withholder fidelity dock — Section 3.3.)*
- **#15 — Detached optional winner block signature + equivocation slashing (both proof
  types).** A winner *may* attach an ML-DSA signature over `blake2b([chain_id, height,
  parent_hash, block_hash])`, stored **outside** the hash preimage (`sign_block` /
  `verify_block_signature`). It never enters the block hash, `cumulative_weight`,
  validity, or reward, so a relay-built block for an **offline** winner (no signature)
  is fully accepted and credited — "win while offline" is preserved. A present
  signature must verify and the signer's pubkey must hash to `block_creator`; a
  present-but-invalid signature is rejected. Slashing punishes **double-signing** and
  now unifies **two** offences under `resolve_slash`: **(a) block-authorship
  equivocation** — two valid signatures over conflicting blocks at the same height+parent
  (`verify_equivocation_proof`); and **(b) FFG-attestation equivocation** — the same
  validator signs two `attest` txs for one `target_epoch` with different `target_hash`
  (`verify_attestation_equivocation_proof`, a finality double-vote, unforgeable since only
  the key-holder can sign either). A fee-exempt `slash` transaction carrying either proof
  burns `SLASH_BOND_PENALTY` (= `B_MIN`, one bonded share) of the offender's **bonded**
  stake. Anyone may report (the unforgeable proof is the anti-spam); replay-guarded to
  **one slash per (offender, height)** — attestation slashes namespaced above real block
  heights so the two proof types never collide — revert-symmetric, and the coins are
  **destroyed** (deterrent is the loss, not a bounty). **This punishes equivocation, not
  Sybil-ness** — Sybil is handled separately (open-lane `OPEN_BPS` cap + device attestation; bonded-lane
  split-neutral 10-NADO-locked shares).
- **#6 — FFG stake-attested finality (enforced).** Bonded validators emit one
  `attest` transaction per epoch for that epoch's checkpoint (its first block). A
  checkpoint **justifies** when attesting bonded shares *strictly* exceed >2/3 of the
  **active** quorum (`attesting*FFG_DEN > total*FFG_NUM`, integer, no floats) and
  **finalizes** on two-consecutive-justified; on-chain `UNIQUE(validator, epoch)`
  (attestation index + meta marker) prevents on-chain double-voting (cross-fork double-votes
  are slashable, #15). It is exposed at **`/status.ffg_finalized`**. The finalized checkpoint
  is now **folded into the enforced rollback floor**
  (`finalized_height = max(prev, tip − FINALITY_DEPTH, ffg_finalized)` in
  `incorporate_block`), so a >2/3-attested checkpoint is **objectively un-reorgable** —
  `rollback_one_block` refuses to cross it, and remote sync cannot adopt a conflicting
  heavier chain. **Inactivity leak:** the quorum DENOMINATOR is `active_shares` — bonded
  validators that attested *some* checkpoint within the last `INACTIVITY_WINDOW = 3` epochs,
  **not** all bonded stake. A dark validator is leaked from the finality quorum (its **vote**
  lapses, **bond untouched**), so a live attesting majority always finalizes rather than being
  wedged by bonded-but-absent stake — this is what let `ffg_finalized` advance past 0 despite
  many bonded-but-non-attesting dust accounts. **Honest framing:** FFG is **epoch-granular**
  and normally *trails* the depth floor, so confirmation latency stays the depth floor
  (~45 blocks) — FFG is the **objective, accountable, long-range** finality layer on top of
  the fast **subjective** depth floor, not a speedup. Layered on the always-advancing
  time-based floor (the liveness guarantee, `max(prev, tip − FINALITY_DEPTH)`), FFG can
  therefore **never stall the chain**. *(Cross-epoch justify→finalize under contention lightly
  exercised — 7.3.)*
- **#19 — Pubkey-once.** `create_txid` **excludes** `public_key` from the txid
  preimage; the sender's ML-DSA pubkey is stored once in its account doc on first use
  and recovered thereafter, so later transactions may omit the ~1.3 KB key and still
  reproduce the same txid (revert-symmetric: the stored pubkey is cleared on
  rollback).
- **Reward recompute-and-enforce**, **registration PoW enforcement**, **canonical
  in-block transaction ordering** (txid-sorted before hashing, so two honest nodes
  selecting the same tx set produce an identical block hash), **per-IP rate
  limiting** (`/submit_transaction` + `/announce_peer`), and the **mempool cap**.
- **Trust reweight on disagreement.** A peer that disagrees with the
  (super)majority now *loses* trust (previously both branches gained it),
  removing a free-to-accrue uptime counter for an eclipse/Sybil attacker.

**Lightly exercised (implemented + unit-tested, cross-epoch dynamics not yet hardened):**

- **FFG finality (#6)** and the **commit-reveal RANDAO (#7)** above are wired and
  unit-tested for correctness, and FFG now **finalizes live** (`ffg_finalized` advances
  past 0 once the active bonded set attests two consecutive checkpoints), but their
  **multi-node, adversarial, epoch-crossing** behaviour is only **lightly exercised**
  empirically — the core loop's ~6 s/block cadence makes exercising a full
  justify→finalize under contention and a complete commit→reveal cycle slow. Treat their
  cross-epoch adversarial dynamics as not-yet-battle-tested. There is also **no explicit RANDAO
  withholder fidelity dock** (Section 3.3).

**Planned (designed, NOT yet implemented — do not rely on these):**

- **Broader eclipse hardening.** Beyond the per-/16 subnet cap and the `/announce_peer`
  rate-limit (both already live): **ASN-level** (vs /16) peer-diversity caps, pinned
  anchor outbound slots, a **multi-seed** bootstrap list (replacing the single genesis
  seed), and **snapshot-bootstrap binding to a finalized signed checkpoint**. These are
  post-launch items.

### 7.3 Honest statement of current limits

Objective stake-weighted fork-choice and the enforced finality floor make a
zero-bond Sybil/IP reorg ineffective and bound the disagreement window below one
epoch; **equivocation slashing** (block-authorship + FFG-attestation), an **enforced FFG**
stake-attested finality layer, and a **commit-reveal RANDAO** now layer objective finality and a non-
grindable beacon on top, and the beacon is fail-loud. But the **cross-epoch adversarial behaviour
of FFG/RANDAO is only lightly exercised** (Sections 3.3, 7.2), a subset of **eclipse
hardening** (ASN-level diversity, pinned multi-seed bootstrap, snapshot-bootstrap
binding) is still outstanding, and `check_ip` is still not applied before every
outbound `/status` probe (P2-1 open). NADO today is therefore a **testnet-stage
alpha, not open-value-mainnet-safe** (with no hardfork concern — mainnet is not live).
The threat model assumes `NADO_TESTNET` is unset.

### 7.4 Adversarial security audit (all exploitable findings fixed)

A deep adversarial audit was run across **six attack surfaces** —
fork-choice/51%/rollback/finality; Sybil/two-lane/selection;
slashing/equivocation/unbond; RANDAO/FFG/beacon; tx-validation/pubkey-once; and
KV atomicity/eclipse/DoS — against a chain that was **testnet-stage alpha with no
value at stake**. Each finding was verified against the code; **every exploitable
finding is now fixed and unit-tested** (`tests/test_inblock_uniqueness_audit.py`
plus the existing consensus suite). The full writeup, including severities and the
residuals, is [`doc/security-audit.md`](security-audit.md).

**Fixed (exploitable):**

- **In-block duplicate reserved transactions (CRITICAL/HIGH).** Uniqueness was
  validated only against **parent** state, and block assembly did **no dedup**, so
  duplicates of one reserved tx inside a **single** block could: drain `K×B_MIN`
  from one unbond via repeated `withdraw`s (**slash-escape + chain-halt**);
  over-burn / halt on a duplicate `slash` (which two honest reporters trigger
  organically); or collapse duplicate `recert`/`reveal` rows in `DUPSORT` so a
  later reorg over-deletes the shared row → **registry/beacon desync fork** (and
  fidelity farming). One root fix closes all of them: a `reserved_uniqueness_key`
  with `dedupe_reserved` (block assembly drops in-block dups) and
  `assert_unique_reserved` (`verify_block` rejects them), plus cross-block
  recert-presence and reveal-secret uniqueness guards in validation.
- **Same-length fork-choice wedge (CRITICAL, liveness).** Because
  `cumulative_weight` is content-independent, two honest tips at one height tie,
  and the old switch fired only on strictly-**greater** weight — so equal-weight
  forks wedged forever (the empirical testnet churn). Fixed: a node now switches
  whenever the global-best tip by `(cumulative_weight DESC, block_hash ASC)` isn't
  its own — the deterministic **lowest-hash tie-break** every node computes
  identically, so they converge.
- **`quick_sync` skipped signature + spending validation (HIGH, opt-in).** A
  malicious sync peer could inject forged unsigned transfers in old blocks.
  `verify_block` now **always** runs `validate_transactions_in_block`; the bypass
  is removed.
- **Unauthenticated advertised `latest_block_weight` DoS (HIGH).** A single Sybil
  peer advertising a huge weight forced honest nodes into emergency-mode +
  wasteful rollbacks. Fixed by a bounded, auto-clearing **`rejected_tips`**
  exclusion: a tip we tried-and-failed to obtain a valid heavier chain for is
  excluded from the heaviest computation for a window, so a bogus weight can't
  loop a node.
- **Lower-severity fixes:** per-IP **rate limits** added to the heavy
  unauthenticated read endpoints (`/mining_status`,
  `/get_transactions_of_account`, `/get_blocks_after`/`/get_blocks_before`); an
  **honest re-signer guard** (a node only ever signs a *strictly higher* height
  via `last_signed_height`, so it cannot self-equivocate after a reorg and be
  slashed); the **per-/16 subnet cap now also gates the disk-reload path**
  (`subnet_diversity_ok` in `load_ips`); a malformed-tx guard in
  `merge_transaction`; and a dead `/get_blocks_before` (a literal
  `parent_hash=["parent_hash"]`) was fixed.

**Confirmed sound (audited, no change needed):** the **atomic incorporate/rollback**
window; the **monotonic finalized-height floor** (and the enforced
`max_rollbacks(10) < FINALITY_DEPTH(12) < EPOCH_LENGTH(60)` ordering); the tight
RANDAO reveal-immutability bound; **equivocation-proof unforgeability** with the
no-innocent-victim address binding; the **detached-signature-outside-the-hash**
property; and **pubkey-once** key→sender binding with full-body/replay binding.

**FFG slashable-stake backing: CLOSED.** FFG is no longer observational — the finalized
checkpoint is **enforced** in the rollback floor (objectively un-reorgable), and
**attestation-equivocation slashing is live**: two conflicting attestations for one epoch
burn `SLASH_BOND_PENALTY` of bonded stake via the same `slash` path as block-authorship
double-signing (the per-epoch `UNIQUE(validator, epoch)` marker still blocks on-chain
double-voting; cross-fork double-voting is now punished, not merely prevented).

**Documented residuals (NOT theft or fork vectors), scheduled before mainnet:** no
RANDAO withholder/reveal-censorship penalty (Section 3.3); the bonded lane has **no per-identity cap** (removed 2026-08-25;
it is capital-proportional by design); `register`/fee-exempt **state growth is now bounded** — the
deterministic in-block idle-account GC is live (`ops/gc_ops.py`, Section 6.1a); and snapshot bootstrap trusts an
80%-of-peers quorum with **no hardcoded finalized checkpoint** (weak-subjectivity).
(Continuity fidelity is now a **recert streak** — continuous recerts accumulate and a
lapse resets it, Section 2.4 — and a **progressive per-range IP registration cap** now
throttles OPEN-lane onboarding at the relay.)

---

## 8. Roadmap

Both waves of consensus hardening have landed: **#16** objective stake-weighted
fork-choice + grind-proof `cumulative_weight`, **#17** the enforced finality floor,
the **#18** fail-loud beacon **now mixing a commit-reveal RANDAO**, the **#15** detached
optional winner signature **plus equivocation slashing** (block-authorship + FFG-attestation),
**#6** enforced FFG stake-attested finality (`/status.ffg_finalized`), **#7** the commit-reveal RANDAO,
**#19** pubkey-once, the `/announce_peer` rate-limit + per-/16 subnet cap, and the
**schemaless LMDB storage migration** (Section 6). The `max_rollbacks < FINALITY_DEPTH
< EPOCH_LENGTH` anchor invariant is enforced. Since then, an **adversarial security
audit** (Section 7.4) landed fixes for every exploitable finding (in-block reserved-tx
uniqueness, the lowest-hash fork-choice tie-break, always-validate sync, and the
bounded `rejected_tips` DoS guard), and the **unbond timelock** is now enforced via the
two-step `unbond`-request + fee-exempt `withdraw` flow (Section 4.4). What gates an
open-value mainnet now:

1. **Harden FFG/RANDAO across epochs** — the slashing/FFG/RANDAO mechanisms are wired
   and unit-tested, but their multi-node, epoch-crossing behaviour needs sustained
   live exercise (the ~6 s/block cadence makes crossing 120+ blocks slow).
2. **Broad eclipse hardening** — ASN-level peer-diversity caps (the per-/16 cap is
   live), pinned anchor outbound slots, a multi-seed bootstrap list, snapshot-bootstrap
   binding to a finalized signed checkpoint; apply `check_ip` to all outbound probes.
3. **RANDAO withholder penalty** — an explicit deterministic dock for a bonded
   validator that commits but withholds its reveal (today the only deterrent is the
   forfeited, un-grindable influence).

Additional hardening and feature items, all currently **planned/partial**:

- ~~**Bonded-lane sudden-whale ramp** (time-dimension anti-instant-whale)~~ **— DONE**:
  the `BOND_RAMP_EPOCHS` stake-weighted bond-age ramp on **producer selection** is live
  (Section 4.5, [`doc/takeover-resistance.md`](takeover-resistance.md),
  `tests/test_bond_ramp.py`); it deliberately leaves fork-choice and FFG/settlement weight
  ramp-free so finality is never tenure-dependent.
- ~~**Attestation-equivocation slashing** for FFG~~ **— DONE**: two conflicting `attest`
  txs for one epoch (same `target_epoch`, different `target_hash`) are a portable proof
  (`verify_attestation_equivocation_proof`) that burns `SLASH_BOND_PENALTY` via the same
  `slash` path as block-authorship equivocation. FFG is also now **enforced** in the
  rollback floor, no longer observational (Sections 7.2, 7.4).
- ~~**Idle-account GC** wiring `GC_IDLE_EPOCHS` to bound `register`/fee-exempt state~~ **— DONE**:
  deterministic in-block sweeps at epoch boundaries (`ops/gc_ops.py`): trivially-empty account docs
  idle > `GC_IDLE_EPOCHS` are deleted; recert rows drop past `RECERT_HISTORY_EPOCHS` with a
  saturation proof that keeps every still-served dividend weight byte-exact; revert-safe; bounded
  growth (defined but unwired today — Section 7.4).
- ~~**Absence-decay** for fidelity~~ **— DONE (recert streak)**: continuity fidelity is
  now a **consecutive-recert streak** that resets on a lapse (revert-symmetric — Section
  2.4; there is no separate `heartbeat` tx or `FIDELITY_DECAY` constant anymore), and a
  **progressive per-range IP registration cap** now throttles OPEN-lane onboarding at the
  relay layer.
- **Halving / issuance schedule** (none exists; emission is a perpetual floor +
  capped elastic term).
- **Snapshot-bootstrap hardening** items (allocation bound, quorum floor /
  state-root binding).
- **Programmability via a separate execution layer** (Phase 1 sovereign + Phase 2a
  settlement **built**; validity-proof Phase 2b **built as capability** — provable zkVM + the
  recursion that verifies an epoch in O(1) are implemented and tested off the L1 path, with a
  native Rust prover for throughput and the settlement-verifier wiring as the remaining steps;
  see [zk-recursion.md](zk-recursion.md)) — RISC-V smart contracts are
  explicitly kept *off* L1; the shape is a sovereign DA+ordering layer that touches
  consensus, at most, through one bounded proof verifier, so
  phone-mining/finality/simplicity are preserved. The contract engine is **pluggable**
  (`execnode/runtimes.py`): a contract records the runtime it deployed under and every
  call/view dispatches back to it, so the VM is swappable without touching consensus. The
  live runtime is a **zkVM** (`execnode/zkvm2.py`: a 256-bit wrapping word and a BLAKE2s hash)
  whose every execution is **STARK-provable** (Stwo), and it already carries a real ecosystem rather than toy examples:
  **~20 provably-fair on-chain games** (dice, roulette, poker/hold'em, blackjack, mines, an
  original settlers-genre strategy game, an auto-battler, a deck-builder, tamagotchi-style NFT
  pets, and more), a **shielded (private) transfer pool**, and **end-to-end-encrypted on-chain
  messaging** (ML-KEM-768). Game randomness is pinned to future block hashes (unriggable) and
  hidden information uses commit-reveal. The live wallet exposes contracts at a **Rollup tab**
  (browse / deploy / call, per namespace); each game additionally serves from its own
  subdomain via the wallet's background signer (no per-move wallet round-trip). See
  [execution-layer.md](execution-layer.md), [zk-execution-proofs.md](zk-execution-proofs.md),
  [rollups-and-settlement.md](rollups-and-settlement.md), and the VM/proving-frontier survey in
  [execution-layer-vm-research.md](execution-layer-vm-research.md) (the PQ-soundness ↔
  cheap-verifier tension; Circle-STARK/Stwo + lookup VM as the forward bet).
- **Data availability & the DA-backed shielded pool** ([privacy.md](privacy.md),
  [rollups-and-settlement.md](rollups-and-settlement.md)) — an erasure-coded DA store +
  serving layer (`ops/da.py` codec + `ops/da_store.py`: Reed-Solomon k-of-n with an
  index-bound PQ Merkle commitment, self-verifying `(shard, proof)` pairs, k-of-n
  reconstruction pulled across the **live peer set**) carries both pruned rollup blobs and
  the shielded pool's multi-megabyte STARK proofs. A shielded transfer is too big for a
  64 KiB blob, so **only its statement + the proof's commitment ride L1** (fixing order +
  content) while the proof rides DA; every exec node resolves it by commitment and applies
  in L1 order — making the **shielded pool multi-validator-settleable**, not
  single-operator. Phones never touch DA (they read from relays); it is a full/exec-node
  concern, pruned on a rolling window.
- **Settlement layer & throughput** ([l2-settlement.md](l2-settlement.md),
  [settlement-layer.md](settlement-layer.md)) — L1 orders opaque `blob`s, guarantees
  availability, and advances a settled state-root pointer when a settlement is *justified*:
  today a 2/3 **bonded-stake quorum** (`ops/settlement_ops.settlement_justified`, built,
  exposed at `/get_settled`); next a single **STARK validity proof**, reusing the shielded
  pool's FRI prover behind the *same* predicate. Because L1 **verifies one proof per batch
  and never re-executes an L2 transaction**, its settlement cost is **O(1) in L2 transaction
  count** — a 10-tx rollup and a 10 000-tx rollup impose identical L1 load. Base-layer
  payment throughput stays deliberately modest (large PQ signatures, phone-validatable);
  **aggregate L2 throughput is bounded by data-availability bandwidth, not L1 execution** —
  on the order of hundreds–thousands of L2 tx/s at the current `MAX_BLOB_BYTES_PER_BLOCK`
  (256 KiB) and 6 s blocks, and rising **independently** as erasure-coded DA sampling
  raises the blob budget without making phones store more. The live mining wallet surfaces
  this at the **Settlement** tab (`/exec/settlement` + `/get_settled`).
- **The execution layer is a provable zkVM (shipped).** NADO's contract runtime is a STARK-**provable**
  register VM — the *only* runtime; there is no legacy interpreter. Contracts are written in **zkasm** (the
  zkVM assembly, `execnode/zkvmasm.py`); a register holds a **256-bit word that wraps mod 2²⁵⁶**, and the sole
  hash is **BLAKE2s**, one compression per absorbed word, which is what the proof system's BLAKE2s component
  proves. Proofs are **Stwo** (StarkWare's Circle STARK over the Mersenne-31 field), adopted at the generation-29
  reroll in place of our own Goldilocks STARK, its algebraic sponge (`alghash2`) and its recursion, all deleted
  in G9 ([stwo-migration.md](stwo-migration.md)). The exec state root is BLAKE2s over a compressed sparse Merkle
  tree (`execnode/exec_root_b2.py`). A span of L1 blocks can settle on **one** Stwo proof: the verifier replays
  the span's exec transition against openings of the pre-root, and the proof attests that every contract call
  ran on the VM and produced exactly its io log (`execnode/settle_b2.py`, `native/stwo_settle`). **Honest
  status:** that rule is built and **dormant** behind `STWO_SETTLE_HEIGHT` until two weeks of shadow proofs
  verify; until then the settled root is accepted by the **bonded-stake quorum** (`settlement_justified`).
  Proving is asymmetric by design — **heavy to produce, cheap to verify** — and lives on **exec/settlement
  nodes with real hardware, never on a phone** (a phone only ever *verifies*, or mines — which is a draw /
  a sequential hash, no STARKs). The one proof a phone does make is its own shielded spend, built in the
  wallet with Stwo compiled to WebAssembly. The
  bonded quorum remains available for rollups whose value doesn't yet warrant a proof. On the zkVM as the game
  layer: 15 example contracts — coin flip, dice, roulette, slots, mines, blackjack, tic-tac-toe, Connect
  Four, reversi, chess, Sixfold, parimutuel sports betting, battleship, tamagotchi-NFT pets, and multiplayer
  Texas hold'em (with an on-chain 7-card hand evaluator) — run live as provable zkVM contracts. See
  [zk-execution-proofs.md](zk-execution-proofs.md) / [l2-settlement.md](l2-settlement.md) /
  [rollups-and-settlement.md](rollups-and-settlement.md).
- **Scaling** ([scaling-analysis.md](scaling-analysis.md)) — pluggable native-ML-DSA backend
  (shipped) + mempool O(N²) fix (shipped); the real structural fix is **aggregating the O(N)
  per-epoch consensus messages** (presence-root → PQ proof-of-threshold), since
  non-aggregatable PQ signatures × O(N) messages × pure-Python verify is the binding wall.
- **Rolling mode & data availability** ([rolling-mode-and-da.md](rolling-mode-and-da.md)) —
  keep state + a window of epochs, prune older history (phone-mineable under adoption).
  **Phase 1 (opt-in body pruning + whole-segment reclamation, archive default) is
  implemented** (Section 6.1), and the **consensus-critical idle-account GC (Phase 2) is now
  implemented** (`ops/gc_ops.py`); **hash-based (post-quantum, not KZG)** erasure-coded DA
  sampling for execution-layer blobs (Phase 3) remains designed.

---

## 9. Open Problems and Disclaimer

- **Fork-choice is objective and FFG finality is enforced — but its cross-epoch adversarial
  behaviour is lightly exercised.** The heaviest-chain rule + the depth-based finality
  floor stop a zero-bond Sybil reorg, and a >2/3-bonded-attestation finalized checkpoint is
  now **folded into that floor** (objectively un-reorgable) rather than merely recorded — layered
  on top of, never replacing, the always-advancing time-based floor. Its quorum uses the *active*
  bonded set (an inactivity leak: a dark validator loses its finality vote, not its bond). But its
  multi-node, epoch-crossing dynamics are not yet hardened on a live net, and broad eclipse hardening
  is incomplete, so full 51%/eclipse resistance is not yet claimed.
- **Winner signature is detached and optional; equivocation slashing is wired (both types).**
  Authorship integrity is by deterministic recomputation; the #15 winner signature
  lives off the hash/validity/reward path. Two conflicting valid *block* signatures, **or** two
  conflicting FFG *attestations* for one epoch, feed a `slash` transaction that burns one bonded
  share — revert-symmetric, replay-guarded, burned (no bounty). Slashing punishes **equivocation,
  not Sybil-ness** (Sybil is the open-lane cap + bonded-lane locked shares, separately).
- **Beacon is a fail-loud finalized anchor mixed with a commit-reveal RANDAO** (#7/#18):
  the silent fallback is removed and reveals are mixed in, but there is **no explicit
  withholder fidelity dock**, and the cross-epoch commit→reveal→beacon cycle is only
  lightly exercised.
- **Unbond is now timelocked.** `unbond` is a release *request* that keeps the
  stake bonded and slashable for `BOND_UNLOCK_DELAY = 14400` blocks; a fee-exempt
  `withdraw` claims it only at/after maturity (Section 4.4).
- **No halving schedule** (idle-account GC **is** now live — deterministic in-block
  sweeps, `ops/gc_ops.py`). (FFG attestation-equivocation slashing **is**
  now present — Section 7.4. The **bonded sudden-whale producer ramp**
  *is* now live — `BOND_RAMP_EPOCHS`, Section 4.5 — and continuity fidelity is a
  consecutive-recert streak, so there is no gradual absence-decay constant.)
- **All mining/economic parameters are PROVISIONAL** and flagged
  *simulate-before-lock-in* in code; exact ratios (e.g. `K_OPEN = 18`) hold only
  at default `EPOCH_LENGTH` / `OPEN_BPS`, several of which are config-overridable.
- **Stale companion docs.** `doc/economics.md`, `doc/security-review.md`,
  `doc/mining.md`, and `doc/determinism-and-chain-id.md` lag the code on headline
  facts (e.g. premine amount, treasury address, fail-open authorship,
  Ed25519-vs-ML-DSA naming, in-block ordering). **The code in `protocol.py` and
  the `ops/` modules is authoritative.**

This is a provisional draft for technically literate evaluation, not an offer,
investment solicitation, or security guarantee. The software is testnet-grade and
should not secure value of consequence until the Section 8 milestone is complete.

---

## Appendix: Constants

All values from `protocol.py` (and noted modules) at this revision. **Provisional
— subject to change before mainnet.** Raw units: `1 NADO = 1e10 raw`.

| Constant | Value | Meaning |
|---|---|---|
| `CHAIN_ID` | the network name (read it from `protocol.py` or `/status`) | Bound into every signed tx/block (replay protection, M3); changes at every reroll. |
| `DENOMINATION` | `10_000_000_000` (1e10) | Raw units per 1 NADO; all consensus amounts are integers. |
| `GENESIS_BEACON` | `blake2b_hash(["nado-genesis-beacon", CHAIN_ID])` | Seed for epochs 0–1 and chaining base for epoch ≥ 2. |
| `EPOCH_LENGTH` | `60` | Slots per epoch; beacon/RANDAO epoch; per-slot rotation period. |
| `OPEN_BPS` | `3000` (30.00%) | Open-lane share of slots — the structural Sybil ceiling. |
| `K_OPEN` | `18` (= `EPOCH_LENGTH*OPEN_BPS//BPS_DENOM`) | Open slots/epoch; the other 42 are bonded. |
| `BPS_DENOM` | `10000` | Basis-point denominator. |
| `B_MIN` | `1e11` (10 NADO) | Capital per bonded selection share; 0 shares below this. Low enough that a fair-launch miner can enter the staking lane — the bonded registry no longer sits empty. |
| ~~`BOND_CAP`~~ / ~~`MAX_SHARES`~~ | removed 2026-08-25 | Weight is linear in stake; the per-key cap never bound a whale with two keys. |
| `BOND_UNLOCK_DELAY` | `14400` blocks (one day) | Unbond timelock — **enforced**: `unbond` is a release request (stake stays bonded + slashable); fee-exempt `withdraw` claims it at/after `release_block = current + 14400`. |
| `BOND_RAMP_EPOCHS` | `30` | Bonded **producer-selection** weight ramps 0→full over this many epochs by stake-weighted bond age (`bond_since`) — anti-sudden-whale; **producer draw only**, never fork-choice/FFG/settlement weight (Section 4.5, doc/takeover-resistance.md). |
| `POSW_T` / `POSW_S` / `POSW_K` | `1_000_000` / `2_000` / `20` | **Retired at gen 25** (registration is a device attestation; `posw` is ignored by validation). Was the sequential registration Proof-of-Work: chain length / checkpoint segment / Fiat-Shamir spot-checks (~1 s in-browser; verify `O(k·S)`). Post-quantum, consensus-verified; prices identity creation in non-parallelizable time. |
| `POSW_ANCHOR_OFFSET` | `150` | The registration (device-attestation) challenge anchors to `block[max_block − 150]` (≥ finality depth → stable, node-derived). |
| `POSW_LEASE_EPOCHS` | `360` (36 h) | Historical/default presence lease; the live grant is per device class (`LEASE_EPOCHS_BY_CLASS`: android-key 360, tpm/ledger/trezor/ek 1680 ≈ 7 days). A registration/recert keeps an identity open-lane-eligible this long; renew to persist (continuous per-identity upkeep). **Presence IS the lease — there is no heartbeat.** |
| `OPEN_BASE_FLOOR` | `2` | Min open-lane weight for any present identity (never 0). |
| `OPEN_FID_BONUS` | `8` | Max open diligence bonus; open weight ranges 2..10. |
| `GC_IDLE_EPOCHS` | `1000` | Idle-account GC horizon (~4 days): a trivially-empty account whose lease lapsed this long ago is swept in-block at the next epoch boundary — **live** (`ops/gc_ops.py`). |
| `RECERT_HISTORY_EPOCHS` | `15_000` (`RECERT_HISTORY_EPOCHS_V2 = 55_000` for the 7-day leases) | Recert-row retention; rows drop by whole epoch buckets. Exceeds the fidelity-saturation lookback `(FIDELITY_CAP+1)×POSW_LEASE_EPOCHS`, so every still-served dividend weight is byte-exact after pruning. |
| `FIDELITY_CAP` | `30` | Consecutive recerts (~days) to fully ramp the open bonus (was 1000; recert-driven now). |
| `FIDELITY_GAIN` | `1` | Fidelity increment per continuous recert; a lapse (gap > lease) halves the streak (never below 1). |
| `HISTORY_RETENTION_BLOCKS` | `100_800` | Rolling-node body-retention window (~1 week @6s); archive nodes keep all (Section 6.1). |
| `DUTY_COMMITTEE_SEATS` | `128` | Beacon-sampled, stake-weighted seats that may post the merged `duty` tx each epoch — bounds per-epoch consensus load to O(seats), constant in validator count; FFG justification counts seats (consensus-aggregation.md). |
| `AUTO_BOND_DEFAULT_PERCENT` | `99` | Default share of new rewards auto-bonded when unset (client/operator; overridable). |
| `TREASURY_GENESIS` | `0` | **No premine** — treasury starts empty. |
| `TREASURY_BPS` | `1000` (10.00%) | Treasury share of each reward; bonded producer gets the other 90%. |
| `OPEN_TIP_BPS` | `2000` (20.00%) | OPEN-lane producer's tip; treasury keeps 10%; the rest (~70%) accrues to the **presence-dividend pool** (Section 4.4). |
| `DIVIDEND_POOL` | `"dividend"` | Reserved L1 account the open-lane dividend accrues to (`O(1)` on L1; redistributed off-L1, fidelity-weighted). |
| `BASE_SUBSIDY` | `1e9` (0.1 NADO) | Flat per-block emission floor (~1,440 NADO/day at 6s blocks). |
| `REWARD_WINDOW` | `100` | Retained as the prune/rollback safety window (`block_ops.prune_block_bodies`); the fee-averaged reward it once fed was removed. |
| `BASE_SUBSIDY` | `1e9` (0.1 NADO) | Flat base; `reward = BASE_SUBSIDY·m(r)`, so the max/block (no `REWARD_CAP`). |
| `MIN_TX_FEE` | `1000` raw | Deterministic minimum fee floor (ordinary transfers and `bond`; `register`/recert, `unbond`, `withdraw` and the reserved consensus/exec txns — `slash`/`attest`/`commit`/`reveal`/`settle`/`bridge_withdraw`/`dividend_withdraw` — are fee-exempt). |
| `TREASURY_ADDRESS` | `"treasury"` | Keyless reserved account; coins leave only by a passing bonded-quorum `treasury_vote`/`treasury_execute` (Section 4.3). |
| `SIG_SCHEMES_OFFERED` | `mldsa44, mldsa65, mldsa87, slhdsa128s, slhdsa128f` | Every scheme an account may sign with, for every transaction type (Section 5.1); new wallets use `slhdsa128f`. |
| ML-DSA-44 key / signature | `1312` / `2420` bytes | FIPS 204, lattice; fee floor x1. Keys from a 32-byte seed. |
| ML-DSA-65 key / signature | `1952` / `3309` bytes | FIPS 204, NIST category 3; fee floor x2. |
| ML-DSA-87 key / signature | `2592` / `4627` bytes | FIPS 204, NIST category 5; fee floor x2. |
| SLH-DSA-SHA2-128s key / signature | `32` / `7856` bytes | FIPS 205, hash-based; fee floor x3. |
| SLH-DSA-SHA2-128f key / signature | `32` / `17088` bytes | FIPS 205, hash-based, fast signing; fee floor x7. The default for new wallets. |
| Address format | format 2: 21-byte (42-hex) blake2b of the whole public key + 8-hex checksum (50 chars, no prefix) | Checksum = `blake2b_hash(body, size=4)`; multisig addresses carry `msig`. |
| `RESERVED_RECIPIENTS` | `{bond, unbond, withdraw, register, slash, attest, commit, reveal, duty, alias, blob, settle, bridge, bridge_withdraw, dividend, dividend_withdraw, htlc, htlc_lock, htlc_claim, htlc_refund, treasury*, msgkey, xmsg}` | Keyless pseudo-recipients; valid as recipient/target only. **No `heartbeat`** (removed). `duty` is the merged FFG-attest + RANDAO-commit/reveal consensus tx (consensus-aggregation.md); the standalone `attest`/`commit`/`reveal` stay valid for historical replay but are no longer emitted. |
| `ALIAS_REGISTRATION_FEE` | `10_000_000` (0.001 NADO) | Anti-squat fee to register an alias (name → owner address). |
| `HTLC_ESCROW` | `"htlc"` | Keyless escrow account holding all locked HTLC coins — trustless cross-chain atomic swaps (Section 4.6). |
| `HTLC_MIN_TIMELOCK` / `HTLC_MAX_TIMELOCK` | `10` / `1_000_000` blocks | Bounds on an HTLC lock's absolute block-height expiry (SHA-256 hashlock). |
| `SLASH_BOND_PENALTY` | `B_MIN` (one share, 10 NADO) | Bonded stake burned per proven equivocation — block-authorship (#15) **or** FFG-attestation double-vote (#6); revert-symmetric, one-per-(offender, height), attestation slashes namespaced above real block heights. |
| `FFG_NUM` / `FFG_DEN` | `2` / `3` | FFG justify threshold: a checkpoint justifies at *strictly* >2/3 of the **active** bonded shares (#6). Enforced in the rollback floor; exposed at `/status.ffg_finalized`. |
| `INACTIVITY_WINDOW` | `3` epochs | FFG inactivity leak: the justify-quorum denominator counts only bonded validators that attested *some* checkpoint within this many epochs, so a dark validator's finality **vote** lapses (its **bond** is untouched) and a live attesting majority can always finalize (#6). |
| Rate limit | `30 req / 60s` per IP | On `/submit_transaction` (GET+POST); HTTP 429 over the limit. |
| `transaction_pool_limit` | `150000` | Hard mempool cap (anti-OOM). |
| `FINALITY_DEPTH` | `12` | Enforced finality floor: rollback refuses to revert below `tip − 12` (`FinalityViolation`). |
| `max_rollbacks` | `10` (default; asserted `< FINALITY_DEPTH < EPOCH_LENGTH`) | Bounded reorg burst rate-limit; the finalized floor is the hard cap. |
| Announce rate limit | `10 req / 60s` per IP | On `/announce_peer` (eclipse-flood throttle); HTTP 429 over the limit. |

*Config-overridable values (e.g. `EPOCH_LENGTH`, block time, peer/rollback limits)
mean derived ratios such as `K_OPEN = 18` hold only at the defaults above.*
