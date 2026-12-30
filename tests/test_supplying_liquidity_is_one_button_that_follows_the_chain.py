"""Supplying liquidity on the DEX is one form with one button, and the button is always the step the CHAIN still needs
(static/dex.js lqPlan / readLq; #258, 2026-12-23).

A transaction carries one currency, so supplying is a NADO deposit, a token deposit and a join. The page showed three
numbered buttons and never said which had landed. Here the page's own lqPlan, run in node, drives the REAL contract through
the exec node's /exec/amm/position reader (amm_api.position), re-reading the chain before every step as the page does:
  - an empty pool: the three steps in order, the person's two amounts set the price; below the contract's minimum no step
    is offered (the contract would keep the deposits and refuse the join);
  - a pool with a price and awkward reserves: whatever token amount was typed, the deposit is exactly what join() accepts;
  - a deposit already on the chain is never asked for again, and a price that moved in between asks for the difference only;
  - the owner digest the page compares is the contract's, so a second wallet in one browser gets its own position.

Run: python3 tests/test_supplying_liquidity_is_one_button_that_follows_the_chain.py
"""
import _harness
HOME = _harness.isolate("nado-test-lq-")
import json, os, re, subprocess, tempfile, time
from execnode.state import ExecState, asset_id
from execnode.games import dex as D
from execnode import amm_api
from execnode.runtimes import zkvm_addr_digest

T = _harness.Report()
JS = open(os.path.join(_harness.ROOT, "static", "dex.js"), encoding="utf8").read()
HTML = open(os.path.join(_harness.ROOT, "static", "dex.html"), encoding="utf8").read()
ISS, A, B, C = "ndoISS", "ndoFIRST", "ndoSECOND", "ndoTHIRD"
U = D.UNIT


def cut(a, b):
    i = JS.index(a)
    return JS[i:JS.index(b, i)]


def node(src):
    p = subprocess.run(["node", "--input-type=module", "-e", src], capture_output=True, text=True, timeout=120)
    if p.returncode:
        raise RuntimeError(p.stderr[-600:])
    return json.loads(p.stdout)


PLAN = re.search(r"const LQ_MIN = \d+n;", JS).group(0) + cut("function lqPlan(", "let lqPos")


def plan(pool, pos, n, t):
    b = lambda d: "{" + ",".join(f"{k}:{v}n" for k, v in d.items()) + "}"
    return node(PLAN + f"const r = lqPlan({b(pool)}, {b(pos)}, {n}n, {t}n);"
                "console.log(JSON.stringify({step: r.step, units: Number(r.units), sh: Number(r.sh)}));")


st = ExecState(os.path.join(tempfile.mkdtemp(dir=HOME), "s.json"))
st.cursor, st.block_ts = 100, int(time.time())
for w in (ISS, A, B, C):
    st.bridge[w] = 10 ** 15
st.apply_blob({"op": "asset_create", "seed": 1, "name": "Pair", "sym": "PAIR", "dec": 0, "supply": 10 ** 15, "mintable": False}, ISS, "a1")
AID = asset_id(ISS, 1)
for w in (A, B, C):
    st.abal.setdefault(str(AID), {})[w] = 10 ** 14
code = D.build()
CID = st.apply_blob({"op": "deploy", "code": code, "nonce": "x", "runtime": "zkvm", "abi": D.ABI}, "deployer", "d").split()[1]
_n = [0]


def call(who, m, args, value=0, asset=0):
    _n[0] += 1
    st.cursor += 2; st.block_ts += 12
    return st.apply_blob({"op": "call", "contract": CID, "method": m, "args": args, "value": value, "asset": asset}, who, f"t{_n[0]}")


def pool():
    v = st.decode_view(st.contracts[CID])
    f = lambda k: int((v.get(k) or {}).get("1") or 0)
    return {"rn": f("rn"), "rt": f("rt"), "sup": f("sup")}


def position(pid):
    r = amm_api.position(st.contracts[CID], st.decode_view(st.contracts[CID]), pid) or {}
    return {"pn": r.get("pending_nado_units", 0), "pt": r.get("pending_coin_units", 0), "sh": r.get("shares", 0)}


