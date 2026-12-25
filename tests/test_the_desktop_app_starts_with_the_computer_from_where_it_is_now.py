"""THE DESKTOP APP STARTS WITH THE COMPUTER FROM WHERE IT IS NOW (#264).

The startup entry was written once, on the first start. An owner who later moved the program, or started a newer download
from another folder, kept an entry naming a file that was gone: the computer started nothing and nothing renewed.
  1. every start goes through keep_autostart, the one place besides the owner's own tick that writes the entry;
  2. the tray's own Rust tests pass, among them the one that moves the program and the one that turns the entry off.
     Nothing in the suite ran them before this test did.
Run: python3 tests/test_the_desktop_app_starts_with_the_computer_from_where_it_is_now.py
"""
import os
import shutil
import subprocess
import sys

import _harness
_harness.isolate("nado-test-tray-autostart-")
ROOT = _harness.ROOT
TRAY = os.path.join(ROOT, "apps", "nado-tray")
T = _harness.Report()

code = open(os.path.join(TRAY, "src", "main.rs"), encoding="utf-8").read().split("#[cfg(test)]")[0]
T.check("each start keeps the entry current", 'keep_autostart(l, &nr::dir().join("autostart-set"));' in code)
T.check("only keep_autostart and the owner's tick write the entry", code.count(".enable()") == 2, code.count(".enable()"))

cargo = shutil.which("cargo") or next((c for c in ("/root/.cargo/bin/cargo",) if os.path.exists(c)), None)
gtk = shutil.which("pkg-config") and subprocess.run(["pkg-config", "--exists", "gtk+-3.0"]).returncode == 0
if cargo and gtk:
    env = dict(os.environ, CARGO_HOME=os.environ.get("CARGO_HOME", "/root/.cargo"),
               RUSTUP_HOME=os.environ.get("RUSTUP_HOME", "/root/.rustup"),
               CARGO_TARGET_DIR=os.path.join(os.environ["HOME"], "target"), CARGO_PROFILE_TEST_DEBUG="0", CARGO_PROFILE_DEV_DEBUG="0")
    r = subprocess.run([cargo, "test", "--locked"], cwd=TRAY, capture_output=True, text=True, env=env)
    T.check("the tray's own tests pass", r.returncode == 0, (r.stdout + r.stderr)[-800:])
    T.check("the moved program is among them",
            "the_startup_entry_names_the_program_that_runs_and_off_stays_off ... ok" in r.stdout)
else:
    print("  skip the tray's own tests: no cargo or no GTK 3 here")
sys.exit(T.done())
