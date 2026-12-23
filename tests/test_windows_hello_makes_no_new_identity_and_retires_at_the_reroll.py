"""WINDOWS HELLO MAKES NO NEW IDENTITY, AND RETIRES AT THE REROLL (protocol.py "WINDOWS HELLO IS RETIRED", 2026-12-16).

The `tpm` class binds on the AIK certificate, and Windows issues one AIK per WINDOWS ACCOUNT on a chip — one PC with N
accounts held N identities (and the same chip one more through the NADO app's `ek` enrolment). The operator: "stop the
new signups", "retire with the next reroll". Pinned under BOTH rule sets:
  1. below TPM_HELLO_SIGNUP_CLOSED_HEIGHT a Hello statement binds a new identity exactly as before (history replays);
  2. from it a Hello statement from a sender that is not already a Hello identity is refused — a fresh account, an
     identity bound to another class, and a sender trying to take another sender's AIK alike;
  3. from it the identities that exist keep renewing: the same AIK, and a re-issued AIK replacing the sender's own;
  4. the other classes (`ek`, `android-key`) are untouched by the rule;
  5. from TPM_HELLO_RETIRED_HEIGHT (dormant on gen 29, 1 on the next chain) no Hello statement and no Hello signature
     renewal is accepted at all, and both gates take the generation-keyed shape (the ledger test pins their values);
  6. the wallet sends a Windows PC that is not already a Hello identity to the NADO app instead of a refused prompt, in
     all 17 languages.
Run: python3 tests/test_windows_hello_makes_no_new_identity_and_retires_at_the_reroll.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-hello-retired-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import json, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()
import protocol as P
from ops import transaction_ops as T, kv_ops, device_attest as DA, block_ops

import _harness
_report = _harness.Report()
check = _report.check

ME, OTHER = "ndo_me", "ndo_other"
AIK_A, AIK_B = "tpm:" + "a" * 64, "tpm:" + "b" * 64
CLOSED = P.TPM_HELLO_SIGNUP_CLOSED_HEIGHT

# the world each case sets: devbind rows {key: (sender, epoch, mode)}, accounts {addr: {devkey}}, and the key the
# statement derives. Signature and chain checks are the kernel's (their own tests); this pins the rule around them.
world = {"rows": {}, "accts": {}, "key": AIK_A}
kv_ops.devbind_get = lambda k: world["rows"].get(k)
kv_ops.recert_latest = lambda a: -1
T.get_account = lambda a, create_on_error=False: world["accts"].get(a)
T.validate_register_referrer = lambda tx, h: None
T.verify_register_device = lambda tx, anchor: {"ok": True}
block_ops.get_block_hash_by_number = lambda n: "00" * 32
DA.device_binding_key = lambda dev, maxs, strict=False, canonical=False, **_kw: world["key"]


def register(height, key, rows=None, accts=None, sender=ME):
    world.update(rows=rows or {}, accts=accts or {}, key=key)
    tx = {"sender": sender, "amount": 0, "fee": 0, "max_block": height, "device": {"att": "x"}}
    try:
        T._validate_register(tx, height)
        return "ok"
    except AssertionError as e:
        return str(e)


fresh = lambda h, k=AIK_A: register(h, k)
# 1. below the gate: a fresh Windows Hello sign-up is accepted, as it always was
check("below the gate a Windows Hello statement makes a new identity, as before", fresh(CLOSED - 1) == "ok", fresh(CLOSED - 1))
# 2. from the gate: no new identity
r = fresh(CLOSED)
check("from the gate a fresh account's Windows Hello statement is refused", "sign-ups are closed" in r, r)
check("...and the refusal names where to go instead (the NADO app)", "NADO app" in r and "get.nadochain.com" in r, r)
r = register(CLOSED, AIK_A, rows={"ek:" + "e" * 64: (ME, 0, "perm")}, accts={ME: {"devkey": "ek:" + "e" * 64}})
check("an identity bound to the chip itself (ek) cannot add a Windows Hello one", "sign-ups are closed" in r, r)
r = register(CLOSED, AIK_A, rows={AIK_A: (OTHER, 0, "lease")}, accts={OTHER: {"devkey": AIK_A}})
check("another sender's AIK cannot move to a new identity", "sign-ups are closed" in r, r)
# 3. existing Hello identities keep renewing
r = register(CLOSED, AIK_A, rows={AIK_A: (ME, 0, "lease")}, accts={ME: {"devkey": AIK_A}})
check("an existing Windows Hello identity renews with its own AIK", r == "ok", r)
r = register(CLOSED, AIK_B, rows={AIK_A: (ME, 0, "lease")}, accts={ME: {"devkey": AIK_A}})
check("an existing Windows Hello identity renews with a re-issued AIK (no new identity)", r == "ok", r)
r = register(CLOSED, AIK_B, rows={AIK_A: (OTHER, 0, "lease")}, accts={ME: {"devkey": AIK_A}})
check("...but not once its old AIK backs someone else (it is no longer a Hello identity)", "sign-ups are closed" in r, r)
# 4. other classes are untouched
for k in ("ek:" + "e" * 64, "android-key:" + "c" * 64):
    check(f"{k.split(':')[0]}: a fresh sign-up is still accepted from the gate", fresh(CLOSED + 60, k) == "ok", fresh(CLOSED + 60, k))

# 5. the reroll: nothing Windows Hello at all
P.TPM_HELLO_RETIRED_HEIGHT, was = CLOSED + 600, P.TPM_HELLO_RETIRED_HEIGHT
r = register(CLOSED + 600, AIK_A, rows={AIK_A: (ME, 0, "lease")}, accts={ME: {"devkey": AIK_A}})
check("from the retirement height even an existing Windows Hello identity's statement is refused", "retired" in r and "NADO app" in r, r)
check("...and the other classes still sign up there", fresh(CLOSED + 600, "ek:" + "e" * 64) == "ok")


def assertion(height):
    world.update(rows={AIK_A: (ME, 0, "lease")}, accts={ME: {"devkey": AIK_A, "devcred": "a5"}})
    try:
        T.verify_register_assertion({"sender": ME, "max_block": height, "device": {"sig": "", "ad": ""}}, "00" * 32)
        return "ok"
    except AssertionError as e:
        return str(e)


r = assertion(CLOSED + 600)
check("from the retirement height a Windows Hello signature renewal is refused", "retired" in r, r)
r = assertion(CLOSED + 599)
check("below it the signature renewal goes on to its own checks (not refused as retired)", "retired" not in r, r)
P.TPM_HELLO_RETIRED_HEIGHT = was
src = open(os.path.join(ROOT, "protocol.py")).read()
check("TPM_HELLO_SIGNUP_CLOSED_HEIGHT is generation-keyed and 1 on the next chain",
      re.search(r"^TPM_HELLO_SIGNUP_CLOSED_HEIGHT = \d+ if CHAIN_GENERATION == 29 else 1\b", src, re.M) is not None)
check("TPM_HELLO_RETIRED_HEIGHT is dormant now and 1 on the next chain",
      P.TPM_HELLO_RETIRED_HEIGHT == 1 << 62 and re.search(r"^TPM_HELLO_RETIRED_HEIGHT = \(1 << 62\) if CHAIN_GENERATION == 29 else 1\b", src, re.M) is not None)
check("both reach the wallet through /protocol.js", {"TPM_HELLO_SIGNUP_CLOSED_HEIGHT", "TPM_HELLO_RETIRED_HEIGHT"} <= set(P.CLIENT_EXPORTS))

# 6. the wallet
js = open(os.path.join(ROOT, "static", "interface.js"), encoding="utf-8").read()
i = js.index("const device = await attestDevice(state.wallet.address, anchorHash, targetBlock);")
pre = js[i - 700:i]
check("the wallet sends a Windows PC to the NADO app before any Windows Hello prompt once the chain refuses it",
      "const appSys = pcJoinsWithApp();" in pre and "throw new NeedsApp(appSys)" in pre
      and 'if (sys === "windows") return helloClosed() ? sys : "";' in js)
check("helloClosed reads both gates and lets an existing Windows Hello identity renew",
      all(x in js for x in ("P.TPM_HELLO_SIGNUP_CLOSED_HEIGHT", "P.TPM_HELLO_RETIRED_HEIGHT", 'state.devbind.cls === "tpm"')))
L = json.load(open(os.path.join(ROOT, "static", "i18n", "device.json"), encoding="utf-8"))
KEYS = ("device.appStarted", "device.appNext", "device.appLinux", "device.appAgain")
check("the next step is said in all 17 languages", len(L) == 17 and all(L[l].get(k) for l in L for k in KEYS))
check("...and every one names the NADO app", all("NADO" in L[l]["device.appNext"] for l in L))
_report.done()
