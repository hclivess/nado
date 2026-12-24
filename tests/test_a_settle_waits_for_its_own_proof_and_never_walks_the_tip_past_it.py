"""A SETTLE WAITS FOR ITS OWN PROOF AND NEVER WALKS THE TIP PAST IT (execnode.maybe_settle, _submit_settle,
_resolve_pending_settle, _peers_holding_settle).

L1 accepts a proven settle only while the justified tip is the one its span extends, and only at its exact landing block.
So while a proof of ours is being made, published or waited for, a bare settle of ours would destroy it; and a hold that
never ends would freeze settlement. Driven against a stand-in L1, never against source text:
  1. a bare settle attests the newest epoch-boundary pair and says nothing twice;
  2. every phase of a proof in flight holds the settle, and a justified tip further behind than a span can reach
     overrides the hold;
  3. deadlines: the landing block is counted from the tip read AFTER proving, 60 blocks out for a proof and 12 for bare;
  4. a refused proof still settles, the same pair, bare, and leaves nothing to wait for;
  5. an accepted proof is waited for from before the next await until it lands, is resubmitted WITH its bundle when its
     block passes, and is given up when it can no longer land;
  6. an empty reply is a refusal, not an exception; no builder can name a retired proof field.
Run: python3 tests/test_a_settle_waits_for_its_own_proof_and_never_walks_the_tip_past_it.py
"""
import _harness
HOME = _harness.isolate("nado-test-settle-flow-")
import asyncio
import inspect
import time

import execnode.execnode as EN
from execnode.state import ExecState
from ops import key_ops, peer_ops
from ops.key_ops import generate_keys
from ops.transaction_ops import construct_settle_tx
from protocol import EPOCH_LENGTH as L, SETTLE_PROOF_MAX_SPAN, TX_LANDING_WINDOW

T = _harness.Report()
REAL_SUBMIT = EN._submit_settle
KEYS = generate_keys()
key_ops.load_keys = lambda *a, **k: KEYS
BUNDLE = "c0" * 32
R = {k * L: "%064x" % k for k in range(1, 40)}


class World:
    """L1 as the exec node sees it: a tip, a justified settlement, and an answer for each submit."""

    def __init__(self, cur=3 * L + 5, tip=5000, settled=2 * L, answers=None, bundle=None, attested=None):
        self.tip, self.settled, self.answers = tip, settled, list(answers or [])
        self.sent, self.pending_at_lookup, self.lookups_fail = [], [], False
        self.st = ExecState(HOME + "/st-%d.json" % time.monotonic_ns())
        self.st.boundary_roots = {k: v for k, v in R.items() if k <= cur}
        self.st.attested = dict(attested or {})
        self.st.window_canonical = lambda: True
        self.st.state_complete = lambda: True
        self.st.settle_snapshot = lambda: (cur, "f" * 64, "", 0)
        self.st.cursor = cur
        self.bundle = bundle                       # what _stwo_settle_bundle returns
        self.after_prove = 0                       # blocks that pass while proving
        EN._settle_proving, EN._settle_publishing, EN._last_settled_cursor = False, 0.0, -1
        EN._settle_pending.clear()
        EN._settle_skip_logged.clear()
        EN.states, EN.state = {"default": self.st}, self.st
        EN._get_json, EN._stwo_settle_bundle, EN._submit_settle = self.get, self.prove, self.submit
        EN._stash_payload = lambda *a: None

    async def get(self, session, path):
        if path == "/get_latest_block":
            return {"block_number": self.tip}
        if path.startswith("/get_settled"):
            if self.sent:
                self.pending_at_lookup.append("default" in EN._settle_pending)
            if self.lookups_fail:
                raise OSError("L1 away")
            return {"ns": "default", "exec_cursor": self.settled, "state_root": R.get(self.settled, "")}
        raise AssertionError(path)

    async def prove(self, session, ns, st, cur, latest):
        self.tip += self.after_prove
        if self.bundle:
            EN._settle_publishing = time.time()
        return self.bundle

    async def submit(self, session, tx):
        self.sent.append(tx)
        a = self.answers.pop(0) if self.answers else {"result": True}
        if isinstance(a, Exception):
            raise a
        return a

    def settle(self):
        EN._last_settled_cursor = -1               # the cadence is not what is under test
        asyncio.run(EN.maybe_settle(None))
        return self.sent


def pair(tx):
    return tx["data"]["exec_cursor"], tx["data"]["state_root"]




# ---- 1. bare
w = World()
w.settle()
T.check("1a. a bare settle attests the newest epoch-boundary pair, not the live cursor",
        [pair(t) for t in w.sent] == [(3 * L, R[3 * L])] and "stwo" not in w.sent[0]["data"], w.sent)
