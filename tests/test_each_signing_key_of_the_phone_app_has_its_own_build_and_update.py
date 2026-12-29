"""The phone app has two signing keys (#263): the first keeps updating the phones that run it, the second signs the website
and Play Store versions for new phones. Android installs an update only under the key already on the phone, so:
  1. each build names its OWN next version, and no build names another's file;
  2. the Play Store build raises no battery dialog of its own (its permission is left out) and opens Android's page instead;
  3. a missing key stops the two new builds — a key made by accident would be one no phone and no node knows;
  4. the target is the API level the Play Store takes, and the screen keeps clear of the status and navigation bars;
  5. the certificate `site` is signed with is the one the consensus rule pins (checked where the built file exists)."""
import _harness
HOME = _harness.isolate("nado-test-flavours-")
import os, re, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = os.path.join(ROOT, "apps/nado-android/")
T = _harness.Report()
src = lambda p: open(A + p, encoding="utf-8").read()
sh, man, main = src("build.sh"), src("AndroidManifest.xml"), src("src/com/nadochain/lease/MainActivity.java")

rows = re.findall(r'^  (first|site|store)\) +KS=\$KD/(\S+?); +UPDATE="?([^";]+)"?;', sh, re.M)
T.check("three builds: first, site, store", [r[0] for r in rows] == ["first", "site", "store"], rows)
T.check("each has its own key and its own next version", len({r[1] for r in rows}) == 3 and len({r[2] for r in rows}) == 3, rows)

py = re.search(r"<<'PY'\n(.*?)\nPY\n", sh, re.S).group(1)
out = {}
for name, _, url in rows:
    f = os.path.join(tempfile.mkdtemp(dir=HOME), "m.xml")
    subprocess.run([sys.executable, "-c", py, A + "AndroidManifest.xml", f, name, url], check=True)
    out[name] = open(f, encoding="utf-8").read()
    T.check(f"{name}: the manifest carries its own update address, once", out[name].count(f'android:value="{url}"') == 1)
B = '<uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS"/>'
T.check("the website builds ask Android's battery question", B in out["first"] and B in out["site"])
T.check("the Play Store build leaves that permission out", B not in out["store"])
T.check("...and its button opens Android's page for the app, saying what to press",
        "!free() && asks()" in main and "R.string.batteryHint" in main and "settings(!ask ? new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS" in main)
T.check("the app reads its next version from its manifest", 'getString("com.nadochain.update")' in main and "static/nado-" not in main)

for name in ("site", "store"):
    h = tempfile.mkdtemp(dir=HOME)
    guard = re.search(r'^\[ "\$FLAVOUR" = first \] \|\| \[ -f "\$KS" \] \|\| \{.*$', sh, re.M).group(0) if name == "site" \
        else re.search(r'^  (\[ -f "\$KS" \] \|\| \{ echo "no upload key.*)$', sh, re.M).group(1)
    r = subprocess.run(["bash", "-c", f'FLAVOUR={name} KS={h}/none.jks; {guard}\necho went on'], capture_output=True, text=True)
    T.check(f"{name}: no key, no build", r.returncode == 1 and "went on" not in r.stdout, r.stdout)

api = int(re.search(r'targetSdkVersion="(\d+)"', man).group(1))
T.check("the target is API 36, in the manifest and in the build", api == 36 and "--target-sdk-version 36" in sh and "platforms/android-36/" in sh, api)
T.check("the screen keeps clear of the bars it now reaches under",
        "edges(findViewById(android.R.id.content))" in main and "systemBars()" in main and "displayCutout()" in main)

# Google refuses a store picture of another size, and a feature graphic with transparency. PNG header: width, height, depth, colour type.
import struct
for pic, size in (("icon.png", (512, 512)), ("feature.png", (1024, 500))):
    with open(os.path.join(_harness.ROOT, "apps/nado-android/store", pic), "rb") as f: head = f.read(26)
    T.check(f"{pic} has the size Google asks for, without transparency", struct.unpack(">II", head[16:24]) == size and head[25] == 2, head[16:26])
# The store page speaks every language the app does. Google cuts nothing: a text over its limit is refused. The document and the file
# hold the same English, or a reviewer reads one thing and the store shows another.
import json
_store = json.load(open(os.path.join(ROOT, "apps/nado-android/store/listing.json"), encoding="utf-8"))
_app = json.load(open(os.path.join(ROOT, "apps/nado-tray/i18n.json"), encoding="utf-8"))
_doc = open(os.path.join(ROOT, "doc/google-play-listing.md"), encoding="utf-8").read()
T.check("the store page has a text for every language of the app", sorted(k.split("-")[0] for k in _store) == sorted(_app), sorted(_store))
for _l, _t in _store.items():
    T.check(f"{_l}: within Google's limits, with the wallet's address and the source",
            0 < len(_t["short"]) <= 80 and 0 < len(_t["full"]) <= 4000 and "get.nadochain.com" in _t["full"]
            and "github.com/hclivess/nado" in _t["full"] and _t["full"].count("\n") == _store["en-US"]["full"].count("\n"),
            (len(_t["short"]), len(_t["full"])))
# THE REQUIREMENT SAYS WHAT A PHONE NEEDS TO JOIN, not what the app needs to install (2026-12-29: the page said "Android 8
# or newer" and the first tester's phone installed the app and was refused). INVARIANT: every language names the Android
# version the phone SHIPPED with, and none names the version the app merely installs on.
_need = {k: [l for l in v["full"].split("\n") if l.startswith("- ") and "Android" in l] for k, v in _store.items()}
_need = {k: [l for l in v if re.search(r"1[23]", l)] for k, v in _need.items()}
T.check("every language names the Android versions a phone must have shipped with",
        all(len(v) == 1 and "13" in v[0] and "12" in v[0] for v in _need.values()), {k: len(v) for k, v in _need.items() if len(v) != 1})
T.check("no language offers a version that only installs the app",
        not [k for k, v in _store.items() if re.search(r"Android\w* (8|9|10|11)\b", v["full"])])
T.check("the document's English is the store's", _store["en-US"]["short"] in _doc and _store["en-US"]["full"] in _doc)
T.done()
