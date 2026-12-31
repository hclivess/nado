"""#228 — the operator: "Android app and windows app, linux app for automatic renewals"; "it was supposed to be its only
function". doc/renewal.md is the design; this pins what makes the apps reachable and keeps them inside it:
  - the wallet links every renewer from the lease notes (#trayApps, filled by renderTrayApps in refreshLeasePanel), at the
    public relay URL where the binaries are served, and a click copies the address the app takes on first start;
  - no app reads a wallet key, a wallet file or a seed phrase, and the ONLY transaction any app builds is a `register`
    (apps/nado-renew `renewal`) — the renewer signs with its own renew-only key, nothing else;
  - the tray is a face over apps/nado-renew: it holds no renewal logic of its own;
  - the renewer and the Android app compute time left and the 80 % trigger with the wallet's own formulas;
  - every word of the apps is in all 17 languages, placeholders intact, and Android reads the SAME table;
  - doc/renewal.md names every class the chain binds and every face, so the design stays written down;
  - the tray's Allow link reaches a browser on Windows: an SLH-DSA-128f proof makes it ~34,300 characters, past the
    32,767 Windows lets a launcher carry, so "Let this computer renew for you" silently did nothing on a real owner's
    Windows PC (2026-12-16). The link goes into a short local page (handoff_page) that is opened instead, and when no
    browser opens it is copied and the owner told — never handed to open::that, never a click that does nothing;
  - and no app anywhere launches a link outside its one guarded helper (open_offer / view), so no launch fails silently.
The renewer's own output is verified by the node in tests/test_a_renew_key_renews_its_own_device_and_nothing_else.py;
the Rust (cargo test) and Java (build.sh) unit tests run with each build."""
import os
import _harness
_harness.isolate("nado-test-apps-")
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
check('id="trayApps"' in wrap, "the renewer links sit in the lease notes, next to the lease they keep alive")
panel = js[js.index("function refreshLeasePanel"):]
panel = panel[:panel.index("async function renewLeaseManually")]
check("renderTrayApps(acc);" in panel and panel.index("renderTrayApps(acc);") < panel.rindex('show("leaseWrap", true)'),
      "refreshLeasePanel fills them every time it shows the lease")
check('const TRAY_BASE = "https://get.nadochain.com/static/"' in js,
      "the links name the public relay, where the binaries are served (not homeRelay(), which can be any node)")
files = re.findall(r'\["(android|windows|linux|server)", (?:"\w+"|null), "([\w.-]+)"\]', js)
check(sorted(f for _, f in files) == ["nado-app.apk", "nado-tray-linux", "nado-tray.exe"], "one app, three platforms: " + repr(files))
check('ANDROID_FIRST_APP = "nado-lease.apk"' in js and 'db.cls === "android-key" ? ANDROID_FIRST_APP' in js,
      "an app signed with the first key still updates from its own file (#263)")
fn = js[js.index("function renderTrayApps"):]; fn = fn[:fn.index("\n}\n")]
al = js[js.index("function appBadges("):]; al = al[:al.index("\n}\n")]
clk = js[js.index('document.addEventListener("click", (e) => {\n  const a = e.target.closest && e.target.closest("a[data-tray]")'):][:700]
check("navigator.clipboard.writeText(state.wallet.address)" in clk and "nado-apps.sha256" in al and "osLogo(k, 30)" in al,
      "every app download is a badge with its system's own logo; a click copies the address for the app's first start; checksums one tap away")
check("authRenewers(c).length" in fn and "LS_APP_DL" in fn and "localStorage.setItem(LS_APP_DL" in clk and "renderTrayApps(acc);" in js,
      "the full offer goes once the account has a renewer; a browser that downloaded it remembers that")
# a download is not an install (2026-12-14, the operator could not find the Android app): until a renewer is allowed, a
# browser that already downloaded keeps one line of links — never an empty box with no way back to the app
check("if (got) { trayAgain(box); return; }" in fn and "if (box) trayAgain(box);" in clk and 'box.hidden = true; }' not in clk
      and 'i18("tray.again"' in js and "appBadges()" in js[js.index("function trayAgain("):][:300],
      "after a download the links stay as one quiet line until a renewer is allowed")
