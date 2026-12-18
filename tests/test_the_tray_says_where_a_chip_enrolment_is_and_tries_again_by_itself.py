"""THE TRAY SAYS WHERE A CHIP ENROLMENT IS, AND TRIES AGAIN BY ITSELF.

An owner on Windows 11 (bitcointalk, 2026-12-16) watched "0/5 challengers have answered" and "still 0/5 after 360s"
through the chain's deliberate ~7-minute delayed draw, and quit a run that would have completed. The operator: "fix the
app", "make it a nice user experience", and in the thread "a better auto retry". Pinned here:
  1. every state of a run (nado_tpm_attest::enrol::Step) is emitted by the enrolment and has a menu line in the tray, so a
     windowed program with no console never shows one frozen "Proving…" line for ten minutes;
  2. a delayed draw names its block and minutes and never reads as unanswered challengers (the crate's own test);
  3. a run that reached the chip retries quietly after a wait, and only a spent run or a chip-less PC notifies;
  4. every word is in all 17 languages with its placeholders.
Run: python3 tests/test_the_tray_says_where_a_chip_enrolment_is_and_tries_again_by_itself.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-tray-chip-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import json, re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


read = lambda *p: open(os.path.join(ROOT, *p), encoding="utf-8").read()
enrol, tray = read("apps", "nado-tpm-attest", "src", "enrol.rs"), read("apps", "nado-tray", "src", "main.rs")

# 1. every state is said, on both sides
steps = re.findall(r"^    (\w+)(?: \{[^}]*\})?,$", re.search(r"pub enum Step \{(.*?)\n\}", enrol, re.S).group(1), re.M)
ok(len(steps) >= 6, f"the run's states are named: {steps}")
unsaid = [s for s in steps if not re.search(rf"step\(Step::{s}\b", enrol)]
ok(not unsaid, f"the enrolment reports every state it prints{': missing ' + repr(unsaid) if unsaid else ''}")
chip_line = re.search(r"fn chip_line\(.*?\n\}", tray, re.S).group(0)
unshown = [s for s in steps if f"Step::{s}" not in chip_line]
ok(not unshown, f"the tray has a menu line for every state{': missing ' + repr(unshown) if unshown else ''}")
ok("enrol::on_step(" in tray and "Msg::ChipStep(" in tray, "the tray listens to the run's states")
ok("chip_now.clone().unwrap_or_else" in tray, "while a run is busy the menu shows its latest state, not a fixed line")

# 2. the delayed draw
ok("if let Some(line) = draw_wait_line(r)" in enrol and "draw_wait_line(&rec).is_some()" in enrol,
   "a delayed draw is reported by its block, and the placeholder count is not printed over it")

# 3. retries
retry = [int(x) for x in re.search(r"const CHIP_RETRY: \[u64; \d+\] = \[([\d, ]+)\];", tray).group(1).split(",")]
ok(len(retry) >= 2 and retry == sorted(retry) and retry[0] >= 60, f"a run that reached the chain tries again after {retry} s")
ok("Err(e) if chip_read && chip_retries < CHIP_RETRY.len()" in tray,
   "only a run that read the chip retries; a PC with no usable chip is told at once")
# 3b. A RETRY SAYS WHY (a tester, 2026-12-18): the run cycled "answering the checks inside the chip" / "again in about
# 2 min" and the chip's reason was dropped, on a Windows tray that has no console. Each distinct reason is notified
# once, the spent run always, and on Windows the helper's whole report goes to a file in the app's folder.
retry_arm = re.search(r"Err\(e\) if chip_read.*?\n                \}", tray, re.S).group(0)
ok("chip_told.as_deref() != Some(e.as_str())" in retry_arm and "notify(" in retry_arm and "chip_cause(e)" in retry_arm,
   "a retry notifies its reason, once per distinct reason")
ok(re.search(r"Err\(e\) => \{ chip = Chip::Failed;[^\n]*notify\([^\n]*chip_cause\(e\)", tray),
   "the spent run notifies its reason")
ok(not re.search(r"Msg::Chip\(r\).*?Err\(_\)", tray, re.S) or "Err(_)" not in re.search(r"if let tao::event::Event::UserEvent\(Msg::Chip\(r\)\).*?chip_read = false;", tray, re.S).group(0),
   "no arm of a chip run's result drops its error")
ok(re.search(r"#\[cfg\(windows\)\]\s*log_to_file\(\);", tray) and "SetStdHandle(STD_OUTPUT" in tray and "SetStdHandle(STD_ERROR" in tray
   and 'LOG_NAME: &str = "nado-tray.log"' in tray and "LOG_MAX" in tray,
   "on Windows the helper's report goes to nado-tray.log in the app's folder, bounded")
ok(tray.index("log_to_file();") < tray.index("start_chip(a.clone())"), "the log is in place before any chip run starts")
ok("Chip::Retry(at) = chip" in tray and "Instant::now() >= at" in tray, "the retry starts by itself when its wait is over")
# 3b. a failed run's reason is in the LOG, not only in a notification (tester 2026-12-18: the log ended at "opening every
#     challenge inside the chip" while the notification said ActivateCredential (0x80280400)); and every start logs
#     whether it is elevated, which decides what Windows' TPM services let through
chipev = tray[tray.index("UserEvent(Msg::Chip(r))"):]
ok(chipev.index("println!(\"{}\", chip_fail_line(e))") < chipev.index("match r"),
   "every failed chip run prints its reason to the log before any branch decides whether to notify")
ok("IsUserAnAdmin" in tray[tray.index("fn log_to_file"):tray.index("fn chip_fail_line")],
   "each start writes whether it runs as administrator")

# 4. words
T = json.loads(read("apps", "nado-tray", "i18n.json"))
need = sorted(set(re.findall(r'w\.t\("(chip(?:Step\w+|Retry))"', tray)))
ok(len(need) >= 7, f"the menu lines are translated words: {need}")
miss = [(l, k) for l in T for k in need if not T[l].get(k)]
ok(len(T) == 17 and not miss, f"every chip word is in all 17 languages{': ' + repr(miss[:6]) if miss else ''}")
bad = [(l, k) for l in T for k in need for ph in re.findall(r"\{\w\}", T["en"][k]) if ph not in T[l][k]]
ok(not bad, f"every placeholder kept{': ' + repr(bad[:6]) if bad else ''}")

# the crate's own tests (the delayed-draw wording among them) when cargo is here
cargo = shutil.which("cargo") or next((c for c in ("/root/.cargo/bin/cargo",) if os.path.exists(c)), None)
if cargo:
    env = dict(os.environ, CARGO_HOME=os.environ.get("CARGO_HOME", "/root/.cargo"), RUSTUP_HOME=os.environ.get("RUSTUP_HOME", "/root/.rustup"),
               CARGO_TARGET_DIR=os.path.join(os.environ["HOME"], "target"))
    r = subprocess.run([cargo, "test", "--release", "--quiet", "--lib"], cwd=os.path.join(ROOT, "apps", "nado-tpm-attest"), capture_output=True, text=True, env=env)
    ok(r.returncode == 0, "nado-tpm-attest's own tests pass, the delayed draw's among them" + ("" if r.returncode == 0 else ": " + (r.stdout + r.stderr)[-600:]))
else:
    print("  skip the crate's tests: no cargo here")
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
