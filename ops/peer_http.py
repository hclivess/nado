"""PEER HTTP CLIENT: the one way this node asks another node something. Every request shares one pool of open connections.

Until 2026-12-23 each request opened its own connection: about 75 a minute to EVERY peer, measured on the relay. Each one
costs a round trip before the question is even sent, and on a link that loses new connections (one of our sites dropped 9
of 40) a stall of 1-3 s in a 6 s block. Open connections to the same site never lost a request.

The callers live in many short event loops (every worker thread runs its own asyncio.run), and a pool belongs to one loop.
So the pool has a loop of its own, in a daemon thread, and callers hand their request over and await the answer. Only the
transfer runs there: decoding a body is the caller's work, in the caller's thread, so a big answer never holds up the rest."""
import asyncio
import atexit
import threading

import aiohttp

from config import hostport
from ops.net_ops import read_capped

# Idle connections are closed here first: the server side (aiohttp's default) keeps them 75 s, so a connection taken from
# the pool is one the peer still holds.
KEEPALIVE_S = 30

_LOCK = threading.Lock()
_LOOP = None
_SESSION = None


async def _open_session():
    # limit=0: every caller already bounds itself with a semaphore, and one long proof transfer must never make a status
    # poll wait for a slot. DummyCookieJar: a shared session must not carry one peer's cookie into the next request.
    return aiohttp.ClientSession(connector=aiohttp.TCPConnector(limit=0, keepalive_timeout=KEEPALIVE_S),
                                 cookie_jar=aiohttp.DummyCookieJar())


def _loop():
    global _LOOP, _SESSION
    with _LOCK:
        if _LOOP is None:
            loop = asyncio.new_event_loop()
            threading.Thread(target=loop.run_forever, daemon=True, name="peer-http").start()
            _SESSION = asyncio.run_coroutine_threadsafe(_open_session(), loop).result()
            _LOOP = loop
            atexit.register(lambda: asyncio.run_coroutine_threadsafe(_SESSION.close(), loop).result(2))
        return _LOOP


async def _transfer(method, url, cap, timeout, data, headers):
    for again in (True, False):
        try:
            # allow_redirects=False: a peer's 302 to 127.0.0.1 would be a loopback-authorized request here (ops/outbound_guard.py)
            async with _SESSION.request(method, url, data=data, headers=headers, timeout=timeout,
                                        allow_redirects=False) as r:
                return r.status, await read_capped(r, cap)     # anti-OOM: a peer's body is untrusted
        except (aiohttp.ServerDisconnectedError, aiohttp.ClientOSError, ConnectionResetError) as e:
            # The peer closed a pooled connection as we wrote to it (it restarted). aiohttp repeats a GET by itself, a POST
            # not. Every POST between nodes may arrive twice: a tx, an envelope and a drop are keyed by their content.
            # A NEW connection that is refused is an answer, not a leftover: no second try.
            if not again or isinstance(e, aiohttp.ClientConnectorError):
                raise


def _submit(peer, port, path, cap, timeout, connect=None, data=None, headers=None):
    return asyncio.run_coroutine_threadsafe(_transfer(
        "GET" if data is None else "POST", f"http://{hostport(peer, port)}{path}", cap,
        aiohttp.ClientTimeout(total=timeout, connect=connect), data, headers), _loop())


async def fetch(peer, port, path, *, cap, timeout=5, connect=None, data=None, headers=None):
    """-> (HTTP status, body bytes) of `path` on a peer: a GET, or a POST when `data` is given. Raises on an unreachable
    peer, on more than `timeout` seconds in all (`connect`: for the connection alone) and on a body above `cap` bytes."""
    return await asyncio.wrap_future(_submit(peer, port, path, cap, timeout, connect, data, headers))


def ask(peer, port, path, *, cap, timeout=5):
    """the body of a peer's 200 answer, for a plain thread that may wait for it; anything else raises"""
    status, body = _submit(peer, port, path, cap, timeout).result()
    if status != 200:
        raise OSError(f"HTTP {status}")
    return body
