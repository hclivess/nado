"""Airdrops pay each listed recipient once and return the rest (execnode/games/airdrop.py, execnode/airdrop_index.py,
static/airdrop-tree.js) — #224, the operator: a claimable campaign, recipients claim in the wallet, unclaimed funds return
after a deadline. Through the real ExecState and a real history store in a throwaway HOME:
  1. a listed recipient claims exactly their amount, once; a wrong amount, someone else's proof, a second claim, a claim
     after the deadline or before a campaign exists are refused; the campaign never pays more than it holds;
  2. the deadline window is bounded (a day to a year); the deposit is NADO or one token, paid out in the same;
  3. after the deadline ANYONE can return what is left — to the creator, once; deposit = claims + returned, exactly;
  4. odd trees and a one-recipient tree prove (unpaired nodes rise, zeros pad DEPTH);
  5. the wallet's tree (static/airdrop-tree.js) is the contract's: same leaves, root and proofs as the Python;
  6. the index reads the list from the create call, gives a recipient its proof (which the contract accepts), marks it
     claimed after, offers nothing from a list whose tree does not match the root, survives a history GAP (a campaign's
     list never changes) but is trimmed by a rewind; one call-sink half failing never stops the other;
  7. the exec node attaches both indexes on the one call_sink slot and serves GET /exec/airdrops.
Run: python3 tests/test_airdrops_pay_each_listed_recipient_once_and_return_the_rest.py
"""
import _harness
HOME = _harness.isolate("nado-test-airdrop-")
import json, os, subprocess, tempfile

from execnode.state import ExecState
from execnode.games import airdrop as A
from execnode import airdrop_index as AI
from execnode.asset_history import AssetHistoryStore

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_r = _harness.Report(); check = _r.check
W = lambda c: "ndo" + c * 45                                 # noqa: E731
CR, R = W("Z"), [W(c) for c in "ABCDEFG"]
DAY, T0 = 86_400, 2_000_000


def fresh():
    st = ExecState(os.path.join(tempfile.mkdtemp(prefix="nado_ad_", dir=HOME), "s.json"))
    st.cursor, st.block_ts = 100, T0
    code = A.build()
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": A.ABI, "nonce": "n"}, CR, "d")
    st.credit_deposit(CR, 10 ** 15)
    return st, st.contract_id(CR, code, "n")


def call(st, cid, who, method, args, **kw):
    return str(st.apply_blob(dict({"op": "call", "contract": cid, "method": method, "args": args}, **kw), who, f"t{method}{who[3]}"))


ok = lambda r: "-> ok" in r                                    # noqa: E731
rows = [(R[0], 100), (R[1], 250), (R[2], 50), (R[3], 7), (R[4], 3)]          # five: an odd tree
L = AI.tree(9, rows); root = L[-1][0]
P = lambda i: [AI.proof(L, i)[k] for k in range(A.DEPTH)]                   # noqa: E731

# ---- 1-3 NADO campaign ---------------------------------------------------------------------------------------------
st, cid = fresh()
check("a claim before the campaign exists is refused", not ok(call(st, cid, R[1], "claim", [9, 250] + P(1))))
check("a deadline under a day is refused", not ok(call(st, cid, CR, "create", [9, root, T0 + DAY - 1, "x"], value=410)))
check("a deadline over a year is refused", not ok(call(st, cid, CR, "create", [9, root, T0 + 367 * DAY, "x"], value=410)))
lst = ",".join(f"{a}:{n}" for a, n in rows)
check("a campaign is created with its deposit", ok(call(st, cid, CR, "create", [9, root, T0 + 30 * DAY, lst], value=410)))
check("...once per id", not ok(call(st, cid, CR, "create", [9, root, T0 + 30 * DAY, lst], value=410)))
b0 = st.bridge.get(R[1], 0)
check("a listed recipient claims their amount", ok(call(st, cid, R[1], "claim", [9, 250] + P(1))) and st.bridge.get(R[1], 0) - b0 == 250)
check("...once", not ok(call(st, cid, R[1], "claim", [9, 250] + P(1))))
check("a wrong amount is refused", not ok(call(st, cid, R[0], "claim", [9, 101] + P(0))))
check("someone else's proof is refused", not ok(call(st, cid, R[5], "claim", [9, 100] + P(0))))
check("the odd leaf (rising unpaired) claims", ok(call(st, cid, R[4], "claim", [9, 3] + P(4))))
check("a claim with value attached is refused (claims cost nothing but the fee)", not ok(call(st, cid, R[0], "claim", [9, 100] + P(0), value=5)))
check("sweep before the deadline is refused", not ok(call(st, cid, R[6], "sweep", [9])))
st.block_ts = T0 + 30 * DAY
check("a claim at the deadline is refused", not ok(call(st, cid, R[0], "claim", [9, 100] + P(0))))
c0 = st.bridge.get(CR, 0)
check("after the deadline a stranger returns the rest — to the creator", ok(call(st, cid, R[6], "sweep", [9])) and st.bridge.get(CR, 0) - c0 == 410 - 253)
check("...once", not ok(call(st, cid, R[6], "sweep", [9])))
slots = st.contracts[cid]["storage"]["slots"]
check("scratch cells are 0 between calls", all(int(slots.get(str(k), 0)) == 0 for k in (A.SCR_H, A.SCR_LO, A.SCR_HI)))

