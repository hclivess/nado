"""A proof-carrying settle lands EXACTLY at its max_block, so it is missed only once the tip is PAST that block.

Measured 2026-12-23: the exec node judged this from `target - 2`, a leftover from when the target was tip + 2. With the
target at tip + 12 it saw a miss ten blocks early, and sent each settle again up to four times while the first copy was
still on its way. This drives the real maybe_settle against a scripted L1 and watches what it posts."""
import _harness

HOME = _harness.isolate("nado-test-settle-landing-")
import asyncio
import json
import time

from execnode import execnode as E
from ops import key_ops, transaction_ops

T = _harness.Report()
PRE, CUR, LANDS = 1000, 1060, 1120
posted = []


class State:
    """The parts of an ExecState that maybe_settle reads."""
    cursor = 1100
    attested, replay_gap, bootstrapped = {}, False, False
    beacon_floor = blockhash_floor = 0

    def window_canonical(self): return True
    def state_complete(self): return True
    def settle_snapshot(self): return CUR, "ab" * 32, None, 0


class Reply:
    status = 200
    async def __aenter__(self): return self
    async def __aexit__(self, *a): return False
    async def text(self): return json.dumps({"result": True})


class Session:
    """L1's POST side: remembers every transaction it is sent."""
    def post(self, url, json=None, **_kw):
        posted.append(json)
        return Reply()


def tick(tip, settled):
    """One maybe_settle pass at this L1 tip and settled cursor, with one settle waiting for block LANDS."""
    async def get_json(_session, path, *a, **k):
        if path.startswith("/get_latest_block"):
            return {"block_number": tip}
        if path.startswith("/get_settled"):
            return {"ns": "default", "exec_cursor": settled, "state_root": "cd" * 32}
        raise AssertionError("unexpected read " + path)
    posted.clear()
    E._get_json = get_json
    E._last_settled_cursor = -1
    E._settle_pending.clear()
    E._settle_pending["default"] = {"cursor": CUR, "max_block": LANDS, "root": "ab" * 32, "proof_da": None,
                                    "stwo": "ef" * 32, "proof": None, "pre_cursor": PRE, "attempts": 1,
                                    "prop_checked": True, "first_submitted": time.time()}
    asyncio.run(E.maybe_settle(Session()))
    return E._settle_pending.get("default")


key_ops.load_keys = lambda *a, **k: {"address": "x"}
transaction_ops.construct_settle_tx = lambda keys, cursor, root, target, **k: {
    "max_block": target, "data": {"exec_cursor": cursor, "stwo": k.get("stwo")}}
E.state = State()
E.states = {"default": E.state}

for tip in (LANDS - 11, LANDS - 9, LANDS - 1, LANDS):
    p = tick(tip, PRE)
    T.check(f"at tip {tip} a settle for block {LANDS} is still waiting and nothing is sent again",
            not posted and p and p["attempts"] == 1 and p["max_block"] == LANDS, (len(posted), p))
p = tick(LANDS + 1, PRE)
T.check("one block past it, unlanded, the same bundle is sent once more for a block ahead of the tip",
        len(posted) == 1 and posted[0]["data"]["stwo"] == "ef" * 32 and posted[0]["max_block"] > LANDS + 1
        and p and p["attempts"] == 2, (posted, p))
p = tick(LANDS + 1, CUR)
T.check("a settle that landed releases the tip and is not sent again", not posted and p is None, (posted, p))
T.done("ALL PASS — a waiting settle is called missed only after its landing block")