# the Android app starts (2026-12-14: 1.0.0 crashed on open — JobScheduler refuses a network-constrained job without
# ACCESS_NETWORK_STATE, and the throw came from onCreate): the permission is declared and scheduling can never crash it
am = read("apps", "nado-android", "AndroidManifest.xml"); lj = read("apps", "nado-android", "src", "com", "nadochain", "lease", "LeaseJob.java")
check(("setRequiredNetworkType" not in lj or 'android.permission.ACCESS_NETWORK_STATE"' in am)
      and re.search(r"static void schedule\(Context c\) \{\s*(?:Wake\.arm\(c\);[^\n]*\s*)?try \{", lj) is not None
      and re.search(r"static void arm\(Context c\) \{\s*try \{", read("apps", "nado-android", "src", "com", "nadochain", "lease", "Wake.java")) is not None,
      "the Android app declares the network permission its job needs, and a refused job never closes the app")
# a new build is a new URL (2026-12-14: 1.0.1 was live but the phone reinstalled its cached 1.0.0 — the files are served
# max-age=14400): every app link carries ?build=<the build's sha256 prefix> read from the no-cache checksum file
check('function appHref(f) { return TRAY_BASE + f + (APP_VER[f] ? "?build=" + APP_VER[f] : ""); }' in js
      and 'fetch(TRAY_BASE + "nado-apps.sha256", { cache: "no-store" })' in js
      and "'\" href=\"' + appHref(f) + '\" data-tray=\"' + k" in js and "TRAY_BASE + (isWin" not in js,
      "every app download link names its build, so a browser cache can never hand back the previous one")
# the app is reachable without a lease (2026-12-14, "i can see it on windows but not on android"): the lease notes show only
# while a lease is live, so the app is listed on every device, whatever the lease — under the Collecting button (operator
# 2026-12-17: "move those buttons from settings to under Collecting on the landing page"), no longer in Settings
ih = read("static", "interface.html")
under = ih[ih.index('id="btnMine"'):ih.index('id="leaseWrap"')]
check('<div id="appUnder" class="lease-notes">' in under and 'id="settingsApp"' in under and 'data-i18n="settings.sectApp"' in under
      and "function renderSettingsApp() { const b = $(\"settingsApp\"); if (b) b.innerHTML = appBadges(); renderAppUnder(); }" in js
      and "try { renderSettingsApp(); } catch (e) {}" in js,
      "the app's downloads sit under the Collecting button on every device, with no lease needed")
sa = ih[ih.index('id="settingsCard"'):]
check('id="settingsApp"' not in sa and 'data-i18n="settings.sectApp"' not in sa, "...and Settings no longer lists them")
ua = js[js.index("function renderAppUnder()"):]; ua = ua[:ua.index("\n}\n")]
check('u.classList.toggle("hidden", trayShows || inAppPage() || (!!state.appWait && _regBannerTag === "app"))' in ua and '!w.classList.contains("hidden")' in ua and 'querySelector("a[data-tray]")' in ua,
      "it steps aside only while the lease notes show #trayApps with badges of their own, or the banner holds the started download's link — never twice, never none")
check(js.count("renderAppUnder();") >= 4, "every path that changes #trayApps or #leaseWrap re-decides it")
check("download_enrol" not in js and "nado-tpm-enrol" not in js,
      "one app: no page offers the separate TPM helper any more — the app proves the chip")
nd = read("nado.py"); de = nd[nd.index("async def download_enrol("):]; de = de[:de.index("\n\n\n")]
de_code = de[de.index('"""', de.index('"""') + 3) + 3:]
check('"nado-tray.exe" if want == "win" else "nado-tray-linux"' in de_code and "nado-tpm-enrol" not in de_code,
      "a link already out for the old helper (/download_enrol) downloads the one app, never the retired helper")
pub = read(".claude", "skills", "publish-client-binary", "SKILL.md")
check("static/nado-tpm-enrol" not in pub and "nado-tray" in pub, "the publishing procedure publishes the one app, not the retired helper")

srcs = {}
for d in ("nado-renew", "nado-tray", "nado-android"):
    base = os.path.join(ROOT, "apps", d)
    for dp, _, fs in os.walk(base):
        if "/target" in dp or "/build" in dp: continue
        for f in fs:
            if f.endswith((".rs", ".java", ".xml", ".sh", ".py", ".toml")):
                srcs[os.path.relpath(os.path.join(dp, f), ROOT)] = open(os.path.join(dp, f), encoding="utf-8").read()
