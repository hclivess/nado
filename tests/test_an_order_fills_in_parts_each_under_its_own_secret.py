"""An OTC order fills in parts, each part under its own secret (#236 — the operator, 2026-12-14: "why can people choose
the amount they like to buy/sell and get a partial match like on a normal exchange?").
Pinned, against the real zkVM:
  - fill_part takes any amount between PART_MIN and what is left (leaving 0 or at least PART_MIN) into a fresh child
    order; a whole fill() refuses a partly taken order, so the post's hashlock is used at most once;
  - a part has no secret until the maker arms it: bind and settle refuse an unarmed part, only the maker arms, once;
  - revealing one part's secret settles that part and nothing else (another part, the order itself);
  - the maker's collateral and the bounty go with each part pro rata to what is LEFT, so the last part takes exactly
    the rest and nothing is stranded by rounding; a BID part's bond follows fill()'s rule on the part's own amount;
  - release returns a walked part's NADO, collateral and bounty to its order while that is open (else to the maker),
    and closes the part instead of reopening it; expire of a part pays the bond as a whole fill's would;
  - every raw is accounted for: escrow_refunds sums exactly to the contract's pot, and carry_in_flight names the parts;
  - BOTH RULE SETS: under the code before this change fill_part/arm do not exist, and an order posted and filled under
    the old code completes identically after the in-place upgrade (the storage layout is unchanged).
Run: python3 tests/test_an_order_fills_in_parts_each_under_its_own_secret.py
"""
import os, tempfile  # ISOLATION FIRST (CLAUDE.md rule 4): a throwaway HOME and exec files, never the live node's
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-otc-parts-")
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import hashlib, importlib.util, json, subprocess, sys, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from execnode.state import ExecState
from execnode.runtimes import zkvm_addr_digest
from execnode.games import otc as O

A, C, R = "ndoMAKER", "ndoTAKER", "ndoWATCH"
START = 10 ** 14
NADO = 10 ** 10
EXPN, EXPIRED = 9000, 9100
passed = failed = 0

def ok(c, m):
    global passed, failed
    if c: passed += 1
    else: failed += 1; print("  FAIL:", m)

def chain(code, abi):
    st = ExecState(os.path.join(tempfile.mkdtemp(), "s.json")); st.cursor = 100
    st.block_ts = int(time.time())
    for w in (A, C, R): st.bridge[w] = START
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": abi, "nonce": "n"}, A, "d")
    return st, st.contract_id(A, code, "n")

st, cid = chain(O.build(), O.ABI)
_n = [0]
rd = lambda f, k: int((st.contracts[cid]["storage"].get("slots") or {}).get(str(f * (1 << 32) + k), 0))

def call(who, method, args, value=None):
    _n[0] += 1
    p = {"op": "call", "contract": cid, "method": method, "args": args}
    if value: p["value"] = value
    st.apply_blob(p, who, f"{method}-{_n[0]}")

def snap():
    return json.dumps({"s": st.contracts[cid]["storage"], "b": st.bridge}, sort_keys=True, default=str)

def refused(who, method, args, value=None):
    before = snap()
    try: call(who, method, args, value)
    except Exception: pass
    return snap() == before