# a campaign never pays more than it holds: a list summing past the deposit
st, cid = fresh()
big = [(R[0], 300), (R[1], 300)]; LB = AI.tree(3, big)
call(st, cid, CR, "create", [3, LB[-1][0], T0 + 2 * DAY, "x"], value=400)
check("the first claims", ok(call(st, cid, R[0], "claim", [3, 300] + AI.proof(LB, 0))))
check("a claim past what the campaign holds is refused", not ok(call(st, cid, R[1], "claim", [3, 300] + AI.proof(LB, 1))))

# a one-recipient tree: the root is the leaf, the proof all zeros
st, cid = fresh()
L1 = AI.tree(4, [(R[2], 77)])
call(st, cid, CR, "create", [4, L1[-1][0], T0 + 2 * DAY, "x"], value=77)
check("a one-recipient tree claims with an all-zero proof", ok(call(st, cid, R[2], "claim", [4, 77] + [0] * A.DEPTH)))

# a token campaign pays in the token
st, cid = fresh()
st.apply_blob({"op": "asset_create", "seed": 5, "name": "Drop", "sym": "DRP", "dec": 0, "supply": 1000, "mintable": False, "uri": ""}, CR, "ac")
aid = next(a for a in st.assets if st.asset_balance(a, CR) == 1000)
LT = AI.tree(5, [(R[0], 60), (R[1], 40)])
check("a token campaign is created with the token as its deposit", ok(call(st, cid, CR, "create", [5, LT[-1][0], T0 + 2 * DAY, "x"], value=100, asset=int(aid))))
check("...and a claim pays the token", ok(call(st, cid, R[0], "claim", [5, 60] + AI.proof(LT, 0))) and st.asset_balance(aid, R[0]) == 60)
st.block_ts = T0 + 2 * DAY
check("...and the rest returns in the token", ok(call(st, cid, R[6], "sweep", [5])) and st.asset_balance(aid, CR) == 1000 - 60)

# ---- 5: the wallet's tree is the contract's ---------------------------------------------------------------------------
js = os.path.join(tempfile.mkdtemp(prefix="nado_adjs_", dir=HOME), "t.mjs")
open(js, "w").write(f'import * as T from {json.dumps("file://" + os.path.join(ROOT, "static/airdrop-tree.js"))};\n'
                    f'const rows = {json.dumps([[a, n] for a, n in rows])}; const L = T.tree(9, rows);\n'
                    'console.log(JSON.stringify({ root: L.at(-1)[0].toString(), p: [0,1,2,3,4].map((i) => T.proof(L, i).map(String)),'
                    ' text: T.listText(rows), hash: T.listHash(T.listText(rows)).toString() }));\n')
out = subprocess.run(["node", js], capture_output=True, text=True, timeout=60)
try:
    j = json.loads(out.stdout)
except Exception:
    j = {}
