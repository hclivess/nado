"""A PHONE SIGNS UP WITH THE NADO APP, AND THE PASSKEY SERVICE ONLY RENEWS ITS OWN KEY (protocol.py, 2026-12-17,
operator: "App is the one path").

On one phone the passkey service and the NADO app attest under different certificates, so nothing on chain ties them to
one phone; with both able to make an identity, one phone held two. From ANDROID_APP_SIGNUP_HEIGHT one app makes phone
identities. Pinned under BOTH rule sets:
  1. below the height every verdict is the old one: the passkey signs up and moves, the app only takes over the
     sender's own phone binding (history replays);
  2. from it the NADO app signs a newcomer up, takes over the sender's passkey binding and renews its own key; the
     passkey service renews the very key whose row names the sender and nothing else — no sign-up, no move, no re-key;
  3. the newcomer's whole journey is reachable, and only for a phone that can join: Start checks the phone first (the
     relay grades the passkey statement, never submitted), a phone that passes is shown the app (download first, the
     address copied), one that fails is told why and shown no download, the app's Allow carries the join and a due
     renewal, a newcomer with no balance is told it is in, and every new string is in all 17 languages;
  4. the gate is generation-keyed, in the ledger and doc/reroll.md, and exported to the wallet.
Run: python3 tests/test_a_phone_signs_up_with_the_nado_app_and_the_passkey_only_renews.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-app-signup-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import json, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()
import protocol as P
# Synthetic chains here are not the five-certificate remote-provisioning chain; that rule has its own test
# (test_a_phone_key_is_bound_only_under_the_remote_provisioning_chain.py), so it is held off for this one.
P.ANDROID_RKP_CHAIN_HEIGHT = 1 << 62
from ops import transaction_ops as T, kv_ops, device_attest as DA, block_ops

import _harness
_report = _harness.Report()
check = _report.check

A, B = "ndo_a", "ndo_b"
K1, K2 = "android-key:" + "1" * 64, "android-key:" + "2" * 64
GMS, APP = "com.google.android.gms", "com.nadochain.lease"
GATE = 800_000
EPOCH = GATE // P.EPOCH_LENGTH

# the world: devbind rows and each account's own device. The kernel's signature and chain checks and the origin parse
# are their own tests' (test_an_android_identity_needs_a_locked_phone_and_a_pinned_app); this pins the rule after them.
world = {"rows": {}, "devkey": {}, "key": K1, "app": GMS}
kv_ops.devbind_get = lambda k: world["rows"].get(k)
kv_ops.recert_latest = lambda a: -1
kv_ops.lease_of = lambda a, e: P.LEASE_EPOCHS_BY_CLASS["android-key"]
kv_ops.devevict_voided = lambda a, e: -1
T.get_account = lambda a, create_on_error=False: {"devkey": world["devkey"][a]} if a in world["devkey"] else None
T.validate_register_referrer = lambda tx, h: None
T.verify_register_device = lambda tx, anchor: {"ok": True}
block_ops.get_block_hash_by_number = lambda n: "00" * 32
DA.device_binding_key = lambda dev, maxs, strict=False, canonical=False, device_apps=(): world["key"]
DA.android_statement_origin = lambda dev: {"locked": True, "boot": 0, "rot_der": True, "app": world["app"]}   # a genuine phone (one-byte root-of-trust fields, ANDROID_ROT_DER_HEIGHT)
DA.android_key_app = lambda origin, apps: origin["app"]
was = P.ANDROID_APP_SIGNUP_HEIGHT, P.ANDROID_KEY_ORIGIN_HEIGHT, P.DEVICE_SUPERSEDED_GUARD_HEIGHT
P.ANDROID_KEY_ORIGIN_HEIGHT, P.DEVICE_SUPERSEDED_GUARD_HEIGHT = 1, 1 << 62


def register(height, app, key, sender, rows=None, devkey=None):
    """`sender` registers with phone key `key`, its statement made by `app`; `rows` the devbind rows, `devkey` each
    account's own device."""
    world.update(rows=rows or {}, devkey=devkey or {}, key=key, app=app)
    tx = {"sender": sender, "amount": 0, "fee": 0, "max_block": height, "device": {"att": "x"}}
    try:
        T._validate_register(tx, height)
        return "ok"
    except AssertionError as e:
        return str(e)