w.settle()
T.check("1b. ...and an attested boundary is not attested again", len(w.sent) == 1, w.sent)

# ---- 2. the hold
for name, arm in (("a prove runs", lambda: setattr(EN, "_settle_proving", True)),
                  ("a proof is being published or submitted", lambda: setattr(EN, "_settle_publishing", time.time())),
                  ("a proven settle waits for its block", lambda: EN._settle_pending.update(default=dict(
                      cursor=3 * L, max_block=5060, root=R[3 * L], stwo=BUNDLE, pre_cursor=2 * L, attempts=1,
                      first_submitted=time.time())))):
    w = World()
    arm()
    T.check(f"2a. nothing is settled while {name}", w.settle() == [], w.sent)
w = World()
EN._settle_publishing = time.time() - EN.SETTLE_HOLD_MAX_S - 1
T.check("2b. a publish older than its longest possible run holds nothing", len(w.settle()) == 1)
far = 2 * L + (SETTLE_PROOF_MAX_SPAN // L + 1) * L
w = World(cur=far)
EN._settle_proving = True
T.check("2c. a tip further behind than a span may reach settles through the hold (no proof can land there)",
        len(w.settle()) == 1)
w = World(cur=2 * L + SETTLE_PROOF_MAX_SPAN)
EN._settle_proving = True
T.check("2d. ...and at exactly the longest span the hold stands", w.settle() == [])
w = World()
EN._settle_proving, w.lookups_fail = True, True
T.check("2e. an L1 that does not answer never overrides the hold", w.settle() == [])

# ---- 3. deadlines
proven = (BUNDLE, 3 * L, R[3 * L])
w = World(bundle=proven)
w.after_prove = 40
w.settle()
T.check("3a. a proven settle names its bundle's pair and lands 60 blocks past the tip read after proving",
        pair(w.sent[0]) == (3 * L, R[3 * L]) and w.sent[0]["data"]["stwo"] == BUNDLE
        and w.sent[0]["max_block"] == 5040 + EN.SETTLE_PROOF_TX_MARGIN, w.sent)
w = World()
w.after_prove = 40                                 # a prove that came back with nothing still took its time
w.settle()
T.check("3b. a bare settle lands 12 past the tip read after a prove that failed", w.sent[0]["max_block"] == 5052, w.sent)
T.check("3c. the proof's margin leaves gossip room and stays well inside the landing window",
        35 <= EN.SETTLE_PROOF_TX_MARGIN <= TX_LANDING_WINDOW // 2)
T.check("3d. the publish hold outlives the longest submit", EN.SETTLE_HOLD_MAX_S > EN.SETTLE_SUBMIT_TIMEOUT_PROOF)

# ---- 4. a refused proof
w = World(bundle=proven, answers=[{"result": False, "message": "no"}, {"result": True}])
w.settle()
T.check("4a. a refused proof settles the same pair bare",
        [pair(t) for t in w.sent] == [proven[1:]] * 2 and "stwo" not in w.sent[1]["data"]
        and w.sent[1]["max_block"] == 5012, w.sent)
T.check("4b. ...and leaves no marker and no publish hold", not EN._settle_pending and not EN._settle_publishing)

# ---- 5. an accepted proof is waited for
w = World(bundle=proven)
w.settle()
p = EN._settle_pending.get("default") or {}
T.check("5a. the marker is up before the next await, and knows the tip its span extends",
        w.pending_at_lookup == [True] and p.get("pre_cursor") == 2 * L and p.get("max_block") == 5060, (w.pending_at_lookup, p))
w.bundle = None
for tip in (5011, 5050, 5060):
    w.tip = tip
    w.settle()
T.check("5b. it is not called missed up to and including its landing block", len(w.sent) == 1 and EN._settle_pending, w.sent)
w.tip = 5061
w.settle()
T.check("5c. past it, the SAME bundle is resubmitted 12 blocks out and the marker moves with it",
        len(w.sent) == 2 and w.sent[1]["data"] == w.sent[0]["data"] and w.sent[1]["max_block"] == 5073
        and EN._settle_pending["default"]["max_block"] == 5073 and EN._settle_pending["default"]["attempts"] == 2, w.sent)
w.settled = 3 * L
w.st.boundary_roots[4 * L] = R[4 * L]
w.st.settle_snapshot = lambda: (4 * L, "f" * 64, "", 0)
w.settle()
T.check("5d. the pass that sees it landed drops the marker and still settles nothing",
        len(w.sent) == 2 and not EN._settle_pending, w.sent)
w.settle()
T.check("5e. ...and the next pass settles again", len(w.sent) == 3 and pair(w.sent[2])[0] == 4 * L, w.sent)


def missed(settled=2 * L, answers=None, fail=False, **over):
    """A pending proof whose landing block passed: (resubmits, marker left)."""
    m = World(settled=settled, answers=answers)
    m.lookups_fail = fail
    EN._settle_pending["default"] = {**dict(cursor=3 * L, max_block=4990, root=R[3 * L], stwo=BUNDLE, pre_cursor=2 * L,
                                            attempts=1, first_submitted=time.time()), **over}
    asyncio.run(EN._resolve_pending_settle(None, "default", KEYS, m.tip))
    return len(m.sent), "default" in EN._settle_pending


T.check("5f. the control: a missed proof whose pre-state is still justified is resubmitted", missed() == (1, True))
for why, kw in (("another settle moved the tip it extends", dict(settled=2 * L + 1)),
                ("the tip it extends was never learned", dict(pre_cursor=-1)),
                ("L1 does not say what is settled", dict(fail=True)),
                ("it was tried for too long", dict(first_submitted=time.time() - EN.SETTLE_RESUBMIT_MAX_S - 1, prop_checked=True)),
                ("it was tried too often", dict(attempts=EN.SETTLE_RESUBMIT_MAX)),
                ("it lost its bundle (it would be a bare settle)", dict(stwo=None))):
    T.check(f"5g. given up without a resubmit: {why}", missed(**kw) == (0, False), missed(**kw))
T.check("5h. a refused resubmit gives up", missed(answers=[{"result": False}]) == (1, False))
T.check("5i. a resubmit that fails on the network gives up", missed(answers=[OSError("reset")]) == (1, False))


# ---- 5j. propagation, over a real session stand-in
class Reply:
    def __init__(self, body, status=200):
        self.body, self.status = body, status

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    async def text(self):
        return self.body


class Session:
    def __init__(self, bodies):
        self.bodies, self.urls, self.opts = list(bodies), [], []

    def _next(self, url, **kw):
        self.urls.append(url)
        self.opts.append(kw)
        return Reply(*self.bodies.pop(0))
    get = post = _next


HOLDS = '{"transaction_pool": [{"recipient": "settle", "data": {"stwo": "%s"}}]}' % BUNDLE
OTHER = '{"transaction_pool": [{"recipient": "settle", "data": {}}, {"recipient": "x"}]}'
peer_ops.known_peer_ips = lambda: ["10.0.0.1", "10.0.0.2", "10.0.0.3", "10.0.0.4"]


def propagated(bodies, age=EN.SETTLE_PROPAGATION_GRACE_S + 1):
    World()
    EN._settle_pending["default"] = dict(cursor=3 * L, max_block=9999, root=R[3 * L], stwo=BUNDLE, pre_cursor=2 * L,
                                         attempts=1, first_submitted=time.time() - age)
    s = Session(bodies)
    asyncio.run(EN._resolve_pending_settle(s, "default", KEYS, 5000))
    return "default" in EN._settle_pending, len(s.urls)


T.check("5j. a proof no asked peer holds is released", propagated([(OTHER,)] * 3) == (False, 3))
T.check("5k. ...one peer holding it keeps the wait", propagated([(OTHER,), ("", 503), (HOLDS,)]) == (True, 3))
T.check("5l. ...a probe that fails keeps the wait", propagated([("not json",)])[0])
T.check("5m. ...and nobody is asked before the grace has passed", propagated([], age=1) == (True, 0))

# ---- 6. the submit
tx = construct_settle_tx(KEYS, 3 * L, R[3 * L], 5060, stwo=BUNDLE)
bare = construct_settle_tx(KEYS, 3 * L, R[3 * L], 5012)
for body in (("",), ("<html>busy</html>", 429)):
    out = asyncio.run(REAL_SUBMIT(Session([body]), tx))
    T.check(f"6a. the reply {body[0]!r} is a refusal that says so", out.get("result") is False and "HTTP" in out["message"], out)
s = Session([('{"result": true}',), ('{"result": true}',)])
ok = [asyncio.run(REAL_SUBMIT(s, t)).get("result") for t in (tx, bare)]
T.check("6b. only a proof waits for L1's verification; a bare settle keeps a short budget; neither follows a redirect",
        ok == [True, True] and [o["timeout"].total for o in s.opts] == [EN.SETTLE_SUBMIT_TIMEOUT_PROOF, 15]
        and not any(o["allow_redirects"] for o in s.opts), s.opts)
T.check("6c. the builder cannot name a retired proof field",
        not {"proof", "proof_da"} & set(inspect.signature(construct_settle_tx).parameters)
        and set(tx["data"]) == {"exec_cursor", "state_root", "stwo"} and set(bare["data"]) == {"exec_cursor", "state_root"})

T.done("ALL PASS — a settle waits for its own proof and never walks the tip past it")
