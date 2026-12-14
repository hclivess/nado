"""#220: a sender and a recipient on DIFFERENT relays meet — the message pool is push-gossiped like transactions.

Before, POST /message admitted an envelope into the local pool only, while doc/messaging.md promised gossip. A mesh of
three relays here runs the real MessagePool admission and the real ops.message_gossip push; the checks:
  - an envelope posted to relay A is held by B and C (a recipient polling either finds it);
  - the flood ends: each relay forwards a first sight once, and a duplicate is never re-pushed;
  - a relay that refuses an envelope (a bad signature, no PoW) forwards nothing;
  - nado.py wires it: POST /message enqueues only newly_admitted envelopes and a worker drains the queue.
"""
import os as _os, tempfile as _tempfile  # ISOLATION FIRST (CLAUDE.md rule 4): never the live node's HOME or exec files
_os.environ["HOME"] = _tempfile.mkdtemp(prefix="nado-test-")
_os.environ["NADO_EXEC_STATE"] = _os.path.join(_os.environ["HOME"], "exec_state.json")
_os.environ["NADO_EXEC_DA"] = _os.path.join(_os.environ["HOME"], "exec_da")
import asyncio, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from ops.message_pool import MessagePool, pow_ok, MSG_POW_BITS
from ops.message_gossip import newly_admitted, push

FAILS = []
def check(name, cond, detail=""):
    print(("PASS  " if cond else "FAIL  ") + name + ("" if cond else f"  {detail}"))
    if not cond:
        FAILS.append(name)

def mine(env):
    i = 0
    while True:
        env["pow"] = f"{i:x}"
        if pow_ok(env, MSG_POW_BITS):
            return env
        i += 1

def envelope(ct="ciphertext", sig="SIG"):
    return mine({"v": 1, "sender": "ndoAAAA", "public_key": "PK", "tag": "beef", "hdr": "H", "nonce": "N",
                 "ct": ct, "ts": 1000, "pow": "0", "sig": sig})

class Relay:
    """One node: its pool, its peers, and the POST /message path (admit -> push a first sight, minus the sender)."""
    def __init__(self, name, mesh):
        self.name, self.mesh, self.pool, self.pushed = name, mesh, MessagePool(), 0
        self.verify = lambda pk, sender, env: env["sig"] == "SIG"

    async def receive(self, env, from_ip=None):
        ok, why, mid = self.pool.add_message(dict(env), 1000, lambda a: True, self.verify)
        if newly_admitted(ok, why):
            peers = [n for n in self.mesh if n != self.name]
            async def post(peer, e):
                self.pushed += 1
                await self.mesh[peer].receive(e, from_ip=self.name)
            await push([(env, from_ip)], peers, post)
        return ok, why, mid

def mesh_of(*names):
    m = {}
    for n in names:
        m[n] = Relay(n, m)
    return m

m = mesh_of("A", "B", "C")
env = envelope()
ok, why, mid = asyncio.run(m["A"].receive(env))
check("an envelope posted to relay A is held by relays B and C — a recipient polling either finds it",
      ok and all(m[n].pool.get_message(mid) is not None for n in "BC"), [m[n].pool.cursor() for n in "ABC"])
check("the flood ends: each relay forwards its first sight once, to its peers minus the sender",
      [m[n].pushed for n in "ABC"] == [2, 1, 1], [m[n].pushed for n in "ABC"])
before = [m[n].pushed for n in "ABC"]
ok2, why2, _ = asyncio.run(m["B"].receive(env, from_ip="C"))
check("a duplicate is admitted as benign and never pushed again", ok2 and why2 == "duplicate" and [m[n].pushed for n in "ABC"] == before)
check("newly_admitted is true for a first sight only", newly_admitted(True, "ok") and not newly_admitted(True, "duplicate")
      and not newly_admitted(False, "bad signature"))

m2 = mesh_of("A", "B", "C")
m2["A"].verify = lambda *a: True                      # a relay that lets a forgery in still cannot spread it
forged = envelope(ct="forged", sig="FORGED")
asyncio.run(m2["A"].receive(forged))
check("a forged envelope one relay admitted is refused by every peer it reaches, and they forward nothing",
      m2["B"].pool.cursor() == 0 and m2["C"].pool.cursor() == 0 and m2["B"].pushed == 0 and m2["C"].pushed == 0)
m3 = mesh_of("A", "B")
nopow = dict(envelope(ct="x")); nopow["pow"] = "zz"
ok3, why3, _ = asyncio.run(m3["A"].receive(nopow))
check("an envelope without its PoW is refused at the first relay and goes nowhere", not ok3 and m3["A"].pushed == 0, why3)

src = open(os.path.join(ROOT, "nado.py"), encoding="utf-8").read()
post_message = src[src.index("async def post_message"):src.index("async def get_tags")]
check("POST /message enqueues an envelope for gossip only when newly_admitted",
      "if newly_admitted(ok, why):" in post_message and "memserver.enqueue_message_gossip(env, exclude_ip=ip)" in post_message)
check("a worker drains the message gossip queue into peers' /message",
      'target=_message_gossip_worker' in src and '/message", data=codec.pack(env)' in src)
print("ALL PASS" if not FAILS else f"{len(FAILS)} FAILURES")
raise SystemExit(1 if FAILS else 0)
