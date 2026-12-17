"""A CHIP CHAIN WALK RUNS IN ITS OWN BOUNDED POOL, BEHIND A RATE LIMIT.

/tpm_enrol_id is unauthenticated, and when the caller's endorsement chain does not verify it walks the certificates'
own AIA URLs to finish it (_complete_ek_chain: up to _AIA_MAX_FETCH fetches at _AIA_TIMEOUT each). That ran on the
default executor with no limit, so a stream of unverifiable chains held every thread the other to_thread handlers wait
on (2026-12-17 audit). Pinned here, from the source:
  1. the handler is rate limited before it reads the body;
  2. the walk runs on _AIA_POOL, a small pool of its own, never the default executor;
  3. at most _AIA_MAX_INFLIGHT walks are admitted, and the count is released in a finally.
Run: python3 tests/test_a_chip_chain_walk_runs_in_its_own_bounded_pool_behind_a_rate_limit.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-aia-pool-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


src = open(os.path.join(ROOT, "nado.py"), encoding="utf-8").read()
m = re.search(r"_AIA_POOL = concurrent\.futures\.ThreadPoolExecutor\(max_workers=(\d+)", src)
ok(m is not None and 1 <= int(m.group(1)) <= 4, "the walk has a pool of its own, of at most 4 workers")
m = re.search(r"^_AIA_MAX_INFLIGHT = (\d+)", src, re.M)
ok(m is not None and int(m.group(1)) <= 8, "at most a handful of walks are in flight")

h = src[src.find("async def tpm_enrol_id("):]
h = h[:h.find("\nasync def ", 10)]
rl, body = h.find("_rate_limited(request"), h.find("await request.json()")
ok(rl != -1 and (body == -1 or rl < body), "the handler is rate limited before it reads the body")
ok("run_in_executor(_AIA_POOL, _complete_ek_chain" in h, "the walk runs on _AIA_POOL")
ok(not re.search(r"to_thread\(_complete_ek_chain|run_in_executor\(None, _complete_ek_chain", src),
   "no walk runs on the default executor")
ok("_aia_inflight < _AIA_MAX_INFLIGHT" in h, "a walk is admitted only below the in-flight cap")
inc, fin = h.find("_aia_inflight += 1"), h.find("finally:", h.find("_aia_inflight += 1"))
ok(inc != -1 and fin != -1 and "_aia_inflight -= 1" in h[fin:fin + 80], "the in-flight count is released in a finally")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
