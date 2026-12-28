import asyncio
import concurrent.futures
import functools
import http.client
import json
import os
import queue
import re
import signal
import socket
import sys

from ops import codec, faults
from ops.gossip import should_gossip, gossip_targets
from ops.message_gossip import newly_admitted
from ops.stwo_relay import StwoRelay, make_handlers as _stwo_relay_handlers, STWO_RELAY_MAX_BODY
import zstandard as _zstd
from aiohttp import web

# zstd block-sync wire compressor (level 3 matches the on-disk block format; writes the content size into the
# frame so the client can decode). python-zstandard ZstdCompressor is NOT thread-safe, so use a THREAD-LOCAL
# instance — a shared one, hit concurrently by the API + peer-serving paths, corrupts memory and SEGVs.
import threading as _threading
_zstd_wire_tls = _threading.local()
def _zstd_wire():
    c = getattr(_zstd_wire_tls, "c", None)
    if c is None:
        c = _zstd_wire_tls.c = _zstd.ZstdCompressor(level=3)
    return c

import versioner
import time
from config import get_protocol, get_config, get_timestamp_seconds, hostport, migrate_config, get_public_relay_url, get_port
from ops import self_update
from ops import identity_log            # gen 25: every register tx seen at /submit leaves a node-local line
from genesis import make_genesis, make_folders
from loops.consensus_loop import ConsensusClient
from loops.core_loop import CoreClient
from loops.message_loop import MessageClient
from loops.peer_loop import PeerClient
from memserver import MemServer
from ops.account_ops import get_account, fetch_totals, get_bonded_registry, get_hard_finality as _ghf, get_finalized_height
from ops.address_ops import is_address
from signatures import (unhex as _mldsa_unhex, verify_with_key as _verify_with_key,
                        backend_name as _pq_backend_name,
                        backend_degraded_reason as _pq_backend_reason)
from ops.mining_ops import total_shares
from ops.block_ops import get_block, recommended_fee, get_block_number, get_block_hash_by_number, SYNC_BATCH_MAX, SYNC_BATCH_BYTES
from ops.data_ops import get_home, allow_async, get_byte_size
from ops.key_ops import keyfile_found, generate_keys, save_keys
from ops.log_ops import get_logger
from ops.peer_ops import save_peer, get_remote_status, check_ip, me_to, known_peer_ips, status_fields_well_typed
from ops.transaction_ops import get_transaction, get_transactions_of_account, to_readable_amount
from ops import snapshot_ops
from ops import mining_history
from ops import jobs
from ops import ruleset
import protocol as _proto
from protocol import (GENESIS_ADDRESS, TREASURY_ADDRESS, TREASURY_GENESIS, GENESIS_TIMESTAMP, CHAIN_ID,
                      FINALITY_DEPTH, EPOCH_LENGTH)

import gc  # replaces pympler/muppy — the full-heap walk fatally trips CPython GC under asyncio load

_HERE = os.path.dirname(os.path.abspath(__file__))
_STATIC_DIR = os.path.join(_HERE, "static")


def is_port_in_use(port: int, host: str = "localhost") -> bool:
    """True if a TCP connect to host:port succeeds — used at boot to refuse a second node on the same port."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        return s.connect_ex((host, port)) == 0


def handler(signum, frame):
    """SIGINT/SIGTERM handler: set memserver.terminate (loops drain gracefully), persist the off-chain
    message pool to disk, then exit 0. Block/state integrity needs no flush here (atomic writes + replay)."""
    logger.info(f"Terminating: {signum}: {frame}")
    memserver.terminate = True
    try:
        logger.info(f"Mempool persisted ({memserver.save_pool(force=True)} transactions)")
    except Exception as e:
        logger.error(f"mempool persist on shutdown failed: {e}")
    # Persist the off-chain message pool so a restart/redeploy doesn't drop undelivered DMs + prekeys.
    try:
        n = memserver.message_pool.stats().get("messages", 0)
        memserver.message_pool.save(memserver.message_pool_path)
        logger.info(f"Message pool persisted ({n} messages)")
    except Exception as e:
        logger.error(f"Message pool save on shutdown failed: {e}")
    sys.exit(0)


def serialize(output, name=None, compress=None):
    """Wire-encode an API payload per ?compress: 'zstd' -> zstd(JSON codec) (the node<->node block-sync
    format), anything else -> left for JSON, with non-dict outputs wrapped under `name`."""
    if compress == "zstd":
        # zstd(codec/JSON): the node<->node block-sync wire format (ops/block_ops.get_blocks_after/before).
        # Block bodies are dominated by hex ML-DSA sigs/pubkeys; zstd recovers most of it over the wire.
        output = _zstd_wire().compress(codec.pack(output))
    elif not isinstance(output, dict) and name:
        output = {name: output}
    return output


# Bulk snapshot sync: checkpoints are captured to disk at incorporation (loops/block_pipeline.maybe_checkpoint_state)
# and advertised/served from there (ops/snapshot_ops persist/load helpers) — no lazy on-request build.


# --------------------------------------------------------------------------------------------------
# aiohttp helpers — the node's HTTP API is served by aiohttp (Tornado retired). The inter-node HTTP
# CLIENT already used aiohttp (ops/peer_ops, ops/block_ops, ops/snapshot_ops), so this removes the
# last Tornado dependency. "No intensive operations or locks from the API"; blocking DB/file work is
# pushed to a worker thread via asyncio.to_thread so the event loop stays responsive.
# --------------------------------------------------------------------------------------------------
from ops import peer_http
from ops.net_ops import client_ip_from, unpack_tx, MAX_CONTROL_BODY
from ops.files import write_json
from ops.outbound_guard import install_redirect_guard
# NO urlopen IN THIS PROCESS FOLLOWS A REDIRECT TO A NON-PUBLIC ADDRESS (bandit B310 triage, 2026-09-30): a peer
# answering 302 -> http://127.0.0.1:9173/terminate made the node GET its own loopback-authorized endpoint. Installed
# before any loop starts; ops/outbound_guard.py has the whole story. Never remove this line.
install_redirect_guard()
from protocol import POSW_LEASE_EPOCHS, FIDELITY_MIN_GAP_EPOCHS, LEASE_EPOCHS_BY_CLASS, LEASE_ASSERT_CLASSES

try:
    _TRUSTED_PROXIES = frozenset(get_config().get("trusted_proxies") or [])
except Exception:
    _TRUSTED_PROXIES = frozenset()


def _ip(request):
    """The client's source IP. Defaults to the raw socket peer; X-Forwarded-For is honored ONLY when the peer
    is a configured trusted reverse proxy (config 'trusted_proxies'), so the per-IP rate limits + anti-Sybil
    registration cap cannot be header-spoofed on a directly-exposed node."""
    return client_ip_from(request.remote or "unknown", request.headers.get("X-Forwarded-For", ""), _TRUSTED_PROXIES)


def _is_local_request(resolved_ip, headers) -> bool:
    """Is this request GENUINELY from the box? True only when the resolved client IP is loopback AND no
    forwarding header is present. Pure, for tests.

    WHY (relay patch 0002, 2026-09-01): /terminate, /log, /force_sync, /health and the submit rate-limit
    exemption authorize on client_ip == 127.0.0.1. Behind a reverse proxy the socket peer IS 127.0.0.1, so on
    a node whose operator followed the relay recipe without `trusted_proxies`, every proxied request resolved
    to loopback and a stranger could shut the node down with a bare GET /terminate. A proxy always adds
    X-Forwarded-For / X-Real-IP; a real local caller (curl localhost:9173) never does — so their presence is
    the tell. With trusted_proxies configured the resolved IP is already the remote one and this changes
    nothing; without it, the shortcut now fails closed. The server key still works from anywhere."""
    if resolved_ip not in ("127.0.0.1", "::1"):
        return False
    h = headers or {}
    if h.get("X-Forwarded-For") or h.get("X-Real-IP") or h.get("Forwarded"):
        return False
    # ...AND THE REQUEST MUST NAME THE LOOPBACK HOST (review 2026-09-25, reproduced from the public internet). The
    # header test above assumed every proxy adds X-Forwarded-For; the 24 game vhosts on the seed box proxy with
    # `proxy_set_header Host $host` and NO forwarding header, so a client connecting straight to the origin's 443
    # (no firewall, Cloudflare bypassed) with SNI dice.nadochain.com reached /terminate, /log and /force_sync as
    # "local". A proxy always sends the PUBLIC name it was reached by; a genuine local caller (curl localhost:9173,
    # the exec node on 127.0.0.1:9173) sends the loopback name. Fail closed on anything else.
    host = str(h.get("Host") or "").strip().lower()
    if host.startswith("["):                                   # [::1]:9173
        host = host[1:].split("]", 1)[0]
    elif host.count(":") == 1:                                 # name:port
        host = host.split(":", 1)[0]
    return host in ("localhost", "127.0.0.1", "::1")


def _is_local(request) -> bool:
    return _is_local_request(_ip(request), request.headers)


# ENCODED-BODY CACHES (2026-09-06). /get_latest_block (~8 req/s) and /get_account (~23 req/s: three calls per
# wallet tick until every wallet has reloaded onto /wallet_view) JSON-encoded their answer on the EVENT LOOP
# for every call; the answer only changes when a block commits. Keyed on kv_ops.write_generation() (plus the
# address / readable flag for accounts) and served as pre-encoded bytes. Bounded; cleared on a generation
# change so the dict never holds two generations of accounts.
_ENC_CACHE = {"gen": None, "bodies": {}}
_ENC_CACHE_MAX = 8192


def _enc_cached(key, build):
    """bytes body for `key` at the current write generation; `build()` -> JSON-able object on a miss"""
    from ops import kv_ops as _kv
    gen = _kv.write_generation()
    c = _ENC_CACHE
    if c["gen"] != gen:
        c["gen"], c["bodies"] = gen, {}
    body = c["bodies"].get(key)
    if body is None:
        body = json.dumps(build(), separators=(",", ":")).encode("utf-8")
        if len(c["bodies"]) < _ENC_CACHE_MAX:
            c["bodies"][key] = body
    return body


def _json_body_resp(body, status=200):
    return web.Response(body=body, status=status, content_type="application/json",
                        headers={"Access-Control-Allow-Origin": "*"})


def _resp(output, status=200, headers=None):
    """Mirror Tornado's self.write() typing for our outputs: bytes -> msgpack/octet body; dict/list ->
    JSON; anything else -> text. CORS-open like the old handlers so a cross-origin page can read it."""
    h = {"Access-Control-Allow-Origin": "*"}
    if headers:
        h.update(headers)
    if isinstance(output, (bytes, bytearray)):
        return web.Response(body=bytes(output), status=status, content_type="application/msgpack", headers=h)
    if isinstance(output, (dict, list)):
        return web.json_response(output, status=status, headers=h)
    return web.Response(text=str(output), status=status, headers=h)


def _rate_limited(request, limit, window=60):
    """True when the caller's IP (proxy-aware via _ip) has exceeded `limit` requests per `window`
    seconds — the per-endpoint DoS throttle backing every _RL early return. The bucket is keyed by
    (ip, path): a single per-IP bucket shared across endpoints let the web wallet's own
    /mining_status + /tags polling (120/min each) consume the budget and 429 that same user's
    /submit_transaction (30/min) — read polling starved tx submission."""
    from ops.ratelimit import allow
    return not allow(f"{_ip(request)}|{request.path}", limit, window)


# A FRESH response per call — NOT a shared instance. An aiohttp Response can be prepared/sent exactly
# once, so returning one module-level object from concurrently-served handlers makes the second sender
# fail mid-send and drop the TCP connection ("Remote end closed connection without response") instead
# of returning a clean 429. Found by load-testing /submit_transaction: a burst that tripped the per-IP
# limit produced thousands of dropped connections, not 429s. Every `return _RL()` now builds its own.
def _RL():
    return web.json_response({"result": False, "message": "Rate limited — slow down"}, status=429,
                             headers={"Access-Control-Allow-Origin": "*"})


def _q(request, key, default=None):
    """Query-string parameter `key`, or `default` when absent."""
    return request.query.get(key, default)


def _qint(request, key, default):
    """Query-string parameter `key` parsed as an int, falling back to `default` on absence OR a
    non-numeric value — so a malformed `?count=abc` / `?height=xyz` yields a clean default instead of
    a ValueError-500 out of a worker thread. Callers still cap/bound the returned int (e.g. count is
    clamped to SYNC_BATCH_MAX). A too-long digit string also falls through to default (CPython caps
    int(str) length), so a giant-number param can't burn CPU here either."""
    try:
        return int(request.query.get(key, default))
    except (TypeError, ValueError):
        return default


# --- pool / field dump handlers (the repetitive read-only ones) ----------------------------------
def _dump_handler(name, getter, rate=None, heavy=False):
    """Factory for the repetitive read-only dump endpoints (/peers, /transaction_pool, ...): a GET
    handler returning `getter()` serialized under `name`. Honors ?compress=zstd.

    `heavy=True` runs the serialize in a worker thread (NOT on the event loop) and `rate` sets a per-IP
    limit — both REQUIRED for dumps that can be large: the tx pool budget is ~196 MiB (raised for inline
    settle proofs), so an unauth /transaction_pool would otherwise JSON-encode ~100+ MiB ON the event loop,
    freezing all I/O/consensus/gossip. Cheap in-memory dumps (/peers) keep the inline path."""
    async def _h(request):
        """Dump getter()'s live value serialized under `name`."""
        if rate is not None and _rate_limited(request, rate):
            return _RL()
        comp = _q(request, "compress", "none")
        if heavy:
            return _resp(await asyncio.to_thread(lambda: serialize(name=name, output=getter(), compress=comp)))
        return _resp(serialize(name=name, output=getter(), compress=comp))
    return _h


async def home(request):
    """GET /: 302 to the static NADO Interface page."""
    # The node's landing page is the static, client-side NADO Interface (wallet + miner + explorer + shield).
    raise web.HTTPFound("/static/interface.html")


async def legacy_static_redirect(request):
    """GET /static/miner.{html|js|css}: 302 to the renamed interface.* asset so old bookmarks keep working."""
    # The page/assets were renamed miner.* -> interface.* (it's a full interface now, not just a miner).
    # Redirect the old paths so saved links / bookmarks to /static/miner.html keep working.
    raise web.HTTPFound("/static/interface." + request.match_info["ext"])


async def land_page_moved(request):
    """GET /static/land.html: 301 to NADO Land's own site, with the query (?plot=...) kept."""
    # Land has its own repository and server (#278). Links to a plot were shared under this path, so it must go on
    # leading there; a node never serves the page itself again.
    raise web.HTTPMovedPermanently("https://land.nadochain.com/" + ("?" + request.query_string if request.query_string else ""))


def _protocol_auth_active():
    """Whether account authentication (doc/key-rotation.md) is live on this chain generation — advertised on
    /status so wallets show the Account keys panel only where an `auth` tx can land."""
    import protocol as _p
    return _p.AUTH_ACTIVE


def _genesis_hash_cached():
    """Block 0's hash for /status — the shared per-process memo in ops.block_ops."""
    from ops.block_ops import genesis_hash_cached
    return genesis_hash_cached()


_PUBLIC_RELAY_URL = [None]


def _public_relay_url():
    """config.get_public_relay_url(), read once (it is a file read) — an operator changing it restarts anyway."""
    if _PUBLIC_RELAY_URL[0] is None:
        try:
            _PUBLIC_RELAY_URL[0] = get_public_relay_url()
        except Exception:
            _PUBLIC_RELAY_URL[0] = ""
    return _PUBLIC_RELAY_URL[0]


_RELAYS_LEAD_MAX = 30   # the wallet's RELAY_LEAD_MAX: how far ahead of us a peer's reported height is believed


async def relays(request):
    """GET /relays: every RPC endpoint on THIS chain a wallet could use instead of us — ourselves plus each
    peer in status_pool (already gated to our genesis by peer_loop's admission checks), with the peer's
    live height so the wallet can prefer a node at the tip.

    Two addresses per entry: `url` is the TLS origin the operator advertises (config public_relay_url,
    gossiped as /status relay_url) — the only kind a wallet served over HTTPS can use, mixed content
    being blocked; `api` is the bare http://ip:port every node exposes, usable from a wallet loaded over
    plain HTTP (a miner pointing a browser at their own node). Null `url` means the operator has not
    published one. Nothing here is trusted: the wallet re-probes a candidate's /status and refuses a
    different chain_id or a tip that trails the best known one before it switches (static/interface.js,
    relay pool). Rate-limited 60/min: the wallet refreshes its pool every 5 minutes."""
    if _rate_limited(request, 60):
        return _RL()

    def _work():
        port = get_port()
        lb = memserver.latest_block if isinstance(memserver.latest_block, dict) else {}
        out = [{
            "self": True, "ip": memserver.ip, "url": _public_relay_url() or None,
            "api": f"http://{hostport(memserver.ip, port)}", "address": memserver.address,
            "chain_id": CHAIN_ID, "height": lb.get("block_number"), "finalized": memserver.finalized_height,
            "version": memserver.version,
            "node_type": "archive" if getattr(memserver, "archive", False) else "rolling",
        }]
        own_h = lb.get("block_number") if isinstance(lb.get("block_number"), int) else None
        for ip, st in list(consensus.status_pool.items()):
            if not isinstance(st, dict) or ip == memserver.ip:
                continue
            # A PEER'S HEIGHT IS ITS OWN CLAIM (audit 2026-09-25): passed through verbatim, one peer reporting 10^9 was
            # every wallet's "network tip". Clamped to our tip + _RELAYS_LEAD_MAX (a peer honestly ahead by a few blocks
            # still ranks first); anything that is not an int is reported as unknown.
            _h = st.get("latest_block_height")
            _h = _h if isinstance(_h, int) and not isinstance(_h, bool) and _h >= 0 else None
            if _h is not None and own_h is not None:
                _h = min(_h, own_h + _RELAYS_LEAD_MAX)
            url = st.get("relay_url")
            if not (isinstance(url, str) and url.lower().startswith(("http://", "https://"))):
                url = None
            out.append({
                "self": False, "ip": ip, "url": url, "api": f"http://{hostport(ip, port)}",
                "address": st.get("address"), "chain_id": st.get("chain_id"),
                "height": _h, "finalized": st.get("finalized_height"),
                "version": st.get("version"), "node_type": st.get("node_type"),
            })
        return {"chain_id": CHAIN_ID, "relays": out}
    return _resp(await asyncio.to_thread(_work))


_ATTEST_KERNEL_OK = [None]


_CHAIN_SIZE = {"at": 0.0, "v": None}


def _chain_size(home: str = None, now: float = None) -> dict:
    """CHAIN SIZE ON THE LOCAL DRIVE (operator 2026-12-15: "one important statistic is missing"): the bytes this node's
    chain occupies, by part — block bodies, state + indexes (LMDB), snapshots, the exec layer's state and DA — measured as
    ALLOCATED blocks (what du and a full disk count; LMDB's data.mdb is sparse, so its apparent size overstates it).
    A walk is ~2,500 files and ~0.1 s on the relay; /status is polled by every peer, so it is cached for five minutes."""
    now = time.time() if now is None else now
    if home is None and _CHAIN_SIZE["v"] is not None and now - _CHAIN_SIZE["at"] < 300:
        return _CHAIN_SIZE["v"]
    root = home or get_home()

    def used(path):
        try:
            st = os.lstat(path)
        except OSError:
            return 0
        if not os.path.isdir(path) or os.path.islink(path):
            return getattr(st, "st_blocks", 0) * 512 or st.st_size
        total = 0
        for dirpath, _dirs, files in os.walk(path):
            for f in files:
                try:
                    fs = os.lstat(os.path.join(dirpath, f))
                    total += getattr(fs, "st_blocks", 0) * 512 or fs.st_size
                except OSError:
                    pass
        return total

    try:
        exec_paths = [os.path.join(root, n) for n in os.listdir(root) if n.startswith("exec_state.json") or n == "exec_da"]
    except OSError:
        exec_paths = []
    parts = {"blocks": used(os.path.join(root, "blocks")), "state": used(os.path.join(root, "index")),
             "snapshots": used(os.path.join(root, "snapshots")), "exec": sum(used(p) for p in exec_paths)}
    v = {"total": sum(parts.values()), **parts, "measured_at": int(now)}
    if home is None:
        _CHAIN_SIZE.update(at=now, v=v)
    return v


_TPM_STATE = [None]


def _tpm_state() -> str:
    """What this machine can do on the vendor-endorsed path (doc/tpm-attestation-without-a-ca.md):
    "none" (no TPM device), "uncertified" (a chip holding no endorsement certificate — a virtual TPM,
    typically), or "ready".

    ADVERTISED SO THE ANSWER IS VISIBLE FROM OUTSIDE, for the same reason `attest_kernel` is. The
    question "which of our nodes can attest themselves" was otherwise answerable only by logging into
    each box, and the honest answer on a rented-server fleet is usually "none of them": a VPS exposes no
    TPM, or exposes a virtual one whose endorsement key no silicon vendor ever signed. That is not a
    defect to fix — a virtual TPM's attestation is worth nothing, because whoever runs the hypervisor can
    mint as many as they like — but it should be a fact anyone can read off /status rather than a
    surprise. Probed ONCE: a TPM does not appear at runtime, and NV reads are not free.
    """
    if _TPM_STATE[0] is not None:
        return _TPM_STATE[0]
    try:
        from ops.tpm_linux import LinuxTpm
        if not LinuxTpm.present():
            _TPM_STATE[0] = "none"
        else:
            with LinuxTpm() as t:
                _TPM_STATE[0] = "ready" if t.ek_certificate() else "uncertified"
    except Exception:
        _TPM_STATE[0] = "none"
    return _TPM_STATE[0]


def _attest_kernel_ok() -> bool:
    """Whether ops.attest_native can load the native verifier (memoised; re-checked after a failure so a
    rebuild shows up without a restart)."""
    if _ATTEST_KERNEL_OK[0]:
        return True
    try:
        from ops import attest_native
        attest_native._load()
        _ATTEST_KERNEL_OK[0] = True
    except Exception:
        _ATTEST_KERNEL_OK[0] = False
    return _ATTEST_KERNEL_OK[0]


def _undo_shadow_status() -> dict:
    """The generic undo log's shadow verdicts (ops/kv_ops UNDO LOG): blocks recorded, rollbacks checked, keys whose
    hand-written revert disagreed with the recorded prior value. Mismatch > 0 is a revert bug to investigate."""
    from ops import kv_ops as _kv
    return dict(_kv.UNDO_SHADOW)


def _jobs_report():
    """The cached job report (ops/jobs.py) — refreshed by _node_jobs_loop, never computed in the handler."""
    try:
        return jobs.report()
    except Exception:
        faults.note()
        return None


async def status(request):
    """GET /status: the node's status dict — address, chain ends (latest/earliest hash, weight),
    finalized_height + ffg_finalized, protocol/version, chain_id (the network partition key peers gate
    admission on), and the latest FINALIZED snapshot's height/hash for bootstrap discovery. Degrades
    single fields to null rather than 403ing (exec nodes and wallets poll this as a lifeline).
    ?compress=msgpack|zstd."""
    def _build():
        """Assemble the status dict (worker thread)."""
        # Defensive: /status is the exec node's lifeline (finalized_height) and the wallet's connection
        # check, so NO single field may 403 the whole endpoint. Guard the block-ends + snapshot lookups
        # (in rolling mode a pruned body could make these falsy) — degrade to null, never crash.
        lb = memserver.latest_block if isinstance(memserver.latest_block, dict) else {}
        eb = memserver.earliest_block if isinstance(memserver.earliest_block, dict) else {}
        status_dict = {
            "reported_uptime": memserver.reported_uptime,
            "address": memserver.address,
            "transaction_pool_hash": memserver.transaction_pool_hash,
            "upcoming_block_hash": memserver.upcoming_block_hash,
            "latest_block_hash": lb.get("block_hash"),
            # TIP height, not just its hash: the network panel showed finalized_height in its Height
            # column (the only height advertised), and finality legitimately trails the tip — so a
            # healthy node "lagged" by its finality gap on every dashboard, twice mistaken for a sync
            # problem. Old peers without this field fall back to finalized_height in the UI.
            "latest_block_height": lb.get("block_number"),
            "latest_block_weight": lb.get("cumulative_weight", 0),
            # GENERATION IDENTITY (2026-08-20, the betanet-4 cutover): CHAIN_ID is a code label two
            # generations can momentarily share (un-purged reroll stragglers run the new code over the
            # old chain), but block 0's hash is unforgeable chain identity. Peers refuse status
            # admission on a mismatch (peer_loop) — one filter that starves every consensus pool of
            # foreign-generation weight/verdict claims at once.
            "auth_active": bool(_protocol_auth_active()),
            "genesis_hash": _genesis_hash_cached(),
            "earliest_block_hash": eb.get("block_hash"),
            # BODY HORIZON — the oldest height this node can actually serve a BODY for, which is the
            # question every caller of node_type is really asking. node_type is a POLICY flag ("do I
            # prune?"), and it was being read as a capability claim. Those are not the same thing, and on
            # a snapshot-booted node they are barely related: snapshot_bootstrap backfills only
            # REWARD_WINDOW + 2*EPOCH_LENGTH + FINALITY_DEPTH = 265 bodies behind its anchor and nothing
            # older, ever. Such a node with archive=true advertises "archive" while holding 265 blocks of
            # history — it archives everything from its snapshot FORWARD and nothing before it. Publish
            # the horizon so a peer picking a donor, or an explorer deciding what it can render, reads a
            # measured fact instead of a promise the flag cannot keep.
            "earliest_block_height": eb.get("block_number"),
            "finalized_height": memserver.finalized_height,
            "ffg_finalized": memserver.ffg_finalized,
            # the UN-CROSSABLE floor (two-floor model, protocol.FINALITY_HARD_BACKSTOP): quorum checkpoint
            # folded with the wide liveness backstop — what rollback refuses and re-anchors floor at
            "hard_finality": _ghf(),
            # the recovery state machine's current step (verdicts, adoption phases, last swallowed
            # exception) — remote diagnosis for nodes with no shell access; see core_loop._rec
            "recovery": getattr(memserver, "recovery_debug", None),
            "recovery_fail": getattr(memserver, "recovery_fail", None),
            "last_block_reject": getattr(memserver, "last_block_reject", None),
            "last_fork_diff": getattr(memserver, "last_fork_diff", None),
            "recent_tx_rejects": getattr(memserver, "recent_tx_rejects", []),
            "protocol": memserver.protocol,
            # CONSENSUS CONSTANTS THE BROWSER MUST MATCH. static/interface.js hardcodes these and its own
            # comments say "MUST match protocol.py" — they drifted anyway (FINALITY_DEPTH sat at 12 vs 45,
            # making the browser's RANDAO reveal window 33 blocks too late, so a browser-signed reveal was
            # rejected). Serve them so the client can adopt them the way it already adopts chain_id, and the
            # pair cannot silently diverge again.
            "finality_depth": FINALITY_DEPTH,
            "epoch_length": EPOCH_LENGTH,
            # the presence-lease constants the wallet mirrors for its countdown / renewal timing — adopted
            # from here (like finality_depth) so a change never strands the browser on a stale literal
            "posw_lease_epochs": POSW_LEASE_EPOCHS,          # the historical / default grant (an identity with no class yet)
            "lease_epochs_by_class": dict(LEASE_EPOCHS_BY_CLASS),   # per-class leases: the wallet reads its class's own lease
            # the per-class lease rules hold from epoch 0 (gen 25's LEASE_V2_EPOCH, 0 from gen 26, is deleted); the field
            # stays at that value because the wallet still reads it
            "lease_v2_epoch": 0,
            "lease_assert_classes": sorted(LEASE_ASSERT_CLASSES),
            "fidelity_min_gap_epochs": FIDELITY_MIN_GAP_EPOCHS,
            # DEGRADATION VISIBILITY, same purpose as update_capable: without the native ML-DSA lib
            # every verify is ~84x slower (0.154 ms -> 12.98 ms measured) and serialised behind one
            # global lock, so the node silently stops keeping up. The fallback warns once to stderr at
            # import and is invisible from then on; this makes it queryable.
            "pq_backend": _pq_backend_name(),
            # ...and WHY, when degraded: an unset env var needs a unit edit, a failed import needs a
            # build. Without the reason an operator cannot tell those apart without shell on the box.
            "pq_degraded": _pq_backend_reason(),
            "version": memserver.version,
            # UPDATE VISIBILITY: the commit this process RUNS, the newest origin/main commit this node
            # has SEEN (cached by the last /update or daily check — never fetched inline here), and
            # whether it is running behind it. Lets anyone spot a lagging node from /status alone.
            "running_commit": self_update.running_head(),
            # WHERE THIS NODE'S EXEC NODE ANSWERS (2026-10-26): the wallet assumed :9273 on the relay's host, so a node run
            # with another NADO_EXEC_PORT served a wallet that read some OTHER exec node on 9273 — on a box that also runs
            # the fleet's exec node, the live one (found by the gen-29 rehearsal's loopback walk). The port the node itself
            # uses to reach its exec node (_EXEC_PORT); static/interface.js execBase reads it.
            "exec_port": _EXEC_PORT,
            # NATIVE LIBRARIES (2026-09-25): per crate, whether the library the loader opens is present, current
            # against its Rust sources, and newer than this process (rebuilt but not yet loaded). A peer's rebuild
            # after a .rs commit was otherwise unverifiable without a shell on the box.
            "native": self_update.native_report(),
            "latest_main": self_update.latest_known(),
            # THE CONSENSUS GATES THIS CODE KNOWS (#97, ops/ruleset.py): peers compare them before one fires.
            "gates": ruleset.advertise(),
            # JOBS (2026-09-26, ops/jobs.py): every job this machine should run (deploy/units/manifest.json) with its
            # systemd state, the in-node samplers' last success, and `problems` — so a job that stops is seen from
            # /status and from every peer's status_pool instead of failing silently for days.
            "jobs": _jobs_report(),
            # ERRORS THIS NODE SURVIVED (ops/faults.py): places and types only, never the message (it may hold an address)
            "faults": faults.report(),
            "undo_shadow": _undo_shadow_status(),
            # PROOF RULE GATES (2026-09-23): a proof is judged by the rules of the block it lands in, and the
            # wallet's on-device prover must produce that format, so the heights are published here rather
            # than hard-coded in a page that would go stale (see static/interface.js _onDeviceProve2). Every one of
            # these rules is live from block 1 since gen 26 — their gen-25 gates (PROOF_BIND_HEIGHT,
            # PROOF_BLOCK_SELECTOR_HEIGHT, REVIEW_R2_HEIGHT, SHIELD_WIDE_HEIGHT, PROOF_TRACE_LDT_HEIGHT,
            # PROOF_QUERY_FULL_HEIGHT) are deleted — and the wallet still reads the heights, so each is served as 1.
            "proof_rules": {"bind": 1, "block_selector": 1, "round2": 1, "shield_wide": 1, "trace_ldt": 1,
                            "full_query": 1},
            # THE CHAIN CLOCK VS THE WALL (2026-09-23): what TIME reads at the tip and how far behind (or ahead
            # of) real time it is — the number the next reroll's cadence is set from, visible without a script.
            "chain_clock": {"cadence_ds": _proto.chain_clock_pace(int(lb.get("block_number", 0) or 0)) if lb else None,
                            "at_tip": _proto.chain_clock(int(lb.get("block_number", 0) or 0)) if lb else None,
                            "lag_s": (int(time.time()) - _proto.chain_clock(int(lb.get("block_number", 0) or 0))) if lb else None},
            # NODE TYPE (non-consensus, doc/rolling-mode-and-da.md): "archive" keeps every block body
            # forever; "rolling" drops bodies past its retention window (state + number<->hash indexes are
            # always kept, so it still validates and serves the beacon/FFG). Advertised so the network
            # panel can show WHAT each peer is, not just which commit it runs — the two answer different
            # questions when you are working out who can serve history.
            "node_type": "archive" if getattr(memserver, "archive", False) else "rolling",
            "history_retention": (0 if getattr(memserver, "archive", False)
                                  else int(getattr(memserver, "history_retention_blocks", 0) or 0)),
            "update_available": bool(self_update.latest_known() and self_update.running_head()
                                     and self_update.latest_known() != self_update.running_head()),
            # CAN THIS NODE UPDATE AT ALL? `running_commit: null` across 21 of 25 peers is what exposed the
            # gap: a node installed by hand or by an old installer has no git metadata, so it can never
            # self-update and cannot even be version-checked — it just silently drifts until it forks.
            # Advertised so the condition is visible from the OUTSIDE (network panel, a sweep of peers),
            # not only to whoever happens to call /update. False here is a node that WILL diverge.
            "update_capable": (memserver.updatability or {}).get("capable"),
            # DEVICE ATTESTATION kernel (native/attest): False here is a node that cannot validate register txs
            # once DEVICE_ATTEST_HEIGHT is active — audit the fleet on this field BEFORE the reroll.
            "attest_kernel": _attest_kernel_ok(),
            # CAN THIS MACHINE ATTEST ITSELF? "none" / "uncertified" / "ready" — see _tpm_state. On a
            # rented-server fleet this reads "none" almost everywhere, which is the expected answer and
            # not a fault: self-enrolment is for physical machines, and a VPS has no vendor-certified chip.
            "tpm": _tpm_state(),
            # What the challenger duty last did. It swallows its own exceptions so a failure cannot stop
            # block production, which also means the reason never leaves that machine's log — and the
            # machines that matter are operated by other people.
            "tpm_duty": getattr(memserver, "tpm_duty", None),
            # WHY it cannot update, and WHY a forked node is not healing itself — both visible from OUTSIDE.
            # `capable` is a bare boolean covering only LOCAL defects, and /log is authenticated, so a remote
            # operator had no way to tell which precondition was vetoing. That guessing is what stretched the
            # .141 incident; these are diagnostics only, nothing reads them back.
            "update_blocking": (memserver.updatability or {}).get("blocking") or [],
            # THE WARNING BAND IS THE PART THAT PREVENTS ANYTHING. `blocking` only fires once the node is
            # ALREADY unable to update — by then the disk is full and, measured, not even `git gc` can run
            # (it writes the new pack before dropping the old objects, so it needs roughly the pack size
            # free). The low-disk warning fires with ~1 GiB of headroom, i.e. days of notice, and without
            # it here that notice existed only in this node's own journal — invisible to exactly the
            # fleet-wide sweep that would act on it. Four nodes wedged on betanet-3 while every remote
            # check said they were fine.
            "update_warnings": (memserver.updatability or {}).get("warnings") or [],
            "update_free_disk_mb": ((memserver.updatability or {}).get("checks") or {}).get("free_disk_mb"),
            # bytes the chain occupies on this node's drive, by part (_chain_size; the explorer's "Chain size on disk")
            "chain_size": _chain_size(),
            "update_remote_reachable": ((memserver.updatability or {}).get("checks") or {}).get("remote_reachable"),
            "dead_fork_probe": getattr(memserver, "dead_fork_probe", None),
            # NETWORK PARTITION KEY: peers gate admission on this (peer_loop) so nodes on a different
            # chain (e.g. a pre-relaunch betanet) never enter the status/consensus pools — a foreign
            # chain's advertised weight would otherwise stall production via the caught-up gate.
            "chain_id": CHAIN_ID,
            # which address formula this chain uses: clients that derive addresses outside the served JS — the TPM helper
            # binary — read it here before deriving any key's address, and a helper that finds NO field falls back to
            # format 1 (apps/nado-tpm-attest/src/tx.rs set_address_format). Format 2 has been unconditional since the
            # betanet-9 gate cleanup (protocol.ADDRESS_FORMAT deleted); KEEP SERVING 2 while any published helper reads it.
            "address_format": 2,
            # WALLET-GRADE ORIGIN (config.get_public_relay_url): where a BROWSER can reach this node's API over
            # TLS, or null. Peers collect it through status_pool and serve it from /relays, which is how a web
            # wallet learns where else it can go when its own relay stops answering. Opt-in per operator.
            "relay_url": _public_relay_url() or None,
        }
        try:
            _ch = snapshot_ops.latest_final_checkpoint_height(memserver.finalized_height)
            snap_manifest = snapshot_ops.load_checkpoint_manifest(_ch) if _ch is not None else None
            snap_manifest = snap_manifest if isinstance(snap_manifest, dict) else None
        except Exception:
            snap_manifest = None
        status_dict["snapshot_height"] = snap_manifest.get("snapshot_height") if snap_manifest else None
        status_dict["snapshot_hash"] = snap_manifest.get("snapshot_hash") if snap_manifest else None
        return serialize(name="status", output=status_dict, compress=_q(request, "compress", "none"))
    try:
        return _resp(await asyncio.to_thread(_build))
    except Exception as e:
        faults.note()
        return _resp(f"Error: {e}", status=403)


