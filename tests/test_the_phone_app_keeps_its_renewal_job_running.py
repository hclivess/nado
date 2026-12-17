"""THE PHONE APP KEEPS ITS RENEWAL JOB RUNNING (#228, 2026-12-17).

The operator's Xiaomi stopped asking the chain at 23:55 one night (the relay's log: ~45 reads a day, then none) and its
lease lapsed a day later — the app renews nothing while Android pauses it. Pinned from the source:
  1. the hourly job is re-scheduled after a reboot and after an update, by a receiver no other app can poke;
  2. while Android battery-optimises the app, the screen offers the exemption (Android's own dialog, a declared
     permission), and on a Xiaomi/Redmi/POCO the Autostart page — every settings launch guarded, never a crash;
  3. it is shown only once there is an address to renew, and every new string is in all 17 languages.
Run: python3 tests/test_the_phone_app_keeps_its_renewal_job_running.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-phone-job-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import json, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
import _harness
_report = _harness.Report()
check = _report.check


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


A = "apps/nado-android/"
man = src(A + "AndroidManifest.xml")
rearm = src(A + "src/com/nadochain/lease/Rearm.java")
r = re.search(r'<receiver android:name="\.Rearm"([^>]*)>(.*?)</receiver>', man, re.S)
check("a receiver re-arms the job, and it is not exported", r is not None and 'android:exported="false"' in r.group(1))
check("...on a reboot and on an update of the app",
      r is not None and all(a in r.group(2) for a in ("android.intent.action.BOOT_COMPLETED", "android.intent.action.MY_PACKAGE_REPLACED")))
check("...and it only schedules the job (idempotent), for exactly those two actions",
      "LeaseJob.schedule(c)" in rearm and "ACTION_BOOT_COMPLETED.equals(a)" in rearm and "ACTION_MY_PACKAGE_REPLACED.equals(a)" in rearm)
job = src(A + "src/com/nadochain/lease/LeaseJob.java")
check("scheduling twice keeps one job", "if (js.getPendingJob(ID) != null) return;" in job)
check("the battery exemption is a declared permission", "android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" in man)

ui = src(A + "src/com/nadochain/lease/MainActivity.java")
k = ui[ui.index("void keepAlive()"):]
k = k[:k.index("\n    }\n")]
check("the exemption is offered while Android still optimises the app",
      "isIgnoringBatteryOptimizations(getPackageName())" in k and "R.id.bgBattery).setVisibility(free ? View.GONE : View.VISIBLE)" in k)
check("a Xiaomi/Redmi/POCO is offered its Autostart page until the owner has opened it",
      all(b in k for b in ('"xiaomi"', '"redmi"', '"poco"')) and '"miOpened"' in k and '"miOpened", true' in ui)
check("...only once there is an address to renew", "Chain.address(this) != null" in k)
check("every screen refresh re-reads it (the owner comes back from settings)",
      re.search(r"void refresh\(\) \{[^}]*keepAlive\(\);", ui, re.S) is not None)
s = ui[ui.index("void settings(Intent first, Intent fallback)"):]
s = s[:s.index("\n    }\n")]
check("a settings page that does not exist falls back, never a crash", s.count("catch (RuntimeException") == 2)
check("the exemption opens Android's own dialog for this package",
      "ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse(\"package:\" + getPackageName())" in ui)

lay = src(A + "res/layout/main.xml")
check("the card is hidden until keepAlive shows it",
      re.search(r'android:id="@\+id/bgBox"[^>]*android:visibility="gone"', lay, re.S) is not None)
tables = json.loads(src("apps/nado-tray/i18n.json"))
for key in ("bgT", "bgB", "bgBattery", "bgMi"):
    check(f"{key} is in all 17 languages", len(tables) == 17 and all(tables[l].get(key) for l in tables))
_report.done()
