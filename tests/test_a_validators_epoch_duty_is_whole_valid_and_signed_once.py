"""The core loop's epoch duty (validator_duties.maybe_epoch_duty), run for real against the node's own validation (#252).

One free transaction an epoch carries the finality vote (this epoch), the beacon commitment (two ahead) and the beacon
reveal (next). Driven here on a real one-validator state; "the pool" is validate_transaction itself.
  A. everything due goes into ONE transaction, valid at both ends of its landing window;
  B. nothing is sent twice: not while it waits in the pool, not after it landed, not past the epoch's last safe block;
  C. a deadline is kept: a pending reveal ends the window at the reveal deadline, and once that is past the vote still goes;
  D. after a reorg rewrote the checkpoint the node never signs a second, different vote (that is slashable), it still commits;
  E. the secret behind a commitment is on disk before the commitment can land, and a retry commits to the same secret;
  F. without a seat only a reveal goes out; without savings nothing does; a failure inside never reaches the core loop.

Run: python3 tests/test_a_validators_epoch_duty_is_whole_valid_and_signed_once.py
"""
import _harness
HOME = _harness.isolate("nado-test-duty-loop-")
import json
import logging
import os
from types import SimpleNamespace

from genesis import make_folders, create_indexers
make_folders()
create_indexers()
import loops.validator_duties as VD
from ops import block_ops, kv_ops, transaction_ops as TX
from ops.account_ops import create_account, reflect_transaction
from ops.mining_ops import beacon_commitment
from protocol import B_MIN, EPOCH_LENGTH, FINALITY_DEPTH, TX_INCLUSION_DELAY
from signatures import generate_keydict

R = _harness.Report()
quiet = logging.getLogger("duty")
quiet.addHandler(logging.NullHandler())
X, START = 1, EPOCH_LENGTH                                 # epoch 1: its beacon is the genesis one
LAST, REVEAL_BY = 2 * EPOCH_LENGTH - 1, 2 * EPOCH_LENGTH - FINALITY_DEPTH - 1
CKPT, REWRITTEN, NEXT = "c" * 64, "d" * 64, "aa" * 32
SECRETS = f"{HOME}/nado/private/randao_secrets.json"
KEY = generate_keydict()
ME = KEY["address"]
create_account(ME, balance=B_MIN, bonded=6 * B_MIN)
kv_ops.block_index_put(START, CKPT)


class Log(list):
    def __getattr__(self, level):
        return lambda msg, *a, **k: self.append((level, str(msg)))


class Node(VD.ValidatorDuties):
    """The duty methods on a minimal core: a tip, a key, a pool that asks the real validation."""
    def __init__(self, tip, secrets=None, key=KEY):
        self.logger, self.sent, self.refused, pool = Log(), [], [], []

        def merge(tx, user_origin=False):
            try:                                            # both ends of the window it may land in
                for h in (tx["min_block"], tx["max_block"]):
                    assert TX.validate_transaction(tx, quiet, block_height=h)
            except Exception as e:  # noqa: BLE001 - recorded, and every case checks it is empty
                self.refused.append(repr(e))
                return {"result": False}
            self.sent.append(tx)
            pool.append(tx)
            return {"result": True}
        self.memserver = SimpleNamespace(address=key["address"], keydict=key, latest_block={"block_number": tip},
                                         randao_secrets=dict(secrets or {}), transaction_pool=pool, ffg_finalized=0,
                                         merge_transaction=merge)

    def run(self, tip=None):
        if tip is not None:
            self.memserver.latest_block = {"block_number": tip}
        before = len(self.sent)
        self.maybe_epoch_duty()
        return [sorted(tx["data"]) for tx in self.sent[before:]]

    def errors(self):
        return self.refused + [m for lv, m in self.logger if lv == "error"]


def land(tx, revert=False):
    with kv_ops.write_txn():
        reflect_transaction(tx, logger=quiet, block_height=tx["max_block"], revert=revert)


def rewrite_checkpoint(new):
    """What a rollback and re-sync do: the index only ever inserts, so the old row goes first."""
    kv_ops.block_index_del(START, block_ops.get_block_hash_by_number(START))
    kv_ops.block_index_put(START, new)
    assert block_ops.get_block_hash_by_number(START) == new


