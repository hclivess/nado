"""AN ENDORSEMENT CHAIN COMPLETES FROM THE REPO'S INTERMEDIATE STORE, WITHOUT THE NETWORK.

A machine often hands /tpm_enrol_id its endorsement certificate and nothing else. The issuers used to come only from
the vendors' websites (the AIA walk); since 2026-12-19 protocol_roots/ek_intermediates/ holds every vendor CA the
kernel verified to a pinned root, and the relay completes the path from it first. Checked here, with the REAL
_tbs_name, _ek_store and _complete_from_store taken from nado.py's source (importing nado would open the live
database) and the real kernel (ops.attest_native.verify_ek):
  1. every file in the store is a CA certificate that verifies to a pinned vendor root (checked at the snapshot date,
     so a certificate expiring later does not fail the suite), so nothing unverified can be committed there;
  2. a leaf whose issuer is only in the store is completed with every network fetch made to fail, and the completed
     chain is accepted; without the store the same leaf is refused;
  3. a vendor CA reissued under the SAME name with a new key does not stop the walk: the wrong copy is tried and
     passed over;
  4. a leaf no store certificate issued is left alone (no completion), within the bounded number of tries;
  5. the order in tpm_enrol_id: the store is tried before the AIA walk.
Run: python3 tests/test_an_endorsement_chain_completes_from_the_repos_intermediate_store_without_the_network.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-ek-store-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import ast, base64, calendar, datetime, hashlib, subprocess, sys, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


src = open(os.path.join(ROOT, "nado.py")).read()
tree = ast.parse(src)
want = {"_tbs_name", "_ek_store", "_complete_from_store", "_EK_STORE_MAX_TRIES"}
nodes = [n for n in tree.body if (isinstance(n, ast.FunctionDef) and n.name in want)
         or (isinstance(n, ast.Assign) and any(getattr(t, "id", None) in want for t in n.targets))]
ns = {"os": os, "_ek_store_index": None}
exec(compile(ast.Module(body=nodes, type_ignores=[]), "nado.py", "exec"), ns)

from ops import attest_native as an
try:
    an._load()
except Exception as e:
    print(f"SKIP: attest kernel unavailable ({type(e).__name__}: {e})")
    sys.exit(0)

# ── 1. the committed store ─────────────────────────────────────────────────────────────────────────────────────
SNAPSHOT = calendar.timegm((2026, 12, 19, 12, 0, 0))
store_dir = os.path.join(ROOT, "protocol_roots", "ek_intermediates")
files = sorted(f for f in os.listdir(store_dir) if f.endswith(".pem"))
ok(len(files) >= 150, f"the store holds the vendors' intermediates ({len(files)} certificates)")
LEAF_ONLY = ("not marked tcg-kp-EKCertificate", "must not be a CA", "encipherment-only", "no key usage")
bad = []
for f in files:
    lines = open(os.path.join(store_dir, f)).read().splitlines()
    der = base64.b64decode("".join(lines[lines.index("-----BEGIN CERTIFICATE-----") + 1:
                                         lines.index("-----END CERTIFICATE-----")]))
    if hashlib.sha256(der).hexdigest() + ".pem" != f:
        bad.append((f, "name is not the sha256 of its DER"))
        continue
    # alone, the certificate is judged as a LEAF: a chain failure names x5c[i]; a leaf-check failure means the path
    # from it to a pinned root verified
    v = an.verify_ek([der], SNAPSHOT)
    reason = str(v.get("reason") or "")
    if v.get("ok") or not any(x in reason for x in LEAF_ONLY):
        # a CA whose issuer is itself in the store: walk the store to its root
        ns["_ek_store_index"] = None
        ns["_EK_STORE_DIR"] = store_dir
        c, cv = ns["_complete_from_store"]([der], lambda ch: (lambda r: {"ok": not r.get("ok") and any(
            x in str(r.get("reason") or "") for x in LEAF_ONLY)})(an.verify_ek(ch, SNAPSHOT)))
        if not c:
            bad.append((f, reason))
            continue
    r = subprocess.run(["openssl", "x509", "-inform", "DER", "-noout", "-ext", "basicConstraints"],
                       input=der, capture_output=True)
    if r.returncode == 0 and b"CA:TRUE" not in r.stdout:
        bad.append((f, "not a CA certificate"))
ok(not bad, f"every store certificate is a CA that verifies to a pinned vendor root {bad[:3]}")

# ── 2-4. completion, on a synthetic vendor (the kernel takes the roots as an argument) ────────────────────────
from cryptography import x509
from cryptography.x509.oid import NameOID, ExtendedKeyUsageOID
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa


def name(cn):
    return x509.Name([x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Test Vendor"),
                      x509.NameAttribute(NameOID.COMMON_NAME, cn)])


NOW = datetime.datetime(2026, 12, 19, tzinfo=datetime.timezone.utc)


def cert(subject, issuer, pub, signer, ca, ek=False):
    b = (x509.CertificateBuilder().subject_name(subject).issuer_name(issuer).public_key(pub)
         .serial_number(x509.random_serial_number())
         .not_valid_before(NOW - datetime.timedelta(days=30)).not_valid_after(NOW + datetime.timedelta(days=3650)))
    if ca:
        b = b.add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
        b = b.add_extension(x509.KeyUsage(digital_signature=False, content_commitment=False, key_encipherment=False,
                                          data_encipherment=False, key_agreement=False, key_cert_sign=True,
                                          crl_sign=True, encipher_only=False, decipher_only=False), critical=True)
    if ek:
        b = b.add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        b = b.add_extension(x509.KeyUsage(digital_signature=False, content_commitment=False, key_encipherment=True,
                                          data_encipherment=False, key_agreement=False, key_cert_sign=False,
                                          crl_sign=False, encipher_only=False, decipher_only=False), critical=True)
        b = b.add_extension(x509.ExtendedKeyUsage([x509.ObjectIdentifier("2.23.133.8.1")]), critical=False)
        dn = x509.Name([x509.RelativeDistinguishedName([
            x509.NameAttribute(x509.ObjectIdentifier("2.23.133.2.1"), "id:54455354"),
            x509.NameAttribute(x509.ObjectIdentifier("2.23.133.2.2"), "TEST"),
            x509.NameAttribute(x509.ObjectIdentifier("2.23.133.2.3"), "id:0001")])])
        b = b.add_extension(x509.SubjectAlternativeName([x509.DirectoryName(dn)]), critical=True)
    return b.sign(signer, hashes.SHA256()).public_bytes(serialization.Encoding.DER)


root_k = ec.generate_private_key(ec.SECP384R1())
int_k = ec.generate_private_key(ec.SECP384R1())
old_k = ec.generate_private_key(ec.SECP384R1())          # the same CA name, reissued with a new key
leaf_k = rsa.generate_private_key(public_exponent=65537, key_size=2048)
ROOT_DER = cert(name("Test EK Root"), name("Test EK Root"), root_k.public_key(), root_k, ca=True)
INT_DER = cert(name("Test EK Intermediate CA 01"), name("Test EK Root"), int_k.public_key(), root_k, ca=True)
OLD_DER = cert(name("Test EK Intermediate CA 01"), name("Test EK Root"), old_k.public_key(), root_k, ca=True)
LEAF = cert(x509.Name([]), name("Test EK Intermediate CA 01"), leaf_k.public_key(), int_k, ca=False, ek=True)
STRAY = cert(x509.Name([]), name("Nobody's CA"), leaf_k.public_key(), int_k, ca=False, ek=True)
T = int(NOW.timestamp())


def verify(ch):
    return an.verify_ek(ch, T, roots=[ROOT_DER])


ok(not verify([LEAF]).get("ok"), "the leaf alone is refused (its issuer is missing)")
ok(verify([LEAF, INT_DER]).get("ok"), "the leaf with its intermediate verifies (the synthetic vendor is sound)")


def store_of(*ders):
    d = tempfile.mkdtemp(prefix="ekstore-", dir=os.environ["HOME"])
    for der in ders:
        b64 = base64.b64encode(der).decode()
        with open(os.path.join(d, hashlib.sha256(der).hexdigest() + ".pem"), "w") as f:
            f.write("subject: test\n-----BEGIN CERTIFICATE-----\n"
                    + "\n".join(b64[i:i + 64] for i in range(0, len(b64), 64)) + "\n-----END CERTIFICATE-----\n")
    ns["_EK_STORE_DIR"] = d
    ns["_ek_store_index"] = None


# every network path fails loudly if reached
import socket
_real_conn = socket.create_connection
def _no_net(*a, **k):
    raise AssertionError("the store completion reached the network")
socket.create_connection = _no_net

store_of(INT_DER)
c, v = ns["_complete_from_store"]([LEAF], verify)
ok(c == [LEAF, INT_DER] and v.get("ok"), "a leaf is completed from the store with the network unreachable")

store_of()
c, v = ns["_complete_from_store"]([LEAF], verify)
ok(c is None, "with an empty store the same leaf is not completed (the store is what completed it)")

store_of(OLD_DER, INT_DER)
c, v = ns["_complete_from_store"]([LEAF], verify)
ok(c == [LEAF, INT_DER] and v.get("ok"), "a CA reissued under the same name: the wrong copy is passed over")
store_of(INT_DER, OLD_DER)
c, v = ns["_complete_from_store"]([LEAF], verify)
ok(c == [LEAF, INT_DER] and v.get("ok"), "... whichever order the store lists them in")

calls = []
store_of(INT_DER, OLD_DER)
c, v = ns["_complete_from_store"]([STRAY], lambda ch: (calls.append(1), verify(ch))[1])
ok(c is None and len(calls) == 0, "a leaf no store certificate names as issuer is left alone, untried")
c, v = ns["_complete_from_store"]([LEAF, OLD_DER], lambda ch: (calls.append(1), verify(ch))[1])
ok(len(calls) <= ns["_EK_STORE_MAX_TRIES"], f"the tries are bounded ({len(calls)} <= {ns['_EK_STORE_MAX_TRIES']})")
ok(c == [LEAF, INT_DER] and v.get("ok"), "a wrong intermediate the caller sent is replaced from the store")
socket.create_connection = _real_conn

# ── 5. the order in the handler ────────────────────────────────────────────────────────────────────────────────
fn = next(n for n in tree.body if isinstance(n, ast.AsyncFunctionDef) and n.name == "tpm_enrol_id")
body = ast.get_source_segment(src, fn)
i_store, i_aia = body.find("_complete_from_store"), body.find("_complete_ek_chain")
ok(0 < i_store < i_aia, "tpm_enrol_id tries the repo store before the AIA walk")
ok("asyncio.to_thread(_complete_from_store" in body, "the store completion runs off the event loop")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
