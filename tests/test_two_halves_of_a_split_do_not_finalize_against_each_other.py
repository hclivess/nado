"""Two halves of a network split do not finalize against each other while the split is younger than the vote window (#95).

Inside a split each half sees only its own votes, which looks exactly like "the others went away". The inactivity window
decides how long finality waits before believing that. At 3 epochs both halves finalized their own branch ~4 epochs in,
and the lighter half could never roll back to rejoin. This test splits a committee in two, gives each half only its own
votes from the split on, and pins:
  - neither half finalizes anything past the split while it is inside the window (it did, under the old window);
  - before the split, and with everybody back, finality advances as usual;
  - voters that stay away for the whole window stop counting, so finality resumes without them;
  - the backstop waits longer than the window, so it cannot lock a split the window still holds;
  - the wait is SAID: /status jobs.problems names it, and an ordinary lag raises no alarm.

Run: python3 tests/test_two_halves_of_a_split_do_not_finalize_against_each_other.py
"""
import _harness
HOME = _harness.isolate("nado-test-splitfinality-")

import protocol                                                               # noqa: E402
from ops import attestation_ops, block_ops, jobs, kv_ops                      # noqa: E402
from protocol import EPOCH_LENGTH, FINALITY_HARD_BACKSTOP, INACTIVITY_WINDOW  # noqa: E402

T = _harness.Report()

COMMITTEE = {f"v{i}": 16 for i in range(8)}          # 128 seats, eight voters
HALF_A, HALF_B = {"v0", "v1", "v2", "v3"}, {"v4", "v5", "v6", "v7"}
SPLIT = 100                                           # first epoch voted on apart

block_ops.duty_committee_for_epoch = lambda e: dict(COMMITTEE)
block_ops.bonded_registry_for_epoch = lambda e: dict(COMMITTEE)
attestation_ops.get_bonded_registry = lambda: dict(COMMITTEE)
attestation_ops.total_bonded_shares = lambda reg: 1


def finalized_epoch(now, side, back=None):
    """The epoch finalized at epoch `now` as seen by `side`: everybody votes before SPLIT, only `side` from SPLIT on,
    everybody again from `back`. `now`'s own checkpoint is on chain and voted; the next one does not exist yet."""
    def votes(e):
        if not 0 < e <= now:
            return []
        voters = COMMITTEE if e < SPLIT or (back is not None and e >= back) else side
        return [(v, f"h{e}") for v in voters]
    kv_ops.attestations_for_epoch = votes
    block_ops.get_block_hash_by_number = lambda n: f"h{n // EPOCH_LENGTH}" if n <= now * EPOCH_LENGTH else None
    return attestation_ops.ffg_finalized_checkpoint(now) // EPOCH_LENGTH


T.check("with everybody voting the previous epoch is final", finalized_epoch(SPLIT - 1, HALF_A) == SPLIT - 2)

for name, side in (("one half", HALF_A), ("the other half", HALF_B)):
    past = [e for e in range(SPLIT, SPLIT + INACTIVITY_WINDOW - 1) if finalized_epoch(e, side) >= SPLIT]
    T.check(f"{name} finalizes nothing past the split inside the window", not past, past[:3])

# the same split under the window this replaces: the reason for the change, so the test shows it can fail
attestation_ops.INACTIVITY_WINDOW = 3
T.check("a 3-epoch window finalized BOTH halves within 5 epochs",
        all(finalized_epoch(SPLIT + 4, s) >= SPLIT for s in (HALF_A, HALF_B)))
attestation_ops.INACTIVITY_WINDOW = INACTIVITY_WINDOW

T.check("a split that heals finalizes again at once",
        finalized_epoch(SPLIT + 11, HALF_A, back=SPLIT + 10) >= SPLIT + 10)
T.check("voters away for the whole window stop counting, and finality resumes",
        finalized_epoch(SPLIT + INACTIVITY_WINDOW + 2, HALF_A) >= SPLIT)
T.check("three quarters of the voters finalize without the rest",
        finalized_epoch(SPLIT + 5, HALF_A | {"v4", "v5"}) == SPLIT + 4)

T.check("the backstop waits longer than the vote window",
        FINALITY_HARD_BACKSTOP > (INACTIVITY_WINDOW + 1) * EPOCH_LENGTH, FINALITY_HARD_BACKSTOP)
T.check("a rollback down to the backstop still finds every block body and index row",
        FINALITY_HARD_BACKSTOP + EPOCH_LENGTH < min(protocol.INDEX_RETENTION_HASH,
                                                     protocol.BODY_RETENTION_FLOOR_EPOCHS * EPOCH_LENGTH))

T.check("an ordinary lag raises no alarm", jobs.finality_waiting(10_000, 10_000 - 7 * EPOCH_LENGTH) is None)
T.check("a node with no floor yet raises no alarm", jobs.finality_waiting(10_000, 0) is None)
jobs._show, jobs.roles = (lambda unit: None), (lambda config: {"node"})
jobs.inner.clear()
jobs.refresh({}, tip=10_000, hard=9_000)
T.check("a stalled floor is named in jobs.problems with its length",
        any("finality has waited 1000 blocks" in p for p in jobs.report()["problems"]), jobs.report()["problems"])
T.check("the alarm speaks before the backstop hides the stall", jobs.FINALITY_WAIT_ALARM < FINALITY_HARD_BACKSTOP)

T.done("ALL PASS — a split waits for its voters before anything becomes final")