def secret(o): return hashlib.sha256(f"secret{o}".encode()).hexdigest()
def hsha(o):   return hashlib.sha256(bytes.fromhex(secret(o))).hexdigest()
def bond(n):   return max(n * O.TAKER_BOND_BPS // 10000, O.TAKER_BOND_MIN)

def fdl(kind):
    win = (EXPN - st.cursor) * O.BLOCK_SECS
    if kind == O.BID:
        return st.block_ts + win + O.FOREIGN_MARGIN_S + 3600
    return st.block_ts + (O.FOREIGN_MIN_S + win - O.FOREIGN_MARGIN_S) // 2

def post(o, kind, namt):
    call(A, "post", [o, kind, namt, "eth", "1.0", "0xmaker", hsha(o), *O.vm_hashlock_parts(secret(o)), EXPN, fdl(kind)])

def part(o, k, n, who=C, value=None, wamt="0.3"):
    call(who, "fill_part", [o, k, n, "0xtaker", f"pending{k}", wamt], value)

def arm(k, who=A):
    call(who, "arm", [k, hsha(k), *O.vm_hashlock_parts(secret(k))])

def held():
    """every raw the contract owes someone, read order by order (collateral, bounty, bond)"""
    slots = st.contracts[cid]["storage"].get("slots") or {}
    ids = [int(slots.get(str(O.LIST * (1 << 32) + i), 0)) for i in range(int(slots.get("0", 0)))]
    return sum(rd(O.PHELD, o) + rd(O.BNTY, o) + rd(O.TB, o) + rd(O.ESC, o) for o in ids)

supply0 = sum(st.bridge.values())

# ---- an ASK of 10 NADO with collateral and an odd bounty (so pro rata has to round) -------------------------------
post(1, O.ASK, 10 * NADO)
call(A, "set_premium", [1], 7 * 10 ** 8 + 1)
call(R, "boost", [1], 10 ** 9 + 3)
P0, B0 = rd(O.PHELD, 1), rd(O.BNTY, 1)

ok(refused(C, "fill_part", [1, 11, O.PART_MIN - 1, "0xtaker", "p", "0.1"]), "a part below PART_MIN is refused")
ok(refused(C, "fill_part", [1, 11, 10 * NADO + 1, "0xtaker", "p", "0.1"]), "a part larger than the order is refused")
ok(refused(C, "fill_part", [1, 11, 10 * NADO - O.PART_MIN + 1, "0xtaker", "p", "0.1"]),
   "a part that would leave a sliver below PART_MIN is refused")
ok(refused(A, "fill_part", [1, 11, 3 * NADO, "0xtaker", "p", "0.3"]), "the maker cannot take a part of their own order")
ok(refused(C, "fill_part", [1, 11, 3 * NADO, "0xtaker", "p", 0]), "a part without its foreign amount is refused")
ok(refused(C, "fill_part", [1, 11, 3 * NADO, "0xtaker", "p", "0.3"], bond(3 * NADO)), "an ASK part takes no bond")
ok(refused(C, "fill_part", [1, 1, 3 * NADO, "0xtaker", "p", "0.3"]), "a part cannot reuse an existing order's id")

part(1, 11, 3 * NADO)
ok(rd(O.ST, 11) == O.FILLED and rd(O.PARENT, 11) == 1 and rd(O.NAMT, 11) == 3 * NADO and rd(O.TAKEN, 1) == 3 * NADO,
   "a part of 3 of 10 NADO is a filled child order; 7 stay on the book")
ok(rd(O.ST, 1) == O.OPEN and rd(O.NAMT, 1) == 10 * NADO, "the order stays open, and its posted terms stay as posted")
ok(rd(O.TAKER, 11) == zkvm_addr_digest(C) and rd(O.WAMT, 11) == zkvm_addr_digest("0.3")
   and rd(O.EXPN, 11) == EXPN and rd(O.KIND, 11) == O.ASK and rd(O.MAKER, 11) == rd(O.MAKER, 1),
   "the part carries the taker, their stated foreign amount and the order's kind, maker and expiry")
ok(rd(O.PHELD, 11) == P0 * 3 // 10 and rd(O.BNTY, 11) == B0 * 3 // 10
   and rd(O.PHELD, 1) == P0 - P0 * 3 // 10 and rd(O.BNTY, 1) == B0 - B0 * 3 // 10,
   "collateral and bounty go with the part pro rata (3/10), the rest stays with the order")
ok(rd(O.HVM, 11) == 0 and rd(O.HSHA, 11) == 0, "a part has no hashlock until the maker arms it")
ok(refused(C, "fill", [1, "0xwhole", "w"]), "a whole fill refuses a partly taken order (the post's secret is used once)")

ok(refused(A, "bind", [11, "l1:htlc:11"]), "an unarmed part cannot be bound")
ok(refused(R, "settle", [11] + [0] * 5), "an unarmed part cannot be settled (not even with the all-zero 'secret')")
ok(refused(C, "arm", [11, hsha(11), *O.vm_hashlock_parts(secret(11))]), "only the maker arms a part")
ok(refused(A, "arm", [1, hsha(99), *O.vm_hashlock_parts(secret(99))]), "arm refuses an order posted whole")
ok(refused(A, "arm", [11, hsha(11), 0, 0, 0, 0, 0, 0, 0, 0]), "arm refuses an all-zero VM hashlock")
ok(refused(A, "arm", [11, hsha(11), 1 << 32, 0, 0, 0, 0, 0, 0, 1]), "arm refuses an oversized hashlock piece")
arm(11)
ok(rd(O.HSHA, 11) == zkvm_addr_digest(hsha(11)) and rd(O.HVM, 11) == O.vm_hashlocks(secret(11))[0],
   "armed: the part has its OWN hashlock pair")
ok(refused(A, "arm", [11, hsha(12), *O.vm_hashlock_parts(secret(12))]), "a part is armed once")
call(A, "bind", [11, "l1:htlc:11"])
ok(rd(O.HID, 11) == zkvm_addr_digest("l1:htlc:11"), "the ASK maker binds the part's NADO lock")

part(1, 12, 2 * NADO, who=R, wamt="0.2")
arm(12)
ok(refused(R, "settle", [11] + O.preimage_limbs(secret(1))), "the ORDER's secret does not settle a part")
ok(refused(R, "settle", [12] + O.preimage_limbs(secret(11))), "one part's secret does not settle another part")
ok(refused(R, "settle", [1] + O.preimage_limbs(secret(11))), "…nor the order it was taken from")
rb, cb = st.bridge[R], st.bridge[C]
call(R, "settle", [11] + O.preimage_limbs(secret(11)))
ok(rd(O.ST, 11) == O.SETTLED and rd(O.ST, 12) == O.FILLED and rd(O.ST, 1) == O.OPEN,
   "settling part 11 closes it alone: part 12 and the order stand")
ok(st.bridge[R] == rb + B0 * 3 // 10, "the settler wins the part's share of the bounty")

# ---- release returns a walked part to its order --------------------------------------------------------------------
P1, B1, T1 = rd(O.PHELD, 1), rd(O.BNTY, 1), rd(O.TAKEN, 1)
ok(refused(A, "release", [12]), "release inside the taker's window is refused")
st.cursor = 100 + O.FILL_WINDOW + 1
call(A, "release", [12])
ok(rd(O.ST, 12) == O.CANCELLED and rd(O.PHELD, 12) == 0 and rd(O.BNTY, 12) == 0, "a released part closes, it is not reopened")
ok(rd(O.TAKEN, 1) == T1 - 2 * NADO and rd(O.PHELD, 1) > P1 and rd(O.BNTY, 1) > B1,
   "its NADO, collateral and bounty go back to the open order")
st.cursor = 100

# ---- the last part takes exactly the rest --------------------------------------------------------------------------
left = rd(O.NAMT, 1) - rd(O.TAKEN, 1)
PL, BL = rd(O.PHELD, 1), rd(O.BNTY, 1)
part(1, 13, left)
ok(rd(O.TAKEN, 1) == rd(O.NAMT, 1) and rd(O.PHELD, 13) == PL and rd(O.BNTY, 13) == BL
   and rd(O.PHELD, 1) == 0 and rd(O.BNTY, 1) == 0, "the part that takes the rest takes ALL the collateral and bounty")
ok(refused(R, "fill_part", [1, 14, O.PART_MIN, "0xt", "p", "0.1"]), "nothing is left to take")
ab = st.bridge[A]
call(A, "cancel", [1])
ok(st.bridge[A] == ab and rd(O.ST, 1) == O.CANCELLED and rd(O.ST, 13) == O.FILLED,
   "cancelling the emptied order pays nothing and leaves its parts in flight")
st.cursor = 100 + O.FILL_WINDOW + 1
ab = st.bridge[A]
call(A, "release", [13])
ok(st.bridge[A] == ab + PL + BL, "a part released after its order closed pays its collateral and bounty to the maker")
st.cursor = 100

# ---- a BID in parts: the bond follows the part's own amount --------------------------------------------------------
post(2, O.BID, 50 * NADO)
ok(refused(C, "fill_part", [2, 21, 20 * NADO, "0xt", "p", "1"]), "a BID part without a bond is refused")
ok(refused(C, "fill_part", [2, 21, 20 * NADO, "0xt", "p", "1"], bond(20 * NADO) - 1), "…and a short one")
ok(refused(C, "fill_part", [2, 21, 20 * NADO, "0xt", "p", "1"], 2 * NADO + 1), "…and one above 10% of the part")
cb = st.bridge[C]
part(2, 21, 20 * NADO, value=bond(20 * NADO))
ok(st.bridge[C] == cb - bond(20 * NADO) and rd(O.TB, 21) == bond(20 * NADO), "a BID part escrows 1% of ITS amount")
part(2, 22, 5 * NADO, who=R, value=bond(5 * NADO))
arm(21); arm(22)
ok(refused(A, "bind", [21, "l1:htlc:21"]), "BID: the maker does not owe the NADO lock, so cannot bind it")
call(C, "bind", [21, "l1:htlc:21"])
cb = st.bridge[C]
call(A, "settle", [21] + O.preimage_limbs(secret(21)))
ok(rd(O.ST, 21) == O.SETTLED and st.bridge[C] == cb + bond(20 * NADO), "a settled BID part returns its taker's bond")
call(R, "bind", [22, "l1:htlc:22"])
# the carry refuses while parts are in flight, and attribution still sums to the pot
fl = O.carry_in_flight(st.contracts[cid]["storage"])
ok(any("order 22 " in x for x in fl) and any("order 2 " in x for x in fl), f"carry_in_flight names the open order and the live part: {fl}")
ref = O.escrow_refunds(st.contracts[cid]["storage"], st.zk_addrs)
ok(sum(ref.values()) == st.bridge.get(cid, 0) == held(), f"attribution sums EXACTLY to the pot: {ref} vs {st.bridge.get(cid, 0)}")
st.cursor = EXPIRED
rb = st.bridge[R]
call(C, "expire", [22])
ok(rd(O.ST, 22) == O.REFUNDED and st.bridge[R] == rb + bond(5 * NADO), "an expired, bound BID part returns the bond to its taker")
call(C, "expire", [2])
st.cursor = 100
ok(st.bridge.get(cid, 0) == 0 == held(), "every order closed: the contract holds nothing")
ok(sum(st.bridge.values()) == supply0, "native supply conserved")

# ---- BOTH RULE SETS: the code before this change, and the upgrade in place -----------------------------------------
# safe.directory on the call: HOME is a temp dir here, so the checkout owner's git config (which trusts it) is not read,
# and a refusal must fail this half loudly rather than skip the pre-change rule set
src = subprocess.run(["git", "-c", "safe.directory=*", "-C", ROOT, "show", "fe81a568:execnode/games/otc.py"], capture_output=True, text=True, check=True).stdout
path = os.path.join(os.environ["HOME"], "otc_old.py"); open(path, "w").write(src)
spec = importlib.util.spec_from_file_location("otc_old", path); OLD = importlib.util.module_from_spec(spec); spec.loader.exec_module(OLD)

def whole_swap(use_upgrade):
    """post + fill under the OLD code, then (optionally) the in-place upgrade, then bind + settle"""
    global st, cid
    st, cid = chain(OLD.build(), OLD.ABI)
    post(5, O.BID, 4 * NADO)
    call(R, "boost", [5], 10 ** 9)
    ok(refused(C, "fill_part", [5, 51, NADO, "0xt", "p", "1"], bond(NADO)), "the old code has no fill_part")
    call(C, "fill", [5, "0xtaker5", "pending5"], bond(4 * NADO))
    if use_upgrade:
        st.apply_blob({"op": "upgrade", "contract": cid, "code": O.build(), "abi": O.ABI}, A, "up")
        ok(st.contracts[cid]["abi"] == O.ABI, "the contract was upgraded in place (same cid, storage kept)")
    call(C, "bind", [5, "l1:htlc:5"])
    call(R, "settle", [5] + O.preimage_limbs(secret(5)))
    return json.dumps({"s": st.contracts[cid]["storage"], "b": st.bridge}, sort_keys=True, default=str)

ok(whole_swap(False) == whole_swap(True),
   "an order filled under the old code completes byte-identically after the upgrade (layout compatible)")

print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
