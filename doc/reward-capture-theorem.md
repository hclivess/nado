# Theorem — the worst case: one participant trying to take every reward

This note bounds what a **single adversary** can capture in NADO, separately for **blocks** and for **coins**. Blocks:
an attacker with no stake is capped at the open lane (30 %), and every point above that must be *bought* with a
proportional amount of locked, at-risk stake. Coins: the presence dividend pays out 49 % of emission to the attested
devices that are present, so the coin share of an attacker with no stake is set by **how many of the present devices are
its own**, up to 55 % if it owned every one. The lane split bounds the first; device attestation is what bounds the
second (`doc/ip-spoofing-and-sybil.md`, `doc/device-attestation.md`).

Constants referenced (`protocol.py`): `OPEN_BPS = 3000` bps = **30%** of slots are the OPEN lane
(`K_OPEN = 18` of `EPOCH_LENGTH = 60`), the rest (**70%**) are the BONDED lane; `TREASURY_BPS = 1000` =
**10%** of every block reward goes to the treasury; the producer keeps **20%** of an open block (`OPEN_TIP_BPS`) and
**50%** of a bonded one; the rest, **70%** and **40%** (`BONDED_DIVIDEND_BPS`), goes to the presence dividend; `B_MIN` =
10 NADO per bonded selection share; `SLASH_BOND_PENALTY = B_MIN`.

---

## Model

Fix a long horizon of `N` slots. A single adversary **A** may:

- register an **unbounded** number of OPEN-lane Sybil identities (worst case: assume A defeats every
  Sybil friction — the per-IP cap, the registration PoW/PoSW — for free), giving A an open-lane
  selection-weight fraction `w = W_A / W_total ∈ [0,1)` that can be driven arbitrarily close to `1`;
- own a fraction `s = Σ_A shares / Σ_total shares ∈ [0,1]` of the **total bonded selection shares**
  (i.e. of all staked capital), in one identity or many: the weight is linear, so it makes no difference;
- hold a fraction `d ∈ [0,1]` of the epoch's total **dividend weight** (`min(fidelity, 15)` summed over the attested
  identities present);
- follow the protocol otherwise (it cannot forge ML-DSA signatures, grind the commit-reveal beacon,
  equivocate without being slashed, or reorg past finality — see *Assumptions*).

Let `ρ_A` be A's expected long-run share of **produced blocks**, and `E_A` its expected share of **reward
emission**.

## Theorem (bounded reward capture)

> For any adversary A controlling stake fraction `s` and open-weight fraction `w`,
>
> &nbsp;&nbsp;&nbsp;&nbsp;`ρ_A = OPEN_BPS · w + (1 − OPEN_BPS) · s`  →  **`ρ_A ≤ OPEN_BPS + (1 − OPEN_BPS) · s`**  (as `w → 1`),
>
> and A's share of reward **emission** is
>
> &nbsp;&nbsp;&nbsp;&nbsp;**`E_A = 0.06·w + 0.35·s + 0.49·d`**,
>
> the remaining 10 % of every reward accruing to the keyless treasury. With no stake at all (`s = 0`) that is at most
> **55 %** of emission, reached only by an A that owns every open-lane identity present; with every stake and every
> identity it is 90 %.

## Proof

**1. Every slot belongs to exactly one lane, in fixed proportion.** The two-lane split permutes *slot
indices* by the epoch beacon: in every epoch of `EPOCH_LENGTH` slots, exactly `K_OPEN` are OPEN and the
rest are BONDED, so the fraction of OPEN slots is `K_OPEN / EPOCH_LENGTH = OPEN_BPS`, **independent of how
many identities exist**. Partition the `N` slots into `N·OPEN_BPS` open slots and `N·(1−OPEN_BPS)` bonded
slots.

**2. Open lane — capped at `OPEN_BPS`.** Each open slot's producer is a deterministic draw over the
present open registry, weighted by `open_shares ∈ [OPEN_BASE_FLOOR, OPEN_BASE_FLOOR+OPEN_FID_BONUS] =
[2,10]`. A's expected wins among open slots is its weight fraction `w`. Hence A takes `w · N·OPEN_BPS`
open slots. Because honest participants always hold some weight, `w < 1` strictly, but registering more Sybils
drives `w → 1`; the **supremum** of open-lane capture is therefore `N·OPEN_BPS` — i.e. at most **all of the
30% lane, and never one slot more**, no matter the identity count. This is the structural, population-
independent Sybil ceiling (whitepaper §2.2).

**3. Bonded lane — proportional to stake.** Each bonded slot's producer is a deterministic draw over the
bonded registry weighted by `selection_shares ∝ bonded stake`. A's expected wins among bonded slots equals
its stake fraction `s`, so A takes `s · N·(1−OPEN_BPS)` bonded slots. Splitting or merging
the stake changes nothing, and a bonded share **exceeding** `s` would require owning more than `s` of the shares.