own_k1 = dict(rows={K1: (A, 0, "lease")}, devkey={A: K1})          # A holds K1
for label, gate in (("below", 1 << 62), ("from", GATE)):
    P.ANDROID_APP_SIGNUP_HEIGHT = gate
    h = GATE
    r_gms_new = register(h, GMS, K1, A)
    r_gms_own = register(h, GMS, K1, A, **own_k1)
    r_gms_rekey = register(h, GMS, K2, A, **own_k1)
    r_app_new = register(h, APP, K2, B)
    r_app_take = register(h, APP, K2, A, **own_k1)
    r_app_own = register(h, APP, K2, A, rows={K2: (A, 0, "lease")}, devkey={A: K2})
    if label == "below":
        check("below the height the passkey signs a newcomer up, as before", r_gms_new == "ok", r_gms_new)
        check("...and re-keys an identity, as before", r_gms_rekey == "ok", r_gms_rekey)
        check("below the height the NADO app makes no identity", "renews the identity" in r_app_new, r_app_new)
        check("...and takes over the sender's own phone binding", r_app_take == "ok", r_app_take)
    else:
        check("from the height the passkey signs no newcomer up, and says the NADO app does",
              "sign up with the NADO app" in r_gms_new, r_gms_new)
        check("...and re-keys no identity (a second certificate on one phone)", "sign up with the NADO app" in r_gms_rekey, r_gms_rekey)
        r = register(h, GMS, K1, B, **own_k1)
        check("...and moves no key to another sender", "sign up with the NADO app" in r, r)
        check("from the height the NADO app signs a newcomer up", r_app_new == "ok", r_app_new)
        check("...and takes over the sender's passkey binding", r_app_take == "ok", r_app_take)
    check(f"{label} the height the passkey renews the very key it holds", r_gms_own == "ok", r_gms_own)
    check(f"{label} the height the NADO app renews its own key", r_app_own == "ok", r_app_own)
P.ANDROID_APP_SIGNUP_HEIGHT, P.ANDROID_KEY_ORIGIN_HEIGHT, P.DEVICE_SUPERSEDED_GUARD_HEIGHT = was


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


# 3. the newcomer's journey
ui = src("static/interface.js")
f = ui[ui.index("function androidAppSignup()"):]
f = f[:f.index("\n}\n")]
check("the wallet sends an Android phone to the app from the gate, read from the chain's exported height",
      "P.ANDROID_APP_SIGNUP_HEIGHT" in f and "onAndroidPhone()" in f and "state.latest < h" in f)
# a phone is known by its chip as well as its UA (desktop-site mode, 2026-12-18): the full check is
# tests/test_a_phone_in_desktop_site_mode_is_still_sent_to_the_nado_app.mjs
_p = ui[ui.index("function onAndroidPhone()"):]
_p = _p[:_p.index("\n}\n")]
check("...and a phone is known by its UA or by its own android-key verdict", "/Android/i" in _p and '"android-key"' in _p)
check("...but never a phone already bound (it renews with no prompt)", 'db.cls === "android-key"' in f)
reg = ui[ui.index("function computeRegisterTx("):]
reg = reg[:reg.index("\nfunction ")]
check("Start on such a phone CHECKS it first (the relay grades the passkey statement) and never submits that statement",
      "androidAppSignup()" in reg and reg.index("await attestDevice(") < reg.index("if (!device)") < reg.index("androidAppSignup()")
      < reg.index("return buildRegisterTx(state.wallet, targetBlock, null, nowSeconds(), device)"))