def press(who, pid, n, t):
    """one press of the page's button: read the chain, take the step it names; returns the step"""
    s = plan(pool(), position(pid), n, t)
    if s["step"] == "n":
        call(who, "fundn", [pid, 1, s["units"]], s["units"] * U)
    elif s["step"] == "t":
        call(who, "fundt", [pid, 1, s["units"]], s["units"] * U, AID)
    elif s["step"] == "join":
        call(who, "join", [pid, 1, s["sh"]])
    return s


call(ISS, "open", [1, AID])
T.check("the page's minimum is the contract's", f"const LQ_MIN = {D.MIN_SEED}n;" in JS)
T.check("nothing typed, nothing offered", plan(pool(), position(11), 0, 0)["step"] == "")
T.check("an empty pool below the contract's minimum offers no step", plan(pool(), position(11), D.MIN_SEED - 1, 5000)["step"] == "small"
        and plan(pool(), position(11), 5000, D.MIN_SEED - 1)["step"] == "small")

steps = [press(A, 11, 7919, 104729)["step"] for _ in range(3)]
T.check("an empty pool: NADO, token, join", steps == ["n", "t", "join"], steps)
T.check("and the two amounts are the pool", pool()["rn"] == 7919 and pool()["rt"] == 104729 and position(11)["sh"] > 0, (pool(), position(11)))

# awkward reserves, and a token amount that is nonsense: the plan asks for what join() takes
for i, n in enumerate((3, 101, 4999)):
    pid, before = 20 + i, pool()
    got = [press(B, pid, n, 999_999_999) for _ in range(3)]
    p = position(pid)
    T.check(f"a pool with a price, {n} units: three steps and the shares promised", [g["step"] for g in got] == ["n", "t", "join"]
            and p["sh"] == got[2]["sh"] and p["pt"] == 0 and pool()["rn"] > before["rn"], (got, p))

s = press(C, 30, 500, 0); s2 = plan(pool(), position(30), 500, 0)
T.check("a deposit on the chain is not asked for again", s["step"] == "n" and s2["step"] == "t", (s, s2))
T.check("even with the form empty after a reload", plan(pool(), position(30), 0, 0)["step"] == "t")
press(C, 30, 500, 0)
moved = dict(pool()); moved["rt"] = moved["rt"] * 11 // 10
d = plan(moved, position(30), 500, 0)
T.check("a price that moved asks for the difference only", d["step"] == "t" and 0 < d["units"] < s2["units"], (d, s2))
T.check("and the join lands", press(C, 30, 500, 0)["step"] == "join" and position(30)["sh"] > 0)

# the page's owner digest is the contract's
mod = "file://" + os.path.join(_harness.ROOT, "static", "blake2s.js")
dig = node(f'import {{ blake2s, personOf, bytesWord }} from "{mod}";\n' + re.search(r"const LP_PERSON = .*", JS).group(0) + "\n"
           + re.search(r"const vmDigest = .*", JS).group(0) + f'\nconsole.log(JSON.stringify(String(vmDigest("{C}"))));')
own = amm_api.position(st.contracts[CID], st.decode_view(st.contracts[CID]), 30)["owner_digest"]
T.check("the owner the page compares is the owner the contract stores", dig == own == str(zkvm_addr_digest(C)), (dig, own))

card = HTML[HTML.index('id="liqCard"'):HTML.index("<!-- OPEN A POOL -->")]
T.check("one primary button, no numbered steps, no share count to type", card.count('class="primary"') == 1 and 'id="btnLq"' in card
        and not re.search(r"btnFundN|btnFundT|btnJoin|exitSh", card + JS))
T.check("amounts typed but below one unit name the minimum", 'typed("addN") && (live || typed("addT")) ? "small"' in JS)
T.check("a failed read is never taken for an empty position", 'j.error === "no such position"' in cut("async function readLq(", "const lqMine"))
T.done("ALL PASS — supplying liquidity follows the chain, one step at a time")
