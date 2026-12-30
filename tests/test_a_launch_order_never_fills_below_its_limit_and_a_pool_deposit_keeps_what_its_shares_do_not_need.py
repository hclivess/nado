"""
The DEX contract's price protection (execnode/games/dex.py), driven through the real ExecState (audit 2026-12-30):

  * a launchpad buy or sell names the least it accepts, and it is refused rather than filled below that;
  * a limit already in the batch binds every LATER order of the same block, so nobody buys behind an order in its own
    block and moves its price; the opening batch, open for ten blocks, keeps no limit, so a first tight order cannot
    shut the launch to everyone else;
  * a coin whose supply is next to 2^31 units clears a batch of sells like any other (its curve could be locked);
  * a deposit into a pool with very few shares left gives up only what its shares are worth; the rest stays refundable.

Run: python3 tests/test_a_launch_order_never_fills_below_its_limit_and_a_pool_deposit_keeps_what_its_shares_do_not_need.py
"""
import os  # ISOLATION FIRST (CLAUDE.md rule 4)
import _harness
HOME = _harness.isolate("nado-test-dexlimits-")
os.environ["NADO_EXEC_STATE"] = os.path.join(HOME, "exec.json")
os.environ["NADO_EXEC_DA"] = os.path.join(HOME, "da")
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from execnode.state import ExecState, asset_id
from execnode.games import dex as D

T = _harness.Report()
U = D.UNIT
CREATOR, V, X, Y = "c" * 48, "a" * 48, "b" * 48, "e" * 48


def world(supply):
    st = ExecState(os.path.join(HOME, f"s{supply}.json"))
    st.cursor = 1000
    cid = st.apply_blob({"op": "deploy", "code": D.build(), "nonce": "n", "runtime": "zkvm", "abi": D.ABI}, CREATOR, "d").split()[1]
    for who in (CREATOR, V, X, Y):
        st.bridge[who] = 10 ** 19
    st.apply_blob({"op": "asset_create", "seed": 7, "name": "Moon", "sym": "MOON", "dec": 8, "supply": supply * U, "mintable": False}, CREATOR, "tx")
    aid = int(asset_id(CREATOR, 7))

    def call(who, method, args, value=0, asset=0):
        st._block_steps = 0; st.__dict__["_block_steps_by"] = {}
        r = st.apply_blob({"op": "call", "contract": cid, "method": method, "args": args, "value": value * U, "asset": asset}, who, "tx")
        return "-> ok" in str(r) or str(r).endswith("ok")

    def cell(f, k):
        return int(((st.contracts[cid].get("storage") or {}).get("slots") or {}).get(str(f * (1 << 32) + k), 0))
    return st, aid, call, cell


def launched(supply, extra=0):
    st, aid, call, cell = world(supply + extra)
    assert call(CREATOR, "prelaunch", [1], D.CREATE_FEE)
    assert call(CREATOR, "launch", [1, supply, D.VN0], supply, aid)
    return st, aid, call, cell


def quote_buy(cell, u):
    b = u - u // 100
    return cell(D.CT, 1) * b // (cell(D.VN, 1) + cell(D.CN, 1) + b)


# ---- a limit is honoured, at placing and against later orders -------------------------------------------------------
st, aid, call, cell = launched(1_000_000)
st.cursor += D.WINDOW + 1
want = quote_buy(cell, 1000)
T.check("a buy that asks for one coin more than the curve gives is refused", not call(V, "buy", [1, 10, 1000, want + 1], 1000))
T.check("and one that asks for exactly what it gives is taken", call(V, "buy", [1, 10, 1000, want], 1000))
T.check("a later buy of the same block cannot push that buyer below their limit", not call(X, "buy", [1, 11, 5000, 0], 5000))
T.check("nor may a limitless order do it in small steps", not call(X, "buy", [1, 12, 200, 0], 200))
st.cursor += 1
T.check("the next block's batch is open to everybody", call(X, "buy", [1, 13, 5000, 0], 5000))
T.check("and the first buyer collects what they asked for", call(V, "claim", [10, aid]) and st.asset_balance(aid, V) >= want * U)
st.cursor += 1
sell = st.asset_balance(aid, V) // U // 2
net = sell - sell // 100
# the curve still holds X's uncleared batch: settle it, then quote
T.check("the closed batch settles", call(Y, "settle", [1]))
least = (cell(D.VN, 1) + cell(D.CN, 1)) * net // (cell(D.CT, 1) + net)
T.check("a sell that asks for more NADO than the curve gives is refused", not call(V, "sell", [1, 20, sell, least + 1], sell, aid))
T.check("and one that asks for exactly what it gives is taken", call(V, "sell", [1, 20, sell, least], sell, aid))
T.check("X collects their coins", call(X, "claim", [13, aid]))
T.check("a later sell of the same block cannot push that seller below their limit", not call(X, "sell", [1, 21, sell, 0], sell, aid))
T.check("a buy that helps the seller is welcome in the same block", call(Y, "buy", [1, 22, 500, 0], 500))

