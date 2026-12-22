"""The challenger window answers from per-epoch digests (ops/transaction_ops._epoch_acts), and they answer exactly what
a plain scan of the whole window answers.

The window is 6000 blocks and moves on by 60 every epoch. The core thread asks for it right before it builds the block
that opens an epoch, and re-reading all 6000 made that block about two seconds later than the others (measured on the
relay 2026-12-22: median gap 9 s against 7 s). The answer picks challengers and enters the state root, so it is compared
here with a reference scan written out in full, on a random chain, after a slide, after a reorg and with a hole."""
import _harness
HOME = _harness.isolate("nado-test-epoch-acts-")
import random

import ops.block_ops as B
import ops.transaction_ops as T
from protocol import DEVICE_ATTEST_EK_PROVEN_WINDOW as W, DEVICE_ATTEST_EK_READY_WINDOW as R, EPOCH_LENGTH as L

t = _harness.Report()
WHO = [f"{n:02d}" + "q" * 47 for n in range(12)]
KINDS = ["duty", "attest", "commit", "reveal", "tpm_challenge", "tpm_reveal", "tpm_ready", "tpm_commit", "transfer"]
chain, reads = {}, []


def grow(lo, hi, seed):
    rnd = random.Random(seed)
    for n in range(lo, hi):
        txs = [{"recipient": rnd.choice(KINDS), "sender": rnd.choice(WHO)} for _ in range(rnd.choice((0, 0, 1, 2)))]
        chain[n] = (f"{rnd.getrandbits(256):064x}", {"block_transactions": txs})


def read(n):
    reads.append(n)
    return chain[n][1] if n in chain else False


T.get_block_number = read
B.get_block_hash_by_number = lambda n: chain[n][0] if n in chain else None


def reference(height):
    """The rule as one scan of the window, with no digest and no cache."""
    hi = height // L * L
    lo = max(1, hi - W)
    acted, duties, epochs = set(), {}, {}
    for h in range(lo, hi):
        for tx in chain[h][1]["block_transactions"]:
            r, who = tx["recipient"], tx["sender"]
            if r in ("tpm_challenge", "tpm_reveal") or (r == "tpm_ready" and h >= hi - R):
                acted.add(who)
            elif r in ("duty", "attest", "commit", "reveal"):
                duties[who] = duties.get(who, 0) + 1
                epochs.setdefault(who, set()).add(h // L)
    return {a: max(1, duties.get(a, 0)) for a in acted}, {a: len(e) for a, e in epochs.items()}


def answers(height):
    reads.clear()
    return T._proven_challengers(height), T._duty_presence(height)


grow(0, 200 * L, seed=1)
# rare actors on both sides of the announcement's shorter window
H = 150 * L + 7
hi = H // L * L
for who, at, kind in (("old-ready", hi - R - 1, "tpm_ready"), ("new-ready", hi - R, "tpm_ready"),
                      ("old-answer", hi - W, "tpm_reveal"), ("gone-answer", hi - W - 1, "tpm_reveal"),
                      ("enrollee", hi - 5, "tpm_commit")):
    chain[at][1]["block_transactions"].append({"recipient": kind, "sender": who})

got = answers(H)
t.check("a cold window equals the plain scan", got == reference(H), got)
t.check("both answers come from one read of each block", len(reads) == W, len(reads))
t.check("an announcement counts for its own shorter window, an answer for the whole one",
        {"new-ready", "old-answer"} <= set(got[0]) and not {"old-ready", "gone-answer", "enrollee"} & set(got[0]), sorted(got[0]))

got = answers(H + L)
t.check("the next epoch equals the plain scan", got == reference(H + L), got)
t.check("and reads only the epoch that ended", sorted(reads) == list(range(hi, hi + L)), len(reads))
t.check("an older window still answers without a read", answers(H) == reference(H) and not reads, len(reads))
t.check("who sent a duty in a held epoch needs no read",
        T._duty_senders_in_epoch(hi // L) == {x["sender"] for n in range(hi, hi + L) for x in chain[n][1]["block_transactions"]
                                              if x["recipient"] in T._DUTY_RECIPIENTS} and not reads, len(reads))

grow(hi + L - 30, 200 * L, seed=2)                   # a reorg replaces the last 30 blocks of the newest epoch
got = answers(H + L)
t.check("after a reorg the answer is the new branch's", got == reference(H + L), got)
t.check("and only the epoch it reached into is read again", sorted(reads) == list(range(hi, hi + L)), len(reads))

early = answers(3 * L + 1)
t.check("a window that starts at block 1 equals the plain scan", early == reference(3 * L + 1), early)

gap = hi + 2 * L - 9
held = chain.pop(gap)
for attempt in ("first", "second"):
    try:
        answers(H + 2 * L)
        t.check(f"a hole defers, {attempt} time", False, "it answered")
    except T.WindowUnavailable as e:
        t.check(f"a hole defers, {attempt} time, and names the whole window", (e.lo, e.hi) == T.proven_window(H + 2 * L), (e.lo, e.hi))
chain[gap] = held
t.check("the filled hole answers like the plain scan", answers(H + 2 * L) == reference(H + 2 * L))

B.get_block_hash_by_number = lambda n: None
T._epoch_acts_cache[0], T._tpm_window_cache[0] = {}, {}
answers(H)
t.check("a window whose last block has no hash is never kept", not T._epoch_acts_cache[0] and not T._tpm_window_cache[0])

t.done("ALL PASS — the challenger window is read one epoch at a time and answers what the full scan answers")