check("the wallet's root is the contract's", j.get("root") == str(root), (j.get("root"), str(root), out.stderr[:300]))
check("...and so is every proof", j.get("p") == [[str(x) for x in AI.proof(L, i)] for i in range(5)])
check("...and the list text the index reads back, and its hash", j.get("text") == lst and AI.parse_list(j.get("text") or "") == rows
      and j.get("hash") == str(AI.list_hash(lst)))

# ---- 6: the index ---------------------------------------------------------------------------------------------------
store = AssetHistoryStore(os.path.join(tempfile.mkdtemp(prefix="nado_adh_", dir=HOME), "h.sqlite"))
st, cid = fresh()
st.asset_sink = store.sink("default")
st.call_sink = AI.TeeCallSink([type("Boom", (), {"before": lambda s, a, b: 1 / 0, "after": lambda *a: 1 / 0})(),
                               AI.AirdropCallSink(store, "default", [cid])])
st.cursor = 199
st.apply_blob({"op": "call", "contract": cid, "method": "create", "args": [9, root, T0 + 30 * DAY, AI.list_hash(lst)], "value": 410, "list": lst}, CR, "cr9")
bad = [(R[0], 1)]
bad_lst = "ndo" + "Q" * 45 + ":5"
st.apply_blob({"op": "call", "contract": cid, "method": "create", "args": [8, root, T0 + 30 * DAY, AI.list_hash(bad_lst)], "value": 5, "list": bad_lst}, CR, "cr8")
st.apply_blob({"op": "call", "contract": cid, "method": "create", "args": [7, root, T0 + 30 * DAY, 12345], "value": 5, "list": lst}, CR, "cr7")
store.flush_block(st.applying_height(), ["default"])
cache = {}
got = store.airdrops_for("default", st, R[1], T0, cache)
check("the index tells a listed address its campaign and amount (a failing sibling sink stops nothing)",
      len(got) == 1 and got[0]["amount"] == "250" and got[0]["open"] and not got[0]["claimed"], got)
prf = [int(x) for x in got[0]["proof"]] if got else []
check("...with a proof the contract accepts", ok(call(st, cid, R[1], "claim", [9, 250] + prf)))
got2 = store.airdrops_for("default", st, R[1], T0, cache)
check("...and marks it claimed after", got2 and got2[0]["claimed"] and not got2[0]["open"], got2)
check("a list whose tree does not match the root is offered to nobody", store.airdrops_for("default", st, "ndo" + "Q" * 45, T0, cache) == [])
mine = store.airdrops_by("default", st, CR)
check("the creator sees their campaigns; a list whose tree or hash does not match is flagged",
      sorted((c["campaign"], c["mismatch"]) for c in mine) == [(7, True), (8, True), (9, False)], mine)
check("the list never enters exec state (not a call arg: nothing of it in the digest registry)", not any(":" in str(v) and len(str(v)) > 200 for v in st.zk_addrs.values()))
h = st.applying_height()
store.flush_block(h + 5, ["default"])                       # a GAP in the history
check("a history gap keeps the campaigns (their lists never change)", len(store.airdrops_for("default", st, R[0], T0, cache)) == 1)
store.trim("default", h - 1)                                # a rewind below the create
check("a rewind below a campaign's block removes it", store.airdrops_for("default", st, R[0], T0, cache) == [])

# ---- 7: wiring ------------------------------------------------------------------------------------------------------
ex = open(os.path.join(ROOT, "execnode", "execnode.py")).read()
check("the exec node attaches both indexes on the one call_sink slot", "TeeCallSink([DexCallSink(store, ns, _DEX_CIDS), AirdropCallSink(store, ns, _AIRDROP_CIDS)])" in ex)
check("...and serves GET /exec/airdrops", 'web.get("/exec/airdrops", h_airdrops)' in ex)
check("the airdrop index follows the wallet's own AIRDROP_CID", AI.wallet_cids.__doc__ and "AIRDROP_CID" in AI.wallet_cids.__doc__)
check("campaigns carry across a reroll as they are", A.CARRY_STORAGE is True and A.carry_in_flight({}) == [])
print("ALL PASS" if not _r.fails else f"{_r.fails} FAILURES")
raise SystemExit(1 if _r.fails else 0)
