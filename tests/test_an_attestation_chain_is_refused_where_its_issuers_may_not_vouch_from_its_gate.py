"""AN ATTESTATION CHAIN IS REFUSED WHERE ITS ISSUERS MAY NOT VOUCH, FROM ITS GATE (protocol ATTEST_CHAIN_STRICT_HEIGHT).

The kernel's chain walk (native/attest/src/chain.rs verify_chain_opts) checked each link's signature and validity and
that every issuer is a CA. From the gate it also applies RFC 5280's issuer rules: keyUsage must allow keyCertSign, a
repeated keyUsage/basicConstraints is refused, pathLenConstraint bounds the CAs below an issuer, and the pinned root a
chain reaches by signature must be inside its validity and allowed to issue at that depth. Checked with the REAL kernel
(ops.attest_native, both the endorsement walk verify_ek and the WebAuthn walk verify), on a synthetic vendor:
  1. an honest chain verifies below and at the gate;
  2. an issuer whose keyUsage leaves out keyCertSign: accepted below, refused at the gate (and by advisory callers);
  3. an issuer with no keyUsage at all stays accepted (RFC 5280: absent means unrestricted);
  4. pathLen counts the intermediates that may follow (RFC 5280 4.2.1.9), for an intermediate and for the root;
  5. an expired pinned root reached by signature: accepted below, refused at the gate; a current twin under the same
     key is used instead, whichever order the two are pinned in;
  6. a kernel without the strict symbols serves heights below the gate and refuses (AttestKernelUnavailable) at it;
  7. real chains: the stored Android vector and every vendor intermediate in protocol_roots/ek_intermediates get the
     same verdict under both rules (2,668 stored device statements were measured the same way before shipping);
  8. every consensus call site passes the block height (an omitted height means "the newest rule").
Run: python3 tests/test_an_attestation_chain_is_refused_where_its_issuers_may_not_vouch_from_its_gate.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-chain-strict-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import ast, base64, calendar, datetime, hashlib, json, re, sys
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, REPO)

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


import protocol as P
from ops import attest_native as an
try:
    an._load()
except Exception as e:
    print(f"SKIP: attest kernel unavailable ({type(e).__name__}: {e})")
    sys.exit(0)

G = P.ATTEST_CHAIN_STRICT_HEIGHT
ok(G == (751200 if P.CHAIN_GENERATION == 29 else 1), f"the gate is keyed on the live generation ({G})")
lib = an._load()
ok(hasattr(lib, "nado_ek_verify_strict") and hasattr(lib, "nado_attest_verify_strict"),
   "the kernel exports both strict symbols")

from cryptography import x509
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa

NOW = datetime.datetime(2026, 12, 19, tzinfo=datetime.timezone.utc)
T = int(NOW.timestamp())
DAY = datetime.timedelta(days=1)


def name(cn):
    return x509.Name([x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Test Vendor"),
                      x509.NameAttribute(NameOID.COMMON_NAME, cn)])


def ku(cert_sign, digital_signature=False, key_encipherment=False):
    return x509.KeyUsage(digital_signature=digital_signature, content_commitment=False,
                         key_encipherment=key_encipherment, data_encipherment=False, key_agreement=False,
                         key_cert_sign=cert_sign, crl_sign=cert_sign, encipher_only=False, decipher_only=False)


def ca(subject, issuer, pub, signer, *, keyusage="sign", pathlen=None, nb=-30, na=3650):
    b = (x509.CertificateBuilder().subject_name(name(subject)).issuer_name(name(issuer)).public_key(pub)
         .serial_number(x509.random_serial_number())
         .not_valid_before(NOW + nb * DAY).not_valid_after(NOW + na * DAY)
         .add_extension(x509.BasicConstraints(ca=True, path_length=pathlen), critical=True))
    if keyusage == "sign":
        b = b.add_extension(ku(True), critical=True)
    elif keyusage == "nosign":                       # a CA flag, but a key only allowed to sign data
        b = b.add_extension(ku(False, digital_signature=True), critical=True)
    return b.sign(signer, hashes.SHA256()).public_bytes(serialization.Encoding.DER)


def ek_leaf(issuer, signer):
    dn = x509.Name([x509.RelativeDistinguishedName([
        x509.NameAttribute(x509.ObjectIdentifier("2.23.133.2.1"), "id:54455354"),
        x509.NameAttribute(x509.ObjectIdentifier("2.23.133.2.2"), "TEST"),
        x509.NameAttribute(x509.ObjectIdentifier("2.23.133.2.3"), "id:0001")])])
    b = (x509.CertificateBuilder().subject_name(x509.Name([])).issuer_name(name(issuer)).public_key(LEAF_K.public_key())
         .serial_number(x509.random_serial_number())
         .not_valid_before(NOW - 30 * DAY).not_valid_after(NOW + 3650 * DAY)
         .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
         .add_extension(ku(False, key_encipherment=True), critical=True)
         .add_extension(x509.ExtendedKeyUsage([x509.ObjectIdentifier("2.23.133.8.1")]), critical=False)
         .add_extension(x509.SubjectAlternativeName([x509.DirectoryName(dn)]), critical=True))
    return b.sign(signer, hashes.SHA256()).public_bytes(serialization.Encoding.DER)


ROOT_K, INT_K, INT2_K = (ec.generate_private_key(ec.SECP384R1()) for _ in range(3))
LEAF_K = rsa.generate_private_key(public_exponent=65537, key_size=2048)
ROOT = ca("Root", "Root", ROOT_K.public_key(), ROOT_K)
LEAF = ek_leaf("Int", INT_K)


def ek(chain, roots, height):
    return an.verify_ek(chain, T, roots=roots, height=height)


def both(chain, roots):
    return ek(chain, roots, G - 1), ek(chain, roots, G)


# ── 1. honest ──────────────────────────────────────────────────────────────────────────────────────────────────
INT = ca("Int", "Root", INT_K.public_key(), ROOT_K)
a, b = both([LEAF, INT], [ROOT])
ok(a.get("ok") and b.get("ok"), f"an honest chain verifies below and at the gate {a.get('reason')} {b.get('reason')}")

# ── 2. keyUsage without keyCertSign ────────────────────────────────────────────────────────────────────────────
NOSIGN = ca("Int", "Root", INT_K.public_key(), ROOT_K, keyusage="nosign")
a, b = both([LEAF, NOSIGN], [ROOT])
ok(a.get("ok"), "below the gate an issuer without keyCertSign is accepted (history replays)")
ok(not b.get("ok") and "keyUsage" in str(b.get("reason")), f"at the gate it is refused: {b.get('reason')}")
ok(not ek([LEAF, NOSIGN], [ROOT], None).get("ok"), "an advisory caller (no height) applies the strict rule")
NOSIGN_ROOT = ca("Root", "Root", ROOT_K.public_key(), ROOT_K, keyusage="nosign")
a, b = both([LEAF, INT], [NOSIGN_ROOT])
ok(a.get("ok") and not b.get("ok") and "pinned root" in str(b.get("reason")),
   f"a pinned root without keyCertSign signs nothing from the gate: {b.get('reason')}")

# ── 3. no keyUsage at all ──────────────────────────────────────────────────────────────────────────────────────
NOKU = ca("Int", "Root", INT_K.public_key(), ROOT_K, keyusage=None)
a, b = both([LEAF, NOKU], [ROOT])
ok(a.get("ok") and b.get("ok"), "an issuer carrying no keyUsage stays accepted (absent = unrestricted)")

# ── 4. pathLen ─────────────────────────────────────────────────────────────────────────────────────────────────
# root -> Upper -> Int -> leaf: Upper has one CA (Int) below it, the root two
LEAF2 = ek_leaf("Int", INT_K)
INT_UNDER = ca("Int", "Upper", INT_K.public_key(), INT2_K)
for pl, want in ((0, False), (1, True), (None, True)):
    UP = ca("Upper", "Root", INT2_K.public_key(), ROOT_K, pathlen=pl)
    a, b = both([LEAF2, INT_UNDER, UP], [ROOT])
    ok(a.get("ok") and bool(b.get("ok")) == want,
       f"an intermediate with pathLen {pl} over one more CA: {'accepted' if want else 'refused'} at the gate "
       f"({b.get('reason')})")
UP = ca("Upper", "Root", INT2_K.public_key(), ROOT_K)
# RFC 5280 4.2.1.9: pathLen is the number of intermediates that may FOLLOW — two here, so 1 is too few
for pl, want in ((0, False), (1, False), (2, True), (None, True)):
    R = ca("Root", "Root", ROOT_K.public_key(), ROOT_K, pathlen=pl)
    a, b = both([LEAF2, INT_UNDER, UP], [R])
    ok(a.get("ok") and bool(b.get("ok")) == want,
       f"a pinned root with pathLen {pl} over two CAs: {'accepted' if want else 'refused'} at the gate ({b.get('reason')})")
R0 = ca("Root", "Root", ROOT_K.public_key(), ROOT_K, pathlen=0)
a, b = both([LEAF, INT], [R0])
ok(a.get("ok") and not b.get("ok"), f"a root with pathLen 0 issues end-entity certificates only ({b.get('reason')})")
R1 = ca("Root", "Root", ROOT_K.public_key(), ROOT_K, pathlen=1)
ok(all(both([LEAF, INT], [R1])[i].get("ok") for i in (0, 1)), "a root with pathLen 1 issues one intermediate")
# the root carried INSIDE the chain is judged by the same rule
a, b = both([LEAF2, INT_UNDER, UP, ca("Root", "Root", ROOT_K.public_key(), ROOT_K, pathlen=0)],
            [ca("Root", "Root", ROOT_K.public_key(), ROOT_K, pathlen=0)])
ok(a.get("ok") and not b.get("ok"), f"... also when the chain carries the pinned root itself ({b.get('reason')})")

# ── 5. expired root reached by signature, and its current twin ─────────────────────────────────────────────────
OLD_ROOT = ca("Root", "Root", ROOT_K.public_key(), ROOT_K, nb=-4000, na=-10)
a, b = both([LEAF, INT], [OLD_ROOT])
ok(a.get("ok") and not b.get("ok") and "validity" in str(b.get("reason")),
   f"an expired pinned root: accepted below, refused at the gate ({b.get('reason')})")
FUTURE_ROOT = ca("Root", "Root", ROOT_K.public_key(), ROOT_K, nb=10, na=4000)
ok(not ek([LEAF, INT], [FUTURE_ROOT], G).get("ok"), "a pinned root not yet valid is refused at the gate")
for order in ([OLD_ROOT, ROOT], [ROOT, OLD_ROOT]):
    v = ek([LEAF, INT], order, G)
    ok(v.get("ok") and v.get("root_sha256") == hashlib.sha256(ROOT).hexdigest(),
       "an expired and a current root under one key: the current one is used, in either order")

# ── 6. a kernel without the strict symbols ─────────────────────────────────────────────────────────────────────
class OldKernel:
    nado_ek_verify = object()
    nado_attest_verify = object()


ok(an._symbol(OldKernel, "nado_ek_verify", G - 1) is OldKernel.nado_ek_verify,
   "an older kernel still serves heights below the gate")
for h in (G, None):
    try:
        an._symbol(OldKernel, "nado_attest_verify", h)
        ok(False, f"an older kernel judged height {h} by the plain rule")
    except an.AttestKernelUnavailable:
        ok(True, f"an older kernel refuses height {h} rather than judge it by the plain rule")

# ── 7. real chains: the same verdict under both rules ──────────────────────────────────────────────────────────
vec = json.load(open(os.path.join(REPO, "tests", "vectors", "device_attest_android_key.json")))


def b64any(s):
    s = s.strip()
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4)) if ("-" in s or "_" in s) else base64.b64decode(s + "=" * (-len(s) % 4))


att, cdj = b64any(vec["att"]), b64any(vec["cdj"])
chal = base64.urlsafe_b64decode(vec["challenge_b64url"] + "=" * (-len(vec["challenge_b64url"]) % 4))
va = an.verify(att, cdj, chal, int(vec["now_unix"]), rp_ids=[vec["rp"]], height=G - 1)
vb = an.verify(att, cdj, chal, int(vec["now_unix"]), rp_ids=[vec["rp"]], height=G)
ok(va.get("ok") and va == vb, f"a real phone statement verifies identically under both rules ({vb.get('reason')})")

src = open(os.path.join(REPO, "nado.py")).read()
want = {"_tbs_name", "_ek_store", "_complete_from_store", "_EK_STORE_MAX_TRIES"}
nodes = [n for n in ast.parse(src).body if (isinstance(n, ast.FunctionDef) and n.name in want)
         or (isinstance(n, ast.Assign) and any(getattr(t, "id", None) in want for t in n.targets))]
ns = {"os": os, "_ek_store_index": None}
exec(compile(ast.Module(body=nodes, type_ignores=[]), "nado.py", "exec"), ns)
store_dir = os.path.join(REPO, "protocol_roots", "ek_intermediates")
ns["_EK_STORE_DIR"] = store_dir
SNAPSHOT = calendar.timegm((2026, 12, 19, 12, 0, 0))
LEAF_ONLY = ("not marked tcg-kp-EKCertificate", "must not be a CA", "encipherment-only", "no key usage")


def chain_ok(v):
    # the certificate alone is judged as a LEAF: a leaf-check refusal means its path to a pinned root verified
    return not v.get("ok") and any(x in str(v.get("reason") or "") for x in LEAF_ONLY)


files = sorted(f for f in os.listdir(store_dir) if f.endswith(".pem"))
fixtures = [open(os.path.join(REPO, "tests", "fixtures", "ek", f), "rb").read()
            for f in sorted(os.listdir(os.path.join(REPO, "tests", "fixtures", "ek")))]
ders = fixtures[:]
for f in files:
    lines = open(os.path.join(store_dir, f)).read().splitlines()
    ders.append(base64.b64decode("".join(lines[lines.index("-----BEGIN CERTIFICATE-----") + 1:
                                               lines.index("-----END CERTIFICATE-----")])))
walked, differ = 0, []
for der in ders:
    ns["_ek_store_index"] = None
    c, _ = ns["_complete_from_store"]([der], lambda ch: {"ok": chain_ok(an.verify_ek(ch, SNAPSHOT, height=G - 1))})
    c = c or [der]
    pa, pb = chain_ok(an.verify_ek(c, SNAPSHOT, height=G - 1)), chain_ok(an.verify_ek(c, SNAPSHOT, height=G))
    walked += pa
    if pa != pb:
        differ.append(hashlib.sha256(der).hexdigest()[:16])
ok(walked >= 150, f"the real vendor intermediates walk to a pinned root ({walked} of {len(ders)})")
ok(not differ, f"every real vendor intermediate gets the same verdict under both rules {differ[:3]}")

# ── 8. consensus call sites pass the block height ──────────────────────────────────────────────────────────────
to = open(os.path.join(REPO, "ops", "transaction_ops.py")).read()
ao = open(os.path.join(REPO, "ops", "account_ops.py")).read()
calls = re.findall(r"attest_native\.verify(?:_ek)?\((?:[^()]|\([^()]*\))*\)", to + ao)
ok(len(calls) >= 3 and all("height=" in c for c in calls),
   f"every consensus call of the chain walk passes the height ({len(calls)} calls)")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
