# Release notes, 2026-06-30 … 2026-08-15 (archived)

NADO stopped cutting GitHub releases after v1.0.0-beta.4: every node updates itself from `main`, continuously, and
what changed is in the closed issues and the commit log. The releases were deleted from GitHub on 2026-12-13 (the
operator: "the github release system no longer suits us and is confusing"); their tags remain, and their notes are
kept here verbatim, newest first.

## v1.0.0-beta.4 — the faucet actually pays, and a scary number that was never real

`v1.0.0-beta.4` · 2026-08-15

> No consensus change. Wallet, operator tooling and the apps page. Safe to update at any time; nodes need
> no coordination for this one.

## The faucet was never going to pay anything

`reward()` is operator-only and nothing in the node calls it — the distributor `_faucet_rewards.py` is the
only caller. It had been written, 14 games were enrolled against it, and **it was scheduled nowhere**: no
crontab entry, no systemd timer, nothing in `/etc/cron.d`. Donations accumulated and every airdrop-play
leaderboard went unpaid. Verified by hand: the exec layer showed a funded faucet balance and the
distributor ran clean when invoked, so only the trigger was missing.

The deeper problem was that the schedule lived nowhere in the repo. `bet-oracle` had the same shape —
units committed, installed by hand — so a unit that exists on one machine silently stops existing.

    scripts/nado-faucet-rewards.{service,timer}   the distributor, matching the bet-oracle convention
    scripts/install-timers.sh                     installs + enables every OPERATOR timer (--list to preview)
    doc/faucet.md §2b                             the scheduling step, and why re-running is safe

