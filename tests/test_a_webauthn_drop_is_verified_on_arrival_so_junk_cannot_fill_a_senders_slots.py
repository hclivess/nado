"""A WEBAUTHN DROP IS VERIFIED ON ARRIVAL, SO JUNK CANNOT FILL A SENDER'S SLOTS.

The drop store (ops/node_attest) holds a device's statement until the wallet it vouches for collects it. The WebAuthn shape
was shape-checked only: four junk statements naming an address took that address's slots on every relay (a drop is forwarded
one hop, and linked peers skip the rate limit), and a few hundred filled the byte budget for everyone (2026-12-17 audit).
Pinned here, with the REAL native kernel and a synthetic apple chain under a test root:
  1. a statement made over THIS sender's challenge is stored;
  2. the same statement is refused for another sender, at another max_block, and against another anchor;
  3. junk is refused, and after any amount of it the real statement is still stored;
  4. with no anchor block on this node a statement is refused, never stored unverified;
  5. the HTTP handler runs the (now blocking) drop in a thread, never on the event loop.
Run: python3 tests/test_a_webauthn_drop_is_verified_on_arrival_so_junk_cannot_fill_a_senders_slots.py
"""
import os as _os, tempfile as _tempfile  # ISOLATION FIRST (CLAUDE.md rule 4): never the live node's HOME or exec files
_os.environ["HOME"] = _tempfile.mkdtemp(prefix="nado-test-wa-drop-")
_os.environ["NADO_EXEC_STATE"] = _os.path.join(_os.environ["HOME"], "exec_state.json")
_os.environ["NADO_EXEC_DA"] = _os.path.join(_os.environ["HOME"], "exec_da")
import atexit, shutil; atexit.register(shutil.rmtree, _os.environ["HOME"], ignore_errors=True)
import base64, hashlib, os, re, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "tests"))
import _attest_fixtures as FX
from ops import attest_native as AN, block_ops, node_attest as NA, transaction_ops as TO
from ops.address_ops import make_address
import protocol as P

passed = failed = 0


def ok(c, m, detail=""):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m + ("" if c else f"  {detail}"))


def addr():
    return make_address(os.urandom(32).hex())


A, B = addr(), addr()
TIP, MB = 5000, 5100
ANCHOR = "11" * 32
chal = TO.register_device_challenge(A, ANCHOR, MB)
att, cdj, root_der = FX.build_apple("get.nadochain.com", chal)
AN.pinned_roots_der = lambda: [root_der]
AN._roots_blob = None
P.DEVICE_ATTEST_ROOT_FINGERPRINTS = frozenset(P.DEVICE_ATTEST_ROOT_FINGERPRINTS | {hashlib.sha256(root_der).hexdigest()})
now = int(time.time()) + 120
TO.agreed_time = lambda h: now                    # this scratch chain holds no duty clocks
anchors = {MB - P.POSW_ANCHOR_OFFSET: ANCHOR, MB + 1 - P.POSW_ANCHOR_OFFSET: ANCHOR}
block_ops.get_block_hash_by_number = lambda n: anchors.get(n)
b64 = lambda b: base64.b64encode(b).decode()
REAL = {"att": b64(att), "cdj": b64(cdj), "rp": "get.nadochain.com"}

# 3 first: junk, as much as the per-sender cap and more, for the real sender
NA._drops.clear(); NA._bytes[0] = 0
junk = [NA.drop(A, MB, {"att": "QUJD" + "A" * i, "cdj": REAL["cdj"], "rp": f"r{i}.example"}, TIP) for i in range(NA.MAX_PER_SENDER + 4)]
ok(not any(j["ok"] for j in junk), "junk WebAuthn statements are refused on arrival", [j for j in junk if j["ok"]][:1])
ok(not NA._drops and NA._bytes[0] == 0, "and none of them takes a slot or a byte")

# 2. the real statement, replayed
r = NA.drop(B, MB, REAL, TIP)
ok(not r["ok"] and "refused" in r["reason"], "a real statement made for one sender is refused for another", r)
r = NA.drop(A, MB + 1, REAL, TIP)
ok(not r["ok"], "and at another max_block (the challenge binds it)", r)
anchors[MB - P.POSW_ANCHOR_OFFSET] = "22" * 32
r = NA.drop(A, MB, REAL, TIP)
ok(not r["ok"], "and when this node's anchor block differs", r)

# 4. no anchor here
anchors.pop(MB - P.POSW_ANCHOR_OFFSET)
r = NA.drop(A, MB, REAL, TIP)
ok(not r["ok"] and "anchor" in r["reason"], "with no anchor block on this node it is refused, not stored unverified", r)
anchors[MB - P.POSW_ANCHOR_OFFSET] = ANCHOR

# 1. the real statement for its own sender
r = NA.drop(A, MB, REAL, TIP)
ok(r["ok"] and not r.get("dup"), "a statement made over this sender's challenge is stored", r)
got = NA.pickup_all(A, TIP)
ok(len(got) == 1 and got[0]["device"] == REAL, "and the wallet's pickup returns exactly it", len(got))

# 5. wiring
src = open(os.path.join(ROOT, "nado.py"), encoding="utf-8").read()
h = src[src.find("async def node_attest_drop("):]
h = h[:h.find("\nasync def ", 10)]
ok(re.search(r"await asyncio\.to_thread\(_na\.drop,", h) is not None, "the drop handler runs the kernel in a thread")
nsrc = open(os.path.join(ROOT, "ops", "node_attest.py"), encoding="utf-8").read()
ok("INVARIANT: every drop in the store, of either shape, has passed the kernel" in nsrc, "the invariant comment is at the drop site")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
