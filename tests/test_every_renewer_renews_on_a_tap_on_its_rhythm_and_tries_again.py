"""EVERY RENEWER — WINDOWS AND LINUX TRAY, HEADLESS, ANDROID — RENEWS ON A TAP, ON THE OWNER'S RHYTHM, TRIES AGAIN, AND SAYS
ITS VERSION (#248).

The operator, 2026-12-15, after 1.1.0 shipped these on the phone only: "you updated the windows app with the features i
requested like manual renewal and frequency config? it is not there....", "ACROSSS THE BOARD", "INCLUDE VERSION DISPLAY".
So one rule set, pinned here across the faces:
  1. the desktop's rhythm and backoff (apps/nado-renew/src/lib.rs) are the phone's (Plan.java) and the node's fidelity gap;
  2. every face has Renew now, the rhythm choice, and its version on screen or on --version;
  3. every word is in all 17 languages with its placeholders;
  4. the crate's own tests (rhythm points, backoff, one renewal per epoch) pass when cargo is here.
Run: python3 tests/test_every_renewer_renews_on_a_tap_on_its_rhythm_and_tries_again.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-renewers-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import json, re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import protocol as P                                                     # noqa: E402  constants only

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


read = lambda *p: open(os.path.join(ROOT, *p), encoding="utf-8").read()
lib, tray = read("apps", "nado-renew", "src", "lib.rs"), read("apps", "nado-tray", "src", "main.rs")
AND = os.path.join("apps", "nado-android", "src", "com", "nadochain", "lease")
plan, main = read(AND, "Plan.java"), read(AND, "MainActivity.java")

# 1. one rule set
ok(int(re.search(r"pub const MIN_GAP: i64 = (\d+);", lib).group(1)) == P.FIDELITY_MIN_GAP_EPOCHS == int(re.search(r"long MIN_GAP = (\d+);", plan).group(1)),
   f"the desktop and the phone plan over the node's fidelity gap ({P.FIDELITY_MIN_GAP_EPOCHS} epochs)")
back = lambda s, pat: [int(x) for x in re.search(pat, s).group(1).replace(" ", "").split(",")]
ok(back(lib, r"BACKOFF_MIN: \[u64; ?5\] = \[([\d, ]+)\]") == back(plan, r"BACKOFF_MIN = \{([\d, ]+)\}") == [2, 5, 15, 30, 60],
   "a refused renewal is tried again after 2, 5, 15, 30 minutes, then hourly — on every face")
ok("EARLY" in re.search(r"fn load_rhythm[^}]+}", lib).group(0) and "DEFAULT = EARLY" in plan, "a new install renews early everywhere")
ok("g = lease * 9 / 10" in plan and "lease * 9 / 10" in lib and "lease * 8 / 10" in plan and "lease * 8 / 10" in lib,
   "late is 90 % and standard the wallet's 80 % on both")

# 2. every face
ok(all(f in lib for f in ('"--renew-now"', '"--rhythm"', '"--version"')), "headless: --renew-now, --rhythm and --version")
ok(all(f in tray for f in ('w.t("renewNow"', 'w.t("freqT"', 'w.t("version"', "Cmd::Now", "Cmd::Rhythm(")),
   "the Windows and Linux tray: Renew now, the rhythm submenu and the version in its menu")
ok("R.id.renew" in main and "R.id.freq" in main and "R.string.version" in main, "Android: Renew now, the rhythm and the version on its screen")
ok('env!("CARGO_PKG_VERSION")' in tray and "BUILD" in tray, "the desktop's version names its build, read from the build, never a literal")
ok('"--git-path", "logs/HEAD"' in read("apps", "nado-tpm-attest", "build.rs"), "the build stamp is re-read on every commit, not only when the attest sources change")

# 3. words
T = json.loads(read("apps", "nado-tray", "i18n.json"))
need = ["renewNow", "freqT", "freqEarly", "freqStd", "freqLate", "version", "retryIn", "failInB", "renewSent", "renewAlready", "renewInFlight"]
miss = [(l, k) for l in T for k in need if not T[l].get(k)]
ok(len(T) == 17 and not miss, f"every renewer word is in all 17 languages{': ' + repr(miss[:6]) if miss else ''}")
bad = [(l, k) for l in T for k in need for ph in re.findall(r"\{\w\}", T["en"][k]) if ph not in T[l][k]]
ok(not bad, f"every placeholder kept{': ' + repr(bad[:6]) if bad else ''}")

# 4. the crate's own arithmetic
# HOME is a temp dir here, so rustup's own install is found by its usual place, not by ~
cargo = shutil.which("cargo") or next((c for c in ("/root/.cargo/bin/cargo",) if os.path.exists(c)), None)
if cargo:
    env = dict(os.environ, CARGO_HOME=os.environ.get("CARGO_HOME", "/root/.cargo"), RUSTUP_HOME=os.environ.get("RUSTUP_HOME", "/root/.rustup"),
               CARGO_TARGET_DIR=os.path.join(os.environ["HOME"], "target"))
    r = subprocess.run([cargo, "test", "--release", "--quiet", "--lib"], cwd=os.path.join(ROOT, "apps", "nado-renew"), capture_output=True, text=True, env=env)
    ok(r.returncode == 0, "nado-renew's own tests pass: rhythm points, backoff, one renewal per epoch" + ("" if r.returncode == 0 else ": " + (r.stdout + r.stderr)[-600:]))
else:
    print("  skip the crate's tests: no cargo here")
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