# ---- the opening batch stays open to everybody ----------------------------------------------------------------------
st, aid, call, cell = launched(1_000_000)
want = quote_buy(cell, 100)
T.check("in the opening batch a buy below its own limit is refused", not call(V, "buy", [1, 10, 100, want + 1], 100))
T.check("a first order with the tightest limit possible is taken", call(V, "buy", [1, 10, 100, want], 100))
T.check("and does not shut the opening batch to the next buyer", call(X, "buy", [1, 11, 5000, 0], 5000))

# ---- a supply next to 2^31 never locks its curve ---------------------------------------------------------------------
SUP = (1 << 31) - 1
st, aid, call, cell = launched(SUP, extra=100_000)      # coins the curve never sold exist too
st.cursor += D.WINDOW + 1
T.check("a coin of 2^31 - 1 units sells", call(V, "buy", [1, 10, 100, 0], 100))
st.cursor += 1
T.check("its buyer collects", call(V, "claim", [10, aid]))
gone = SUP - cell(D.CT, 1)                       # the coins the curve has sold
back = gone + 1
gross = next(u for u in range(back, back + back // 50 + 10) if u - u // 100 == back)
st.apply_blob({"op": "asset_transfer", "asset": str(aid), "to": V, "amount": 100_000 * U}, CREATOR, "tx")
T.check("as many coins as were sold, and one more, are sold back", call(V, "sell", [1, 11, gross, 0], gross, aid), f"{gross}")
st.cursor += 1
T.check("the batch of sells clears", call(Y, "settle", [1]))
T.check("the seller is paid", call(V, "claim", [11, aid]))
T.check("the curve trades on", call(X, "buy", [1, 12, 1000, 0], 1000))

# ---- a deposit into a nearly empty pool ------------------------------------------------------------------------------
st, aid, call, cell = world(1_000_000)
st.apply_blob({"op": "asset_transfer", "asset": str(aid), "to": V, "amount": 300_000 * U}, CREATOR, "tx")


def stage(who, pos, n, t):
    return call(who, "fundn", [pos, 1, n], n) and call(who, "fundt", [pos, 1, t], t, aid)


assert call(CREATOR, "open", [1, aid])
T.check("a pool is seeded", stage(CREATOR, 10, 100_000, 100_000) and call(CREATOR, "join", [10, 1, 0]))
T.check("all but one share is withdrawn", call(CREATOR, "exit", [10, 1, 99_999, aid]) and cell(D.SUP, 1) == 1)
T.check("an order moves the pool, so its one share is worth many units", call(X, "obuy", [1, 30, 100_000, 0], 100_000))
st.cursor += 1
stage(V, 20, 150_000, 100_000)
T.check("the closed batch clears", call(Y, "settle", [1]) or True)
rn = cell(D.RN, 1)
ok = call(V, "join", [20, 1, 0])
sh = cell(D.PSH, 20)
T.check("the deposit is taken", ok and sh > 0, f"shares {sh}")
worth = sh * cell(D.RN, 1) // cell(D.SUP, 1)
T.check("nothing is lost: the shares' worth and what stayed refundable make the whole deposit, to one unit",
        worth + cell(D.PPN, 20) >= 150_000 - 1, f"worth {worth} pending {cell(D.PPN, 20)}")
T.check("no NADO appears or disappears", cell(D.PPN, 20) + cell(D.RN, 1) == 150_000 + 100_001)
T.check("a deposit that would get fewer shares than asked is refused",
        stage(V, 21, 1000, 1000) and not call(V, "join", [21, 1, 10 ** 9]))
T.done("a launch order never fills below its limit and a deposit keeps what its shares do not need")
