"""doc/memoization.md is the list a reader trusts when asking "can a stale entry change consensus?". It described deleted code
for eight weeks and held its own last sections twice. So: every name in its tables stands in the file named beside it, and
every module-level cache of the node has a row.

A new cache fails this test until its row says what drops it, which is the question to answer before adding one."""
import _harness
_harness.isolate("nado-test-caches-")
import glob
import os
import re

T = _harness.Report()
read = lambda p: open(os.path.join(_harness.ROOT, p), encoding="utf8").read()
page = read("doc/memoization.md")
rows = re.findall(r"^\| `([\w.]+)` \| `([\w./]+)` \|", page, re.M)

T.check("the tables are read", len(rows) > 60, len(rows))
gone = [f"{n} in {f}" for n, f in rows if not os.path.exists(os.path.join(_harness.ROOT, f))
        or not re.search(rf"\b{re.escape(n)}\b", read(f))]
T.check("every cache on the page exists in the file it names", not gone, gone)
T.check("no cache is listed twice", len(rows) == len(set(rows)), [r for r in rows if rows.count(r) > 1])

NOT_L1 = {"ops/client_protocol.py", "ops/jobs.py", "ops/mcp_content.py"}   # one rendered page or report each, plain `_cache`
files = [os.path.relpath(p, _harness.ROOT) for pat in ("*.py", "ops/*.py", "loops/*.py")
         for p in glob.glob(os.path.join(_harness.ROOT, pat))]
found = {(n, f) for f in files if f not in NOT_L1
         for n in re.findall(r"^(_\w*(?:cache|memo|CACHE|MEMO)) *=", read(f), re.M)}
T.check("every module-level cache of the node has a row", found and not found - set(rows), sorted(found - set(rows)))
T.check("the page names no line numbers, which are wrong a week later", not re.search(r"\.(?:py|js):\d", page))

T.done("ALL PASS — the cache inventory matches the code")