async def mining_status(request):
    """GET /mining_status?address=&compress=: the address's mining view (lane, presence, share odds)
    at the current height. `address` defaults to this node's own. Full account-set scan under the
    hood, so rate-limited to 120/min per IP."""
    if _rate_limited(request, 120):  # /mining_status full-scans the account set; throttle it
        return _RL()
    from ops.block_ops import mining_status as compute_mining_status
    address = _q(request, "address", memserver.address)
    compress = _q(request, "compress", "none")
    try:
        data = await asyncio.to_thread(compute_mining_status, address,
                                       memserver.latest_block["block_number"], memserver.block_time)
        return _resp(serialize(name="mining_status", output=data, compress=compress))
    except Exception as e:
        return _resp(f"Error: {e}", status=403)


_MH_TASK = None


async def _mining_history_maintainer():
    """Keeps the mined-per-day index (ops/mining_history) level with the tip, forever, in the background.

    The scan is block-store bound, so it runs in a thread and in bounded slices with a sleep between them:
    this node also PRODUCES blocks, and a multi-second synchronous walk on the event loop would stall
    that. Started lazily on the first /mining_history request, so a node nobody points a wallet at never
    pays for the index at all. Once caught up it only folds in the handful of blocks since the last pass."""
    while True:
        try:
            # Index up to the FINALIZED floor, never the live tip: a rollback then never touches an indexed
            # height, so the index is built once and kept, instead of dropped and rescanned from genesis
            # after every emergency rollback. The chart lags the tip by finality depth (~5 min), which is
            # nothing for a per-day series. 1 s of scanning per 1 s of sleep while building: the scan holds
            # the GIL in whole-body JSON decodes, and this node is also the public relay.
            floor = await asyncio.to_thread(get_finalized_height)
            info = await asyncio.to_thread(mining_history.catch_up,
                                           min(memserver.latest_block["block_number"], floor),
                                           memserver.block_time, mining_history.KEEP_DAYS, 1.0)
            await asyncio.sleep(1.0 if info["building"] else 10.0)
        except Exception:
            await asyncio.sleep(30)   # a torn read / restarting store — retry, never kill the maintainer


async def mining_history_handler(request):
    """GET /mining_history?address=&days=7: what this address actually EARNED per UTC day, split by source —
    {"series":[{"date","open","bonded","dividend","total"}...], "building":bool, ...}.

    `account.produced` is one cumulative number, so it cannot answer "how much did I earn each day"; this
    replays the per-block reward split from the blocks themselves, which reconciles exactly with `produced`
    (verified across every producer on the chain) AND recovers the lane attribution that `produced` drops.

    Reads a prebuilt in-memory index, so it never scans inside the request. While the index is still being
    built the answer is a correct but partial view and `building` is true — the client says so rather than
    showing a truthful-looking chart of an incomplete window."""
    if _rate_limited(request, 60):
        return _RL()
    global _MH_TASK
    if _MH_TASK is None or _MH_TASK.done():
        _MH_TASK = asyncio.create_task(_mining_history_maintainer())
    address = _q(request, "address", memserver.address)
    try:
        days = max(1, min(mining_history.KEEP_DAYS, int(_q(request, "days", 7))))
    except (TypeError, ValueError):
        days = 7
    series, covered_from = mining_history.series(address, days)
    state = mining_history.state()
    # RECONCILE against the chain's own cumulative counter. account.produced is consensus state and rides
    # through a snapshot re-anchor; the per-day breakdown is replayed from block BODIES, which a re-anchor
    # deletes. So after one, the chart can be missing history the chain still credits — and rendering that
    # as a row of zeros reads as "you earned nothing", which is false. Reporting both lets the client say
    # what it cannot attribute instead of quietly implying it never happened.
    try:
        acc = await asyncio.to_thread(get_account, address, False)
        produced_total = int((acc or {}).get("produced", 0))
    except Exception:
        produced_total = None
    attributed = mining_history.attributed(address)
    return _resp({"address": address, "days": days, "series": series,
                  "total": sum(r["total"] for r in series),
                  "open": sum(r["open"] for r in series),
                  "bonded": sum(r["bonded"] for r in series),
                  "dividend": sum(r["dividend"] for r in series),
                  # network-wide totals over the SAME window, so the client can show what share of each
                  # stream this address earned rather than a bare figure with nothing to compare it to
                  "network": mining_history.network_totals(days),
                  # what the chain says you have mined in total, vs what this index could place on a day
                  "produced_total": produced_total, "attributed": attributed,
                  "building": state["building"], "covered_from": covered_from,
                  "indexed_to": state["upto"], "tip": memserver.latest_block["block_number"],
                  "gaps": state["gaps"]})


async def get_unbond(request):
    """GET /get_unbond?address=: the sender's PENDING unbond, or null.
    {"pending": {"amount": raw, "release_block": N}, "matured": bool, "blocks_left": N, "height": tip,
     "earning": bool, "cancellable": bool}  (both read from UNBOND_STOPS_EARNING_HEIGHT, see _unbond_terms)

    Leaving savings is two steps — `unbond` records a request (the coins stay bonded and slashable), and
    a matured `withdraw` actually moves them to spendable. Nothing exposed the request, so a wallet could
    not tell the user their coins were mid-exit, let alone finish it: the amount simply vanished from view
    until someone went looking in the KV store. Read-only and additive; the account doc is untouched
    because it feeds consensus paths."""
    address = _q(request, "address", memserver.address)
    try:
        from ops import kv_ops as _kv
        pending = await asyncio.to_thread(_kv.unbond_get, address)
    except Exception as e:
        return _resp(f"Error: {e}", status=403)
    tip = memserver.latest_block["block_number"]
    if not pending:
        return _resp({"address": address, "pending": None, "matured": False, "height": tip})
    rb = int(pending.get("release_block", 0))
    return _resp({"address": address,
                  "pending": {"amount": int(pending.get("amount", 0)), "release_block": rb},
                  "matured": tip >= rb, "blocks_left": max(0, rb - tip), "height": tip,
                  **_unbond_terms(tip)})


def _unbond_terms(tip) -> dict:
    """What a pending unbond means at this tip (protocol.py "AN UNBOND STOPS EARNING AT ONCE"): `earning` — does the
    leaving stake still earn (only below the gate), `cancellable` — can the next block take an `unbond` {op: cancel}.
    The wallet shows the cancel button from this, so it never offers a transaction the chain would refuse."""
    import protocol as _P
    live = tip + 1 >= _P.UNBOND_STOPS_EARNING_HEIGHT
    return {"earning": not live, "cancellable": live}


async def get_recommended_fee(request):
    """GET /get_recommended_fee: {"fee": N} — the tip block's mean fee + 1, what a wallet should attach."""
    return _resp({"fee": recommended_fee(memserver.latest_block) + 1})


async def next_block_txids(request):
    """GET /next_block_txids: {tip, height, txids} — the EXACT tx set this node would assemble into the next
    block on its current tip (memserver.get_next_block_txids: the mature, target-height, blob-capped subset,
    i.e. what upcoming_block_hash hashes). Read by peers' PRE-ASSEMBLY RECONCILE right before they build
    (memserver.reconcile_next_block_set) so every assembler holds the union of the mesh's next-block sets
    instead of racing on the differences. ~64 B per tx; served from the upcoming-hash cache. Rate-limited
    120/min per IP; peers are exempt (they ask once per block)."""
    ip = _ip(request)
    if ip not in memserver.peers and _rate_limited(request, 120):
        return _RL()

    def _work():
        tip, height, txids = memserver.get_next_block_txids()
        return {"tip": tip, "height": height, "txids": txids}
    return _resp(await asyncio.to_thread(_work))


async def transactions_by_id(request):
    """POST /transactions_by_id?compress=: body = codec list of txids (bounded); returns the named
    transactions from OUR pool — the expensive half of mempool set reconciliation, proportional to
    what the caller is actually missing instead of the whole pool. Rate-limited 120/min per IP."""
    if _rate_limited(request, 120):
        return _RL()
    body = await request.read()

    def _work(raw):
        from ops import codec as _codec
        if not raw or len(raw) > (1 << 20):
            return "Error: bad body", 400
        try:
            ids = _codec.unpack(raw)
        except Exception:
            return "Error: undecodable body", 400
        if not isinstance(ids, list) or len(ids) > 1000:
            return "Error: too many ids", 400
        wanted = {i for i in ids if isinstance(i, str) and len(i) <= 64}
        txs = [t for t in memserver.live_pool() if t.get("txid") in wanted]   # never a tx that cannot land
        return serialize(name="transactions", output=txs, compress=_q(request, "compress", "none")), 200

    out, code = await asyncio.to_thread(_work, body)
    return _resp(out, status=code)


async def submit_transaction(request):
    """POST /submit_transaction: decode a JSON-codec tx from the body (size-bounded by unpack_tx so an
    oversized/malformed payload can't balloon memory) and merge it into the pool. Serves BOTH user
    submissions and peer PUSH-GOSSIP (a peer relaying a tx it just accepted). On a first-sight accept
    the tx is re-pushed to our other peers, so one submit floods the mesh in ~one hop per edge; a dup
    returns "Already present" and never re-floods, which terminates the epidemic (the per-source-IP register
    budget was retired at gen 25). 200 on accept, 403 on reject, 429 over the rate limit."""
    ip = _ip(request)
    # RATE LIMIT. A large (proof-carrying) submit is expensive to admit, so it is strict-limited for
    # EVERYONE — a linked peer must NOT be able to amplify the 192 MiB body-cap DoS by relaying oversized
    # bodies. Otherwise a linked peer relaying gossip gets a higher-but-FINITE bucket (the old code gave
    # peers an UNCONDITIONAL bypass, and becoming a peer is cheap/permissionless, so that was an
    # unlimited-flood lever); an ordinary user keeps 30/min. A dup is a cheap non-re-gossiped "Already
    # present", and an abusive peer is still benched/purged by peer_loop.
    # LARGE (proof-carrying) submits are strict-limited for EVERYONE — that is the actual DoS lever, and a
    # linked peer must not be able to amplify it. SMALL submits from a LINKED PEER stay unlimited: that is
    # relayed gossip, and throttling it drops transactions the fleet is trying to converge on (an
    # exact-landing tx like `register` has exactly ONE block it can be included in, so a single throttled
    # relay loses it outright). Ordinary users keep the 30/min cap.
    # LOCALHOST is the operator's own tooling (contract deploys, scripts) and is already trusted elsewhere
    # (/terminate, /force_sync). It is not a DoS vector — it is on the box — and throttling it broke a real
    # deploy: a 25-contract redeploy submits in bursts and five of them came back 429, silently leaving
    # contracts undeployed. Exempt it from BOTH buckets.
    _local = _is_local(request)
    # A BODY WITHOUT A LENGTH IS A LARGE BODY (audit 2026-09-25). Chunked transfer sends no Content-Length, so
    # `content_length or 0` read it as small: it skipped the strict bucket, and from a linked peer skipped every
    # bucket, while still delivering up to the 192 MiB cap. Honest senders — the wallet's fetch, peers' gossip —
    # always send a length, so an unknown one is judged as the worst case it can be.
    _large = request.content_length is None or request.content_length > 2 * 1024 * 1024
    if _large:
        if not _local and _rate_limited(request, 6):
            return _RL()
    elif not _local and ip not in memserver.peers and _rate_limited(request, 30):
        return _RL()
    # ...AND AT MOST _LARGE_SUBMIT_MAX LARGE BODIES IN FLIGHT AT ONCE, node-wide: the per-IP bucket bounds one
    # source, not many, and each large body is held in memory whole while it is read and decoded.
    if _large and not _local:
        global _large_inflight
        if _large_inflight >= _LARGE_SUBMIT_MAX:
            return _RL()
        _large_inflight += 1
        try:
            # A SLOT IS HELD FOR A BOUNDED TIME: without this, two uploads that trickle keep every other large submit out
            try:
                body = await asyncio.wait_for(request.read(), _LARGE_SUBMIT_READ_S)
            except asyncio.TimeoutError:
                return _resp({"result": False, "message": "upload took too long"}, status=408)
            out, code = await asyncio.to_thread(_work_submit, body, ip)
        finally:
            _large_inflight -= 1
        return _resp(out, status=code)
    body = await request.read()
    out, code = await asyncio.to_thread(_work_submit, body, ip)
    return _resp(out, status=code)


_LARGE_SUBMIT_MAX = 2
_LARGE_SUBMIT_READ_S = 90          # seconds one large body may take to arrive (a 5 MB proof needs 60 kB/s)
_large_inflight = 0


def _work_submit(body, ip):
    """Decode, pool-merge, and (on a first-sight accept) queue push-gossip."""
    try:
        transaction = unpack_tx(body)   # size-bounded JSON-codec decode (ops/net_ops.py)
        output = memserver.merge_transaction(transaction, user_origin=True)
        if should_gossip(output):       # newly accepted -> fan out to peers, minus the sender
            memserver.enqueue_gossip(transaction, exclude_ip=ip)
        # IDENTITY LOG (gen 25): the per-IP enforcement is gone, the OBSERVATION stays — every register tx
        # leaves one node-local line (ip, sender, entry/renewal, device class, AAGUID, certificate hashes) so
        # "are these identities really individual?" is answered from data: tools/identity_audit.py.
        # only USER ingress: a peer re-pushing the same tx (push gossip lands here too, answered "Already
        # present") would log every relay as "N senders behind one IP" — the farm signature the log exists for
        if ip not in memserver.peers and output.get("message") != "Already present":
            identity_log.record(ip, transaction, output.get("result"), output.get("message"))
        return output, (200 if output.get("result") else 403)
    except Exception as e:
        return f"Error: {e}", 403


async def health(request):
    """GET /health?key=&compress=: CPython GC counters/stats for memory-leak triage. Requires the node's
    server key unless called from 127.0.0.1 (heap introspection is not for the public)."""
    server_key = _q(request, "key", "none")
    if server_key != memserver.server_key and not _is_local(request):
        return _resp("Unauthorized", status=403)
    compress = _q(request, "compress", "none")
    def _work():
        return {"gc_counts": list(gc.get_count()),
                "gc_objects_tracked": len(gc.get_objects()),      # materialises a list of EVERY object
                "gc_stats": gc.get_stats()}
    data = await asyncio.to_thread(_work)
    return _resp(serialize(name="health", output=data, compress=compress))


async def log(request):
    """GET /log?key=: the last 500 node log lines as <br>-joined HTML. Server-key or localhost only
    (logs leak peer IPs and operational detail)."""
    server_key = _q(request, "key", "none")
    if server_key != memserver.server_key and not _is_local(request):
        return _resp("Unauthorized", status=403)

    def _read():
        """Read the log tail (worker thread)."""
        with open(f"{get_home()}/logs/log.log") as logfile:
            return "<br>".join(line for line in logfile.readlines()[-500:]) + "<br>"
    return web.Response(text=await asyncio.to_thread(_read), content_type="text/html",
                        headers={"Access-Control-Allow-Origin": "*"})


async def force_sync(request):
    """GET /force_sync?ip=&key=: pin block sync to the single peer `ip` until majority consensus is
    reached (recovery tool). Server-key or localhost only, and the TARGET must be a routable public IP
    (check_ip) so an authenticated call can't be aimed at loopback/RFC1918/metadata (SSRF hardening)."""
    def _work():
        """Validate caller + target and pin the sync source (worker thread)."""
        try:
            forced_ip = _q(request, "ip")
            server_key = _q(request, "key", "none")
            client_ip = _ip(request)
            if server_key == memserver.server_key or _is_local(request):
                # validate the TARGET too (not just the caller): reject a non-routable/internal forced_ip so
                # an authenticated force-sync can't be pointed at loopback/RFC1918/metadata (SSRF hardening).
                if not (forced_ip and check_ip(forced_ip)):
                    return f"Invalid or non-routable target IP for force-sync: {forced_ip}", 400
                if _is_local(request) or check_ip(client_ip):
                    memserver.force_sync_ip = forced_ip
                    memserver.peers = [forced_ip]
                    return f"Synchronization is now forced only from {forced_ip} until majority consensus is reached", 200
                return f"Failed to force to sync from {forced_ip}", 400
            return "Wrong or missing server key", 403
        except Exception as e:
            return f"Error: {e}", 403
    out, code = await asyncio.to_thread(_work)
    return _resp(out, status=code)


async def whats_my_ip(request):
    """GET /whats_my_ip: the caller's IP as this node sees it (trusted-proxy aware). Plain text."""
    client_ip = _ip(request)
    return _resp(client_ip)


async def terminate(request):
    """GET /terminate?key=: shut the node down (terminate flag, then hard os._exit 0.2s later so the
    response still flushes). Localhost or server-key only."""
    server_key = _q(request, "key", "none")
    if _is_local(request) or server_key == memserver.server_key:
        memserver.terminate = True
        asyncio.get_event_loop().call_later(0.2, functools.partial(os._exit, 0))
        return _resp("Termination signal sent, node is shutting down...")
    return _resp("Wrong or missing key for a remote node", status=403)


async def transaction(request):
    """GET /get_transaction?txid=&compress=: one transaction by txid; 404 when unknown or pruned."""
    def _work():
        """Blocking tx lookup (worker thread)."""
        try:
            txid = _q(request, "txid")
            data = get_transaction(txid, logger=logger)
            code = 200
            if not data:
                data, code = "Not found", 404   # 404, not 403: a missing/pruned record isn't "forbidden"
            return serialize(name="txid", output=data, compress=_q(request, "compress", "none")), code
        except Exception as e:
            return f"Error: {e}", 403
    out, code = await asyncio.to_thread(_work)
    return _resp(out, status=code)


async def account_transactions(request):
    """GET /get_transactions_of_account?address=&min_block=&compress=: the address's transactions from
    `min_block` upward (address defaults to this node's own). Costs a DUPSORT index scan plus up to
    ~1000 block reads, so rate-limited to 60/min per IP. 404 when none found."""
    if _rate_limited(request, 60):  # DUPSORT scan + up to ~1000 block reads; throttle
        return _RL()

    def _work():
        """Blocking DUPSORT index scan + block reads (worker thread)."""
        try:
            address = _q(request, "address", memserver.address)
            min_block = _qint(request, "min_block", 0)     # malformed -> 0, not a 403 with the parser's text
            data = get_transactions_of_account(account=address, min_block=min_block)
            code = 200
            if not data:
                data, code = "Not found", 404   # 404, not 403: a missing/pruned record isn't "forbidden"
            return serialize(name="account_transactions", output=data, compress=_q(request, "compress", "none")), code
        except Exception as e:
            return f"Error: {e}", 403
    out, code = await asyncio.to_thread(_work)
    return _resp(out, status=code)


async def block_lookup(request):
    """GET /get_block?hash=&compress= OR /get_block?number=&compress=[&hash_only=1]: ONE endpoint, one
    block, addressed either way. With number + hash_only=1 the number->hash INDEX answers even where the
    body is gone (pruned, or below an archive gap): {"block_number", "block_hash"} — what the exec
    node's finality-revert probe needs at heights whose body L1 no longer serves.
    (The /get_block_number alias was REMOVED 2026-08-19 after every in-repo caller — peer probes, the
    exec tail, the wallet, scripts, tests — moved here; /get_block?number= was already served by every
    deployed build, so updated callers stayed compatible through the update wave.)"""
    def _work():
        """Blocking block read (worker thread)."""
        try:
            num = _q(request, "number")
            if num is not None and num != "":
                data = get_block_number(num)
                if not data and _q(request, "hash_only", "") == "1":
                    n = _qint(request, "number", None)
                    if n is None:
                        return "Bad number", 400
                    bh = get_block_hash_by_number(n)
                    if bh:
                        data = {"block_number": n, "block_hash": bh}
                name = "block_number"
            else:
                data = get_block(_q(request, "hash"))
                name = "block_hash"
            code = 200
            if not data:
                data, code = "Not found", 404   # 404, not 403: a missing/pruned record isn't "forbidden"
            return serialize(name=name, output=data, compress=_q(request, "compress", "none")), code
        except Exception as e:
            return f"Error: {e}", 403
    out, code = await asyncio.to_thread(_work)
    return _resp(out, status=code)


_HASH_ATTEST_CACHE = {}    # height -> (as_of, response) — bounds the free-signing oracle (~one sign/height/tip)

async def hash_attest(request):
    """GET /hash_attest?height= : this node's SIGNED claim of its canonical hash at `height` — the
    stake-weighted half of the fork-verdict probes (doc/finality.md §3a). The reply binds
    (chain_id, height, hash, as_of=our tip) under the node's ML-DSA key; the PROBER weighs it by the
    signer's bonded seats in the prober's OWN committed registry, so a Sybil peer-set adds zero weight
    while the seeds keep working as the unsigned liveness fallback. Signing is cached per (height, tip)
    — a flood re-serves the cached signature instead of grinding ML-DSA. That cache only helps for a
    REPEATED height: a client cycling heights forces one signature per request, so non-peers are
    rate-limited (peers probe once per verdict and are exempt, the next_block_txids pattern)."""
    if _ip(request) not in memserver.peers and _rate_limited(request, 60):
        return _RL()
    def _work():
        try:
            h = int(_q(request, "height"))
        except (TypeError, ValueError):
            return "Bad height", 400
        bh = get_block_hash_by_number(h)
        if not bh:
            return "Not found", 404
        as_of = int(memserver.latest_block.get("block_number", 0))
        cached = _HASH_ATTEST_CACHE.get(h)
        if cached and cached[0] == as_of:
            return cached[1], 200
        from ops.block_ops import hash_attest_message
        from signatures import sign as _sig
        resp = {"height": h, "block_hash": bh, "as_of": as_of, "address": memserver.address,
                "public_key": memserver.keydict["public_key"],
                # signed under the node key's own scheme (EVERY SCHEME FOR EVERY SURFACE): peer_ops verifies by the key
                "signature": _sig(memserver.private_key, hash_attest_message(h, bh, as_of), alg=memserver.keydict.get("alg"))}
        while len(_HASH_ATTEST_CACHE) >= 512:          # evict the OLDEST entry, not the whole cache
            _HASH_ATTEST_CACHE.pop(next(iter(_HASH_ATTEST_CACHE)))
        _HASH_ATTEST_CACHE[h] = (as_of, resp)
        return resp, 200
    out, code = await asyncio.to_thread(_work)
    return _resp(serialize(name="hash_attest", output=out, compress="none") if code == 200 else out,
                 status=code)


def _collect_block_chain(start_hash, count, link_field):
    """Walk `link_field` ("child_hash" forward / "parent_hash" backward) from the block at
    `start_hash`, collecting up to min(count, SYNC_BATCH_MAX) linked blocks under the
    SYNC_BATCH_BYTES budget (fat-block batches must stay far under the sync client's 64 MiB wire
    bomb cap). Standalone + thread-safe (LMDB reads only) — the shared engine of the two block-sync
    endpoints below. Returns (blocks-in-walk-order, http_code)."""
    collected, size, code = [], 0, 200
    try:
        anchor = get_block(start_hash)
        if not anchor:
            return collected, 404
        link = anchor[link_field]
        for _ in range(min(count, SYNC_BATCH_MAX)):
            block = get_block(link)
            if not block:
                break
            collected.append(block)
            size += get_byte_size(block)
            if size > SYNC_BATCH_BYTES:
                break
            link = block[link_field]
    except Exception as e:
        logger.debug(f"Block collection hit a roadblock: {e}")
        if not collected:
            code = 403
    return collected, code


async def blocks_before(request):
    """GET /get_blocks_before?hash=&count=&compress=: up to `count` ancestors of `hash` (count capped at
    SYNC_BATCH_MAX + byte-budgeted, see _collect_block_chain), returned oldest-first. Rate-limited
    60/min per IP since each block is a disk read. ?compress=zstd is the block-sync wire format peers use."""
    if _rate_limited(request, 60):  # up to SYNC_BATCH_MAX block-file reads per call; throttle
        return _RL()

    def _work():
        collected, code = _collect_block_chain(_q(request, "hash"), _qint(request, "count", 1),
                                               link_field="parent_hash")
        collected.reverse()          # walked toward genesis; serve oldest-first
        return serialize(name="blocks_before", output=collected, compress=_q(request, "compress", "none")), code
    out, code = await asyncio.to_thread(_work)
    return _resp(out, status=code)


async def blocks_after(request):
    """GET /get_blocks_after?hash=&count=&compress=: up to `count` descendants of `hash` (count capped
    at SYNC_BATCH_MAX + byte-budgeted, see _collect_block_chain), ascending — the primary block-sync
    pull peers use with ?compress=zstd. Rate-limited 60/min per IP since each block is a disk read."""
    if _rate_limited(request, 60):  # up to SYNC_BATCH_MAX block-file reads per call; throttle
        return _RL()

    def _work():
        collected, code = _collect_block_chain(_q(request, "hash"), _qint(request, "count", 1),
                                               link_field="child_hash")
        return serialize(name="blocks_after", output=collected, compress=_q(request, "compress", "none")), code
    out, code = await asyncio.to_thread(_work)
    return _resp(out, status=code)


async def get_supply(request):
    """GET /get_supply?readable=: emission totals at the current height — produced, fees, treasury,
    total_supply (= treasury genesis + produced - fees) and circulating (= total - treasury).
    ?readable=true formats amounts as human-readable decimals."""
    def _work():
        """Compute the supply totals (worker thread)."""
        readable = _q(request, "readable", "none")
        data = fetch_totals()
        treasury_acc = get_account(address=TREASURY_ADDRESS)
        data.update({"block_number": memserver.latest_block["block_number"]})
        data.update({"treasury": treasury_acc["balance"]})
        data.update({"total_supply": TREASURY_GENESIS + data["produced"] - data["fees"]})
        data.update({"circulating": data["total_supply"] - data["treasury"]})
        if readable == "true":
            for key in ("produced", "fees", "treasury", "circulating", "total_supply"):
                data[key] = to_readable_amount(data[key])
        return data
    return _resp(await asyncio.to_thread(_work))


async def latest_block(request):
    """GET /get_latest_block?compress=: the in-memory latest block (no disk read). The plain-JSON form is
    served from the per-generation encoded cache (_enc_cached)."""
    comp = _q(request, "compress", "none")
    if comp == "none":
        lb = memserver.latest_block
        try:
            return _json_body_resp(_enc_cached(("latest_block", lb.get("block_hash")), lambda: lb))
        except Exception:
            pass                                   # fall through to the plain path on anything odd
    return _resp(serialize(name="latest_block", output=lb if comp == "none" else memserver.latest_block, compress=comp))


def _enrich_account(addr, data):
    """Add the derived fields a wallet needs onto an account doc, IN PLACE: `reg_epoch` (the latest recert
    epoch — the presence lease) and `devbind` (binding mode/class/handle + the per-class lease fields).

    ONE IMPLEMENTATION, BOTH ENDPOINTS (2026-09-17). /get_account enriched and /wallet_view — the bundled
    read the wallet actually polls — added only `reg_epoch`. getAccount() in the wallet prefers the bundle
    while it is fresh, so `acc.devbind` was undefined on most reads: bindIsPermanent() answered FALSE for a
    permanently-bound identity, the register path fell past the statement-free branch, and the owner of a
    helper-enrolled chip got a Windows Hello prompt that chip cannot answer. It "worked on the second try"
    whenever the bundle happened to be stale and the direct /get_account ran. Same cause made
    leaseEpochsOf() fall back to the 36 h default for 7-day classes, so the countdown and the 80 % renewal
    trigger were wrong too. A second enrichment site is how that happened; there is now only one."""
    from ops import kv_ops as _kv
    from ops.node_attest import bind_info as _bi
    from protocol import lease_epochs_for as _lef, EPOCH_LENGTH as _EL
    data["reg_epoch"] = _kv.recert_latest(addr)      # latest recert epoch (presence lease)
    # BINDING MODE (doc/device-attestation.md §"Binding modes"): the wallet reads `devbind.mode` to know whether
    # this identity renews without a statement ("perm", live) or needs one every lease ("lease")
    _b = _bi(addr, data)
    _tip = int((memserver.latest_block or {}).get("block_number") or 0)
    _ep = _tip // _EL
    _reg = int(data["reg_epoch"]) if isinstance(data.get("reg_epoch"), int) else -1
    # PER-CLASS LEASES: the lease THIS identity's latest recert granted (its countdown), the lease
    # its class grants now, and whether it may renew by credential signature (assert-class + a credential on chain)
    data["devbind"] = {"mode": _b["bind_mode"], "cls": _b["bind_cls"], "handle": _b.get("bind_handle"),
                       "live": _b["bind_live"], "epoch": _b["bind_epoch"],
                       "lease_epochs": _kv.lease_of(addr, _reg) if _reg >= 0 else _lef(_b["bind_cls"], _ep),
                       "lease_epochs_next": _lef(_b["bind_cls"], _ep),
                       "assert_ok": bool(_b["bind_cls"] in LEASE_ASSERT_CLASSES
                                         and isinstance(data.get("devcred"), str) and data.get("devcred"))}
    return data


