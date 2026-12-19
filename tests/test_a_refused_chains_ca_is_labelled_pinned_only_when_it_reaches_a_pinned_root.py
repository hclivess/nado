"""A REFUSED CHAIN'S CA IS LABELLED PINNED ONLY WHEN IT REACHES A PINNED ROOT.

/refused_ek serves vendor CA certificates that refused chains carried from at least two caller networks, so a missing
vendor root can be found from anywhere. Two networks are two /24s, which one party can hold, so a made-up "vendor CA"
could be served beside the real ones with nothing to tell them apart (2026-12-19 review). Every served CA now carries
`ca_pinned`, computed by the kernel. Checked here, with the REAL _ca_reaches_pinned_root / _complete_from_store from
nado.py's source (importing nado would open the live database) and the real kernel:
  1. a real vendor intermediate from the repo's store is labelled pinned;
  2. a made-up CA, however many networks carried it, is labelled not pinned;
  3. label_pinned keeps ca_pinned parallel to ca, and a kernel error fails closed (not pinned);
  4. /refused_ek builds its rows through label_pinned with the kernel check, and the note names the label.
Run: python3 tests/test_a_refused_chains_ca_is_labelled_pinned_only_when_it_reaches_a_pinned_root.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-ek-label-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import ast, base64, datetime, sys, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


src = open(os.path.join(ROOT, "nado.py")).read()
tree = ast.parse(src)
want = {"_tbs_name", "_ek_store", "_complete_from_store", "_EK_STORE_MAX_TRIES", "_EK_STORE_DIR", "_EK_LEAF_ONLY",
        "_ca_reaches_pinned_root"}
nodes = [n for n in tree.body if (isinstance(n, ast.FunctionDef) and n.name in want)
         or (isinstance(n, ast.Assign) and any(getattr(t, "id", None) in want for t in n.targets))]
ns = {"os": os, "time": time, "_ek_store_index": None, "__file__": os.path.join(ROOT, "nado.py")}
exec(compile(ast.Module(body=nodes, type_ignores=[]), "nado.py", "exec"), ns)

from ops import attest_native as an
from ops import refused_ek as R
try:
    an._load()
except Exception as e:
    print(f"SKIP: attest kernel unavailable ({type(e).__name__}: {e})")
    sys.exit(0)

store_dir = ns["_EK_STORE_DIR"]
ok(os.path.isdir(store_dir), "the store path resolves to the repo's protocol_roots/ek_intermediates")


def der_of(path):
    lines = open(path).read().splitlines()
    return base64.b64decode("".join(lines[lines.index("-----BEGIN CERTIFICATE-----") + 1:
                                         lines.index("-----END CERTIFICATE-----")]))


# 1. real vendor intermediates (still within validity today) are labelled pinned
real, now = [], time.time()
from cryptography import x509
for f in sorted(os.listdir(store_dir)):
    if not f.endswith(".pem"):
        continue
    d = der_of(os.path.join(store_dir, f))
    try:
        c = x509.load_der_x509_certificate(d)
        if c.not_valid_after_utc.timestamp() > now + 86400 * 30:
            real.append(d)
    except Exception:
        continue
    if len(real) >= 4:
        break
ok(len(real) >= 1, f"the store has intermediates valid today ({len(real)} sampled)")
ok(all(ns["_ca_reaches_pinned_root"](d) for d in real), "a real vendor intermediate from the store is labelled pinned")

# 2. a made-up CA is not
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding
from cryptography.x509.oid import NameOID
k = ec.generate_private_key(ec.SECP384R1())
nm = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Totally A Vendor TPM CA")])
t0 = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=1)
FAKE = (x509.CertificateBuilder().subject_name(nm).issuer_name(nm).public_key(k.public_key()).serial_number(7)
        .not_valid_before(t0).not_valid_after(t0 + datetime.timedelta(days=3650))
        .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
        .sign(k, hashes.SHA384()).public_bytes(Encoding.DER))
ok(not ns["_ca_reaches_pinned_root"](FAKE), "a made-up CA is labelled not pinned")
ok(not ns["_ca_reaches_pinned_root"](b"\x30\x03junk"), "an unreadable certificate is labelled not pinned")

# 3. label_pinned: parallel, memoised, fail closed
rows = [{"ca": [FAKE.hex(), real[0].hex()]}, {"ca": []}, {"ca": [FAKE.hex()]}]
calls = []
R.label_pinned(rows, lambda d: (calls.append(d), d == real[0])[1])
ok(rows[0]["ca_pinned"] == [False, True] and rows[1]["ca_pinned"] == [] and rows[2]["ca_pinned"] == [False],
   f"ca_pinned is parallel to ca ({[r['ca_pinned'] for r in rows]})")
ok(len(calls) == 2, "each distinct CA is checked once")


def boom(_d):
    raise RuntimeError("kernel unavailable")


rows = [{"ca": [real[0].hex()]}]
R.label_pinned(rows, boom)
ok(rows[0]["ca_pinned"] == [False], "a kernel error fails closed (not pinned)")

# 4. the endpoint wiring
seg = src[src.index("async def refused_ek("):src.index("async def get_wealth_stats(")]
ok("_r.label_pinned(_r.summary(" in seg and "_ca_reaches_pinned_root" in seg,
   "/refused_ek labels its rows with the kernel check")
ok("ca_pinned" in R.NOTE, "the note tells a reader what the label means")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
