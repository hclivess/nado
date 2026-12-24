"""THE PHONE APP REPORTS A FAILED ALLOW OR RENEWAL BY ITSELF (#256), as the wallet and the desktop app do.

The order, the bound, "a success only after a failure" and what is kept offline are driven on the JVM by
apps/nado-android/test/LeaseTest.java (run by tests/test_the_android_app_plans_its_renewals.py). Pinned here, across the parts:
  1. every field the app sends is one the node's store keeps, and every stage is one it takes;
  2. every outcome in the renewal history reaches the reporter, and an Allow the phone could not vouch for;
  3. it goes over HTTPS to the home site only, and carries no key, statement or phone id;
  4. it is on by default with a switch on the screen, and is sent after the look is shown.
Run: python3 tests/test_the_phone_app_reports_a_failed_sign_up_by_itself.py
"""
import _harness
HOME = _harness.isolate("nado-test-phone-reports-")
import json
import os
import re
from ops import signup_reports as R

T = _harness.Report()
APP = "apps/nado-android/"
read = lambda p: open(os.path.join(_harness.ROOT, p)).read()
src = lambda n: read(APP + "src/com/nadochain/lease/" + n + ".java")
code = re.sub(r"/\*.*?\*/|//[^\n]*", "", src("Report"), flags=re.S)
hist, auto, main = src("History"), src("Auto"), src("MainActivity")

build = code[code.index("JSONObject e = new JSONObject()"):code.index("SharedPreferences.Editor w")]
fields = set(re.findall(r'\.put\("(\w+)"', build)) | {"ago"}
T.check("the node keeps every field the app sends", {"address", "stage", "reason", "model", "os"} <= fields <= set(R.FIELDS)
        and '.put("ago",' in code, fields)
stages = set(re.findall(r'Report\.add\(c, "(\w+)"', hist + auto))
T.check("the node takes every stage the app sends", stages == {"renew", "expired", "accepted", "device"} and stages <= set(R.STAGES), stages)
rec = R.store({"address": "3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f", "stage": "device", "reason": "x", "fmt": "android-key",
               "at": 1798000000000, "ago": 3, "os": "android 14", "model": "m", "browser": "NADO Android app", "wallet": "1"}, os.path.join(HOME, "r"))
T.check("a report of the app's shape is stored whole", rec["ago"] == "3" and rec["fmt"] == "android-key" and rec["model"] == "m", rec)

add = hist[hist.index("static synchronized void add("):hist.index("static JSONArray all(")]
T.check("refused, missed and landed renewals reach the reporter from the history",
        all(f'{h}.equals(what)) Report.add(c, "{s}"' in add for h, s in (("REFUSED", "renew"), ("MISSED", "expired"), ("LANDED", "accepted"))))
offer = auto[auto.index("static synchronized String offer("):]
T.check("an Allow this phone could not vouch for reaches it, a block out of reach does not",
        'if (s != null || attestErr != null)' in offer and 'Report.add(c, "device"' in offer)

T.check("over HTTPS, to the home site only", code.count("postAt(") == 1 and 'postAt(Chain.WALLET, "signup_report"' in code
        and "openConnection" not in code and 'WALLET = "https://' in src("Renew") and "WALLET = Renew.WALLET" in src("Chain"))
T.check("it never names a key, a statement or the phone's id",
        not re.search(r"Vault|Auto\.key|renew_key|Device\.|ANDROID_ID|statement|SERIAL|FINGERPRINT", code))
T.check("on by default, and off drops what waited", "getBoolean(ON, true)" in code and "if (!on) e.remove(QUEUE)" in code)
words = json.load(open(os.path.join(_harness.ROOT, "apps/nado-tray/i18n.json")))
T.check("the switch is on the screen in all 17 languages", "R.id.reports" in main and 'android:text="@string/reports"' in read(APP + "res/layout/main.xml")
        and len(words) == 17 and all(w.get("reports") for w in words.values()))
shown = [m.start() for m in re.finditer(r"Report\.flush\(this\)", main)]
T.check("every look and tap sends what waits, after the screen has its answer",
        len(shown) == 3 and all("runOnUiThread" in main[i - 1500:i] for i in shown)
        and "check(this); Report.flush(this)" in src("LeaseJob") and "check(app, true); Report.flush(app)" in src("RenewNow"))
T.done()
