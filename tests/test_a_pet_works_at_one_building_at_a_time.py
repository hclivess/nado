"""ONE PET, ONE WORKPLACE (2026-12-27, a player: "one pet can work on several places at once, unacceptable").

A building recorded its worker but a pet did not record its building, so one pet could be staffed at every building of
its trade and each paid in full. These checks drive the real contract: staffing a working pet elsewhere MOVES it, the
building it leaves is paid up to that block and earns nothing after, a pet staffed at two buildings before the rule
ends at one, and a find is not carried from base to base.

Run: python tests/test_a_pet_works_at_one_building_at_a_time.py
"""
import os, sys, tempfile, time
import _harness
_harness.isolate("nado-pets-onejob-")   # never the live database (assign, not setdefault)
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from execnode.state import ExecState
from execnode.games import pets as P

T = _harness.Report()


def check(ok, name):
    T.check(name, bool(ok))


A, B = "ndoALICE", "ndoBOB"


class World:
    def __init__(self):
        self.st = st = ExecState(os.path.join(tempfile.mkdtemp(), "s.json"))
        st.cursor, st.block_ts = 100, int(time.time())
        st.block_hashes = {h: (h * 1_000_003 + 7) for h in range(0, 200000)}
        st.beacons = {e: (e * 7_919_993 + 11) for e in range(0, 4000)}
        code = P.build()
        st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": P.ABI, "nonce": "n"}, A, "d")
        self.cid, self.n, self.next = st.contract_id(A, code, "n"), 0, 1000

    def slots(self):
        return self.st.contracts[self.cid]["storage"]["slots"]

    def rd(self, f, k):
        return int(self.slots().get(str((f << 32) + k), 0))

    def put(self, f, k, v):
        self.slots()[str((f << 32) + k)] = v

    def call(self, who, method, *args, value=None):
        self.n += 1
        p = {"op": "call", "contract": self.cid, "method": method, "args": list(args)}
        if value:
            self.st.credit_deposit(who, value)
            p["value"] = value
        self.st.apply_blob(p, who, f"{method}{self.n}")

    def pet(self, who, trade=0):
        """mint pets until one is born to `trade`, fed for long"""
        while True:
            self.next += 1
            pid = self.next
            self.call(who, "mint", pid, value=P.ref_egg_price(pid))
            self.st.cursor += 3
            self.call(who, "hatch", pid)
            assert self.rd(P.GN, pid), "the pet did not hatch"
            if self.rd(P.SI, pid) % P.NJOBS == trade:
                self.put(P.FU, pid, 10**6)
                return pid

    def farm(self, who, bid, pid):
        self.call(who, "build", bid, 0, pid, value=P.BUILD_FEE)
        assert self.rd(P.BO, bid), "the farm was not built"

    def fodder(self, who):
        return int(self.st.view(self.cid, "res_of", [who, 0]))

    def later(self, blocks=3000):
        self.st.cursor += blocks


w = World()
p, q = w.pet(A), w.pet(A)
w.farm(A, 1, p), w.farm(A, 2, p)
w.call(A, "staff", 1, p)
w.later()
w.call(A, "staff", 2, p)
paid = w.fodder(A)
check(paid > 0, "the building the pet leaves is paid up to the block it leaves")
check((w.rd(P.BP, 1), w.rd(P.BP, 2), w.rd(P.WK, p)) == (0, p, 2), "staffing it elsewhere moves the pet")
w.later()
w.call(A, "collect", 1)
check(w.fodder(A) == paid, "the building it left earns nothing more")
w.call(A, "collect", 2)
check(w.fodder(A) == 2 * paid, "the same time at the new building earns exactly one pet's work")

w.call(A, "staff", 2, p)
check((w.rd(P.BP, 2), w.rd(P.WK, p)) == (p, 2), "staffing it where it already works changes nothing")
w.call(A, "staff", 2, q)
check((w.rd(P.BP, 2), w.rd(P.WK, q), w.rd(P.WK, p)) == (q, 2, P.IDLE), "a replaced worker is free")
w.call(A, "staff", 1, p)
check((w.rd(P.BP, 1), w.rd(P.BP, 2)) == (p, q), "...and works elsewhere, beside the pet that replaced it")
w.call(A, "staff", 1, 0)
check((w.rd(P.BP, 1), w.rd(P.WK, p)) == (0, P.IDLE), "a pet clocked off is free")

# before the rule: BP at two buildings, no WK
w.call(A, "staff", 2, 0)
for bid in (1, 2):
    w.put(P.BP, bid, p), w.put(P.BSI, bid, w.st.cursor)
w.put(P.WK, p, 0)
had = w.fodder(A)
w.later()
w.call(B, "collect", 2)
one = w.fodder(A) - had
w.call(B, "collect", 1)
check(one > 0 and w.fodder(A) == had + one, "a pet staffed twice before the rule is paid once")
check((w.rd(P.BP, 1), w.rd(P.BP, 2), w.rd(P.WK, p)) == (0, p, 2), "...and keeps the building collected first")
w.call(A, "staff", 2, 0)
w.later()
before = w.fodder(A)
w.call(A, "collect", 1)
check(w.fodder(A) == before, "a pet clocked off does not wake up at the other building")

# a single worker from before the rule keeps its job and its unpaid time
w.put(P.BP, 1, q), w.put(P.BSI, 1, w.st.cursor), w.put(P.WK, q, 0)
before = w.fodder(A)
w.later()
w.call(A, "collect", 1)
check(w.fodder(A) > before and w.rd(P.WK, q) == 1, "a worker staffed before the rule keeps earning")

# sold: the old owner's building never holds the pet back, nor takes it from its new owner
w.farm(B, 5, w.pet(B))
w.call(A, "transfer", q, B)
check(w.rd(P.OW, q) == w.rd(P.BO, 5), "the pet changed owner")
w.call(B, "staff", 5, q)
check((w.rd(P.BP, 5), w.rd(P.BP, 1)) == (q, 0), "a new owner puts the pet to work and the old building lets go")
w.put(P.WK, q, 0), w.put(P.BP, 1, q)                                     # the same sale, made before the rule
w.call(A, "collect", 1)
check(w.rd(P.WK, q) == 0, "an old owner's building cannot claim a pet that was sold")
w.call(B, "collect", 5)
check((w.rd(P.BP, 5), w.rd(P.WK, q)) == (q, 5), "...its new owner's building keeps it")
w.call(A, "staff", 1, q)
check(w.rd(P.BP, 5) == q and w.rd(P.WK, q) == 5, "a stranger's pet cannot be staffed")

# finds
w = World()
p = w.pet(A)
w.farm(A, 1, p), w.farm(A, 2, p)
w.call(A, "staff", 1, p), w.call(A, "collect", 1)
check(w.rd(P.BDP, 1) > 0 and w.rd(P.BDR, 1) > 0, "a collect starts a find at the pet's rarity")
n = w.rd(P.BDN, 1)
w.call(A, "staff", 2, p)
check((w.rd(P.BDP, 1), w.rd(P.BDR, 1), w.rd(P.BDN, 1)) == (0, 0, n), "leaving early drops the unfinished find, not its number")
w.call(A, "collect", 2)
pin = w.rd(P.BDP, 2)
w.later()
w.call(A, "staff", 1, p)
check(w.rd(P.BDP, 2) == pin and w.rd(P.BDR, 2) > 0, "a find already due waits for its owner")
T.done()
