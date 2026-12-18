"""A chip's high-range (H-1) RSA-2048 endorsement certificate is counted by the relay and never enrolled.

The app reads the chip's high-range (H-1) RSA-2048 EK certificate beside the enrolment and the relay counts
the verdict (ops/ek_h1_seen, GET /ek_h1_seen); this pins that the measurement:

  1. classifies honestly: none / unreadable / not_certified / same_key / second_certified_key
  2. counts a chip ONCE however often it runs, keeps no certificate, and is bounded
  3. runs only AFTER the low-range chain verified, never fails an enrolment, and is served read-only
  4. never puts the H-1 certificate into the enrolment (the app's own Rust test, and its tpm_enrol payload)
  5. counts a chip only once its enrolment is PROVEN on chain (the chip was present), and never overwrites a counted
     verdict: public EK certificates posted as each other's H-1, or a chip's chain re-posted, steer nothing
  6. the first request for an enrolment id is the one kept (the owner's, made before the enrolment is public); made-up
     enrolments cannot push a pending one out while it can still prove; a borrowed low-range certificate is not counted
     as a second key

Run: python3 tests/test_a_second_endorsement_key_is_counted_never_enrolled.py
"""
import os, pwd, tempfile
_REAL_HOME = pwd.getpwuid(os.getuid()).pw_dir      # the account's toolchain, not the throwaway HOME below
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-ek-h1-")
import atexit, json, re, shutil, subprocess, sys
atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

_fails = []


def check(name, cond, detail=""):
    print(("PASS  " if cond else "FAIL  ") + name + ("" if cond else f"  {detail}"))
    if not cond:
        _fails.append(name)


from ops import ek_h1_seen as h1

home = tempfile.mkdtemp(dir=os.environ["HOME"])
L1 = [b"\x30\x82leaf", b"\x30\x82issuer"]
seen = []


PROVEN = set()


def note(home_, ident, *a):
    """a measurement for an enrolment that the chain then proves (section 5 tests the ones it never proves)"""
    eid = ("%032x" % abs(hash(("e", ident))))[:32]
    PROVEN.add(eid)
    return h1.note(home_, ident, *a, enrol_id=eid)


def summary(home_):
    return h1.summary(home_, lambda e: e in PROVEN)


def verify(verdict):
    def v(chain):
        seen.append(chain)
        return verdict
    return v


# 1. classification
r = note(home, "id-a", "IFX", None, L1, verify({"ok": True}))
check("1a. a chip with no H-1 certificate is counted as none", r == {"mfr": "IFX", "h1": "none"}, r)
check("1b. ...and the kernel is not even asked", seen == [], seen)
r = note(home, "id-b", "IFX", "zz", L1, verify({"ok": True}))
check("1c. a certificate that is not hex is unreadable", r["h1"] == "unreadable", r)
r = note(home, "id-c", "IFX", "ab" * (h1.MAX_CERT_HEX), L1, verify({"ok": True}))
check("1d. an oversized certificate is unreadable, never parsed", r["h1"] == "unreadable", r)
r = note(home, "id-d", "STM", "3082aa", L1, verify({"ok": False, "reason": "x5c[0] signature"}))
check("1e. an H-1 that does not chain to a pinned root is not_certified", r["h1"] == "not_certified", r)
check("1f. ...and it was offered the low-range chain's issuers", seen[-1] == [bytes.fromhex("3082aa"), L1[1]], seen[-1])
r = note(home, "id-e", "STM", "3082bb", L1, verify({"ok": True, "ek_identity": "id-e"}))
check("1g. the same key's certificate stored twice is same_key, not a second identity", r["h1"] == "same_key", r)
r = note(home, "id-f", "NTC", "3082cc", L1, verify({"ok": True, "ek_identity": "id-OTHER"}))
check("1h. a vendor-certified second key is the finding", r["h1"] == "second_certified_key", r)

# real kernel, real refusal (no stub): a malformed H-1 is not_certified and nothing throws
try:
    from ops import attest_native as an
    r = note(home, "id-g", "IFX", "3082ffff", L1, lambda c: an.verify_ek(c, 1757548800))
    check("1i. the real kernel refuses a malformed H-1 and the row says not_certified", r["h1"] == "not_certified", r)
except ImportError as e:
    print(f"SKIP  1i. native attest kernel not built here ({e})")

# 2. once per chip, no certificate kept, bounded
note(home, "id-f", "NTC", "3082cc", L1, verify({"ok": True, "ek_identity": "id-OTHER"}))
s = summary(home)
check("2a. a chip run twice is one chip", s["second_certified_key"] == 1, s)
raw = open(os.path.join(home, "ek_h1_seen.json")).read()
check("2b. the file holds no certificate bytes and no identity in the clear",
      "3082cc" not in raw and "id-OTHER" not in raw and '"id-f"' not in raw, raw[:200])
check("2c. the summary counts every chip once and every class", s["chips_measured"] == s["none"] + s["unreadable"]
      + s["not_certified"] + s["same_key"] + s["second_certified_key"] and s["unreadable"] == 2 and s["same_key"] == 1, s)
