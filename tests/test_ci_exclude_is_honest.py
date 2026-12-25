"""CI moves a test, it never drops one (tests/ci_exclude.txt, scripts/run_tests.sh NADO_TEST_EXCLUDE,
.github/workflows/ci.yml).

WHY (2026-09-30, the CI the operator asked for). Every push runs the suite on GitHub without the Rust kernels, so the
tests that need them or prove for hours are excluded there — and an exclusion list is where coverage goes to die
quietly. These pins keep it honest: every line names a test that exists and says why; the runner prints each exclusion
with its reason instead of hiding it; and the workflow's native job runs exactly the excluded tests.

Run: python3 tests/test_ci_exclude_is_honest.py
"""
import _harness
_harness.own_tmp("nado-test-")
import os, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import _harness
_report = _harness.Report()
check = _report.check


rows = [l.split(None, 1) for l in open(os.path.join(ROOT, "tests", "ci_exclude.txt")) if l.strip() and not l.startswith("#")]
missing = [r[0] for r in rows if not os.path.exists(os.path.join(ROOT, "tests", r[0] + ".py"))]
check("every excluded test exists (a renamed test must not leave a dead line that hides nothing)", not missing, missing)
check("every exclusion gives its reason", all(len(r) == 2 and len(r[1].strip()) > 10 for r in rows),
      [r[0] for r in rows if len(r) < 2])
check("no test is excluded twice", len({r[0] for r in rows}) == len(rows))

wf = open(os.path.join(ROOT, ".github", "workflows", "ci.yml")).read()
check("the per-push suite uses the exclusion list", "NADO_TEST_EXCLUDE=tests/ci_exclude.txt" in wf)
check("the native job runs exactly the excluded tests but the [box] ones",
      "grep -v '^#' tests/ci_exclude.txt" in wf and '$2 != "[box]"' in wf and "cargo build --release" in wf)
# 2026-12-22: the suite was red on every push for weeks, with 23 failures that were all the runner's: no git history, no
# kernels, no Rust toolchain where the test looked. A suite that is always red says nothing about a push.
suite = wf[wf.index("\n  suite:"):wf.index("\n  native:")]
native = wf[wf.index("\n  native:"):]
check("both jobs clone the whole history (tests read an old commit's rules)",
      "fetch-depth: 0" in suite and "fetch-depth: 0" in native)
check("the suite has the kernels every node has",
      "for d in native/mldsa44 native/attest native/pqsig" in suite and "cargo build --release" in suite)
check("...and the Android app's jars, pinned by hash", "sha256sum -c -" in suite)
check("...which one refusing server cannot withhold: cached, and a second source",
      "path: ~/.nado-android" in suite and "repo1.maven.org" in suite and "maven-central.storage-download" in suite)
check("...and what the Linux tray app compiles against", "libgtk-3-dev" in suite)
runner = open(os.path.join(ROOT, "scripts", "run_tests.sh")).read()
check("a test in its throwaway HOME is told where the real Rust toolchain is",
      'RUSTUP_HOME=${RUSTUP_HOME:-$HOME/.rustup}' in runner
      and any(l.lstrip().startswith("env -i ") and " $rust $flags " in l for l in runner.replace("\\\n", " ").splitlines()))
box = [r[0] for r in rows if r[1].startswith("[box]")]
check("only tests that judge the machine they run on are [box] (timing, the node's own install)",
      set(box) <= {"test_da_encode_matrix", "test_updatability"}, box)

# the runner prints an exclusion with its reason and does not run the test
d = tempfile.mkdtemp(prefix="nado-test-ciex-")
ex = os.path.join(d, "ex.txt")
open(ex, "w").write("test_ci_exclude_is_honest  a reason long enough to be read\n")
r = subprocess.run(["bash", os.path.join(ROOT, "scripts", "run_tests.sh"), "tests/test_ci_exclude_is_honest.py"],
                   cwd=ROOT, capture_output=True, text=True, timeout=120,
                   env=dict(os.environ, NADO_TEST_EXCLUDE=ex, PY=sys.executable))
check("the runner lists an excluded test as EXCLUDED with its reason, and runs nothing for it",
      "EXCLUDED" in r.stdout and "a reason long enough to be read" in r.stdout and "0 ok" in r.stdout, r.stdout[-400:])
import shutil; shutil.rmtree(d, ignore_errors=True)
print("ALL PASS — CI moves a test, it never drops one" if not _report.fails else f"{_report.fails} FAILURES")
sys.exit(1 if _report.fails else 0)