async def account(request):
    """GET /get_account?address=&readable=&compress=: the account record (balance/produced/bonded, plus
    schemaless fields) enriched with reg_epoch, the latest recert epoch (presence lease). No
    create-on-read; 404 when the account doesn't exist. ?readable=true formats the amounts."""
    def _work():
        """Blocking account + recert lookup (worker thread)."""
        try:
            addr = _q(request, "address", memserver.address)
            readable = _q(request, "readable", "none")
            data = get_account(addr, create_on_error=False)
            code = 200
            if data:
                _enrich_account(addr, data)          # reg_epoch + devbind — the SAME fields /wallet_view returns
                if readable == "true":
                    data.update({"balance": to_readable_amount(data["balance"])})
                    data.update({"produced": to_readable_amount(data["produced"])})
                    data.update({"bonded": to_readable_amount(data["bonded"])})
            else:
                data, code = "Not found", 404   # 404, not 403: a missing/pruned record isn't "forbidden"
            return serialize(name="address", output=data, compress=_q(request, "compress", "none")), code
        except Exception as e:
            return f"Error: {e}", 403
    comp = _q(request, "compress", "none")
    if comp == "none":
        from ops import kv_ops as _kv
        key = ("account", _q(request, "address", memserver.address), _q(request, "readable", "none"))
        gen = _kv.write_generation()
        c = _ENC_CACHE
        if c["gen"] == gen and key in c["bodies"]:
            return _json_body_resp(c["bodies"][key])
        out, code = await asyncio.to_thread(_work)
        if code == 200 and isinstance(out, (dict, list)) and _kv.write_generation() == gen:
            body = json.dumps(out, separators=(",", ":")).encode("utf-8")
            if c["gen"] != gen:
                c["gen"], c["bodies"] = gen, {}
            if len(c["bodies"]) < _ENC_CACHE_MAX:
                c["bodies"][key] = body
            return _json_body_resp(body)
        return _resp(out, status=code)
    out, code = await asyncio.to_thread(_work)
    return _resp(out, status=code)


def _account_mempool_summary(addr):
    """The address's pending (mempool) activity summary — shared by /get_account_mempool and /wallet_view.
    Pure in-memory pool scan + at most a few alias lookups; expired leftovers are skipped."""
    lb = memserver.latest_block if isinstance(memserver.latest_block, dict) else {}
    height = int(lb.get("block_number") or 0)
    from ops import alias_ops
    free_in = free_out = exec_in = exec_out = 0
    # HALT-CLASS belt (audit 2026-07): read UNVALIDATED payload numbers through a safe coercion. A
    # non-int data field used to make this O(mempool) scan's bare int() raise, and the one outer
    # except returned 403 for EVERY address while the poison sat in the pool. Admission now rejects
    # such a blob so it cannot be pooled; this keeps the endpoint up even if one somehow were.
    def _si(x):
        return int(x) if isinstance(x, int) and not isinstance(x, bool) else 0
    txs = []
    for tx in list(memserver.transaction_pool):
        if not isinstance(tx, dict):
            continue
        if int(tx.get("max_block") or 0) <= height:
            continue    # expired leftover — can never enter a block, so it isn't "confirming"
        sender, recipient = tx.get("sender"), tx.get("recipient")
        amount, fee = int(tx.get("amount") or 0), int(tx.get("fee") or 0)
        data = tx.get("data") if isinstance(tx.get("data"), dict) else {}
        fi = fo = ei = eo = 0
        # exits proven straight to data["addr"] (bridge/shield claims), whoever submitted them
        if recipient in ("bridge_withdraw", "unshield") and data.get("addr") == addr:
            fi += _si(data.get("amount"))
        if sender == addr:
            if recipient == "withdraw":            # matured unbond claim: bonded -> spendable
                fi += _si(data.get("amount"))
            elif recipient == "bridge":            # L1 -> exec (playable) deposit
                fo += amount + fee
                ei += amount
            elif recipient == "blob":              # exec call: the fee leaves L1; a value escrows from playable
                fo += fee
                op = data.get("op")
                if op == "call":
                    eo += _si(data.get("value"))
                elif op == "bridge_withdraw":      # playable -> L1 (lands via a later bridge_withdraw claim)
                    eo += _si(data.get("amount"))
            elif recipient == "unbond":            # a request is free; taking it back (op: cancel) pays the fee
                fo += fee
            elif recipient in ("bridge_withdraw", "unshield", "register", "heartbeat",
                               "msgkey", "attest", "commit", "reveal", "settle", "slash",
                               "xmsg", "htlc_claim", "invite_claim", "invite_refund"):
                pass                               # fee-exempt / no spendable movement (exit credits handled above)
            else:                                  # plain send, bond, shield, alias, htlc_lock, ...
                fo += amount + fee
                if recipient == addr:
                    fi += amount                   # self-send: only the fee actually leaves
        else:
            # incoming: direct address match, or a send addressed to one of the address's aliases
            to = recipient
            if to and not is_address(to):
                to = alias_ops.resolve_alias(recipient) or recipient
            if to == addr:
                fi += amount
        if fi or fo or ei or eo:
            free_in += fi; free_out += fo; exec_in += ei; exec_out += eo
            if len(txs) < 50:
                txs.append({"txid": tx.get("txid"), "sender": sender, "recipient": recipient,
                            "amount": amount, "fee": fee, "op": data.get("op") if data else None,
                            "free_in": fi, "free_out": fo, "exec_in": ei, "exec_out": eo})
    out = {"address": addr, "height": height,
           "free_in": free_in, "free_out": free_out, "exec_in": exec_in, "exec_out": exec_out,
           "txs": txs}
    return out


async def account_mempool(request):
    """GET /get_account_mempool?address=: the address's PENDING (mempool — not yet sealed into a block)
    activity, summarized for wallet display: raw totals arriving into / leaving the spendable balance
    (free_in/free_out) and moving into / out of the execution-layer playable balance (exec_in/exec_out),
    plus light per-tx summaries (no pubkeys/signatures/proofs — a pool dump is megabytes of PQ material,
    this is a few hundred bytes). Pure in-memory pool scan + at most a few alias lookups per call."""
    if _rate_limited(request, 60):   # full O(mempool) scan + per-tx alias LMDB reads; throttle like the other scans
        return _RL()
    def _work():
        """Blocking pool scan (worker thread — alias resolution reads LMDB)."""
        try:
            addr = _q(request, "address", memserver.address)
            out = _account_mempool_summary(addr)
            return serialize(name="account_mempool", output=out, compress=_q(request, "compress", "none")), 200
        except Exception as e:
            return f"Error: {e}", 403
    out, code = await asyncio.to_thread(_work)
    return _resp(out, status=code)


async def device_attest_probe(request):
    """POST /device_attest_probe {att, cdj, cid}: phase 0 of doc/device-attestation.md — parse a phone's
    WebAuthn attestation statement, KEEP the sample for the phase-1 kernel's test vectors, and answer with a
    summary (format, chain shape, AAGUID, whether the chain's root is one of the pinned vendor roots by
    fingerprint). Not a verdict, not consensus: the chain and signatures are verified by the native kernel
    in phase 1. Rate-limited 10/min per IP."""
    if _rate_limited(request, 10):
        return _RL()
    try:
        body = await request.json()
        if not isinstance(body, dict):
            raise ValueError("body must be an object")
        att, cdj = str(body.get("att") or ""), str(body.get("cdj") or "")
        if not att or not cdj or len(att) > 200_000 or len(cdj) > 8_000:
            raise ValueError("att/cdj missing or too large")
        from ops import device_attest as _da
        import protocol as _p
        summary = await asyncio.to_thread(_da.parse_attestation, att, cdj)
        # "root_pinned" means: the LAST certificate in x5c is a pinned root. That is only meaningful for chains that
        # carry their root; a TPM chain (AIK → vendor intermediate) is issued BY the pinned Microsoft root and never
        # contains it, so the answer is unknown here (None) and only the kernel's chain walk at submit decides.
        summary["root_pinned"] = (None if summary.get("fmt") in ("tpm", "trezor", "ledger")   # roots are keys / not in x5c
                                  else summary.get("root_sha256") in _p.DEVICE_ATTEST_ROOT_FINGERPRINTS)
        summary["format_accepted"] = summary.get("fmt") in _p.DEVICE_ATTEST_FORMATS
        name = await asyncio.to_thread(_da.store_sample, summary, {"att": att, "cdj": cdj, "cid": str(body.get("cid") or "")}, _ip(request))
        logger.warning(f"device attest probe: fmt={summary.get('fmt')} aaguid={(summary.get('auth_data') or {}).get('aaguid')} "
                       f"x5c={summary.get('x5c_count')} root_pinned={summary['root_pinned']} sample={name}")
        return _resp({"ok": True, "summary": summary, "sample": name})   # the wallet's failure report names this very sample
    except Exception as e:
        return _resp({"ok": False, "error": str(e)[:200]}, status=400)


async def signup_report(request):
    """POST /signup_report {address, stage, reason, …}: the wallet says why a sign-up or renewal failed, and that a later
    one worked (ops/signup_reports.py: kept fields, bounds). Node-local, no verdict. Rate-limited 20/min per IP."""
    if _rate_limited(request, 20):
        return _RL()
    try:
        from ops import signup_reports
        body = await request.json()
        rec = await asyncio.to_thread(signup_reports.store, body)
        logger.info(f"sign-up report: stage={rec['stage']} fmt={rec.get('fmt')} reason={rec.get('reason', '')[:120]!r}")
        return _resp({"ok": True})
    except Exception as e:
        return _resp({"ok": False, "error": str(e)[:200]}, status=400)


async def devbind_lookup(request):
    """POST /devbind_lookup {att}: what the device behind a statement currently vouches for, BEFORE the wallet submits a
    hardware registration (doc/device-attestation.md §"Binding modes" — rebinding a Ledger/Trezor to another account
    is allowed after one lease, and the wallet must say "this device vouches for another account, rebind it here?"
    before the tap is spent). Answers {key_cls, bound_to, bound_epoch, mode, movable_at_epoch, permanent_class}; no
    verdict, no consensus. Rate-limited 20/min per IP."""
    if _rate_limited(request, 20):
        return _RL()
    try:
        body = await request.json()
        att = str((body or {}).get("att") or "")
        if not att or len(att) > 200_000:
            raise ValueError("att missing or too large")
        cdj = str((body or {}).get("cdj") or "")[:8_000]   # a NADO-app statement's key is its attested phone id
        import protocol as _p
        from ops import kv_ops as _kv
        from ops.device_attest import device_binding_key as _dbk
        def _work():
            # canonical: the SAME key validation and apply bind (the signed part of the certificate) — the raw-bytes
            # key told a wallet "unbound" for a device the chain holds. INVARIANT: one key function, three readers.
            # ...at the next block's height, the client data included: from ANDROID_APP_DEVICE_HEIGHT a NADO-app statement
            # binds on the phone id its client data attests (protocol.py "ONE PHONE, ONE IDENTITY, IN EVERY PROFILE")
            key = _dbk({"att": att, "cdj": cdj}, _p.DEVICE_BIND_MAX_CERT_SECS, strict=True, canonical=True,
                       device_apps=_p.android_device_apps_at(int(memserver.latest_block["block_number"]) + 1))
            cls = key.split(":", 1)[0]
            row = _kv.devbind_get(key)
            out = {"ok": True, "key_cls": cls, "permanent_class": cls in _p.DEVICE_BIND_PERMANENT_CLASSES,
                   "bound_to": None, "bound_epoch": -1, "mode": None, "movable_at_epoch": None}
            if row:
                tip = int(memserver.latest_block["block_number"])
                movable = tip // _p.EPOCH_LENGTH
                if cls == "ek" and tip + 1 >= _p.TPM_EK_GUARD_HEIGHT:
                    # A CHIP STAYS WITH ITS LIVE IDENTITY (protocol.py): it moves once that identity's lease ends or it
                    # is evicted. INVARIANT: live_until is the reading _validate_register makes.
                    movable = max(movable, _kv.live_until(row[0], movable))
                if tip + 1 >= _p.DEVICE_SUPERSEDED_GUARD_HEIGHT:
                    # A REPLACED DEVICE KEY BACKS NO SECOND IDENTITY (protocol.py): a key its identity replaced moves once
                    # that identity's lease ends. INVARIANT: live_until is the reading _validate_register makes.
                    acc_h = _kv.get_account(row[0]) or {}
                    dk_h = acc_h.get("devkey")
                    if isinstance(dk_h, str) and dk_h and dk_h != key:
                        movable = max(movable, _kv.live_until(row[0], movable))
                        out["replaced"] = True
                out.update({"bound_to": row[0], "bound_epoch": int(row[1]), "mode": row[2],
                            # instant moves (every block from 1; gen 25's DEVICE_REBIND_INSTANT_HEIGHT is deleted):
                            # movable now, the other identity is evicted in the same block — except a chip, above
                            "movable_at_epoch": movable,
                            "evicts": True})
            return out
        return _resp(await asyncio.to_thread(_work))
    except Exception as e:
        return _resp({"ok": False, "error": str(e)[:200]}, status=400)


# --- TPM ENROLMENT (doc/tpm-attestation-without-a-ca.md) ------------------------------------------------
#
# A chip whose vendor certified it, but whom Microsoft will not issue an AIK certificate, proves itself here
# instead: we seal a secret to its endorsement key bound to its attestation key's Name, and only a TPM holding
# both can give it back. 26.8% of this chain's attestation attempts are machines in exactly that position.
#
# NOTHING IS SIGNED. The reveal is what makes the result checkable by everyone afterwards - MakeCredential's
# blob is deterministic in (seed, name, secret), so any node can replay the challenge from public data. There
# is no CA key here to steal, rotate or guard, which is the entire point of the construction.
#
async def tpm_proof_drop(request):
    """POST {address, id, device, max_block} — the enrolment helper leaves a finished device proof for
    the wallet that owns `address`.

    THE WALLET HAS TO SIGN THE REGISTRATION ITSELF, because a registration is signed by the identity it
    registers; the helper cannot do it and should not be able to. So the helper does the half that
    needs the chip and stops there."""
    if _rate_limited(request, 10, 60):       # a person enrols one chip; ten a minute is generous and bounds the rest
        return _RL()
    try:
        body = await request.json()
        addr = str(body.get("address") or "")
        if not (12 <= len(addr) <= 64 and all(c in "0123456789abcdef" for c in addr)):
            return _resp({"ok": False, "reason": "malformed address"}, status=400)
        dev = body.get("device")
        if not isinstance(dev, dict) or not dev.get("certinfo") or not dev.get("sig"):
            return _resp({"ok": False, "reason": "no device proof"}, status=400)

        # INTO THE ONE STORE THE WALLET POLLS (node_attest; /node_attest_pickup). This endpoint once had its own private
        # dict and its own /tpm_proof_pickup, and nothing in the wallet read either (both deleted 2026-10-10) — so the
        # first proof ever produced on real silicon sat there until its max_block passed, with no button anywhere that
        # could collect it. The wallet
        # has polled /node_attest_pickup for "attest from another device" all along, and this is the same
        # situation by a different road: a machine that holds the hardware cannot sign for the identity it
        # vouches for, so the finished proof waits for that wallet to collect it. One store, one pickup.
        try:
            from ops import node_attest as _na
            _mb = int(body.get("max_block") or 0)
            # in a thread: the arrival check verifies the chip's statement, and the event loop serves everyone else meanwhile
            _mirror = await asyncio.to_thread(_na.drop, addr, _mb, dev, int(memserver.latest_block["block_number"]))
            # A REFUSED MIRROR IS NOT A SUCCESSFUL DROP. drop() REPORTS failure, it does not raise, so the
            # except below never saw it and this endpoint answered {"ok": true} while the wallet-facing
            # store stayed empty — the same silent-success that hid the KeyError, one layer up. Two test
            # drops were reported as landed and stored nowhere before this line existed.
            if not _mirror.get("ok"):
                logger.error(f"tpm_proof_drop: mirror refused for {addr[:12]}: {_mirror.get('reason')}")
                return _resp({"ok": False, "reason": f"proof not accepted: {_mirror.get('reason')}"},
                             status=400)
            # AND FAN IT OUT, because a wallet does not stay on one relay. This called node_attest.drop()
            # in-process, which stores locally and skips the one-hop forward that /node_attest_drop does
            # for exactly this reason — so the proof existed on precisely ONE node. A wallet load-balances
            # across the relay pool and fails over on its own mid-session (observed: get.nadochain.com ->
            # psychz.nadochain.com), so a proof reachable from one relay is a proof most users cannot
            # collect. Same one-hop rule as the wallet path: forwarded drops carry hop=1 and are never
            # forwarded again.
            asyncio.get_event_loop().create_task(_forward_drop(
                {"sender": addr, "max_block": _mb, "device": dev, "hop": 1}))
        except Exception as _e:
            # NEVER FAIL THE DROP over the mirror — but never swallow it silently either. A bare `pass`
            # here hid a KeyError in node_attest.drop that left the wallet-facing store empty while this
            # endpoint reported success, and the only way anyone found out was a person looking for a
            # button that was never going to appear.
            logger.error(f"tpm_proof_drop: mirror into node_attest failed: {type(_e).__name__}: {_e}")
            return _resp({"ok": False, "reason": "proof not stored"}, status=500)
        return _resp({"ok": True})
    except Exception as e:
        return _resp({"ok": False, "reason": str(e)[:200]}, status=400)


async def download_enrol(request):
    """GET /download_enrol?address=<addr>&os=win|linux — links already out for the old TPM enrolment helper.

    ONE APP (#228, operator 2026-12-13: "we should not have two apps"): the tray app proves the PC's chip itself
    (nado_renew::attest::enrol), so this endpoint serves THAT app, never the retired standalone helper. It used to
    bake the address into the helper's filename; the tray takes the address from the clipboard or asks for it, so
    the address here is checked and otherwise unused (it was never a credential: the wallet still signs)."""
    addr = str(request.query.get("address", "")).strip()
    if addr and not (12 <= len(addr) <= 64 and all(c in "0123456789abcdef" for c in addr)):
        return _resp({"error": "malformed address"}, status=400)
    want = "linux" if str(request.query.get("os", "win")).lower().startswith("lin") else "win"
    # the one app, by its published names (doc/apps.md); the retired helper binary is never served from here
    name = "nado-tray.exe" if want == "win" else "nado-tray-linux"
    path = os.path.join(_STATIC_DIR, name)
    if not os.path.isfile(path):
        return _resp({"error": "the NADO app is not published on this node"}, status=404)
    return web.FileResponse(path, headers={
        "Content-Disposition": f'attachment; filename="{name}"',
        "Cache-Control": "no-cache",
    })


# REFUSED ENDORSEMENT CHAINS ARE KEPT, because the chain is the only way to learn which vendor root we are
# missing. A refusal used to end at a 400: the owner saw "endorsement certificate rejected" and the one
# artefact that could have fixed it — the chain itself, which the relay was already holding — was dropped on
# the floor. Pinning a vendor needs the real certificates (the issuer names say who to ask, and the top of
# the chain is the root to go and verify), so they are written down here and pinned later, deliberately,
# after the usual checks. A new Intel laptop was refused tonight for a root Intel publishes openly.
#
# NOT CONSENSUS, purely operational: a directory of files this node writes for its operator. It grants
# nothing, and nothing reads it back into validation — pinning a root stays a gated protocol commit.
_REFUSED_EK_MAX = 200
_REFUSED_EK_MAX_BYTES = 64_000
# ONLY A REFUSAL A PINNING DECISION COULD FIX, AND A FEW PER CALLER (2026-12-18 audit). The store kept whatever anyone
# posted, first come and never evicted, so 200 junk chains filled it for good and /refused_ek then served the junk's
# "CA certificates" to the root-pinning workflow. A sample is kept only when its leaf is marked an endorsement
# certificate (the tcg-kp-EKCertificate OID, 2.23.133.8.1) and the refusal came from the chain walk ("x5c[i] ...":
# an unpinned root, a missing intermediate, a link out of order) rather than from bytes that do not parse. NOT a
# top-of-chain-only rule: two of the six real samples on the relay (2026-12-17) fail at x5c[0] of a 2- and 3-long
# chain, and every one of the six carries the OID. Per caller network, at most _REFUSED_EK_PER_IP kept at once (counted on disk too, below). What /refused_ek serves stays the caller's bytes and is labelled so (ops/refused_ek.NOTE).
# INVARIANT: tests/test_the_refused_ek_store_keeps_only_endorsement_refusals_a_few_per_caller.py
_REFUSED_EK_PER_IP = 4
_refused_ek_by_ip = {}
# THE CAP SURVIVES A RESTART, AND A FULL STORE RECOVERS (audit 2026-12-18, second pass). The per-network count lived only
# in _refused_ek_by_ip, which every push empties, and a full directory never gave way: 50 rented /24s at 4 forged
# samples each filled all 200 slots for good, after which no real refusal was ever written. Each sample now records a
# hash of its caller's network (never served: ops/refused_ek.summary builds its rows field by field), the per-network
# count is the larger of memory and disk, and once the directory is full a sample older than _REFUSED_EK_TTL gives way
# to the new one, oldest first — a flood holds the store for at most that long, and must be paid for again to keep it.
# INVARIANT: tests/test_the_refused_ek_store_keeps_only_endorsement_refusals_a_few_per_caller.py (checks 5a-5c)
_REFUSED_EK_TTL = 30 * 86400


def _refused_ek_tag(who):
    import hashlib as _h
    return _h.blake2b(str(who).encode(), digest_size=8, person=b"nado-refused-ek").hexdigest()


def _refused_ek_disk(base):
    """[(at, dir, caller tag)] of every kept sample, oldest first. A sample without a readable verdict is dated 0."""
    rows = []
    for n in os.listdir(base):
        d = os.path.join(base, n)
        if not os.path.isdir(d):
            continue
        try:
            with open(os.path.join(d, "verdict.json")) as f:
                v = json.load(f)
            rows.append((int(v.get("at") or 0), d, v.get("caller")))
        except Exception:
            rows.append((0, d, None))
    rows.sort(key=lambda r: r[0])
    return rows
_REFUSED_EK_SUMMARY_TTL = 60
_refused_ek_summary_cache = {}


def _refused_ek_caller(ip):
    """The unit the per-caller cap counts: an IPv4 /24 or an IPv6 /48, not one address (2026-12-18 audit: 50 addresses
    filled the 200 slots for good, and a block of addresses is one rented server). INVARIANT: the cap is per network."""
    import ipaddress
    try:
        a = ipaddress.ip_address(str(ip))
        return str(ipaddress.ip_network(f"{a}/{24 if a.version == 4 else 48}", strict=False))
    except ValueError:
        return str(ip)


_EK_EKU_OID_DER = bytes.fromhex("06056781050801")


def _refusal_worth_keeping(chain, verdict):
    import re as _re
    return (bool(_re.fullmatch(r"x5c\[\d+\] .*", str(verdict.get("reason") or "")))
            and _EK_EKU_OID_DER in bytes(chain[0]))


_refused_ek_lock = _threading.Lock()


def _keep_refused_ek(chain, verdict, who=None):
    """Write a refused endorsement chain to $HOME/nado/refused_ek/<leaf sha256>/ for later inspection."""
    # ONE WRITER AT A TIME (2026-12-19): this runs in worker threads now, and the per-caller and total caps are a
    # count-then-write that two concurrent refusals would both pass. INVARIANT: the whole keep runs under the lock.
    with _refused_ek_lock:
        return _keep_refused_ek_locked(chain, verdict, who)


def _keep_refused_ek_locked(chain, verdict, who=None):
    try:
        import hashlib as _h
        from ops.data_ops import get_home as _home
        if not chain or not _refusal_worth_keeping(chain, verdict):
            return
        base = os.path.join(_home(), "refused_ek")
        os.makedirs(base, exist_ok=True)
        try:
            disk = _refused_ek_disk(base)
        except OSError:
            return
        tag = None
        if who is not None:
            who = _refused_ek_caller(who)
            tag = _refused_ek_tag(who)
            on_disk = sum(1 for r in disk if r[2] == tag)          # INVARIANT: the cap survives a restart (above)
            if max(_refused_ek_by_ip.get(who, 0), on_disk) >= _REFUSED_EK_PER_IP:
                return
            if len(_refused_ek_by_ip) >= 4 * _REFUSED_EK_MAX:      # memory stays bounded; the disk count still holds
                _refused_ek_by_ip.clear()
            _refused_ek_by_ip[who] = max(_refused_ek_by_ip.get(who, 0), on_disk) + 1
        # BOUNDED: anyone can post a chain, so this must not become an unbounded write primitive. A full directory
        # keeps its samples for _REFUSED_EK_TTL — the earliest refusals are the ones worth keeping, and a flood must
        # not push them out — and only a sample older than that gives way (above: a flood must not hold it for good).
        if len(disk) >= _REFUSED_EK_MAX:
            at, old, _ = disk[0]
            if time.time() - at < _REFUSED_EK_TTL:
                return
            import shutil as _sh
            _sh.rmtree(old, ignore_errors=True)
        leaf = _h.sha256(chain[0]).hexdigest()
        d = os.path.join(base, leaf)
        if os.path.isdir(d):
            return                                    # same chip again: keep the first copy, write nothing
        os.makedirs(d, exist_ok=True)
        # BOUNDED IN BYTES TOO (2026-12-17 audit): the directory count alone let each of the _REFUSED_EK_MAX samples
        # carry a whole request body. A real endorsement chain is a few KB; a sample larger than
        # _REFUSED_EK_MAX_BYTES keeps its verdict and hashes, never its bodies.
        size = sum(len(bytes(c)) for c in chain)
        if size <= _REFUSED_EK_MAX_BYTES and len(chain) <= 16:
            for i, der in enumerate(chain):
                with open(os.path.join(d, f"{i}.der"), "wb") as f:
                    f.write(bytes(der))
        meta = {"reason": verdict.get("reason"), "root_reached": verdict.get("root_sha256") or "",
                "chain_len": len(chain), "sha256": [_h.sha256(bytes(c)).hexdigest() for c in chain[:64]],
                "bytes": size, "at": int(time.time()), "caller": tag}
        with open(os.path.join(d, "verdict.json"), "w") as f:
            json.dump(meta, f, indent=1, sort_keys=True)
        logger.warning(f"kept the refused endorsement chain at {d} — inspect it with "
                       f"`openssl x509 -inform DER -in {d}/0.der -noout -issuer`")
    except Exception as e:
        logger.error(f"could not keep a refused endorsement chain: {type(e).__name__}: {e}")


# COMPLETING A CHAIN THE CALLER COULD NOT. A machine hands over what its platform holds, which is often a
# leaf and little else: the endorsement certificate's issuers live on the vendor's PKI and are reachable
# only by following the authority-information-access extension of each certificate in turn. A client
# behind a filtered network, or one that simply does not speak the scheme the vendor chose, then presents
# an incomplete path and is refused for something that has nothing to do with its hardware.
#
# The relay has the network the client may lack, and the URLs are printed inside the certificates, so it
# finishes the walk and hands the completed chain back. The client puts THAT into its transaction, so
# consensus still verifies a complete chain entirely offline — this adds no network read to validation,
# which would be a determinism break (see CLAUDE.md). It also cannot widen what is accepted: the
# completed chain must still reach a PINNED root, and fetching an unknown root does not pin it.
_AIA_MAX_FETCH = 12
_AIA_MAX_URLS = 8
_AIA_MAX_BYTES = 64_000
_AIA_TIMEOUT = 6
# A WALL-CLOCK DEADLINE, NOT ONLY A SOCKET TIMEOUT (2026-12-17 audit). _AIA_TIMEOUT bounds each recv, so a host that
# drips one byte every few seconds kept a fetch alive for 64,000 recvs — days — and two such calls held both workers
# of _AIA_POOL, starving every honest chain that needs completing. A fetch ends at _AIA_FETCH_SECS and a walk at
# _AIA_WALK_SECS, whatever the far end does; worst case one recv past either, so a walk holds a worker for at most
# _AIA_WALK_SECS + _AIA_TIMEOUT. INVARIANT: _fetch_der reads in pieces and checks its deadline between them.
_AIA_FETCH_SECS = 10
_AIA_WALK_SECS = 30
# THE WALK HAS A POOL OF ITS OWN. One walk can hold a thread for up to _AIA_WALK_SECS + _AIA_TIMEOUT, and the URLs
# are the caller's: on the shared default executor, an unauthenticated caller pointing them at a slow host took the
# threads every other to_thread handler (the dumps, the probes) waits on. Two workers, at most _AIA_MAX_INFLIGHT walks
# admitted; a walk not admitted is simply not attempted and the chain is judged as sent. INVARIANT: _complete_ek_chain
# never runs on the default executor.
_AIA_POOL = concurrent.futures.ThreadPoolExecutor(max_workers=2, thread_name_prefix="aia")
_AIA_MAX_INFLIGHT = 4
_aia_inflight = 0
# ONE WALK PER CALLER NETWORK, AND ONLY TO A VENDOR'S OWN PKI (2026-12-19 review). The walk's URLs come from a
# certificate the caller made up, so any public host:port was fetched: a host answering one byte every 5 s held a
# walk for its full 36 s, and ~7 junk posts a minute from ONE address kept all four slots busy, so every honest chain
# that needed completing (the Intel PTT case this walk exists for) was refused; and each post also made this node send
# twelve GETs to any third party. Now a fetch goes only to port 80 of a host under a TPM vendor's own domain (the
# vendors behind the pinned roots, protocol.DEVICE_ATTEST_EK_ROOTS*), and one caller /24 (/48) has at most one walk in
# flight. This is the pre-flight only: consensus verifies the chain the transaction carries and fetches nothing.
# INVARIANT: _fetch_der refuses a host outside _AIA_HOSTS; tpm_enrol_id holds _aia_callers around the walk.
_AIA_HOSTS = ("intel.com", "amd.com", "infineon.com", "st.com", "nuvoton.com", "globalsign.com", "microsoft.com")
_aia_callers = set()


def _aia_host_ok(url: str) -> bool:
    """A vendor PKI address: http (https is fetched as http), port 80, a host that IS or ends in "." + a vendor domain."""
    from urllib.parse import urlsplit
    try:
        u = urlsplit(url)
        if u.scheme not in ("http", "https") or u.username or u.password or u.port not in (None, 80):
            return False
    except ValueError:
        return False
    h = (u.hostname or "").rstrip(".").lower()
    return any(h == d or h.endswith("." + d) for d in _AIA_HOSTS)


def _split_der_certs(buf: bytes, limit=None):
    """Split concatenated DER certificates. One "certificate" a caller hands over is frequently several.

    THIS IS THE WHOLE OF A BUG THAT LOOKED LIKE MISSING HARDWARE. Intel's ODCA stores the ROM, Kernel and
    PTT intermediates in the TPM's EK certificate chain NV range CONCATENATED, with nothing between them.
    Every layer treated the blob as one certificate: the verifier saw a leaf and an object whose subject
    was the first of the three, decided the second was not the leaf's issuer, and refused a genuine
    Intel-signed chip whose actual issuer was inside the same blob. Eighteen guesses at vendor URLs went
    looking for a certificate the machine had already sent us.

    Splitting here rather than only in the client fixes it for callers we will never update. Each
    certificate is SEQUENCE with a long-form length, so the length says where the next one starts; the
    walk stops at anything that does not parse rather than guessing."""
    out, o = [], 0
    while o + 4 <= len(buf):
        if buf[o] != 0x30 or not (buf[o + 1] & 0x80):
            break
        n = buf[o + 1] & 0x7F
        if n == 0 or n > 4 or o + 2 + n > len(buf):
            break
        ln = int.from_bytes(buf[o + 2:o + 2 + n], "big")
        end = o + 2 + n + ln
        if ln == 0 or end > len(buf):
            break
        out.append(buf[o:end])
        if limit is not None and len(out) > limit:
            break                     # the caller refuses past its limit: splitting 2 MiB of slivers is time on the loop
        o = end
    return out or [buf]


