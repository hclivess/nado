"""THE ANDROID APP RENEWS ON THE OWNER'S RHYTHM, RENEWS ON A TAP, TRIES AGAIN, AND SAYS SO WHERE IT IS SEEN (#248).

The operator, 2026-12-15: "add manual renewal, pick renewal frequency, have retries, floating notifications on android,
notification badges". Pinned here against the node's own rules and the app's shipped sources:
  1. the rhythm is planned over the node's fidelity rule: Plan.MIN_GAP is protocol.FIDELITY_MIN_GAP_EPOCHS, and the app's
     epoch is protocol.EPOCH_LENGTH slots — so "Early" is the first renewal that earns fidelity, never one that does not;
  2. the app's own arithmetic (apps/nado-android/test/LeaseTest.java: rhythms, countdown, one renewal per epoch, backoff
     2/5/15/30/60 min) passes on this JVM, as build.sh runs it before packing;
  3. a refused or unreachable renewal is counted, its reason kept and shown, and tried again on a one-shot job after the
     backoff — not on the next hourly tick; "Renew now" skips the wait and the rhythm, never the one-per-epoch rule;
  4. alerts pop up (a NEW channel at IMPORTANCE_HIGH, since Android never raises an existing channel's importance; the old
     one is deleted), carry their count for the launcher badge, and are cancelled when nothing needs the owner;
  5. the notification's "Renew now" is a receiver nothing outside the app can call;
  6. every new word is in all 17 languages with its placeholders, and the generator maps each placeholder.
Run: python3 tests/test_the_android_app_plans_its_renewals.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-android-plan-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import json, pwd, re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import protocol as P                                                     # noqa: E402  constants only

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


APP = os.path.join(ROOT, "apps", "nado-android")
SRC = os.path.join(APP, "src", "com", "nadochain", "lease")
read = lambda *p: open(os.path.join(*p), encoding="utf-8").read()
plan, auto, job, main = (read(SRC, f + ".java") for f in ("Plan", "Auto", "LeaseJob", "MainActivity"))
manifest = read(APP, "AndroidManifest.xml")

# 1. the node's own constants
const = lambda k: int(re.search(rf"long {k} = (\d+);", plan).group(1))
ok(const("MIN_GAP") == P.FIDELITY_MIN_GAP_EPOCHS, f"Plan.MIN_GAP is the node's FIDELITY_MIN_GAP_EPOCHS ({P.FIDELITY_MIN_GAP_EPOCHS})")
ok(const("EPOCH_SLOTS") == P.EPOCH_LENGTH, f"the app's epoch is the node's {P.EPOCH_LENGTH} slots")
lease_phone = P.LEASE_EPOCHS_BY_CLASS["android-key"]
ok(P.FIDELITY_MIN_GAP_EPOCHS < lease_phone, f"a phone's lease ({lease_phone}) leaves room for a fidelity-earning renewal inside it")
ok(re.search(r"DEFAULT = EARLY", plan), "a new install renews early: fidelity at the fastest rate, the most time for retries")

# 2. the app's own arithmetic and alert conditions, on this JVM — compiled as build.sh compiles it (R from aapt2,
#    android.jar), the test run with the real org.json ahead of android.jar's stubs
JARS = os.environ.get("NADO_ANDROID_JARS") or os.path.join(pwd.getpwuid(os.getuid()).pw_dir, ".nado-android")
OJ, BC = os.path.join(JARS, "json.jar"), os.path.join(JARS, "bcprov-jdk18on-1.80.jar")
SDK = os.environ.get("ANDROID_HOME", "/opt/android-sdk")
BT, AJ = os.path.join(SDK, "build-tools", "34.0.0"), os.path.join(SDK, "platforms", "android-34", "android.jar")
need = [OJ, BC, AJ, os.path.join(BT, "aapt2")]
if shutil.which("javac") and all(map(os.path.exists, need)):
    W = os.environ["HOME"]
    run = lambda *a: subprocess.run(list(a), capture_output=True, text=True)
    steps = [run(sys.executable, os.path.join(APP, "strings.py"), f"{W}/res")]
    shutil.copytree(os.path.join(APP, "res"), f"{W}/res", dirs_exist_ok=True)
    steps.append(run(f"{BT}/aapt2", "compile", "--dir", f"{W}/res", "-o", f"{W}/res.zip"))
    os.makedirs(f"{W}/gen", exist_ok=True)
    steps.append(run(f"{BT}/aapt2", "link", "-I", AJ, "--manifest", os.path.join(APP, "AndroidManifest.xml"), "-o", f"{W}/base.apk",
                     "--java", f"{W}/gen", f"{W}/res.zip", "--min-sdk-version", "26", "--target-sdk-version", "34"))
    srcs = [os.path.join(d, f) for top in (SRC, f"{W}/gen") for d, _, fs in os.walk(top) for f in fs if f.endswith(".java")]
    steps.append(run("javac", "--release", "8", "-nowarn", "-cp", f"{AJ}:{BC}", "-d", f"{W}/cls", *srcs))
    steps.append(run("javac", "-nowarn", "-cp", f"{W}/cls:{OJ}:{AJ}", "-d", f"{W}/t", os.path.join(APP, "test", "LeaseTest.java")))
    steps.append(run("java", "-cp", f"{W}/t:{W}/cls:{OJ}:{AJ}", "LeaseTest"))
    r = next((x for x in steps if x.returncode), steps[-1])
    ok(r.returncode == 0 and "all passed" in r.stdout,
       "the app compiles, and its rhythm, countdown, one-per-epoch, backoff and alert conditions pass on this JVM"
       + ("" if r.returncode == 0 else ": " + (r.stdout + r.stderr)[-800:]))
else:
    print("  skip the JVM run: needs javac, " + ", ".join(need))

# 3. retries and "Renew now"
ok("Plan.backoffMs(n)" in auto and "LeaseJob.retryIn(c, wait)" in auto and 'putString("last_error", why)' in auto,
   "a failed try is counted, its reason kept, and the next try scheduled after the backoff")
ok("setMinimumLatency(ms)" in job and "SOON_ID" in job and "setPersisted(true)" in job, "the retry is a one-shot job that survives a reboot")
ok("if (!force && (!due || System.currentTimeMillis() < v.retryAt)) return v;" in auto,
   "only the owner's tap skips the rhythm and the backoff")
ok("if (!due) { v.err = why; v.manual = FAILED; return v; }" in auto,
   "a failed EARLY tap is answered with the node's reason and schedules no retry the retry job would not make")
ok(auto.index("Plan.renewedThisEpoch") < auto.index('Chain.post("/submit_transaction"'), "a tap never sends a second renewal in one epoch")
ok("R.string.retryLine" in main and "R.string.earlyB" in main and "last.earnsIn > 0" in main,
   "the screen shows when it tries again with the node's answer, and says before an early tap that it adds no fidelity")

# 4. heads-up and badges
ok(re.search(r'NotificationChannel\(CH_ALERT, [^;]+IMPORTANCE_HIGH\)', job) and 'CH_ALERT = "alerts"' in job
   and 'deleteNotificationChannel(CH_OLD)' in job and 'CH_OLD = "lease"' in job,
   "alerts are on a NEW high-importance channel (heads-up); 1.0.2's default-importance channel is deleted")
ok("a.setShowBadge(true)" in job and "d.setShowBadge(false)" in job and "n.setNumber(count)" in job,
   "an alert carries its count to the launcher badge; a routine 'renewed' never badges")
ok("nm(c).cancel(N_ALERT)" in job and "setOnlyAlertOnce(!loud)" in job, "an alert pops up for a new condition and clears when nothing needs the owner")

# 5. the action
ok(re.search(r'<receiver android:name="\.RenewNow" android:exported="false"/>', manifest), "the notification's Renew now cannot be called from outside the app")
m = re.search(r'android:versionCode="(\d+)" android:versionName="([\d.]+)"', manifest)
ok(int(m.group(1)) >= 5, f"a new version code, so phones take the update ({m.group(2)})")

# 6. words
T = json.loads(read(ROOT, "apps", "nado-tray", "i18n.json"))
used = set(re.findall(r"R\.string\.(\w+)", plan + auto + job + main + read(APP, "res", "layout", "main.xml").replace("@string/", "R.string.")))
missing = sorted((l, k) for l in T for k in used if not T[l].get(k))
ok(len(T) == 17 and not missing, f"every word the app uses is in all 17 languages{': ' + repr(missing[:6]) if missing else ''}")
bad = [(l, k) for l in T for k in T["en"] for ph in re.findall(r"\{\w\}", T["en"][k]) if ph not in T[l].get(k, "")]
ok(not bad, f"every placeholder kept in every language{': ' + repr(bad[:6]) if bad else ''}")
sp = read(APP, "strings.py")
ok("R.string.version" in main and "getPackageInfo(getPackageName(), 0).versionName" in main and 'android:id="@+id/ver"' in read(APP, "res", "layout", "main.xml"),
   "the screen shows the installed version, read from the package rather than written into the code")
ok(all(x in sp for x in ('"{v}", "%1$s"', '"{t}", "%1$s"', '"{u}", "%2$s"', '"{e}", "%2$s"')), "the generator maps {t}, {u} and {e}")
ok(not [k for k in T["en"] if "{u}" in T["en"][k] and "{e}" in T["en"][k]], "no string carries both {u} and {e} (they share %2$s)")
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
