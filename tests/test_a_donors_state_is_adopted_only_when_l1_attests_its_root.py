"""A DONOR'S EXEC STATE BECOMES OURS ONLY WHEN L1 ATTESTS THE ROOT WE COMPUTE FROM IT (execnode/execnode.py).

Three paths fetch a state from another node: the first start, the repair of an incomplete state, and the recovery of a
frozen quorum. They share _fetch_snapshot, _snapshot_root and _adopt_snapshot; this drives all three against a donor
that serves a real snapshot, and against one that serves the same snapshot with a changed state. The block hashes,
reveals and beacons a contract can read are outside the root, so they come from our own L1, whatever the donor sent.

Run: python3 tests/test_a_donors_state_is_adopted_only_when_l1_attests_its_root.py
"""
import asyncio
import copy
import json
import os

import _harness

HOME = _harness.isolate("nado-test-adopt-")
T = _harness.Report()

import execnode.execnode as X
from execnode.state import ExecState

CUR = 5000
donor = ExecState(os.path.join(HOME, "donor.json"))
donor.cursor = CUR
donor.last_div_epoch = CUR // X._EPOCH_LENGTH - 1
donor.dividend = {"someone": 5}
donor.replay_gap = True                                       # flags of the donor's own history must not travel
donor.block_hashes = {CUR - 1: 0xbad, CUR: 0xaa, CUR + 7: 0xbb}     # serialized live: one entry above its own cursor
EPOCH = CUR // X._EPOCH_LENGTH
donor.randao_reveals = {EPOCH: {"invented"}, EPOCH + 1: {"early", "invented"}}
donor.beacons = {EPOCH: 12345}                                # neither these nor the ring are in the root
GOOD = {"cursor": CUR, "state": json.loads(json.dumps(donor._snapshot()))}
ROOT = donor.state_root()
FORGED = copy.deepcopy(GOOD)
FORGED["state"]["dividend"]["someone"] = 6
_forged = X._snapshot_root(donor, FORGED)
T.check("the changed state still loads, and has another root", len(_forged) == len(ROOT) and _forged != ROOT)
T.check("computing a snapshot's root leaves the state it is compared with untouched", donor.state_root() == ROOT and donor.dividend == {"someone": 5})
for field, value in (("cursor", CUR - 60), ("last_div_epoch", CUR // X._EPOCH_LENGTH - 3)):
    lie = copy.deepcopy(GOOD)
    lie["state"][field] = value
    try:
        got = X._snapshot_root(donor, lie)
    except ValueError as e:
        got = e
    T.check(f"a payload whose {field} contradicts the attested cursor is refused, though its root matches",
            isinstance(got, ValueError), got)


class Reply:
    def __init__(self, obj): self.obj = obj
    async def __aenter__(self): return self
    async def __aexit__(self, *a): return False
    async def json(self, content_type=None): return self.obj


class Session:
    def __init__(self, answers): self.answers, self.asked = answers, []
    def get(self, url, timeout=None, allow_redirects=True):
        assert allow_redirects is False, "a donor's redirect must not be followed"
        self.asked.append(url)
        return Reply(next(a for host, a in self.answers.items() if host in url))


SETTLED = {"state_root": ROOT, "exec_cursor": CUR}
L1_UP = True
async def l1(session, path):
    if path.startswith("/settle_chain_inputs"):
        assert path.endswith(f"sc={CUR}&cursor={CUR + 1}"), path
        return {"sc": CUR, "hash_lo": CUR - 2, "hashes": [None, "cc", "aa"],
                "reveals": {str(EPOCH - 1): ["r0"], str(EPOCH): ["r1", "r2"]}} if L1_UP else {"error": "busy"}
    if path.startswith("/get_block?number="):
        return {"block_transactions": [{"recipient": "duty", "data": {"reveal": {"target_epoch": EPOCH + 1, "secret": "early"}}},
                                       {"recipient": "duty", "data": {}}, {"recipient": "bridge", "data": {"amount": 1}}]}
    return {"peers": ["10.0.0.1", "10.0.0.2", "fd00::5"]} if path == "/peers" else dict(SETTLED)
async def no_wait(_s): pass
X._get_json = l1
X.asyncio = type("A", (), {**{k: getattr(asyncio, k) for k in dir(asyncio) if not k.startswith("__")},
                           "sleep": staticmethod(no_wait)})
X._anchor_self = lambda: False


def fresh(cursor, **attrs):
    st = ExecState(os.path.join(HOME, f"own{cursor}-{len(os.listdir(HOME))}.json"))
    st.cursor = cursor
    for k, v in attrs.items():
        setattr(st, k, v)
    X.states = {"default": st}
    X._settled_snapshots.clear(); X._settled_history.clear()
    X.prov_states, X._prov_key, X._prov_last, X._prov_since_full, X._last_settled_cursor = {}, 1, 1, 9, 77
    return st


def adopted(st):
    stash = json.loads(X._settled_snapshots.get("default", "{}"))
    return {"root": st.state_root() == ROOT and st.cursor == CUR, "flags": st.bootstrapped and not st.replay_gap and st.attested == {},
            "ring": st.block_hashes == {CUR - 1: 0xcc, CUR: 0xaa},
            "reveals": st.randao_reveals == {EPOCH - 1: {"r0"}, EPOCH: {"r1", "r2"}, EPOCH + 1: {"early"}},
            "beacons": st.beacons == {e: ExecState.exec_beacon_int(e, r) for e, r in ((EPOCH - 1, ["r0"]), (EPOCH, ["r1", "r2"]))}, "stash": (stash.get("cursor"), stash.get("state_root")) == (CUR, ROOT)
            and list(X._settled_history.get("default", {})) == [CUR],
            "saved": ExecState(st.path).cursor == CUR,
            "derived": (X.prov_states, X._prov_key, X._prov_last, X._prov_since_full, X._last_settled_cursor) == (None, None, None, 0, -1)}


def judge(name, st, session, run, start):
    asyncio.run(run(session))
    a = adopted(st)
    T.check(f"{name}: the attested state is adopted, saved, stashed, and what was derived from the old one is dropped",
            all(a.values()), a)


X.BOOTSTRAP = "http://10.0.0.1:9273"
judge("first start", fresh(-1), Session({"10.0.0.1": GOOD}), X._maybe_bootstrap, -1)
st = fresh(-1)
s = Session({"10.0.0.1": FORGED})
asyncio.run(X._maybe_bootstrap(s))
T.check("first start: a changed state is refused every time", st.cursor == -1 and not st.bootstrapped and len(s.asked) == 12)

X.BOOTSTRAP = ""
both = {"10.0.0.1": FORGED, "10.0.0.2": GOOD, "fd00::5": {"error": "none"}}
s = Session(both)
judge("repair", fresh(9000, replay_gap=True), s, X._repair_bootstrap, 9000)
T.check("repair: the changed state was asked for first and passed over", "10.0.0.1" in s.asked[0] and len(s.asked) == 2, s.asked)
st = fresh(9000, replay_gap=True)
s = Session({"10.0.0.1": FORGED, "10.0.0.2": FORGED, "fd00::5": {"error": "none"}})
asyncio.run(X._repair_bootstrap(s))
T.check("repair: with no attested donor the state stays as it was", st.cursor == 9000 and st.replay_gap and not st.bootstrapped)
T.check("an IPv6 donor is addressed in brackets", any("http://[fd00::5]:" in u for u in s.asked), s.asked)

L1_UP = False
st = fresh(9000, replay_gap=True)
asyncio.run(X._repair_bootstrap(Session(both)))
T.check("while our own L1 cannot say what the windows hold, nothing is adopted", st.cursor == 9000 and st.replay_gap and not st.bootstrapped)
L1_UP = True

SETTLED = {"state_root": "00" * 32, "exec_cursor": 100}       # the quorum froze long ago
far = CUR + X.ANCHOR_STALL_CURSORS
X._settle_observed.clear()
X._settle_observed["default"] = {CUR: {ROOT: {X.SETTLE_ANCHOR}}}
st = fresh(far)
s = Session(both)
judge("frozen quorum", st, s, lambda se: X._anchor_adopt(se, far), far)
T.check("frozen quorum: the adoption is remembered, and the snapshot is asked for by the attested cursor",
        st.anchor_adopted_at == CUR and all(f"&cursor={CUR}" in u for u in s.asked), s.asked)
st = fresh(far)
X._settle_observed["default"] = {CUR: {ROOT: {"someone else"}}}
asyncio.run(X._anchor_adopt(Session(both), far))
T.check("frozen quorum: a root the anchor did not attest is not adopted", st.cursor == far and not st.bootstrapped)
T.done("ALL PASS — a donor's state is adopted only when L1 attests its root")
