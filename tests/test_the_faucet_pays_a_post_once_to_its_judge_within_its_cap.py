"""THE FAUCET PAYS A POST ONCE, TO ITS OPERATOR'S CALL, WITHIN ITS CAP (issue #218; operator 2026-12-07: "replace it with faucet,
one point of management", "upgrade contract in place"). execnode/games/faucet.py post_reward / post_paid.

Offline ExecState with the real assembled contract, upgraded IN PLACE from the code live before (fund / reward / defund):

  1. the upgrade lands post_reward and post_paid, and keeps the balance and every slot;
  2. only the operator may pay (the judge signs with the operator key — operator 2026-12-07: "judge doesnt have to be a
     separate contract address"); anyone else may not, the once-admitted separate judge address included;
  3. a payout key pays AT MOST ONCE — a repeat reverts and moves nothing — and post_paid says 1 for it, 0 before;
  4. zero and more than POST_MAX are refused; an underfunded payout reverts and leaves its key unpaid (retryable);
  5. it spends the operator's own donations first, exactly as reward does (defund's allowance shrinks with it);
  6. a game prize (reward) still pays as before, and its markers never collide with a post's.

Run: python3 tests/test_the_faucet_pays_a_post_once_to_its_judge_within_its_cap.py
"""
import os, sys, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-faucetposts-")
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import json
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from execnode.state import ExecState                     # noqa: E402
from execnode.games import faucet as F                    # noqa: E402
from execnode import zkvmasm                              # noqa: E402

fails = 0


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  [{detail}]"))
    fails += 0 if ok else 1


N = 10 ** 10
OP, STR = F.OPERATOR, "aa" * 25
OLD_JUDGE = "ee5195413e1356557ee2590222cce68cfa08b2fcc0e690cfc1"   # admitted by the first upgrade, removed by the second
ALICE, BOB = "b1" * 25, "c2" * 25
st = ExecState(os.path.join(os.environ["HOME"], "s.json")); st.cursor = 100
st.bridge[OP] = 10 ** 14; st.bridge[STR] = 10 ** 13; st.bridge[OLD_JUDGE] = 10 ** 10
# the code live before this upgrade: fund / reward / defund
before = zkvmasm.assemble_contract({"fund": F.FUND, "reward": F.REWARD, "defund": F.DEFUND})
st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": before, "abi": {k: v for k, v in F.ABI.items() if k in ("fund", "reward", "defund", "_view")},
               "nonce": "n", "at": "faucet"}, OP, "d")
slot = lambda k: int((st.contracts["faucet"]["storage"].get("slots") or {}).get(str(k), 0))
tag = [0]


def call(who, method, args, value=None):
    tag[0] += 1
    p = {"op": "call", "contract": "faucet", "method": method, "args": args}
    if value:
        p["value"] = value
    st.apply_blob(p, who, f"{method}-{tag[0]}")


def snapshot():
    return json.dumps({"s": st.contracts["faucet"]["storage"], "b": st.bridge}, sort_keys=True, default=str)


def refused(who, method, args):
    b = snapshot()
    try:
        call(who, method, args)
    except Exception:
        pass
    return b == snapshot()


def paid(key):
    return int(st.view("faucet", "post_paid", [key]) or 0)


call(OP, "fund", [], 300 * N)                                  # the operator's own donation: DONATED 300
st.credit_deposit("faucet", 200 * N)                           # public money (a treasury payout / a stranger): not DONATED
bal0, slots0 = st.bridge["faucet"], dict(st.contracts["faucet"]["storage"].get("slots") or {})

# ---- 1. the upgrade in place --------------------------------------------------------------------------------------
st.apply_blob({"op": "upgrade", "contract": "faucet", "code": F.build(), "abi": F.ABI}, OP, "u")
check("1. the upgrade in place lands post_reward and post_paid", {"post_reward", "post_paid"} <= set(st.contracts["faucet"]["code"]))
check("1. ...and keeps the balance and every slot", st.bridge["faucet"] == bal0 == 500 * N
      and dict(st.contracts["faucet"]["storage"].get("slots") or {}) == slots0 and slot(7) == 300 * N)

# ---- 2. who may pay -------------------------------------------------------------------------------------------------
check("2. a stranger cannot pay a post", refused(STR, "post_reward", [1, ALICE, N]))
check("2. ...nor the separate judge address the first upgrade admitted (no dormant key can pay out)", refused(OLD_JUDGE, "post_reward", [1, ALICE, N]))
a0 = st.bridge.get(ALICE, 0)
call(OP, "post_reward", [1, ALICE, 2 * N])
check("2. the operator pays a post from the faucet", st.bridge.get(ALICE, 0) - a0 == 2 * N and st.bridge["faucet"] == 498 * N)
call(OP, "post_reward", [2, BOB, N])
check("2. ...and another", st.bridge.get(BOB, 0) == N)

# ---- 3. once per key ---------------------------------------------------------------------------------------------------
check("3. post_paid: 1 for a paid key, 0 for one never paid", paid(1) == 1 and paid(2) == 1 and paid(3) == 0, (paid(1), paid(3)))
check("3. a payout key pays at most once (a repeat reverts and moves nothing)", refused(OP, "post_reward", [1, ALICE, 2 * N]))
check("3. ...to whomever it is repeated", refused(OP, "post_reward", [1, BOB, N]))

# ---- 4. bounds ------------------------------------------------------------------------------------------------------------
check("4. zero is refused", refused(OP, "post_reward", [3, ALICE, 0]))
check("4. more than POST_MAX (100 NADO) a call is refused", refused(OP, "post_reward", [3, ALICE, F.POST_MAX + 1]))
check("4. exactly POST_MAX pays", (call(OP, "post_reward", [4, ALICE, F.POST_MAX]) or True) and paid(4) == 1)
big = st.bridge["faucet"]
st.bridge["faucet"] = 5 * N                                    # nearly empty
r = refused(OP, "post_reward", [6, ALICE, 10 * N])
check("4. an underfunded payout reverts and leaves its key unpaid, so it can be retried once funded", r and paid(6) == 0)
st.bridge["faucet"] = big

# ---- 5. the operator's own money first ---------------------------------------------------------------------------------
check("5. post payouts spend the operator's own donations first (DONATED 300 -> 300 - 2 - 1 - 100 = 197)", slot(7) == 197 * N, slot(7) / N)
check("5. ...so defund can never take back more than the operator's unspent share", refused(OP, "defund", [198 * N]))

# ---- 6. game prizes unchanged, markers apart ------------------------------------------------------------------------------
b0 = st.bridge.get(BOB, 0)
call(OP, "reward", [1, 2, 0, BOB, N])                         # game 1, day 2, rank 0
check("6. a game prize (reward) pays as before", st.bridge.get(BOB, 0) - b0 == N)
check("6. ...its marker H(1, 2, 0) is not a post's: post key 1 and 2 stay as they were, no new post key reads paid",
      paid(1) == 1 and paid(2) == 1 and paid(7) == 0)
check("6. a stranger cannot pay a game prize", refused(STR, "reward", [1, 3, 0, ALICE, N]))

print(f"\n{'ALL PASS — the faucet pays a post once, on its operator call, within its cap' if not fails else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)
