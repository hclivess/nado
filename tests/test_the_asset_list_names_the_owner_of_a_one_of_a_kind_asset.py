"""
GET /exec/assets names the owner of a unique asset, so a page showing many of them makes one request (#150).

Pins: a supply-1 asset carries the address that holds it NOW (after a transfer, the new one; escrowed, the contract);
an asset with more units carries no owner and no table of holders; ?issuer= and ?holder= answer the same row.

Run: python3 tests/test_the_asset_list_names_the_owner_of_a_one_of_a_kind_asset.py
"""
import os  # ISOLATION FIRST (CLAUDE.md rule 4): a throwaway HOME and exec files, never the live node's
import _harness
_T = _harness.isolate("nado-test-asset-owner-")
os.environ["NADO_EXEC_GENESIS"] = os.path.join(_T, "no_exec_genesis.json")
import asyncio
import json

import execnode.execnode as EN

report = _harness.Report()
A, B = "ndoAAAA" + "A" * 41, "ndoBBBB" + "B" * 41
META = {"dec": 0, "issuer": A, "mintable": False, "name": "n", "sym": "N", "uri": ""}
st = EN.state
st.assets["11"] = dict(META, seed=1, supply=1)
st.abal["11"] = {A: 1}
st.assets["22"] = dict(META, seed=2, supply=5)
st.abal["22"] = {A: 3, B: 2}
st.assets["33"] = dict(META, seed=3, supply=1)


class _R:
    def __init__(self, **q):
        self.query = q


def rows(**q):
    r = asyncio.new_event_loop().run_until_complete(EN.h_assets(_R(**q)))
    return {a["id"]: a for a in json.loads(r.body)["assets"]}


r = rows()
report.check("a unique asset names who holds it", r["11"].get("owner") == A, r["11"])
report.check("an asset of several units names no owner and lists no holders",
             "owner" not in r["22"] and r["22"]["holders"] == 2, r["22"])
report.check("a unique asset nobody holds says so (null), so a page need not ask again",
             "owner" in r["33"] and r["33"]["owner"] is None, r["33"])
st.abal["11"] = {A: 0, B: 1}
report.check("after a transfer it is the new holder, never one with a zero balance",
             rows(issuer=A)["11"]["owner"] == B and rows(holder=B)["11"]["owner"] == B)
report.done()
