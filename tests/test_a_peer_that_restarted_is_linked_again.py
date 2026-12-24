"""A PEER THAT RESTARTED IS LINKED AGAIN: when its bench ends, when it announces itself, and at once when nobody is left.

Mixed-fleet run, 2026-12-23: an update wave restarted four peers one after the other. The node that stayed up benched each
of them for five minutes, dialled none of them again when the bench ended, and refused their own announcements as "known".
Two nodes ended up linked only to each other, missed one transaction and split off.

Run: python3 tests/test_a_peer_that_restarted_is_linked_again.py
"""
import ast
import asyncio
import functools
import os
import sys
import types

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _harness                                                                  # noqa: E402
HOME = _harness.isolate("nado-test-relink-")
import loops.peer_loop as pl                                                     # noqa: E402
from ops.peer_ops import status_fields_well_typed                                # noqa: E402

T = _harness.Report()
A, B, NEVER, ME = "192.0.2.1", "198.51.100.2", "203.0.113.3", "192.0.2.9"
clock = [1000]
pl.get_timestamp_seconds = lambda: clock[0]
pl.seed_peers = lambda: []
pl.own_ips = lambda: {ME}


def client(peers, answered, limit=24):
    """A peer client whose dial set is `peers`; those in `answered` have a status in the pool."""
    c = pl.PeerClient.__new__(pl.PeerClient)
    c.memserver = types.SimpleNamespace(ip=ME, peers=list(peers), unreachable={}, purge_peers_list=[], peer_limit=limit,
                                        get_uptime=lambda: 10_000)
    c.consensus = types.SimpleNamespace(status_pool={p: {} for p in answered}, transaction_hash_pool={},
                                        block_hash_pool={}, upcoming_block_hash_pool={})
    c.logger = types.SimpleNamespace(info=lambda m: None)
    c._seed_misses, c._answered_before = {}, set()
    return c


def fail(c, *peers):
    c.memserver.purge_peers_list.extend(peers)
    c.purge_peers()


def after(c, seconds):
    clock[0] += seconds
    c._restore_benched_peers()
    return c.memserver.peers


c = client([A, B], [A, B])
fail(c, A)
T.check("a failed peer leaves the dial set", c.memserver.peers == [B] and A in c.memserver.unreachable)
T.check("it stays benched while another peer is linked", A not in after(c, pl.UNREACHABLE_COOLDOWN - 5))
T.check("and is dialled again when the bench ends", A in after(c, 10) and A not in c.memserver.unreachable)
fail(c, A)                                              # it never answered in between
T.check("a peer that stays dead is dialled once more, not for ever", A not in after(c, pl.UNREACHABLE_COOLDOWN + 5))

c = client([B, NEVER], [B])
fail(c, NEVER)
T.check("an address that never answered is not put in the dial set", NEVER not in after(c, pl.UNREACHABLE_COOLDOWN + 5))

c = client([A, B], [A, B], limit=1)
fail(c, A)
T.check("a full dial set stays within its limit", after(c, pl.UNREACHABLE_COOLDOWN + 5) == [B])

c = client([A, B], [A, B])
fail(c, A, B)
T.check("with nobody left to dial, everyone is dialled again within seconds",
        sorted(after(c, pl.BOOT_COOLDOWN + 1)) == sorted([A, B]))

# The handler itself, from its own source: importing nado.py starts a node.
src = open(os.path.join(_harness.ROOT, "nado.py")).read()
handler = next(n for n in ast.parse(src).body if isinstance(n, ast.AsyncFunctionDef) and n.name == "announce_peer")
status = {"address": "ab" * 25, "protocol": 5, "chain_id": "here"}


async def remote_status(ip, logger=None):
    return dict(status) if status else None


def announce(ip):
    mem = types.SimpleNamespace(peers=[B], unreachable={A: 1}, peer_buffer=[])
    ns = dict(memserver=mem, get_remote_status=remote_status, check_ip=lambda ip: True, save_peer=lambda **k: None,
              _rate_limited=lambda *a: False, _q=lambda r, k: ip, _resp=lambda body, **k: body, logger=None,
              CHAIN_ID="here", get_protocol=lambda: 5, get_config=lambda: {"port": 9173}, asyncio=asyncio,
              functools=functools, status_fields_well_typed=status_fields_well_typed)
    exec(compile(ast.Module([handler], []), "nado.py", "exec"), ns)
    asyncio.run(ns["announce_peer"](None))
    return mem


m = announce(A)
T.check("a benched peer that announces itself and answers is queued for linking",
        A in m.peer_buffer and A not in m.unreachable, str((m.peer_buffer, m.unreachable)))
status["chain_id"] = "elsewhere"
m = announce(A)
T.check("one that answers from another chain stays benched", A not in m.peer_buffer and A in m.unreachable)
status.clear()
m = announce(A)
T.check("one that does not answer stays benched", A not in m.peer_buffer and A in m.unreachable)

T.done("ALL PASS — a restarted peer is linked again")
