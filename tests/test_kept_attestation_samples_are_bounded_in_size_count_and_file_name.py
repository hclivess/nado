"""KEPT ATTESTATION SAMPLES ARE BOUNDED IN SIZE, COUNT AND FILE NAME.

device_attest.store_sample keeps a full statement on disk for the kernel's test vectors, from an unauthenticated
endpoint. It kept everything: any size, any number of files, and a file name built from the sender's own fmt and aaguid
(2026-12-17 audit). Real samples are under 7.3 KB (2,493 measured). Pinned here, by running it:
  1. a sample over SAMPLE_MAX_BYTES is not kept;
  2. once SAMPLE_MAX_FILES are kept, no more are;
  3. fmt and aaguid reach the file name only as [A-Za-z0-9-], so no sample can name a path outside the store.
Run: python3 tests/test_kept_attestation_samples_are_bounded_in_size_count_and_file_name.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-samples-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from ops import device_attest as DA
from ops.data_ops import get_home

passed = failed = 0


def ok(c, m, detail=""):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m + ("" if c else f"  {detail}"))


d = os.path.join(get_home(), "index", "device_attest")
ok(get_home().startswith(os.environ["HOME"]), "the store is under this test's own HOME", get_home())

n = DA.store_sample({"fmt": "packed", "auth_data": {"aaguid": "abcd1234ef"}}, {"att": "A" * 5000})
ok(n and os.path.isfile(os.path.join(d, n)), "a real-sized sample is kept", n)
ok(DA.store_sample({"fmt": "packed"}, {"att": "A" * DA.SAMPLE_MAX_BYTES}) == "", "a sample over the byte cap is not kept")

n = DA.store_sample({"fmt": "../../../etc/x", "auth_data": {"aaguid": "/../.."}}, {"att": "A"})
ok(n and "/" not in n and ".." not in n.replace(".json", ""), "a path in fmt or aaguid never reaches the file name", n)
ok(n and os.path.dirname(os.path.realpath(os.path.join(d, n))) == os.path.realpath(d), "the file lands in the store", n)
ok(DA.store_sample({"fmt": "x" * 500}, {"att": "A"}).split("_")[1] == "x" * 24, "fmt is cut to 24 characters")

saved = DA.SAMPLE_MAX_FILES
DA.SAMPLE_MAX_FILES = len(os.listdir(d)) + 1
try:
    ok(DA.store_sample({"fmt": "tpm"}, {"att": "B"}) != "", "the store takes samples up to its file cap")
    ok(DA.store_sample({"fmt": "tpm"}, {"att": "C"}) == "", "and none past it")
finally:
    DA.SAMPLE_MAX_FILES = saved
ok(DA.SAMPLE_MAX_BYTES >= 7_300 * 2 and DA.SAMPLE_MAX_FILES * DA.SAMPLE_MAX_BYTES <= 200_000_000,
   "the caps keep real samples (≤ 7.3 KB) and bound the disk")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
