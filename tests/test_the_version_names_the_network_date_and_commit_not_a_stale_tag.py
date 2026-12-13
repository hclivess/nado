"""THE VERSION NAMES THE NETWORK, THE DATE AND THE COMMIT — NOT A STALE TAG (versioner.py; the operator, 2026-12-13: "the
github release system no longer suits us and is confusing").

Every node updates itself from main; GitHub releases stopped at v1.0.0-beta.4 (August), so `git describe --tags` made
every later build read "v1.0.0-beta.4-1655-g…" on a betanet-10 network. Pinned here:
  - the stamp is <CHAIN_ID>+<commit date>+<commit> (+dirty), the network read from protocol.py — it follows a reroll;
  - it never comes from a tag;
  - it is a shape every peer accepts (ops/peer_ops._STATUS_SHAPES["version"]) — a node not yet updated refuses any other,
    so a mixed fleet keeps seeing each other's status;
  - the wallet shows it as "date · commit", and still reads an older node's tag-based string.
Read-only: runs git log / git diff in this checkout, imports no node module that opens a database.
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-version-")
# the throwaway HOME has no git config, and git refuses a checkout owned by another user without one (a node and CI own
# theirs); trust this one for the test's own read-only git calls
os.environ.update({"GIT_CONFIG_COUNT": "1", "GIT_CONFIG_KEY_0": "safe.directory", "GIT_CONFIG_VALUE_0": "*"})
import re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
FAILS = []
def check(ok, what):
    print(("PASS  " if ok else "FAIL  ") + what)
    if not ok: FAILS.append(what)

import versioner
src = open(os.path.join(ROOT, "versioner.py")).read()
v = versioner.update_version()
chain = re.search(r'^CHAIN_ID = "([^"]+)"', open(os.path.join(ROOT, "protocol.py")).read(), re.M).group(1)
check(isinstance(v, str) and re.fullmatch(re.escape(chain) + r"\+\d{4}-\d{2}-\d{2}\+[0-9a-f]{8}(\+dirty)?", v or "") is not None,
      f"the stamp is network + commit date + commit: {v}")
try:
    head = subprocess.check_output(["git", "log", "-1", "--format=%h", "--abbrev=8"], cwd=ROOT, text=True).strip()
    check(v.split("+")[2] == head, "...the commit this checkout runs")
except Exception as e:
    check(False, f"git log: {e}")
check("--tags" not in src.split("def update_version")[1].split("def set_version")[0] and "describe" not in src.split("def update_version")[1].split("def set_version")[0],
      "it never comes from a release tag")
from ops.peer_ops import _STATUS_SHAPES
check(_STATUS_SHAPES["version"].fullmatch(v) is not None and _STATUS_SHAPES["version"].fullmatch(chain + "+2099-12-31+deadbeef+dirty") is not None,
      "every peer accepts its shape (a node not yet updated refuses any other)")
js = open(os.path.join(ROOT, "static", "interface.js")).read()
fn = js[js.index("function _verShort(st)"):]; fn = fn[:fn.index("\n}\n")]
check('p[1] + " · " + p[2]' in fn and "-g([0-9a-f]{7,})" in fn, "the wallet shows date · commit, and still reads an older node's tag-based string")
print(f"\n{len(FAILS)} FAILURES" if FAILS else "\nALL PASS")
sys.exit(1 if FAILS else 0)
