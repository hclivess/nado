"""A RENEWER'S OFFER SHOWS A PAIRING CODE, AND A COPIED ADDRESS IS CONFIRMED BEFORE IT IS KEPT (2026-12-17 review of the
attestation apps).

Anyone can make a `#renew` link for any address: its proof of possession is the sender's own key over a public message,
and a phone statement is whatever phone made it. An owner who allowed a stranger's link would bind their identity to the
stranger's phone, or give the stranger's key a renewer's place (the oldest renewer makes room). Pinned:
  1. one pairing code, blake2b(["renew-pair-v1", key hex]) as XXXX-XXXX-XXXX-XXXX: the node's own hash gives the vector, and the
     wallet (renewPairCode), the desktop renewer (pair_code, its cargo test) and the phone app (Renew.pairCode, checked by
     build.sh through RenewTool before and after the shrink) all compute that formula on that vector;
  2. the wallet's Allow card shows it whenever Allow can be pressed, in all 17 languages; the tray shows it under Allow,
     the phone under its Allow/Join button, the headless --offer on stderr;
  3. the phone app keeps no address from the clipboard without a dialog that shows it — on first start and from the
     paste button — and an address the owner turned down is not offered again on the next focus.
Run: python3 tests/test_a_renewer_offer_shows_a_pairing_code.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-pair-code-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import json, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "tests"))
from ops.auth_ops import blake2b_hash
import _harness
_report = _harness.Report()
check = _report.check


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


h = blake2b_hash(["renew-pair-v1", "ab" * 32])[:16].upper()
VEC = "-".join(h[i:i + 4] for i in range(0, 16, 4))
check("the node's own hash gives the vector every implementation is checked against", VEC == "094D-EA6F-E73B-3176", VEC)
check("the code is 64 bits: 32 could be ground to a match with a key seen once (third review)", len(VEC.replace("-", "")) == 16)

rs, js = src("apps/nado-renew/src/lib.rs"), src("static/interface.js")
check("desktop: pair_code is blake2b over [\"renew-pair-v1\", key] and its cargo test pins the vector",
      'json!(["renew-pair-v1", public_key_hex])' in rs and f'assert_eq!(pair_code(&"ab".repeat(32)), "{VEC}");' in rs)
check("wallet: renewPairCode is the same formula",
      'function renewPairCode(pk) { const h = blake2bHash(["renew-pair-v1", pk]).slice(0, 16).toUpperCase(); return [0, 4, 8, 12].map((i) => h.slice(i, i + 4)).join("-"); }' in js)
L = "apps/nado-android/"
renew, build = src(L + "src/com/nadochain/lease/Renew.java"), src(L + "build.sh")
check("phone: Renew.pairCode is the same formula, and the build refuses an APK whose code differs from the vector",
      'new JSONArray().put("renew-pair-v1").put(publicKeyHex)' in renew and f'"code":"{VEC}"' in build
      and '"op\\":\\"pair_code\\"' in build)

card = js[js.index("function renderRenewOffer()"):]
card = card[:card.index("\n}\n")]
check("wallet: whenever Allow can be pressed the card shows the code for the key in the link",
      'if (ok) note = i18("renew.pairCode"' in card and "renewPairCode(o.pk)" in card
      and card.index('if (ok) note = i18("renew.pairCode"') < card.index('$("btnRenewAllow").disabled = !ok;'))
w = json.loads(src("static/i18n/renew.json"))
check("wallet: the card's line is in all 17 languages with its {c}",
      len(w) == 17 and all("{c}" in w[l].get("renew.pairCode", "") for l in w))
# the code proves nothing when the sender shows it on their own screen too (2026-12-17 second review): every language
# sends the owner to the NADO app on the device in front of them
check("wallet: the line compares against the NADO app on the owner's own device, in every language",
      "on your own phone or computer, in front of you" in w["en"]["renew.pairCode"]
      and all("NADO" in w[l]["renew.pairCode"] for l in w)
      and "allow only when the NADO app on your own phone or computer" in js)
tray = src("apps/nado-tray/src/main.rs")
check("tray: the code sits under Allow and leaves with it",
      'nr::pair_code(&keys.public_key)' in tray and "menu.insert(&pair, 2)" in tray and "menu.remove(&pair)" in tray)
check("headless: --offer prints the code on stderr, the link alone on stdout", "eprintln!(\"pairing code" in rs)
ui, lay = src(L + "src/com/nadochain/lease/MainActivity.java"), src(L + "res/layout/main.xml")
check("phone: the code shows under Allow/Join", 'android:id="@+id/pair"' in lay
      and "pc.setVisibility(v.kind == Auto.ALLOW && pair != null ? View.VISIBLE : View.GONE);" in ui)
a = json.loads(src("apps/nado-tray/i18n.json"))
for k in ("pairCode", "adoptT", "adoptB", "adoptYes"):
    check(f"app: {k} is in all 17 languages", len(a) == 17 and all(a[l].get(k) for l in a))
check("app: the confirm names the address and the pairing line names the code in every language",
      all("{a}" in a[l]["adoptB"] and "{t}" in a[l]["pairCode"] for l in a))

# 3. the clipboard
writes = [m.start() for m in re.finditer(r'putString\("address"', ui)]
check("phone: exactly one place stores the address, inside the confirm's positive button",
      len(writes) == 1 and ui.rfind("setPositiveButton(R.string.adoptYes", 0, writes[0]) > ui.rfind("void adopt(String a)", 0, writes[0]) > 0)
focus = ui[ui.index("public void onWindowFocusChanged"):]
focus = focus[:focus.index("\n    }")]
check("phone: first start offers the copied address, never one the owner turned down",
      "adopt(a)" in focus and "!a.equals(declined)" in focus and "asking" in focus)
paste = ui[ui.index("findViewById(R.id.paste)"):]
paste = paste[:paste.index("});")]
check("phone: the paste button goes through the same confirm", "adopt(a);" in paste)
check("phone: a newline in a string reaches the screen (aapt2 folds a raw one)", '.replace("\\n", "\\\\n")' in src(L + "strings.py"))
_report.done()
