"""AN ENDORSEMENT CHAIN BAG IS BOUNDED BEFORE IT IS ORDERED.

/tpm_enrol_id is unauthenticated. It split the caller's certificates and ordered them with a walk quadratic in their
count, on the event loop, with no cap but the 2 MiB body: ~58,000 minimal chained "certificates" held the node's whole
HTTP surface for minutes per call, and 10 calls a minute per IP kept it there (2026-12-18 audit). Measured here with the
REAL functions, taken from nado.py's source (importing nado would open the live database):
  1. real vendor certificates (tests/fixtures/ek) pass the bag, in full;
  2. more than _EK_MAX_CERTS certificates, as elements or concatenated in one element, are refused;
  3. a certificate over _EK_MAX_CERT_BYTES is refused;
  4. the attack bag (2 MiB of chained pseudo-certificates) is refused in under 0.1 s (the split stops at its bound), where ordering even a
     fraction of it takes seconds;
  5. the handler sends every bag through _ek_bag, and orders and verifies only in a thread (asyncio.to_thread).
Run: python3 tests/test_an_endorsement_chain_bag_is_bounded_before_it_is_ordered.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-ek-bag-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import ast, re, sys, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


src = open(os.path.join(ROOT, "nado.py"), encoding="utf-8").read()
want = {"_ek_bag", "_split_der_certs", "_tbs_name", "_order_chain", "_EK_MAX_CERTS", "_EK_MAX_CERT_BYTES"}
nodes = [n for n in ast.parse(src).body if (isinstance(n, ast.FunctionDef) and n.name in want)
         or (isinstance(n, ast.Assign) and any(getattr(t, "id", None) in want for t in n.targets))]
ok(len(nodes) == len(want), "nado.py has the bag check, its caps, the splitter, the name reader and the ordering")
ns = {}
exec(compile(ast.Module(body=nodes, type_ignores=[]), "nado.py", "exec"), ns)
bag, MAXN, MAXB = ns["_ek_bag"], ns["_EK_MAX_CERTS"], ns["_EK_MAX_CERT_BYTES"]


def der(tag, body):
    n = len(body)
    return bytes([tag]) + (bytes([n]) if n < 0x80 else bytes([0x81, n]) if n < 0x100 else bytes([0x82]) + n.to_bytes(2, "big")) + body


def pseudo(i):
    """The smallest thing _tbs_name reads as a certificate: issuer i+1, subject i (so each names the next as issuer).
    The outer length is long-form, as _split_der_certs requires."""
    name = lambda k: der(0x30, k.to_bytes(4, "big"))
    tbs = der(0x30, der(0x02, b"\x01") + der(0x30, b"") + name(i + 1) + der(0x30, b"") + name(i))
    return bytes([0x30, 0x81, len(tbs)]) + tbs


fx = os.path.join(ROOT, "tests", "fixtures", "ek")
real = [open(os.path.join(fx, n), "rb").read() for n in sorted(os.listdir(fx)) if n.endswith(".der")]
got, why = bag([c.hex() for c in real])
ok(why is None and got == real, f"1. {len(real)} real vendor certificates pass the bag in full "
                                f"(largest {max(map(len, real))} bytes, cap {MAXB})")

got, why = bag([pseudo(i).hex() for i in range(MAXN + 1)])
ok(got is None and why, f"2a. {MAXN + 1} certificates as elements are refused: {why}")
got, why = bag([b"".join(pseudo(i) for i in range(MAXN + 1)).hex()])
ok(got is None and why, f"2b. {MAXN + 1} certificates concatenated in one element are refused")
got, why = bag([pseudo(i).hex() for i in range(MAXN)])
ok(why is None and len(got) == MAXN, f"2c. exactly {MAXN} pass")

tbs = der(0x30, der(0x02, b"\x01") + der(0x30, b"") + der(0x30, b"I") + der(0x30, b"") + der(0x30, b"S" + b"x" * MAXB))
got, why = bag([der(0x30, tbs).hex()])
ok(got is None and why, f"3. a certificate over {MAXB} bytes is refused")

attack = b"".join(pseudo(i) for i in range((2 << 20) // len(pseudo(0))))
t0 = time.monotonic()
got, why = bag([attack.hex()])
t_bag = time.monotonic() - t0
some = [pseudo(i) for i in range(3000)]
t0 = time.monotonic()
ns["_order_chain"](some)
t_ord = time.monotonic() - t0
ok(got is None and t_bag < 0.1,
   f"4. the 2 MiB attack bag ({len(attack) // len(pseudo(0))} pseudo-certificates) is refused in {t_bag:.3f} s "
   f"(ordering just 3,000 of them takes {t_ord:.2f} s)")

h = src[src.index("async def tpm_enrol_id(request):"):]
h = h[:h.index("\nasync def ", 10)] if "\nasync def " in h[10:] else h
ok(h.index("_ek_bag(body.get(\"ek\"))") < h.index("_order_chain"), "5a. the handler bounds the bag before ordering it")
# a verifier handed to a to_thread call as a callback (the ek_h1 measurement's `lambda c: _an.verify_ek(c, now)`)
# also runs in that thread, so a lambda argument is not a bare call
bare = re.findall(r"(?<!to_thread\()(?<!lambda c: )(?:_an\.verify_ek|_order_chain)\(", h)
ok(not bare and h.count("asyncio.to_thread(_an.verify_ek") == 2 and h.count("asyncio.to_thread(_order_chain") == 2,
   "5b. ordering and verification run only in a thread, never on the event loop")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
