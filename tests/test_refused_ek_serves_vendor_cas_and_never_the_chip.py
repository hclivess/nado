"""GET /refused_ek lets any node's refused endorsement chains be read from anywhere, and never serves the chip itself
(ops/refused_ek.py; nado.refused_ek; #223).

A refused chain is how a missing vendor root is found, and until 2026-12-17 only the node that refused it could see it.
Pins:
  1. the verdict, the leaf's issuer and its AIA/CRL URLs, and every vendor CA certificate (position >= 1, cA=TRUE) that
     TWO refusals carry are served — never one seen once, never an on-die CA (Intel CSME/ODCA: made inside the part,
     so it may name one machine), never the chip's second endorsement certificate, nor any certificate not a CA;
  2. the leaf's bytes, its sha256 (the directory name) and its subject appear NOWHERE in the reply — an endorsement
     certificate names one machine for life;
  3. an oversized "CA" is not served, the listing is bounded, an empty or missing directory is an empty list;
  4. a leaf that does not parse costs its facts, not the entry;
  5. the route is registered and rate-limited.
Run: python3 tests/test_refused_ek_serves_vendor_cas_and_never_the_chip.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-refused-ek-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import sys, json, hashlib, datetime
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "tests"))

from cryptography import x509
from cryptography.x509.oid import NameOID, AuthorityInformationAccessOID
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from ops import refused_ek as R

import _harness
_report = _harness.Report()
check = _report.check


def name(cn):
    return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, cn)])


def cert(subject, issuer, key, signer, extra=()):
    b = (x509.CertificateBuilder().subject_name(subject).issuer_name(issuer).public_key(key.public_key())
         .serial_number(x509.random_serial_number())
         .not_valid_before(datetime.datetime(2024, 1, 1)).not_valid_after(datetime.datetime(2034, 1, 1)))
    for e in extra:
        b = b.add_extension(e, critical=False)
    return b.sign(signer, hashes.SHA256()).public_bytes(serialization.Encoding.DER)


ca_key, leaf_key = ec.generate_private_key(ec.SECP256R1()), ec.generate_private_key(ec.SECP256R1())
CA = cert(name("Example Vendor TPM CA 07"), name("Example Vendor Root"), ca_key, ca_key,
          extra=(x509.BasicConstraints(ca=True, path_length=0),))
# THE CHIP'S OTHER ENDORSEMENT CERTIFICATE (audit 2026-12-18): the Windows helper sends every EKCertStore entry, so the
# ECC certificate rides beside the RSA one and lands at position >= 1. Not a CA, so never served; nor any non-CA.
ecc_key = ec.generate_private_key(ec.SECP256R1())
LEAF2 = cert(name("chip-serial-0042-ecc"), name("Example Vendor TPM CA 07"), ecc_key, ca_key,
             extra=(x509.BasicConstraints(ca=False, path_length=None),))
NOBC = cert(name("chip-serial-0042-nobc"), name("Example Vendor TPM CA 07"), ecc_key, ca_key)
AIA = "http://pki.example.test/ca07.crt"
LEAF = cert(name("chip-serial-0042"), name("Example Vendor TPM CA 07"), leaf_key, ca_key, extra=(
    x509.AuthorityInformationAccess([x509.AccessDescription(AuthorityInformationAccessOID.CA_ISSUERS,
                                                            x509.UniformResourceIdentifier(AIA))]),))
base = os.path.join(os.environ["HOME"], "nado", "refused_ek")


def keep(chain, reason, at, caller=None):
    d = os.path.join(base, hashlib.sha256(chain[0]).hexdigest())
    os.makedirs(d)
    for i, der in enumerate(chain):
        open(os.path.join(d, f"{i}.der"), "wb").write(der)
    json.dump({"reason": reason, "root_reached": "", "chain_len": len(chain),
               "sha256": [hashlib.sha256(c).hexdigest() for c in chain], "at": at, "caller": caller}, open(os.path.join(d, "verdict.json"), "w"))
    return d


check("a missing directory is an empty list", R.summary(base) == [])
keep([LEAF, CA, LEAF2, NOBC], "x5c[1] signature does not verify against its issuer", 200, "net-a")
keep([b"\x30\x03junk", b"\x00" * (R.MAX_CA_BYTES + 1)], "leaf does not parse", 100)
rows = R.summary(base)
check("a CA certificate only one refusal carries is not served (it may belong to one machine)", rows[1]["ca"] == [])
# a second chip of the same vendor CA: now two refusals carry it, so it is a shared vendor CA and is served
leaf3_key = ec.generate_private_key(ec.SECP256R1())
LEAF3 = cert(name("chip-serial-0077"), name("Example Vendor TPM CA 07"), leaf3_key, ca_key)
keep([LEAF3, CA], "x5c[1] signature does not verify against its issuer", 300, "net-b")
# AN ON-DIE CA IS NEVER SERVED, even when two refusals carry it (a part's RSA and ECC keys share their on-die CA)
odca_key = ec.generate_private_key(ec.SECP256R1())
ODCA = cert(name("CSME ADL PTT  01SVN"), name("ODCA 2 CSME P_ADP_S PCH SVN 01"), odca_key, odca_key,
            extra=(x509.BasicConstraints(ca=True, path_length=0),))
for n_, at, who in (("chip-ptt-0001", 400, "net-c"), ("chip-ptt-0002", 500, "net-d")):
    k_ = ec.generate_private_key(ec.SECP256R1())
    keep([cert(name(n_), name("CSME ADL PTT  01SVN"), k_, odca_key), ODCA], "x5c[0] signature does not verify against its issuer", at, who)
rows = R.summary(base)
blob = json.dumps(rows)
check("an on-die CA (CSME/ODCA) is never served, even when two refusals carry it", ODCA.hex() not in blob
      and all(x["ca"] == [] for x in rows[3:]))
check("...while its issuer, a fact about the CA, still is", "CSME ADL PTT" in (rows[3]["leaf"]["issuer"] or ""))

# 0b. ONE NETWORK CANNOT MAKE A CA RECUR (2026-12-19 review): two or more refusals from the same caller, or untagged ones,
# carrying one made-up CA under made-up leaves, never get it served — recurrence counts distinct caller tags, not directories,
# and an untagged sample (origin unknown) counts for nothing
fake_key = ec.generate_private_key(ec.SECP256R1())
FAKE = cert(name("Totally A Vendor TPM CA"), name("Totally A Vendor Root"), fake_key, fake_key,
            extra=(x509.BasicConstraints(ca=True, path_length=0),))
fake_base = os.path.join(os.environ["HOME"], "nado", "refused_ek_fake")
_real_base = base
base = fake_base
for i_, who in enumerate(("net-x", "net-x", "net-x", None, None)):
    k_ = ec.generate_private_key(ec.SECP256R1())
    keep([cert(name(f"fake-{i_}"), name("Totally A Vendor TPM CA"), k_, fake_key), FAKE], "x5c[1] signature does not verify against its issuer", 600 + i_, who)
fr = R.summary(fake_base)
check("a CA carried only by one network's refusals plus untagged ones is not served", FAKE.hex() not in json.dumps(fr)
      and all(x["ca"] == [] for x in fr), [x["ca"] for x in fr])
k_ = ec.generate_private_key(ec.SECP256R1())
keep([cert(name("fake-9"), name("Totally A Vendor TPM CA"), k_, fake_key), FAKE], "x5c[1] signature does not verify against its issuer", 700, "net-y")
check("...and is served once a second network carries it", any(x["ca"] == [FAKE.hex()] for x in R.summary(fake_base)))
check("the caller tag is never served", "net-x" not in json.dumps(R.summary(fake_base)))
base = _real_base

# 1. what is served
check("every refusal is listed, oldest first", [r["at"] for r in rows] == [100, 200, 300, 400, 500], [r["at"] for r in rows])
r = rows[1]
check("the verdict is served", r["reason"].startswith("x5c[1]") and r["chain_len"] == 4)
check("the leaf's issuer and AIA URL are served", "Example Vendor TPM CA 07" in (r["leaf"]["issuer"] or "")
      and r["leaf"]["urls"] == [AIA], r["leaf"])
check("the vendor CA certificate two refusals carry is served byte for byte, in each", r["ca"] == [CA.hex()]
      and rows[2]["ca"] == [CA.hex()])

# 2. what is never served
LEAF_SHA = hashlib.sha256(LEAF).hexdigest()
check("the leaf's bytes appear nowhere in the reply", LEAF.hex() not in blob)
check("the leaf's sha256 (the directory name) appears nowhere", LEAF_SHA not in blob)
check("the leaf's subject appears nowhere", "chip-serial-0042" not in blob and "chip-serial-0077" not in blob
      and "chip-ptt-000" not in blob)
check("a second endorsement certificate (cA=FALSE) is never served", LEAF2.hex() not in blob
      and "chip-serial-0042-ecc" not in blob)
check("a certificate with no basicConstraints is never served", NOBC.hex() not in blob)
check("a CA certificate the walk cannot read is not served (fail closed)", not R._is_vendor_ca(b"\x30\x82\xff"))
check("no entry carries the verdict's per-certificate hashes", all("sha256" not in x for x in rows))

# 3, 4. bounds and an unparseable leaf
check("an oversized 'CA' is not served", rows[0]["ca"] == [])
check("an unparseable leaf costs its facts, not the entry", rows[0]["leaf"] == {"issuer": None, "urls": []}
      and rows[0]["reason"] == "leaf does not parse")
check("the listing is bounded at the directory's own cap", R.MAX_ENTRIES == 200
      and "_REFUSED_EK_MAX = 200" in open(os.path.join(ROOT, "nado.py")).read())

# 4b. read with no x509 library (the node's venv has none): the same facts from the module's own DER walk
check("the module imports no x509 library (the live node's venv carries none)",
      "cryptography" not in open(os.path.join(ROOT, "ops", "refused_ek.py")).read())

# 5. the route
src = open(os.path.join(ROOT, "nado.py")).read()
h = src[src.index("async def refused_ek(request):"):]
h = h[:h.index("\nasync def ")]
check("GET /refused_ek is registered", 'web.get("/refused_ek", refused_ek)' in src)
check("...rate-limited before it reads the disk", h.index("_rate_limited") < h.index("summary"))
check("...serves a cached body, serialised in a worker thread, never on the event loop",
      "body = await asyncio.to_thread(build)" in h and "_resp(" not in h and "json.dumps" in h[h.index("def build"):h.index("asyncio.to_thread(build)")])
t = src[src.index("async def tpm_enrol_id(request):"):]
t = t[:t.index("\nasync def ")]
check("a refused chain is kept off the event loop", "await asyncio.to_thread(_keep_refused_ek," in t
      and "\n            _keep_refused_ek(" not in t)

print("ALL PASS" if not _report.fails else f"{_report.fails} FAILURES")
sys.exit(1 if _report.fails else 0)