def _tbs_name(der: bytes, which: int) -> bytes:
    """The raw DER of a certificate's issuer (which=0) or subject (which=1) Name, by walking the
    structure rather than decoding it. Compared as BYTES so no string normalisation can make two
    different names look equal."""
    def hdr(b, o):
        if o + 1 >= len(b):
            return None
        f = b[o + 1]
        if f < 0x80:
            return (o + 2, f)
        n = f & 0x7F
        if n == 0 or n > 4 or o + 2 + n > len(b):
            return None
        return (o + 2 + n, int.from_bytes(b[o + 2:o + 2 + n], "big"))
    h = hdr(der, 0)
    if not h:
        return b""
    h2 = hdr(der, h[0])
    if not h2:
        return b""
    o, seen = h2[0], 0
    if o < len(der) and der[o] == 0xA0:                       # optional explicit version
        v = hdr(der, o)
        if not v:
            return b""
        o = v[0] + v[1]
    while o < len(der):
        v = hdr(der, o)
        if not v:
            return b""
        end = v[0] + v[1]
        if end > len(der):
            return b""
        if der[o] == 0x30:
            seen += 1
            if (which == 0 and seen == 2) or (which == 1 and seen == 4):
                return der[o:end]
        o = end
    return b""


def _order_chain(certs):
    """Order a bag of certificates into a path: leaf first, then whatever issued the one before it.

    A SET IS NOT A PATH. Splitting a concatenated blob yields the right certificates in whatever order the
    platform stored them — Intel's NV range holds ROM, then Kernel, then the PTT certificate that actually
    issued the leaf — so verification still fails on "x5c[0] does not verify against its issuer" unless
    they are put in order. The leaf is the certificate that issued nothing else in the bag, which needs no
    name parsing and no assumption about storage order. Anything that cannot be placed is appended rather
    than dropped: a certificate we cannot position is not evidence of a bad chip."""
    certs = [bytes(c) for c in certs]
    if len(certs) < 2:
        return certs
    subj = [_tbs_name(c, 1) for c in certs]
    issu = [_tbs_name(c, 0) for c in certs]
    leaf = next((i for i in range(len(certs))
                 if subj[i] and not any(j != i and issu[j] == subj[i] for j in range(len(certs)))), 0)
    used, out, cur = [False] * len(certs), [], leaf
    while True:
        used[cur] = True
        out.append(certs[cur])
        if not issu[cur] or issu[cur] == subj[cur]:
            break
        nxt = next((j for j in range(len(certs)) if not used[j] and subj[j] and subj[j] == issu[cur]), None)
        if nxt is None:
            break
        cur = nxt
    out.extend(c for i, c in enumerate(certs) if not used[i])
    return out


def _aia_urls(der: bytes):
    """Every http/https URL a certificate points at, read by the DER length rather than by scanning to a
    delimiter — the bytes after a URL are frequently printable, and a scan appends them and 404s."""
    out, i = [], 0
    for scheme in (b"https://", b"http://"):
        i = 0
        while True:
            j = der.find(scheme, i)
            if j < 0:
                break
            i = j + 1
            url = None
            if j >= 2 and der[j - 2] == 0x86:                      # GeneralName uniformResourceIdentifier
                ln = der[j - 1]
                if len(scheme) <= ln <= len(der) - j:
                    try:
                        url = der[j:j + ln].decode("ascii")
                    except Exception:
                        url = None
            if url is None:
                k = j
                while k < len(der) and 0x21 <= der[k] <= 0x7E and der[k] not in b',()<>"':
                    k += 1
                # LINEAR, NOT QUADRATIC (2026-12-19 review): resume AFTER the scanned run. Resuming at j + 1 rescanned
                # the same run once per "http://" inside it, so an 8 KB certificate of repeated "http://" held the GIL
                # for half a second. INVARIANT: every byte is scanned at most once per scheme, and at most
                # _AIA_MAX_URLS are returned (a caller's certificate decides how many there are).
                i = max(i, k)
                try:
                    url = der[j:k].decode("ascii").rstrip(".,;")
                except Exception:
                    url = None
            if url and url not in out:
                out.append(url)
                if len(out) >= _AIA_MAX_URLS:
                    return out
    return out


def _fetch_der(url: str, deadline: float = None):
    """One certificate over plain HTTP. TLS buys nothing here: the object is verified by signature to a
    pinned root, so a substituted response fails exactly as a corrupt one does, and the certificate is
    public by construction. Refuses anything that is not a plausible DER certificate. Gives up at
    `deadline` (time.monotonic) or _AIA_FETCH_SECS from now, whichever is first."""
    end = time.monotonic() + _AIA_FETCH_SECS
    if deadline is not None:
        end = min(end, deadline)
    try:
        if url.startswith("https://"):
            url = "http://" + url[len("https://"):]
        if not url.startswith("http://"):
            return None
        if not _aia_host_ok(url):                       # vendor PKI only (see _AIA_HOSTS)
            return None
        # A CRL IS ALSO A DER SEQUENCE. Certificates and revocation lists sit in the same extension and
        # begin with the same two bytes, so "looks like DER" accepts a CRL and splices it into the chain
        # as though it were the issuer — which then fails to verify and hides the fact that the real
        # issuer was fetched successfully alongside it. Skip the obvious ones by path, and confirm what
        # comes back actually parses as a certificate before using it.
        low = url.lower()
        if low.endswith(".crl") or "/crls/" in low:
            return None
        # SSRF GUARD: this URL comes from a caller-supplied certificate, so it must never be a way to make
        # this node probe its own network. Only public hosts, and only what parses as a certificate.
        # CHECKED ON EVERY HOP, AT CONNECT TIME (bandit B310 triage, 2026-09-30). The guard used to resolve the
        # host once here and then call urlopen, which (a) FOLLOWED REDIRECTS unchecked — a public AIA host
        # answering `302 http://127.0.0.1:9173/terminate` made this node GET its own loopback-authorized
        # /terminate, because a loopback socket with a loopback Host header is what _is_local_request trusts —
        # and (b) resolved the name a second time to connect (DNS rebinding). public_only_opener() dials only the
        # address it checked, on the first hop and on every redirect. Never go back to a pre-flight check
        # followed by a bare urlopen here (tests/test_outbound_never_follows_redirect_to_loopback.py).
        from ops.outbound_guard import public_only_opener
        if time.monotonic() >= end:
            return None
        with public_only_opener().open(url, timeout=_AIA_TIMEOUT) as r:
            # INVARIANT: never one r.read(n) here — it loops recv until n bytes, so a drip outlives every deadline
            b = b""
            while len(b) <= _AIA_MAX_BYTES:
                if time.monotonic() >= end:
                    return None
                piece = r.read1(_AIA_MAX_BYTES + 1 - len(b))
                if not piece:
                    break
                b += piece
        if 256 < len(b) <= _AIA_MAX_BYTES and b[0] == 0x30 and b[1] == 0x82 and _tbs_name(b, 1):
            return b
    except Exception:
        faults.note(expected=(OSError, http.client.HTTPException))      # the vendor's server is away
        return None
    return None


def _path_to_root(chain, root_hex):
    """`chain` cut just after the pinned root the kernel reached, when that root is IN the chain.

    A VERIFIED CHAIN STILL CARRIES WHAT THE WALK NEVER USED. The kernel stops at the first certificate whose sha256 is
    a pinned root, so anything after it (an unplaced store entry, a second AIA answer) verified nothing, and the client
    puts this chain on chain where consensus caps it at 8 certificates (transaction_ops, "ek chain"): a chip that
    handed over more than it needed (the helper reads the whole TCG chain range, 2026-12-17) would pass this
    pre-flight and then have its enrolment refused. Cutting at the root is exact, because a successful walk
    either ends there or ends at a last certificate a root signed, which leaves nothing to cut."""
    import hashlib as _hashlib
    if not root_hex:
        return chain
    for i, c in enumerate(chain):
        if _hashlib.sha256(bytes(c)).hexdigest() == root_hex:
            return chain[:i + 1]
    return chain


def _complete_ek_chain(chain):
    """`chain` plus every issuer reachable from it. Breadth-first over everything already fetched, because
    a certificate may publish several locations and the one that closes to a pinned root may not be the
    first that answers. Bounded in both directions: a certificate that points at itself walks forever."""
    out = [bytes(c) for c in chain]
    seen = {bytes(c) for c in out}
    frontier, fetched = list(out), 0
    # INVARIANT: the whole walk shares one deadline (see _AIA_WALK_SECS); twelve fetches each just under the
    # per-fetch limit would otherwise hold the worker for two minutes
    deadline = time.monotonic() + _AIA_WALK_SECS
    for _depth in range(6):
        nxt = []
        for cert in frontier:
            # nothing left to spend: do not even parse the rest (a refused bag is the caller's 16 certificates)
            if fetched >= _AIA_MAX_FETCH or time.monotonic() >= deadline:
                break
            for url in _aia_urls(cert):
                if fetched >= _AIA_MAX_FETCH or time.monotonic() >= deadline:
                    break
                fetched += 1
                der = _fetch_der(url, deadline)
                if der and der not in seen:
                    seen.add(der)
                    out.append(der)
                    nxt.append(der)
        if not nxt or fetched >= _AIA_MAX_FETCH:
            break
        frontier = nxt
    return out, fetched


# THE VENDORS' INTERMEDIATES LIVE IN THE REPO (2026-12-19, operator: "we cannot rely on some stupid website").
# protocol_roots/ek_intermediates/ holds every vendor CA certificate the kernel verified to a pinned root, so a chain
# the machine could not complete is finished HERE, offline, before the AIA walk is even considered; the walk is only
# the fallback for an issuer the store does not hold. The store grants nothing: whatever it adds must still verify to
# a pinned root, and consensus verifies the chain the transaction carries. INVARIANT: tpm_enrol_id tries
# _complete_from_store before _complete_ek_chain; the store is read once and indexed by raw subject Name bytes
# (tests/test_an_endorsement_chain_completes_from_the_repos_intermediate_store_without_the_network.py).
_EK_STORE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "protocol_roots", "ek_intermediates")
_EK_STORE_MAX_TRIES = 24
_ek_store_index = None


def _ek_store():
    """{raw subject Name: [DER, ...]} of the repo's intermediate store, read once."""
    global _ek_store_index
    if _ek_store_index is None:
        import base64 as _b64
        idx = {}
        try:
            names = sorted(os.listdir(_EK_STORE_DIR))
        except OSError:
            names = []
        for name in names:
            if not name.endswith(".pem"):
                continue
            try:
                with open(os.path.join(_EK_STORE_DIR, name)) as f:
                    lines = f.read().splitlines()
                a = lines.index("-----BEGIN CERTIFICATE-----")
                b = lines.index("-----END CERTIFICATE-----")
                der = _b64.b64decode("".join(lines[a + 1:b]))
            except (OSError, ValueError):
                continue
            s = _tbs_name(der, 1)
            if s:
                idx.setdefault(s, []).append(der)
        _ek_store_index = idx
    return _ek_store_index


# A LONE CA CERTIFICATE "VERIFIES" WHEN THE KERNEL ACCEPTS ITS CHAIN AND REFUSES IT ONLY AS A LEAF: these are the
# kernel's leaf checks (native/attest/src/ek.rs), which run after the chain has verified to a pinned root.
_EK_LEAF_ONLY = ("not marked tcg-kp-EKCertificate", "must not be a CA", "encipherment-only", "no key usage")


def _ca_reaches_pinned_root(der):
    """True when CA certificate `der` chains to a pinned vendor root, alone or through the repo's intermediates. Labels
    /refused_ek's served CAs (ops/refused_ek.label_pinned); grants nothing."""
    from ops import attest_native as _an
    now = int(time.time())

    def as_ca(c):
        v = _an.verify_ek(c, now)
        if v.get("ok") or any(x in str(v.get("reason") or "") for x in _EK_LEAF_ONLY):
            return {"ok": True}
        return v
    if as_ca([der]).get("ok"):
        return True
    cand, _v = _complete_from_store([der], as_ca)
    return cand is not None


def _complete_from_store(chain, verify):
    """(chain completed from the store, its verdict), or (None, None). Every prefix of the caller's ordered chain is
    extended upward by issuer Name, depth-first (a vendor may reissue a CA under the same name with a new key, so a
    name can match several certificates), and the first path `verify` accepts wins. Bounded by _EK_STORE_MAX_TRIES."""
    store = _ek_store()
    if not store or not chain:
        return None, None
    tries = 0
    for k in range(len(chain), 0, -1):
        stack = [list(chain[:k])]
        while stack:
            path = stack.pop()
            top = path[-1]
            issuer = _tbs_name(top, 0)
            if not issuer or issuer == _tbs_name(top, 1):
                continue
            for der in reversed(store.get(issuer, ())):
                if der in path or len(path) >= 8:
                    continue
                cand = path + [der]
                tries += 1
                v = verify(cand)
                if v.get("ok"):
                    return cand, v
                if tries >= _EK_STORE_MAX_TRIES:
                    return None, None
                stack.append(cand)
    return None, None


# A REAL ENDORSEMENT CHAIN IS A HANDFUL OF CERTIFICATES OF A FEW KB: Intel's PTT path is leaf, PTT, Kernel, ROM, root.
# /tpm_enrol_id is unauthenticated and ordering a bag is quadratic in its size, so a 2 MiB body of ~58,000 minimal
# chained "certificates" held the event loop for minutes per call (2026-12-18 audit). Refused by count and size here,
# before any ordering or parsing.
# INVARIANT: every bag a stranger sends passes through _ek_bag before _order_chain or verify_ek sees it, and both of
# those run off the event loop (tests/test_an_endorsement_chain_bag_is_bounded_before_it_is_ordered.py).
_EK_MAX_CERTS = 16
_EK_MAX_CERT_BYTES = 8192


def _ek_bag(ek_hex):
    """The caller's hex certificates -> (deduplicated certificates, None) or (None, why it is refused)."""
    ek_hex = list(ek_hex or [])
    if len(ek_hex) > _EK_MAX_CERTS:
        return None, f"more than {_EK_MAX_CERTS} certificates"
    # SPLIT EVERY ELEMENT: a caller may hand over one "certificate" that is several concatenated.
    chain = []
    # A bag may also carry revocation lists, dropped below, so the split stops at a generous multiple of the cap.
    for x in ek_hex:
        chain.extend(_split_der_certs(bytes.fromhex(x), 4 * _EK_MAX_CERTS))
        if len(chain) > 4 * _EK_MAX_CERTS:
            return None, f"more than {_EK_MAX_CERTS} certificates"
    # DROP WHAT IS NOT A CERTIFICATE. A caller hands over what its platform gave it, and platforms
    # store revocation lists beside certificates — both are DER SEQUENCEs, so one arriving in the
    # bag would otherwise reach the parser and fail the whole chain for a machine that supplied
    # everything correctly. Judged by structure (a certificate has a subject Name where a CRL does
    # not), never by where it came from.
    chain = [c for c in chain if _tbs_name(c, 1)]
    # Bounded AFTER the revocation lists are dropped, which may be large and are not part of the chain; the split and
    # the filter are linear in the 2 MiB body, the ordering after this is not.
    if len(chain) > _EK_MAX_CERTS or any(len(c) > _EK_MAX_CERT_BYTES for c in chain):
        return None, f"an endorsement chain is at most {_EK_MAX_CERTS} certificates of {_EK_MAX_CERT_BYTES} bytes"
    # DEDUPLICATE. A store can hand back the same certificate twice, and a duplicate is not harmless:
    # the path walk can step into the copy instead of the issuer, and the leaf test ("issued nothing
    # else here") is confused by a second copy of the leaf. Order-preserving so the result stays a
    # pure function of the input.
    _seen, _uniq = set(), []
    for c in chain:
        if c not in _seen:
            _seen.add(c)
            _uniq.append(c)
    return _uniq, None


async def tpm_enrol_id(request):
    """POST {"ek": [<hex DER>...], "pub": <hex>} -> {"id": <32 hex>}.

    The enrolment id is DERIVED from public content, so the client could compute it itself — it asks
    instead so there is ONE implementation of that derivation rather than two that must be kept in
    step. This verifies nothing and grants nothing: it is a hash of values the caller already holds.
    """
    global _aia_inflight
    # unauthenticated, and each call may start an AIA walk: an enrolment asks once, so 10 a minute is room to spare
    if _rate_limited(request, 10):
        return _RL()
    from ops import tpm_enrol as _te
    from protocol import CHAIN_ID as _cid
    from ops import attest_native as _an
    try:
        body = await request.json()
        _bag, _why = _ek_bag(body.get("ek"))
        if _bag is None:
            return _resp({"error": f"endorsement chain refused: {_why}"}, status=400)
        chain = await asyncio.to_thread(_order_chain, _bag)
        pub = bytes.fromhex(str(body.get("pub") or ""))
        if not chain or not pub:
            return _resp({"error": "need ek chain and pub"}, status=400)
        now = int((memserver.latest_block or {}).get("block_timestamp") or time.time())
        ek = await asyncio.to_thread(_an.verify_ek, chain, now)
        _who = _refused_ek_caller(_ip(request))
        if not ek.get("ok"):
            # FROM THE REPO FIRST (see _EK_STORE_DIR): no network, no vendor website
            _sc, _sv = await asyncio.to_thread(_complete_from_store, chain, lambda c: _an.verify_ek(c, now))
            if _sc:
                logger.info("completed a partial endorsement chain from %d to %d certificate(s) "
                            "from the repo's intermediate store" % (len(chain), len(_sc)))
                chain, ek = _sc, _sv
        if not ek.get("ok") and _aia_inflight < _AIA_MAX_INFLIGHT and _who not in _aia_callers:
            # BEFORE REFUSING, FINISH THE WALK THE CLIENT COULD NOT. The URLs are inside the certificates
            # the caller already sent; an Intel laptop was refused for nothing but a missing intermediate
            # its own platform does not store and its client could not fetch.
            # one walk per caller network at a time (see _AIA_HOSTS)
            _aia_inflight += 1
            _aia_callers.add(_who)
            try:
                completed, n = await asyncio.get_running_loop().run_in_executor(_AIA_POOL, _complete_ek_chain, chain)
            finally:
                _aia_inflight -= 1
                _aia_callers.discard(_who)
            completed = await asyncio.to_thread(_order_chain, completed)
            if n and len(completed) > len(chain):
                ek2 = await asyncio.to_thread(_an.verify_ek, completed, now)
                if ek2.get("ok"):
                    logger.info("completed a partial endorsement chain from %d to %d certificate(s) "
                                "by following AIA" % (len(chain), len(completed)))
                    chain, ek = completed, ek2
        if not ek.get("ok"):
            # LOG THE REFUSAL WITH ENOUGH TO DIAGNOSE IT WITHOUT THE OWNER'S CONSOLE. This returned a 400
            # and recorded nothing, so the only trace of a refused machine was a line on a screen in
            # someone else's house — "relay returned 400", with the reason in a part of the message that
            # did not get quoted. The root REACHED is the diagnostic that matters: a chip whose chain
            # completes to an unpinned vendor is a pinning decision, while one that fails to complete is
            # a broken or truncated AIA walk, and those need opposite fixes.
            logger.warning(
                "tpm_enrol_id refused an endorsement chain: reason=%s root_reached=%s chain_len=%d "
                "leaf_bytes=%d" % (ek.get("reason"), ek.get("root_sha256") or "(none)", len(chain),
                                   len(chain[0]) if chain else 0))
            # OFF THE EVENT LOOP (2026-12-19 review): keeping a sample lists, prunes and writes directories.
            # INVARIANT: _keep_refused_ek never runs on the event loop.
            await asyncio.to_thread(_keep_refused_ek, chain, ek, _ip(request))
            return _resp({"error": f"endorsement certificate rejected: {ek.get('reason')}",
                          "root_reached": ek.get("root_sha256") or ""}, status=400)
        identity = ek.get("identity") or ek.get("ek_identity")
        if not identity:
            return _resp({"error": "the kernel accepted the chain but reported no endorsement identity",
                          "verdict_fields": sorted(ek)}, status=500)
        # HAND BACK THE CHAIN WE VERIFIED, not just the id. If we completed it above, the caller's own
        # copy is still short and the enrolment transaction it builds from that copy would be refused by
        # consensus for exactly the reason we just fixed. Returning the verified chain lets the client put
        # the complete one on chain, which keeps validation a purely offline check of a self-contained
        # proof. A client that already had a complete chain gets back what it sent.
        chain = _path_to_root(chain, ek.get("root_sha256"))
        # THE OPENER IS IN THE ID FROM TPM_ENROL_OPENER_HEIGHT (protocol.py "A COPIED ENROLMENT IS ITS COPIER'S OWN"), so
        # the caller names the identity that will sign its tpm_enrol ("opener"). "id" is the form the next block derives
        # and "alt_id" the other one — an enrolment published just below the height lands under the old form, and an app
        # reads its record under whichever holds one it opened. An app that sends no opener is from before the rule: it
        # still gets the old form while a record of its own sits there (so it can finish), and otherwise is told to update,
        # because the id it would wait on is not the one its enrolment would open under.
        _opener = str(body.get("opener") or "")
        _h_next = int((memserver.latest_block or {}).get("block_number") or 0) + 1
        _legacy = _te.enrol_id(_cid, str(identity), _te.aik_name_hex(pub))
        if _opener:
            from ops.address_ops import validate_address as _va
            if not _va(_opener, allow_reserved=False):
                return _resp({"error": "opener is not an address"}, status=400)
            _eid = _te.enrol_id_for(_cid, str(identity), _te.aik_name_hex(pub), _opener, _h_next)
        else:
            _eid = _legacy
            from protocol import tpm_enrol_opener_live as _ol
            from ops import kv_ops as _kv
            if _ol(_h_next) and not _kv.tpm_enrol_get(_legacy):
                return _resp({"error": "this NADO app is older than the chain's enrolment rule — download the current "
                                       "one from https://get.nadochain.com and run it again"}, status=400)
        # MEASUREMENT: an app from 2026-12-18 also sends the chip's high-range RSA-2048 EK certificate ("ek_h1", null when
        # none). It never enters the enrolment; only a per-chip count of its verdict is kept (ops/ek_h1_seen). Never let the measurement fail an enrolment. INVARIANT: tests/test_a_second_endorsement_key_is_counted_never_enrolled.py
        if "ek_h1" in body:
            try:
                from ops import ek_h1_seen as _h1
                from ops.data_ops import get_home as _home
                await asyncio.to_thread(_h1.note, _home(), identity, ek.get("manufacturer"), body.get("ek_h1"),
                                        chain, lambda c: _an.verify_ek(c, now),
                                        _eid, _ek_h1_proven)
            except Exception as e:
                logger.warning(f"ek_h1 measurement skipped: {type(e).__name__}: {e}")
        return _resp({"id": _eid, "alt_id": _legacy if _legacy != _eid else None,
                      "ek": identity, "manufacturer": ek.get("manufacturer"),
                      "chain": [bytes(c).hex() for c in chain]})
    except KeyError as e:
        # A BARE KeyError REPR IS A FOUR-CHARACTER ERROR MESSAGE. str(KeyError('identity')) is
        # "'identity'", which tells a caller nothing about which payload was missing it, and cost a
        # round trip with a remote tester to identify. Name the field and say where it was expected.
        return _resp({"error": f"missing field {e} in the request payload"}, status=400)
    except Exception as e:
        return _resp({"error": f"{type(e).__name__}: {str(e)[:200]}"}, status=400)


def _ek_h1_proven(eid):
    """True when enrolment `eid` is proven on chain: a measurement counts only then, and a proven one is promoted
    before any eviction (ops/ek_h1_seen docstring). Shared by the measuring and the summarising endpoint."""
    from ops import kv_ops as _kv
    return isinstance(eid, str) and len(eid) == 32 and ((_kv.tpm_enrol_get(eid) or {}).get("state") == "proven")


async def ek_h1_seen(request):
    """GET -> counts of measured TPMs by their high-range RSA-2048 EK certificate verdict (ops/ek_h1_seen)."""
    from ops import ek_h1_seen as _h1
    from ops.data_ops import get_home as _home
    return _resp(await asyncio.to_thread(_h1.summary, _home(), _ek_h1_proven))


async def register_challenge(request):
    """POST {"sender": <address>, "max_block": <int>} -> {"challenge": <64 hex>, "anchor": <hash>}.

    The 32 bytes a device must attest over. Derived from the chain, the sender, the anchor block and
    the landing height, so an attestation can never be replayed for another identity or another lease.
    Served so a client does not have to reproduce the chain's hash of those four things; the value is
    public and computing it grants nothing, since producing an attestation OVER it still needs the chip.
    """
    from ops.transaction_ops import register_device_challenge
    from ops.block_ops import get_block_hash_by_number
    from protocol import POSW_ANCHOR_OFFSET as _off
    try:
        body = await request.json()
        sender = str(body.get("sender") or "")
        max_block = int(body.get("max_block") or 0)
        if not sender or max_block <= 0:
            return _resp({"error": "need sender and max_block"}, status=400)
        anchor = get_block_hash_by_number(max(0, max_block - _off))
        if not anchor:
            return _resp({"error": "anchor block unavailable on this node"}, status=503)
        return _resp({"challenge": register_device_challenge(sender, anchor, max_block).hex(),
                      "anchor": anchor})
    except Exception as e:
        return _resp({"error": str(e)[:200]}, status=400)


async def tpm_enrolment(request):
    """GET /tpm_enrolment?id=<32 hex> — the on-chain enrolment record, or {"found": false}.

    The client half of doc/tpm-attestation-without-a-ca.md needs exactly this: a machine that published
    an enrolment has to see when its drawn challengers have answered (so it can activate them in its
    chip) and when the reveals have landed (so it can register). It derives the id itself from its own
    chip, so nothing here is a lookup by identity — a caller can only read a record it can already name.

    PUBLIC AND READ-ONLY. Every field is consensus state that any node can serve; the secrets in it were
    published by their own challengers, and the whole point of the construction is that a verifier
    re-derives the proof from public values."""
    from ops import kv_ops as _kv
    from ops.transaction_ops import tpm_challengers_view
    eid = str(request.query.get("id", ""))
    if len(eid) != 32 or any(c not in "0123456789abcdef" for c in eid):
        return _resp({"found": False, "error": "malformed enrolment id"}, status=400)
    rec = _kv.tpm_enrol_get(eid)
    if not rec:
        return _resp({"found": False})
    # WHETHER THIS RECORD IS STILL USABLE, computed here so a client does not have to know the window or
    # carry a second copy of the rule. An expired, unproven record is dead weight: its challenger set was
    # drawn under whatever rule applied then, and a client that keeps waiting on it waits forever. The
    # client re-publishes instead, which supersedes it with a fresh draw.
    from ops.tpm_enrol import enrol_window as _win
    tip = int((memserver.latest_block or {}).get("block_number") or 0)
    expires_at = int(rec.get("h") or 0) + _win(int(rec.get("h") or 0))
    expired = rec.get("state") != "proven" and tip >= expires_at
    out = {"found": True, "id": eid, "expires_at": expires_at, "expired": expired, "tip": tip, **rec}
    # A DELAYED DRAW (ops/tpm_enrol "COMMIT, THEN DRAW") is stored with no challengers until its first challenge;
    # the view serves the set the chain will enforce, or k placeholders before its draw epoch — never an empty list,
    # which the shipped helper would read as "every challenger answered" (transaction_ops.tpm_challengers_view).
    out.update(tpm_challengers_view(rec, tip))
    # TPM POOL v2 (protocol.py "TPM CHALLENGER POOL v2"): a v2 record already serves its stored "pool" / "k" / "missed" through
    # **rec; "k" and "v2" are stated for EVERY record so a client reads how many challengers to wait for instead of
    # assuming 3 (a legacy record answers k = 3, v2 = false).
    from ops.tpm_enrol import is_v2 as _is_v2, record_k as _record_k
    out["k"], out["v2"] = _record_k(rec), _is_v2(rec)
    # RETRY SPACING (ops/tpm_enrol.retry_ready_at): the first block this chip may open a new enrolment at, computed by
    # the function validation enforces (tpm_enrol.retry_ready_at over the chip's stored count), so the helper can name
    # the exact block instead of a lower bound. "client_failed" says whether the spacing applies to this record.
    from ops.transaction_ops import tpm_retry_view
    out.update(tpm_retry_view(rec, tip))
    return _resp(out)


_tpm_duty_cache = {"tip": None, "index": {}}


async def tpm_duty(request):
    """GET /tpm_duty?address=<addr> -> {"tip": n, "duties": [{"id", "action", "ekpub", "name", "min_block",
    "max_block"}, ...]} — every live TPM enrolment where `address` is a DRAWN challenger that still owes a message:
    "challenge" while the record is open and the address has published none, "reveal" while it is in commit and the
    address has a challenge on chain and no reveal.

    WHY A WALLET NEEDS THIS. The v2 challenger pool is online stake (protocol.py "TPM CHALLENGER POOL v2"), and a wallet that
    bonds and lands its duties holds that stake — so a wallet can be drawn, and a drawn party that does not answer is
    excluded from the pool for a day. A node finds its duties in its own loop (tpm_duties.maybe_tpm_challenge); a wallet
    asks here. min_block / max_block are the node loop's own (transaction_ops.tpm_duty_bounds) and a duty whose window
    cannot fit is omitted. The wallet keeps its own secret and seed; nothing here is a secret.

    PUBLIC, READ-ONLY, CHEAP: one index of every drawn address is built per tip and served from memory until the tip
    moves (transaction_ops.tpm_pending_duties)."""
    if _rate_limited(request, 120):
        return _RL()
    address = str(request.query.get("address", ""))
    if not (0 < len(address) <= 128 and address.isalnum()):
        return _resp({"error": "malformed address"}, status=400)
    tip = int((memserver.latest_block or {}).get("block_number") or 0)
    if _tpm_duty_cache["tip"] != tip:
        from ops import kv_ops as _kv
        from ops.transaction_ops import tpm_pending_duties
        try:
            # limit=None: a cap hides every enrolment past it from the wallets drawn for it (kv_ops.tpm_enrols_live);
            # unbounded, so it runs off the event loop
            index = await asyncio.to_thread(
                lambda: tpm_pending_duties(tip, _kv.tpm_enrols_live(limit=None, tip=tip)))
        except Exception as e:
            return _resp({"error": f"duties unavailable: {str(e)[:160]}"}, status=503)
        _tpm_duty_cache.update(tip=tip, index=index)
    return _resp({"tip": tip, "duties": list(_tpm_duty_cache["index"].get(address, []))})


async def node_attest_drop(request):
    """POST /node_attest_drop {sender, max_block, device:{att,cdj,rp}, hop?}: a wallet drops a device attestation
    for a NODE's address (ops/node_attest — the phone cannot reach a TLS-less node, so the statement travels
    through any relay). Kept in memory until max_block passes; forwarded ONE hop to this relay's peers so the
    node finds it wherever it polls. Shape-checked only — the kernel verdict happens in the node's own merge.
    Rate-limited 10/min per IP like the probe — except linked peers, whose one-hop forwards carry every wallet's drop."""
    if _ip(request) not in memserver.peers and _rate_limited(request, 10):
        return _RL()
    try:
        body = await request.json()
        if not isinstance(body, dict):
            raise ValueError("body must be an object")
        from ops import node_attest as _na
        tip = int(memserver.latest_block["block_number"])
        # in a thread: drop() runs the attestation kernel on every statement now, never on the event loop
        out = await asyncio.to_thread(_na.drop, str(body.get("sender") or ""), body.get("max_block"), body.get("device"), tip)
        if not out.get("ok"):
            return _resp(out, status=400)
        if not body.get("hop"):                       # one hop only: a forwarded drop is never forwarded again
            fwd = {"sender": body["sender"], "max_block": int(body["max_block"]), "device": body["device"], "hop": 1}
            asyncio.get_event_loop().create_task(_forward_drop(fwd))
        out["drops"] = _na.count()
        return _resp(out)
    except Exception as e:
        return _resp({"ok": False, "reason": str(e)[:200]}, status=400)