with kv_ops.write_txn():
    kv_ops.commit_put(ME, X + 1, beacon_commitment(NEXT))   # made while seated an epoch ago; its reveal is due now

# ---- A, C: everything at once, inside the reveal's deadline
n = Node(START, {X + 1: NEXT})
R.check("A. vote, commitment and reveal leave in one transaction", n.run() == [["attest", "commit", "reveal"]], n.errors())
R.check("A. the node's own validation takes it at both ends of its window", not n.errors() and n.sent, n.errors())
whole = n.sent[0]
R.check("A. it may land only after every producer can have it", whole["min_block"] == START + TX_INCLUSION_DELAY, whole["min_block"])
R.check("C. a pending reveal ends the window at the reveal deadline", whole["max_block"] == REVEAL_BY, whole["max_block"])
R.check("A. it is free and votes for the checkpoint this node holds",
        whole["fee"] == 0 and whole["data"]["attest"] == {"target_epoch": X, "target_hash": CKPT}, whole["data"]["attest"])

# ---- E: the secret
stored = json.load(open(SECRETS))
R.check("E. the secret behind the commitment is on disk",
        beacon_commitment(stored[str(X + 2)]) == whole["data"]["commit"]["commitment"], sorted(stored))
again = Node(START + 1, {int(k): v for k, v in stored.items()})
again.run()
R.check("E. a restart before it landed commits to the same secret again",
        again.sent and again.sent[0]["data"]["commit"] == whole["data"]["commit"], again.errors())

# ---- B: once
R.check("B. nothing more while it waits in the pool", n.run() == [] and n.run(START + 3) == [])
land(whole)
n.memserver.transaction_pool.clear()
R.check("B. nothing more once it landed", n.run(START + 20) == [] and not n.errors(), n.errors())
land(whole, revert=True)

# ---- C: the reveal's deadline went by
late = Node(REVEAL_BY - TX_INCLUSION_DELAY + 1, {X + 1: NEXT})
R.check("C. too late for the reveal but before its deadline: it waits", late.run() == [], late.errors())
R.check("C. past the deadline the vote and commitment still go, without the reveal",
        late.run(REVEAL_BY) == [["attest", "commit"]] and late.sent[0]["max_block"] == LAST, late.errors())
R.check("B. the last block that leaves room still sends",
        Node(LAST - TX_INCLUSION_DELAY).run() == [["attest", "commit"]])
R.check("B. one later nothing is sent into the next epoch", Node(LAST - TX_INCLUSION_DELAY + 1).run() == [])

# ---- D: a reorg rewrote the checkpoint after the vote was signed
rewrite_checkpoint(REWRITTEN)
r = Node(REVEAL_BY)
R.check("D. a rewritten checkpoint gets no second vote, the commitment still goes", r.run() == [["commit"]], r.errors())
R.check("D. and the log says why", any("NOT re-attesting" in m for lv, m in r.logger if lv == "warning"), list(r.logger)[:2])
rewrite_checkpoint(CKPT)
R.check("D. back on the voted checkpoint the same vote goes again", Node(REVEAL_BY).run() == [["attest", "commit"]])

# ---- F: no seat, no savings, a failure
seats = block_ops.duty_committee_for_epoch
block_ops.duty_committee_for_epoch = lambda e: {}
R.check("F. without a seat only the reveal goes, and it is valid", (lambda k: k.run() == [["reveal"]] and not k.errors())(
    Node(START, {X + 1: NEXT})))
R.check("F. without a seat and with nothing to reveal it is silent", Node(START).run() == [])


def broken(e):
    raise RuntimeError("no beacon anchor yet")


block_ops.duty_committee_for_epoch = broken
b = Node(START)
R.check("F. a failure inside is logged and never reaches the core loop",
        b.run() == [] and any("no beacon anchor yet" in e for e in b.errors()), b.errors())
block_ops.duty_committee_for_epoch = seats
R.check("F. an account without savings carries no duty", Node(START, key=generate_keydict()).run() == [])
R.check("the secrets file stayed inside the test's own home", os.path.realpath(SECRETS).startswith(os.path.realpath(HOME)))
R.done()
