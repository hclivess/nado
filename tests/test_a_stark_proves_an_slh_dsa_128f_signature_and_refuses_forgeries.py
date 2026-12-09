"""A STARK PROVES AN SLH-DSA-SHA2-128F SIGNATURE, AND REFUSES FORGERIES (research/sigproof, doc/signature-proofs.md).

Shadow only: nothing in consensus reads these proofs. Pinned, on real signatures made by the slh-dsa crate (the one
native/pqsig verifies with), with the whole of slh_verify_internal in the circuit (12,076 SHA-256 compressions):

  1. a valid signature proves, and the proof verifies for its (pk, message, R);
  2. the same proof is refused for another message, another key and another R;
  3. a forged signature (one flipped byte deep in the hypertree) has no proof from the honest prover, and a cheating
     prover that proves the forgery's computation anyway, claiming the real PK.root, is refused;
  4. two signatures by two keys prove together and are bound to their own keys (swapped statements are refused).

Each full proof takes ~30 s and ~5 GB here (two: ~10 GB), at a fast test configuration (the AIR's soundness, not
the production security level; the measured production numbers are in the doc).

SKIPS (with a SKIP line) when this machine has no nightly-2026-01-15 toolchain.

Run: python3 tests/test_a_stark_proves_an_slh_dsa_128f_signature_and_refuses_forgeries.py
"""
import os
import sys
import tempfile

_REAL_HOME = os.path.expanduser("~")          # the rustup / cargo homes, read BEFORE the throwaway HOME below
_T = tempfile.mkdtemp(prefix="nado-test-sigproof-slh-")
os.environ["HOME"] = _T
import atexit, shutil; atexit.register(shutil.rmtree, _T, ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(_T, "exec_state")
os.environ["NADO_EXEC_DA"] = os.path.join(_T, "exec_da")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tests._sigproof_build import cargo_test, passed

import _harness
_report = _harness.Report()
check = _report.check

r = cargo_test(_REAL_HOME, prover=True, args=["--", "--ignored", "--test-threads", "1"], timeout=5400)
if r is None:
    print("SKIP  no nightly-2026-01-15 toolchain on this machine (Stwo's prover needs it)")
    sys.exit(0)
ok, log = r
check("1-3. a signature proves and verifies; another message, key or R, and a forgery, are refused",
      passed(log, "a_signature_is_proven_and_a_forgery_is_not"), log[-3000:])
check("4. two signatures prove together, each bound to its own key",
      passed(log, "two_signatures_are_proven_together_and_bound_to_their_own_keys"), log[-3000:])
_report.done()
