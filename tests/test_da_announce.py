"""AN ANNOUNCED OBJECT IS FETCHED BEFORE THE TRANSACTION THAT NAMES IT ARRIVES (execnode.h_da_announce, da_announce).

A peer that first hears of a settle's bundle from the settle itself must fetch it inside that transaction's validation
budget, and never managed to. So the publisher announces the commitment, and each peer pulls the object at once. Driven
through the real handler, with a stand-in fetch:
  1. the handler answers before the pull has finished (awaiting it would only move the wait);
  2. a second announcement of an object being pulled, or held, starts no second pull;
  3. a pull that fails or raises clears its marker, so the commitment can be announced again;
  4. a commitment that could leave the store's directory is refused, and pulls nothing;
  5. the publisher announces a bundle after storing it and before anyone can build the settle that names it;
  6. a peer that is down, slow or older costs the publisher nothing but its count.
Run: python3 tests/test_da_announce.py
"""
import _harness
HOME = _harness.isolate("nado-test-da-announce-")
import asyncio
import inspect
import json

import execnode.execnode as EN

T = _harness.Report()
C, D = "c" * 64, "d" * 64
pulls, gate = [], {}


async def fetch(session, c):
    pulls.append(c)
    await gate["open"].wait()
    if gate.get("raise"):
        raise OSError("no peer had enough shards")
    return b"x" if gate.get("ok", True) else None


EN.da_fetch = fetch


class Req:
    def __init__(self, body):
        self.body = body

    async def json(self):
        return json.loads(self.body)


async def announce(c=None, raw=None):
    r = await asyncio.wait_for(EN.h_da_announce(Req(raw if raw is not None else json.dumps({"commitment": c}))), 5)
    return r.status, json.loads(r.text)


async def settle_pulls():
    gate["open"].set()
    for _ in range(100):
        if not EN._DA_PREFETCHING:
            break
        await asyncio.sleep(0.01)


async def handler():
    gate["open"] = asyncio.Event()
    r = await announce(C)
    await asyncio.sleep(0)
    T.check("1. the handler answers while the pull is still running",
            r[0] == 200 and r[1]["ok"] and not r[1].get("already") and C in EN._DA_PREFETCHING, r)
    await asyncio.sleep(0.02)
    r = await announce(C)
    await asyncio.sleep(0.02)
    T.check("2a. announced again while it is pulled: no second pull", r[1].get("already") is True and pulls == [C], (r, pulls))
    await settle_pulls()
    T.check("2b. the marker is cleared when the pull ends", not EN._DA_PREFETCHING)
    have, EN.DA.have = EN.DA.have, lambda c: c == C
    r = await announce(C)
    EN.DA.have = have
    T.check("2c. an object already held is not pulled", r[1].get("already") is True and pulls == [C], pulls)
    for how in ("raise", "ok"):
        gate.clear()
        gate.update(open=asyncio.Event())
        gate[how] = how == "raise"                       # raise=True, or ok=False (nothing came back)
        pulls.clear()
        await announce(D)
        await settle_pulls()
        cleared = D not in EN._DA_PREFETCHING
        await announce(D)
        await settle_pulls()
        T.check(f"3. a pull that {'raises' if how == 'raise' else 'finds nothing'} can be announced again",
                cleared and pulls == [D, D], pulls)
    pulls.clear()
    for bad in ("", "../etc/passwd", "a/b", "a\\b", ".", "..", "x" * 129):
        r = await announce(bad)
        T.check(f"4. refused: the commitment {bad[:16]!r}", r[0] == 400 and not r[1]["ok"], r)
    r = await announce(raw="{")
    T.check("4. refused: a body that is not JSON", r[0] == 400, r)
    await asyncio.sleep(0.02)
    T.check("4. ...and none of them started a pull", not pulls and not EN._DA_PREFETCHING, pulls)


asyncio.run(handler())

# ---- 5. the publisher: _stwo_settle_bundle returns the commitment maybe_settle builds its transaction from, so an
# announcement awaited inside it comes first by construction
src = inspect.getsource(EN._stwo_settle_bundle_inner)
T.check("5. the bundle is stored, then announced, then handed to the settle",
        0 < src.index("DA.put") < src.index("await da_announce(session, c)") < src.rindex("return c"))


# ---- 6. peers that cannot be told
class Reply:
    def __init__(self, status):
        self.status = status

    async def __aenter__(self):
        if self.status is None:
            raise OSError("refused")
        return self

    async def __aexit__(self, *a):
        return False


class Session:
    asked = {}

    def post(self, url, **kw):
        self.asked[url] = kw
        return Reply({"up": 200, "old": 404, "down": None}[url.split("/")[2]])


async def sources(session):
    return ["http://up", "http://old", "http://down"]


EN._da_sources = sources
n = asyncio.run(EN.da_announce(Session(), C))
T.check("6. every peer is told, only the one that accepted is counted, and no redirect is followed",
        n == 1 and set(Session.asked) == {f"http://{h}/da/announce" for h in ("up", "old", "down")}
        and all(k["json"] == {"commitment": C} and k["allow_redirects"] is False for k in Session.asked.values()), n)

T.done("ALL PASS — an announced object is fetched before the transaction that names it arrives")
