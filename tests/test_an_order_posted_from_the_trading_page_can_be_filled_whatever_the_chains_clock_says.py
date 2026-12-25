"""An order the trading page posts is one the contract accepts AND a counterparty can take, by both clocks.

A cross-chain order carries a deadline on the other chain. The contract judges it by the chain's clock, which counts
blocks and was 82 h ahead of real time on 2026-12-25; the counterparty's page and the other chain judge it by real time.
static/dex.js placed it by the chain's clock alone, so its own take button refused every sell order posted there.

The page's functions are lifted VERBATIM from dex.js and run under Node; what they return goes to the real contract:
posted a few blocks later, filled at once and again near the end of the time the order is meant to stay open.
Run: python3 tests/test_an_order_posted_from_the_trading_page_can_be_filled_whatever_the_chains_clock_says.py
"""
import _harness
HOME = _harness.isolate("nado-test-otc-window-")
import hashlib
import json
import os
import subprocess

from execnode.games import otc as O
from execnode.state import ExecState

T = _harness.Report()
src = open(os.path.join(_harness.ROOT, "static", "dex.js"), encoding="utf-8").read()
a = src.index("const OTC_FOREIGN_MIN =")
page = src[a:src.index("const otcLeft = (od) =>", a)]
WALL, CUR = 1798196400, 831861


def js(expr):
    out = subprocess.run(["node", "-e", f"const OTC_ASK={O.ASK};{page};console.log(JSON.stringify({expr}))"],
                         capture_output=True, text=True, timeout=60)
    if out.returncode:
        raise RuntimeError(out.stderr[-400:])
    return json.loads(out.stdout)


def world(lead):
    """The contract on a chain whose clock is `lead` seconds ahead of real time."""
    st = ExecState(os.path.join(_harness.own_tmp("nado-otcw-"), "s.json"))
    st.cursor, st.block_ts = CUR, WALL + lead
    for w in ("ndoM", "ndoT"):
        st.bridge[w] = 10 ** 15
    code = O.build()
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": O.ABI, "nonce": "n"}, "ndoM", "d")
    cid, n = st.contract_id("ndoM", code, "n"), [0]

    def call(who, method, args, value=None):
        n[0] += 1
        p = {"op": "call", "contract": cid, "method": method, "args": args}
        if value:
            p["value"] = value
        st.apply_blob(p, who, f"c{n[0]}")
    st.call = call
    st.at = lambda f, o: int((st.contracts[cid]["storage"].get("slots") or {}).get(str(f * (1 << 32) + o), 0))
    return st


def post(st, kind, w, o=9):
    s = hashlib.sha256(b"s").hexdigest()
    st.call("ndoM", "post", [o, kind, 10 ** 12, "eth", "0.001", "0x1", hashlib.sha256(bytes.fromhex(s)).hexdigest(),
                             *O.vm_hashlock_parts(s), w["expn"], w["expf"]])
    return st.at(O.MK, o) == 1


def fill(st, kind, o=9):
    st.call("ndoT", "fill", [o, "0x2", "eth:tx:0"], max(10 ** 12 * O.TAKER_BOND_BPS // 10000, O.TAKER_BOND_MIN) if kind == O.BID else None)
    return st.at(O.ST, o) != O.OPEN


HOURS = (-2, 0, 82, 300)
for kind, name in ((O.ASK, "sell"), (O.BID, "buy")):
    for lead_h in HOURS:
        for blocks in (900, 9000, 14400):
            tag = f"{name} order, {blocks} blocks, chain clock {lead_h:+d} h"
            lead = lead_h * 3600
            w = js(f"otcWindow({kind},{blocks},{CUR},{WALL + lead},{WALL})")
            # it lands 60 blocks later; a block is ~6.1 s of real time and 6.5 s of the chain's
            for later in (60, 60 + int((max(3600, blocks * 1.5) / 6.1) * 0.9) if kind == O.ASK else int(blocks * 0.9)):
                st = world(lead)
                st.cursor, st.block_ts = CUR + 60, WALL + lead + 390
                T.check(f"{tag}: the contract takes it", post(st, kind, w), str(w))
                st.cursor = CUR + later; st.block_ts = WALL + lead + int(later * 6.5)
                left, real = w["expn"] - st.cursor, WALL + int(later * 6.1)
                T.check(f"{tag}: {later} blocks later the taker's page allows it",
                        js(f"otcTimely({str(kind == O.ASK).lower()},{w['expf']},{left},{real})") is True, f"{w} left {left}")
                T.check(f"{tag}: {later} blocks later the contract fills it", fill(st, kind), str(w))
            T.check(f"{tag}: the other chain accepts the deadline", w["expf"] - WALL <= 29 * 86400)
            T.check(f"{tag}: never shorter than asked", w["expn"] - CUR >= blocks)

old = {"expn": CUR + 9000, "expf": WALL + 82 * 3600 + (3600 + 54000 - 7200) // 2}
T.check("the old rule's sell order passed the contract and was refused by the taker's page",
        post(world(82 * 3600), O.ASK, old) and js(f"otcTimely(true,{old['expf']},9000,{WALL})") is False)
T.check("an unsafe sell order is still refused: the foreign deadline past the NADO expiry",
        js(f"otcTimely(true,{WALL + 9000 * 6},9000,{WALL})") is False)
T.check("an unsafe buy order is still refused: the foreign deadline inside the NADO window",
        js(f"otcTimely(false,{WALL + 9000 * 6},9000,{WALL})") is False)
T.check("without the chain's clock there is no order", js(f"otcWindow({O.ASK},9000,{CUR},null,{WALL})") == "clock"
        and js(f"otcWindow({O.ASK},9000,null,{WALL},{WALL})") == "clock")
for lead_h in HOURS:
    c = WALL + lead_h * 3600
    n = js(f"otcLongestBid({c},{WALL})")
    T.check(f"the longest buy order the page names fits, one more does not (clock {lead_h:+d} h)",
            js(f"otcWindow({O.BID},{n},{CUR},{c},{WALL})") != "long" and js(f"otcWindow({O.BID},{n + 1},{CUR},{c},{WALL})") == "long", str(n))
T.done()
