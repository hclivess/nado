"""ANDROID GUIDANCE NAMES THE LAUNCH VERSION, NOT THE RUNNING ONE.

A per-device attestation certificate (remote key provisioning) is mandatory only for phones that SHIPPED with Android 13;
an older phone updated to 12, 13 or 14 still carries the factory batch certificate, and no update changes it. The wallet
said "Android phone (12+)", and measured on 2026-12-17, 255 of 323 refused batch samples were already running 12+ — the
text sent their owners to a requirement they met, to be refused anyway. Pinned here, in every language and surface:
  1. no device/hardware string in static/i18n (17 languages) names Android 12 as the threshold;
  2. the English strings name the launch version ("shipped with 13+");
  3. device.hint.batch says an update does not change it, in all 17 languages;
  4. interface.js fallbacks, interface.html and website/index.html (page + embedded table) carry no "12+".
Run: python3 tests/test_android_guidance_names_the_launch_version_not_the_running_one.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-android-guidance-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import json, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LANGS = {"en", "cs", "es", "pt", "fr", "de", "it", "ru", "zh", "ja", "ko", "ar", "hi", "tr", "id", "vi", "pl"}
# "12" near "Android"/"12+"/"(12" in any script's phrasing of a version threshold
OLD = re.compile(r"Android(?:em|a|zie|-)?\s?12\b|\(12\+\)|（12[ +以]|\b12\+")

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


dev, misc = json.loads(src("static/i18n/device.json")), json.loads(src("static/i18n/misc.json"))
ok(set(dev) == LANGS and set(misc) == LANGS, "both tables carry all 17 languages")
for lang in sorted(LANGS):
    rows = {k: v for k, v in dev[lang].items() if k.startswith("device.")}
    rows.update({k: misc[lang][k] for k in ("hw.cap.none", "save.deviceNote") if k in misc[lang]})
    bad = [k for k, v in rows.items() if OLD.search(v)]
    ok(not bad, f"{lang}: no device string names Android 12 as the threshold {bad or ''}")
    ok("13" in dev[lang].get("device.hint.batch", ""), f"{lang}: the batch hint names 13")

en = {**dev["en"], **misc["en"]}
for k in ("device.hint.generic", "device.required", "device.guide.none", "hw.cap.none"):
    ok("shipped with 13+" in en[k], f"en {k} names the launch version")
ok("An update does not change this" in en["device.hint.batch"], "en: the batch hint says an update does not change it")
ok(len({dev[l]["device.hint.batch"] for l in LANGS}) == 17, "the batch hint is translated, not copied, in every language")

js = src("static/interface.js")
ok(not re.search(r"Android \(12\+\)|Android 12\+|before Android 12", js), "interface.js fallbacks carry no 12+")
ok("hw.cap.none\">Android 12+" not in src("static/interface.html"), "interface.html default carries no 12+")
web = src("website/index.html")
ok(not re.search(r"Android[- ]?12\+|Androidem 12\+|Android 12 以降", web), "website (page and embedded table) carries no 12+")
ok("shipped with Android 13 or later" in web, "the website's Android card names the launch version")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