Deliberately separate from `install.sh`: these act **as the operator** — they spend from operator-owned
banks and sign with the operator key — so a normal node must not run them. Daily at 00:20 UTC, after the
boundary the boards are keyed on (they rank *yesterday's* verified play), `Persistent=true` so a box that
was down still pays that day, randomised so operators don't collide in a block. Re-running is safe by
construction: the contract marks `(game, day, rank)` and reverts a repeat, underfunded payouts revert, and
the per-game budget is capped in the script.

**Autogame was paid prizes it never advertised.** The "🪂 airdrop play" badge is set by hand per tile while
payouts come from a separate list — two hand-maintained lists that must agree, with nothing checking them:
14 enrolled, 13 badged. Autogame had a working Daily Gauntlet, a replay oracle and rules shared with it, so
the free play was real and would have been paid — but its tile advertised only the staked march, with no
badge and no mention of free play at all. `tests/test_faucet_badges.py` now pins both directions: every
paid game must advertise, and nothing may claim airdrop play without being enrolled (a badge promising
prizes that never arrive is the worse failure). Verified it catches the real bug rather than merely passing.

## "It says 25913 blocks to register"

A user was, reasonably, alarmed. The registration banner computes the remaining distance as
`targetBlock - state.latest`, guarded by `state.latest != null` — but `0 != null` is TRUE, so whenever the
relay reported a low or zero tip (several nodes were resyncing that day) the subtraction returned the
**absolute target height** and the wallet presented it as blocks remaining.

The bound was there to be used: the tx is built as `tip + poswTargetMarginFor(...)`, so the distance can
never legitimately exceed `POSW_TARGET_MARGIN`. Anything larger is not a long wait — it is our view of the
tip being wrong. A number is now shown only when it is credible; otherwise the banner says it is syncing
with the relay instead of inventing a figure.

The same report noted that part was not translated, and it was not — both progress strings were inline
English template literals. That turned out to be one instance of a class: `tools/check_i18n.py` flags keys
referenced by `interface.js` but absent from the English base, which render their raw fallback in **every**
language, and it was failing with 33 of them. This fixes the registration/mining path and everything added
on 2026-08-14/15 — 10 keys × 16 languages. 23 remain (`quorum.autoYes*`, `shield.*`), all pre-existing;
left rather than bulk-translated blind, since they deserve the same care.

Also: three Czech strings used **`epochová`**, an adjective Czech does not form from *epocha* — and the
real one, `epochální`, is a false friend meaning "momentous". Replaced with the genitive (`úkol epochy`,
`atestace epochy`), and a doubled "epoch" dropped from the duty message.

## Also

- **Apps tab in the wallet**, linking to `nadochain.com/apps` (the canonical URL — `/apps.html` 301s to
  it), styled like the existing Web tab, translated in all 16 languages.
- **`config.py` wrote a stale auto-bond default.** It baked the literal `80` while
  `protocol.AUTO_BOND_DEFAULT_PERCENT` had been raised to `99`, so a **fresh install** compounded at a
  different rate than a config that merely lacked the key — two nodes installed a week apart behaving
  differently with no way to tell from the outside which you had. It now writes the constant.

## Validation

Full suite: **264 passed, 30 failed, zero regressions** — the failure set is byte-identical to the
v1.0.0-beta.3 run, and every one of those 30 was already reproduced at v1.0.0-beta.2 (settle/STARK
proving, games, and browser e2e that need a display). All 14 constants the wallet mirrors from protocol.py
verified equal, served asset stamps match their files, and the fleet is 8/8 in lockstep with
`disagree=0`.

## Not in this release

A faucet change making the operator key rotatable on-chain was written and then **reverted** — the
mechanism that matters (`state.transfer_contract`, which moves contract ownership with cid and storage
preserved) already existed, and modifying a funded contract was not worth the risk for what it added.
Nothing was ever deployed; the built code matches the on-chain contract exactly.

---

## v1.0.0-beta.3 — a fleet fork of my own making, and the guards that close the class

`v1.0.0-beta.3` · 2026-08-15

> **CONSENSUS.** Two changes bind: the number<->hash index is now bounded by protocol rule, and the
> index-prune watermarks are excluded from the L1 state root. A bounded repair window
> `[10047, 16000)` let the fleet cross the damage without a reroll; it has already expired and full
> enforcement is back on. No reroll, no lost balances, no lost history.

## The incident: a disk-retention counter reached consensus

The index-retention work below wrote two watermarks into the `meta` sub-DB —
`index_pruned_below_num` / `index_pruned_below_hash` — recording how far a node had pruned **its own
disk**. `meta` feeds `l1_state_root()`, which is committed into every block header, and the new keys
were never added to `ROOT_EXCLUDED_META_KEYS`. So a node's storage policy became consensus state.

The split was clean and both sides were right. The index prune first fires when finality crosses
`INDEX_RETENTION_HASH = 10 000`, so at block **10047** every ROLLING node wrote the watermark and its
committed root moved, while every ARCHIVE node — which never prunes, so never wrote the row — computed
the old root and correctly refused to extend. The fleet fragmented across three heights.

**Diagnosed by replay, not by inspection.** Restoring the wedged node's OWN checkpoint at 10000 and
replaying its OWN bodies forward reproduced `c55b376f31ee1296` — so its state was never corrupt; it was
the honest result of applying the blocks. On that same state:

    root with the watermark EXCLUDED : c55b376f31ee1296
    root with the watermark INCLUDED : 00f00a01e387ccf3   <- the root committed in block 10047

Bit-for-bit. That is what turned a guess into a diagnosis.

**Recovery without a reroll.** The roots already committed over the affected span encode one node's disk
state, so they are unverifiable *by construction* — an archive node never held the value at all.
Enforcing them wedges every honest node permanently. So the equality comparison, and only the
comparison, was suspended across `[10047, 16000)` and re-armed at a height every node agreed on;
hash chain, producer signature, cumulative weight, tx validity and per-tx state transitions stayed
enforced throughout. The fleet crossed 16000 with an archive node and five rolling nodes computing
identical roots, zero divergence.

## The tests that should have caught it, and why they did not

Both failures were the same shape: a test that asserts a **literal** instead of a **property** cannot
fail until someone has already performed the act it was meant to enforce.

- `test_seed_divergence` asserted `ROOT_EXCLUDED_META_KEYS == frozenset((...))`. It could only go red
  after the missing key had been added. Now containment plus a behavioural check — a node that has
  pruned must compute the same root as one that has not, and the root must not move as pruning
  progresses — plus the converse, that a block-derived row still DOES move it.
- **New:** `tests/test_no_local_state_in_root.py` reads `kv_ops.py`, extracts the meta keys written
  inside `prune_*`/`gc_*` functions, and requires each to be excluded. A future prune that stashes a
  watermark fails the day it is written, not the day finality crosses its threshold in production.
- **New:** `tests/test_rollback_symmetry.py` asserts rollback is the exact inverse of apply against the
  REAL `incorporate_block`/`rollback_one_block`. The existing round-trip check hand-copied both
  sequences ("mirrors ...") and so tested a replica that stayed symmetric while production drifted.

## Storage: rolling by default, and the last unbounded store bounded

- **Rolling mode is the default.** An archive node keeps every body forever — measured at 133 MB/day,
  **~47.6 GB/year**. Fine for the one box hosting an explorer, unreasonable for volunteer VPSes; and a
  node that fills its disk stops UPDATING, then forks. Rolling keeps state and the number<->hash
  indexes, dropping only bodies older than the retention window, over a hard consensus floor config
  cannot lower. Four independent decision sites now move together, pinned by test.
- **`config_version`.** A changed default reached new installs and nothing else, because
  `create_config` writes every default at install time and is create-only — the installer's value is
  indistinguishable on disk from an operator's choice. Observed directly: flipping `archive` moved
  exactly the ONE node whose config predated the key. One-time migration, narrow (only keys still
  holding the old default), and a deliberate `"archive": true` set afterwards survives.
- **The number<->hash index is bounded by protocol rule** (`doc/index-pruning.md`). At 144 B/block it
  was ~7 GiB/decade and the dominant term once bodies and tx history are pruned. It could not be a node
  setting — every carried row feeds `state_digest`, so differing depths split `snapshot_hash`. The
  window is keyed on the checkpoint height C every node already agrees on: `[C-N, C]`, with
  `N_num = 50 000` (~2.1x the deepest consumer) and `N_hash = 10 000` (~222x `FINALITY_DEPTH`, since its
  only reader is a tip-local dedupe guard). Enforced on IMPORT as well as export, so a donor shipping
  out-of-window rows has them dropped rather than trusted. Measured e2e on a 60 000-block chain:
  **50% of the transferred payload dropped**, joiner still resolving the 24 000-deep lookback.

## Archive nodes stop lying about what they hold

- **A fresh archive node refuses snapshot bootstrap.** It backfills 265 bodies behind its anchor and
  nothing older, ever — so `archive: true` used to yield a node that syncs fast, looks healthy, holds
  nothing before its snapshot, and advertises "archive" to peers who read that as "can serve history".
  Refused, naming every route to a real archive.
- **Wedge recovery is NOT refused** — that node is on a fork it cannot leave by rollback, so declining
  leaves it wedged forever serving nothing. It now logs the exact range lost and tells the operator to
  re-seed.
- **`earliest_block_height` in `/status`** — the body horizon. `node_type` answers "do I prune?";
  callers were reading it as "can you serve history?".

## Registration

- **Renewals stopped re-broadcasting.** Reported as "renewal is especially difficult today", and it was:
  552 registers from 37 senders, ~27 attempts each, every one rejected "sender already recerted this
  epoch" — the first landed and the rest were noise. `maybeRenewLease` guarded on a flag cleared when
  the SUBMIT returned, not when the tx LANDED, and its only other signal (`acc.reg_epoch`) is on-chain
  state that cannot move until mined. Widening `POSW_TARGET_MARGIN` 30 -> 90 took that window from 3 to
  9 minutes and the retries scaled with it.
- **The target margin is sized to the work owed**, not the worst case: a base renewal now lands in
  ~13 blocks (78 s) instead of 90 (540 s), while an expensive entry proof on a slow phone still gets the
  full window.

## Validation

2000-transaction stress test after recovery: **2000/2000 accepted, 2000/2000 mined**, all 147 recipients
credited, peak 44 txs in a block, 2.55 tx/s sustained, mempool building a backlog and draining it — and
**zero state divergence across the whole run** with all nodes in lockstep. The submit rate limiter
(30/min per IP per node), not the chain, was the ingestion ceiling.

Test suite: **263 passed, 30 failed, ZERO regressions** — every failure reproduces at v1.0.0-beta.2 and
predates this release (settle/STARK proving, games, and browser e2e that need a display). The one apparent
regression, `pool_ui_e2e.mjs`, was a 180 s timeout on a box that was mining and had just absorbed the
stress test; it passes in 480 s, and `pool.html` does not load any file this release touched.

A second, unrelated fork appeared during validation: `202.91.32.228` — the node that had been stuck at
height 63 with a frozen core loop all day — diverged alone at h17313 on a HEAVIER chain. Two safety
mechanisms did their job with no operator action: the state-root gate **refused the heavier chain** rather
than following weight into invalid state, and the dead-fork probe flipped to `stranded`, purged, resynced
and rejoined. Cause not established — it predates none of the fixes here, sits 1300 blocks past the repair
window, and the node destroyed its own evidence while healing. Recorded as unexplained rather than
attributed to a guess.

---

## v1.0.0-beta.2 — new miners could not join, and auto-bond compounded the wrong coins

`v1.0.0-beta.2` · 2026-08-13

> **CONSENSUS FLAG DAY.** `POSW_ANCHOR_OFFSET` moves 30 -> 150 and a new `POSW_TARGET_MARGIN = 90` sizes the
> proving budget. `validate_transaction` re-derives a registration's PoSW anchor from its own `max_block`, so
> a node on the old offset computes a different challenge and rejects every honest registration. No compat
> path, no height gate: update the whole fleet. No reroll — chain state is untouched.

**New miners could not register, and the error said nothing useful.** A `register` lands at *exactly*
`max_block`, and its anchor (`max_block − POSW_ANCHOR_OFFSET`) must already exist when proving starts — so a
client targeting `tip+M` can only pick `M ≤ offset`, and `M` blocks was its entire proving budget. That
budget (30 blocks, 180 s) was never a function of the *work* the difficulty demands, and the two had drifted
far apart: an entry registration owes `POSW_ENTRY_MULT × rate` = up to 512 × `POSW_T` = 512M sequential
hashes. Benchmarked against the hasher the miner actually ships:

    WASM blake2b (what the browser uses)     3.17M hashes/sec
    pure-JS fallback (WASM unavailable)      0.07M hashes/sec      <- 45x cliff

    entry at the 96x that was live (96M)     desktop  30s | mid phone 121s | slow phone 303s   [window 180s]

The phone finished a **perfectly valid proof for a block the chain had already passed**, the submit was
refused, and the wallet reported *"the relay rejected the registration"*. Offset 150 / margin 90 gives a
540 s budget and makes the anchor `tip−60` — 60 blocks deep at prove time, which is finally past
`FINALITY_DEPTH` as the constant's own comment had always claimed. **The anti-Sybil cost does not change by
a single hash.** The 512× worst case still does not fit on a slow phone; that case only occurs when the rate
multiplier is pinned at its 16× cap by a sustained registration flood, which is when throttling entry is the
point.

**Auto-bond compounded coins it was never asked to touch.** It measured "newly-mined earnings" as the rise
in spendable *balance*, which is not the same thing — it swept up transfers, faucet payouts, bridge
deposits, and, worst, a **matured `withdraw`**: the coins the operator had just deliberately taken *out* of
savings went straight back in behind another 24 h timelock, at 99% on a node. Leaving the bonded lane was
silently self-reversing, once per unbond, forever. Both the node (`core_loop.maybe_auto_bond`) and the
wallet (`autoBond`) now baseline on `produced` — the consensus counter of what the address actually mined,
which moves only on a won slot. A clamped bond consumes only the slice of the gain it covered, so the
remainder stays claimable instead of being written off.

**Also:**

- `/posw_difficulty` answered for a landing block nobody uses (`tip+6`, the CLI's margin) while every browser
  miner targets `tip+margin` — two anchors that straddle an epoch boundary for 24 of every 60 heights.
  `posw.verify` is EXACT-T, so whenever the rate multiplier differed across that boundary an honest
  registration was rejected. Latent while the multiplier sat at 3×; live the moment it stepped to 2×, which
  it did that afternoon (24/360 heights in the window then disagreed). Callers pass their own `max_block`,
  and `required_t` now comes from `required_posw_t()` itself rather than a second copy of the formula.
- `nado_cli register` called that endpoint **bare**, so it never saw the entry multiplier and under-worked
  every first CLI registration by 32×. `mint_multiplier()` — which returned the rate multiplier alone and was
  the obvious-looking thing to reach for — is deleted rather than left as a trap.
- **`nado_cli withdraw`** exists. `unbond` only records a request; the only code that ever finished the exit
  was the browser wallet's `refreshUnbond()`, so a headless operator who unbonded had no way to claim the
  coins back at all.
- The wallet now says when WASM is unavailable (that path cannot finish a registration in any window), and
  `poswRate()`'s flat 700,000 guess — wrong by 4.5× one way and 10× the other — is seeded from the backend
  that will actually run.
- Explorer: an account read the `registered` flag alone and announced *"yes (OPEN-lane miner)"* at an address
  that was also the largest bonded producer on the chain; lanes are not exclusive. Fidelity was shown out of
  1000 when `FIDELITY_CAP` is 30, telling a fully-ramped miner it was at 3%.

## A dead RANDAO reveal killed the whole epoch duty, forever

Reported from a live session, once a minute: `Epoch duty rejected: … No matching commit for this reveal`.
A bonded validator's FFG attest (epoch X), RANDAO commit (X+2) and reveal (X+1) ride in **one** `duty` tx,
so a reveal the chain can never accept fails the whole transaction and takes the attest and the next
commit — both perfectly valid — with it. The validator silently stops attesting for FFG and stops
committing for future epochs, and retries forever, because the rejection never matched the "nothing left
to post" pattern.

The rejection is permanent, which is what `_randaoDead` was declared for ("a resubmit can never succeed")
— and nothing ever added to it. A commit for epoch E must be posted in E−2 while its reveal lands in E−1's
finalized window, so by the time a reveal is refused for a missing commit that window shut an epoch
earlier. Now: mark it dead, drop the reveal section, resubmit at once so the attest and commit still land.

## A node that cannot update itself now says so

Four nodes stopped updating and stayed stuck for a day while answering `/status` with
`update_capable: true, update_blocking: [], update_remote_reachable: true`. Nothing in the diagnosis
looked at the host, and `update_available` is derived from the last *successful* fetch — which on a node
whose every fetch fails can never learn that origin moved.

`git fetch` was dying with `fatal: unpack-objects failed`. I reproduced that exactly (60 MiB loopback
ext4, fetching as the unprivileged service account) — and then the new telemetry **disproved it as the
cause here**: `89.143.197.28` reported 1424 GiB free and was still failing. git prints that line whenever
the `unpack-objects` child dies for *any* reason, so the message cannot separate ENOSPC from inode
exhaustion from an OOM-kill. All three are now measured, with the last fetch error, and surfaced in
`/status` (`update_free_disk_mb`, `update_warnings`) — the warning band fires with ~1 GiB of headroom,
days ahead, where `blocking` only fires once the node is already stranded.

`check_and_update` also repacks and retries once on a space-shaped failure, and both fetch call sites pass
`-c transfer.unpackLimit=1` so an incoming pack stays a pack (measured: 2030 loose objects = 35.1 MiB vs
17112 packed = 22.6 MiB). **Measured limit, stated in the code:** `git gc` writes the new pack before
dropping the old objects, so it needs free space of roughly the pack size — on a 13 MiB `.git` it failed
at 6 MiB free, at 4, at 2 and at 0. The retry rescues loose-object bloat, not a full disk. Only the early
warning catches that.

## Also

- **`nado_cli withdraw`** exists. `unbond` only records a request; the only code that ever finished the
  exit was the browser wallet, so a headless operator who unbonded could not claim their coins back.
- **`execJSON()`** — every shielded-pool call reached the exec node as a bare `(await fetch(…)).json()`.
  `nado-exec` restarts independently of the relay, and on an HTML error page that surfaced to the user as
  `Unexpected token '<', "<!DOCTYPE "… is not valid JSON`. `rpcJSON` had handled this for the relay all
  along; the exec node had no equivalent.
- **Three dead code paths the suite was already reporting.** `memserver.py` used `os.environ` without
  importing `os`, inside a bare `except` — it raised on every boot and silently pinned
  `tx_history_retention_blocks` to 0, so that setting has never worked on any node. `self_update.py`
  called `_restart_services()`, which has never existed, so the stale-checkout self-heal reported an error
  instead of restarting — and hid it, because `_stale_acted` is set on the line above the failing call.
  `mint_multiplier()` returned the rate multiplier alone, so anything minting from it under-worked an
  entry registration by 32×; deleted rather than left as a trap.
- **Two tests were hiding bugs rather than catching them.** `test_stale_checkout_restart` patched
  `SU._restart_services` — assigning a name the module lacks *created* it, so the test was green over a
  production `NameError`. `test_auto_bond`'s fixture credited balance without touching `produced`, i.e. it
  could not tell a mining reward from a receive — precisely the confusion behind the auto-bond bug.

---

## v1.0.0-alpha.12 — the RECORDS half lands, and the fleet stops forking

`v1.0.0-alpha.12` · 2026-08-08

# v1.0.0-alpha.12 — the RECORDS half lands, and the fleet stops forking

575 commits since v1.0.0-alpha.11 (2026-07-18 → 2026-08-08). Two headlines: a settle proof covering **both
halves** of the exec state now proves, verifies and **lands on chain**, repeatably; and the fork-recovery
path was rebuilt from measurement instead of inference after a series of live wedges.

Chain rerolled to **alphanet-13/14** (AUX-EXT) and onward during the cycle.

---

## Proof-carrying settlement of contract state

The records half had never once settled by proof — every span whose records moved was refused before proving
and rode the bonded quorum instead.

- **First ever**: block **11528**, `cursor=11040`, `INLINE-PROOF`, 69.3 MiB — produced by a *peer*, with the
  block hash identical across the fleet at a finalized depth. Repeated at block **12009** and steadily since.
- Six distinct blockers, all **one shape**: every guard in the settle pipeline had been written for the KV
  prove, and the records prove was added later. It ran *in front of* the in-flight guard and stacked
  concurrent copies (76s → 262s on identical work); was then gated on a flag nobody raised; that gate sat in
  a branch a records-free span skipped; and its cryptographic verdict was re-derived on every mempool
  revalidation, ~1000s at a time, stalling the node twice.
- `inert` is computed from a block's *transactions* before the accrual hook runs, so a boundary block
  accruing to N miners with no transaction is stored `inert=1` with N effects. Fixed **verifier-side**:
  `inert` lives in `meta`, which feeds the L1 state root, so changing it would fork the fleet.
- A proof-carrying settle is an **exact-landing** transaction, so its deadline must exceed the *verifier's*
  cost, not propagation. Records-bearing settles get a 330-block runway; KV-only keeps 60.
- The batch merkle-update AIR moved the position into a **public periodic column**, replacing 256 boundaries
  per segment — K=9 went from a 35.7 GB OOM to ~1.6 GB, and the binding got *stronger* (checked on every
  absorb row rather than pinned once per level).

## Verification: 1267s → 26.9s (~47×)

- **97.6% of it was one line.** Every dense periodic column was re-evaluated by an O(T) Horner pass **per
  query** — 320 queries × 16 columns × 131072 coefficients, in pure Python. Found with `py-spy` on the live
  verifying thread, after three wrong diagnoses ("the proof is too big", "the margin is too small",
  "verification is inherently too expensive").
- The fix is an **identity, not an approximation**: the query point is a *domain* point, so a periodic
  column's value there **is** its coset-LDE evaluation at that index — how the prover already computes it.
- Caching those LDEs across proofs took the remaining term down a further **9.2×**. LRU with
  admit-on-second-use, because the per-proof position column is unique and caching it on first sight evicted
  exactly the columns that recur.
- The verifier now **warns when a dense periodic column could have been declared structured** — an
  O(period) path that already existed and nothing pointed authors at.

## Payouts in proof

A `PAY` moves bridge balances and is an *execution* outcome that never appears in the calldata, so the
incorporate-time derivation is structurally blind to it and every span containing one was refused. Both sides
now derive it through the **same reader** — the verifier from the proof's io log, the prover from a dry-run
of the same calls — with the payee resolved through a registry rebuilt from committed calls, so nothing is
taken on the prover's word. Shipped unconditional, while every span on chain still has `calls=0`.

---

## Consensus, fork choice and recovery

The largest theme after settlement. A run of live wedges was traced and closed:

- **A duplicated validator key forks the fleet** and presents as a phantom write.
- **A lone forker could never recover**: one silent peer could veto it forever; unanimous isolation now
  overrides the weight tie-break, and an *isolated* node still heals via a lone-seed weak-subjectivity
  exception.
- **A minority clique could self-finalize** — the heavier-foreign-claim floor veto was restored, agreement is
  weight-qualified, and finalized-height disagreement is classified as a dead fork.
- **Re-anchor is a local identity change**: all derived state dies with the old chain, so donors must prove
  they can extend a snapshot. Fork resolution discovers its search floor, since pruned peers cannot answer at
  h0; donor gates stopped probing the wrong block and wedging the node in a re-anchor loop.
- **State-wedge escape**: detect corrupt local state under agreeing bodies, hold minting, re-anchor, and
  refuse double-apply at an occupied height.
- **`fork_resolution` is now authoritative** — one measurement decides the fork state, replacing a ladder of
  five inferences, which was deleted.
- Peer benches escalate to 2h and strike a *moving* fork's advertisers and minority clusters, not just static
  lone holders; seeds are exempt and a served batch heals the record; foreign-protocol peers are invisible to
  weight comparisons.
- A node that purges now **exits** rather than lingering as a zombie; the `normal_mode` dead-fork self-check
  was disabled after it caused a purge storm.

## In-circuit ML-DSA-44 verification

The signature-aggregation track reached a complete circuit:

- **Keccak-f[1600] / SHAKE arithmetised** — the gating primitive, with the full 24-round permutation proving
  and verifying in-circuit, then chained into a SHAKE sponge.
- Sub-circuits for the 256-point negacyclic NTT (forward, inverse, pointwise), decompose/UseHint/hint weight,
  the signature and pubkey decoder, and the XOF-driven rejection samplers (ExpandA, SampleInBall).
- Assembled into a complete **ML-DSA-44 verification**, and an assembled signature **proof** via
  heterogeneous recursion, plus the block-format half: block authorization commitments and detached evidence.

## Contracts and games

- **`lend`** — new contract: peer-to-peer collateralised fixed-term loans with no oracle, browser half
  (offer/borrow/repay/collect), deployed and listed.
- **Fund-lock class closed**: horizon reclaim added to five banked/staked games, fixing the BHASH-prune
  lock where a pinned height with no refund horizon strands stakes forever.
- **Audit remediation**: two live-theft bugs and three regressions from the reclaim work.
- **One-command recovery from a chain reroll** (deploy + rewire + restamp + verify), which the alphanet
  rerolls needed repeatedly.
- Autogame: fused `march()` settle+commit (one tx per leg instead of two round-trips), weapon classes in
  consensus, per-tile legality instead of hand-written action lists, and "THE MISTS" to conclude a run whose
  terrain aged past the block-hash horizon.

## SDK and wallet

- The SDK absorbed what twelve games were each hand-rolling: the play/practice mode pair, the banked-game
  profit board (written four times), the fixed-odds book (shared by hamster and bet), and percent sliders.
  One **settle-or-refund** rule now backs the four stuck-stake escapes.
- Tip-age pend expiry became **opt-in** after proving a fleet-wide hazard; status text says "the chain isn't
  advancing" rather than a misleading "confirming (~1 min)".
- **Shielded**: an amount is now spendable across several banknotes (the circuit is 1-in/2-out, so it splits
  into several transfers, largest first, reporting honestly on partial failure), and claim codes are
  delivered sealed over NADO's message pool instead of copy-paste.
- **Bug fixes that mattered**: leaving savings never once worked (the withdraw amount went out as a string);
  the pre-approved recipient never reached wallets that had already opened the tab; chain_id is re-adopted
  before every automated signing.
- Assets: metadata URI, delegated-spend UI, issuer-updatable logo/link, reserve vault UI.
- Auto-vote-yes on treasury proposals, opt-in then scoped ON to the project address.

## Telemetry and invariants

- **Daily network telemetry** on the wallet Stats tab: transactions (stacked by type), fees, miners, peers,
  plus consensus-quality gauges (tx volatility, upcoming-block agreement) with a warm-up gate.
- Reorg telemetry — deepest single reorg per day — and a sampler watermark that resets on a reroll so
  post-reroll days are not blank.
- Invariants gained a fifth domain (assets) with its own direction vocabulary; severity follows direction
  (stranded coin is not a mint), escrow checks actually run, and a skip can no longer read as a pass.

## Operations

- The **self-updater repairs a STALE native library**, not just a missing one — a peer had stopped producing
  blocks entirely because it fast-forwarded across a commit touching `native/*.rs` and kept its old `.so`. It
  refuses on a dirty tree, verifies the rebuild cleared the staleness, and restarts only if the bytes changed.
- The **exec node is installed by default** (`--no-exec` opts out): it is where the DA store lives, and a
  fleet running only L1 has no store anywhere to serve a shard.
- **L1 forwards `/da`** to its own exec node, so DA is reachable on the port peers already expose.
- The soundness calculator reports the **challenge field the code is actually in** (it printed `GF(p^2)`
  beside an `E` of 192 bits, which is `GF(p^3)`).

---

## Known and unchanged

- **DA still cannot deliver** on a fleet whose other nodes run no exec node. The code is ready; the
  deployment is not, so proofs continue to ride inline.
- **The K→1 fold is enabled but has never run.** It requires exec calls, and every span so far has `calls=0`.
- The six `_KNOWN_UNDERIVED` recipients still send their spans to the bonded quorum — reroll-gated, because
  the derivation feeds `meta` and therefore the state root.
- FRI parameters stay at blowup 2 / 320 queries / 18 grind (156-bit provable). Checked against StarkWare's
  live stack rather than assumed: their base prover is also blowup 2, and their cheaper queries come from
  targeting 96 bits, not from a technique we lack.

---

## v1.0.0-alpha.10 — alphanet-6: the frozen settled root + the O(1) recursion stack

`v1.0.0-alpha.10` · 2026-07-17

# v1.0.0-alpha.10 — alphanet-6: the frozen settled root + the O(1) recursion stack

189 commits since v1.0.0-alpha.9. The headline: the chain rerolled to **alphanet-6** with a settled-root
scheme that is **final** — every remaining roadmap feature rides the same tree as a forward change, so no
future genesis reroll or hard fork is needed.

## alphanet-6 — the frozen settled state root
- **THE settled root** is now `rnode(KV half, RECORDS half)` — two depth-256 sparse **alghash2** Merkle trees
  (`execnode/exec_root.py`): contract storage at in-circuit-provable `slot_key` positions; bridge/dividend
  balances, withdrawal records and pool/message digests as domain-tagged records (digests committed in the
  256-bit position). One root serves execution AND exits. Depth 256 saturates the hash's 128-bit collision
  resistance — the scheme never needs a depth bump.
- **All four L1 exits** (bridge_withdraw / xmsg / dividend_withdraw / unshield) verify ONE ~1KB packed sparse
  record against the settled root. **Settle-with-proof** verifies chained sparse bound epochs over the KV half
  (records half pinned unchanged — the enforced restriction until record transitions are proven in-circuit);
  quorum remains the liveness floor. Both paths deterministic on-chain — fork-free by construction.
- **Balances carried exactly**: Δ=0 conservation (94,699,606,504,777 raw, 110 accounts, byte-identical
  seeding), incl. pending bridge/dividend/unshield exits paid at genesis (old-scheme proofs don't survive a
  root-scheme change). `tools/alphanet6_carryforward.py`.
- All 18 contracts (16 games + faucet + scrapline) **redeployed upgradable**; deterministic cids meant 10
  frontends needed no changes.

## The O(1) settlement/recursion stack (doc/zk-recursion.md §5–5c)
- **In-circuit STARK verification, end to end**: verifier-authoritative FRI verifier, composition spot-check
  AIR, THE FOLD (one proof verifies many), recursion DEPTH (fold-of-folds), heterogeneous folds (different
  AIRs, row+two-phase), authoritative depth.
- **State-root binding**: in-circuit merkle-update AIR (position-pinned), state transitions, in-circuit io
  replay (K→1 folded), in-circuit `slot_key` derivation, calls/io commitments, LogUp multiset equality.
- **The sound cross-proof io binding** via DEEP out-of-domain evaluation (`deep_eval`, `io_bind`) — the
  challenge post-dates both commitments; no public-io shortcut. Exec verify off O(#io) via committed periodic
  tables (`verify_epoch_o1`, O(#calls)). Single-bundle settlement aggregation = O(1) crypto in #io.
- **Holistic native (Rust) prover**: the whole prove pipeline (LDE → Merkle → composition → FRI → openings) in
  a persistent u64 arena, byte-identical to the Python path; plus native grind, constraint-IR composition
  (7.6×), fast Goldilocks reduction (~2.3×), whole-tree recursion Merkle (~2.1×).
- **On-chain settle-with-proof**: trustless validity settlement recorded as a deterministic on-chain marker.

## Consensus & node
- Partition-wedge fix: corroborated depth finality + escalated re-anchor (universal rules, no activation gates).
- Generous tx landing window (no more "Target block too low" re-gossip floods); mempool perf fix (pool_gen
  cache keying); history-index re-anchor purge.
- `install.sh --auto-update`: systemd timer that fast-forwards origin and restarts the node (interactive
  prompt during install).

## Games & UX
- **New games**: Stormhold (deck-building duel, hidden hands via commit-reveal, creator-picked kingdoms) and
  Scrapline (auto-battler duel + solo gauntlet with on-chain daily highscores).
- **Faucet**: reserved L1 sink → fixed-name upgradable contract → PoW-gated free play, live end-to-end.
- **Practice modes for all 15 games** — free in-browser play, zero chain; provable practice-run leaderboards.
- Banked-game hardening: solvency fix (over-bet drain + unsafe close), live-pool UI coverage, max-bet caps,
  sticky-merge for append-only maps ("win rollback" gone).
- Wallet: **adopts the relay's chain_id dynamically** (chain upgrades self-resolve — no more baked constant),
  one SDK share() everywhere, trusted-games list, peer world map, SEO wiring.

## Docs
- `doc/vision.md`: the four proof-system goals (Succinctness, Composability, K→1, O(1)), validity-vs-canonicity,
  and §6 SCALE-OUT (O(1) per node, Θ(N) total) — honest about verification vs data.
- `doc/zk-recursion.md` §5c: the assembled O(1) architecture, soundness ledger, and deployment record.

---

## v1.0.0-alpha.9 — zkVM execution proofs (issue #85)

`v1.0.0-alpha.9` · 2026-07-14

The field-native **zkVM** is now the only contract runtime, and contract execution is **provable**: a call is applied by verifying a STARK + replaying a tiny public I/O log instead of re-executing, and a whole epoch of calls settles as **one** proof the base layer checks in ~0.3 s regardless of call count. Post-quantum throughout (FRI + Goldilocks + Poseidon-style hash, no trusted setup).

## Shipped
- **Two-phase STARK + LogUp** (`stark/stark.py` `aux_spec`, `stark/logup.py`) — memory-checking machinery; one-phase path byte-identical (live shielded proofs unaffected).
- **zkVM** (`execnode/zkvm.py`, `zkvmasm.py`) — one step = one trace row; alghash sponge, byte-limb compare/divide windows, storage/payout/randomness/return as a replayable public I/O log.
- **Execution AIR** (`stark/vm_circuit.py`) — 101 columns, 4 LogUp buses; a real call proves ~25 s, verifies ~0.25 s.
- **Epoch aggregation** — N calls across many contracts prove as ONE trace; L1 verifies one proof per epoch.
- **Epoch settlement proof** (`execnode/settlement_proofs.py`) — binds pre/post zkVM state root, installs into `ops.settlement_ops.set_settlement_verifier` (justify a root by proof, not bonded quorum).
- **stackvm deleted** — no legacy runtime, no history replay; `DEFAULT_RUNTIME=zkvm`; new `zkvm_examples.py`.

All new suites (`test_zkvm*`, `test_stark_aux`, `test_settlement_proof`) plus the full consensus / shielded / exec suites pass.

## Pending — alphanet-5 cutover (gated, not in this release)
Games return only as zkVM ports, and that is a coordinated destructive cutover, not performed here:
1. **Reboot to alphanet-5** — regenerate `genesis_alloc.dat` from the live chain first so balances + bonded stake carry forward (block-0 seeding doesn't change the genesis hash); exec-side balances + dividends foldable too; contract-pot escrow needs an explicit refund rule.
2. **Migrate games** — zkVM slots are flat digest-keyed (not `Object.keys`-enumerable), so each game needs an index-based state model in both contract and frontend, then redeploy + re-wire `/games`.

Until then alphanet-4 keeps running the last stackvm build.

Closes the design in issue #85.

---

## NADO v1.0.0-alpha.8 — alphanet-1: fork-choice fix, multisig, 10× sync, network hardening

`v1.0.0-alpha.8` · 2026-07-07 (pre-release)

> ⚠️ **BREAKING — CHAIN RESET since alpha.7.** The frozen-weight fork-choice wedge (below) was fixed with a clean relaunch: new genesis (all relaunch-2 balances **carried forward**), then an in-place rename to chain id **`alphanet-1`**. An alpha.7 node cannot follow this chain. Upgrade: `git pull`, stop the node, `rm -rf blocks/ index/`, start — keys and carried balances are untouched.

## Consensus

- **Frozen-weight wedge fixed (the alpha.7 stall).** The B_MIN raise could zero `total_bonded_shares`, freezing cumulative fork-choice weight network-wide and wedging nodes on their own tip. Fork weight now carries an unconditional `total_bonded_shares + 1` term from block 0, so weight strictly grows every block regardless of bonding state.
- **Opt-in M-of-N multisig accounts.** The address *is* the policy — `blake2b(['nado-msig-v1', M, sortedMembers])` — no script language, no on-chain setup; fund it like any address. A spend carries the descriptor plus independent member signatures over the txid, collected in any order over any channel. Live immediately (no activation gate), with web-wallet and CLI flows and a `/multisig` deep link.
- **RANDAO beacon duty, now optional.** Bonded validators commit/reveal beacon secrets; enforcement (`RANDAO_ENFORCED`) ships **off** after live testing — no production rights are forfeited for a missed reveal. Full reorg revert-symmetry, multi-validator mixing, and secret-withholding tests included.
- **Sybil-stall hardening.** Forked-away or lying peers can no longer halt block production: tips that repeatedly fail to deliver a valid heavier chain are excluded (auto-clearing), and peer admission is gated on `chain_id`, so a foreign chain's advertised weight never enters the consensus pools.

## Sync — roughly an order of magnitude faster when behind

- **500-block, byte-budgeted batches** (was 50/request) with a hard serve-side byte cap that keeps any batch far under the client's decompression-bomb guard; old peers transparently serve less.
- **Prefetch pipeline:** the next batch downloads in a background thread while the CPU verifies the current one — sync is verify-bound, so the network transfer now costs ~zero wall-clock.
- **Donor selection rewritten:** all in-memory checks run before any network dial (the old code sent an HTTP probe to *every* peer per candidate tip, every second), and the chosen donor is cached and revalidated with a single dial per pass.

## Networking & node hardening (operational audit)

A four-reviewer sweep over the peer/mempool/consensus loops; all confirmed findings fixed:

- **Mempool lock:** a transaction acknowledged with "Success" could be silently dropped by a race between the HTTP thread and the per-second drain. All pool mutations are now atomic.
- **Double-spend purge fixed:** the sender-purge skipped every other transaction (remove-while-iterating) and missed one buffer entirely; the peer purge queue had the same bug.
- **Consensus-freeze fixed:** one peer advertising a status dict without a hash field aborted every consensus refresh, forever.
- **OOM vector closed:** the one peer fetcher that read an untrusted response without a size cap (reachable via `/announce_peer`) is now capped.
- **Rate limiter scoped per endpoint:** the wallet's own status polling could exhaust the shared per-IP budget and 429 its transaction submissions.
- **Hot-path CPU:** O(n²) mempool dedup → O(n); buffer culling no longer re-serializes the whole pool per dropped tx; full-pool downloads are skipped for peers whose advertised pool hash matches ours; periodic duties (FFG/RANDAO/auto-bond) run once per new block instead of 3+ full account scans per second.

## Forum & web

- **Forum moderation toolkit** (forum.nadochain.com): runtime-grantable moderator roles, ban/unban with instant session revocation, soft delete/restore for threads and posts, thread move/lock/pin — all surfaced in the UI; bootstrap admins via `FORUM_MODS`. Forum linked from the nadochain.com nav and footer.
- **Web wallet:** network tag in the header (red on chain-id mismatch with the relay), every dynamic string (logs, errors, banners) translated into all 15 non-English languages, registration self-heals a stale "didn't confirm" state, browser RANDAO duty for bonded stake, proper social-preview card.
- **Emission page:** "How the majors were born" launch-fairness comparison (BTC/ETH/XMR/LTC/DOGE/XRP/SOL) with premine-at-launch visuals.

## Docs

- **Every function in the codebase is now documented** — ~1,000 docstrings added across ops/, loops/, execnode/, stark/, clients, tools, and all 480 test functions; README/whitepaper updated for mandatory-RANDAO-era changes and fork-weight semantics.

## Full changelog

`git log v1.0.0-alpha.7..v1.0.0-alpha.8` — 34 commits.

---

## NADO v1.0.0-alpha.7 — Bond-elastic super hard money + 10s pacing

`v1.0.0-alpha.7` · 2026-07-05 (pre-release)

## Economics — bond-elastic emission ("super hard money")

Block reward is now **flat and fee-independent**: `reward = BASE_SUBSIDY · m(r)` where `m(r) = M_MIN + (1−M_MIN)·e^(−k·r)` and `r = bonded / total_supply`.

- **BASE_SUBSIDY = 0.1 NADO** — the *maximum* emission per block (no ceiling elsewhere; max emission is computed directly from base × m(r)).
- **M_MIN = 0.15, k = 4** — tuned final. Emission shrinks as more supply is bonded; a perpetual tail (~52,000 NADO/yr at 10s blocks) keeps the network alive with **no supply cap**.
- **Fees are destroyed**, so under real usage the chain is **net-deflationary**. Higher usage now *reduces* net issuance (reversed from the old model).
- Integer-only multiplier table (101-entry bps lookup) — **no runtime floats in consensus**, read from committed parent state, fork-safe.

See `doc/bond-elastic-emission.md` for scenarios + tables, and the new **interactive simulator** at https://nadochain.com/emission.html

## Block pacing + mempool — full rework

- Replaced the stale 0/1/2/3 period system with a clean `init → building → produce` mode driven by **block_time (default 10s)**. block_time is local pacing only, never consensus.
- **Continuous mempool drain** every loop iteration — mempool txs are no longer dropped at short block times.
- **Rollback tx reinsertion**: reverted-block transactions are re-merged into the mempool instead of lost.

## Consensus / staking

- **B_MIN raised 100 → 1,000 NADO** (BOND_CAP → 100,000) — no dust staking.
- **Bootstrap open-lane fallback**: when the bonded lane is *totally* empty, the slot falls back to an open-lane draw. Fixes fresh-chain / single-node bootstrap liveness (a bonded-only slot could otherwise halt the chain).

## Full changelog
`git log v1.0.0-alpha.6..v1.0.0-alpha.7`

---

## v1.0.0-alpha.6 — IPv6, faster sync, AGPL

`v1.0.0-alpha.6` · 2026-07-05 (pre-release)

Networking, sync-robustness, and licensing release. Peer-layer + operational changes only — **no consensus/fork changes** (the block hash is over canonical bytes, so wire/disk encodings are free to change).

## Highlights

### Networking
- **IPv6 support** across the peer layer — a node now accepts, stores, dials, and *serves* IPv6 peers, and listens dual-stack (`0.0.0.0` + `[::]`, v6-only socket so v4 clients stay un-mapped for rate-limiting). `get_public_ip` prefers IPv4 for self-advertisement so dual-stack nodes stay reachable to the v4 mesh. Eclipse-diversity grouping is `/16` (v4) and `/64` (v6). Run important nodes dual-stack — a v4-only node can't reach a v6-only peer.
- **zstd block-sync compression** — block transfer over the wire is now `zstd(msgpack)` instead of raw msgpack (~3× smaller: a 50-block batch 336KB→115KB; full 1500-block sync ~10MB→~3.5MB). Browser light-miners are unaffected (they fetch small JSON objects, not block batches).

### Sync & peer robustness
- **Operator seeds are never exiled** — a transient blip no longer drops the bootstrap into a 1-hour unreachable ban (which was making fresh nodes chase a stalled fork instead of the seed). Ordinary unreachable cooldown cut 3600s → 300s.
- **Own-block anti-fork fix** — pre-validate the candidate tx set so a stale pool tx can't mutate a block after it's hashed (was causing 120–230s block gaps).
- **Snapshot hygiene** — prior-chain "ghost" checkpoints above the tip are dropped on startup, so `/status` advertises a real snapshot instead of null.
- **Peer-trust reputation removed** — fork choice is objective `cumulative_weight` and presence is on-chain `fidelity`; the vestigial trust score is gone with no trace.
- Log-spam throttling for lone/bootstrap nodes.

### Tooling & licensing
- **Relicensed MIT → AGPL-3.0** (network-service source-availability clause; fits a fair-launch/open project).
- `versioner` now stamps the **git tag** (`git describe`) instead of a raw hash; the runtime `version` file is no longer git-tracked (it churned dirty on every boot).

## Upgrading
`git pull && git checkout v1.0.0-alpha.6` and restart. Note: node↔node block sync is a **hard cutover** to zstd (no msgpack fallback), so update all nodes; the bootstrap already runs it.

---

## NADO v1.0.0-alpha.4 — Audit hardening, mempool fix, treasury governance, CLI + automation

`v1.0.0-alpha.4` · 2026-07-03 (pre-release)

Pre-mainnet **alphanet**. No value is at stake; the live node is a resettable demo and breaking/consensus changes are expected between alphas.

NADO is a phone-mineable, **fair-launch**, **post-quantum** (ML-DSA-44) lightweight L1. Alpha.4 is a **hardening + reach** release: a deep adversarial security audit (with all exploitable findings fixed), a core mempool correctness/DoS fix, **on-chain treasury governance**, a full **command-line/API** surface with headless automation, and a public **website** in 16 languages.

## 🔒 Security — deep audit, everything exploitable fixed
A five-pass adversarial audit ([doc/security-audit-2026-07-02.md](doc/security-audit-2026-07-02.md)) with runnable PoCs against the real verifier. Every CRITICAL and HIGH is fixed:
- **C-1** — STARK/FRI verifier accepted a zero-query proof → forge any shielded transfer. *Fixed:* the verifier derives FRI geometry from the AIR, enforces a minimum query count, and grinds the transcript.
- **C-2 / C-3** — field-shield value not bound to the L1 deposit, and `public_value` modular wraparound → mint from nothing. *Fixed:* the shield binds the note value to the escrow, in-circuit range proofs on all note values, and bounded signed `public_value`.
- **H-4** — unshield `withdraw_addr` not bound to the proof → redirect/steal a withdrawal. *Fixed:* bound into the STARK public inputs **and** the transparent sighash.
- **H-5** — DOM-XSS from a hostile relay → steal the (default-plaintext) seed. *Fixed:* numeric coercion + `escapeHtml` on every relay-supplied sink.
- **H-6** — "prove on this device" leaked the spend key to the node on any error. *Fixed:* the delegated path was **removed entirely** — shielded proving is now **on-device only**, so the node never receives your witness (keys or amounts).
- **H-7 / M-10** — nullifier race, native-NTT thread-safety, exec-endpoint hardening.

**Core mempool audit (this release):** the three-buffer transference (`ops/pool_ops.py`) had a `merge_buffer` **starvation** bug (it spun on the highest-fee tx and starved lower-fee due txs — a fee-0 registration could be "accepted but never included") and a `cull_buffer` **DoS** (byte-pressure evicted the fee-exempt reserved txs — registrations/consensus duties — first). Both rewritten: O(N) window promotion of *every* due tx, and culling that never drops a gated fee-exempt tx.

## 🏛️ Treasury governance — stake-quorum spending
The 10% treasury is a **keyless** reserved account (no founder key, no multisig). It's spent only by a **2/3 bonded-stake vote** in the new **Quorum tab** (propose → vote → execute), with a vote-activation delay, expiry bound into the proposal id, and an **anti-hoard burn** of idle balance each period. ([doc/treasury.md](doc/treasury.md), [doc/governance.md](doc/governance.md))

## 🛡️ Anti-flood registration difficulty
Open-lane registration is a non-parallelizable **sequential PoSW** whose required work now **scales with recent registration volume** (consensus-enforced off the finalized anchor epoch), so an identity flood gets progressively more expensive while a normal network stays at 1×. ([doc/registration-difficulty.md](doc/registration-difficulty.md))

## ⌨️ Command-line / API + headless automation
- **`scripts/nado_cli.py`** — every interface operation from the terminal, signed by your local `keys.dat`: `send`, `register` (computes the PoSW), `bond`/`unbond`, `alias`, `propose`/`vote`/`execute`, `collect` (dividend), `bridge-deposit`. It builds the *same* signed tx the browser does and posts to the existing `/submit_transaction` — **no new signing endpoint, no new trust surface**; the node validates it identically.
- **Headless auto-behavior** — a node now runs the fair-launch loop unattended: **auto-bond** (80% default), **auto-collect** the presence dividend (default on, open-lane members only), and **auto-register** the open lane (opt-in — keeps the PoSW lease alive so a server mines the free lane 24/7). ([doc/cli.md](doc/cli.md))
- **`/submit_transaction` is the single public entry** — the browser is one client among equals; nothing is GUI-locked.

## 🌐 Website + client
- **nadochain.com** — a localized (16-language) landing page + `get.nadochain.com` hosting the interface, HTTPS + Cloudflare-proxied.
- **Rebrand:** "NADO Light Miner" → **NADO Interface**. Brand unification (teal, shared fonts) and an accurate **SVG logo** (traced from the mark) in multiple color schemes.
- **Wallet:** password-encrypted key at rest (portable pure-JS cipher that works over plain HTTP), encrypted-backup download, lock-screen relay picker + "remove password", a Savings-lane **APY estimate**, and a distribution-percentile rank.
- **Presence dividend:** fixed accrual stranding after a pool drawdown; dividend fraud-proof spec.

## ✅ Verification
zk-STARK + circuit suite green; the audit's shielded-pool breaks were reproduced with PoCs and then verified fixed. New `tests/test_pool_buffers.py` covers the mempool starvation + cull cases. Verified **live** on the alphanet: on-device shielded round-trip, treasury propose/vote/execute, and CLI `register` landing (`registered=1`) after the mempool fix.

---
🤖 Generated with [Claude Code](https://claude.com/claude-code)

---

## NADO v1.0.0-alpha.3 — Shielded pool + on-device private proving, presence dividend, HTLC swaps, explorer

`v1.0.0-alpha.3` · 2026-07-02 (pre-release)

Pre-mainnet **alphanet**. No value is at stake; the live node is a resettable demo and breaking/consensus changes are expected between alphas.

NADO is a phone-mineable, **fair-launch**, **post-quantum** (ML-DSA-44 / FIPS 204) lightweight L1. Alpha.3's headline is **privacy**: a working **zk-STARK shielded pool** with **in-browser, on-device proving** — send NADO privately from your phone, and the prover never leaves your device. It also lands the **presence dividend** (AFK/forever-mining rewards), **HTLC atomic swaps**, a **click-through block explorer**, and hardens the wallet.

## 🔒 Shielded pool — private payments (zk-STARK)
A post-quantum, no-trusted-setup shielded pool on the execution layer.
- **Shield / unshield / private transfer.** Deposit into the pool, withdraw to a *different* address, and make **note→note shielded transfers with no on-chain amount**. On-chain, a withdrawal/transfer is a zero-knowledge proof that hides the amount and which note was spent.
- **The whole statement in one STARK.** A single join-split proof binds: note ownership (ML-DSA-authorised), the input commitment, **Merkle membership** in the pool, the **nullifier** (double-spend prevention), **two output commitments** (recipient + change), and **value conservation** — so a transfer can send **any amount and keep the change**.
- **Post-quantum by construction:** Goldilocks-field STARK + FRI, the only assumption anywhere is a collision-resistant hash (BLAKE2b). No elliptic curve, no pairing, no trusted setup.
- **A shielded address + claim codes.** A stable `znado…` receive address (with **QR + share**) and `znote…` claim codes delivered out-of-band; the recipient reconstructs the note with their own key.
- **Off-L1 proofs.** The ~1 MB proof never touches L1 — the exec node verifies and applies it, and only the settled pool state-root reaches L1 via the bonded 2/3 quorum.
- *Alpha honesty:* deposit/withdraw amounts are public on L1; real unlinkability comes from shielded transfers **inside** the pool plus a busy pool. Deposits/withdrawals are always sound.

## ⚡ On-device proving — private, and fast
- **"Prove on this device" tick.** The browser fetches the pool leaves, builds the Merkle path, and generates the **entire STARK itself** — the node never sees your witness (amounts, keys, which note). Byte-verified: a browser-generated proof is accepted by the unchanged verifier.
- **~2 seconds in the browser.** A ~11× speedup (from ~22 s) via a **WASM BLAKE2b**, a **WASM Goldilocks field/NTT**, a **whole-tree WASM Merkle**, Montgomery **batch inversion**, and cached NTT twiddles / periodic LDE.
- **One Rust codebase, both provers.** The same Rust powers the browser (WASM) *and* the node: the delegated prover (`/exec/prove_transfer2`) binds it natively via `ctypes`, dropping from ~20 s to **~3.8 s** (pure-Python fallback ~6.3 s, no extra deps).

## 💸 Presence dividend — AFK / forever mining
- Open-lane blocks now split three ways, streaming a **fidelity-weighted presence dividend** to steady miners instead of an all-or-nothing jackpot. Accrues on the exec node against the settled root; **Collect + auto-claim** in the client, with an accrued-balance display. Bonded blocks fund it too (20%).

## 🔁 HTLC atomic swaps
- Hash-time-locked contracts for trustless cross-chain swaps, with a **Swap tab** in the client.

## 🔍 Explorer, rich list & stats
- **Click-through block explorer** (accounts / txs / blocks), tx-row timestamps, fixed genesis-anchored block times, a dynamic "(you)" lane marker, and a **rich list** leaderboard.
- **Stats tab:** inline-SVG distribution charts (reward pipelines + supply) and a fixed "Top balances" chart.

## 🔐 Wallet hardening
- **BIP39 brain-seed** 24-word recovery phrase (generate / reveal / restore).
- **At-rest encryption** (AES-256-GCM / PBKDF2) with **auto-lock** after inactivity.
- Import a key **from a file** (mirror of download-to-file).

## 🌍 Client & i18n
- Every new string — shielded pool, transfers, on-device proving, wallet security, swaps, explorer — **translated across 16 languages**; popups and dynamic status lines included.
- **Social-media share buttons** + one-tap **QR** of the site URL and your shielded address.

## 🛠️ Fixes & ops
- Fixed **~70–135 s block-production stalls** (drop an invalid tx during own-block assembly instead of aborting the block).
- Fixed a fresh **exec node cold-start** on a pruned/rolling chain, a rolling-mode `/status` crash, and dividend visibility (exec CORS).
- **`scripts/install.sh --exec` installs the complete package** (L1 + shielded-pool node on :9273, systemd units), and builds the native prover lib when Rust is present. `--exec-settle` anchors the pool root to L1.

## ✅ Verification
zk-STARK suite green (field/NTT, FRI, STARK composition, Merkle membership, spend, join-split, 2-output circuit, field pool). Browser↔Python **byte-identical** cross-checks at every layer (field, NTT, Merkle, FRI, STARK, circuit) — a JS proof is accepted by the unchanged `verify_transfer`. Verified **live** on the alphanet: shield → prove → withdraw round-trip, an Alice→Bob shielded transfer (public amount = 0), and an on-device proof applied by the node.

---
🤖 Generated with [Claude Code](https://claude.com/claude-code)

---

## v1.0.0-alpha.2 — Alphanet: PoSW fair mining, locked-phone pre-sign, execution layer, 16-language client

`v1.0.0-alpha.2` · 2026-07-01 (pre-release)

Pre-mainnet **alphanet**. No value is at stake; the live node is a resettable demo and breaking/consensus changes are expected between alphas.

NADO is a phone-mineable, **fair-launch**, **post-quantum** (ML-DSA-44 / FIPS 204), lightweight L1 with objective cumulative-weight fork-choice and finality. This release makes the open "free lane" genuinely Sybil-resistant, adds **locked-phone mining**, ships a **separate execution layer** (contracts beside the node), and turns the client into **one shareable page in 16 languages**.

## 🛡️ Fair-launch anti-Sybil overhaul
- **Sequential Proof-of-Work registration (PoSW).** Registering an identity now costs a *non-parallelizable* hash-chain proof instead of the GPU-parallel hashcash — a GPU/ASIC can no longer mint identities in bulk. Post-quantum (assumes only blake2b; no trusted setup, no elliptic curve, nothing Shor-breakable). **Validated by every node in consensus** (`validate_transaction`, the block-validation path), not just the relay you connect to — so a malicious relay's bogus registration is rejected network-wide and the peer is down-trusted. Byte-identical browser and node provers (cross-language vector test).
- **Periodic PoSW — a renewable presence lease.** A registration grants open-lane eligibility for ~1 day (`POSW_LEASE_EPOCHS`); to stay present you renew with a *fresh* sequential proof. This turns "pay once, farm forever" into "pay continuously per identity, forever." The miner auto-renews at ~80% of the lease, quietly, without interrupting mining.
- **Fidelity = continuous presence.** Fidelity decays on absence, so a churning Sybil flood is worth far less than its headcount and steady miners keep more relative weight.
- **Progressive per-IP registration-diversity cap** — a soft fairness heuristic (documented as relay-local, *not* consensus, unlike the PoSW).
- **Docs:** IP-spoofing & Sybil *fair-distribution* analysis + Appendix (VDF vs ECC, why hash-based PoSW is post-quantum); and the reward-capture theorem — the worst-case "one miner takes all" is structurally bounded by the 20% open-lane cap + reward dilution.

## 📱 Locked-phone mining
- **Pre-signed heartbeats.** A locked phone's browser tab is suspended and can't post its per-epoch presence proofs. The miner now pre-signs a rolling buffer of future-dated heartbeats and hands them to the relay, which injects each into the mempool on schedule while the phone sleeps — so a locked phone keeps mining until its lease lapses (~1 day), when a fresh on-device PoSW recert is needed.

## ⚙️ Execution layer (smart contracts beside the node)
- **Phase 1 — sovereign.** L1 carries opaque data-availability blobs + ordering (with a per-block blob-bytes cap to protect phones); a standalone execution node runs the VM off-L1. L1 itself stays VM-free.
- **Phase 2 — settlement + bridge.** L1 settles the execution-layer state root via a **bonded 2/3 quorum**, and a trust-minimized bridge handles deposit/withdraw with Merkle proofs against the settled root.

## 🌍 Seamless one-page client (16 languages)
- Wallet + block explorer + miner + aliases on **one page**, one click from any device — the "share the link and the whole school starts mining" thesis, vs a MetaMask-style extension wallet.
- **Alias system:** register / transfer / unregister + send-to-alias resolution; **address book** on the Send tab.
- **Full internationalization:** every on-screen string, tooltip, dynamic status line, and result message across **16 languages**, defaulting to the browser locale; staking reframed as "savings" (spoření) where clearer.
- **A little touch:** an SVG coin pile that grows with your wallet, scaled to the richest wallet on the network.
- **Auto-bond 80% by default** — compounding with no settings to touch.

## 🧱 Infrastructure & cleanup
- Node HTTP API on **aiohttp** (retired Tornado); dead event bus removed.
- **Rolling mode** — opt-in block-body pruning for lightweight nodes (archive stays the default).
- Pluggable **native-ML-DSA** backend; mempool admission O(N²) → O(1) under load.
- Legacy/back-compat cruft removed (fresh launch — nothing old to stay compatible with).

## Consensus baseline (carried from the relaunch)
Two-lane mining (open **20%** / bonded **80%**), deterministic beacon-keyed weighted draw, equivocation slashing, FFG-lite finality, commit-reveal RANDAO, LMDB storage, objective fork-choice.

## ✅ Verification
Full test suite **28/28** (PoSW cross-language vector, presence-lease grant/expire/renew/revert, settlement, bridge, and the existing consensus/economics suites). PoSW registration + hashcash rejection + Phase-2 settlement verified **live end-to-end** on the alphanet node.

---
🤖 Generated with [Claude Code](https://claude.com/claude-code)

---

## NADO v1.0.0-alpha.1 — Relaunch (fair phone mining, PQ, LMDB, full consensus hardening)

`v1.0.0-alpha.1` · 0001-01-01 (draft)

# NADO Relaunch 1 — `nado-relaunch-1`

> ⚠️ **BREAKING — NOT COMPATIBLE WITH ANY PRIOR RELEASE (0.25–0.27).**
> This is a from-scratch consensus relaunch: new genesis, new signature scheme, new mining, new
> chain id (`nado-relaunch-1`). Old nodes, wallets, addresses, keys, and chain data **do not work**
> and cannot interoperate. There is no migration — it is a fresh chain. All prior releases are
> removed for this reason.

## Why a relaunch

The chain was redesigned around four goals: **mine on a phone with zero coins**, **fair launch (no
premine)**, **post-quantum security**, and **stay light enough to run on almost anything**.

## What's new

### Fair two-lane mining — mine with no coins, bonding only boosts
- Every epoch's blocks split into an **OPEN lane (20%)** anyone can win with **zero coins** and a
  **BONDED lane (80%)** won by locked, refundable stake. The split is a beacon-keyed permutation of
  slot *indices*, so it is **population-independent**: a zero-capital Sybil/botnet is structurally
  bounded to 20% of blocks no matter how many identities it spins up.
- **No premine.** Genesis mints zero coins. A flat **base block subsidy** lets a brand-new,
  zero-coin miner earn real spendable coins from block 1 (register → heartbeat → win → earn).
- **Whale-aware:** the bonded lane is per-identity capped; the open lane is capital-immune, so no
  amount of stake can take newcomers' guaranteed 20%.
- Producer selection is a deterministic hash draw over the epoch beacon (no Proof-of-Work, no
  mining rigs).

### Post-quantum signatures (ML-DSA-44, FIPS 204)
- Ed25519 is replaced by **ML-DSA-44** (NIST FIPS 204) via pure-Python `dilithium-py` — no native
  build, in keeping with the lightweight goal.
- The node's signing is **cross-validated both ways** against the browser's `@noble/post-quantum`,
  so a browser/phone miner and a full node verify each other's signatures.

### Wallets
- **Desktop wallet** (`pyside_wallet.py`, PySide6): overview, send, bond/unbond, register & mine,
  expected-time-to-mine, and a live selection-lane visualization.
- **Browser/mobile light-miner** (`static/miner.html`): phones mine through a web page — generate a
  key, register, heartbeat each epoch, and **win offline** (a relay builds the block for you). No
  full node, no heavy crypto on the device.

### Schemaless key-value storage (LMDB)
- The chain index moved from SQLite to a **schemaless key-value store (LMDB, the MDBX data model)** —
  account records are columnless msgpack documents, so adding a field needs no migration. The whole
  block mutation (balances, tx index, block index, totals, heartbeats) commits in **one atomic
  write transaction** (crash-atomic incorporate/rollback, byte-identical revert-symmetry). Stays
  embedded, memory-mapped, and lean ("runs on a 386").

### Lighter & leaner
- Transactions move over **HTTP POST + msgpack** (the old GET-query path couldn't fit a
  post-quantum tx); block storage is **zstd-compressed**; consensus hashing stays canonical JSON so
  a browser reproduces it byte-for-byte.

### Security hardening — full consensus-hardening plan now LIVE
The fork-choice was rebuilt to be **objective and Sybil-resistant**, and the accountability layer
(slashing, stake-attested finality, a non-grindable beacon) is now wired on top:
- **Stake-weighted heaviest-chain fork-choice.** Every block commits a grind-proof, beacon-independent
  `cumulative_weight` (running total of bonded stake) *inside its hash*, re-derived and enforced by
  every verifier. The canonical chain is the **heaviest verified weight** — and **peer IPs contribute
  zero weight**, so a Sybil peer-set can no longer swing which chain is canonical (replaces the old
  peer-count plurality).
- **Enforced finality.** A persisted, monotonic finalized-height floor; rollback **refuses** to cross
  it (no unbounded long-range / deep-reorg), and a forced-sync rollback-counter leak was closed.
- **Fail-loud epoch beacon.** A node missing the finalized beacon anchor now halts/resyncs instead of
  silently substituting a divergent producer set.
- **Detached winner block signature + equivocation slashing.** The selected winner may attach an
  *optional* ML-DSA signature **outside** the block hash (so "win-while-offline" is preserved — an
  offline winner's relay-built block is unsigned and still valid). Two valid signatures over *conflicting*
  blocks at the same height+parent are a portable proof: a fee-exempt `slash` tx burns
  `SLASH_BOND_PENALTY` (= `B_MIN`, one bonded share) of the offender's **bonded** stake — replay-guarded
  one-per-(offender, height), revert-symmetric, burned (no bounty).
- **FFG-lite stake-attested finality.** Bonded validators emit one `attest` tx per epoch; a checkpoint
  **justifies** at *strictly* >2/3 of total bonded shares and **finalizes** on two-consecutive-justified,
  exposed at `/status.ffg_finalized`. It is an **additive, observable** finality signal layered *on top
  of* the time-based floor — it does **not** replace the depth-based `finalized_height` (which stays the
  rollback bound and guarantees liveness), so FFG can never stall the chain.
- **Commit-reveal RANDAO.** Bonded validators `commit` a secret in epoch E−2 and `reveal` it in E−1's
  finalized window; `epoch_beacon` mixes the finalized anchor with the revealed secrets, so **no single
  anchor-producer controls the beacon** (zero reveals → anchor-only fallback, keeping liveness). Keeps
  the anchor (non-recursive) → snapshot-safe.
- **Pubkey-once.** The ~1.3 KB ML-DSA public key is excluded from the txid and stored once on first use,
  so later txs (e.g. every-epoch heartbeats) omit it; revert-symmetric.
- **Anti-DoS / eclipse throttles:** per-IP rate limiting on transaction submission *and* peer
  announcements; a per-/16 subnet-diversity cap; mempool cap; heartbeat GC.

## Validated
- 3-node testnet **converges and produces** with the full stack live (two-lane mining, ML-DSA keys,
  LMDB storage, zstd block bodies, POST wire, enforced finality, heaviest-weight fork-choice).
- Unit-tested: atomic incorporate→rollback byte-identical; finality floor refuses sub-floor rollback;
  cumulative_weight committed + verified; beacon fail-loud; equivocation proof verify + bond slash
  (apply/revert); FFG justify/finalize thresholds; RANDAO commit/reveal validation + beacon mix. Zero-coin
  miner wins ~20% (open lane) and earns; a Sybil swarm stays bounded to 20%; a zero-premine / zero-bond
  chain still produces.

## Known limitations (read before running anything of value)
This is a **testnet-stage alpha / not yet mainnet-launched** build. The full consensus-hardening plan
above — including equivocation slashing, FFG-lite stake-attested finality, and the commit-reveal RANDAO —
is now **wired and unit-tested**, with two honest caveats and one outstanding hardening area:
- **FFG-lite finality and the commit-reveal RANDAO are only LIGHTLY exercised on a multi-node net.**
  They are unit-tested for correctness, but their **epoch-crossing** behaviour has not been driven hard
  empirically — the ~10 s/block cadence makes crossing the 120+ blocks needed for a full justify→finalize
  and a complete commit→reveal cycle slow. They engage as the chain crosses epochs.
- **FFG is additive, not a rollback bound.** It is an observable, stake-attested finality *signal*
  (`/status.ffg_finalized`) layered on top of the time-based finality floor — it does **not** replace it.
  There is also **no explicit RANDAO withholder penalty** yet.
- **Broader eclipse hardening is still planned/post-launch** (see `doc/consensus-hardening-plan.md`):
  **ASN-level** (vs the live per-/16) peer-diversity caps, **pinned multi-seed bootstrap**, and
  **snapshot-bootstrap binding to a finalized signed checkpoint**.

Run it on a **testnet / at your own risk** only. Do not treat coins as having value yet. (No hardfork
concern — mainnet is not live.)

## Security audit (this release)
A deep adversarial audit (six attack surfaces) was run against the relaunched consensus; **every
exploitable finding is fixed and unit-tested** in this build. Highlights: an in-block
duplicate-reserved-tx class (withdraw-drain / slash-escape / chain-halt / registry-beacon desync),
a same-length fork-choice wedge (now a deterministic `(weight DESC, hash ASC)` tie-break), a
`quick_sync` validation bypass (removed — `verify_block` always validates), an unauthenticated
`latest_block_weight` DoS, and the instant-unbond slash-escape (now `BOND_UNLOCK_DELAY`-enforced:
unbond is a delayed request, stake stays bonded and slashable, `withdraw` claims after maturity).
Full writeup: `doc/security-audit.md`. Documented economic/grinding residuals are scheduled before
mainnet.

— Chain id `nado-relaunch-1` · `v1.0.0-alpha.1`.

---
