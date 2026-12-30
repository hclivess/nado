"""Pets: what a buyer, a bidder and a challenger saw is what they get (execnode/games/pets.py, 2026-12-30).

  * worn gear goes with a sold pet: gear coming off ends the listing and every open bid, and a buy names the count it saw;
  * a standing challenge settles only the result its challenger was shown;
  * an egg does no work and earns nothing;
  * a pet id is adopted once, also after its pet was released.

Run: python3 tests/test_a_pet_is_sold_with_the_gear_the_buyer_saw_and_an_egg_earns_nothing.py
"""
import os
import tempfile

import _harness
HOME = _harness.isolate("nado-test-pets-gear-sale-")

from execnode.games import pets as P  # noqa: E402
from execnode.runtimes import zkvm_addr_digest  # noqa: E402
from execnode.state import ExecState  # noqa: E402

T = _harness.Report()
A, B, C = ("ndo" + x * 46 for x in "abc")
PRICE, STAKE = 5 * 10 ** 10, 10 ** 9
PET, RIVAL, ITEM = 4242, 5151, 9
_n = [0]


def call(m, who, args, value=None):
    _n[0] += 1
    st._block_steps = 0
    st.__dict__["_block_steps_by"] = {}
    blob = {"op": "call", "contract": cid, "method": m, "args": args}
    if value is not None:
        blob["value"] = value
    return st.apply_blob(blob, who, f"{m}-{_n[0]}")


def rd(f, k):
    return int((st.contracts[cid]["storage"].get("slots") or {}).get(str((f << 32) + k), 0))


def put(f, k, v):
    st.contracts[cid]["storage"]["slots"][str((f << 32) + k)] = v


def owner(pid):
    return next((n for n, a in (("A", A), ("B", B), ("C", C)) if zkvm_addr_digest(a) == rd(P.OW, pid)), None)


def table():
    global st, cid
    st = ExecState(os.path.join(tempfile.mkdtemp(dir=os.environ["HOME"]), "s.json"))
    st.cursor = 1000
    for w in (A, B, C):
        st.bridge[w] = 10 ** 16
    code = P.build()
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": P.ABI, "nonce": "n"}, A, "d")
    cid = st.contract_id(A, code, "n")
    for who, pid in ((A, PET), (C, RIVAL)):
        assert "ok" in call("mint", who, [pid], P.ref_egg_price(pid))
        st.cursor = max(st.cursor, rd(P.BH, pid) + 1)
        assert "ok" in call("hatch", who, [pid])
        call("feed", who, [pid], 10 ** 9)
    put(P.IO, ITEM, zkvm_addr_digest(A))            # one find of A's, worn by the pet
    put(P.IR, ITEM, 1)
    r = call("equip", A, [ITEM, PET])
    assert "ok" in r, r


def eff(p):
    g = P.ref_gene_open(p)
    return [P.ref_stat(g, P.ref_tier(g), i) + rd(P.TB_BASE + i, p) + rd(P.GB_BASE + i, p) for i in range(10)]


# ---- gear and sales
table()
call("list", A, [PET, PRICE])
T.check("a listed pet is bought with its gear on", "ok" in call("buy", B, [PET, 0], PRICE) and owner(PET) == "B"
        and rd(P.IE, ITEM) == PET)
table()
call("list", A, [PET, PRICE])
assert "ok" in call("unequip", A, [ITEM])
r = call("buy", B, [PET, 0], PRICE)
T.check("gear coming off ends the listing", "revert" in r and owner(PET) == "A" and rd(P.MP, PET) == 0, r)
call("list", A, [PET, PRICE])
r = call("buy", B, [PET, 0], PRICE)
T.check("a buy that saw the gear on is refused also when the seller lists the pet again", "revert" in r and owner(PET) == "A", r)
r = call("buy", B, [PET, 1], PRICE)
T.check("a buy that saw the pet as it is goes through", "ok" in r and owner(PET) == "B", r)

table()
assert "ok" in call("offer", B, [77, PET, 0], PRICE)
assert "ok" in call("unequip", A, [ITEM])
r = call("accept_offer", A, [77])
T.check("a bid made on the pet with its gear is not accepted without it", "revert" in r and owner(PET) == "A", r)
assert "ok" in call("equip", A, [ITEM, PET])
r = call("accept_offer", A, [77])
T.check("... nor after the gear went back on", "revert" in r, r)
b = st.bridge[B]
r = call("cancel_offer", B, [77])
T.check("the bidder takes the whole bid back", "ok" in r and st.bridge[B] == b + PRICE, r)
r = call("offer", B, [78, PET, 0], PRICE)
T.check("a bid that names an older count is refused when it is made", "revert" in r, r)
assert "ok" in call("offer", B, [79, PET, 1], PRICE)
r = call("accept_offer", A, [79])
T.check("a bid on the pet as it is goes through", "ok" in r and owner(PET) == "B", r)

# ---- a standing challenge
table()
wins, dies, *_ = P.ref_battle_open(300, eff(PET), eff(RIVAL))
seen = P.ref_battle_expect(wins, dies)
T.check("a challenge names the result it was made on", "revert" in call("challenge", A, [300, PET, RIVAL, 0], STAKE))
assert "ok" in call("challenge", A, [300, PET, RIVAL, seen], STAKE)
strong = RIVAL if wins else PET                    # train the losing side until the fight turns
i = 0
while P.ref_battle_expect(*P.ref_battle_open(300, eff(PET), eff(RIVAL))[:2]) == seen:
    put(P.TB_BASE + i % 10, strong, rd(P.TB_BASE + i % 10, strong) + 50)
    i += 1
    assert i < 400
now = P.ref_battle_expect(*P.ref_battle_open(300, eff(PET), eff(RIVAL))[:2])
c = st.bridge[C]
r = call("accept", C, [300, now], STAKE)
T.check("a challenge is not accepted at another result than the challenger's", "revert" in r and st.bridge[C] == c, r)
a = st.bridge[A]
r = call("cancel_battle", A, [300])
T.check("the challenger takes the stake back", "ok" in r and st.bridge[A] == a + STAKE, r)

# ---- an egg does no work
table()
egg = 6000
assert "ok" in call("mint", A, [egg], P.ref_egg_price(egg))
for trade in range(P.NJOBS):
    r = call("build", A, [20 + trade, trade, egg], P.BUILD_FEE)
    if "ok" in r:
        break
T.check("an egg opens no building", rd(P.BP, 20 + trade) != egg, r)
T.check("a hatched pet opens one", any("ok" in call("build", A, [40 + t, t, PET], P.BUILD_FEE) for t in range(P.NJOBS)))
bid = next(40 + t for t in range(P.NJOBS) if rd(P.BL, 40 + t))
put(P.BP, bid, egg)                                # an egg that was put to work before this rule
st.cursor += 5000
before = {k: int(v) for k, v in st.contracts[cid]["storage"]["slots"].items()}
r = call("staff", A, [bid, 0])
changed = {k: int(v) for k, v in st.contracts[cid]["storage"]["slots"].items() if before.get(k, 0) != int(v)}
T.check("an egg already at work earns nothing: only the staffing itself changes",
        "ok" in r and all(v < 2 ** 40 for v in changed.values())   # a wrapped bonus is a 250-bit number
        , (r, {k: v.bit_length() for k, v in changed.items()}))

# ---- an id is adopted once
table()
assert "ok" in call("release", A, [PET])
r = call("mint", B, [PET], P.ref_egg_price(PET))
T.check("a released pet's id is not sold again as an egg that could never hatch", "revert" in r and owner(PET) is None, r)
T.done("pets are sold, fought and worked as they were shown")
