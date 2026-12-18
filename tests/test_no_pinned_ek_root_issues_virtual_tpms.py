"""NO PINNED EK ROOT ISSUES VIRTUAL TPMS — the chain walk is what refuses a virtual TPM.

A chip enrolment's endorsement certificate names its TPM maker (native/attest/src/ek.rs), and a comment there said the
caller refuses virtual TPMs by that value. No caller does (2026-12-18 audit). What refuses a virtual TPM (Azure, Google
Cloud, VMware, Hyper-V, swtpm) is the chain walk: its endorsement certificate is issued by its platform's own CA, and
every pinned EK root is a physical chip vendor's. Measured from protocol.py's source (no node import):
  1. every fingerprint in DEVICE_ATTEST_EK_ROOTS and its _V2/_V3/_V4 additions is labelled with a physical TPM vendor
     (AMD, Intel, Nuvoton, Infineon, ST), and none with a virtual-TPM platform;
  2. ek.rs no longer claims a caller check that does not exist, and carries the invariant: a root that also issues
     virtual TPMs needs a manufacturer check before it is pinned.
Run: python3 tests/test_no_pinned_ek_root_issues_virtual_tpms.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-ek-roots-physical-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

passed = failed = 0


def ok(c, m, detail=""):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m + (f"\n       {detail}" if detail and not c else ""))


src = open(os.path.join(ROOT, "protocol.py"), encoding="utf-8").read()
roots = []
for name in ("DEVICE_ATTEST_EK_ROOTS", "DEVICE_ATTEST_EK_ROOTS_V2", "DEVICE_ATTEST_EK_ROOTS_V3", "DEVICE_ATTEST_EK_ROOTS_V4"):
    m = re.search(r"^%s = frozenset\(\((.*?)^\)\)" % name, src, re.M | re.S)
    ok(m is not None, f"protocol.py defines {name}")
    if m:
        roots += re.findall(r'"([0-9a-f]{64})",\s*#\s*(.*)', m.group(1))
PHYSICAL = re.compile(r"^(AMD|Intel|Nuvoton|Infineon|STM|STSAFE)\b")
VIRTUAL = re.compile(r"microsoft|azure|google|gcp|amazon|aws|vmware|hyper-v|swtpm|virtual|vtpm", re.I)
ok(len(roots) >= 12, f"1a. the pinned EK roots were all read ({len(roots)})")
bad = [(fp[:12], c) for fp, c in roots if not PHYSICAL.match(c) or VIRTUAL.search(c)]
ok(not bad, "1b. every pinned EK root is a physical TPM vendor's, none a virtual-TPM platform's", bad)

ek = open(os.path.join(ROOT, "native", "attest", "src", "ek.rs"), encoding="utf-8").read()
ok("The caller refuses virtual TPMs by this value" not in ek and "No caller refuses by this value" in ek
   and "tests/test_no_pinned_ek_root_issues_virtual_tpms.py" in ek,
   "2. ek.rs says the manufacturer is reported, not judged, and names this test at its invariant")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
