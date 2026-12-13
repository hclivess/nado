"""#228 — the operator: "Android app and windows app, linux app for automatic renewals … simple app with tray infos".

A renewal is signed by the wallet's key, so the apps REMIND rather than renew: they read one address's lease from the
public chain and open the wallet. This pins what makes that true and reachable:
  - the wallet links all three from the lease notes (#trayApps, filled by renderTrayApps in refreshLeasePanel), at the
    public relay URL where the binaries are served, and a click copies the address the app takes on first start;
  - no app source touches a key, a wallet file or a seed;
  - the desktop tray and the Android app compute time left with the wallet's own formula;
  - every word of the apps is in all 17 languages, placeholders intact, and Android reads the SAME table.
The Rust (cargo test) and Java (build.sh) unit tests run with each build; this one needs no toolchain."""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-apps-")
import json, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FAILS = []
def check(ok, what):
    print(("PASS  " if ok else "FAIL  ") + what)
    if not ok: FAILS.append(what)
def read(*p): return open(os.path.join(ROOT, *p), encoding="utf-8").read()

html, js = read("static", "interface.html"), read("static", "interface.js")
wrap = html[html.index('id="leaseWrap"'):]
wrap = wrap[:wrap.index("<!-- NO CEREMONY")]
check('id="trayApps"' in wrap, "the reminder links sit in the lease notes, next to the lease they remind about")
panel = js[js.index("async function refreshLeasePanel") if "async function refreshLeasePanel" in js else js.index("function refreshLeasePanel"):]
panel = panel[:panel.index("async function renewLeaseManually")]
check("renderTrayApps();" in panel and panel.index("renderTrayApps();") < panel.rindex('show("leaseWrap", true)'),
      "refreshLeasePanel fills them every time it shows the lease")
check('const TRAY_BASE = "https://get.nadochain.com/static/"' in js,
      "the links name the public relay, where the binaries are served (not homeRelay(), which can be any node)")
files = re.findall(r'\["(android|windows|linux)", "\w+", "([\w.-]+)"\]', js)
check(sorted(f for _, f in files) == ["nado-lease.apk", "nado-tray-linux", "nado-tray.exe"], "three apps: " + repr(files))
fn = js[js.index("function renderTrayApps"):]; fn = fn[:fn.index("\n}\n")]
check("navigator.clipboard.writeText(state.wallet.address)" in fn and "nado-apps.sha256" in fn,
      "a click copies the address for the app's first start, and the checksums are one tap away")

APPS = [os.path.join(ROOT, "apps", d) for d in ("nado-tray", "nado-android")]
srcs = {}
for d in APPS:
    for dp, _, fs in os.walk(d):
        if "/target" in dp or "/build" in dp: continue
        for f in fs:
            if f.endswith((".rs", ".java", ".xml", ".sh", ".py", ".toml")): srcs[os.path.relpath(os.path.join(dp, f), ROOT)] = open(os.path.join(dp, f), encoding="utf-8").read()
check(len(srcs) >= 10, f"the app sources are found ({len(srcs)})")
BAD = re.compile(r"keys\.dat|private_?key|privateKey|nado_miner_wallet|mnemonic|seed phrase|localStorage|/submit_transaction", re.I)
hits = [f for f, s in srcs.items() if BAD.search(re.sub(r"(//|#)[^\n]*|<!--.*?-->", "", s, flags=re.S))]
check(not hits, "no app reads a key, a wallet file or a seed, or submits a transaction " + repr(hits))
check(all(u in srcs["apps/nado-tray/src/main.rs"] for u in ("/get_account?address=", "/mining_status?address=")), "the tray reads only the public account and mining status")

rs, jv = srcs["apps/nado-tray/src/main.rs"], srcs["apps/nado-android/src/com/nadochain/lease/Lease.java"]
check("(reg + lease - epoch) * 60 * bt" in rs and "(reg + lease - ms.optLong(\"epoch\")) * 60 * bt" in jv,
      "both apps compute (reg_epoch + lease_epochs - epoch) * 60 * block_time")
check("(regEpoch + leaseEpochsOf(acc) - ms.epoch) * epochSecs" in js and "EPOCH_LENGTH * (ms.block_time" in js,
      "...which is the wallet's own formula")
check("unwrap_or(360)" in rs and ": 360;" in jv, "both default to the 360-epoch lease when no device class is named")

T = json.loads(read("apps", "nado-tray", "i18n.json"))
LANGS = ["en", "cs", "es", "pt", "fr", "de", "it", "ru", "zh", "ja", "ko", "ar", "hi", "tr", "id", "vi", "pl"]
check(sorted(T) == sorted(LANGS), "the apps speak the wallet's 17 languages")
ph = lambda s: sorted(re.findall(r"\{\w+\}", s))
bad = [(l, k) for l in LANGS for k, v in T["en"].items() if not T.get(l, {}).get(k) or ph(T[l][k]) != ph(v)]
check(not bad, "every word in every language, placeholders intact " + repr(bad[:5]))
used = set(re.findall(r'w\.t\("(\w+)"', rs)) | set(re.findall(r"R\.string\.(\w+)", "".join(srcs[f] for f in srcs if f.endswith(".java"))))
used |= set(re.findall(r"@string/(\w+)", srcs["apps/nado-android/res/layout/main.xml"]))
check(used <= set(T["en"]), "every word the apps use is in the table " + repr(sorted(used - set(T["en"]))))
check("nado-tray\", \"i18n.json\"" in srcs["apps/nado-android/strings.py"], "Android's strings are generated from the same table")
W = json.loads(read("static", "i18n", "tray.json"))
check(sorted(W) == sorted(LANGS) and all(W[l].get("tray.title") and W[l].get("tray.note") for l in LANGS), "the wallet's link line in 17 languages")

print(f"\n{len(FAILS)} FAILURES" if FAILS else "\nALL PASS")
sys.exit(1 if FAILS else 0)