check(len(srcs) >= 14, f"the app sources are found ({len(srcs)})")
code = {f: re.sub(r"(//|#)[^\n]*|<!--.*?-->|/\*.*?\*/", "", s, flags=re.S) for f, s in srcs.items()}
BAD = re.compile(r"keys\.dat|private_?key|privateKey|nado_miner_wallet|mnemonic|seed phrase|localStorage", re.I)
# THE PHONE'S ATTESTATION KEY IS NOT A WALLET KEY (2026-12-14, Android auto-renewal): Java's JCA type `PrivateKey` names the
# one-statement P-256 key the Keystore makes in the phone's hardware (Device.java, deleted after it signs) and the test
# tool's openssl fixture — so the type name is set aside here, and where such a key may come from is pinned below
JCA = re.compile(r"\bPrivateKey\b")
hits = [f for f, s in code.items() if BAD.search(JCA.sub("", s))]
check(not hits, "no app reads a wallet key, a wallet file or a seed phrase " + repr(hits))
pk = sorted(f for f, s in code.items() if JCA.search(s))
dv = code.get("apps/nado-android/src/com/nadochain/lease/Device.java", "")
check(pk == ["apps/nado-android/src/com/nadochain/lease/Device.java", "apps/nado-android/src/com/nadochain/lease/Phone.java",
             "apps/nado-android/test/RenewTool.java"]
      and '"AndroidKeyStore"' in dv and "ks.getKey(ALIAS, null)" in dv and "ks.deleteEntry(ALIAS)" in dv,
      "...the only private key the phone touches is the Keystore's own attestation key, made for one statement and deleted " + repr(pk))
subs = [f for f, s in code.items() if "/submit_transaction" in s and "/test/" not in f]   # shipped code, not a stand-in relay
check(subs == ["apps/nado-renew/src/lib.rs", "apps/nado-android/src/com/nadochain/lease/Auto.java"],
      "only the renewer core and the phone's renewal submit anything " + repr(subs))
rj = code["apps/nado-android/src/com/nadochain/lease/Renew.java"]
check(re.findall(r'\.put\("recipient", "(\w+)"\)', rj) == ["register"]
      and re.findall(r'Chain\.post\("/submit_transaction", (\w+\.\w+)\(', code["apps/nado-android/src/com/nadochain/lease/Auto.java"]) == ["Renew.renewal"],
      "...and the phone's only transaction is its renewal register")
lib = srcs["apps/nado-renew/src/lib.rs"]
body = re.sub(r"//[^\n]*", "", srcs["apps/nado-renew/src/lib.rs"].split("#[cfg(test)]\nmod tests")[0])   # the shipped code, not its unit tests
check(re.findall(r'"recipient"\.into\(\), json!\("(\w+)"\)', body) == ["register"] and '"device"' not in body,
      "...and the only transaction it builds is a statement-free register")
tray = code["apps/nado-tray/src/main.rs"]
check("nado_renew" in tray and "fn renewal" not in tray and "fn due" not in tray and "/submit_transaction" not in tray,
      "the tray is a face over nado-renew, with no renewal logic of its own")

# THE WINDOWS BINARIES CARRY AN ICON (operator 2026-12-13: "why no icons on those execs"): both build.rs link the one
# drawing in apps/nado-renew/res/win_icon.rs — an RT_GROUP_ICON with every size Explorer asks for, 16..256
icon = read("apps", "nado-renew", "res", "win_icon.rs")
check(all('include!(' in read("apps", c, "build.rs") and "win_icon.rs" in read("apps", c, "build.rs") and "link_icon();" in read("apps", c, "build.rs")
          for c in ("nado-renew", "nado-tray")), "both Windows binaries link the drawn icon resource")
check("[16, 24, 32, 48, 64, 128, 256]" in icon and "res_entry(&mut out, 14, 1" in icon and "cargo:rustc-link-arg-bins=" in icon,
      "...a group icon with every size from 16 to 256, linked into every binary of the crate")

# THE TRAY IS ONE STATUS, NOT A REMINDER APP (operator after the first trial, 2026-12-13: "remove the previous open wallet
# functionality completely … green icon only on auto renewal going"; "is 'použít zkopírovanou adresu' needed?")
tray_body = srcs["apps/nado-tray/src/main.rs"].split("#[cfg(test)]")[0]
check(not any(x in tray_body for x in ('w.t("paste"', 'w.t("openWallet"')) and tray_body.count("open::that(") == 1
      # two wallet links: the one-time Allow, and (tray 2.3.27) the refundable enrolment bond's pay link — both opened
      # through the one hand-off launcher counted above
      and tray_body.count("nr::WALLET") == 2 and '#pay?to={to}&amount={}", nr::WALLET, nr::attest::enrol::ENROL_BOND_NADO' in tray_body
      and "ev.id == confirm.id()" in tray_body,
      "the tray has no 'use the address I copied' and no 'open the wallet' item — it opens the wallet only for the one-time Allow (through its hand-off page) and the chip's one-time confirmation")
