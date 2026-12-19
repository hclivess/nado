"""A CERTIFICATE'S AIA ADDRESSES ARE READ IN LINEAR TIME, AND ONLY A FEW OF THEM.

/tpm_enrol_id reads the AIA addresses printed in a stranger's certificate. The fallback scan of _aia_urls resumed one
byte after each "http://" it found, so a certificate made of repeated "http://" rescanned the same run once per
occurrence: 8 KB took half a second of GIL-held CPU, and a refused bag of 16 such certificates about eight (2026-12-19
review). Checked with the REAL _aia_urls from nado.py's source (importing nado would open the live database):
  1. an 8 KB certificate of repeated "http://" is read in well under the old cost;
  2. at most _AIA_MAX_URLS addresses come back, whatever the certificate prints;
  3. an honest length-prefixed (0x86) address is still read exactly;
  4. the walk stops parsing certificates once its fetch budget is spent.
Run: python3 tests/test_a_certificates_aia_addresses_are_read_in_linear_time.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-aia-linear-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import ast, sys, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


src = open(os.path.join(ROOT, "nado.py")).read()
tree = ast.parse(src)
want = {"_aia_urls", "_AIA_MAX_URLS", "_complete_ek_chain", "_AIA_MAX_FETCH", "_AIA_WALK_SECS"}
nodes = [n for n in tree.body if (isinstance(n, ast.FunctionDef) and n.name in want)
         or (isinstance(n, ast.Assign) and any(getattr(t, "id", None) in want for t in n.targets))]
ns = {"time": time}
exec(compile(ast.Module(body=nodes, type_ignores=[]), "nado.py", "exec"), ns)

junk = b"\x30\x82\x20\x00" + b"http://" * (8192 // 7)
t0 = time.perf_counter()
urls = ns["_aia_urls"](junk)
dt = time.perf_counter() - t0
ok(dt < 0.05, f"8 KB of repeated 'http://' is read in {dt * 1000:.1f} ms (was ~500 ms)")
ok(len(urls) <= ns["_AIA_MAX_URLS"], f"at most _AIA_MAX_URLS addresses come back ({len(urls)})")
spread = b"".join(b"\x00http://h%d.example/x " % i for i in range(200))
ok(len(ns["_aia_urls"](spread)) == ns["_AIA_MAX_URLS"], "200 printed addresses are cut to _AIA_MAX_URLS")

u = b"http://pki.infineon.com/OptigaRsaRootCA2/OptigaRsaRootCA2.crt"
honest = b"\x30\x10\x06\x08+\x06\x01\x05\x05\x07\x30\x02\x86" + bytes([len(u)]) + u + b"0\x82more"
ok(ns["_aia_urls"](honest) == [u.decode()], "an honest length-prefixed address is read exactly")

parsed = []
ns["_aia_urls"] = lambda c: (parsed.append(c), ["http://pki.infineon.com/a%d.crt" % i for i in range(20)])[1]
ns["_fetch_der"] = lambda url, deadline=None: None
out, n = ns["_complete_ek_chain"]([b"c%d" % i for i in range(16)])
ok(n == ns["_AIA_MAX_FETCH"] and len(parsed) == 1,
   f"the walk stops parsing once its budget is spent ({len(parsed)} of 16 certificates parsed)")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
