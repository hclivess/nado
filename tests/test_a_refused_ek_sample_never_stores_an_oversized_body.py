"""A REFUSED-EK SAMPLE NEVER STORES AN OVERSIZED BODY.

/tpm_enrol_id is unauthenticated and keeps each refused endorsement chain on disk for the operator
(_keep_refused_ek). The directory count was capped, but each sample stored whatever the caller sent, so the cap was
_REFUSED_EK_MAX request bodies of disk (2026-12-17 audit). Measured here with the REAL function, taken from nado.py's
source (importing nado would open the live database), writing into a temp HOME:
  1. a real-sized chain is kept in full, bodies and verdict;
  2. an oversized chain keeps its verdict and hashes, and no body;
  3. a chain of many small certificates keeps no bodies either.
Run: python3 tests/test_a_refused_ek_sample_never_stores_an_oversized_body.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-refused-ek-bytes-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import ast, json, logging, sys, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


src = open(os.path.join(ROOT, "nado.py"), encoding="utf-8").read()
want = {"_keep_refused_ek", "_keep_refused_ek_locked", "_refused_ek_lock", "_REFUSED_EK_MAX", "_REFUSED_EK_MAX_BYTES", "_refusal_worth_keeping", "_REFUSED_EK_PER_IP",
        "_refused_ek_by_ip", "_EK_EKU_OID_DER", "_REFUSED_EK_TTL", "_refused_ek_tag", "_refused_ek_disk",
        "_refused_ek_caller"}
nodes = [n for n in ast.parse(src).body if (isinstance(n, ast.FunctionDef) and n.name in want)
         or (isinstance(n, ast.Assign) and any(getattr(t, "id", None) in want for t in n.targets))]
ok(len(nodes) == len(want), "nado.py has the sample writer and its caps")

home = os.environ["HOME"]
dops = type(sys)("ops.data_ops")
dops.get_home = lambda: home
ops = type(sys)("ops")
ops.data_ops = dops
sys.modules.update({"ops": ops, "ops.data_ops": dops})
ns = {"os": os, "json": json, "time": time, "logger": logging.getLogger("t")}
import threading as _thr
ns["_threading"] = _thr
exec(compile(ast.Module(body=nodes, type_ignores=[]), "nado.py", "exec"), ns)
base = os.path.join(home, "refused_ek")


def sample(chain):
    import hashlib
    # an endorsement leaf refused by the chain walk, the only kind kept (test_the_refused_ek_store_keeps_only_...)
    chain = [bytes(chain[0]) + ns["_EK_EKU_OID_DER"]] + list(chain[1:])
    ns["_keep_refused_ek"](chain, {"reason": f"x5c[{len(chain) - 1}] signature does not verify against its issuer"})
    d = os.path.join(base, hashlib.sha256(chain[0]).hexdigest())
    ders = sorted(n for n in os.listdir(d) if n.endswith(".der")) if os.path.isdir(d) else None
    meta = json.load(open(os.path.join(d, "verdict.json"))) if os.path.isdir(d) else {}
    return ders, meta, sum(os.path.getsize(os.path.join(d, n)) for n in os.listdir(d)) if os.path.isdir(d) else 0


ders, meta, _ = sample([b"\x30\x82" + b"a" * 1500, b"\x30\x82" + b"b" * 1200])
ok(ders == ["0.der", "1.der"] and meta.get("chain_len") == 2, "a real-sized chain is kept in full")
ders, meta, disk = sample([b"\x30\x82" + b"c" * 900_000])
ok(ders == [] and meta.get("bytes") == 900_002 + len(ns["_EK_EKU_OID_DER"]) and len(meta.get("sha256", [])) == 1 and disk < 4096,
   f"a 900 KB chain keeps its verdict and hash, no body ({disk} bytes on disk)")
ders, meta, disk = sample([b"\x30\x82" + bytes([i]) * 300 for i in range(200)])
ok(ders == [] and meta.get("chain_len") == 200 and len(meta.get("sha256", [])) <= 64 and disk < 8192,
   f"200 small certificates keep no bodies and a bounded verdict ({disk} bytes on disk)")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
