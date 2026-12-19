"""The TPM helper reads every defined index of the EK certificate chain range, and the relay hands back only the path it
verified (apps/nado-tpm-attest/src/tpm.rs ek_chain_indices; nado._path_to_root; #223).

2026-11-13: a Meteor Lake PTT was refused holding its ROM and Kernel CAs while the PTT CA that issued its leaf was not
in what the helper read — the helper read 4 fixed indices of a 256-handle range (TCG EK Credential Profile). That CA is
made on the die and published nowhere, so only the chip can hand it over.
Pins:
  1. the helper asks the chip for every defined index in 0x01C00100-0x01C001FF, keeps the fixed four whatever it
     answers, and never reads past the range (its cargo test, run here);
  2. the relay cuts a verified chain just after the pinned root the kernel reached, so what the client puts on chain
     never carries certificates the walk did not use (consensus caps an ek chain at 8);
  3. a chain without its root (last link signed by a root) and a verdict naming no root come back unchanged;
  4. the helper enrols with the relay's chain only when it LEADS with one of the chip's own certificates, byte for byte —
     a relay cannot have it open an enrolment for another chip's leaf (tray 2.3.34, attestation audit 2026-12-19).
Run: python3 tests/test_the_helper_reads_the_whole_ek_chain_range_and_the_relay_hands_back_only_the_path.py
"""
import os, tempfile
import pwd
REAL_HOME = pwd.getpwuid(os.getuid()).pw_dir   # rustup and cargo live there; the test HOME (ours or the runner's) hides them
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-ek-range-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import sys, ast, hashlib, subprocess
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))

import _harness
_report = _harness.Report()
check = _report.check

# 1. the helper (its own unit test against a fake chip)
HELPER = os.path.join(ROOT, "apps", "nado-tpm-attest")
tpm = open(os.path.join(HELPER, "src", "tpm.rs")).read()
check("ek_chain_extra reads the indices the chip lists, not a fixed four",
      "for index in ek_chain_indices(t)" in tpm and "0x01C0_01FF" in tpm)
env = dict(os.environ, RUSTUP_HOME=os.environ.get("RUSTUP_HOME") or os.path.join(REAL_HOME, ".rustup"),
           CARGO_HOME=os.environ.get("CARGO_HOME") or os.path.join(REAL_HOME, ".cargo"))
r = subprocess.run(["cargo", "test", "--release", "--quiet", "chain_range"], cwd=HELPER, capture_output=True, text=True,
                   env=env)
check("its cargo test passes (an index past the first four is read; a chip that will not list keeps the four)",
      # at least the two range tests: the filter is a substring, and later tests also carry "chain_range" in their names
      r.returncode == 0 and any(int(n) >= 2 for n in __import__("re").findall(r"test result: ok\. (\d+) passed", r.stdout)),
      (r.stdout + r.stderr)[-600:])

# 2, 3. the relay's cut, loaded from nado.py without importing the node
src = open(os.path.join(ROOT, "nado.py")).read()
fn = next(n for n in ast.parse(src).body if isinstance(n, ast.FunctionDef) and n.name == "_path_to_root")
ns = {}
exec(compile(ast.Module([fn], []), "nado.py", "exec"), ns)
cut = ns["_path_to_root"]
leaf, ca, root, extra = b"\x30leaf", b"\x30ca", b"\x30root", b"\x30unused"
R = hashlib.sha256(root).hexdigest()
check("a verified chain is cut just after the root it reached", cut([leaf, ca, root, extra], R) == [leaf, ca, root])
check("...a chain whose last link a root signed comes back whole", cut([leaf, ca], R) == [leaf, ca])
check("...and a verdict naming no root changes nothing", cut([leaf, ca, extra], "") == [leaf, ca, extra])
h = src[src.index("async def tpm_enrol_id(request):"):]
h = h[:h.index("\nasync def ")]
check("tpm_enrol_id hands back the cut chain", h.index("_path_to_root(chain, ek.get(\"root_sha256\"))") < h.index('"chain": [bytes(c).hex() for c in chain]'))

# 4. the relay's chain replaces the chip's own only when it leads with the chip's own certificate
enrol = open(os.path.join(HELPER, "src", "enrol.rs")).read()
_eid = enrol[enrol.index("fn enrol_id("):enrol.index("fn relay_chain_or_own(")]
check("enrol_id takes the relay's chain only through relay_chain_or_own",
      "let out = relay_chain_or_own(chain, verified);" in _eid and "chain.to_vec() } else { verified }" not in _eid)
r4 = subprocess.run(["cargo", "test", "--release", "--quiet", "the_relays_chain_is_used_only_when_it_leads_with"],
                    cwd=HELPER, capture_output=True, text=True, env=env)
check("its cargo test passes (another chip's leaf first, or ours not first, keeps the chip's own bag)",
      r4.returncode == 0 and any(int(n) >= 1 for n in __import__("re").findall(r"test result: ok\. (\d+) passed", r4.stdout)),
      (r4.stdout + r4.stderr)[-600:])

print("ALL PASS" if not _report.fails else f"{_report.fails} FAILURES")
sys.exit(1 if _report.fails else 0)
