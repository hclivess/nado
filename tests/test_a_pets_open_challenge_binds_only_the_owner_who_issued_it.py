"""Pets: an open battle challenge binds only the owner who issued it (execnode/games/pets.py, 2026-12-25).

A challenge puts a pet and a stake on the table without locking the pet, so the pet may change hands while it stands.
From then on:
  * nobody can fight the sold pet through the old owner's challenge: the new owner never consented to that battle;
  * the stake goes back to the account that paid it, and only that account can take it back;
  * a pet that is still with its challenger fights exactly as before.
A challenge issued before the challenger was recorded (wo == 0) keeps the rules it was issued under.

Run: python3 tests/test_a_pets_open_challenge_binds_only_the_owner_who_issued_it.py
"""
import os
import tempfile

import _harness
HOME = _harness.isolate("nado-test-pets-challenge-")

from execnode.games import pets as P  # noqa: E402
from execnode.runtimes import zkvm_addr_digest  # noqa: E402
from execnode.state import ExecState  # noqa: E402

T = _harness.Report()
A, B, C = ("ndo" + x * 46 for x in "abc")
STAKE, PRICE = 10 ** 9, 5 * 10 ** 10
PET, RIVAL = 4242, 5151
_n = [0]


def call(st, cid, who, m, args, value=None):
    _n[0] += 1
    blob = {"op": "call", "contract": cid, "method": m, "args": args}
    if value is not None:
        blob["value"] = value
    return st.apply_blob(blob, who, f"{m}-{_n[0]}")


def rd(st, cid, f, k):
    return int((st.contracts[cid]["storage"].get("slots") or {}).get(str((f << 32) + k), 0))


def owner(st, cid, pid):
    return next((n for n, a in (("A", A), ("B", B), ("C", C)) if zkvm_addr_digest(a) == rd(st, cid, P.OW, pid)), None)


def table():
    """A owns PET, C owns RIVAL; A has challenged RIVAL in a battle PET is known to lose."""
    st = ExecState(os.path.join(tempfile.mkdtemp(dir=os.environ["HOME"]), "s.json"))
    st.cursor = 1000
    st.block_hashes = {h: h * 1_000_003 for h in range(3000)}
    for w in (A, B, C):
        st.bridge[w] = 10 ** 16
    code = P.build()
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": P.ABI, "nonce": "n"}, A, "d")
    cid = st.contract_id(A, code, "n")
    for who, pid in ((A, PET), (C, RIVAL)):
        assert "ok" in call(st, cid, who, "mint", [pid], P.ref_egg_price(pid))
        st.cursor = max(st.cursor, rd(st, cid, P.BH, pid) + 1)
        assert "ok" in call(st, cid, who, "hatch", [pid])
        call(st, cid, who, "feed", [pid], 10 ** 9)

    def eff(p):
        g = P.ref_gene_open(p)
        return [P.ref_stat(g, P.ref_tier(g), i) for i in range(10)]
    bid = next(b for b in range(1, 100000) if not P.ref_battle_open(b, eff(PET), eff(RIVAL))[0])
    a_wins, dies, *_ = P.ref_battle_open(bid, eff(PET), eff(RIVAL))
    r = call(st, cid, A, "challenge", [bid, PET, RIVAL, P.ref_battle_expect(a_wins, dies)], STAKE)
    assert "ok" in r, r
    return st, cid, bid, P.ref_battle_expect(a_wins, dies)


def through_a_sale(st, cid):
    assert "ok" in call(st, cid, A, "list", [PET, PRICE])
    assert "ok" in call(st, cid, B, "buy", [PET, 0], PRICE)


def through_an_offer(st, cid):
    assert "ok" in call(st, cid, B, "offer", [77, PET, 0], PRICE)
    assert "ok" in call(st, cid, A, "accept_offer", [77])


def through_a_transfer(st, cid):
    assert "ok" in call(st, cid, A, "transfer", [PET, zkvm_addr_digest(B)])


for how in (through_a_sale, through_an_offer, through_a_transfer):
    name = how.__name__.replace("_", " ")
    st, cid, bid, expect = table()
    how(st, cid)
    T.check(f"[{name}] the pet is B's", owner(st, cid, PET) == "B")
    r = call(st, cid, C, "accept", [bid, expect], STAKE)
    T.check(f"[{name}] the old owner's challenge cannot be fought with the pet it no longer owns",
            "revert" in r and owner(st, cid, PET) == "B", (r, owner(st, cid, PET)))
    a, b = st.bridge[A], st.bridge[B]
    r = call(st, cid, B, "cancel_battle", [bid])
    T.check(f"[{name}] the new owner cannot take the stake it never paid", "revert" in r and st.bridge[B] == b, r)
    r = call(st, cid, A, "cancel_battle", [bid])
    T.check(f"[{name}] the challenger takes its own stake back", "ok" in r and st.bridge[A] == a + STAKE, (r, st.bridge[A] - a))
    r = call(st, cid, A, "cancel_battle", [bid])
    T.check(f"[{name}] ...once", "revert" in r and st.bridge[A] == a + STAKE, r)

st, cid, bid, expect = table()
assert "ok" in call(st, cid, A, "release", [PET])
a = st.bridge[A]
r = call(st, cid, A, "cancel_battle", [bid])
T.check("[a released pet] its challenger still gets the stake back", "ok" in r and st.bridge[A] == a + STAKE, r)

st, cid, bid, expect = table()
c = st.bridge[C]
r = call(st, cid, C, "accept", [bid, expect], STAKE)
T.check("[the pet never moved] the battle is fought and settled as shown",
        "ok" in r and rd(st, cid, P.WW, bid) == RIVAL and owner(st, cid, PET) == "C" and st.bridge[C] == c + STAKE, r)

# a challenge from before the challenger was recorded keeps the rules it was issued under
def unrecorded():
    st, cid, bid, expect = table()
    assert st.contracts[cid]["storage"]["slots"].pop(str((P.WO << 32) + bid))
    return st, cid, bid, expect


st, cid, bid, expect = unrecorded()
a = st.bridge[A]
r = call(st, cid, A, "cancel_battle", [bid])
T.check("[issued before the challenger was recorded] the pet's owner takes the stake back",
        "ok" in r and st.bridge[A] == a + STAKE, r)
st, cid, bid, expect = unrecorded()
r = call(st, cid, C, "accept", [bid, expect], STAKE)
T.check("[issued before the challenger was recorded] is still accepted and settled",
        "ok" in r and rd(st, cid, P.WW, bid) == RIVAL, r)
T.done()
