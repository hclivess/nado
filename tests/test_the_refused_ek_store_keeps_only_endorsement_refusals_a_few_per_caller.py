"""THE REFUSED-EK STORE KEEPS ONLY ENDORSEMENT REFUSALS, A FEW PER CALLER.

/tpm_enrol_id is unauthenticated and keeps each refused chain for the root-pinning workflow (#223). It kept anything,
first come and never evicted: 200 junk posts filled it for good, and /refused_ek then served the junk's "CA
certificates" as leads to pin (2026-12-18 audit). Measured with the REAL functions from nado.py's source (importing nado
would open the live database), writing into a temp HOME:
  1. a chain whose leaf is marked an endorsement certificate (tcg-kp-EKCertificate) and that the chain walk refused is
     kept, at the top of the chain AND lower (real samples fail at x5c[0] of 2- and 3-long chains);
  2. bytes that do not parse, and a leaf without the endorsement mark, are not kept;
  3. one caller IP keeps at most _REFUSED_EK_PER_IP samples, and a second caller still has room;
  4. /refused_ek says, beside the samples, that every certificate in them is unverified;
  5. the per-network cap survives a restart (it is counted on disk), a full store refuses a new sample while every
     kept one is younger than _REFUSED_EK_TTL, and a sample older than that gives way, oldest first — a flood holds
     the store for a bounded time, never for good; the caller's network is never served.
Run: python3 tests/test_the_refused_ek_store_keeps_only_endorsement_refusals_a_few_per_caller.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-refused-ek-keep-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import ast, json, logging, sys, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


src = open(os.path.join(ROOT, "nado.py"), encoding="utf-8").read()
want = {"_keep_refused_ek", "_keep_refused_ek_locked", "_refused_ek_lock", "_REFUSED_EK_MAX", "_REFUSED_EK_MAX_BYTES", "_refusal_worth_keeping", "_REFUSED_EK_PER_IP",
        "_refused_ek_by_ip", "_EK_EKU_OID_DER", "_refused_ek_caller", "_REFUSED_EK_SUMMARY_TTL", "_refused_ek_summary_cache",
        "_REFUSED_EK_TTL", "_refused_ek_tag", "_refused_ek_disk"}
nodes = [n for n in ast.parse(src).body if (isinstance(n, ast.FunctionDef) and n.name in want)
         or (isinstance(n, ast.Assign) and any(getattr(t, "id", None) in want for t in n.targets))]
ok(len(nodes) == len(want), "nado.py has the sample writer, its rule and its caps")

home = os.environ["HOME"]
dops = type(sys)("ops.data_ops")
dops.get_home = lambda: home
real_ops = __import__("ops.refused_ek", fromlist=["NOTE"])          # pure module: no database, no node state
sys.modules["ops.data_ops"] = dops
ns = {"os": os, "json": json, "time": time, "logger": logging.getLogger("t")}
import threading as _thr
ns["_threading"] = _thr
exec(compile(ast.Module(body=nodes, type_ignores=[]), "nado.py", "exec"), ns)
base = os.path.join(home, "refused_ek")
OID = ns["_EK_EKU_OID_DER"]
logging.disable(logging.CRITICAL)


def kept():
    return len(os.listdir(base)) if os.path.isdir(base) else 0


n0 = kept()
ns["_keep_refused_ek"]([b"\x30\x82leaf-A" + OID, b"\x30\x82ca"], {"reason": "x5c[1] signature does not verify against its issuer"}, "198.51.100.1")
ns["_keep_refused_ek"]([b"\x30\x82leaf-B" + OID, b"\x30\x82ca", b"\x30\x82r"], {"reason": "x5c[0] signature does not verify against its issuer"}, "198.51.100.1")
ok(kept() == n0 + 2, "1. endorsement leaves refused by the chain walk are kept, at the top of the chain and below it")
n0 = kept()
ns["_keep_refused_ek"]([b"junk" + OID], {"reason": "x5c parse: Parsing Error"}, "198.51.100.2")
ns["_keep_refused_ek"]([b"\x30\x82leaf-C", b"\x30\x82ca"], {"reason": "x5c[1] signature does not verify against its issuer"}, "198.51.100.2")
ok(kept() == n0, "2. unparsable bytes and a leaf without the endorsement mark are not kept")
n0 = kept()
for i in range(10):
    ns["_keep_refused_ek"]([b"\x30\x82flood-%d" % i + OID], {"reason": "x5c[0] signature does not verify against its issuer"}, "203.0.113.9")
per = ns["_REFUSED_EK_PER_IP"]
ok(kept() == n0 + per, f"3a. one caller keeps at most {per} samples (10 posted, {kept() - n0} kept)")
ns["_keep_refused_ek"]([b"\x30\x82other" + OID], {"reason": "x5c[0] signature does not verify against its issuer"}, "192.0.2.7")
ok(kept() == n0 + per + 1, "3b. another caller still has room")
n0 = kept()
for i in range(10):          # ten addresses of one /24: one rented block is one caller
    ns["_keep_refused_ek"]([b"\x30\x82net-%d" % i + OID], {"reason": "x5c[0] signature does not verify against its issuer"}, f"198.18.7.{i + 1}")
ok(kept() == n0 + per, f"3c. the cap is per network: ten addresses of one /24 keep {kept() - n0}, at most {per}")
ok(ns["_refused_ek_caller"]("2001:db8:1:2::5") == ns["_refused_ek_caller"]("2001:db8:1:ffff::9")
   and ns["_refused_ek_caller"]("not-an-ip") == "not-an-ip", "3d. an IPv6 caller is its /48; a non-address is itself")

h = src[src.index("async def refused_ek(request):"):]
h = h[:h.index("\nasync def ", 10)]
ok('"note": _r.NOTE' in h and "unverified" in real_ops.NOTE, "4. /refused_ek labels every certificate it serves unverified")
ok("_refused_ek_summary_cache" in h and "_REFUSED_EK_SUMMARY_TTL" in h and h.count("_r.summary") == 1
   and ns["_REFUSED_EK_SUMMARY_TTL"] >= 30, "4c. /refused_ek rebuilds its summary at most once a TTL, whoever asks")
ok("asyncio.to_thread(_keep_refused_ek, chain, ek, _ip(request))" in src, "4b. /tpm_enrol_id passes the caller's IP to the store (off the event loop)")

# 5. restart, a full store, and its recovery
ns["_refused_ek_by_ip"].clear()                      # a restart empties the in-memory counts
n0 = kept()
ns["_keep_refused_ek"]([b"\x30\x82again" + OID], {"reason": "x5c[0] signature does not verify against its issuer"}, "203.0.113.9")
ok(kept() == n0, "5a. after a restart the caller that used its cap still keeps nothing (counted on disk)")
cap = ns["_REFUSED_EK_MAX"]
i = 0
while kept() < cap:
    ns["_keep_refused_ek"]([b"\x30\x82fill-%d" % i + OID], {"reason": "x5c[0] signature does not verify against its issuer"},
                           f"10.{i // 250}.{i % 250}.1")
    i += 1
ns["_keep_refused_ek"]([b"\x30\x82late" + OID], {"reason": "x5c[0] signature does not verify against its issuer"}, "192.0.2.200")
ok(kept() == cap and not any(open(os.path.join(base, d, "verdict.json")).read().count("late") for d in os.listdir(base)),
   f"5b. a full store of young samples refuses a new one ({kept()} kept, cap {cap})")
rows = ns["_refused_ek_disk"](base)
oldest = rows[0][1]
v = json.load(open(os.path.join(oldest, "verdict.json")))
v["at"] = int(time.time()) - ns["_REFUSED_EK_TTL"] - 1
json.dump(v, open(os.path.join(oldest, "verdict.json"), "w"))
ns["_keep_refused_ek"]([b"\x30\x82fresh" + OID], {"reason": "x5c[0] signature does not verify against its issuer"}, "192.0.2.201")
ok(kept() == cap and not os.path.isdir(oldest), "5c. a sample older than the TTL gives way to a new one, the store stays at its cap")
served = json.dumps(real_ops.summary(base))
ok(ns["_refused_ek_tag"](ns["_refused_ek_caller"]("192.0.2.201")) not in served and '"caller"' not in served,
   "5d. /refused_ek never serves the caller's network tag")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