async def _forward_drop(fwd: dict):
    """Best-effort one-hop fan-out of a node attestation drop to every linked peer (aiohttp, 4 s each)."""
    try:
        body = json.dumps(fwd)
        for peer in list(memserver.peers)[:32]:
            try:
                await peer_http.fetch(peer, memserver.port, "/node_attest_drop", cap=MAX_CONTROL_BODY, timeout=4, data=body,
                                      headers={"Content-Type": "application/json"})
            except Exception:
                continue
    except Exception as e:
        logger.debug(f"node attest forward: {e}")


async def node_attest_pickup(request):
    """GET /node_attest_pickup?sender=: the drop held for `sender`, {"drop": {...}} or {"drop": null}. Any node may
    ask for any sender — the blob is useless without the sender's signing key. Rate 60/min."""
    if _rate_limited(request, 60):
        return _RL()
    from ops import node_attest as _na
    # ACCEPT `address=` AS WELL AS `sender=`. Every other endpoint on this node takes address=
    # (/get_account, /download_enrol), and this one silently returned an empty list
    # for it rather than complaining — which cost a debugging cycle on the night the first real proof
    # was produced. An empty result that means "wrong parameter name" is indistinguishable from one that
    # means "nothing waiting", so accept both spellings instead of making callers guess.
    sender = _q(request, "sender", "") or _q(request, "address", "")
    try:
        tip = int(memserver.latest_block["block_number"])
    except Exception:
        tip = 0
    drops = _na.pickup_all(str(sender), tip) if sender else []
    return _resp({"drop": (drops[-1] if drops else None), "drops": drops, "tip": tip})


async def node_attest_status(request):
    """GET /node_attest_status: THIS node's open-lane lease state and what an operator's tap would do —
    {address, registered, fidelity, last_recert_epoch, epoch, renewable, wants, drop_waiting}. The wallet's
    "Attest a node" card reads it to say "needs a tap" / "renews in N epochs" / "attested"."""
    if _rate_limited(request, 60):
        return _RL()
    from ops import node_attest as _na
    try:
        tip = int(memserver.latest_block["block_number"])
    except Exception:
        tip = 0
    st = await asyncio.to_thread(_na.lease_state, memserver.address, tip)
    st["drop_waiting"] = _na.pickup(memserver.address, tip) is not None
    st["last_attempt"] = _na.last_attempt()     # what this node last did with a statement, and why it failed if it did
    st["tip"] = tip
    return _resp(st)


async def wallet_view(request):
    """GET /wallet_view?address=&since=: everything the wallet polls per tick, in ONE round trip —
    {"latest": <get_latest_block>, "account": <get_account or null>, "mining_status": <mining_status>,
     "unbond": <get_unbond>, "mempool": <get_account_mempool>, "tags": <tags?since=>}.

    WHY (2026-09-06): ~100 open wallets each made six relay calls per 8 s tick (get_latest_block,
    get_account twice, mining_status, get_unbond, get_account_mempool) — ~110 req/s, and the per-request
    aiohttp + thread-hop overhead was the single largest slice of relay CPU once the real hot spots were
    gone. The reads themselves are cheap and all in-process; the round trips were the cost. The wallet
    falls back to the individual endpoints on a relay without this route (404), so nothing here is
    load-bearing for correctness. Same rate limit as mining_status."""
    if _rate_limited(request, 120):
        return _RL()
    address = _q(request, "address", memserver.address)
    try:
        since = int(_q(request, "since", "0") or 0)
    except Exception:
        since = 0
    def _work():
        from ops import kv_ops as _kv
        from ops.block_ops import mining_status as _ms
        lb = memserver.latest_block if isinstance(memserver.latest_block, dict) else {}
        tip = int(lb.get("block_number") or 0)
        out = {"latest": lb, "height": tip}
        try:
            acc = get_account(address, create_on_error=False)
            if acc:
                # the bundle is what the wallet actually polls: it must carry EXACTLY what /get_account carries,
                # or a field only that endpoint adds is invisible for as long as the bundle stays fresh
                _enrich_account(address, acc)
            out["account"] = acc or None
        except Exception as e:
            out["account"] = None; out["account_error"] = str(e)[:120]
        try:
            out["mining_status"] = _ms(address, tip, memserver.block_time)
        except Exception as e:
            out["mining_status"] = None; out["mining_status_error"] = str(e)[:120]
        try:
            pending = _kv.unbond_get(address)
            if pending:
                rb = int(pending.get("release_block", 0))
                out["unbond"] = {"address": address, "pending": {"amount": int(pending.get("amount", 0)),
                                 "release_block": rb}, "matured": tip >= rb,
                                 "blocks_left": max(0, rb - tip), "height": tip, **_unbond_terms(tip)}
            else:
                out["unbond"] = {"address": address, "pending": None, "matured": False, "height": tip}
        except Exception as e:
            out["unbond"] = None; out["unbond_error"] = str(e)[:120]
        try:
            out["mempool"] = _account_mempool_summary(address)
        except Exception as e:
            out["mempool"] = None; out["mempool_error"] = str(e)[:120]
        try:
            mp = memserver.message_pool
            out["tags"] = {"tags": mp.list_tags(since_seq=since), "cursor": mp.cursor()}
        except Exception as e:
            out["tags"] = None; out["tags_error"] = str(e)[:120]
        return serialize(name="wallet_view", output=out, compress=_q(request, "compress", "none"))
    return _resp(await asyncio.to_thread(_work))


async def announce_peer(request):
    """GET /announce_peer?ip=: offer this node a peer candidate. The IP must pass check_ip (routable,
    non-internal), answer a live remote /status probe, and run a compatible protocol before it is saved
    and queued in the peer buffer (never straight into the active set). Rate-limited 10/min per IP —
    the eclipse-attack groundwork throttle."""
    # ECLIPSE HARDENING: rate-limit peer announcements per source IP (eclipse-groundwork throttle).
    if _rate_limited(request, 10):
        return _resp("Rate limited — slow down", status=429)
    try:
        peer_ip = _q(request, "ip")
        if not check_ip(peer_ip):
            return _resp("Invalid IP address")
        # A BENCHED peer that announces itself is back: the probe below proves it and lifts the bench. Refusing it as
        # "known" kept a restarted peer out for the whole cooldown (2026-12-23).
        if peer_ip not in memserver.peers:
            status_data = await get_remote_status(peer_ip, logger=logger)
            assert status_data, f"{peer_ip} unreachable"
            assert status_fields_well_typed(status_data), f"Status of {peer_ip} is malformed"
            assert status_data.get("chain_id") == CHAIN_ID, f"{peer_ip} is on another chain"
            address = status_data["address"]
            protocol = status_data["protocol"]
            assert address, "No address detected"
            assert protocol >= get_protocol(), f"Protocol of {peer_ip} is too low"
            await asyncio.to_thread(functools.partial(
                save_peer, ip=peer_ip, address=address, port=get_config()["port"], overwrite=True))
            memserver.unreachable.pop(peer_ip, None)
            if peer_ip not in memserver.peer_buffer:
                memserver.peer_buffer.append(peer_ip)
                message = f"Peer {peer_ip} added to peer buffer"
            else:
                message = f"{peer_ip} already waiting in peer buffer"
        else:
            message = f"Peer {peer_ip} is known or invalid"
        return _resp(message)
    except Exception as e:
        return _resp(f"Error: {e}", status=403)


async def snapshot_manifest(request):
    """Serve the highest FINALIZED persisted checkpoint's manifest (reorg-safe). Cheap disk read."""
    def _work():
        """Load the latest finalized checkpoint manifest (worker thread)."""
        compress = _q(request, "compress", "none")
        h = snapshot_ops.latest_final_checkpoint_height(memserver.finalized_height)
        manifest = snapshot_ops.load_checkpoint_manifest(h) if h is not None else None
        if not manifest:
            return None, 404
        # HONOR ?compress: peers pull this with ?compress=zstd (ops.snapshot_ops.fetch_snapshot). Returning the
        # raw dict here made /get_snapshot_manifest ignore the param and answer JSON while /status et al. sent
        # zstd — so every zstd-expecting fetcher hit "Unknown frame descriptor" and no node could ever
        # re-anchor off this one. serialize() with compress="none" still returns the dict unchanged.
        return serialize(output=manifest, compress=compress), 200
    out, code = await asyncio.to_thread(_work)
    if out is None:
        return _resp("No snapshot available (chain too short / no finalized checkpoint)", status=404)
    return _resp(out, status=code)


async def snapshot_chunk(request):
    """Serve one chunk of a checkpoint by id. `height` pins the checkpoint the fetcher's manifest came
    from (defaults to the latest finalized one) so chunks stay consistent with that manifest."""
    def _work():
        """Load one checkpoint chunk from disk (worker thread)."""
        try:
            cid = int(_q(request, "id"))
        except Exception:
            return None, 400
        h = _q(request, "height")
        if h is not None:
            try:
                height = int(h)
            except (TypeError, ValueError):
                return None, 400          # malformed ?height= -> clean 400, not a worker-thread 500
        else:
            height = snapshot_ops.latest_final_checkpoint_height(memserver.finalized_height)
        if height is None:
            return None, 404
        chunk = snapshot_ops.load_checkpoint_chunk(height, cid)
        if chunk is None:
            return None, 404
        return chunk, 200
    out, code = await asyncio.to_thread(_work)
    if out is None:
        return _resp("No such snapshot chunk", status=code or 404)
    return web.Response(body=out, content_type="application/msgpack",
                        headers={"Access-Control-Allow-Origin": "*"})


# STAMPEDE LOCKS. Both caches below are keyed on the block height, which moves every ~6 s, so at
# every block boundary every concurrent request missed at once and each ran its OWN full iter_accounts()
# scan. The to_thread pool is min(32, cpu+4) wide, so 32 simultaneous /wealth_stats at a boundary meant
# 32 full scans of GIL-held Python (~90 ms each at 11k accounts = ~2.9 s, half a block slot) from one
# unauthenticated client. Holding the lock across the scan means exactly one runs and the rest return
# its result. Paired with a rate limit on each endpoint below — these are page-load reads, not polls.
_scan_locks = {k: _threading.Lock() for k in ("wealth", "rich_list")}


_wealth_cache = {"height": -1, "data": None}
_wealth_body = {"height": -1, "body": None}      # encoded JSON of _wealth_cache["data"], same height key


WEALTH_RANKS_MAX = 4096       # /wealth_stats `ranks` entries: complete below (~57 KB at the cap), sampled above


import threading as _threading                 # nado.py has no module-level threading import; scoped here

_device_stats_cache = {"height": -1, "data": None}
_device_stats_lock = _threading.Lock()


async def device_stats(request):
    """GET /device_stats: what the network's collectors run on — device bindings by class, with how many
    are LIVE (still vouching for a present collector) and how many the chain has ever recorded.

    "/stats should display types of mining devices and their representation" (operator 2026-09-13). The
    account rows cannot answer this — the account->device reverse index is stamped only for permanent
    classes — so it is read from the devbind table itself, whose keys carry the class consensus binds on.
    One cursor walk plus the open registry, in a worker thread, cached per height and single-flighted so a
    burst of Stats tabs costs one scan. Rate-limited like the other stats reads."""
    if _rate_limited(request, 30):
        return _RL()

    def _work():
        from ops import kv_ops
        from ops.account_ops import get_open_registry
        from ops.mining_ops import epoch_of
        from ops.node_attest import device_histogram
        from ops.dividend_ops import group_shares, kind_shares
        from protocol import DEVICE_GROUP_CAP_HEIGHT, DEVICE_KIND_CAP_HEIGHT
        h = int(memserver.latest_block["block_number"])
        if _device_stats_cache["height"] == h and _device_stats_cache["data"] is not None:
            return _device_stats_cache["data"]
        with _device_stats_lock:
            if _device_stats_cache["height"] == h and _device_stats_cache["data"] is not None:
                return _device_stats_cache["data"]
            epoch = epoch_of(h + 1)
            reg = get_open_registry(epoch)
            present = set(reg)
            data = device_histogram(kv_ops.devbind_rows(), epoch, present)
            data.update({"height": h, "epoch": epoch, "present_total": len(present),
                         "kinds": kind_shares(reg, epoch), "kind_limit_height": DEVICE_KIND_CAP_HEIGHT,
                         "groups": group_shares(reg, epoch), "group_limit_height": DEVICE_GROUP_CAP_HEIGHT})
            _device_stats_cache.update(height=h, data=data)
            return data
    return _resp(await asyncio.to_thread(_work))


async def refused_ek(request):
    """GET /refused_ek: the endorsement chains this node's tpm_enrol pre-flight refused — verdict, the leaf's issuer and
    vendor URLs, and the vendor CA certificates the chain carried. The LEAF is never served (ops/refused_ek.py: it
    names one machine for life). This is how a missing vendor root seen by any node is found from anywhere (#223)."""
    if _rate_limited(request, 6):
        return _RL()
    from ops import refused_ek as _r
    from ops.data_ops import get_home as _home
    # CACHED FOR _REFUSED_EK_SUMMARY_TTL (2026-12-18 audit): the summary reads up to _REFUSED_EK_MAX directories of
    # certificates and hex-encodes them, tens of MB at worst, and the 6/min limit is per caller — many callers rebuilt
    # it back to back. The store changes a few times a day, so a minute-old answer costs nobody anything.
    # INVARIANT: /refused_ek never rebuilds the summary more than once per TTL, whoever asks.
    # THE BODY IS CACHED, NOT ONLY THE ROWS (2026-12-19 review): rows alone were re-serialised to JSON on the event loop for
    # every request, up to ~25 MB each. The bytes are built once per TTL, in a worker thread.
    # INVARIANT: no /refused_ek request serialises the summary on the event loop.
    now = time.monotonic()
    c = _refused_ek_summary_cache
    if c.get("at") is None or now - c["at"] >= _REFUSED_EK_SUMMARY_TTL:
        def build():
            rows = _r.label_pinned(_r.summary(os.path.join(_home(), "refused_ek")), _ca_reaches_pinned_root)
            return json.dumps({"count": len(rows), "refused": rows, "note": _r.NOTE}).encode()
        body = await asyncio.to_thread(build)
        c.update(at=now, body=body)
    return web.Response(body=c["body"], content_type="application/json", headers={"Access-Control-Allow-Origin": "*"})


