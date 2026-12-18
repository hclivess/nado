"""THE TPM HELPER NEVER VOUCHES FOR AN ADDRESS IN ITS FILENAME (2026-12-18 audit).

The standalone enrolment helper (apps/nado-tpm-attest) used to read a hex address out of its own filename
(`nado-tpm-enrol-<addr>.exe`) and make the chip certify THAT identity on a double-click, with no prompt. A genuine
binary renamed by someone else therefore spent a stranger's chip on the renamer's identity, and the chip then stayed
with it while it was live (TPM_EK_GUARD_HEIGHT). Pinned:
  1. enrol.rs has no filename reader (no address_from_filename, no strip of the `nado-tpm-enrol-` prefix);
  2. run_auto takes the vouch address from --vouch alone, and says so when none is given;
  3. the invariant comment names this test, so a regression is found where it would be written;
  4. /download_enrol never serves the retired helper (it hands out the one NADO app).
Static checks only: nothing is imported, nothing is built.
Run: python3 tests/test_the_tpm_helper_never_vouches_for_an_address_in_its_filename.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-tpm-filename-")
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
import _harness
_report = _harness.Report()
check = _report.check

src = open(os.path.join(ROOT, "apps", "nado-tpm-attest", "src", "enrol.rs")).read()
code = "\n".join(l.split("//", 1)[0] for l in src.splitlines())      # comments may name the old channel

check("1. enrol.rs reads no address from its own filename",
      "address_from_filename" not in code and "strip_prefix(\"nado-tpm-enrol-\")" not in code
      and "file_stem" not in code)
m = re.search(r"let \(vouch_for, source\) = match (\w+) \{(.*?)\};", code, re.S)
check("2. the vouch address comes from --vouch alone", bool(m) and m.group(1) == "vouch_override"
      and "from --vouch on the command line" in m.group(2) and "NO ADDRESS GIVEN" in m.group(2))
check("3. the invariant comment names this test",
      "NO ADDRESS FROM THE FILENAME" in src
      and "test_the_tpm_helper_never_vouches_for_an_address_in_its_filename.py" in src)
nado = open(os.path.join(ROOT, "nado.py")).read()
d = nado[nado.index("async def download_enrol"):]
d = d[:d.index("\nasync def ") if "\nasync def " in d[1:] else len(d)]
check("4. /download_enrol serves the NADO app, never an address-named helper",
      'name = "nado-tray.exe" if want == "win" else "nado-tray-linux"' in d and "nado-tpm-enrol-" not in d)
_report.done()
