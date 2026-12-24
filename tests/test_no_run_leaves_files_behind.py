"""NO TEST, TESTNET OR SERVICE LEAVES ITS FILES BEHIND, KILLED OR NOT (2026-12-23: 25 GB of our homes in /tmp).

Three leaks: tests run by hand made a home nothing removed; scripts/run_tests.sh kept all ~950 homes when one test failed;
a service stopped by systemd (SIGTERM) skipped its atexit removal. Pins, on scripts/temp_home.py and the real runner:
  1. a program that exits takes its home AND everything it created with tempfile along;
  2. one that is killed is swept by the next one, which touches neither a live owner's directory nor a stranger's;
  3. a forked child exiting leaves its parent's home alone;
  4. a failed testnet run keeps its logs and nothing else, for the newest five runs;
  5. run_tests.sh removes a failing test's home and keeps its log;
  6. nothing in tests/, scripts/ or tools/ makes a home any other way.

Run: python3 tests/test_no_run_leaves_files_behind.py
"""
import glob
import os
import re
import shutil
import signal
import subprocess
import sys

import _harness
HOME = _harness.isolate("nado-test-leaves-nothing-")
from scripts import temp_home as TH  # noqa: E402

T = _harness.Report()
BASE = os.path.join(HOME, "tmp")
os.mkdir(BASE)
ENV = dict(os.environ, TMPDIR=BASE, PYTHONPATH=os.path.join(_harness.ROOT, "tests"))
USE = "import _harness, tempfile, os, sys, time; h = _harness.isolate('x-', exec_state=False); d = tempfile.mkdtemp(); open(d + '/f', 'w').close(); "


def child(code):
    return subprocess.Popen([sys.executable, "-c", USE + code], env=ENV, stdout=subprocess.PIPE, text=True)


child("").wait()
T.check("a program that exits leaves nothing", os.listdir(BASE) == [], os.listdir(BASE))

p = child("print(d, flush=True); time.sleep(600)")
inside = p.stdout.readline().strip()
T.check("everything a test creates lies in its home", len(os.listdir(BASE)) == 1 and os.path.isdir(inside), inside)
os.mkdir(os.path.join(BASE, "someone-elses"))
child("").wait()
T.check("a live owner's directory is not swept", os.path.isdir(inside))
p.send_signal(signal.SIGKILL)
p.wait()
T.check("(the kill did leave it behind)", os.path.isdir(inside))
child("").wait()
T.check("a killed program's directory goes with the next start, a stranger's stays",
        os.listdir(BASE) == ["someone-elses"], os.listdir(BASE))

p = child("\nif os.fork() == 0: sys.exit(0)\nos.wait(); print(os.path.isdir(h))")
T.check("a forked child exiting leaves its parent's home alone", p.communicate()[0].strip() == "True")

keep = os.path.join(HOME, "failed")
for i in range(7):
    w = os.path.join(BASE, f"run{i}")
    os.makedirs(os.path.join(w, "n0", "nado", "blocks"))
    for name in ("n0/node.log", "n0/nado/blocks/data.mdb"):
        open(os.path.join(w, name), "w").close()
    kept = TH.finish(w, ok=False, keep=keep)
    os.utime(kept, (i + 1, i + 1))
    if os.path.exists(w):
        T.check("a failed run's homes are removed", False, w)
T.check("a failed run keeps its log and no chain", [f for _, _, fs in os.walk(kept) for f in fs] == ["node.log"])
T.check("only the newest failed runs are kept", len(os.listdir(keep)) <= TH.KEEP_FAILED + 1, os.listdir(keep))
w = os.path.join(BASE, "good")
os.mkdir(w)
T.check("a passed run keeps nothing", TH.finish(w, ok=True, keep=keep) is None and not os.path.exists(w))