**4. Sum.** Adding the two lanes and dividing by `N`:
`ρ_A = OPEN_BPS·w + (1−OPEN_BPS)·s`. By the strong law of large numbers the realized share concentrates on
this expectation as `N → ∞` (variance `→ 0`). Taking `w → 1` gives the stated bound.

**5. Emission.** Reward per block does not depend on who produces it. Open producers keep 20 % of 30 % of it
(`0.06`), bonded producers 50 % of 70 % (`0.35`), and the dividend pool receives 70 % of 30 % plus 40 % of 70 %
(`0.21 + 0.28 = 0.49`), paid out in proportion to dividend weight. A's shares of the three are `w`, `s` and `d`. The
treasury's 10 % is never part of any of them. ∎

## Corollaries

1. **An attacker with no stake never exceeds 30 % of blocks**, for *any* number of identities: that is structural and
   holds even if every other control fails. **Its coin share has no such structural cap**: `0.06·w + 0.49·d`. Farmed
   identities took about 40 % of all emission before registration required a genuine device, one identity per device.
   One attested device among `D` equally present ones earns `0.55 / D`.

2. **Every block share above 30% costs proportional locked stake.** To reach a block share `ρ`, A must hold
   `s ≥ (ρ − OPEN_BPS)/(1 − OPEN_BPS)` of *all* bonded capital:

   | target block share `ρ` | stake `s` A must own |
   |---|---|
   | 30% | 0% (free lane only) |
   | 50% | 28.6% |
   | 67% (a "majority-ish" grab) | 52.9% |
   | 90% | 85.7% |
   | ~100% | ~100% |

3. **A monopoly on blocks ⇔ owning ~all the stake.** `ρ_A → 1` forces `s → 1`: A can produce *every* block only by
   being *the entire staking set*. That is not an attack on a distribution — it *is* the distribution;
   there is nobody else staking. There is no mechanism by which A monopolizes production while
   others still hold meaningful stake or open-lane presence.

4. **The treasury 10% is unreachable by collecting.** Even a 100%-block adversary captures at most 90% of
   emission; the treasury cut is a protocol split, not a producer reward.

5. **No profit motive.** Reaching high `s` means *buying/earning and locking* ~all the stake; the rewards
   captured are denominated in the very coin A over-holds; the locked stake is exposed to slashing; and
   10% is unreachable. Attacking one's own network's distribution is economically self-defeating.

## Assumptions — and exactly what would break the bound

The bound `ρ_A = OPEN_BPS·w + (1−OPEN_BPS)·s` relies on five properties; each is a live mechanism, and the
theorem fails **only** if one is broken:

- **Structural lane split (`OPEN_BPS` enforced by slot permutation).** If the open lane could absorb bonded
  slots, step 2's cap would fail and a free botnet could exceed 30%. *(Enforced in genesis + selection.)*
- **Unbiasable beacon (commit-reveal RANDAO).** The proof credits A only its *weight share* of slots. If A
  could grind the beacon, it could steer *which/how many* slots fall to it and exceed its share. *(Commit
  in epoch E−2, reveal in E−1's finalized window — no just-in-time grinding.)*
- **No equivocation gain (slashing + fork-choice + finality).** Producing two blocks for one slot, or
  double-counting, is caught: one valid producer per slot, equivocation is slashed `SLASH_BOND_PENALTY`,
  and cumulative-weight fork-choice + the finality floor forbid rewriting history to re-award past slots.
- **Unforgeable authorship (ML-DSA / PQ signatures).** A cannot sign as another address to steal its slot.
- **Fixed emission schedule.** Total reward per block is independent of the producer, so capturing blocks
  redistributes emission but never *inflates* it — "taking all rewards" can never mean minting extra.

If all five hold, `30% + 70%·s` is a hard cap; if any is broken, that specific mechanism — not IP, not
identity count — is the thing to fix.

## Interpretation

Blocks and coins have different guards. **Blocks** (and with them safety) are guarded by the lane split and by stake: an
attacker with no stake produces at most 30 % of them, however many identities it holds. **Coins** paid through the
presence dividend are guarded by device attestation: they go to genuine devices in proportion to how steadily they are
present, so a larger share takes more physical devices. Neither guard replaces the other.

See also: `doc/ip-spoofing-and-sybil.md` (the free-lane / Sybil ceiling and how to price it),
whitepaper §2.2 (structural Sybil bound), `doc/mining.md` (two-lane selection, beacon, fidelity),
`doc/tokenomics.md` (reward schedule, the split by lane, treasury).