check("2d. the summary names the vendor of a second key", s["second_key_by_manufacturer"] == {"NTC": 1}, s)
check("2e. no identity means no row", note(home, "", "IFX", None, L1, verify({})) is None)
small = tempfile.mkdtemp(dir=os.environ["HOME"])
h1.MAX_CHIPS, _old = 2, h1.MAX_CHIPS
for i in range(5):
    note(small, f"chip-{i}", "IFX", None, L1, verify({}))
check("2f. the file is bounded", summary(small)["chips_measured"] == 2, summary(small))
h1.MAX_CHIPS = _old

# 5. counted only once the enrolment is proven; a counted verdict is never overwritten
h5 = tempfile.mkdtemp(dir=os.environ["HOME"])
# two REAL chips' public certificates, each posted as the other's H-1, for enrolments nobody can prove without the chips
h1.note(h5, "chip-X", "IFX", "3082dd", L1, verify({"ok": True, "ek_identity": "chip-Y"}), enrol_id="f" * 32)
h1.note(h5, "chip-Y", "IFX", "3082ee", L1, verify({"ok": True, "ek_identity": "chip-X"}), enrol_id="e" * 32)
s5 = h1.summary(h5, lambda e: False)
check("5a. certificates posted for enrolments never proven count nothing", s5["chips_measured"] == 0
      and s5["second_certified_key"] == 0 and s5["pending"] == 2, s5)
check("5b. the relay's own summary has no way to count without the proof", h1.summary(h5)["chips_measured"] == 0)
# the real chip X runs: its enrolment is proven, and the forged pending row does not ride along
h1.note(h5, "chip-X", "IFX", None, L1, verify({}), enrol_id="a" * 32)
s5 = h1.summary(h5, lambda e: e == "a" * 32)
check("5c. a chip counts from the enrolment it PROVED, not from a stranger's posting", s5["chips_measured"] == 1
      and s5["none"] == 1 and s5["second_certified_key"] == 0, s5)
h1.note(h5, "chip-X", "IFX", "3082dd", L1, verify({"ok": True, "ek_identity": "chip-Y"}), enrol_id="b" * 32)
s5 = h1.summary(h5, lambda e: True)
check("5d. a counted verdict is never overwritten by a later posting, even one whose enrolment proves",
      s5["none"] == 1 and s5["chips_measured"] == 2
      and s5["another_chips_key"] == 1 and s5["second_certified_key"] == 0, s5)   # Y's "H-1" is X's own certificate (6e)
check("5e. a measurement with no enrolment id records nothing",
      h1.note(h5, "chip-Z", "IFX", None, L1, verify({})) is None and h1.summary(h5, lambda e: True)["pending"] == 0)
for i in range(h1.MAX_PENDING + 5):
    h1.note(h5, "chip-W", "IFX", None, L1, verify({}), enrol_id="%032x" % i)
rows = json.load(open(os.path.join(h5, "ek_h1_seen.json")))
check("5f. a chip keeps at most MAX_PENDING pending measurements", max(len(r.get("pending") or []) for r in rows.values())
      <= h1.MAX_PENDING)

# 6. first word per enrolment; no eviction while it can prove; a borrowed certificate is not a second key
h6 = tempfile.mkdtemp(dir=os.environ["HOME"])
OWN6 = "1" * 32
h1.note(h6, "chip-P", "IFX", None, L1, verify({}), enrol_id=OWN6, now=1000)          # the owner, before it is public
r = h1.note(h6, "chip-P", "IFX", "3082dd", L1, verify({"ok": True, "ek_identity": "chip-Q"}), enrol_id=OWN6, now=1100)
s6 = h1.summary(h6, lambda e: e == OWN6)
check("6a. a later request for the same enrolment changes nothing: the owner's verdict counts",
      r is None and s6["none"] == 1 and s6["second_certified_key"] == 0, (r, s6))
h6b = tempfile.mkdtemp(dir=os.environ["HOME"])
h1.note(h6b, "chip-P", "IFX", None, L1, verify({}), enrol_id=OWN6, now=1000)
for i in range(h1.MAX_PENDING * 2):                                                     # made-up AIKs, same chip
    h1.note(h6b, "chip-P", "IFX", "3082dd", L1, verify({"ok": True, "ek_identity": "chip-Q"}),
            enrol_id="%032x" % (0xabc000 + i), now=1200 + i)
s6 = h1.summary(h6b, lambda e: e == OWN6)
check("6b. made-up enrolments for the same chip cannot push the owner's pending entry out while it can still prove",
      s6["none"] == 1 and s6["chips_measured"] == 1, s6)
h6c = tempfile.mkdtemp(dir=os.environ["HOME"])
for i in range(h1.MAX_PENDING):
    h1.note(h6c, "chip-R", "IFX", None, L1, verify({}), enrol_id="%032x" % (0xd000 + i), now=1000)