async def get_wealth_stats(request):
    """GET /wealth_stats: log-normal fit of the wealth distribution — {count, richest, log_mean,
    log_std, block_number} over non-zero accounts (balance+bonded). The client converts its own
    ln(total) to a z-score/percentile for a whale-proof "richer than X%" rank. Cached per height."""
    if _rate_limited(request, 30):
        return _RL()
    # Distribution of account wealth (balance + bonded) for the wallet's rank / "coin pile". Wealth is
    # heavily right-skewed, so a single O(accounts) pass fits a LOG-NORMAL: it returns count + the richest
    # + the mean/std of ln(total) over non-zero accounts. The client turns its own ln(total) into a z-score
    # -> percentile ("richer than X% of wallets"), a distribution-based rank instead of "% of the single
    # richest wallet" (which one whale dominates). Cached per block height.
    def _work():
        """Single-pass log-normal fit over non-zero accounts, cached per height (worker thread).
        The same pass also builds the WALLET-DISTRIBUTION data the explorer stats chart shows:
        `buckets` — non-zero wallet counts per NADO decade (<0.01, 0.01–0.1, …, 100k–1M, ≥1M) —
        and the held-supply concentration (`sum_total`, `top10`, `top100`, raw as strings)."""
        import heapq
        import math
        from ops import kv_ops
        from protocol import DENOMINATION
        try:
            h = memserver.latest_block["block_number"]
        except Exception:
            h = 0
        if _wealth_cache["height"] == h and _wealth_cache["data"] is not None:
            return _wealth_cache["data"]
        with _scan_locks["wealth"]:                        # one scan per height, not one per requester
            if _wealth_cache["height"] == h and _wealth_cache["data"] is not None:
                return _wealth_cache["data"]
            return _wealth_scan(h, heapq, math, kv_ops, DENOMINATION)

    def _wealth_scan(h, heapq, math, kv_ops, DENOMINATION):
        n, s, s2, richest = 0, 0.0, 0.0, 0
        buckets = [0] * 10
        top, gsum, alltot = [], 0, []
        for _addr, acc in kv_ops.iter_accounts():
            tot = int(acc.get("balance", 0)) + int(acc.get("bonded", 0))
            if tot > richest:
                richest = tot
            if tot > 0:
                lt = math.log(tot)
                n += 1; s += lt; s2 += lt * lt
                gsum += tot
                alltot.append(tot)
                nado = tot / DENOMINATION
                buckets[0 if nado < 0.01 else min(9, int(math.floor(math.log10(nado))) + 3)] += 1
                heapq.heappush(top, tot)
                if len(top) > 100:
                    heapq.heappop(top)
        mean = (s / n) if n else 0.0
        std = math.sqrt(max(0.0, s2 / n - mean * mean)) if n else 0.0
        tops = sorted(top, reverse=True)
        # EXACT RANKING (2026-09-02): the log-normal fit is a poor model of this chain — 676 of 906 wallets
        # sit in one tiny bucket, so anything above ~20 NADO scored "richer than 99%" and every active
        # wallet read the same caption. `ranks` is the DESCENDING list of non-zero totals (raw, as strings),
        # complete when count <= WEALTH_RANKS_MAX, else sampled at WEALTH_RANKS_MAX evenly spaced ranks
        # (first and last always present) — the wallet binary-searches its own total for an exact rank
        # or a 1/WEALTH_RANKS_MAX-resolution percentile. ~14 bytes per entry; bounded.
        alltot.sort(reverse=True)
        if len(alltot) > WEALTH_RANKS_MAX:
            step = (len(alltot) - 1) / (WEALTH_RANKS_MAX - 1)
            ranks = [alltot[round(i * step)] for i in range(WEALTH_RANKS_MAX)]
        else:
            ranks = alltot
        data = {"count": n, "richest": richest, "log_mean": mean, "log_std": std, "block_number": h,
                "buckets": buckets, "sum_total": str(gsum),
                "top10": str(sum(tops[:10])), "top100": str(sum(tops)),
                "ranks": [str(t) for t in ranks]}
        _wealth_cache.update(height=h, data=data)
        return data
    data = await asyncio.to_thread(_work)
    # PRE-ENCODED BODY per height (2026-09-06): the ranks payload is ~57 KB and was JSON-encoded on the
    # event loop for every one of ~4.5 req/s (7.6 % of event-loop CPU); encode once per height.
    h = data.get("block_number") if isinstance(data, dict) else None
    body = _wealth_body.get("body") if h is not None and _wealth_body.get("height") == h else None
    if body is None:
        body = json.dumps(data, separators=(",", ":")).encode("utf-8")
        if h is not None:
            _wealth_body.update(height=h, body=body)
    return web.Response(body=body, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"})


# ------------------------------------------------ peer geolocation (interface stats world map) ----
GEO_API = "http://ip-api.com/batch"   # free tier: http-only, 100 IPs/batch — fine: server-side + TTL-cached
GEO_TTL = 6 * 3600                    # re-geolocate peers at most every 6 hours (IPs rarely move)
GEO_MIN_REFRESH = 300                 # ...but a CONNECTED peer the cache has never located earns a refresh
                                      # after 5 min: the cache file sits under index/ (wiped by every purge)
                                      # and a node that geolocated with 0 peers (crash loop / just booted)
                                      # otherwise served an EMPTY map for the whole 6 h TTL (2026-09-02)
_geo_state = {"cache": None, "computing": False}


def _geo_cache_path():
    return f"{get_home()}/index/geo_peers.json"


def _geo_peer_status() -> dict:
    """Every peer IP this node knows -> 'connected' | 'unreachable' | 'known'. Connected = the live peer
    set; unreachable = the temp-exiled set; known = the persistent peer table (peers.dat) + the admission
    buffer. Non-routable/own IPs are dropped via check_ip (not geolocatable), and the set is capped so a
    hostile peer-table flood can't turn the geolocation batch into unbounded outbound traffic."""
    connected = set(memserver.peers)
    unreachable = set(memserver.unreachable.keys())
    known = set(known_peer_ips()) | set(memserver.peer_buffer)
    status = {}
    for ip in known | connected | unreachable:
        ip = str(ip)
        if not check_ip(ip):
            continue
        # precedence: a currently-connected peer wins; unreachable beats merely-known
        status[ip] = "connected" if ip in connected else ("unreachable" if ip in unreachable else "known")
    return dict(sorted(status.items())[:500])


_live_dev_cache = {"height": None, "live": {}}


def _live_device_ips() -> tuple[dict, dict]:
    """(live {address: class}, {address: last register IP}) for the map's device layer. The live set is the Devices
    donut's own rule (node_attest.live_device_classes), cached per height; the IPs come from this node's identity log,
    which sees every registration submitted through it — on the relay, every live identity but its own (106 of 107
    measured 2026-12-16). Addresses whose IP is not routable are left unlocated, never guessed."""
    from ops import kv_ops
    from ops.account_ops import get_open_registry
    from ops.mining_ops import epoch_of
    from ops.node_attest import live_device_classes
    from ops import identity_log
    h = int(memserver.latest_block["block_number"])
    if _live_dev_cache["height"] != h:
        epoch = epoch_of(h + 1)
        _live_dev_cache.update(height=h, live=live_device_classes(kv_ops.devbind_rows(), epoch,
                                                                  set(get_open_registry(epoch))))
    live = _live_dev_cache["live"]
    ips = {a: ip for a, ip in identity_log.latest_ips().items() if a in live and check_ip(ip)}
    return live, ips


def _geo_fetch(ips):
    """Batch-geolocate up to 100 IPs per ip-api.com call (SERVER-side, so the browser never talks to the
    http-only free tier — no mixed content). Returns {ip: {country, cc, lat, lon, city}}; best-effort —
    a failed/rate-limited batch just stops and yields what we have so far."""
    import json as _json
    import time as _time
    import urllib.request
    out = {}
    for i in range(0, len(ips), 100):
        batch = ips[i:i + 100]
        body = _json.dumps([{"query": ip, "fields": "query,status,country,countryCode,lat,lon,city"}
                            for ip in batch]).encode("utf-8")
        try:
            req = urllib.request.Request(GEO_API, data=body, method="POST",
                                         headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=15) as r:  # nosec B310 # constant http URL; redirects guarded process-wide (ops/outbound_guard.py)
                arr = _json.loads(r.read().decode("utf-8"))
            for rec in arr:
                if rec.get("status") == "success" and rec.get("query"):
                    out[rec["query"]] = {"country": rec.get("country"), "cc": rec.get("countryCode"),
                                         "lat": rec.get("lat"), "lon": rec.get("lon"), "city": rec.get("city")}
        except Exception:
            break               # rate-limited / offline: stop, use what we have
        _time.sleep(1.0)        # stay well under the free-tier rate limit
    return out


def _geo_compute():
    """Kick ONE background re-geolocation; callers keep serving the stale cache meanwhile."""
    if _geo_state["computing"]:
        return
    _geo_state["computing"] = True

    def work():
        try:
            import time as _time
            ips = list(_geo_peer_status().keys())
            peer_ips = list(ips)
            try:                # the device layer: where each live identity last registered from (capped like peers)
                ips += sorted(set(_live_device_ips()[1].values()) - set(ips))[:500]
            except Exception as e:
                logger.warning(f"geo device ips failed: {e}")
            geo = _geo_fetch(ips) if ips else {}
            old = _geo_state["cache"]
            if not geo and old and old.get("geo"):
                geo = old["geo"]    # ip-api down: keep the last good locations rather than blanking the map
            # peer_ips: which located IPs are PEERS. The cache also holds the device layer's IPs, and those must never
            # become a peer point — a point carries its IP (geo_peers below)
            cache = {"ts": int(_time.time()), "geo": geo, "peer_ips": peer_ips}
            _geo_state["cache"] = cache
            try:
                write_json(_geo_cache_path(), cache)
            except Exception:
                faults.note()
                pass            # persistence is best-effort; the in-memory cache still serves
        except Exception as e:
            logger.warning(f"geo compute failed: {e}")
        finally:
            _geo_state["computing"] = False

    _threading.Thread(target=work, daemon=True).start()


async def geo_peers(request):
    """GET /geo_peers: geolocated peers AND live devices for the interface's stats world map — {status, ts, count,
    status_counts, points:[{ip,lat,lon,country,cc,city,status}], countries, devices:[{lat,lon,kind,n,cc,country}],
    device_counts, device_countries}. Devices are COUNTS per whole-degree cell (node_attest.device_map). Geolocation is TTL-cached
    server-side + persisted across restarts; each peer's live status (connected|known|unreachable) is
    recomputed fresh per call. The first (cold) call kicks a background lookup and returns 'computing'.
    The peer points expose nothing new (/peers and /unreachable already publish these IPs); the device layer is
    counts only, and the identity log behind it is never served."""
    def _work():
        import json as _json
        import time as _time
        cache = _geo_state["cache"]
        if cache is None:
            try:
                with open(_geo_cache_path()) as f:
                    cache = _json.load(f)
                _geo_state["cache"] = cache
            except Exception:
                cache = None
        status_map = _geo_peer_status()
        geo = (cache.get("geo", {}) or {}) if cache else {}
        age = int(_time.time()) - int(cache.get("ts", 0)) if cache else GEO_TTL
        unlocated = [ip for ip, st in status_map.items() if st == "connected" and ip not in geo]
        try:
            live, dev_ips = _live_device_ips()
        except Exception:
            live, dev_ips = {}, {}
        # a device that registered since the last lookup earns the same 5-minute refresh an unlocated peer does
        unlocated += [ip for ip in set(dev_ips.values()) if ip not in geo]
        if cache is None or age >= GEO_TTL or (unlocated and age >= GEO_MIN_REFRESH):
            _geo_compute()      # refresh in the background; serve stale meanwhile if we have it
        if cache is None or (not geo and _geo_state["computing"]):
            return {"status": "computing", "points": [], "countries": []}
        points, by_country = [], {}
        counts = {"connected": 0, "known": 0, "unreachable": 0}
        peer_ips = set(cache.get("peer_ips") or geo.keys()) | set(status_map)   # a cache from before the device layer is all peers
        for ip, g in geo.items():
            # a device's IP is located in the same cache but is NEVER a point: points carry their IP (node_attest.device_map)
            if ip not in peer_ips or g.get("lat") is None or g.get("lon") is None:
                continue
            st = status_map.get(ip, "known")    # located earlier but no longer in any set -> merely known
            points.append({"ip": ip, "lat": g["lat"], "lon": g["lon"], "country": g.get("country"),
                           "cc": g.get("cc"), "city": g.get("city"), "status": st})
            counts[st] = counts.get(st, 0) + 1
            key = (g.get("cc") or "??", g.get("country") or "Unknown")
            by_country[key] = by_country.get(key, 0) + 1
        countries = [{"cc": cc, "country": c, "count": n}
                     for (cc, c), n in sorted(by_country.items(), key=lambda kv: -kv[1])]
        from ops.node_attest import device_map
        out = {"status": "ok", "ts": cache.get("ts"), "count": len(points),
               "status_counts": counts, "points": points, "countries": countries}
        out.update(device_map(live, dev_ips, geo))     # counts per whole-degree cell only: no address, no IP
        return out
    return _resp(await asyncio.to_thread(_work))


async def get_treasury_status(request):
    """GET /treasury_status: treasury governance snapshot for the Quorum tab — balance, spend cap
    (bps of balance), burn schedule, activated-stake quorum bar, and every live proposal with its
    tally + status (open/passed/executed). Expired never-executed proposals are dropped and the list
    is capped at 50, open-first, so the response stays bounded. Rate-limited 60/min per IP."""
    # Treasury governance snapshot for the Quorum tab (doc/treasury.md §3.3): the treasury balance, the burn
    # schedule, and every proposal with its LIVE tally (approving activated-stake vs the 2/3 quorum bar) + status.
    if _rate_limited(request, 60):
        return _RL()
    # `?address=` adds a per-proposal `voted` flag for that address. The tally already loads each proposal's
    # voter set to sum its shares, so this costs nothing extra — it was simply never returned, and without it
    # a client cannot tell "nobody voted" from "I already voted". A wallet that votes on a schedule needs
    # GROUND TRUTH for that, not local bookkeeping: localStorage is per-browser, so a second device (or a
    # cleared cache) would re-submit a fee-bearing vote on every refresh. Voter sets are on-chain and this
    # endpoint is public, so exposing membership leaks nothing.
    #
    # `voted` means "has cast a vote", YES OR NO — a 'no' stores weight 0 but stays in the voter set. That is
    # deliberately the right question for an auto-voter: it must never flip a vote the user deliberately cast
    # against a spend. It is NOT "approves".
    _who = (request.query.get("address") or "").strip().lower()

    def _work():
        """Tally every live proposal against the activated bonded registry (worker thread)."""
        from ops import kv_ops
        from ops.account_ops import get_account, get_bonded_registry
        from ops.settlement_ops import treasury_approving, treasury_justified, _vote_activated
        from ops.mining_ops import epoch_of, selection_shares
        from protocol import (TREASURY_ADDRESS, TREASURY_MAX_SPEND_BPS, BPS_DENOM, TREASURY_SPEND_PERIOD,
                              TREASURY_BURN_BPS, SETTLE_NUM, SETTLE_DEN)
        try:
            h = memserver.latest_block["block_number"]
        except Exception:
            h = 0
        epoch = epoch_of(h + 1)
        acc = get_account(TREASURY_ADDRESS, create_on_error=False)
        bal = int(acc.get("balance", 0)) if acc else 0
        reg = get_bonded_registry()
        total_activated = sum(selection_shares(i["bonded"]) for i in reg.values() if _vote_activated(i, epoch))
        max_spend = bal * TREASURY_MAX_SPEND_BPS // BPS_DENOM
        props = []
        for pid, spend in kv_ops.treasury_proposals_all():
            expiry = int(spend.get("expiry", 0))
            executed = kv_ops.treasury_executed_exists(pid)
            if not executed and h > expiry:
                continue                                    # expired + never executed -> dead; skip (scales the list)
            voters = kv_ops.treasury_voters(pid)
            # TALLY EXACTLY AS CONSENSUS DOES (settlement_ops.treasury_justified): sum the weight SNAPSHOTTED
            # when each vote was cast, for voters still in the bonded registry.
            #
            # This used to recompute selection_shares from LIVE bonded stake, which diverged from consensus in
            # two ways at once. A 'no'/withdrawn vote stores weight 0 but STAYS in the voter set (see
            # account_ops: `eff = w if choice == "yes" else 0`), so opposing a proposal still showed up as
            # approving it — the bar could read "passed" for a spend everyone had voted down. And topping up
            # bonded stake after voting inflated the displayed approval, which treasury_justified deliberately
            # prevents by snapshotting. The Quorum tab is what people read before voting, and it was showing a
            # different election from the one being run.
            #
            # VERIFIED ON CHAIN (betanet-16, proposal c0078b53, 1 NADO -> faucet): with one activated voter
            # holding 100 shares, casting 'no' moved approving_shares 100 -> 0 while `voters` stayed at 2.
            # The old expression returns 100 for that same state, because the voter is still in the set and
            # still activated — it never looked at the choice at all.
            approving = treasury_approving(pid, reg, epoch, h + 1)      # the quorum's own sum, for the next block
            status = "executed" if executed else ("passed" if treasury_justified(pid, reg, epoch, h + 1) else "open")
            amt = int(spend.get("amount", 0))
            props.append({"pid": pid, "recipient": spend.get("recipient"), "amount": amt,
                          "memo": spend.get("memo", ""), "nonce": spend.get("nonce"), "expiry": expiry,
                          "expires_in": max(0, expiry - h), "approving_shares": approving, "voters": len(voters),
                          "status": status, "within_cap": amt <= max_spend,
                          **({"voted": any(v.lower() == _who for v in voters)} if _who else {})})
        props.sort(key=lambda p: (p["status"] != "open", -p["approving_shares"]))
        props = props[:50]                                  # cap the returned list (open/active first)
        return {"block_number": h, "epoch": epoch, "treasury": bal,
                "total_activated_shares": total_activated,
                "quorum_shares": (total_activated * SETTLE_NUM) // SETTLE_DEN,
                "settle_num": SETTLE_NUM, "settle_den": SETTLE_DEN,
                "max_spend": max_spend, "max_spend_bps": TREASURY_MAX_SPEND_BPS,
                "burn_bps": TREASURY_BURN_BPS, "spend_period": TREASURY_SPEND_PERIOD,
                "next_burn_block": ((h // TREASURY_SPEND_PERIOD) + 1) * TREASURY_SPEND_PERIOD,
                "proposals": props}
    return _resp(await asyncio.to_thread(_work))


# per-height memo of the top-100 scan below
_rich_list_cache = {"height": -1, "list": None}


async def get_rich_list(request):
    """GET /get_rich_list?n=: top-n accounts by balance+bonded (n clamped to 1..100, default 25) — the
    wallet leaderboard. O(accounts) scan cached per block height (top 100 kept, sliced to n)."""
    if _rate_limited(request, 30):
        return _RL()
    # Top-N accounts by total holdings (balance + bonded) — powers the wallet's rich list / leaderboard.
    # O(accounts) scan, cached per block height (top 100 kept, sliced to n) so it runs at most once/block.
    def _work():
        """Cached-per-height O(accounts) top-100 scan (worker thread)."""
        try:
            h = memserver.latest_block["block_number"]
        except Exception:
            h = 0
        try:
            n = max(1, min(100, int(_q(request, "n", "25"))))
        except Exception:
            n = 25
        if _rich_list_cache["height"] == h and _rich_list_cache["list"] is not None:
            return {"block_number": h, "rich_list": _rich_list_cache["list"][:n]}
        with _scan_locks["rich_list"]:                     # one scan per height, not one per requester
            if _rich_list_cache["height"] == h and _rich_list_cache["list"] is not None:
                return {"block_number": h, "rich_list": _rich_list_cache["list"][:n]}
            return _rich_list_scan(h, n)

    def _rich_list_scan(h, n):
        from ops import kv_ops
        top = []
        for addr, acc in kv_ops.iter_accounts():
            bal, bond = int(acc.get("balance", 0)), int(acc.get("bonded", 0))
            tot = bal + bond
            if tot > 0:
                top.append((tot, addr, bal, bond))
        top.sort(key=lambda t: t[0], reverse=True)
        rich = [{"address": a, "total": tot, "balance": bal, "bonded": bond} for (tot, a, bal, bond) in top[:100]]
        _rich_list_cache.update(height=h, list=rich)
        return {"block_number": h, "rich_list": rich[:n]}
    return _resp(await asyncio.to_thread(_work))


async def get_open_weights(request):
    """GET /get_open_weights[?epoch=E]: open-lane weights {address: fidelity-weighted shares}. With ?epoch=
    it returns the DETERMINISTIC, reconstructible weights_at_epoch(E) (present set + fidelity AS OF epoch E)
    — what the execution node accrues the presence dividend against, per completed epoch. Without it, the
    CURRENT epoch's live weights (legacy). Rate-limited 60/min per IP."""
    if _rate_limited(request, 60):
        return _RL()
    q_epoch = request.query.get("epoch")
    def _work():
        """Read the open-lane weights (worker thread)."""
        from ops.mining_ops import epoch_of
        if q_epoch is not None:
            from ops.dividend_ops import weights_at_epoch
            try:
                e = int(q_epoch)
            except (TypeError, ValueError):
                return {"error": "bad epoch"}
            # COMMITTED-FIRST (EPOCH_WEIGHTS_COMMIT_ACTIVATION): from the activation boundary every
            # completed epoch's weights are FROZEN into L1 state at commit time — immune to the
            # reconstruction drift that every fidelity/pool code change inflicts on weights_at_epoch
            # (measured 2026-08-19: replaying a 6-hour-old epoch under the day's build no longer
            # reproduced what the fleet computed live). Serve the immutable row whenever one exists;
            # reconstruction remains only for pre-activation history.
            from ops import kv_ops as _kv
            _committed = _kv.epoch_weights_get(e)
            if _committed is not None:
                return {"epoch": e, "weights": _committed, "committed": True}
            # WEIGHT SAFETY (idle-GC, ops/gc_ops.py): weights_at_epoch(E) replays recert rows down
            # to E - saturation_lookback_at(E); rows below the gc_rows_below watermark are GONE.
            # Refuse (410-style error) rather than serve a silently-truncated reconstruction — a
            # cold exec node must bootstrap from a SETTLED checkpoint instead of ancient replay.
            from protocol import saturation_lookback_at
            from ops import kv_ops as _kv
            # the reconstruction needs rows from max(0, E - lookback); refuse iff pruning has
            # crossed that floor (with nothing pruned yet — watermark 0 — every epoch serves).
            # The lookback is a function of E (protocol.saturation_lookback_at): it grows towards the 7-day bound
            # instead of refusing every epoch the day the leases lengthen.
            if max(0, e - saturation_lookback_at(e)) < _kv.meta_get_int("gc_rows_below", 0):
                return {"error": "epoch too old: recert history pruned (bootstrap the exec node "
                                 "from a settled checkpoint)", "epoch": e}
            # A FINISHED EPOCH IS READ, NEVER REBUILT, from protocol.DEVICE_KIND_CAP_HEIGHT: its weights depend on the
            # device each identity had at the boundary, which only the committed row knows (dividend_ops.weights_at_epoch)
            from protocol import kind_cap_live
            if kind_cap_live(e) and e < epoch_of(memserver.latest_block["block_number"]):
                return {"error": "epoch too old: its weights are not committed on this node (bootstrap the exec "
                                 "node from a settled checkpoint)", "epoch": e}
            return {"epoch": e, "weights": weights_at_epoch(e)}
        from ops.account_ops import get_open_registry
        epoch = epoch_of(memserver.latest_block["block_number"])
        reg = get_open_registry(epoch)
        # seasoning, the weight curve and the share limit per kind of device, as the epoch will be paid
        from ops.dividend_ops import live_weights
        weights = live_weights(reg, epoch)
        # the referral slice and scale (protocol.py "REFERRALS"), through the SAME function the committed weights use,
        # so the live numbers a wallet shows are cut the way the epoch will be paid
        from ops.dividend_ops import referral_split
        return {"epoch": epoch, "weights": referral_split(weights, epoch)}
    out = await asyncio.to_thread(_work)
    # error dicts were answered 200 (the comment above says "410-style" and meant it): 400 on a bad
    # epoch, 410 when the recert history behind it is gone
    _err = out.get("error") if isinstance(out, dict) else None
    return _resp(out, status=(410 if _err and "too old" in _err else 400) if _err else 200)


async def duty_committee(request):
    """GET /duty_committee[?epoch=E&address=A]: the epoch's DUTY COMMITTEE (consensus-aggregation.md) —
    {epoch, seats:{address:n}}. If ?address= is given, also {in_committee: bool, seats_of: n}. A bonded
    validator (the browser light-miner included) posts its merged `duty` tx ONLY when it holds a seat,
    so this is the pre-check that stops non-committee validators from broadcasting rejected duties.
    Defaults to the current tip's epoch. Rate-limited 60/min per IP."""
    if _rate_limited(request, 60):
        return _RL()
    q_epoch = request.query.get("epoch")
    addr = request.query.get("address")

    def _work():
        from ops.block_ops import duty_committee_for_epoch
        from ops.mining_ops import epoch_of
        try:
            e = int(q_epoch) if q_epoch is not None else epoch_of(memserver.latest_block["block_number"])
        except (TypeError, ValueError):
            return {"error": "bad epoch"}
        try:
            seats = duty_committee_for_epoch(e)
        except Exception:
            seats = {}                       # beacon anchor unavailable -> empty (no committee derivable)
        out = {"epoch": e, "seats": seats}
        if addr:
            out["in_committee"] = addr in seats
            out["seats_of"] = seats.get(addr, 0)
        return out
    out = await asyncio.to_thread(_work)
    return _resp(out, status=400 if isinstance(out, dict) and out.get("error") else 200)


async def get_dividend_inflow(request):
    """GET /get_dividend_inflow?epoch=E: the TOTAL DIVIDEND_POOL inflow credited during epoch E — the
    deterministic, epoch-bound amount the execution node distributes over weights_at_epoch(E). 400 on a bad
    epoch. Rate-limited 60/min per IP."""
    if _rate_limited(request, 60):
        return _RL()
    try:
        e = int(request.query.get("epoch", ""))
    except (TypeError, ValueError):
        return _resp({"error": "bad epoch"}, status=400)
    def _work():
        from ops.kv_ops import dividend_inflow_get
        return {"epoch": e, "inflow": dividend_inflow_get(e)}
    return _resp(await asyncio.to_thread(_work))


async def settle_chain_inputs(request):
    """GET /settle_chain_inputs?sc=S&cursor=C: every L1 chain input a Stwo settlement of the span (S, C] is judged with
    (ops/settle_chain.l1_inputs_doc: the reveals behind every readable beacon, the accrual inputs, the block hashes of
    every BHASH window, and `refused` below EXEC_CARRY_ROOT_HEIGHT; the dividend carry is no L1 input — `div_carry` is
    always null — it is the span's pre-root record). READ-ONLY: the G8 shadow run (tools/settle_b2_shadow.py) derives the
    Chain from it and compares it with the exec node's own bookkeeping, without opening this node's database. The span is
    bounded (4 * SETTLE_PROOF_MAX_SPAN) and the reply is ~65 bytes per held block hash. Rate-limited 20/min per IP."""
    if _rate_limited(request, 20):
        return _RL()
    from protocol import SETTLE_PROOF_MAX_SPAN
    try:
        sc, cur = int(request.query.get("sc", "")), int(request.query.get("cursor", ""))
    except (TypeError, ValueError):
        return _resp({"error": "bad sc/cursor"}, status=400)
    if not (0 <= sc < cur <= sc + 4 * SETTLE_PROOF_MAX_SPAN):
        return _resp({"error": f"need 0 <= sc < cursor <= sc + {4 * SETTLE_PROOF_MAX_SPAN}"}, status=400)

    def _work():
        from ops.settle_chain import l1_inputs_doc
        return l1_inputs_doc(sc, cur)
    return _resp(await asyncio.to_thread(_work))


async def get_settled(request):
    """GET /get_settled[?ns=]: the canonical SETTLED execution-layer checkpoint {ns, exec_cursor, state_root}
    for namespace `ns` (default DEFAULT_NS) — the state the bonded quorum has attested; what exec nodes and
    bridges treat as L1-enforced."""
    from protocol import DEFAULT_NS, valid_namespace
    ns = _q(request, "ns", DEFAULT_NS)
    if not valid_namespace(ns):
        return _resp({"error": "invalid ns"}, status=400)
    def _work():
        """Read the latest settled checkpoint for the namespace (worker thread)."""
        from ops.settlement_ops import latest_settled
        cursor, root = latest_settled(ns)
        return {"ns": ns, "exec_cursor": cursor, "state_root": root}
    return _resp(await asyncio.to_thread(_work))


async def unshield_claimed(request):
    """GET /unshield_claimed?addr=&nonces=1,2,3: which of the address's unshield exits L1 has already released (the burned
    (addr, nonce) nullifier, kv_ops.shield_nullifier_exists). The exec node lists every exit it ever recorded — it never
    learns that L1 released one — so a wallet that claimed from that list alone re-sent a refused claim for every past
    exit on every render and then told its user "still settling" (loopback walk 2026-10-12). At most 500 nonces."""
    addr = _q(request, "addr", "") or ""
    nonces = [n for n in (_q(request, "nonces", "") or "").split(",") if n][:500]
    if not addr or not all(n.isdigit() and len(n) <= 20 for n in nonces):
        return _resp({"error": "addr and nonces (decimal, comma-separated) are required"}, status=400)
    from ops import kv_ops
    claimed = await asyncio.to_thread(lambda: [n for n in nonces if kv_ops.shield_nullifier_exists(addr, n)])
    return _resp({"addr": addr, "claimed": claimed})


async def resolve_alias(request):
    """GET /resolve_alias?name=: alias -> owner address; input is lowercased (registry names are
    all-lowercase) and owner is null when unregistered."""
    from ops import alias_ops, kv_ops
    name = _q(request, "name", "").strip().lower()   # registry names are all-lowercase
    owner = await asyncio.to_thread(alias_ops.resolve_alias, name)
    listing = await asyncio.to_thread(kv_ops.alias_listing_get, name) if owner else None
    # owner is None when the alias is unregistered; `price` (raw) while it is for sale on the alias market (#221)
    return _resp({"name": name, "owner": owner, "price": int(listing[1]) if listing else None})


async def alias_listings(request):
    """GET /alias_listings: every name for sale on the alias market (issue #221) — [{name, seller, price}] by name, at
    most 500. A listing lives only while its seller owns the name (kv_ops alias_listings)."""
    if _rate_limited(request, 120):
        return _RL()
    from ops import kv_ops
    rows = await asyncio.to_thread(kv_ops.alias_listings, 500)
    return _resp({"listings": [{"name": n, "seller": a, "price": p} for n, a, p in rows]})


async def suggest(request):
    """GET /suggest?q=: the explorer's search-box completions — aliases and account addresses starting with `q`
    (kv_ops.suggest: two LMDB prefix seeks, O(results), cheap per keystroke). Read-only."""
    if _rate_limited(request, 600):                     # a fast typist with a 150 ms debounce stays well under this
        return _RL()
    from ops import kv_ops
    return _resp(await asyncio.to_thread(kv_ops.suggest, _q(request, "q", "")))


async def msig_address(request):
    """GET /msig_address?threshold=&members=: derive the M-of-N multisig address for a descriptor
    (members comma-separated, any order — canonicalized by sorting). Pure function over the inputs
    (nothing is registered on-chain); clients can compute the same locally, this is a convenience/
    cross-check endpoint. Returns the canonical descriptor + address, 400 on a bad descriptor."""
    from ops import multisig_ops
    try:
        threshold = int(_q(request, "threshold", "0"))
        members = sorted(m.strip().lower() for m in _q(request, "members", "").split(",") if m.strip())
        multisig_ops.validate_descriptor({"threshold": threshold, "members": members})
        return _resp({"threshold": threshold, "members": members,
                      "address": multisig_ops.multisig_address(threshold, members)})
    except Exception as e:
        return _resp({"error": str(e)}, status=400)


async def aliases_of(request):
    """GET /get_aliases_of?address=: every alias name owned by the address (defaults to this node's own)."""
    from ops import kv_ops
    addr = _q(request, "address", memserver.address)
    names = await asyncio.to_thread(kv_ops.aliases_of, addr)
    return _resp({"address": addr, "aliases": names})


async def get_htlc(request):
    """GET /get_htlc?id=: one HTLC (cross-chain atomic swap) by id (the lock tx's txid); htlc is null when unknown."""
    # A single HTLC (cross-chain atomic swap) by id (== the lock tx's txid), or null if unknown.
    from ops import kv_ops
    hid = _q(request, "id", "")
    doc = await asyncio.to_thread(kv_ops.htlc_get, hid)
    return _resp({"id": hid, "htlc": doc})


async def htlcs(request):
    """GET /htlcs?address=: all HTLCs, optionally filtered to those where `address` is sender or
    claimant (a wallet's own swaps). Full-set read — rate-limited 60/min per IP."""
    # All HTLCs, optionally filtered to those where `address` is the sender OR claimant (the wallet's swaps).
    if _rate_limited(request, 60):
        return _RL()
    from ops import kv_ops
    addr = _q(request, "address")
    allh = await asyncio.to_thread(kv_ops.htlc_all)
    if addr:
        allh = {i: d for i, d in allh.items() if d.get("sender") == addr or d.get("claimant") == addr}
    return _resp({"htlcs": allh})


async def held(request):
    """GET /held?address=: the transfers held for or by `address` (protocol.py "DELAYED, CANCELLABLE TRANSFERS") —
    [{txid, at, sender, recipient, amount}] by release height, `at` being the block that pays it, so the wallet can say
    when (against the tip it already reads from /status) and offer the sender its Cancel. Rate-limited 60/min per IP; bounded by what is held (a day at most)."""
    if _rate_limited(request, 60):
        return _RL()
    from ops import kv_ops
    addr = _q(request, "address")
    rows = await asyncio.to_thread(kv_ops.hold_rows)
    out = [{"txid": t, "at": h, "sender": r[0], "recipient": r[1], "amount": int(r[2])} for h, t, r in rows
           if not addr or addr in (r[0], r[1])]
    return _resp({"held": out})


def _invite_doc(iid, rec):
    """One invite record as the wallet reads it. A reusable invite (protocol.py "THE REFERRAL TREE") has SIX fields and
    names them itself — zipping it against the single-use names would label `remaining` the claimant. `short_id` is
    what a printed sticker shows."""
    from protocol import REFERRAL_TREE_SHORT_ID
    if rec is None:
        return None
    if len(rec) == 6:
        doc = dict(zip(("sender", "gift", "expiry", "status", "remaining", "claimed"), rec))
        doc.update(reusable=True, amount=int(rec[1]))                    # amount: what one claim pays, as a single-use one
    else:
        doc = dict(zip(("sender", "amount", "expiry", "status", "claimant"), rec))
        doc["reusable"] = False
    doc["short_id"] = str(iid)[:REFERRAL_TREE_SHORT_ID]
    return doc


async def get_invite(request):
    """GET /invite?id=: one funded invite (protocol.py "FUNDED INVITE LINKS") — {id, invite: {sender, amount, expiry,
    status, claimant} or, reusable, {sender, gift, amount, expiry 0, status, remaining, claimed}, with short_id | null,
    tip}. The newcomer's wallet reads it to say who invited them and what is waiting."""
    from ops import kv_ops
    iid = _q(request, "id", "")
    rec = await asyncio.to_thread(kv_ops.invite_get, iid) if iid else None
    doc = _invite_doc(iid, rec)
    out = {"id": iid, "invite": doc, "tip": memserver.latest_block["block_number"]}
    me = _q(request, "me", "")
    if me:
        # ONE GIFT AN IDENTITY (protocol.py "THE REFERRAL TREE"): a sticker has no claimant field, so the newcomer's wallet
        # learns here that its claim landed (got_this) — or that this identity already took its one gift elsewhere and a
        # claim would be refused (gift_used)
        took = await asyncio.to_thread(kv_ops.invite_claimed_get, me)
        out.update(gift_used=took is not None, got_this=took is not None and took == iid)
    return _resp(out)


async def invites(request):
    """GET /invites?address=: the invites `address` funded (its "your invites" list, and the refunds its wallet owes
    itself after expiry). Full-set read — rate-limited 60/min per IP."""
    if _rate_limited(request, 60):
        return _RL()
    from ops import kv_ops
    addr = _q(request, "address")
    allv = await asyncio.to_thread(kv_ops.invite_all)
    out = {i: _invite_doc(i, r) for i, r in allv.items() if not addr or r[0] == addr}
    return _resp({"invites": out, "tip": memserver.latest_block["block_number"]})


async def referral_links(request):
    """GET /referral_links?since=<height>: every referral link written from that height — [{newcomer, referrer, height}]
    by height, at most 1000. A link exists only for a fresh device's FIRST attested registration (account_ops
    referral_to_write), which is what the invite-and-earn payer (scripts/posts_server.py) pays the referrer for. Read-only."""
    if _rate_limited(request, 60):
        return _RL()
    try:
        since = max(0, int(_q(request, "since", "0")))
    except ValueError:
        return _resp({"error": "since must be a height"}, status=400)
    from ops import kv_ops
    rows = await asyncio.to_thread(kv_ops.referral_links_since, since, 1000)
    return _resp({"since": since, "links": [{"newcomer": n, "referrer": r, "height": h} for n, r, h in rows]})


async def referrals(request):
    """GET /referrals?address=: who `address` named as its referrer ({address, since_height} or null) and the
    identities that named it — each with its window (until_epoch) and whether it is inside it and present now, which
    is when the referrer earns REFERRAL_SHARE / REFERRAL_SCALE of its dividend weight (protocol.py "REFERRALS").
    Rate-limited 30/min per IP (it reads the open registry)."""
    if _rate_limited(request, 30):
        return _RL()
    addr = _q(request, "address")
    if not addr:
        return _resp({"error": "address required"}, status=400)
    def _work():
        from ops import kv_ops
        from ops.mining_ops import epoch_of
        from ops.account_ops import get_open_registry
        from protocol import (REFERRAL_EPOCHS, REFERRAL_SCALE, REFERRAL_SHARE, EPOCH_LENGTH, REFERRAL_TREE_HEIGHT,
                              REFERRAL_TREE_SCALE, REFERRAL_TREE_FIRST, REFERRAL_TREE_DEPTH, REFERRAL_TREE_SHORT_ID)
        tip = memserver.latest_block["block_number"]
        epoch = epoch_of(tip)
        mine = kv_ops.referral_get(addr)
        rows = kv_ops.referrals_by(addr)
        present = set(get_open_registry(epoch))
        tree = tip >= REFERRAL_TREE_HEIGHT

        def sticker(who):
            # the sticker that brought `who`, when it is one of this referrer's (an invite claimed after the tree gate):
            # its id is printed on the sticker, so "which sticker brought whom" can be read off the list
            iid = kv_ops.invite_claimed_get(who)
            rec = kv_ops.invite_get(iid) if iid else None
            return iid[:REFERRAL_TREE_SHORT_ID] if rec and rec[0] == addr else None

        referred = []
        for who, h in rows:
            start = int(h) // EPOCH_LENGTH
            referred.append({"address": who, "since_height": int(h), "until_epoch": start + REFERRAL_EPOCHS,
                             "in_window": start <= epoch < start + REFERRAL_EPOCHS, "present": who in present,
                             "invite": sticker(who)})
        # THE TREE BELOW: identities per level (level 1 = `referred`), bounded — a walk of the referral rows, read-only
        children = kv_ops.referral_children() if tree else {}
        downline, frontier, seen = [], [w for w, _h in rows], {addr}
        for _level in range(REFERRAL_TREE_DEPTH if tree else 0):
            frontier = [w for w in frontier if w not in seen]
            if not frontier:
                break
            seen.update(frontier)
            downline.append(len(frontier))
            if len(seen) > 5000:
                break                                           # a display count, not consensus: stop on a huge tree
            frontier = [w2 for w in frontier for w2 in children.get(w, ())]
        share = [REFERRAL_TREE_FIRST, REFERRAL_TREE_SCALE] if tree else [REFERRAL_SHARE, REFERRAL_SCALE]
        return {"address": addr, "referrer": None if mine is None else {"address": mine[0], "since_height": mine[1]},
                "referred": referred, "share": share, "window_epochs": REFERRAL_EPOCHS,
                # the halving tree (protocol.py "THE REFERRAL TREE"): level k pays share[0] >> (k - 1) of share[1]
                "tree": {"active": tree, "from_height": REFERRAL_TREE_HEIGHT, "depth": REFERRAL_TREE_DEPTH,
                         "first": REFERRAL_TREE_FIRST, "scale": REFERRAL_TREE_SCALE},
                "downline": downline, "claimed_gift": kv_ops.invite_claimed_get(addr) is not None,
                # active_from: REFERRAL_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9). The wallet offers invite
                # creation only while tip >= active_from, so it stays 1 — the chain refuses an invite at height 0.
                "active_from": 1, "tip": tip, "epoch": epoch, "self_present": addr in present}
    return _resp(await asyncio.to_thread(_work))


# ONE cache-busting scheme (2026-10-10, ops/static_versions.py): every /static reference in a served page or module is
# rewritten to ?v=<the referenced file's content hash, including its own rewritten imports>, and a URL is immutable only
# while its v names the current bytes. It replaced four overlapping schemes — a JS-wide mtime epoch stamped here,
# md5 literals written into sources by merge_games.py, hand labels (?v=mlkem / ?v=ratchet2 / ?v=1) and interface.js's
# HW_STAMP — under which vendor/nado-crypto.js loaded under TWO URLs (two module instances) and noble-secp256k1.js?v=1
# was served immutable for a year. Never hand-write a ?v= in static/: the server swallows it, and
# tests/test_static_versions.py refuses it in source.
from ops.static_versions import StaticVersions as _StaticVersions, cache_control as _static_cache_control
# INVARIANT: a served module's version covers the /protocol.js stamp it carries, because the stamp is applied to the
# module's bytes BEFORE they are versioned — so an importer's URL moves when the constants do.
_static_versions = _StaticVersions(_STATIC_DIR, js_transform=lambda raw: _stamp_protocol_import(raw))


def _etag_matches(request, etag):
    return etag in (t.strip() for t in request.headers.get("If-None-Match", "").split(","))


_CSP_BY_VER = {}                 # page version -> its Content-Security-Policy (page_csp)


async def _html_response(request, full):
    """Serve an HTML file with version-stamped asset references, a strong ETag (its version — a hash of the stamped
    body) and revalidation caching (no-cache = store + ask; a 304 answers the ask in one small round trip). The
    versioning runs in a worker thread so a cold page never blocks the event loop."""
    got = await asyncio.to_thread(_static_versions.get, full)
    if got is None or got[0] is None:
        return web.Response(status=404, text="Not found")
    body, ver = got
    etag = '"' + ver + '"'
    # X-Frame-Options/frame-ancestors: the wallet must NEVER be framed — the exec_sign / forum-login confirm is
    # the only human gate, and a header-delivered frame denial defeats clickjacking of it (a <meta> CSP cannot).
    # script-src: only this page's own inline code (sha256 of the stamped body) + same-origin + WASM (static_versions
    # page_csp, audit #22). Memoised per version: the version IS a hash of the body, so it names the policy exactly.
    csp = _CSP_BY_VER.get(ver)
    if csp is None:
        from ops.static_versions import page_csp
        csp = _CSP_BY_VER[ver] = page_csp(body)
        if len(_CSP_BY_VER) > 512:
            _CSP_BY_VER.pop(next(iter(_CSP_BY_VER)))
    headers = {"Cache-Control": "no-cache", "ETag": etag, "Access-Control-Allow-Origin": "*",
               "X-Frame-Options": "DENY", "Content-Security-Policy": csp}
    if _etag_matches(request, etag):
        return web.Response(status=304, headers=headers)
    return web.Response(body=body, content_type="text/html", charset="utf-8", headers=headers)


_STATIC_SECRET_NAMES = re.compile(r"^(keys\.dat|nado-identity.*\.json|.*\.(key|pem|p12|pfx))$", re.I)


def _static_secret(full):
    """True for a file under static/ that must never be served, whatever its path. FOUND LIVE 2026-09-27: the TPM
    enrolment helper writes its signing identity (a private key) as nado-identity.json BESIDE ITSELF, and a run from
    static/ left one there on 2026-09-11 — served to the internet with HTTP 200 for 16 days. Three rules, any one
    refuses: a dotfile; a key-material name; and a file its owner made unreadable to others (mode without o+r) —
    which is how a program writes a secret, and which no file meant for download has (the helpers are 0755)."""
    base = os.path.basename(full)
    if base.startswith(".") or _STATIC_SECRET_NAMES.match(base):
        return True
    try:
        return not (os.stat(full).st_mode & 0o004)
    except OSError:
        return True


async def static_handler(request):
    """GET /static/{path}: serve a file from static/ with open CORS. HTML goes through _html_response. A .js module is
    served with its references rewritten to their content versions (ops/static_versions.py); everything else streams
    as is. Cache rule: ?v= equal to the file's CURRENT version -> immutable for a year (browser and CDN edge); any other
    ?v= or none -> no-cache with the version as ETag, so a stale or hand-written URL can never pin old bytes.
    Path-traversal contained: the normpath'd target must stay under _STATIC_DIR or it 404s."""
    rel = request.match_info.get("path", "")
    full = os.path.normpath(os.path.join(_STATIC_DIR, rel))
    if not (full == _STATIC_DIR or full.startswith(_STATIC_DIR + os.sep)) or not os.path.isfile(full):
        return web.Response(status=404, text="Not found")
    if _static_secret(full):                 # 404, not 403: never confirm that a secret is there
        return web.Response(status=404, text="Not found")
    if full.endswith(".html"):
        return await _html_response(request, full)
    got = await asyncio.to_thread(_static_versions.get, full)
    if got is None:
        return web.Response(status=404, text="Not found")
    body, ver = got
    etag = '"' + ver + '"'
    headers = {"Cache-Control": _static_cache_control(request.query.get("v", ""), ver), "ETag": etag,
               "Access-Control-Allow-Origin": "*"}
    if _etag_matches(request, etag):
        return web.Response(status=304, headers=headers)
    if body is not None:                     # a module whose references were rewritten (or that has none)
        ctype = "text/css" if full.endswith(".css") else "application/javascript"      # a stylesheet's url()s are stamped too
        return web.Response(body=body, content_type=ctype, charset="utf-8", headers=headers)
    if full.endswith(".woff2"):              # aiohttp's own table has no fonts: it said application/octet-stream
        headers["Content-Type"] = "font/woff2"
    return web.FileResponse(full, headers=headers)


# GET /protocol.js and /protocol.json (2026-10-10, ops/client_protocol.py): protocol.CLIENT_EXPORTS rendered from the
# module THIS process runs, so a browser client imports the constants instead of carrying hand-made copies that drifted
# (FINALITY_DEPTH 12 vs 45, TX_INCLUSION_DELAY 2 vs 8, auto-bond default 80 vs 99). Rendered in memory, never written
# into the tree (a tracked build product at its generated path once bricked the fleet fast-forward). No new trust: the
# wallet and the games are served by this same relay, which already supplies their code, balances and fee targets.
# CACHING: every served .js that imports "/protocol.js" is rewritten to "/protocol.js?v=<hash of the rendered body>"
# (_stamp_protocol_import below, applied by the static versioner before it hashes the module), and a request carrying the CURRENT hash is immutable for a year — the URL changes
# exactly when the values do, i.e. after a protocol.py commit restarts the node. An unstamped or stale-stamped request
# (the website's cross-origin import, an old cached importer) gets no-cache + a strong ETag, so it revalidates in one
# small round trip and can never pin an old value. CORS is open: nadochain.com's /emission imports it cross-origin.
_PROTOCOL_IMPORT_RE = re.compile(rb'((?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)["\'])/protocol\.js(?:\?v=[A-Za-z0-9_.-]*)?(["\'])')


def _stamp_protocol_import(js_bytes):
    """Rewrite `from "/protocol.js"` (and import("/protocol.js")) in a served .js to the content-hash stamped URL. The
    static body cache needs no extra key: the hash is fixed for the life of the process."""
    from ops.client_protocol import rendered
    v = rendered()[2].encode()
    return _PROTOCOL_IMPORT_RE.sub(lambda m: m.group(1) + b"/protocol.js?v=" + v + m.group(2), js_bytes)


def _protocol_response(request, body, content_type):
    from ops.client_protocol import rendered
    ver = rendered()[2]
    etag = '"' + ver + '"'
    headers = {"Cache-Control": "public, max-age=31536000, immutable" if request.query.get("v") == ver else "no-cache",
               "ETag": etag, "Access-Control-Allow-Origin": "*"}
    if etag in (t.strip() for t in request.headers.get("If-None-Match", "").split(",")):
        return web.Response(status=304, headers=headers)
    return web.Response(body=body, content_type=content_type, charset="utf-8", headers=headers)


async def protocol_js(request):
    """GET /protocol.js: protocol.CLIENT_EXPORTS as an ES module (`export const NAME = value;`)."""
    from ops.client_protocol import rendered
    return _protocol_response(request, rendered()[0], "application/javascript")


async def protocol_json(request):
    """GET /protocol.json: the same names and values as JSON (integers above 2^53 - 1 as decimal strings)."""
    from ops.client_protocol import rendered
    return _protocol_response(request, rendered()[1], "application/json")


async def favicon(request):
    """GET /favicon.ico: the icon from graphics/, or 404 if absent."""
    p = os.path.join(_HERE, "graphics", "favicon.ico")
    return web.FileResponse(p) if os.path.isfile(p) else web.Response(status=404)


async def robots_txt(request):
    """GET /robots.txt: allow-all + the shared sitemap. The node answers this for EVERY domain that
    fronts it (get.nadochain.com and all the game subdomains), and the sitemap reference is what makes
    nadochain.com/sitemap.xml's cross-host entries valid for crawlers (sitemaps.org cross-submits)."""
    return web.Response(text="User-agent: *\nAllow: /\n\nSitemap: https://nadochain.com/sitemap.xml\n",
                        content_type="text/plain")


# --- off-chain messaging (doc/messaging.md): a gossiped, ephemeral, E2E-encrypted message pool. The node
#     is a BLIND relay — it stores/serves opaque ciphertext and only gates on shape/size/PoW + a REGISTERED
#     sender with a valid ML-DSA signature. It never decrypts, and none of this touches consensus. --------
def _msg_is_registered(address):
    """True when `address` is a registered on-chain account — the message pool's spam-admission gate
    (only identities that proved a device may post). Never raises."""
    try:
        acc = get_account(address, create_on_error=False)
        return bool(acc) and acc.get("registered", 0) == 1
    except Exception:
        return False


def _msg_verify_sig(public_key, sender, env):
    """proof_sender binds the pubkey to the sender address; then the ML-DSA sig must verify over the
    signing digest (every envelope field except `sig`). Same verify() the tx path uses."""
    from ops.message_pool import signing_digest
    try:
        from ops.auth_ops import key_authorized
        if not public_key or not key_authorized(public_key, sender):
            return False
        # the key's own scheme (EVERY SCHEME FOR EVERY SURFACE): key_authorized bound it to the sender under it
        return _verify_with_key(signed=env.get("sig", ""), public_key=public_key,
                                message=_mldsa_unhex(signing_digest(env)))
    except Exception:
        return False


def _prekey_verify_sig(public_key, address, bundle):
    """Prekey-bundle authenticity: the pubkey must bind to `address` (proof_sender) and the ML-DSA sig
    must verify over the bundle's signing digest. False (never raises) on any failure."""
    from ops.message_pool import prekey_signing_digest
    try:
        from ops.auth_ops import key_authorized
        if not public_key or not key_authorized(public_key, address):
            return False
        return _verify_with_key(signed=bundle.get("sig", ""), public_key=public_key,
                                message=_mldsa_unhex(prekey_signing_digest(bundle)))
    except Exception:
        return False


async def post_message(request):
    """POST /message: submit an opaque E2E-encrypted envelope to the gossiped off-chain message pool.
    The node is a blind relay: admission checks shape/size/PoW plus a REGISTERED sender with a valid
    ML-DSA signature (size-bounded decode via unpack_tx) — it never decrypts. Returns {result, reason,
    id}; 403 on rejection, 429 over the 30/min IP rate limit."""
    # A LINKED PEER relays gossip (#220): it gets a larger but FINITE bucket, like /submit_transaction — becoming a peer
    # is permissionless, so never an unconditional bypass; every relayed envelope still pays its PoW and signature.
    ip = _ip(request)
    if _rate_limited(request, 600 if ip in memserver.peers else 30):
        return _RL()
    def _work(body):
        """Decode + pool-admit the envelope (worker thread); a first-sight admission is pushed on to our peers."""
        try:
            env = unpack_tx(body)
            ok, why, mid = memserver.message_pool.add_message(
                env, get_timestamp_seconds(), _msg_is_registered, _msg_verify_sig)
            # ONLY a first sight is forwarded: a "duplicate" is ok=True as well, and re-pushing it never terminates
            if newly_admitted(ok, why):
                memserver.enqueue_message_gossip(env, exclude_ip=ip)
            return {"result": ok, "reason": why, "id": mid}, (200 if ok else 403)
        except Exception as e:
            return f"Error: {e}", 403
    body = await request.read()
    if len(body) > 262144:                      # 256 KiB: the pool caps a message at 16 KiB; reject
        return _resp("message too large", status=413)   # oversized bodies BEFORE the json.loads blow-up
    out, code = await asyncio.to_thread(_work, body)
    return _resp(out, status=code)


async def get_tags(request):
    """GET /tags?since=: message-pool recipient tags newer than pool cursor `since`, plus the current
    cursor — the poll clients use to notice mail without revealing who they are. Rate-limited 120/min."""
    if _rate_limited(request, 120):
        return _RL()
    try:
        since = int(_q(request, "since", "0") or 0)
    except Exception:
        since = 0
    def _work():
        """Snapshot tags + cursor (worker thread)."""
        mp = memserver.message_pool
        return {"tags": mp.list_tags(since_seq=since), "cursor": mp.cursor()}
    return _resp(await asyncio.to_thread(_work))


async def get_message(request):
    """GET /message?id=: one opaque ciphertext envelope by id; 404 when unknown or expired."""
    mid = _q(request, "id", "")
    env = await asyncio.to_thread(memserver.message_pool.get_message, mid)
    if env is None:
        return _resp("Not found", status=404)
    return _resp({"message": env})


async def post_msg_key(request):
    """POST /msg_key: publish a signed ML-KEM prekey bundle to the pool (legacy path — the on-chain
    fee-exempt `msgkey` tx is preferred). Same registered-sender + signature gating as messages;
    rate-limited 20/min per IP."""
    if _rate_limited(request, 20):
        return _RL()
    def _work(body):
        """Decode + pool-admit the prekey bundle (worker thread)."""
        try:
            bundle = unpack_tx(body)
            ok, why = memserver.message_pool.add_prekey(bundle, _msg_is_registered, _prekey_verify_sig)
            return {"result": ok, "reason": why}, (200 if ok else 403)
        except Exception as e:
            return f"Error: {e}", 403
    body = await request.read()
    if len(body) > 262144:                      # 256 KiB: the pool caps a prekey at 32 KiB; reject
        return _resp("prekey too large", status=413)     # oversized bodies BEFORE the json.loads blow-up
    out, code = await asyncio.to_thread(_work, body)
    return _resp(out, status=code)


async def get_msg_key(request):
    """GET /msg_key?address=: the recipient's ML-KEM-768 messaging pubkey — the on-chain `kem_pub`
    account field first (consensus state, never wiped), the legacy off-chain prekey pool as fallback;
    404 when neither exists. The response's `source` field says which path served it."""
    addr = _q(request, "address", "")
    def _work():
        """Chain-first kem_pub lookup with pool fallback (worker thread)."""
        # ON-CHAIN FIRST: the recipient's ML-KEM-768 messaging pubkey is bound to their identity by the
        # fee-exempt `msgkey` tx (schemaless account field `kem_pub`) — consensus state, on every node, never
        # wiped, no pre-publish/wallet-open needed. Fall back to the legacy off-chain prekey pool if absent.
        acc = get_account(addr, create_on_error=False)
        if acc and acc.get("kem_pub"):
            return {"kem_pub": acc["kem_pub"], "address": addr, "source": "chain"}, 200
        bundle = memserver.message_pool.get_prekey(addr)
        if bundle is not None:
            return {"bundle": bundle, "source": "pool"}, 200
        return "Not found", 404
    out, code = await asyncio.to_thread(_work)
    return _resp(out, status=code)


# Deep-linkable interface URLs — /aliases, /messages, /send, … serve the SAME single-page interface, so a
# shared link like https://get.nadochain.com/aliases opens straight on that tab (the client reads the path).
_TAB_PATHS = ("wallet", "send", "receive", "aliases", "stake", "quorum", "multisig", "messages",
              "history", "rich", "stats", "swap", "shield", "settlement", "rollup", "explore", "settings")


async def interface_page(request):
    """Serve the single-page interface for the deep-linkable tab paths (/wallet, /send, /aliases, ...)."""
    return await _html_response(request, os.path.join(_HERE, "static", "interface.html"))


async def invariants_report(request):
    """GET /invariants: the node's latest CONSERVATION reconciliation (ops/invariants.py) — supply vs total
    emission, and every escrow vs what the exec layer says it owes. Read-only, permissionless, cached by the
    core loop's periodic duty (never recomputed per request; it scans the account table).

    `ok: false` means coins exist that nothing backs, or an escrow is short — the operator's signal to stop
    trusting balances until it is explained. Deliberately NOT consensus: nothing reads this but humans, so a
    node reporting a violation still follows the chain (a detector that halted the chain on a false positive
    would be worse than the bug it hunts). `null` before the first check completes."""
    return _resp(memserver.invariant_report or {"ok": None, "note": "no reconciliation yet"})


async def rollback_stats_report(request):
    """GET /rollback_stats?days=: per-UTC-day count of blocks THIS node reverted in reorgs, plus that
    day's max reorg depth (deepest single reorg run) (ops/rollback_stats.py — node-local telemetry,
    not consensus: each peer answers its own history). Dense oldest-first [{date, count, depth}] series
    ending today, zero-filled so calm days chart as real zeros (depth null on days that predate depth
    tracking). Feeds the wallet Stats tab's reorgs-per-day trend chart. `days` clamps to [1, 365],
    default 30."""
    try:
        days = max(1, min(365, int(request.query.get("days", "30"))))
    except ValueError:
        days = 30
    from ops import rollback_stats
    return _resp({"tz": "UTC", "days": await asyncio.to_thread(rollback_stats.daily_counts, days)})


async def state_health(request):
    """GET /state_health: this node's L1 consensus state fingerprint — the committed l1_state_root plus a
    PER-SUB-DB root breakdown {db: [root, rows]} (snapshot_ops.per_db_roots) at the current tip, with the L2
    settled (exec_cursor, exec_root) and tip/finalized heights. Pure DIAGNOSTIC, no consensus effect: an
    external watcher polls this on several peers and, when two disagree at the same height, sees WHICH sub-DB
    diverged in one shot instead of inferring a fork from block hashes (the betanet-8 wedge took a replay
    harness to localize to the meta DB — this endpoint is that harness, live). Rate-limited like other reads."""
    if _rate_limited(request, 6):        # two full-state walks are expensive; this is a diagnostic, not a poll target
        return _RL()
    def _snap():
        from ops.snapshot_ops import state_fingerprint
        from ops.settlement_ops import settled_header_commitment
        lb = memserver.latest_block or {}
        # ONE state walk for BOTH the root and its per-DB breakdown (state_fingerprint), so the two can never
        # describe different heights — a torn pair would false-alarm the very divergence watch this serves.
        root, per_db = state_fingerprint()
        cur, exec_root = settled_header_commitment()
        return {"tip": lb.get("block_number"), "tip_hash": lb.get("block_hash"),
                "finalized_height": memserver.finalized_height,
                "l1_state_root": root,
                "per_db": {n: [r, c] for n, (r, c) in per_db.items()},
                "exec_cursor": cur, "exec_root": exec_root}
    return _resp(await asyncio.to_thread(_snap))


async def treasury_history_report(request):
    """GET /treasury_history?limit=: the DURABLE governance archive — every treasury payout that actually
    executed on this chain, newest first, plus per-recipient totals (who received how much, how often).

    Derived from `treasury_execute` TRANSACTIONS in blocks, which are permanent, rather than from the
    `treasury_proposals` display index the Quorum tab reads: that index drops expired proposals, caps at
    50, and is excluded from the state root, so it can differ between nodes and is not a record of
    anything. `start_height` says where THIS node's view begins — a snapshot-synced node has no blocks
    below its checkpoint, so it archives forward from there. Rate-limited 60/min per IP."""
    if _rate_limited(request, 60):
        return _RL()
    from ops import treasury_history
    limit = _qint(request, "limit", 200)
    return _resp(await asyncio.to_thread(treasury_history.report, limit))


# ONE MCP FOR THE WHOLE OF NADO (#229; ops/mcp_api.py, doc/mcp.md). POST /mcp: JSON-RPC 2.0, Streamable HTTP with JSON
# responses, no session — read-only. Every tool reads a public endpoint over loopback with the caller's IP forwarded
# (X-Forwarded-For), so each caller meets the endpoint's own per-IP limit and a forwarded request is never "local"
# (_is_local_request). GET /mcp says how to connect. INVARIANT: no tool here may write, sign, or read private data.
_MCP_POST_MAX = 65_536


def _mcp_ctx(client_ip):
    import urllib.parse as _up
    import urllib.request as _ur
    from ops import mcp_api
    hdr = {"X-Forwarded-For": client_ip or "unknown", "Accept": "application/json", "User-Agent": "nado-mcp"}
    bases = {"node": f"http://127.0.0.1:{get_port()}", "exec": f"http://127.0.0.1:{_EXEC_PORT}",   # the exec node this node already talks to (_EXEC_PORT)
             "posts": "http://127.0.0.1:9178"}

    def get(path, params=None, base="node"):
        q = {k: v for k, v in (params or {}).items() if v is not None}
        url = bases[base] + path + ("?" + _up.urlencode(q) if q else "")
        with _ur.urlopen(_ur.Request(url, headers=hdr), timeout=15) as r:  # nosec B310 # loopback to this node's own services
            return json.loads(r.read().decode())

    def post(path, body, base="exec"):
        req = _ur.Request(bases[base] + path, data=json.dumps(body).encode(), headers=dict(hdr, **{"Content-Type": "application/json"}))
        with _ur.urlopen(req, timeout=15) as r:  # nosec B310 # loopback to this node's own exec node
            return json.loads(r.read().decode())

    def ext(url):
        with _ur.urlopen(_ur.Request(url, headers={"User-Agent": "nado-mcp", "Accept": "application/json"}), timeout=8) as r:  # nosec B310 # fixed https://forum.nadochain.com read (mcp_api.FORUM)
            return json.loads(r.read().decode())

    def read_js(name):
        try:
            with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "static", name + ".js"), encoding="utf-8") as f:
                return f.read()
        except OSError:
            return None
    from ops import mcp_content
    root = os.path.dirname(os.path.abspath(__file__))
    return {"get": get, "post": post, "ext": ext, "games": lambda: mcp_api.apps_from(read_js),
            "content": lambda: mcp_content.index(root, mcp_api.APPS), "root": root}   # the site, app pages and docs, from this checkout


async def mcp_endpoint(request):
    """POST /mcp (JSON-RPC) and GET /mcp (how to connect). See _mcp_ctx above and ops/mcp_api.py."""
    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Mcp-Session-Id, MCP-Protocol-Version"}
    if request.method == "OPTIONS":
        return web.Response(status=204, headers=dict(cors, **{"Access-Control-Allow-Methods": "POST, GET, OPTIONS"}))
    if request.method == "GET":
        return web.json_response({"mcp": "POST JSON-RPC 2.0 here (Streamable HTTP, JSON responses, no session). Read-only: the "
                                  "whole of NADO — chain, accounts, aliases, staking, treasury, stats, contracts, tokens, games, "
                                  "the DEX, invite & earn, improvement proposals, and every page and doc of the domain.",
                                  "connect": "claude mcp add --transport http nado https://get.nadochain.com/mcp",
                                  "docs": "https://get.nadochain.com/static/api.html"}, status=405, headers=dict(cors, Allow="POST"))
    if _rate_limited(request, 120):
        return web.json_response({"jsonrpc": "2.0", "id": None, "error": {"code": -32000, "message": "rate limited — slow down"}},
                                 status=429, headers=cors)
    body = await request.read()
    if len(body) > _MCP_POST_MAX:
        return web.json_response({"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "request too large"}}, status=413, headers=cors)
    try:
        msg = json.loads(body.decode() or "null")
    except Exception:
        return web.json_response({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "parse error"}}, status=400, headers=cors)
    from ops import mcp_api
    ctx = _mcp_ctx(_ip(request))

    def _work():
        if isinstance(msg, list):
            outs = [mcp_api.handle(m, ctx) for m in msg[:20]]
            return [o for o in outs if o is not None]
        return mcp_api.handle(msg, ctx)
    out = await asyncio.to_thread(_work)
    if out is None or out == []:
        return web.Response(status=202, headers=cors)
    return web.json_response(out, headers=cors, dumps=lambda o: json.dumps(o, ensure_ascii=False))


# THE GUIDE ANSWERS QUESTIONS (#240): GET /guide says whether this node can answer (and its limits); POST /guide asks one
# question. The answer is made by ops/guide.py — a small model whose only tools are the read-only /mcp above — in a
# subprocess, so the event loop never waits on it. INVARIANT: nothing here signs, sends or reads a key; every refusal
# names its reason (offline / busy_hour / busy_day / full / busy / failed / bad) so the wallet can say it plainly.
_GUIDE_POST_MAX = 16_384


async def guide_endpoint(request):
    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type"}
    if request.method == "OPTIONS":
        return web.Response(status=204, headers=dict(cors, **{"Access-Control-Allow-Methods": "POST, GET, OPTIONS"}))
    from ops import guide
    cfg = get_config()
    ok = await guide.available(cfg)
    if request.method == "GET":
        return web.json_response(guide.status(ok), headers=cors)
    if not ok:
        return web.json_response({"error": "offline"}, status=503, headers=cors)
    body = await request.read()
    if len(body) > _GUIDE_POST_MAX:
        return web.json_response({"error": "bad", "message": "request too large"}, status=413, headers=cors)
    try:
        v = guide.check(json.loads(body.decode() or "null"))
    except Exception as e:
        return web.json_response({"error": "bad", "message": str(e)[:200]}, status=400, headers=cors)
    ip = _ip(request)
    try:
        guide.admit(ip)
        out = await guide.ask(v, ip, get_port(), cfg)
    except guide.Refused as r:
        return web.json_response({"error": r.code}, status=503 if r.code in ("offline", "failed") else 429, headers=cors)
    return web.json_response(out, headers=cors, dumps=lambda o: json.dumps(o, ensure_ascii=False))


async def daily_stats_report(request):
    """GET /daily_stats?days=: per-UTC-day network telemetry sampled by this node (ops/daily_stats.py):
    transactions + fees per day from the block walk, daily-peak peers/miners/mempool gauges. Node-local
    like /rollback_stats; days the sampler never observed are null, not zero (the chart shows "not
    measured", never "the network was empty"). `days` clamps to [1, the 400 days the node keeps], default 30 (#227: the
    Stats tab's ranges reach the whole history, and the long-term levels — supply, wallets, identities — ride along)."""
    try:
        from ops.daily_stats import _RETENTION_DAYS as _keep
        days = max(1, min(_keep, int(request.query.get("days", "30"))))
    except ValueError:
        days = 30
    from ops import daily_stats
    # LIVE consensus gauges ride along for the Stats headline chips: the tx-pool "volatility index"
    # (100 - mempool-hash agreement, the figure message_loop logs), upcoming-block-tx-set agreement,
    # and tip-hash agreement — null until the quorum forms (never a boot-artifact 0).
    formed = consensus.majority_block_hash is not None
    now = {"volatility": max(0, min(100, round(100 - consensus.transaction_hash_pool_percentage))) if formed else None,
           "up_agree": max(0, min(100, round(consensus.upcoming_block_hash_pool_percentage))) if formed else None,
           "tip_agree": max(0, min(100, round(consensus.block_hash_pool_percentage))) if formed else None}
    return _resp({"tz": "UTC", "now": now,
                  "days": await asyncio.to_thread(daily_stats.daily_counts, days)})


def _updates_disabled():
    """True when the operator opted out with "auto_update": false — the whole /update surface then goes
    dark (403 before any git subprocess runs): the node neither self-updates on remote request nor lets
    itself be used as a proxy to trigger anyone else. Config is read per-request, so flipping the flag
    takes effect without a restart. An unreadable config counts as NOT opted out (default posture)."""
    try:
        return get_config().get("auto_update", True) is False
    except Exception:
        faults.note()
        return False


async def update_node(request):
    """GET /update: ask this node to SELF-UPDATE — fast-forward onto origin/main of the official repo and
    restart its services when new code actually landed (ops/self_update.py has the full safety story).
    Callable by ANYONE — unless the operator set "auto_update": false, which disables this endpoint —
    because the caller controls only the WHEN, never the WHAT, and an already-current node
    answers up_to_date and does nothing. After a real update the node forwards the ping to its linked
    peers (the update WAVE) before its own restart, so one call updates the whole reachable fleet;
    current nodes do not re-forward, so the wave dies out on its own. ?wave=0 disables forwarding."""
    if _updates_disabled():
        return _resp({"status": "disabled", "reason": "auto_update=false in config — /update is disabled"},
                     status=403)
    result = await asyncio.to_thread(self_update.check_and_update, "remote")
    # busy / rate_limited: the kick is remembered, not dropped (self_update.queue_recheck)
    if self_update.queue_recheck(result):
        result = dict(result, queued_recheck=True)
    if result.get("status") == "updated" and request.query.get("wave", "1") != "0":
        peer_list = list(memserver.peers)

        async def _fan_out():
            await asyncio.gather(*(peer_http.fetch(p, get_config()["port"], "/update?wave=1", cap=MAX_CONTROL_BODY, timeout=3)
                                   for p in peer_list), return_exceptions=True)
        asyncio.create_task(_fan_out())
    return _resp(result)


async def update_peer(request):
    """GET /update_peer?target=<ip>: ask ONE KNOWN peer to self-update, proxied server-side (the browser
    can't reach a peer's plain-http /update from an https wallet page). Permissionless like /update — the
    caller controls only the WHEN. The target MUST be a currently-known peer (no arbitrary-host SSRF), and
    we do NOT cascade (?wave=0) so this button hits exactly the one node the user clicked. Disabled along
    with /update by "auto_update": false — an opted-out node is not an update-trigger proxy for anyone."""
    if _updates_disabled():
        return _resp({"status": "disabled", "reason": "auto_update=false in config — /update_peer is disabled"},
                     status=403)
    target = request.query.get("target", "")
    if target not in set(memserver.peers):
        return _resp({"status": "unknown_peer"}, status=400)
    try:
        _, body = await peer_http.fetch(target, get_config()["port"], "/update?wave=0", cap=MAX_CONTROL_BODY, timeout=10)
        return _resp(json.loads(body))
    except Exception as e:
        return _resp({"status": "unreachable", "error": str(e)[:120]}, status=502)


_DA_PROXY_PATHS = ("meta", "have", "shard", "get")
_EXEC_PORT = int(os.environ.get("NADO_EXEC_PORT", "9273"))


def _exec_local_get(path, timeout=5):
    """GET a JSON view from THIS host's exec node, or None (no exec node here is a normal configuration)."""
    import urllib.request as _rq
    try:
        with _rq.urlopen(f"http://127.0.0.1:{_EXEC_PORT}{path}", timeout=timeout) as r:  # nosec B310 # literal http:// to loopback; redirects guarded process-wide (ops/outbound_guard.py)
            return json.loads(r.read(4_000_000))
    except Exception:
        faults.note(expected=(OSError,))                                # no exec node here, or it is restarting
        return None


def _exec_local_da_publish(data: bytes):
    """POST bytes to THIS host's exec node /da/publish -> the commitment (raises when there is none)."""
    import urllib.request as _rq
    req = _rq.Request(f"http://127.0.0.1:{_EXEC_PORT}/da/publish", data=data, method="POST",
                      headers={"Content-Type": "application/octet-stream"})
    with _rq.urlopen(req, timeout=120) as r:  # nosec B310 # literal http:// to loopback; redirects guarded process-wide (ops/outbound_guard.py)
        return json.loads(r.read(1_000_000)).get("commitment")


def _stwo_relay_submit(tx):
    """The node's own field_transfer blob, merged and gossiped exactly as a user's /submit_transaction is."""
    output = memserver.merge_transaction(tx, user_origin=True)
    if should_gossip(output):
        memserver.enqueue_gossip(tx)
    return output


# THE STWO SPEND RELAY (ops/stwo_relay.py): ON BY DEFAULT ON EVERY NODE — the default is in the CODE
# (.get("stwo_relay", True)), because get_config() returns private/config.json verbatim and a key added to the template
# reaches only new installs (CLAUDE.md rule 9). "stwo_relay": false opts a node out. It signs with the node's own key.
_stwo_relay = StwoRelay(
    keydict_fn=lambda: memserver.keydict,
    tip_fn=lambda: memserver.latest_block["block_number"],
    exec_get=_exec_local_get,
    da_publish=_exec_local_da_publish,
    submit=_stwo_relay_submit,
    enabled_fn=lambda: get_config().get("stwo_relay", True) is not False,
    healthy_fn=lambda: not getattr(memserver, "emergency_mode", False),
    balance_fn=lambda: (get_account(memserver.address, create_on_error=False) or {}).get("balance"))
stwo_relay_info, stwo_relay_post = _stwo_relay_handlers(_stwo_relay, _ip)


async def da_proxy(request):
    """GET /da/{meta,have,shard,get} — forward to THIS host's exec node, which owns the DA store.

    WHY L1 SERVES THIS AT ALL. Data availability is fully implemented on the exec node (DaStore, /da/meta,
    /da/have, /da/shard, /da/get, da_announce, da_fetch), every node that runs nado-exec has a store, and a
    settle whose proof is too large to inline is supposed to publish the proof to DA and carry only a
    commitment. It has never worked across this fleet for one reason: execnode._da_sources asks peers on the
    EXEC port, and that port is not exposed between nodes — measured 2026-08-08, every peer's :9273 refused
    while :9173 answered. So DA could not deliver a shard and the code fell back to riding ~69 MiB of proof
    inline inside the transaction, which every node then re-parses on every candidate build.

    Proxying the four READ endpoints through the port peers can already reach fixes that without asking
    anyone to open a firewall. The target is hardcoded to loopback and the path to a fixed allowlist, so this
    is not a general proxy and cannot be pointed at another host (no SSRF).

    Streamed, not buffered: a shard is blob/k — tens of MiB — and reading it into L1 only to write it out
    again would put that allocation on the event loop, which is the exact cost DA exists to remove.
    """
    if _rate_limited(request, 60):     # was unlimited, unlike every sibling DA endpoint; holds a 120s
        return _RL()                   # streaming connection + pokes exec da.reconstruct, so cap it
    what = request.match_info.get("what", "")
    if what not in _DA_PROXY_PATHS:
        return _resp({"error": "unknown da endpoint"}, status=404)
    # What this node fetched to judge a settle itself, exec node or not (ops/da_fetch.py): whoever gets a block from us can
    # then get its proof from us too.
    from ops import da_fetch
    mine = da_fetch.held(what, request.query.get("c", ""), request.query.get("i"))
    if mine is not None:
        return _resp(mine)
    url = f"http://127.0.0.1:{_EXEC_PORT}/da/{what}"
    try:
        import aiohttp
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=120)) as s:
            # allow_redirects=False: a peer's 302 to 127.0.0.1 would be a loopback-authorized GET here (ops/outbound_guard.py)
            async with s.get(url, params=dict(request.query), allow_redirects=False) as r:
                out = web.StreamResponse(status=r.status,
                                         headers={"Content-Type": r.headers.get("Content-Type",
                                                                                "application/octet-stream")})
                await out.prepare(request)
                async for chunk in r.content.iter_chunked(1 << 16):
                    await out.write(chunk)
                await out.write_eof()
                return out
    except Exception as e:
        # An exec node that is down or still starting is a NORMAL state, not an error worth 500-ing over:
        # da_fetch treats a non-200 as "this source has nothing" and moves to the next peer.
        return _resp({"error": "exec node unreachable", "detail": str(e)[:120]}, status=503)