check("nr::attest::enrol::run(" in tray_body and "chip_helps(" in tray_body and "--headless" in tray_body and "pub fn cli(" in srcs["apps/nado-renew/src/lib.rs"],
      "ONE APP: the tray proves the PC's TPM chip (the old helper's enrolment) and runs headless on a server")
check("fn tray_icon(auto: bool)" in tray_body and "tray_icon(auto)" in tray_body and "let auto = k == Some(Kind::Auto);" in tray_body,
      "its drop is teal only while it renews by itself")
check('w.t("next"' in tray_body and "pub fn next_secs" in srcs["apps/nado-renew/src/lib.rs"] and "AllowPending" in tray_body,
      "it says when it next renews, and when a pending Allow goes live")
check("POLL_WAITING" in tray_body and "let want_allow = k == Some(Kind::NotAllowed);" in tray_body,
      "until allowed it looks every 10 s, and the Allow item shows only while it is needed")
check("AppUserModelId" in tray_body and "n.app_id(APP_ID)" in tray_body and "png_file(96)" in tray_body,
      "its notifications carry NADO's name and drop on Windows, not PowerShell's")
check(all('include!("' in srcs[f] and "drop.rs" in srcs[f] for f in ("apps/nado-renew/build.rs", "apps/nado-tray/build.rs"))
      and 'include!("../../nado-renew/res/drop.rs")' in tray_body, "one drawing of the drop for the .exe icons, the tray and the notifications")
for k in ("next", "allowPending", "noAddr"):
    check(all(T[l].get(k) for l in T) if (T := json.loads(read("apps", "nado-tray", "i18n.json"))) else False, f"'{k}' in all 17 languages")

# AN OFFER ALREADY IN FORCE IS NOT ASKED AGAIN (operator 2026-12-13: "why am i seeing 'Let this computer renew for you?'
# when i already have enabled it?") — the account is read before the card shows
ro = js[js.index("function renderRenewOffer"):]; ro = ro[:ro.index("\n}\n")]
check("getAccount(o.addr)" in ro and "renewKeyIn(authRenewers(c), o.key)" in ro and "auth_pending" in ro
      and ro.index('show("renewOffer", false)') < ro.index('show("renewOffer", !!(o && state.wallet))'),
      "the wallet hides a renewer's offer whose key the account already has (installed or pending), deciding before it shows")

st = js[js.index("function showTab(name)"):]; st = st[:st.index("\n}\n")]
check(st.index("renderRenewOffer();") > st.index('el.classList.toggle("hidden", el.dataset.tab !== name)'),
      "switching tabs re-applies the offer card's own rule (the tab toggle un-hid it for everyone)")

jv = srcs["apps/nado-android/src/com/nadochain/lease/Lease.java"]
check("(reg + lease - epoch) * 60 * bt" in lib and "(reg + epochs(acc) - ms.optLong(\"epoch\")) * 60 * blockTime(ms)" in jv
      and "(regEpoch + leaseEpochsOf(acc) - ms.epoch) * epochSecs" in js, "time left is the wallet's formula, in every app")
# the 80 % trigger is the renewer's STANDARD rhythm since the rhythms came in (2eb2a0f7) — "like the wallet", as its label says
check("STANDARD => lease * 8 / 10" in lib and "Math.floor(leaseEpochsOf(acc) * 0.8)" in js, "...and so is the 80 % trigger (the Standard rhythm)")
m = re.search(r"const REG_TARGET_MARGIN = (\d+);", js)
check(m and f"pub const MARGIN: i64 = {m.group(1)};" in lib, "the renewer targets the wallet's margin")