late = "%032x" % 0xeeee
r = h1.note(h6c, "chip-R", "IFX", None, L1, verify({}), enrol_id=late, now=1000 + h1.PENDING_KEEP_S + 1)
check("6c. a full list still takes a new measurement once its oldest is past any enrolment's life",
      r is not None and h1.summary(h6c, lambda e: e == late)["chips_measured"] == 1, r)
h6d = tempfile.mkdtemp(dir=os.environ["HOME"])
for i in range(h1.MAX_PENDING):
    h1.note(h6d, "chip-S", "IFX", None, L1, verify({}), enrol_id="%032x" % (0xf000 + i), now=1000)
first = "%032x" % 0xf000
h1.note(h6d, "chip-S", "IFX", None, L1, verify({}), enrol_id="%032x" % 0xf999,
        now=1000 + h1.PENDING_KEEP_S + 1, proven=lambda e: e == first)
check("6d. a proven entry is counted before anything could evict it",
      h1.summary(h6d)["chips_measured"] == 1, json.load(open(os.path.join(h6d, "ek_h1_seen.json"))))
for order in ("borrower-first", "lender-first"):
    h6e = tempfile.mkdtemp(dir=os.environ["HOME"])
    lend = lambda: h1.note(h6e, "chip-L", "IFX", None, L1, verify({}), enrol_id="c" * 32, now=1000)
    borrow = lambda: h1.note(h6e, "chip-B", "IFX", "3082dd", L1, verify({"ok": True, "ek_identity": "chip-L"}),
                             enrol_id="d" * 32, now=1000)
    (borrow(), lend()) if order == "borrower-first" else (lend(), borrow())
    s6 = h1.summary(h6e, lambda e: True)
    check(f"6e. another chip's low-range certificate posted as H-1 is another_chips_key, not a second key ({order})",
          s6["second_certified_key"] == 0 and s6["another_chips_key"] == 1, s6)
h6f = tempfile.mkdtemp(dir=os.environ["HOME"])
with open(os.path.join(h6f, "ek_h1_seen.json"), "w") as f:                               # a file written before this change
    json.dump({h1._chip_key("chip-O"): {"mfr": "IFX", "pending": [["9" * 32, "none"]]}}, f)
check("6f. pending entries in the earlier two-field form still count once proven",
      h1.summary(h6f, lambda e: e == "9" * 32)["none"] == 1)

# 3. the relay's wiring
src = open(os.path.join(ROOT, "nado.py")).read()
fn = src[src.index("async def tpm_enrol_id("):src.index("async def ek_h1_seen(")]
i_ok, i_note, i_ret = fn.index("_path_to_root(chain"), fn.index("_h1.note"), fn.index('return _resp({"id"')
check("3a. the count runs only after the low-range chain verified and was pathed", i_ok < i_note < i_ret)
blk = fn[fn.index('if "ek_h1" in body'):i_ret]
check("3b. a failed measurement never fails the enrolment", "except Exception" in blk, blk[-300:])
check("3c. the enrolment id and the chain returned never include the H-1 certificate",
      "ek_h1" not in fn[i_ret:fn.index("except KeyError")])
check("3d. /ek_h1_seen is served, read-only", 'web.get("/ek_h1_seen", ek_h1_seen)' in src)
fn2 = src[src.index("def _ek_h1_proven("):src.index("async def register_challenge(")]
check("3e. the relay passes the enrolment id it hands back, and serves counts only from PROVEN enrolments",
      "_te.enrol_id(_cid, str(identity), _te.aik_name_hex(pub)), _ek_h1_proven)" in blk and '"proven"' in fn2
      and "_h1.summary, _home(), _ek_h1_proven" in fn2)

# 4. the app: H-1 is read for the count only
enrol = open(os.path.join(ROOT, "apps/nado-tpm-attest/src/enrol.rs")).read()
m = re.search(r'let data = json!\(\{"ek": hexed\(&chain\)[^;]*;', enrol)
check("4a. the tpm_enrol transaction's data carries no H-1 certificate", m and "h1" not in m.group(0), m and m.group(0))
check("4b. the id request always sends ek_h1 (null when none)", '"ek_h1": h1.map(tx::hex)' in enrol)
env = dict(os.environ, HOME=_REAL_HOME, PATH=os.environ.get("PATH", "") + ":" + os.path.join(_REAL_HOME, ".cargo/bin"))
try:
    p = subprocess.run(["cargo", "test", "--release", "the_high_range_certificate"], cwd=os.path.join(ROOT, "apps/nado-tpm-attest"),
                       env=env, capture_output=True, text=True, timeout=1500)
    out = p.stdout + p.stderr
    check("4c. the app's Rust test: ek_chain never reads H-1, ek_h1_cert does",
          p.returncode == 0 and "the_high_range_certificate_is_measured_but_never_enrolled ... ok" in out, out[-800:])
except FileNotFoundError:
    print("SKIP  4c. no cargo here")

print("ALL PASS" if not _fails else f"FAILED: {_fails}")
sys.exit(1 if _fails else 0)