q = ui[ui.index("function phoneQualifies()"):]
q = q[:q.index("\n}\n")]
check("a phone qualifies by the pre-flight's verdict on its own statement; a cancelled prompt is no verdict",
      "readDeviceStatus()" in q and all(r in q for r in ('"none"', '"unbindable"', '"expired"', '"batch"', '"unlocked"')))
fix = ui[ui.index("function renderMineFix("):]
fix = fix[:fix.index("\nfunction ")]
check("the app card leads with the download: the Android badge (appBadges, served beside the wallet)",
      'appBadges(["android"])' in fix and "fix.androidH" in fix)
check("no download for a phone that cannot join, and a one-tap check (no download) for one not checked yet",
      fix.index("phoneQualifies() === false") < fix.index("phoneQualifies() !== true") < fix.index('appBadges(["android"])')
      and "fix.androidCheckH" in fix)
check("the device status line points at the app before a phone has joined",
      "androidAppSignup() && phoneQualifies() !== false && !(state.lastMs && state.lastMs.registered_present === true)" in ui)
allow = ui[ui.index("async function renewOfferAllow("):]
allow = allow[:allow.index("\nasync function ")] if "\nasync function " in allow else allow
check("a phone with no balance is told it is in (join) or renewed, not shown the renewer's fee failing",
      "o.funds < renewerChangeFeeCap()" in allow and "renew.joinedTitle" in allow and "renew.renewedTitle" in allow)
check("the wallet card names a newcomer's Allow a join", "renew.joinTitle" in ui and "o.fresh = !(acc && acc.devkey)" in ui)
plan = src("apps/nado-android/src/com/nadochain/lease/Plan.java")
auto = src("apps/nado-android/src/com/nadochain/lease/Auto.java")
check("the app's Allow carries the join and a due renewal", "public static boolean offerRenews(" in plan
      and "Plan.offerRenews(" in auto and "fresh(acc)" in auto)
lt = src("apps/nado-android/test/LeaseTest.java")
check("the Java test pins it (build.sh runs it)", "a never-registered address's Allow is its join" in lt
      and "one not due yet leaves the Allow bare" in lt)
tables = json.loads(src("apps/nado-tray/i18n.json"))
for k in ("joinPhone", "joinLine", "pausedAllowB", "noAttestJoin"):
    check(f"the app's {k} is in all 17 languages", len(tables) == 17 and all(tables[l].get(k) for l in tables))
for p, keys in (("static/i18n/device.json", ("device.appSignup", "device.appSignupLine", "device.appCheckLine")),
                ("static/i18n/misc.json", ("fix.androidH", "fix.androidP", "fix.android", "fix.androidCopy", "fix.androidCheckH", "fix.androidCheckP")),
                ("static/i18n/renew.json", ("renew.joinTitle", "renew.joinBody", "renew.joinedTitle", "renew.joinedBody",
                                            "renew.phoneJoined", "renew.renewedTitle", "renew.renewedBody"))):
    t = json.loads(src(p))
    for k in keys:
        check(f"the wallet's {k} is in all 17 languages", len(t) == 17 and all(t[l].get(k) for l in t))

# 4. the gate
pro = src("protocol.py")
check("ANDROID_APP_SIGNUP_HEIGHT is generation-keyed and 1 on the next chain",
      re.search(r"^ANDROID_APP_SIGNUP_HEIGHT = \d+ if CHAIN_GENERATION == 29 else 1\b", pro, re.M) is not None)
check("the gate is in the gate ledger and doc/reroll.md",
      "ANDROID_APP_SIGNUP_HEIGHT (" in pro and "`ANDROID_APP_SIGNUP_HEIGHT`" in src("doc/reroll.md"))
check("the wallet reads the height from the chain's exports", "ANDROID_APP_SIGNUP_HEIGHT" in P.CLIENT_EXPORTS)
_report.done()
