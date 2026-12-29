"""AN OUTDATED PHONE APP OFFERS ITS OWN UPDATE (#268, 2026-12-26).

An owner on an old NADO app was refused three times and read the node's English line; trying again could never help.
Pinned: the app knows the node's own words for "too old" (taken from ops/device_attest.py, both places it says them),
says it in the owner's language on the screen, in the notification and in the answer to a tap, turns its main button into
the download, and forgets the refusal once a new version is installed. apps/nado-android/test/LeaseTest.java runs the
matcher itself on every build.
Run: python3 tests/test_an_outdated_phone_app_offers_its_own_update.py
"""
import os
import _harness
_harness.isolate("nado-test-phone-old-")
import json, re
T = _harness.Report()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = "apps/nado-android/src/com/nadochain/lease/"


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


auto, main = src(A + "Auto.java"), src(A + "MainActivity.java")
words = re.search(r'static boolean old\(String err\) \{ return err != null && err\.contains\("([^"]+)"\)', auto)
said = [m for m in re.findall(r'raise ValueError\("([^"]+)', src("ops/device_attest.py")) if "older" in m]
T.check("the app matches every place the node says it is too old", words and len(said) == 2 and all(words.group(1) in m for m in said), said)
T.check("...within the length the app keeps of a reason", all(m.index(words.group(1)) + len(words.group(1)) <= 160 for m in said))
T.check("the screen, the tap and the notification all say it in the owner's language",
        main.count("Auto.say(this, v.err)") == 2 and "Auto.say(c, v.err)" in src(A + "LeaseJob.java"))
T.check("the main button becomes the download, and goes back",
        "setText(outdated(v) ? R.string.updateApp : R.string.renewNow)" in main and "if (outdated(last)) { view(Auto.moved(last.err) ? Auto.NEW_APP : update()); return; }" in main)
# Two builds, one per signing key: Android refuses an update signed with another key, so each updates from its OWN file —
# the button serves new phones the second, the line under it serves phones that hold the first.
js, sh = src("static/interface.js"), src("apps/nado-android/build.sh")
new = re.search(r'\["android", "Android", "([^"]+)"\]', js).group(1)
first = re.search(r'ANDROID_FIRST_APP = "([^"]+)"', js).group(1)
T.check("...each build the file the wallet offers for its own key", new != first and all(
    re.search(rf'^  {flavour}\)\s+KS=\$KD/{key};\s+UPDATE=https://get\.nadochain\.com/static/{re.escape(name)};', sh, re.M)
    for flavour, key, name in (("first", r"release\.jks", first), ("site", r"play\.jks", new)))
        and f'/static/{first}"' in src("apps/nado-android/AndroidManifest.xml"))
r = src(A + "Rearm.java")
T.check("an installed update forgets the refusal and its backoff",
        "ACTION_MY_PACKAGE_REPLACED.equals(a) && Auto.old(" in r and '.remove("last_error").remove("retry_at")' in r)
t = json.loads(src("apps/nado-tray/i18n.json"))
gone = re.search(r'boolean moved\(String err\) \{ return err != null && err\.contains\("([^"]+)"\)', auto)
rule = re.search(r'"(register: this version of the NADO app[^"]*)', src("ops/transaction_ops.py"))
T.check("a phone whose registration ran out under the first key is sent to the new app, in its language",
        gone and rule and 0 <= rule.group(1).find(gone.group(1)) <= 160 - len(gone.group(1)) and len({t[l]["errMoved"] for l in t}) == 17
        and "Auto.moved(v.err)" in main)
T.check("both texts are in all 17 languages", len(t) == 17 and all(t[l].get(k) for l in t for k in ("errOld", "updateApp"))
        and len({t[l]["errOld"] for l in t}) == 17)
T.done()
