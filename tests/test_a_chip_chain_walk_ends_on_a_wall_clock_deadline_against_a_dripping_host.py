"""A CHIP CHAIN WALK ENDS ON A WALL-CLOCK DEADLINE, AGAINST A HOST THAT DRIPS ITS REPLY.

The AIA URLs /tpm_enrol_id fetches are printed in the caller's own certificate. _fetch_der bounded each recv by
_AIA_TIMEOUT but read with one r.read(n), which loops recv until n bytes: a host sending one byte every few seconds
kept a fetch alive for days, and two such calls held both workers of _AIA_POOL (2026-12-17 audit). Measured here
against a real local server that drips its reply, running the REAL _fetch_der and _complete_ek_chain (taken from
nado.py's source; importing nado would open the live database):
  1. one fetch from a dripping host gives up at its deadline, not at the end of the drip;
  2. a walk of many dripping URLs ends at the walk's deadline, not at fetches × the per-fetch limit;
  3. an honest, prompt host is still read in full (the deadline does not cut a normal certificate).
Run: python3 tests/test_a_chip_chain_walk_ends_on_a_wall_clock_deadline_against_a_dripping_host.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-aia-deadline-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import ast, http.server, socketserver, sys, threading, time, urllib.request
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


CERT = b"\x30\x82\x01\x40" + bytes(range(256)) + b"\x00" * 64  # 324 bytes that look like a DER certificate


class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Length", str(len(CERT)))
        self.end_headers()
        if self.path.startswith("/drip"):
            try:
                for i in range(len(CERT)):
                    self.wfile.write(CERT[i:i + 1])
                    self.wfile.flush()
                    time.sleep(0.2)  # well inside any recv timeout: only a wall-clock deadline stops this
            except OSError:
                pass
        else:
            self.wfile.write(CERT)


class S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


srv = S(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{srv.server_address[1]}"

# the real functions and constants, from the source
src = open(os.path.join(ROOT, "nado.py"), encoding="utf-8").read()
tree = ast.parse(src)
want = {"_fetch_der", "_complete_ek_chain", "_AIA_MAX_FETCH", "_AIA_MAX_BYTES", "_AIA_TIMEOUT", "_AIA_FETCH_SECS", "_AIA_WALK_SECS"}
nodes = [n for n in tree.body if (isinstance(n, ast.FunctionDef) and n.name in want)
         or (isinstance(n, ast.Assign) and any(getattr(t, "id", None) in want for t in n.targets))]
ok(len(nodes) == len(want), "nado.py has the walk, the fetch and every limit, including the two deadlines")

# loopback is exactly what the real SSRF guard refuses, so the test hands _fetch_der a plain opener instead
guard = type(sys)("ops.outbound_guard")
guard.public_only_opener = lambda: urllib.request.build_opener()
ops = type(sys)("ops")
ops.outbound_guard = guard
sys.modules.update({"ops": ops, "ops.outbound_guard": guard})
# the local dripping server is not a vendor host either; the vendor allowlist has its own test
# (test_a_chip_chain_walk_fetches_only_from_a_vendors_pki_one_walk_per_caller)
ns = {"time": time, "_tbs_name": lambda b, n: True, "_aia_urls": None, "_aia_host_ok": lambda u: True}
exec(compile(ast.Module(body=nodes, type_ignores=[]), "nado.py", "exec"), ns)
ns["_AIA_FETCH_SECS"], ns["_AIA_WALK_SECS"] = 1.0, 2.5

t0 = time.monotonic()
ok(ns["_fetch_der"](base + "/ok") == CERT, "a prompt host is read in full")
t0 = time.monotonic()
r = ns["_fetch_der"](base + "/drip")
dt = time.monotonic() - t0
ok(r is None and dt < 2.0, f"a dripping host is dropped at the fetch deadline ({dt:.2f} s; the drip takes {len(CERT) * 0.2:.0f} s)")

# twelve dripping issuers: fetches × the per-fetch limit would be 12 s; the walk must end near its own 2.5 s
ns["_aia_urls"] = lambda c: [base + f"/drip{i}" for i in range(12)]
t0 = time.monotonic()
out, fetched = ns["_complete_ek_chain"]([CERT])
dt = time.monotonic() - t0
ok(dt < 4.0 and fetched < 12, f"a walk of dripping issuers ends at the walk deadline ({dt:.2f} s, {fetched} fetches started)")

srv.shutdown()
print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
