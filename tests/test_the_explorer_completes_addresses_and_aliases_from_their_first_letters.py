"""THE EXPLORER COMPLETES ADDRESSES AND ALIASES FROM THEIR FIRST LETTERS (operator 2026-12-07: "can you add address
autocomplete?" — get.nadochain.com/explore). ops/kv_ops.aliases_with_prefix / accounts_with_prefix / suggest, nado.py GET /suggest.

Checked against a full scan of each table: the isolated chain starts from the carry, so the real carried accounts and aliases
are in it too.

  1. a prefix finds the aliases and the accounts that START with it — in key order, each alias with its owner, each
     account with its holdings (balance + bonded) — and nothing that merely contains it;
  2. at most 8 of each, and the scan stops at the first key past the prefix (no walk of the whole table);
  3. the answer (kv_ops.suggest, behind GET /suggest) lowercases, ignores what cannot begin an alias or an address, and
     looks up accounts only for a hex prefix of 2+ characters;
  4. the wallet wires it: the search box carries the datalist, options are built as DOM nodes (never HTML), a stale
     answer is dropped, and a picked suggestion opens at once.

Run: python3 tests/test_the_explorer_completes_addresses_and_aliases_from_their_first_letters.py
"""
import os, sys, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-suggest-")      # never the live database (assign)
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers                                      # noqa: E402
create_indexers()
from ops import kv_ops                                                   # noqa: E402

fails = 0


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  [{detail}]"))
    fails += 0 if ok else 1


N = 10 ** 10
# The isolated chain starts from the carry, so its tables hold the real carried accounts and aliases as well as these:
# every expectation is checked against a FULL scan of the table (the oracle), not against a hand-made list.
ADDRS = ["ab" + f"{i:02x}" * 24 for i in range(12)] + ["9b" + "ab" * 24]
for i, a in enumerate(ADDRS):
    kv_ops.put_account(a, {"balance": (i + 1) * N, "bonded": 5 * N if i == 0 else 0})
for name in ("alicetest", "alfredtest", "albatrosstest", "malicetest"):
    kv_ops.alias_put(name, ADDRS[0])
ALL_ACC = kv_ops.iter_accounts()


def all_aliases():
    def _do(txn):
        with txn.cursor(db=kv_ops._dbs()["aliases"]) as cur:
            return [(bytes(k).decode(), bytes(v).decode()) for k, v in cur]
    return kv_ops._read(_do)


ALL_AL = all_aliases()


def oracle_acc(p, n=8):
    return [(a, int(d.get("balance", 0)) + int(d.get("bonded", 0))) for a, d in ALL_ACC if a.startswith(p)][:n]


def oracle_al(p, n=8):
    return [(k, v) for k, v in ALL_AL if k.startswith(p)][:n]


# ---- 1. prefix, not substring ---------------------------------------------------------------------------------------
for p in ("al", "alf", "malice", "b", "zzz"):
    check(f"1. aliases starting with {p!r}: exactly the table's, in name order, each with its owner", kv_ops.aliases_with_prefix(p) == oracle_al(p),
          (kv_ops.aliases_with_prefix(p), oracle_al(p)))
check("1. ...and never one that only contains it ('malicetest' is not offered for 'al')", ("malicetest", ADDRS[0]) not in kv_ops.aliases_with_prefix("al", 500))
ac = kv_ops.accounts_with_prefix("ab00")
check("1. an account with its holdings (balance + bonded)", ac == [(ADDRS[0], 6 * N)] == oracle_acc("ab00"), ac)
for p in ("ab", "9b", "0", "ff", "c7"):
    check(f"1. accounts starting with {p!r}: exactly the table's, in address order", kv_ops.accounts_with_prefix(p) == oracle_acc(p))
check("1. an address that only CONTAINS the prefix is not offered ('9bab…' for 'ab')", ADDRS[-1] not in [a for a, _ in kv_ops.accounts_with_prefix("ab", 5000)])

# ---- 2. bounded --------------------------------------------------------------------------------------------------------
check("2. at most the limit: 12+ accounts start with 'ab', the first 8 by address are offered",
      len(oracle_acc("ab", 99)) >= 12 and kv_ops.accounts_with_prefix("ab", 8) == oracle_acc("ab", 8))
src = open(os.path.join(ROOT, "ops", "kv_ops.py")).read()
body = src[src.index("def _keys_with_prefix"):src.index("def aliases_with_prefix")]
check("2. the scan seeks to the prefix and stops at the first key past it (O(results), not O(table))",
      "set_range(p)" in body and "not k.startswith(p)" in body and "break" in body)

# ---- 3. what the endpoint answers ----------------------------------------------------------------------------------------
j = kv_ops.suggest("ALF")
check("3. /suggest lowercases and offers the aliases with their owners, as the table has them",
      [(x["name"], x["address"]) for x in j["aliases"]] == oracle_al("alf") and ("alfredtest", ADDRS[0]) in oracle_al("alf"), j)
check("3. ...and no addresses for a prefix that is not hex", j["addresses"] == [], j)
j = kv_ops.suggest("9bab")
check("3. a prefix of digits and letters completes an address that begins with digits", j["addresses"] == [{"address": ADDRS[-1], "total": 13 * N}], j)
j = kv_ops.suggest("ab00")
check("3. a hex prefix offers the accounts, with their holdings in raw units", j["addresses"] == [{"address": ADDRS[0], "total": 6 * N}], j)
check("3. one hex character is too short to look up accounts (every 16th address would match)", kv_ops.suggest("a")["addresses"] == [])
for junk in ("<script>", "a b", "", "al'--", "x" * 200):
    j = kv_ops.suggest(junk)
    check(f"3. {junk[:12]!r} cannot begin an alias or an address: nothing", j["aliases"] == [] and j["addresses"] == [] or (junk == "x" * 200 and j["q"] == "x" * 64), j)
nsrc = open(os.path.join(ROOT, "nado.py")).read()
h = nsrc[nsrc.index("async def suggest(request):"):nsrc.index("async def msig_address")]
check("3. the endpoint is routed, rate-limited, and off the event loop",
      'web.get("/suggest", suggest)' in nsrc and "_rate_limited(request" in h and "asyncio.to_thread(kv_ops.suggest" in h)

# ---- 4. the wallet -----------------------------------------------------------------------------------------------------------
html = open(os.path.join(ROOT, "static", "interface.html")).read()
js = open(os.path.join(ROOT, "static", "interface.js")).read()
check("4. the explorer's search box carries the suggestion list", re.search(r'<input id="exQ" list="exQList"', html) and '<datalist id="exQList">' in html)
fill = js[js.index("function exSuggestFill"):js.index("function exSuggestInput")]
check("4. options are DOM nodes with value/label — never HTML built from chain names",
      "createElement(\"option\")" in fill and "innerHTML" not in fill and "o.label = label" in fill)
sug = js[js.index("function exSuggest()"):js.index("function exSuggestFill")]
check("4. typing is debounced and an answer to an older keystroke is dropped", "setTimeout" in sug and "seq !== _exSuggestSeq" in sug)
check("4. a prefix of digits is completed too — an address can begin with them (the first version skipped '9594')",
      "/^\\d+$/" not in sug)
inp = js[js.index("function exSuggestInput"):js.index("/* Rich list")]
check("4. a picked suggestion opens at once", "_exSuggestVals.has(v)" in inp and "exSearch()" in inp)
check("4. the search box listens for it", '$("exQ").addEventListener("input", exSuggestInput)' in js)

print(f"\n{'ALL PASS — the explorer completes addresses and aliases from their first letters' if not fails else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)
