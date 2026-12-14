"""Push-gossip of the off-chain message pool (#220).

The pool was described as gossiped from the start (doc/messaging.md) but nothing forwarded an envelope: POST /message
admitted it into the LOCAL pool only, so a sender and a recipient whose wallets used different relays never met. Now a
relay that admits an envelope for the FIRST time pushes it to its peers (minus the one it came from), exactly like a
transaction (ops/gossip.py). Each peer re-checks it in full on receipt (shape, size cap, PoW, registered sender,
signature — MessagePool.add_message), and a copy it already holds answers "duplicate", which is never re-pushed: that
is what ends the flood once every relay has the envelope.
"""
import asyncio

from ops.gossip import gossip_targets


def newly_admitted(ok, why) -> bool:
    """True only for a first-sight admission. "duplicate" is ok=True too, and re-pushing it would never terminate."""
    return bool(ok) and why == "ok"


async def push(items, peers, post, concurrency=50):
    """Send each (envelope, exclude_ip) to every peer but its sender. `post(peer, env)` is the transport (a coroutine);
    a failure is swallowed — gossip is best-effort, the TTL pool simply holds the envelope where it did land."""
    sem = asyncio.Semaphore(concurrency)

    async def one(peer, env):
        async with sem:
            try:
                await post(peer, env)
            except Exception:
                pass
    tasks = [one(p, env) for env, exclude_ip in items for p in gossip_targets(peers, exclude_ip)]
    if tasks:
        await asyncio.gather(*tasks)
