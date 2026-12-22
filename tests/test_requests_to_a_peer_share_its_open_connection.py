"""Requests to one peer travel over the connection that is already open (ops/peer_http, 2026-12-23).

Every request used to open its own: about 75 a minute to every peer, each a round trip, and a 1-3 s stall whenever a link
lost the new connection. Runs the real client against a local server that counts connections. Pins: worker threads with
short event loops of their own share one connection; a restarted peer costs no request, a POST included; a slow answer
holds up nobody; a redirect is not followed; one peer's cookie is not sent back; an oversized or late answer raises; and
no node module opens a session of its own for a peer.

Run: python3 tests/test_requests_to_a_peer_share_its_open_connection.py
"""
import ast
import asyncio
import os
import threading
import time

import _harness
HOME = _harness.isolate("nado-test-peerhttp-")
T = _harness.Report()

from aiohttp import web

from ops import peer_http

CONNECTIONS, SEEN = set(), []


async def answer(request):
    CONNECTIONS.add(id(request.transport))
    SEEN.append((request.method, request.path, await request.read(), request.headers.get("Cookie")))
    if request.path == "/slow":
        await asyncio.sleep(1.5)
    if request.path == "/away":
        raise web.HTTPFound("/landed")
    if request.path == "/hangup" and sum(1 for s in SEEN if s[1] == "/hangup") == 1:
        request.transport.close()              # a pooled connection the peer closes as the request arrives
    r = web.Response(body=b"x" * int(request.query.get("n", "2")))
    r.set_cookie("id", "1")
    return r


server = asyncio.new_event_loop()
threading.Thread(target=server.run_forever, daemon=True).start()


async def serve():
    app = web.Application()
    app.router.add_route("*", "/{p:.*}", answer)
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    return site._server.sockets[0].getsockname()[1]


PORT = asyncio.run_coroutine_threadsafe(serve(), server).result()


def ask(path, **kw):
    """as a worker thread does it: an event loop for one question"""
    kw.setdefault("cap", 1000)
    return asyncio.run(peer_http.fetch("127.0.0.1", PORT, path, **kw))


def raises(path, **kw):
    try:
        return f"answered {ask(path, **kw)}"
    except Exception as e:
        return e


def raises_ask(path, port=None):
    try:
        return peer_http.ask("127.0.0.1", port or PORT, path, cap=1000)
    except Exception as e:
        return e


got = [ask("/status") for _ in range(20)]
T.check("20 questions from 20 event loops are answered", got == [(200, b"xx")] * 20, got[:2])
T.check("over one connection", len(CONNECTIONS) == 1, len(CONNECTIONS))
out = []
threads = [threading.Thread(target=lambda: out.append(ask("/status"))) for _ in range(8)]
[t.start() for t in threads], [t.join() for t in threads]
T.check("threads asking at the same time are all answered", out == [(200, b"xx")] * 8, out)

slow = threading.Thread(target=ask, args=("/slow",))
slow.start()
t0 = time.time()
ask("/status")
T.check("a slow answer holds up no other question", time.time() - t0 < 1.0, time.time() - t0)
slow.join()

SEEN.clear()
T.check("a POST whose connection the peer just closed is sent again", ask("/hangup", data=b"tx") == (200, b"xx"))
T.check("with the same body", [s[2] for s in SEEN] == [b"tx", b"tx"], SEEN)

SEEN.clear()
T.check("a redirect is an answer, not followed", ask("/away")[0] == 302 and [s[1] for s in SEEN] == ["/away"], SEEN)
T.check("no cookie a peer set is ever sent", not any(s[3] for s in SEEN), SEEN)
T.check("a body above the limit raises", isinstance(raises("/status?n=1001"), OSError))
T.check("a late answer raises", isinstance(raises("/slow", timeout=0.3), asyncio.TimeoutError))
T.check("a plain thread gets the body, or an error for anything but 200",
        peer_http.ask("127.0.0.1", PORT, "/status", cap=1000) == b"xx"
        and isinstance(raises_ask("/away"), OSError) and isinstance(raises_ask("/status", port=1), OSError))
T.check("and the next question is answered", ask("/status") == (200, b"xx"))

# INVARIANT: a new way to ask a peer goes through peer_http. The sessions left are not to peers: the exec node on this host
# (nado.py's /da relay) and the public what-is-my-address services (peer_ops).
own = {}
for rel in ["nado.py", "memserver.py", "compounder.py"] + [f"{d}/{f}" for d in ("ops", "loops")
                                                           for f in sorted(os.listdir(os.path.join(_harness.ROOT, d)))
                                                           if f.endswith(".py")]:
    tree = ast.parse(open(os.path.join(_harness.ROOT, rel), encoding="utf-8").read())
    n = sum(isinstance(x, ast.Call) and getattr(x.func, "attr", "") == "ClientSession" for x in ast.walk(tree))
    if n:
        own[rel] = n
T.check("no other module opens a session to a peer", own == {"nado.py": 1, "ops/peer_ops.py": 1, "ops/peer_http.py": 1}, own)
T.done("ALL PASS — requests to a peer share its open connection")
