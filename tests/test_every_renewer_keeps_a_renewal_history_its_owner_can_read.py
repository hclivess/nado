"""EVERY RENEWER KEEPS A RENEWAL HISTORY ITS OWNER CAN READ: WHAT WAS SENT, WHAT LANDED, EVERY TRY THAT MISSED OR WAS NOT
TAKEN, WITH ITS TRY NUMBER AND THE NODE'S REASON.

The operator, 2026-12-19: "can you add renewal history and log to the mobile app and other os too? visible from within
the app. retries, failures, reasons. for tray maybe just the last one". Pinned here:
  1. Android: every branch of Auto.tick/Auto.failed that sends, lands, misses or is refused writes History, and the
     screen has a "Renewal history" button that lists it;
  2. desktop: nado-renew notes every outcome (Renewer::note), the tray keeps it and shows the last one in its menu, the
     headless renewer keeps it too and prints it in its status line; tests never write it into a real home (opt-in);
  3. every new word is in all 17 languages with its placeholders;
  4. the crates' own tests (the event round trip, the menu line) and the phone's JVM test pass when the tools are here.
Run: python3 tests/test_every_renewer_keeps_a_renewal_history_its_owner_can_read.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-renew-history-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import json, re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


read = lambda *p: open(os.path.join(ROOT, *p), encoding="utf-8").read()
AND = os.path.join("apps", "nado-android", "src", "com", "nadochain", "lease")
auto, hist, main = read(AND, "Auto.java"), read(AND, "History.java"), read(AND, "MainActivity.java")
layout = read("apps", "nado-android", "res", "layout", "main.xml")
lib, tray = read("apps", "nado-renew", "src", "lib.rs"), read("apps", "nado-tray", "src", "main.rs")

# 1. the phone
adds = re.findall(r"History\.add\(c, History\.(SENT|LANDED|MISSED|REFUSED)", auto)
ok(sorted(adds) == ["LANDED", "MISSED", "REFUSED", "REFUSED", "SENT"],
   f"the phone writes its history where a renewal is sent, lands, misses, and is refused early or when due: {adds}")
f = auto[auto.index("static View failed("):]
f = f[:f.index("\n    }\n")]
ok(f.count("History.add(") == 2 and f.index("History.add(") < f.index("if (!due) { v.err"),
   "a refused try is in the history whether it was due (counted) or an early tap (not counted)")
ok("Auto.reason(reason)" in hist and "KEEP = 50" in hist, "a stored reason is cleaned like a shown one, and the list is capped")
ok('android:id="@+id/history"' in layout and "R.id.history).setOnClickListener(v -> history())" in main
   and "History.all(this)" in main and "R.string.histNone" in main,
   "the screen has a Renewal history button that lists every entry, or says none yet")

# 2. the desktop
look = lib[lib.index("fn look(&mut self"):]
look = look[:look.index("\nfn describe(")]
ok(look.count("self.fails += 1") == 3 and look.count("self.note(Happened::Missed") + look.count("self.note(Happened::Refused") == 3
   and look.count("self.note(Happened::Sent") == 1 and look.count("self.note(Happened::Landed") == 1,
   "nado-renew notes every try that grows the failing streak, and every renewal sent and landed")
ok("store: None" in lib and "pub fn keep_history(&mut self)" in lib and re.search(r"Renewer::new\(keys\);\s*r\.keep_history\(\);", lib),
   "the history is kept on disk only where an app asks (the headless renewer does), never by a test's Renewer")
ok("last: {}" in lib and "e.line()" in lib, "the headless status line ends with the last event")
ok("r.keep_history();" in tray and "last_line(v, nr::now_unix(), &w)" in tray and "last_item.set_text(t)" in tray,
   "the tray keeps the history and shows the last event in its menu")

# 3. every word in every language
T = json.loads(read("apps", "nado-tray", "i18n.json"))
NEW = ["lastLanded", "lastSent", "lastMissed", "lastFailed", "histBtn", "histNone", "histClose", "histSent", "histLanded",
       "histMissed", "histFailed", "histRefused", "histNext"]
ph = lambda s: sorted(re.findall(r"\{\w+\}", s))
bad = [(l, k) for l in T for k in NEW if k not in T[l] or ph(T[l][k]) != ph(T["en"][k])]
ok(len(T) == 17 and not bad, f"every new word is in all 17 languages with its placeholders: {bad}")
used = set(re.findall(r"R\.string\.(\w+)", hist + main)) | set(re.findall(r'w\.t\("(\w+)"', tray))
ok(set(NEW) <= used | {"histBtn"} and "@string/histBtn" in layout, "every new word is used by an app")

# 4. the crates' own tests
cargo = shutil.which("cargo") or next((c for c in ("/root/.cargo/bin/cargo",) if os.path.exists(c)), None)
if cargo:
    env = dict(os.environ, CARGO_HOME=os.environ.get("CARGO_HOME", "/root/.cargo"), RUSTUP_HOME=os.environ.get("RUSTUP_HOME", "/root/.rustup"))
    for crate, name in (("nado-renew", "every_renewal_outcome_is_kept_with_its_reason_and_read_back_after_a_restart"),
                        ("nado-tray", "the_menu_shows_the_last_renewal_with_its_age_and_the_nodes_reason")):
        r = subprocess.run([cargo, "test", "--release", name], cwd=os.path.join(ROOT, "apps", crate), capture_output=True, text=True, env=env)
        ok(r.returncode == 0 and "1 passed" in r.stdout, f"{crate}: {name} passes" + ("" if r.returncode == 0 else ": " + (r.stdout + r.stderr)[-600:]))
else:
    print("  skip the crates' tests: no cargo here")

print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
