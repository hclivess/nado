# Presence dividend — smoothing the open lane from a jackpot into a stream

> **Status: IMPLEMENTED** (variant (b)). Open-lane block **production** stays decentralized; the open-lane block
> **reward** is split into a small producer tip plus a redistributed **presence dividend**, accrued off-L1 on the
> execution node and collected on demand against the settled root. Presence = the attested-device lease (there is no
> separate heartbeat; PoSW was retired at gen 25), so a participant accrues while its lease is valid and stops when it lapses. Live end-to-end.

## 1. The problem

Block production is **winner-take-all per block**: each slot has exactly one producer who takes the whole
reward. With `P` open-lane participants, any individual wins a block roughly once every `P` slots. At populace scale
(tens of thousands to millions of phones) that means:

- expected take is still `emission / P`, but it arrives as a **rare jackpot**, not a steady wage;
- most participants see **nothing** for very long stretches — the lane *feels* empty even when it's working;
- the psychology is a lottery, which is the opposite of "open a link and everyone participates."

We want the open lane to feel like **participation**, not a lottery: many people getting a little, steadily.

## 2. The economic truth (state it up front)

Redistribution **does not create more reward.** With a fixed subsidy, everyone's expected take is `emission / P`
no matter how it's paid. What changes is **variance**: winner-take-all pays that as a rare jackpot; a dividend
pays the same amount as a smooth dust stream. So this is an **inclusion/variance** change — a *presence
dividend / universal basic reward* — not a "more people get more" change. Be honest about that in the UI.

## 3. Hard constraints (the two walls)

Any redistribution design MUST respect both, or it is dead on arrival:

1. **No `O(P)` L1 writes per block.** Crediting a million micro-balances every ~8 s bloats state without bound
   and stalls the node. The **L1 stays `O(1)` per block**; all per-capita accounting happens **off-L1**.
2. **No flat-per-identity payout.** A dividend that pays each present identity equally *pays by headcount* —
   exactly what the 30% lane cap, the device lease, and fidelity exist to neutralize. Flat-per-identity is a **Sybil
   faucet** (a million masks each collect dust = the farm collects a lot). The dividend **must** be weighted by
   a Sybil-costly metric. We use **fidelity** (continuous presence), which costs a real device re-attesting every lease to fake.

## 4. Design (variant b)

### 4.1 Split the open-lane block reward
An open-lane block reward `R` is split three ways (`protocol.split_open_block_reward`):

```
treasury  = R · TREASURY_BPS/10000            (10%)
tip       = R · OPEN_TIP_BPS/10000            (20% — the producer's cut for actually building the block)
dividend  = R − treasury − tip                (the rest, 70% — goes to the presence-dividend pool)
```

- **`tip`** is credited to the selected open producer **on L1** (`O(1)`, exactly like today's producer credit) —
  this keeps block production a paying job, so the open lane stays a decentralized *producer* set, not just a
  crowd of dust collectors.
- **`dividend`** is credited on L1 to a single reserved recipient — the **dividend pool** (add `"dividend"` to
  `RESERVED_RECIPIENTS`). One account, so still `O(1)` on L1. The pool simply accrues the redistributed emission.

Bonded-lane blocks ALSO contribute a `BONDED_DIVIDEND_BPS` slice (40%) to the same pool — the passive-capital lane sharing
with the active, capital-free open participants (producer keeps 50%, treasury 10%). So the dividend pool is fed by BOTH lanes;
it is still redistributed to the OPEN-lane present set.

### 4.2 Accrue the dividend off-L1 (execution layer)
The execution node already tails L1 blocks and keeps cheap KV state off-L1 (Phase 1) and settles a state root to
L1 by bonded quorum (Phase 2). It becomes the **dividend accountant**:

- Each epoch it knows the present open registry and every present participant's **fidelity weight** `w_i`
  (`OPEN_BASE_FLOOR..OPEN_BASE_FLOOR+OPEN_FID_BONUS`, i.e. 2..10) — the same weight the lane draw already uses.
  The dividend has its own weight, `protocol.dividend_weight` = `min(fidelity, DIVIDEND_WEIGHT_CAP_V2)` with the cap
  at 15 — a straight line (the convex 1..25 curve of betanet-5 is gone, see the note at the end). A lapse halves
  fidelity instead of resetting it (`protocol.fidelity_step`), and bonded blocks send 40 % of themselves to the pool
  (`BONDED_DIVIDEND_BPS`). See the rules block in `protocol.py` and `doc/progressive-levy.md`.
- It distributes that epoch's pooled `dividend` **pro-rata by `w_i`** into each participant's **off-L1** dividend
  balance.

**Scalability — the accumulator index.** Do NOT loop over all participants each block. Keep one global running sum:

```
rewardPerWeight += epochDividend / Σ w_i        // one add per epoch, O(1)
```

Each participant carries a checkpoint `(w_i, rewardPerWeight_at_checkpoint)`. Their **claimable** dividend is

```
claimable_i = w_i · (rewardPerWeight − rewardPerWeight_at_checkpoint_i)
```

computed lazily. The exec node walks the present open registry (valid-lease addresses) each epoch — **do the accrual there**:
for each present participant, credit its fidelity-weighted share of that epoch's pool growth into its off-L1 balance. So the per-epoch cost is `O(active miners this epoch)` — the inherent cost of
tracking who's present — and it is **off the consensus path**, on a machine that isn't a phone. (Standard
Synthetix/Curve-style reward accounting; the only NADO-specific wrinkle is that `w_i` changes per epoch, which the
per-epoch pass over the present set handles.)

### 4.3 Withdraw in aggregate (no dust on L1)
Dividend balances live **off-L1** and only touch L1 when a participant **withdraws an amount worth the fee** — via the
Phase-2 path already built: the exec state root is settled on L1 by bonded quorum, and a **Merkle proof** of the
participant's accrued balance against that root releases the aggregate to their L1 balance (mirror of the bridge
withdrawal + a nullifier so each accrual epoch is claimed once). So:

