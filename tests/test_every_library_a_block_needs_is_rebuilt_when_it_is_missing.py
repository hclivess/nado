"""Every native library that block validation loads is one the node rebuilds by itself, and reports when it is missing.

2026-12-28: a fleet node lost its built libraries. It rebuilt the four REQUIRED crates without help and never
native/stwo_settle, which was still listed as optional although blocks have carried settlement proofs since 809400. It
reported native.ok = true and stopped at the next settle, refusing a block every other node held.

Pins: (1) every binding that loads a crate through native_guard names a crate in ops/self_update._CRATES; (2) a node
whose settlement verifier is missing lists it as missing (what loops/message_loop rebuilds) and is not native.ok.
Run: python3 tests/test_every_library_a_block_needs_is_rebuilt_when_it_is_missing.py
"""
import _harness
_harness.isolate("nado-test-needed-libs-")
import glob, os, re, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from ops import self_update as SU

T = _harness.Report()

loaded = {}
for path in glob.glob(os.path.join(ROOT, "*.py")) + glob.glob(os.path.join(ROOT, "execnode", "*.py")) \
        + glob.glob(os.path.join(ROOT, "ops", "*.py")):
    if os.path.basename(path) in ("self_update.py", "native_guard.py"):
        continue
    for name in re.findall(r"libnado_(\w+)\.so", open(path, encoding="utf8").read()):
        loaded.setdefault("native/" + name, os.path.relpath(path, ROOT))
T.check("the scan finds the bindings", {"native/stwo_js", "native/stwo_settle"} <= set(loaded), loaded)
for crate, where in sorted(loaded.items()):
    T.check(f"{crate} (loaded by {where}) is a required crate", crate in SU._CRATES, SU._CRATES)

repo = tempfile.mkdtemp(prefix="nado-needed-", dir=os.environ["HOME"])
for crate in SU._CRATES:
    os.makedirs(os.path.join(repo, crate, "target", "release"))
    if crate != "native/stwo_settle":
        open(os.path.join(repo, crate, "target", "release", f"libnado_{os.path.basename(crate)}.so"), "w").write("built")
SU._REPO_DIR = repo
T.check("a missing settlement verifier is on the list the node rebuilds", SU._missing_required_libs() == ["native/stwo_settle"],
        SU._missing_required_libs())
SU._NATIVE_REPORT[:] = [0, None]
T.check("and /status does not call that node's libraries ok", SU.native_report(max_age=0)["ok"] is False)
T.done()