T = json.loads(read("apps", "nado-tray", "i18n.json"))
LANGS = ["en", "cs", "es", "pt", "fr", "de", "it", "ru", "zh", "ja", "ko", "ar", "hi", "tr", "id", "vi", "pl"]
check(sorted(T) == sorted(LANGS), "the apps speak the wallet's 17 languages")
ph = lambda s: sorted(re.findall(r"\{\w+\}", s))
bad = [(l, k) for l in LANGS for k, v in T["en"].items() if not T.get(l, {}).get(k) or ph(T[l][k]) != ph(v)]
check(not bad, "every word in every language, placeholders intact " + repr(bad[:5]))
used = set(re.findall(r'w\.t\("(\w+)"', srcs["apps/nado-tray/src/main.rs"])) | set(re.findall(r"R\.string\.(\w+)", "".join(srcs[f] for f in srcs if f.endswith(".java"))))
used |= set(re.findall(r"@string/(\w+)", srcs["apps/nado-android/res/layout/main.xml"]))
used -= {"hOnly", "dOnly"} if '"hOnly": words["hm"]' in srcs["apps/nado-android/strings.py"] else set()   # cut from hm and dh there
check(used <= set(T["en"]), "every word the apps use is in the table " + repr(sorted(used - set(T["en"]))))
check("nado-tray\", \"i18n.json\"" in srcs["apps/nado-android/strings.py"], "Android's strings are generated from the same table")
W = json.loads(read("static", "i18n", "tray.json"))
check(sorted(W) == sorted(LANGS) and all(W[l].get("tray.title") and W[l].get("tray.note") and W[l].get("tray.server") for l in LANGS),
      "the wallet's link line in 17 languages")

offers = re.findall(r"nr::offer_url\(a, c, &keys\) \{ ([^;]+);", tray_body)
check(len(offers) == 2 and all(o.startswith("open_offer(&u") for o in offers),
      "both Allow opens (first start, menu) go through open_offer " + repr(offers))
oo = tray_body[tray_body.index("fn open_offer("):]
oo = oo[:oo.index("\n}\n")]
check("handoff_page(url)" in oo and "open_in_browser(&p)" in oo and "UserChoice" in tray_body and "open::that(url" not in oo and "set_text(url" in oo
      and "notify(" in oo, "open_offer launches the short page in the https handler the owner chose, else copies the link and says so")
rs = re.search(r'pub const RENEW_SCHEME: &str = "(\w+)";', lib)
check(rs and rs.group(1) == "slhdsa128f" and 2 * 17088 > 32767,
      "(why: a new renewer key is SLH-DSA-128f, whose 17,088-byte proof is 34,176 hex characters > Windows' 32,767)")

# NO LAUNCH IS EVER SILENT, IN ANY APP (operator, 2026-12-16: "make sure such fuckups dont come back"). The class: a link
# handed to the OS with its failure thrown away — `let _ = open::that(..)` on Windows, an uncaught
# ActivityNotFoundException on Android. Every launcher call in apps/ lives in ONE guarded helper per platform.
rs_launch = {f: srcs[f].split("#[cfg(test)]")[0] for f in srcs if f.endswith(".rs")}
bare = [f for f, b in rs_launch.items() if re.search(r"let _ = open::|open::that\(\s*(nr::|url|u\b|&u)", b)]
outside = [f for f, b in rs_launch.items() if b.count("open::") != (1 if "fn open_offer(" in b else 0)]
check(not bare and not outside, f"no Rust app launches a link outside open_offer, or drops a launch's failure {bare + outside}")
java = {f: b for f, b in srcs.items() if f.endswith(".java")}
views = sum(b.count("new Intent(Intent.ACTION_VIEW") for b in java.values())
guarded = [b for b in java.values() if "void view(String u)" in b and "catch (android.content.ActivityNotFoundException" in b]
started = sum(len(re.findall(r"startActivity\(new Intent\(Intent\.ACTION_VIEW", b)) for b in java.values())
check(len(guarded) == 1 and started == 1,
      f"Android opens every link through view(), which copies the link and says so when no browser can take it ({started})")

doc = read("doc", "renewal.md")
import importlib.util
sys.path.insert(0, ROOT)
import protocol as P
classes = set(P.LEASE_EPOCHS_BY_CLASS)
check(all(f"`{c}`" in doc for c in classes), "doc/renewal.md names every class the chain grants a lease " + repr(sorted(c for c in classes if f"`{c}`" not in doc)))
check(all(x in doc for x in ("nado-renew", "nado-tray", "nado-lease.apk", "renew_scope", "renew_pop_message", "authWithRenewers")),
      "...and every face, the consensus rule and the wallet invariant")

print(f"\n{len(FAILS)} FAILURES" if FAILS else "\nALL PASS")
sys.exit(1 if FAILS else 0)
