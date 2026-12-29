"""THE PRIVACY POLICY AND THE APP SAY THE SAME (2026-12-29). Google Play shows website/privacy.html beside the app, so a
field, a permission or a destination added to the app without a line there is a false statement to every owner.
INVARIANT: change what the app sends -> change the policy, doc/google-play-listing.md and the lists below together."""
import _harness
_harness.isolate("nado-test-privacy-")
import glob, os, re
T = _harness.Report()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


page, listing, man = src("website/privacy.html"), src("doc/google-play-listing.md"), src("apps/nado-android/AndroidManifest.xml")
java = {os.path.basename(p): open(p, encoding="utf-8").read()
        for p in glob.glob(os.path.join(ROOT, "apps/nado-android/src/com/nadochain/lease/*.java"))}
perms = set(re.findall(r'uses-permission android:name="android\.permission\.([A-Z_]+)"', man))
T.check("the app asks for nothing the policy denies (location, contacts, storage, camera, phone)",
        perms <= {"INTERNET", "ACCESS_NETWORK_STATE", "POST_NOTIFICATIONS", "RECEIVE_BOOT_COMPLETED",
                  "REQUEST_IGNORE_BATTERY_OPTIMIZATIONS"}, sorted(perms))
sent = set(re.findall(r'\.put\("([a-z]+)"', java["Report.java"]))
T.check("a failure report carries only the fields the policy names",
        sent and sent <= {"address", "stage", "reason", "fmt", "at", "ago", "os", "model", "browser", "wallet"}, sorted(sent))
T.check("the policy names the switch by the words on the screen",
        __import__("json").loads(src("apps/nado-tray/i18n.json"))["en"]["reports"] in page)
T.check("the device identifier is declared in both places", "ANDROID_ID" in java["Device.java"]
        and "A device identifier" in page and "a device identifier" in listing)
T.check("while any node is asked over plain HTTP, both say so",
        '"http://' in java["Relays.java"] and "plain HTTP" in page and "NOT everything" in listing)
T.check("the backup sentence is true", 'android:allowBackup="false"' in man and "left out of Android backups" in page)
T.check("the policy is where the app and the store look for it",
        'view("https://nadochain.com/privacy")' in java["MainActivity.java"] and "https://nadochain.com/privacy" in listing
        and 'rel="canonical" href="https://nadochain.com/privacy"' in page and "nadochain.com/privacy" in src("website/sitemap.xml")
        and 'href="/privacy"' in src("website/index.html"))
T.done()
