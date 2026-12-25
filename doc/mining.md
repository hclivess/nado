# The block draw: two lanes, one winner

How a block's winner is chosen. The practical guide is [become-a-validator.md](become-a-validator.md); amounts are in
[tokenomics.md](tokenomics.md); how the block itself gets built is [leaderless-assembly.md](leaderless-assembly.md).
The code is `ops/mining_ops.py` (pure, integer-only functions a browser can repeat) and the constants are in
`protocol.py`.

## The shape

- Time is cut into **epochs** of `EPOCH_LENGTH = 60` slots. One slot is one block height.
- Each epoch has a **beacon**, a random value every node computes from the chain.
- The beacon shuffles the epoch's 60 slot numbers. The first `K_OPEN = 18` (30 %) are **open** slots, the other 42 are
  **bonded** slots (`lane_of`).
- Each slot has one winner, drawn by weight from its lane's registry (`select_producer_two_lane`).

The winner is an address credited with the reward. It does nothing for the block: every node assembles the same block and
recomputes the same winner, and a block naming anyone else is refused (`validate_block_producer`). A phone can win while
its screen is off.

The split counts slot numbers, not people, so the open lane is exactly 18 slots an epoch however many identities join it.
That bound is what lets it be free ([reward-capture-theorem.md](reward-capture-theorem.md),
`tests/test_open_cap_adversarial.py`).

## The open lane

Zero coins. The cost of an identity is a **genuine device**: a `register` transaction carries a statement from the device's
secure hardware, and every node verifies it against vendor roots pinned in the protocol
([device-attestation.md](device-attestation.md)). One device holds one identity.

**A registration is a lease** (`LEASE_EPOCHS_BY_CLASS`): 360 epochs, about 36 hours, for an Android phone and 1,680 epochs,
about 7 days, for a TPM, Ledger or Trezor. Renewing it is the only presence signal; there is no heartbeat, no proof of work
and nothing to keep open. How renewal happens by itself is [renewal.md](renewal.md).

**Weight is continuity**, called *fidelity* (`fidelity_step`, `open_shares`):

| Event | Fidelity |
|---|---|
| first registration | 1 |
| renewed in time | +1 for every 192 epochs (about 19 hours) since the previous one |
| renewed in time but sooner than 192 epochs | unchanged; the lease is still extended |
| lease lapsed, then registered again | halved, never below 1 |

Open weight is `2 + min(fidelity, 30) × 8 // 30`, so a newcomer always has weight 2 and the most anyone has is 10. The
[presence dividend](presence-dividend.md) has its own weight: the streak itself, `min(fidelity, 15)`. A phone's new key waits a short
season before it draws (`open_weight`).

## The bonded lane

`bond` moves coins from the spendable balance to the bonded one. From `B_MIN` (10 NADO) up, the weight is
`bonded // B_MIN`: linear, with no cap, no curve and no device. Splitting a stake over many addresses or merging it changes
nothing.

- **A new stake ramps in** from 0 to full weight over `BOND_RAMP_EPOCHS = 30` epochs, by the stake-weighted age of the bond,
  so a top-up ramps only the new part. The ramp applies to this draw alone. Fork choice and the finality quorum read the
  plain stake, so finality never depends on tenure ([takeover-resistance.md](takeover-resistance.md)). When every stake is
  still ramping, the draw runs without the ramp.
- **Unbonding** takes `BOND_UNLOCK_DELAY = 14400` blocks, about a day. The stake stops earning when the request lands, and
  stays slashable until it is withdrawn. It can be cancelled until then.
- **Slashing** burns one share (`SLASH_BOND_PENALTY = B_MIN`) for each proven double act: two signed blocks for one height
  and parent, or two conflicting finality votes for one epoch. Being offline is never slashed.

## When a lane is empty

| Slot | Situation | Result |
|---|---|---|
| open | nobody is registered | the bonded draw takes the slot |
| bonded | nobody has bonded at all | the open draw takes the slot, so a chain born with no coins can start |
| bonded | stake exists but no winner comes out | the slot has no winner; it never passes to the free lane |

## The beacon, and what the draw reads

`block_ops.epoch_beacon(E)` hashes the genesis beacon with the hash of block `(E − 1) × 60` and with the secrets that
validators revealed for epoch E.

- The block it uses is a full epoch behind the first slot it decides, deeper than the 45-block rollback floor.
- Validators commit to a secret in epoch E − 2 and reveal it in E − 1, before that epoch's last blocks. A committed secret
  can only be revealed or withheld, never swapped. Revealing is optional (`RANDAO_ENFORCED = False`): with no reveals the
  beacon still advances from the block hash.
- A signature is never used as randomness, because a signer can produce more than one valid signature.
- **The bonded registry is frozen** at that same block (`bonded_registry_for_epoch`), so coins bonded after the beacon can
  be guessed cannot enter the draw it decides.
- A node that lacks the block or the frozen registry stops and syncs. Substituting anything else would draw a different
  winner from everyone else.

## The draw

Walk the lane's addresses in sorted order, add up the integer weights, and take the address whose band contains
`blake2b([beacon, slot]) mod total`. No floats, no clock, no network: every node and every browser gets the same answer.

## What it costs to take a share

- **Open lane:** real devices, one for each identity, for at most 30 % of the blocks in total.
- **Bonded lane:** winning a fraction `f` takes `f / (1 − f)` of everyone else's stake, locked. More machines or more
  addresses add nothing.

Each lane has a different cost on purpose. The free lane gives anyone with a phone a real chance, and the bonded lane
keeps block weight and finality with people who have something to lose.

## Tests

`test_s4_1_bonding.py`, `test_s4_2_selection.py`, `test_s4_3_selection_integration.py`, `test_bond_ramp.py`,
`test_beacon.py`, `test_open_cap_adversarial.py`, all in `tests/`.
