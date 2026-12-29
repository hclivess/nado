"""THE APP'S FIRST SIGNING KEY ONLY RENEWS ONCE THE STORE KEY SIGNS PHONES UP (protocol.py ANDROID_STORE_KEY_HEIGHT, #263).

Google Play needs an RSA key; the app's first key is EC. A phone gives each signer its own phone id, so two keys that
both sign up would let every phone hold two identities, and dropping the first would end every current phone's renewals.
Pinned under BOTH rule sets:
  1. below the height the first key signs up, takes over and renews as before, and the store key is refused;
  2. from it the store key signs up, takes over the sender's own binding and renews; the first key renews the live
     binding that names the sender, and makes, moves, takes over and revives nothing;
  3. a stranger's signature is refused on both sides; the store pin binds on the attested phone id, like the first;
  4. the first pin stays, and the gate is generation-keyed, in the ledger and in doc/reroll.md.
Run: python3 tests/test_the_apps_first_signing_key_only_renews_once_the_store_key_signs_up.py
"""
import os
import _harness
_harness.isolate("nado-test-store-key-")
import re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()
import protocol as P
P.ANDROID_RKP_CHAIN_HEIGHT = 1 << 62      # the five-certificate chain has its own test
from ops import transaction_ops as T, kv_ops, device_attest as DA, block_ops

T_ = _harness.Report()
check = T_.check
A, B = "ndo_a", "ndo_b"
K1, K2 = "android-key:" + "1" * 64, "android-key:" + "2" * 64
FIRST, STORE = P.ANDROID_KEY_APPS[1][1], P.ANDROID_STORE_APP[1]
H = 900_000
NOW = H // P.EPOCH_LENGTH
world = {}
kv_ops.devbind_get = lambda k: world["rows"].get(k)
kv_ops.recert_latest = lambda a: -1
kv_ops.live_until = lambda a, e: NOW + 5 if a in world["live"] else NOW
kv_ops.lease_of = lambda a, e: P.LEASE_EPOCHS_BY_CLASS["android-key"]
kv_ops.devevict_voided = lambda a, e: -1
T.get_account = lambda a, create_on_error=False: {"devkey": world["devkey"][a]} if a in world["devkey"] else None
T.validate_register_referrer = lambda tx, h: None
T.verify_register_device = lambda tx, anchor: {"ok": True}
block_ops.get_block_hash_by_number = lambda n: "00" * 32
DA.device_binding_key = lambda *a, **k: world["key"]
DA.android_statement_origin = lambda dev: {"locked": True, "boot": 0, "rot_der": True,
                                           "packages": ["com.nadochain.lease"], "digests": [world["signer"]]}
P.DEVICE_SUPERSEDED_GUARD_HEIGHT = 1 << 62


def register(signer, key, sender, rows=None, devkey=None, live=(A, B)):
    world.update(rows=rows or {}, devkey=devkey or {}, key=key, signer=signer, live=live)
    try:
        T._validate_register({"sender": sender, "amount": 0, "fee": 0, "max_block": H, "device": {"att": "x"}}, H)
        return "ok"
    except AssertionError as e:
        return str(e)


own = dict(rows={K1: (A, NOW - 50, "lease")}, devkey={A: K1})
was = P.ANDROID_STORE_KEY_HEIGHT
for side, gate in (("below", H + 1), ("from", H)):
    P.ANDROID_STORE_KEY_HEIGHT = gate
    new = side == "from"
    r = register(FIRST, K1, A, **own)
    check(f"{side} the height a phone in use renews with the version it has", r == "ok", r)
    for what, args in (("signs a newcomer up", dict(key=K2, sender=B)),
                       ("takes over the sender's other binding", dict(key=K2, sender=A, **own)),
                       ("moves a phone to another identity", dict(key=K1, sender=B, **own)),
                       ("revives a lapsed binding", dict(key=K1, sender=A, live=(), **own))):
        r = register(FIRST, **args)
        ok = r.startswith("register: this version of the NADO app renews phones") if new else r == "ok"
        check(f"{side} the height the first key {'never ' if new else ''}{what}", ok, r)
        r = register(STORE, **args)
        ok = r == "ok" if new else "not made by its passkey service or the NADO app" in r
        check(f"{side} the height the store key {'' if new else 'never '}{what}", ok, r)
    r = register("ab" * 32, K1, A, **own)
    check(f"{side} the height any other signer is refused", "not made by its passkey service or the NADO app" in r, r)
    check(f"{side} the height the phone-id pins are the app's accepted keys",
          P.android_device_apps_at(H) == ((P.ANDROID_KEY_APPS[1], P.ANDROID_STORE_APP) if new else (P.ANDROID_KEY_APPS[1],)))
P.ANDROID_STORE_KEY_HEIGHT = was

check("the first key stays pinned: dropping it ends every current phone's renewals",
      ("com.nadochain.lease", "8fce3e98b1011e145b9bdd7e6a322aedc4bcdfdf3cacbf600edcf71b2bc74bd3") in P.ANDROID_KEY_APPS)
pro = open(os.path.join(ROOT, "protocol.py"), encoding="utf-8").read()
check("the gate is generation-keyed and 1 on the next chain",
      re.search(r"^ANDROID_STORE_KEY_HEIGHT = (\(1 << 62\)|\d+) if CHAIN_GENERATION == 29 else 1\b", pro, re.M) is not None)
check("the gate is in the ledger and doc/reroll.md", "ANDROID_STORE_KEY_HEIGHT (" in pro
      and "`ANDROID_STORE_KEY_HEIGHT`" in open(os.path.join(ROOT, "doc/reroll.md"), encoding="utf-8").read())
T_.done()