tree = os.path.join(HOME, "tree")
os.makedirs(os.path.join(tree, "tests"))
os.makedirs(os.path.join(tree, "scripts"))
shutil.copy(os.path.join(_harness.ROOT, "scripts", "run_tests.sh"), os.path.join(tree, "scripts"))
# a browser installed as a snap writes to a /tmp of its own: the test's home exists a second time, below that
SNAP = os.path.join(HOME, "snap-private-tmp")
os.makedirs(os.path.join(SNAP, "snap.browser", "tmp", "someone-elses"))
with open(os.path.join(tree, "tests", "test_fails.py"), "w") as f:
    f.write(f"import os, subprocess\nopen(os.environ['HOME'] + '/big', 'w').close()\n"
            f"os.makedirs({SNAP!r} + '/snap.browser' + os.environ['HOME'] + '/profile')\n"
            "p = subprocess.Popen(['sleep', '600'], start_new_session=True)\nprint('LEFT', p.pid)\nprint('FAIL  on purpose')\nraise SystemExit(1)\n")
# test_fails_not's home begins with test_fails's: it is still running when test_fails ends, and must finish
with open(os.path.join(tree, "tests", "test_fails_not.py"), "w") as f:
    f.write("import time\ntime.sleep(8)\nprint('PASS  finished')\n")
r = subprocess.run(["bash", "scripts/run_tests.sh"], cwd=tree, capture_output=True, text=True,
                   env=dict(os.environ, PY=sys.executable, NADO_TEST_JOBS="2", NADO_SNAP_TMP=SNAP, NADO_TEST_TIMES=os.path.join(HOME, "times.tsv")))
m = re.search(r"logs in (/tmp/nado-tests\.\w+)", r.stdout)
# a pattern that matches no test left an empty /tmp/nado-tests.XXXXXX on every try (2026-12-23)
before = set(glob.glob("/tmp/nado-tests.*"))
none = subprocess.run(["bash", "scripts/run_tests.sh", "tests/test_no_such_test_*.py"], cwd=tree, capture_output=True, text=True)
T.check("a run that matches no test says so and leaves no directory", none.returncode == 2 and "no test matches" in none.stderr
        and not [d for d in set(glob.glob("/tmp/nado-tests.*")) - before if not os.listdir(d)], none.stderr[-200:])
T.check("the runner reports the failing test", r.returncode == 1 and bool(m), r.stdout[-400:] + r.stderr[-400:])
if m:
    T.check("a failing test's home is gone, its log is kept",
            glob.glob(m[1] + "/home-*") == [] and os.path.exists(m[1] + "/test_fails.log"), os.listdir(m[1]))
    T.check("a test running beside it, with a longer name, is not touched", re.search(r"^OK .*test_fails_not ", r.stdout, re.M), r.stdout[-400:])
    T.check("nor does its browser's own /tmp keep a copy, and a stranger's directory there stays",
            os.listdir(os.path.join(SNAP, "snap.browser", "tmp")) == ["someone-elses"], os.listdir(os.path.join(SNAP, "snap.browser", "tmp")))
    left = re.search(r"LEFT (\d+)", open(m[1] + "/test_fails.log").read())[1]
    T.check("what a test left running, in a session of its own, is ended with it", not os.path.exists(f"/proc/{left}"), left)
    shutil.rmtree(m[1])

bad = []
for path in glob.glob(os.path.join(_harness.ROOT, "tests", "*.py")):
    src = open(path, encoding="utf8").read()
    if not os.path.basename(path).startswith(("_", "pets_ref")) and re.search(r"\b(mkdtemp|mkstemp)\(", src) \
            and not re.search(r"^\s*(\w+ = )?_harness\.(isolate|own_tmp)\(", src, re.M):
        bad.append(os.path.basename(path))
for path in glob.glob(os.path.join(_harness.ROOT, "scripts", "**", "*.py"), recursive=True) + glob.glob(os.path.join(_harness.ROOT, "tools", "*.py")):
    if os.path.basename(path) != "temp_home.py" and re.search(r"mkdtemp\((?![^\n]*dir=)", open(path, encoding="utf8").read()):
        bad.append(os.path.relpath(path, _harness.ROOT))
T.check("every home is made by scripts/temp_home.py", not bad, bad)
T.done("ALL PASS — a run leaves nothing behind")
