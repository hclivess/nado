"""A DROPPED PROOF RENEWS AN IDENTITY ONLY FROM ITS OWN DEVICE (ops/node_attest foreign_device_reason / register_from_drop;
the wallet's twin is tests/test_a_wallet_uses_a_dropped_proof_unasked_only_from_its_own_device.mjs).

2026-12-18 review: the relay keeps a dropped statement after checking it was made FOR the named address, not BY the
owner's device, and any device can make one. A node due a renewal signed a register around whatever arrived, so a
stranger's proof rebound the node onto the stranger's device, which could later be moved away to end the node's lease.

  1. the node's own bound device renews it unasked (local store and peer poll alike reach register_from_drop);
  2. another device's proof is left unused, never signed or merged, and the reason names both devices and the
     config key that moves the node;
  3. a node with no device yet takes its operator's first statement;
  4. the operator moves the node by naming the new device as attest_device;
  5. a chip statement's handle is derived from the statement itself ("ek:" + endorsement id), as consensus binds it;
  6. a phone moving to its phone-id key is still the phone bound under its certificate key (consensus's same rule);
  7. once the account's device is bound to ANOTHER address on chain, the node is back where a fresh node starts and
     takes a statement again (a stranger's spent device cannot lock its operator out); a row still naming this
     address, a missing row or an unreadable one keeps it refusing (fail closed).
Run: python3 tests/test_a_dropped_proof_renews_an_identity_only_from_its_own_device.py
"""
import os as _os, tempfile as _tempfile  # ISOLATION FIRST (CLAUDE.md rule 4)
_os.environ["HOME"] = _tempfile.mkdtemp(prefix="nado-drop-own-device-")
_os.environ["NADO_EXEC_STATE"] = _os.path.join(_os.environ["HOME"], "exec_state.json")
_os.environ["NADO_EXEC_DA"] = _os.path.join(_os.environ["HOME"], "exec_da")
import atexit, shutil; atexit.register(shutil.rmtree, _os.environ["HOME"], ignore_errors=True)
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from ops import node_attest as NA          # noqa: E402
import ops.transaction_ops as TX           # noqa: E402

fails = 0


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  {detail}"))
    if not ok:
        fails += 1


def chip(ek):
    return {"ek": ek, "id": "e" * 16, "certinfo": "aa", "sig": "bb"}


OWN, OTHER, NEW = "1" * 64, "2" * 64, "3" * 64
bound = {"handle": "ek:" + OWN}
NA.bind_info = lambda address, acc=None: {"bind_handle": bound["handle"]}

merged = []


class Mem:
    address = "ndo-test-node"
    keydict = {}
    latest_block = {"block_number": 1000}
    transaction_pool = {}

    def merge_transaction(self, tx, user_origin=False):
        merged.append(tx)
        return {"result": True, "message": "ok"}

    def enqueue_gossip(self, tx):
        pass


TX.construct_register_tx = lambda keydict, mb, device=None: {"recipient": "register", "device": device, "max_block": mb}
mem = Mem()

check("5. a chip statement's handle is the endorsement identity, as consensus binds it",
      NA.drop_binding_keys(chip(OWN), 1000)[0] == "ek:" + OWN, NA.drop_binding_keys(chip(OWN), 1000))

r = NA.register_from_drop(mem, {"device": chip(OWN), "max_block": 1100})
check("1. the node's own bound device renews it unasked", r.get("result") is True and len(merged) == 1, r)

merged.clear()
r = NA.register_from_drop(mem, {"device": chip(OTHER), "max_block": 1100, "from": "203.0.113.9"})
check("2. another device's proof is never signed or merged", r.get("result") is False and merged == [], (r, merged))
msg = r.get("message") or ""
check("2. ...and the reason names both devices and the config key that moves the node",
      ("ek:" + OWN)[:28] in msg and ("ek:" + OTHER)[:28] in msg and "attest_device" in msg, msg)
check("2. ...and the node's last attempt records it", NA.last_attempt().get("ok") is False
      and "another device" in (NA.last_attempt().get("message") or ""), NA.last_attempt())

check("2. a statement whose handle cannot be derived is a stranger's too",
      NA.foreign_device_reason("a", {"att": "not-cbor", "cdj": "", "rp": ""}, 1000, config={}) != "")

bound["handle"] = None
check("3. a node with no device yet takes its operator's first statement",
      NA.foreign_device_reason("a", chip(OTHER), 1000, config={}) == "")
bound["handle"] = "ek:" + OWN
check("4. the operator moves the node by naming the new device",
      NA.foreign_device_reason("a", chip(NEW), 1000, config={"attest_device": "ek:" + NEW}) == "")
check("4. ...and naming one device moves it to that device only",
      NA.foreign_device_reason("a", chip(OTHER), 1000, config={"attest_device": "ek:" + NEW}) != "")

# 6. a phone moving to its phone-id key (protocol.PHONE_KEY_SEASON_HEIGHT) is still the bound phone: consensus takes it
# while its certificate key is the account's devkey, so the node does too
_real = NA.drop_binding_keys
NA.drop_binding_keys = lambda device, mb: ("android-key:phoneid", "android-key:cert")
bound["handle"] = "android-key:cert"
check("6. a phone's statement under its new phone-id key renews the identity bound under its certificate key",
      NA.foreign_device_reason("a", {"att": "x", "cdj": "y", "rp": "z"}, 1000, config={}) == "")
bound["handle"] = "android-key:elsewhere"
check("6. ...and a phone bound nowhere near this account is still a stranger",
      NA.foreign_device_reason("a", {"att": "x", "cdj": "y", "rp": "z"}, 1000, config={}) != "")
NA.drop_binding_keys = _real

# 7. the bound device moved to another address on chain -> the node takes a statement again; anything else keeps it bound
import ops.kv_ops as KV                    # noqa: E402
_rows = {}
KV.devbind_get = lambda key: _rows.get(key)
bound["handle"] = "ek:" + OWN
_rows["ek:" + OWN] = ("someone-else", 900, "lease")
check("7. a node whose device is now bound to another address takes a new device's statement",
      NA.foreign_device_reason("a", chip(OTHER), 1000, config={}) == "")
merged.clear()
r = NA.register_from_drop(mem, {"device": chip(OTHER), "max_block": 1100})
check("7. ...and signs it", r.get("result") is True and len(merged) == 1, r)
_rows["ek:" + OWN] = ("a", 900, "lease")
check("7. a device still bound to this address keeps refusing strangers",
      NA.foreign_device_reason("a", chip(OTHER), 1000, config={}) != "")
_rows.clear()
check("7. a missing binding row keeps refusing (fail closed)",
      NA.foreign_device_reason("a", chip(OTHER), 1000, config={}) != "")
def _boom(key):
    raise RuntimeError("db closed")
KV.devbind_get = _boom
check("7. an unreadable binding row keeps refusing (fail closed)",
      NA.foreign_device_reason("a", chip(OTHER), 1000, config={}) != "")

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