async def make_app(port):
    """Build the aiohttp application with every route and serve it forever. Mainnet binds IPv4 on
    0.0.0.0 plus a best-effort SEPARATE IPV6_V6ONLY socket (so v4 clients keep plain v4 addresses for
    rate-limit keys); NADO_TESTNET binds only the node's own configured IP so several nodes can share
    the port on distinct 127.0.0.x addresses. Never returns."""
    # BODY CAP: aiohttp's own 1 MiB default refused, as "HTTP 413", transactions the rest of the wire carried. The cap is
    # protocol.MAX_INLINE_TX_BYTES, the number every wire bound derives from.
    from protocol import MAX_INLINE_TX_BYTES as _MAX_INLINE_TX
    # PER-PATH BODY CAP. The 192 MiB client_max_size exists for ONE route, /submit_transaction. Applied app-wide it let an unauthenticated request to a KB-sized endpoint
    # (/message, /msg_key, …) buffer 192 MiB and then expand it via json.loads into a multi-GiB object graph
    # → RSS/OOM + to_thread-pool starvation. This middleware rejects, by Content-Length, any oversized body
    # to a non-large route BEFORE the handler reads it; the two message handlers also raw-length-guard the
    # chunked (no-Content-Length) case before decode.
    _DEFAULT_MAX_BODY = 2 * 1024 * 1024              # 2 MiB — generous for any normal tx/message/prekey
    _LARGE_BODY_PATHS = {"/submit_transaction"}      # the only route that takes a transaction of any size
    # a Stwo spend's proof bundle (~6 MB of JSON) to the spend relay: its own cap, between the two
    _PATH_BODY_CAPS = {"/stwo/relay": STWO_RELAY_MAX_BODY}

    @web.middleware
    async def _body_cap_mw(request, handler):
        limit = _MAX_INLINE_TX if request.path in _LARGE_BODY_PATHS else _PATH_BODY_CAPS.get(request.path, _DEFAULT_MAX_BODY)
        cl = request.content_length
        if cl is not None and cl > limit:
            return _resp(f"body {cl} exceeds {limit} for {request.path}", status=413)
        # CHUNKED uploads carry no Content-Length, so the check above passes them, and the handlers'
        # own `len(body) > cap` guards run only AFTER `request.read()` has buffered the whole body —
        # up to the APP-WIDE client_max_size (192 MiB) on EVERY path. Bind
        # the per-path cap to the request itself so read() raises 413 at `limit` instead.
        if cl is None and limit < _MAX_INLINE_TX:
            request = request.clone(client_max_size=limit)
        # A CLIENT THAT HANGS UP MID-BODY IS NOT AN ERROR (2026-09-27): during every update wave a peer restarts while
        # its gossip POST to /submit_transaction is still being read, and read() raises ConnectionResetError. Nothing
        # is lost — the peer re-gossips after its restart — but aiohttp logged a full traceback per drop, which the
        # health watch counts as an anomaly on every push. The peer is gone, so the status is for the log only.
        try:
            resp = await handler(request)
        except ConnectionResetError:
            return web.Response(status=499, text="client closed the connection")
        # CORS for the READ API: every GET here is public, unauthenticated chain data (the same bytes any
        # peer or wallet reads), so any origin may read it — nadochain.com's live "next block, as every
        # node computes it" widget and any explorer/dashboard. No credentials are ever involved; the
        # authenticated surfaces (/log, /update) key on a token/IP, not on cookies, so a wildcard changes
        # nothing about what a foreign page can do. Mirrors the header _RL() already sends.
        if request.method in ("GET", "HEAD", "OPTIONS"):
            try:
                resp.headers.setdefault("Access-Control-Allow-Origin", "*")
            except Exception:
                pass
        return resp

    app = web.Application(client_max_size=_MAX_INLINE_TX, middlewares=[_body_cap_mw])
    app.add_routes([
        web.get("/", home),
        *[web.get("/" + _t, interface_page) for _t in _TAB_PATHS],
        web.post("/message", post_message),
        web.get("/tags", get_tags),
        web.get("/message", get_message),
        web.post("/msg_key", post_msg_key),
        web.get("/msg_key", get_msg_key),
        web.get("/get_snapshot_manifest", snapshot_manifest),
        web.get("/get_snapshot_chunk", snapshot_chunk),
        web.get("/get_transactions_of_account", account_transactions),
        web.get("/get_transaction", transaction),
        web.get("/get_blocks_after", blocks_after),
        web.get("/get_blocks_before", blocks_before),
        web.get("/hash_attest", hash_attest),
        web.get("/get_block", block_lookup),
        web.get("/get_account", account),
        web.get("/get_account_mempool", account_mempool),
        web.get("/wallet_view", wallet_view),
        web.post("/device_attest_probe", device_attest_probe),
        web.get("/download_enrol", download_enrol),
        web.post("/tpm_proof_drop", tpm_proof_drop),
        web.get("/tpm_enrolment", tpm_enrolment),
        web.get("/tpm_duty", tpm_duty),
        web.post("/tpm_enrol_id", tpm_enrol_id),
        web.post("/register_challenge", register_challenge),
        web.post("/devbind_lookup", devbind_lookup),
        web.post("/signup_report", signup_report),
        web.post("/node_attest_drop", node_attest_drop),
        web.get("/node_attest_pickup", node_attest_pickup),
        web.get("/node_attest_status", node_attest_status),
        web.get("/transaction_pool", _dump_handler("transaction_pool", lambda: memserver.live_pool(),
                                                    rate=30, heavy=True)),
        web.get("/invariants", invariants_report),
        web.get("/rollback_stats", rollback_stats_report),
        web.get("/daily_stats", daily_stats_report),
        web.post("/mcp", mcp_endpoint), web.get("/mcp", mcp_endpoint), web.options("/mcp", mcp_endpoint),   # #229: one MCP for NADO
        web.post("/guide", guide_endpoint), web.get("/guide", guide_endpoint), web.options("/guide", guide_endpoint),   # #240: the guide answers
        web.get("/treasury_history", treasury_history_report),
        web.get("/state_health", state_health),
        web.get("/update", update_node),
        web.get("/update_peer", update_peer),
        # DA reads, forwarded to this host's exec node — see da_proxy for why L1 carries them.
        web.get("/da/{what}", da_proxy),
        # the Stwo spend relay (ops/stwo_relay.py): a wallet's private spend published under THIS node's account
        web.get("/stwo/relay_info", stwo_relay_info),
        web.post("/stwo/relay", stwo_relay_post),
        web.options("/stwo/relay", stwo_relay_post),
        # mempool SET RECONCILIATION wire (memserver.merge_remote_transactions): the cheap id list +
        # the bounded fetch-by-id — divergent peers no longer re-download each other's whole pools.
        web.get("/transaction_ids", _dump_handler("transaction_ids",
                                                  lambda: [t.get("txid") for t in memserver.live_pool()],
                                                  heavy=True)),
        web.post("/transactions_by_id", transactions_by_id),
        web.get("/next_block_txids", next_block_txids),
        web.get("/transaction_hash_pool", _dump_handler("transactions_hash_pool", lambda: {
            "transactions_hash_pool": consensus.transaction_hash_pool,
            "majority_transactions_hash_pool": consensus.majority_transaction_pool_hash})),
        web.get("/get_latest_block", latest_block),
        web.get("/get_supply", get_supply),
        web.get("/announce_peer", announce_peer),
        web.get("/status_pool", _dump_handler("status_pool", lambda: consensus.status_pool)),
        web.get("/mining_status", mining_status),
        web.get("/mining_history", mining_history_handler),
        web.get("/get_unbond", get_unbond),
        web.get("/status", status),
        web.get("/relays", relays),
        web.get("/peers", _dump_handler("peers", lambda: me_to(list(memserver.peers)))),
        web.get("/geo_peers", geo_peers),
        web.get("/peer_buffer", _dump_handler("peer_buffer", lambda: list(memserver.peer_buffer))),
        web.get("/unreachable", _dump_handler("unreachable", lambda: memserver.unreachable)),
        web.get("/block_hash_pool", _dump_handler("block_hash_pool", lambda: {
            "block_opinions": consensus.block_hash_pool,
            "majority_block_opinion": consensus.majority_block_hash})),
        web.get("/get_recommended_fee", get_recommended_fee),
        web.get("/wealth_stats", get_wealth_stats),
        web.get("/device_stats", device_stats),
        web.get("/refused_ek", refused_ek),
        web.get("/ek_h1_seen", ek_h1_seen),
        web.get("/treasury_status", get_treasury_status),
        web.get("/get_rich_list", get_rich_list),
        web.get("/get_open_weights", get_open_weights),
        web.get("/duty_committee", duty_committee),
        web.get("/get_dividend_inflow", get_dividend_inflow),
        web.get("/settle_chain_inputs", settle_chain_inputs),
        web.get("/get_settled", get_settled),
        web.get("/unshield_claimed", unshield_claimed),
        web.get("/resolve_alias", resolve_alias),
        web.get("/alias_listings", alias_listings),
        web.get("/suggest", suggest),
        web.get("/msig_address", msig_address),
        web.get("/get_htlc", get_htlc),
        web.get("/htlcs", htlcs),
        web.get("/held", held),
        web.get("/invite", get_invite),
        web.get("/invites", invites),
        web.get("/referrals", referrals),
        web.get("/referral_links", referral_links),
        web.get("/get_aliases_of", aliases_of),
        web.get("/terminate", terminate),
        web.get("/health", health),
        web.post("/submit_transaction", submit_transaction),
        web.get("/log", log),
        web.get("/whats_my_ip", whats_my_ip),
        web.get("/force_sync", force_sync),
        web.get("/favicon.ico", favicon),
        web.get("/robots.txt", robots_txt),
        web.get("/protocol.js", protocol_js),
        web.get("/protocol.json", protocol_json),
        web.get("/static/miner.{ext:html|js|css}", legacy_static_redirect),   # old name -> interface.*
        web.get("/static/land.html", land_page_moved),   # Land lives in its own repository and site (#278)
        web.get("/static/{path:.*}", static_handler),
    ])
    runner = web.AppRunner(app, access_log=None)
    await runner.setup()
    # In NADO_TESTNET mode bind to the node's own (loopback) IP so several nodes can share the port on
    # distinct 127.0.0.x addresses.
    if os.environ.get("NADO_TESTNET"):
        await web.TCPSite(runner, host=get_config()["ip"], port=port).start()
    else:
        # DUAL-STACK: bind IPv4 on all interfaces, AND a SEPARATE IPv6 socket with IPV6_V6ONLY=1. Keeping
        # them separate (rather than one dual-stack "::" socket) means v4 clients arrive as plain 1.2.3.4
        # on the v4 socket instead of ::ffff:1.2.3.4 — so client_ip_from / rate-limiting see real v4 keys.
        # The v6 listener is best-effort: a host with no IPv6 just skips it (v4 keeps working).
        await web.TCPSite(runner, host="0.0.0.0", port=port).start()  # nosec B104 # the node IS the public P2P/API endpoint: it must listen on every interface
        # ALSO SERVE ON PORT 80, because the node's own port is the one that gets blocked. A prover on a
        # filtered home or office network — or behind a host firewall deciding what an unsigned download
        # may do — reaches 80 and not 9173, and an enrolment needs a relay it can actually talk to. The
        # same application, the same handlers; only the port differs.
        #
        # BEST EFFORT AND NEVER FATAL: an unprivileged node cannot bind 80 without CAP_NET_BIND_SERVICE,
        # and a host already running a web server has it taken. Both are ordinary, so they are logged at
        # info and the node carries on — a node that refuses to start because port 80 was busy would be a
        # far worse failure than one that is simply not reachable on it.
        # DEFAULT IN THE CODE, NOT ONLY IN THE TEMPLATE. get_config() returns the file verbatim and does
        # NOT merge new defaults, so a key added to config.py reaches only nodes installed after it — and
        # every node already running would have skipped this silently. `or 0` made "absent" mean
        # "disabled", which is the opposite of what a new default is for. An explicit 0 still disables it.
        _relay_port = int(get_config().get("relay_port", 80) or 0)
        # INVARIANT: never port 80 on a machine whose own web server owns it, up or down (jobs.host_web_server). "Take
        # it if it is free" is a race after every system upgrade, and the node winning it takes the public pages down.
        _web = jobs.host_web_server() if _relay_port == 80 else None
        if _web:
            logger.info(f"Not listening on 80: it belongs to {_web}")
        elif _relay_port and _relay_port != port:
            try:
                await web.TCPSite(runner, host="0.0.0.0", port=_relay_port).start()  # nosec B104 # the node IS the public P2P/API endpoint: it must listen on every interface
                logger.info(f"Also listening on 0.0.0.0:{_relay_port} (reachable where {port} is filtered)")
            except Exception as e:
                logger.info(f"Not listening on {_relay_port} ({type(e).__name__}) — "
                            f"provers on networks that filter {port} will use another relay")
        try:
            s6 = socket.socket(socket.AF_INET6, socket.SOCK_STREAM)
            s6.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
            s6.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            s6.bind(("::", port))
            s6.setblocking(False)
            await web.SockSite(runner, s6).start()
            logger.info(f"Also listening on [::]:{port} (IPv6)")
        except Exception as e:
            logger.warning(f"IPv6 listener not started (no IPv6 on this host?): {e}")
    await asyncio.Event().wait()