- no per-block, per-participant L1 writes — ever;
- dust never bloats L1 state — it accumulates off-L1 and **materializes only once it's meaningful**;
- the withdrawal is trust-minimized (proved against the quorum-settled root), not a custodial promise.

## 5. Why this doesn't reopen the Sybil hole

- The dividend is **fidelity-weighted**, and fidelity is continuous-presence — a fresh mask starts at the floor
  (`w=1`) and only ramps with real elapsed epochs of presence, each of which costs a **device lease renewal** to
  sustain (see [ip-spoofing-and-sybil.md](ip-spoofing-and-sybil.md)). So a flood of new masks splits a floor-weighted
  sliver, not an equal cut.
- The dividend is fed by **both** lanes (70 % of an open block, 40 % of a bonded one), 49 % of emission in all, so its size
  is not bounded by the open lane's 30 %. The [reward-capture theorem](reward-capture-theorem.md) bounds the *blocks* an
  actor with no stake can produce; its share of the dividend equals its share of the present dividend weight.
- What makes a per-capita payout safe is therefore the entry rule: one genuine attested device, one identity
  ([device-attestation.md](device-attestation.md)). A larger share takes more devices.

**Per kind of device** (`DEVICE_KIND_CAP_HEIGHT`, epoch 13970, #270): the heaviest kind of device holds at most two thirds
of an epoch's weight once fifty identities of other kinds take part (a little more below that), so one bulk purchase cannot take the whole dividend. See
[device attestation](device-attestation.md), "No kind of device takes more than two thirds".

**Per certificate group** (`DEVICE_GROUP_CAP_HEIGHT`, epoch 14050, #270): the devices one maker's key vouches for hold about a
third at most, under the same formula. See "No certificate group takes more than a third" there.

## 6. The one incentive to tune: the producer tip

If `OPEN_TIP_BPS` is too low, an open producer has little reason to actually assemble and broadcast the block
(they'd collect their dividend share whether they produce or not) → liveness/censorship-resistance weakens. Too
high, and it's just winner-take-all again with extra steps. The tip must be **the smallest cut that reliably
motivates producing** given the ~1 block/`P` chance of being selected. Start with a modest value (e.g.
`OPEN_TIP_BPS = 2000` → the producer keeps 20% of the open block, 70% is redistributed, 10% treasury) and tune
from observed liveness. An alternative that removes the question entirely: pay the tip as a **flat per-open-block
constant** rather than a fraction, so it's predictable regardless of `R`.

## 7. Proposed constants (draft — all tunable)

| constant | draft | meaning |
|---|---|---|
| `TREASURY_BPS` | `1000` (unchanged) | treasury cut of every block |
| `OPEN_TIP_BPS` | `2000` | open producer's cut of an open-lane block (the rest, minus treasury, is the dividend) |
| `DIVIDEND` recipient | `"dividend"` | reserved L1 pool address the dividend accrues to (`O(1)` on L1) |
| dividend weight | `protocol.dividend_weight(fidelity, epoch)` — linear `min(f, 15)` (`DIVIDEND_WEIGHT_CAP_V2`); fidelity 1 pays 1 — no probation since gen 25 (was convex `1..25` on betanet-5) | per-participant pro-rata weight (Sybil-costly); **not** flat-per-identity. Separate from selection since 2026-08-25: selection keeps a liveness floor, the dividend's floor is economic |
| min withdraw | e.g. `≥ 100× MIN_TX_FEE` | client-side floor so a withdrawal is always worth its fee |

## 8. Trade-offs & open questions

- **Weight granularity.** Per-epoch fidelity re-checkpointing is `O(active)` per epoch. If that's too heavy at
  extreme scale, coarsen to fidelity *tiers* (change rarely) or a decaying EMA so re-checkpoints are infrequent.
- **Unclaimed dividend.** If a participant never withdraws (leaves forever), their off-L1 balance sits unclaimed. Do we
  expire it back to the pool/treasury after a long TTL, or leave it claimable forever? (Leaning: claimable
  forever; it's their earned share.)
- **Dust meaningfulness.** At true populace scale the per-epoch share is genuinely tiny; accumulation is what
  makes it spendable. The UI should show *accrued* (off-L1) balance separately from *spendable* (L1) and nudge a
  withdraw once it clears the fee floor.
- **Does the open lane still need to *produce*?** Variant (a) — bonded produces everything, open lane is pure
  dividend — is simpler but shrinks the decentralized producer set. Variant (b) keeps open producers (this doc).
  If liveness of open-lane production ever proves fragile, (a) is the fallback.
- **Client UX.** "Presence dividend: +0.0007 NADO this epoch · accrued 0.041 (withdraw when ≥ 0.1)" reads as
  *participation*, which is the whole point.

## 9. Rollout

Pre-mainnet alpha — a reward-split + reserved-recipient change is a clean consensus break, free to make now:

1. Add `OPEN_TIP_BPS` + the `"dividend"` reserved recipient; extend `split_block_reward` for the open lane's
   three-way split (bonded unchanged).
2. Execution node: per-epoch present-set accrual (fidelity-weighted, remainder carried) + off-L1 balance store.
3. Withdrawal path: Merkle-proof claim of accrued dividend against the settled exec root (+ nullifier), mirroring
   the bridge.
4. Client: show accrued vs spendable, and an aggregate "withdraw dividend" action.
5. Tests: split correctness + revert-symmetry (L1); accumulator/claim math + double-claim rejection (exec).

Nothing here weakens the two-lane security model — it only changes how the open lane's *already-capped* 30% is
paid out: from a per-block jackpot to a fidelity-weighted, off-L1, withdraw-when-worthwhile stream.


> **Linear since betanet-6 (2026-09-01):** `dividend_weight = min(fidelity, 30)`, 0 while on probation — since then
> capped at 15 (`DIVIDEND_WEIGHT_CAP_V2`) and with probation retired at gen 25, so today it is `min(fidelity, 15)`. The convex
> curve back-loaded the pool onto month-long streaks and made one lapse cost 72 % of weight; both shapes are linear
> in identity count, so the change costs nothing against farms and pays presence proportionally.

## 10. Carried identities and the betanet-8 dividend gap (`DIVIDEND_CARRY_EPOCH` = 340, 2026-09-27)

**What went wrong (our reroll commit 302215f2).**
- The betanet-8 carry leased every carried identity with a recert at epoch 0 (`genesis.py`).
- The dividend rule excludes exactly that marker, to keep never-attested genesis seeds out. So every carried identity was present and produced blocks, but earned **no dividend** until it re-registered.
- The replay that builds the committed weights (`dividend_ops.fidelity_at_epoch`) rebuilt fidelity from gen-27 recerts only. So a carried veteran who did renew weighed like a newcomer. The live account field and `/get_open_weights` showed the right value, so the discrepancy was invisible.
- **Measured on 2026-09-27:** the 23 carried identities that had not re-registered were in no committed weight set. A handful of fresh identities took nearly all of the inflow; one alone took it all for epochs 40–94.

**From epoch 340:**
- An identity the carry named as present (`genesis_carry.dat` "present") counts as attested.
- Its replayed fidelity starts from its carried value (`genesis_alloc.dat`), which is exactly where the live apply continued from.
- The files are read once, the same way `genesis.py` resolves them (`dividend_ops.carried_identities`).
- Committed epochs before 340 stay as they were; making the underpaid identities whole is a separate decision for the operator.
- Test: `tests/test_dividend_carried_identities.py`.
- Since gen 28 (betanet-9) the gate is deleted and the rule holds from epoch 0.

**For every future reroll:** a carried identity must not be marked like an unattested seed. The carry names the present set, and both the dividend rule and the fidelity replay must read it.
