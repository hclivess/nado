"""ONLY A SEED IS TRUSTED, AND AN ALLOWED KEY IS NEVER QUIETLY REPLACED (2026-12-17 third review).

1. The TPM helper's relay for a run, and the relay confirming a registration, come from the compiled-in seeds only.
   /peers is one seed's word: twenty addresses it listed, all claiming one height, outvoted the rest in the median.
   Peers stay in the proof broadcast, where every relay re-verifies what it is handed.
2. The desktop renewer's key file: a read failure is an error (never a new key the chain has not allowed), a file that
   is not a key is moved aside (never deleted), and every write is owner-only (even over a looser file) and atomic.
Run: python3 tests/test_only_a_seed_is_trusted_and_an_allowed_key_is_never_quietly_replaced.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-seed-key-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
import _harness
_report = _harness.Report()
check = _report.check


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


e = src("apps/nado-tpm-attest/src/enrol.rs")
fn = lambda name: e[e.index(f"fn {name}("):][:e[e.index(f"fn {name}("):].index("\n}\n")]
# seeds() is DEFAULT_RELAYS less an https entry a build without TLS cannot dial (2026-12-18)
check("seeds() is the compiled-in list and nothing learned", "DEFAULT_RELAYS.iter()" in fn("seeds") and "relay_candidates()" not in fn("seeds"))
check("the run's relay is chosen among the seeds only",
      "seeds()" in fn("pick_relay") and "relay_candidates()" not in fn("pick_relay"))
check("a registration is confirmed by a seed only",
      "seeds()" in fn("present_on_chain") and "relay_candidates()" not in fn("present_on_chain"))
check("the invariant is written at the site", "ONLY THE COMPILED-IN SEEDS ARE CANDIDATES HERE" in e)
rs = src("apps/nado-renew/src/lib.rs")
keys = rs[rs.index("fn renew_keys_at("):][:1600]
check("a key file that cannot be read is an error, not a new key",
      "ErrorKind::NotFound => {}" in keys and "Err(e) => return Err(" in keys)
check("a file that is not a key is moved aside, never deleted",
      'fs::rename(&p, d.join(format!("renew-key.unreadable-{t}")))' in keys and "remove_file(&p)" not in keys)
wp = rs[rs.index("fn write_private("):][:900]
check("every key write is owner-only, even over a looser file, and atomic",
      "create_new(true).mode(0o600)" in wp and "set_permissions(fs::Permissions::from_mode(0o600))" in wp
      and "fs::rename(&tmp, p)" in wp)
check("its cargo test runs the cases", "fn the_allowed_key_is_kept_unless_its_file_is_not_a_key()" in rs)
_report.done()