"""warning, no intensive operations or locks should be invoked from API interface"""
logger = get_logger(logger_name="main_logger")
faults.use_logger(logger)

# DEVICE ATTESTATION KERNEL — REFUSE TO START without it once the rule is active. A node that updated the Python
# code but did not build native/attest (no cargo, a failed build) would otherwise reject every register tx and
# fork off silently; failing loudly here is the same policy as the ML-DSA backend. The updater builds the crate
# (ops.self_update._CRATES); on a hand-installed node: cd native/attest && cargo build --release.
try:
    import protocol as _p_attest
    if int(getattr(_p_attest, "DEVICE_ATTEST_HEIGHT", 0) or 0) > 0:
        from ops import attest_native as _attest_native
        _attest_native._load()
except Exception as _e_attest:
    raise SystemExit(f"device attestation kernel unavailable: {_e_attest} — build native/attest (cargo build --release). REFUSING TO START.")

allow_async()

updated_version = versioner.update_version()
if updated_version:
    versioner.set_version(updated_version)

# CHAIN GENERATION (genesis-reroll flag): if the code's protocol.CHAIN_GENERATION moved past the epoch this node's
# data was built under, the operator's /update pull carried a REROLL — wipe every chain-derived artifact
# (never private/) and fall through to a fresh genesis below. Fresh nodes just get stamped.
from ops.data_ops import chain_purge_due, purge_chain_data, stamp_chain_generation
if chain_purge_due():
    logger.warning("CHAIN_GENERATION bumped — a genesis reroll shipped with this update; wiping chain data for regenesis")
    purge_chain_data(logger)

# GENESIS-IDENTITY BACKSTOP (2026-08-20, the betanet-4 cutover). The marker above is a HINT that can
# miss: three hand-installed nodes kept extending the OLD chain through the reroll because their
# generation marker was absent (split/non-systemd layouts), and a missing marker deliberately stamps
# instead of purging — which then PERMANENTLY exempts the stale data. The CHAIN ITSELF is the truth:
# block 0's hash is blake2b_hash_link(GENESIS_TIMESTAMP, []) by construction, so on-disk data whose
# block 0 hashes differently belongs to another genesis, full stop — purge it regardless of markers.
# Read via a STANDALONE read-only LMDB open (never kv_ops.init_env: purging directories underneath
# the process-wide cached env would leave later writes going to deleted inodes).
try:
    if os.path.exists(f"{get_home()}/index/block_ends.dat"):
        import lmdb as _lmdb
        from hashing import blake2b_hash_link as _bhl
        _e = _lmdb.open(f"{get_home()}/index/state", readonly=True, lock=False, max_dbs=64)
        try:
            _db = _e.open_db(b"block_by_num", create=False)
            with _e.begin(db=_db) as _txn:
                _g0 = _txn.get((0).to_bytes(8, "big"))
        finally:
            _e.close()
        if _g0 is not None and _g0.decode() != _bhl(link_from=GENESIS_TIMESTAMP, link_to=[]):
            logger.warning("On-disk block 0 does not match protocol GENESIS_TIMESTAMP — "
                           "foreign-generation chain data; wiping for regenesis")
            purge_chain_data(logger)
        else:
            # HEIGHT-vs-WALLCLOCK BOUND (the rolling-node identity, 2026-08-20). A snapshot-booted /
            # rolling node holds NO block 0 to compare (_g0 is None above, so the hash check is mute) —
            # which is exactly how purged nodes were RE-INFECTED at the betanet-4 cutover: they rebooted
            # into an old-chain majority, snapshot bootstrap adopted the heavier quorum snapshot with no
            # genesis-descent proof, and 7 of 10 nodes ended back on the dead chain within minutes. But
            # height is bound to wallclock by construction: production paces at BLOCK_TIME, so a chain
            # whose max height exceeds ~2x the blocks the CURRENT genesis could have produced since
            # GENESIS_TIMESTAMP (plus slack) cannot be this generation's chain, pruned or not. Pure
            # arithmetic — no probe, no block 0, no marker.
            import time as _time
            from protocol import BLOCK_TIME as _BT   # NOT in nado.py's top import list — the missing
            # import made the whole backstop a named no-op on every node ("skipped (NameError)")
            _bound = int((_time.time() - GENESIS_TIMESTAMP) / _BT) * 2 + 600
            with _lmdb.open(f"{get_home()}/index/state", readonly=True, lock=False,
                            max_dbs=64) as _e2:
                _db2 = _e2.open_db(b"block_by_num", create=False)
                with _e2.begin(db=_db2) as _txn2:
                    _cur2 = _txn2.cursor()
                    _maxh = int.from_bytes(_cur2.key(), "big") if _cur2.last() else 0
            if _maxh > _bound:
                logger.warning(f"On-disk chain reaches height {_maxh} but this genesis could have "
                               f"produced at most ~{_bound} blocks since GENESIS_TIMESTAMP — "
                               f"foreign-generation chain data; wiping for regenesis")
                purge_chain_data(logger)
except Exception as _ge:
    logger.warning(f"genesis-identity check skipped ({type(_ge).__name__}: {_ge})")
stamp_chain_generation()

# GENESIS SENTINEL: key off block_ends.dat (written LAST by make_genesis), NOT the blocks/ dir (created FIRST
# by make_folders). Using blocks/ meant a genesis that died after make_folders but before block_ends.dat was
# written left blocks/ present -> genesis skipped forever -> "block_ends.dat missing" crash on every boot.
# make_folders + make_genesis are now idempotent, so this simply re-runs genesis until it fully completes.
if not os.path.exists(f"{get_home()}/index/block_ends.dat"):
    make_folders()
    make_genesis(
        address=GENESIS_ADDRESS,        # genesis address == treasury (no personal premine)
        balance=TREASURY_GENESIS,        # bootstrap allocation minted to the treasury
        ip="38.242.201.206",          # get.nadochain.com — the live public bootstrap node
        port=9173,
        timestamp=GENESIS_TIMESTAMP,
        logger=logger,
    )

# BLOCK-STORE open (idempotent, every boot): discover the active segment and repair a torn segment tail
# from a crash mid-append. The legacy per-file *.block sweep that used to run here was deleted: nothing
# has written a *.block body since the segment store (ae3c319d, 2026-07-12), and every reroll since has
# purged chain data, so no node can still hold one.
try:
    from ops import segment_store as _segment_store
    _segment_store.init()
except Exception as _e:
    logger.error(f"block-store segment open failed: {_e}")
    raise SystemExit(1)   # a half-migrated store must not silently run — fix disk/permissions and restart

# CHECKPOINT SWEEP (idempotent, boot-time): drop any persisted checkpoint that does not anchor to THIS
# node's canonical chain. New non-canonical checkpoints can no longer come into existence (a re-anchor
# wipes them via adopt_new_identity; a rollback drops reverted ones) — this cleans disks written before
# that invariant existed. A stale advertised checkpoint poisons every fresh joiner that bootstraps from
# this node (observed live: a dead fork's checkpoint 13000 wedged a new node at birth).
try:
    from ops.snapshot_ops import sweep_noncanonical_checkpoints
    _sw = sweep_noncanonical_checkpoints()
    if _sw:
        logger.warning(f"Dropped {_sw} fork-stale checkpoint(s) that no longer anchor to the canonical chain")
except Exception as _e:
    logger.error(f"checkpoint sweep failed (non-fatal): {_e}")

if not keyfile_found():
    save_keys(generate_keys())
    # NOTE: we intentionally do NOT save our own IP as a peer here. Doing so put self into the
    # dial set (load_ips -> memserver.peers), so the node kept trying to fetch /peers and /status
    # from itself (unreachable over its own public IP behind NAT). Self is advertised to OTHER
    # nodes via me_to() in the /peers handler instead, and load_ips drops our own IP defensively.

info_path = os.path.normpath(f'{get_home()}/private/keys.dat')
logger.info(f"Key location: {info_path}")

# in testnet mode several nodes share the port on distinct 127.0.0.x IPs, so check THIS node's
# own ip:port, not localhost (which a sibling node would falsely occupy)
_port_check_host = get_config()["ip"] if os.environ.get("NADO_TESTNET") else "localhost"
assert not is_port_in_use(get_config()["port"], _port_check_host), "Port already in use, exiting"
signal.signal(signal.SIGINT, handler)
signal.signal(signal.SIGTERM, handler)

# ONE-TIME CONFIG MIGRATION, before MemServer reads a single knob. create_config is create-only and writes
# every default at install time, so a changed default otherwise reaches new installs and nothing else — the
# value the old installer wrote looks exactly like a value the operator chose. Narrow and idempotent: it
# only touches keys still holding the old default, and stamps config_version so it never runs twice.
try:
    _mig = migrate_config(logger=logger)
    if _mig.get("changed"):
        logger.warning(f"config migrated: {_mig['changed']}")
except Exception as e:
    logger.warning(f"config migration skipped: {type(e).__name__}: {e}")

memserver = MemServer(logger=logger)

logger.info(f"NADO version {memserver.version} started")
try:
    memserver.load_pool()          # the previous process's mempool, re-validated tx by tx
except Exception as _e:
    logger.error(f"mempool restore failed: {_e}")

# AN ARCHIVE NODE THAT SNAP-SYNCED IS NOT AN ARCHIVE. snapshot_bootstrap backfills only
# REWARD_WINDOW + 2*EPOCH_LENGTH + FINALITY_DEPTH bodies behind its anchor and nothing older, EVER — so a
# node that boots that way with archive=true keeps everything from its snapshot forward and has nothing
# before it, while advertising itself as the peer that can serve history.
#
# We do NOT refuse snapshot sync to fix that, and the reason matters: rolling is the default now, so within
# one retention window no peer will hold deep bodies to serve. Forcing a from-genesis replay would not
# produce a full archive, it would produce a node that can never sync at all. The honest move is to say
# what this node actually is, once, loudly, at boot — an operator who wants a TRUE archive has to sync
# from genesis while some peer still serves it, or copy an existing archive's data directory.
try:
    if getattr(memserver, "archive", False):
        _eb = memserver.earliest_block if isinstance(memserver.earliest_block, dict) else {}
        _from = int(_eb.get("block_number") or 0)
        if _from > 1:
            logger.warning("=" * 78)
            logger.warning(f"ARCHIVE MODE, BUT THIS NODE'S HISTORY STARTS AT BLOCK {_from}.")
            logger.warning("  It was bootstrapped from a snapshot, so the bodies below that height were")
            logger.warning("  never downloaded and never will be. It archives everything from here FORWARD;")
            logger.warning("  it cannot serve the chain before it. Peers reading node_type=archive will")
            logger.warning("  expect otherwise. For a true archive: sync from genesis while a peer still")
            logger.warning("  serves those bodies, or copy an existing archive node's data directory.")
            logger.warning("=" * 78)
except Exception:
    pass                                    # a diagnostic must never keep the node from starting
logger.info(f"Your address: {memserver.address}")
logger.info(f"Your IP: {memserver.ip}")

# SNAPSHOT HYGIENE: discard any on-disk checkpoint ABOVE our current tip. A checkpoint higher than our
# own height cannot belong to our chain — it is a ghost from a prior chain/relaunch that reused this data
# dir (or a not-yet-rebuilt post-rollback remnant). Left in place, the keep-highest-N prune in
# persist_checkpoint would evict our REAL checkpoints, and /status would advertise a snapshot we don't
# actually hold on this chain — which strands fresh joiners on the snapshot-bootstrap path.
try:
    snapshot_ops.drop_checkpoints_above(memserver.latest_block["block_number"])
except Exception as e:
    logger.error(f"Snapshot reconciliation at startup failed (non-fatal): {e}")

# Establish WHEN this node started observing, so a day with no telemetry record can be told apart from a
# day the node did not exist (see ops/rollback_stats.daily_counts). A perfectly clean node never writes a
# record, so without this stamp its zero-days would be indistinguishable from never having run.
try:
    rollback_stats_mod = __import__("ops.rollback_stats", fromlist=["note_observing"])
    rollback_stats_mod.note_observing()
except Exception as e:
    logger.error(f"Recording the telemetry observation marker failed (non-fatal): {e}")

# S4.3: surface the bonded producer registry loudly at startup. total_shares == 0 means NO eligible
# producer (every bond < B_MIN, or none seeded) -> fail-closed selection silently produces no blocks.
_registry = get_bonded_registry()
logger.warning(f"Bonded producer registry: {len(_registry)} eligible, total_shares={total_shares(_registry)}")

consensus = ConsensusClient(memserver=memserver, logger=logger)
consensus.start()

core = CoreClient(memserver=memserver, consensus=consensus, logger=logger)
core.start()

peers = PeerClient(memserver=memserver, consensus=consensus, logger=logger)
peers.start()

messages = MessageClient(memserver=memserver, consensus=consensus, core=core, peers=peers, logger=logger)
messages.start()

logger.info("Starting Request Handler")


def _periodic_update_loop():
    """Integrated auto-updater cadence: check origin/main every 15 minutes (plus whenever someone hits
    /update, plus the peer-hint cascade in peer_loop). A check that pulls new code schedules its own
    restart, after which the node is up to date and the next boot's timer re-arms. Opt out with
    \"auto_update\": false in private/config.json."""
    # STARTUP GATE first: a node that cannot update itself is a node that will eventually fork, so it
    # diagnoses that at boot, shouts about it, and repairs itself by running THE LOCAL INSTALLER (never a
    # curl — the fixer ships with the node like everything else). Runs before the settle wait so the
    # operator sees it immediately in the journal.
    try:
        memserver.updatability = self_update.ensure_updatable(logger=logger)
    except Exception as e:
        logger.warning(f"updatability self-check failed: {e}")
    # Short settle only (was 600s): until its first fetch a node advertises latest_main = null, so the
    # network panel cannot judge who is current — and after an update WAVE every node restarts at once,
    # blanking the whole version column for 10 minutes. One fetch 60s after boot is negligible and puts
    # real verdicts back on the panel almost immediately.
    jobs.watch("update check", stale_s=3600)
    time.sleep(60)
    while True:
        try:
            # Re-diagnose each pass: a unit can be removed, a remote re-pointed, git uninstalled.
            memserver.updatability = self_update.ensure_updatable(logger=logger)
            # 15 min (was 24 h) bounds how long the FIRST node in the mesh can lag a push — every other
            # node then catches up within seconds via the peer-hint cascade (ops/self_update.peer_hint):
            # the updated node's status advertises the new commit and its peers check immediately. One
            # git fetch per node per 15 min is negligible; fleet versioning stays near-real-time.
            res = self_update.check_and_update("periodic")
            logger.info(f"Periodic update check: {res.get('status')}"
                        + (f" ({res.get('reason')})" if res.get("reason") else "")
                        + (f" {res.get('from')} -> {res.get('to')}" if res.get("status") == "updated" else ""))
            jobs.succeeded("update check", status=res.get("status"))
        except Exception as e:
            logger.info(f"Periodic update check failed: {e}")
        time.sleep(900)


_threading.Thread(target=_periodic_update_loop, daemon=True, name="self_update").start()
logger.info("Integrated auto-updater armed: 15-min origin/main check + peer-hint cascade + remote /update trigger (wave-forwarding)")


_levels_at = [-1e9]


def _long_term_levels(tip):
    """{supply, accounts, identities, chain_bytes} at `tip` for the long-term charts (#227); a level that cannot be read is left out."""
    out = {}
    try:
        t = fetch_totals()
        total = TREASURY_GENESIS + t["produced"] - t["fees"]
        out["supply"] = total - int(get_account(address=TREASURY_ADDRESS)["balance"])
    except Exception:
        faults.note()
        pass
    try:
        from ops import kv_ops
        out["accounts"] = sum(1 for _a, acc in kv_ops.iter_accounts()
                              if int(acc.get("balance") or 0) + int(acc.get("bonded") or 0) > 0)
    except Exception:
        faults.note()
        pass
    try:
        from ops import kv_ops
        from ops.account_ops import get_open_registry
        from ops.mining_ops import epoch_of
        from ops.node_attest import device_histogram
        ep = epoch_of(tip + 1)
        classes = device_histogram(kv_ops.devbind_rows(), ep, set(get_open_registry(ep)))
        out["identities"] = int(classes.get("live_total") or 0)
        # the day's live devices per KIND, so a farm of one kind shows as a curve, not a surprise (#270)
        from protocol import DEVICE_KINDS
        live = dict.fromkeys(("phone", "pc", "wallet", "other"), 0)
        for cls, n in classes["classes"].items():
            live[DEVICE_KINDS.get(cls, "other")] += int(n["live"])
        out.update({f"live_{k}": n for k, n in live.items()})
    except Exception:
        faults.note()
        pass
    try:
        out["chain_bytes"] = int(_chain_size()["total"])
    except Exception:
        faults.note()
        pass
    return out


def _daily_stats_loop():
    """Daily network telemetry sampler (ops/daily_stats.py, served by /daily_stats): every few minutes,
    walk the blocks incorporated since the last pass (txs + fees per UTC day) and fold in daily-peak
    gauges. Pull-only — nothing here touches the consensus path; a failed pass just retries."""
    from ops import daily_stats
    from ops.block_ops import get_block_number as _load_block
    from ops.account_ops import get_open_registry
    from ops.mining_ops import epoch_of
    started = time.monotonic()
    time.sleep(30)                                       # let boot/sync settle before the first walk
    while True:
        try:
            tip = int((memserver.latest_block or {}).get("block_number") or 0)
            if tip:
                gauges = {"peers": len(memserver.peers), "mempool": len(memserver.transaction_pool)}
                try:
                    # registry reads full-scan the account set (same cost the throttled /mining_status
                    # endpoint pays per wallet poll) — cheap at one pass per SAMPLE_INTERVAL
                    gauges["open"] = len(get_open_registry(epoch_of(tip + 1)))
                    gauges["bonded"] = len(get_bonded_registry())
                except Exception:
                    faults.note()
                    pass                                 # gauge unavailable this pass -> stays a null, never a fake 0
                floors = {}
                # consensus agreement gauges only once a quorum has FORMED (the attributes boot as 0)
                # AND the node has WARMED UP: right after a restart the mempool is still reconciling,
                # so volatility legitimately spikes — recording that peak would stamp every routine
                # update-wave restart into the chart as a fake turbulence day
                if consensus.majority_block_hash is not None and time.monotonic() - started > 300:
                    gauges["volatility"] = max(0, min(100, round(100 - consensus.transaction_hash_pool_percentage)))
                    floors = {"up_agree": max(0, min(100, round(consensus.upcoming_block_hash_pool_percentage))),
                              "tip_agree": max(0, min(100, round(consensus.block_hash_pool_percentage)))}
                daily_stats.sample(tip, _load_block, gauges, floors)
                # LONG-TERM LEVELS (#227): every LEVELS_EVERY seconds, the network's size — circulating supply, wallets
                # holding NADO, live attested identities — as today's last value. Each is a scan, hence the slower pace;
                # each is read on its own, so one that fails leaves the others recorded.
                if time.monotonic() - _levels_at[0] >= daily_stats.LEVELS_EVERY:
                    _levels_at[0] = time.monotonic()
                    daily_stats.record_levels(_long_term_levels(tip))
                # Governance archive: walk the same freshly-incorporated blocks for treasury payouts.
                # Pull-only and failure-isolated — a bad pass must never take down telemetry sampling.
                try:
                    from ops import treasury_history as _th
                    _th.scan(tip, _load_block)
                except Exception:
                    faults.note()
                    pass
        except Exception as e:
            logger.info(f"daily-stats sample failed (retrying next pass): {e}")
        time.sleep(daily_stats.SAMPLE_INTERVAL)


_threading.Thread(target=_daily_stats_loop, daemon=True, name="daily_stats").start()


def _node_jobs_loop():
    """In-node jobs + the job report (ops/jobs.py, deploy/units/manifest.json, doc/jobs.md).
    DEX PRICES (ops/dex_prices.py): sampled here, not by a separate process — the old detached script died at a
    reboot and the shared chart froze for two days unseen. Runs on every node; only a node with an exec node has
    prices to read (the others fail the read quietly and write nothing). JOB REPORT: every declared unit's systemd
    state, refreshed each pass for /status `jobs`. Pull-only and failure-isolated; nothing here touches consensus."""
    from ops import dex_prices
    jobs.watch("dex_prices", role="exec")
    jobs.watch("exec tail", role="exec", stale_s=600)
    time.sleep(20)
    while True:
        try:
            n = dex_prices.sample_once(_proto.CHAIN_ID)
            if n is not None:
                jobs.succeeded("dex_prices", series=n)
        except Exception as e:
            logger.info(f"dex price sample failed (retrying next pass): {e}")
        try:
            jobs.exec_tail_seen(dex_prices.exec_cursor(), memserver.finalized_height)
        except Exception as e:
            logger.debug(f"exec node not read (retrying next pass): {e}")
        try:
            # EXEC SUPERVISOR (ops/exec_supervisor.py, 2026-09-27): an update restart can leave nado-exec stopped on a
            # machine whose root side cannot bring it back (185.100.232.5, 185.238.249.208); the node runs it itself
            # until the service returns. Before the report, so the report reads what it decided.
            from ops import exec_supervisor
            jobs.supervisor = exec_supervisor.supervise(log=logger.warning)
        except Exception as e:
            logger.info(f"exec supervisor pass failed: {e}")
        try:
            ruleset.refresh()
        except Exception as e:
            logger.info(f"the next update's gates are unread (retrying next pass): {e}")
        try:
            lb = memserver.latest_block or {}
            tip = int(lb.get("block_number", 0))
            drift = jobs.clock_drifting(tip, int(lb.get("block_timestamp", 0) or 0))
            jobs.refresh(get_config(), tip=tip, hard=_ghf(),
                         more=ruleset.problems(tip, consensus.status_pool.copy()) + ([drift] if drift else []))
        except Exception as e:
            logger.info(f"job report refresh failed: {e}")
        time.sleep(dex_prices.EVERY)


_threading.Thread(target=_node_jobs_loop, daemon=True, name="node_jobs").start()


def _gossip_worker():
    """PUSH-GOSSIP fan-out (ops/gossip.py): drain memserver.gossip_queue and post each newly-accepted
    tx to its peers (minus the sender) so mempools converge in one hop instead of waiting for the
    txid-diff pull reconcile. Off the hot path and best-effort — a failed push just means that peer
    picks the tx up on its next pull (peer_loop.merge_remote_transactions), so this is a pure latency
    optimisation, never a correctness gate. A drain coalesces a burst and de-dupes by txid so a submit
    spike of the same tx fans out once."""
    from compounder import send_transaction

    async def _flush(items):
        sem = asyncio.Semaphore(50)
        peers = list(memserver.peers)                 # snapshot once per flush
        tasks = [send_transaction(p, memserver.port, logger, [], tx, sem)
                 for tx, exclude_ip in items for p in gossip_targets(peers, exclude_ip)]
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)

    q = memserver.gossip_queue
    while not memserver.terminate:
        try:
            batch = [q.get()]                         # block until there is something to send
            for _ in range(511):                      # coalesce a burst into one fan-out round
                try:
                    batch.append(q.get_nowait())
                except queue.Empty:
                    break
            picked = {}                               # de-dup by txid; keep the first sender to exclude
            for tx, exclude_ip in batch:
                key = tx.get("txid") if isinstance(tx, dict) else None
                picked.setdefault(key if key is not None else id(tx), (tx, exclude_ip))
            asyncio.run(_flush(list(picked.values())))
        except Exception as e:
            logger.error(f"Gossip worker error: {e}")
            time.sleep(1)


_threading.Thread(target=_gossip_worker, daemon=True, name="gossip").start()


def _message_gossip_worker():
    """Message-pool push-gossip (#220, ops/message_gossip.py): drain memserver.message_gossip_queue and POST each newly
    admitted envelope to our peers' /message, minus the relay it came from, so a wallet on one relay reaches a recipient
    polling another. Best-effort, off the request path; the receiving relay re-validates everything."""
    from ops import codec
    from ops.message_gossip import push

    async def _post(peer, env):
        await peer_http.fetch(peer, memserver.port, "/message", cap=MAX_CONTROL_BODY, timeout=10, data=codec.pack(env))

    q = memserver.message_gossip_queue
    while not memserver.terminate:
        try:
            batch = [q.get()]
            for _ in range(255):                      # coalesce a burst into one round
                try:
                    batch.append(q.get_nowait())
                except queue.Empty:
                    break
            asyncio.run(push(batch, list(memserver.peers), _post))
        except Exception as e:
            logger.error(f"Message gossip worker error: {e}")
            time.sleep(1)


_threading.Thread(target=_message_gossip_worker, daemon=True, name="message_gossip").start()

asyncio.run(make_app(get_config()["port"]))
