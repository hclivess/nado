"""A STARK PROVES SHA-256 COMPRESSIONS, AND REFUSES A TAMPERED TRACE (research/sigproof, doc/signature-proofs.md).

The signature-proof circuit (shadow only: nothing in consensus reads it) is built on one SHA-256 component, every word
as 32 bit columns, one round per row. Its Rust tests, run here:

  native (stable, no prover):
    1. the compression the trace evaluates is the sha2 crate's (SHA-256("abc"));
    2. the circuit's layout computes slh_verify_internal for SLH-DSA-SHA2-128f exactly as the slh-dsa crate (the one
       native/pqsig verifies with) on real signatures, and refuses the same forgeries: one flipped byte in R, FORS,
       a WOTS+ chain, an XMSS auth path and the last byte; another message; another key;
    3. compression by compression it matches a byte-level FIPS 205 oracle (the FORS key, every layer's root);
  prover (nightly-2026-01-15, as native/stwo_js):
    4. random compressions prove and verify, inputs and outputs public;
    5. the verifier refuses a wrong public output and a wrong public input; a flipped bit of a, e, W, a Sigma helper
       or a carry has no proof (Stwo's prover: ConstraintsNotSatisfied) or is refused; another layout's preprocessed
       columns are refused;
    6. a real signature's wiring balances (every value read is the value written, PK.root included) and a forgery's
       does not, exactly at PK.root.

SKIPS (with a SKIP line) when this machine has no stable cargo, or (4-6) no nightly-2026-01-15.

Run: python3 tests/test_a_stark_proves_sha256_compressions_and_refuses_a_tampered_trace.py
"""
import os
import sys
import tempfile

_REAL_HOME = os.path.expanduser("~")          # the rustup / cargo homes, read BEFORE the throwaway HOME below
_T = tempfile.mkdtemp(prefix="nado-test-sigproof-sha-")
os.environ["HOME"] = _T
import atexit, shutil; atexit.register(shutil.rmtree, _T, ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(_T, "exec_state")
os.environ["NADO_EXEC_DA"] = os.path.join(_T, "exec_da")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tests._sigproof_build import cargo_test, passed

import _harness
_report = _harness.Report()
check = _report.check

r = cargo_test(_REAL_HOME, prover=False)
if r is None:
    print("SKIP  no stable cargo on this machine")
    sys.exit(0)
ok, log = r
check("1. the trace's compression is the sha2 crate's", passed(log, "the_compression_is_sha256"), log[-3000:])
check("2. the layout is slh_verify_internal: real signatures verify, every forgery is refused, as the slh-dsa crate",
      passed(log, "the_layout_computes_slh_verify_exactly_as_the_reference_does"), log[-3000:])
check("3. compression by compression it is the byte-level FIPS 205 oracle",
      passed(log, "the_layout_matches_the_direct_oracle_compression_by_compression")
      and passed(log, "the_direct_oracle_is_the_reference"), log[-3000:])
check("...and the verifier builds on stable Rust without Stwo's prover", ok, log[-3000:])

r = cargo_test(_REAL_HOME, prover=True)
if r is None:
    print("SKIP  4-6: no nightly-2026-01-15 toolchain on this machine (Stwo's prover needs it)")
    _report.done()
ok, log = r
check("4. random compressions prove and verify, as the sha2 crate computes them",
      passed(log, "the_sha256_component_proves_random_compressions_as_the_sha2_crate_computes_them"), log[-3000:])
check("5. a wrong output, a wrong input, a tampered trace and another layout's columns are refused",
      passed(log, "the_sha256_component_refuses_a_wrong_output_and_a_tampered_trace"), log[-3000:])
check("6. a signature's wiring balances, a forgery's does not (at PK.root)",
      passed(log, "the_signature_wiring_balances_for_a_valid_signature_and_not_for_a_forgery")
      and passed(log, "the_wiring_balances_for_standalone_compressions"), log[-3000:])
_report.done()
