"""node_attest.py — a NODE gets its open-lane identity attested by its operator's real device.

WHY (2026-09-07, gen 25): from betanet-7 every register tx carries a hardware attestation (doc/device-attestation.md),
and a headless node has no secure element and no hand to tap, so the old hands-free auto-register is gone. A node
with no coins therefore earned nothing — until this. The operator attests the node's ADDRESS with their phone,
Windows PC or security key, one tap per lease, exactly what every other open-lane identity pays.

WHY THE BLOB TRAVELS THROUGH A RELAY. WebAuthn only runs on an HTTPS page, and a fresh node has no TLS, so the
phone cannot post to http://<node>:9173 (mixed content) and the node cannot serve the wallet securely. The challenge,
however, binds only (chain id, sender, anchor block hash, max_block) — nothing node-specific — so the wallet on ANY
HTTPS relay can attest for the node's address and DROP the statement on that relay (POST /node_attest_drop). The
relay forwards the drop one hop to its peers, and the node, which is polling its own peers for a drop addressed to
itself whenever it wants a lease (peer loop, every POLL_EVERY s), PICKS it up, builds and SIGNS its own register tx
and merges it like any wallet submission. Nobody but the node can use the blob: the tx must be signed by the
sender's key, and the attestation is bound to that sender + anchor + max_block.

WHAT A DROP CANNOT DO. It is not a transaction, it is never consensus, never persisted, never served except to a
caller that asks for that sender. A stranger dropping a valid attestation for someone else's node only spends their
own tap on that node's benefit. Bounded (MAX_DROPS) and expiring (a drop dies when its max_block passes the tip),
rate-limited at the endpoint like every other wallet-facing route.
"""
import threading
import time

from protocol import EPOCH_LENGTH, FIDELITY_MIN_GAP_EPOCHS, POSW_TARGET_MARGIN

MAX_DROPS = 2000                 # senders held at once (a relay serving many nodes)
MAX_PER_SENDER = 4               # distinct statements kept per sender (a griefer cannot overwrite the real one)
MAX_BYTES = 8 * 1024 * 1024      # total budget of the store — real statements are 1-8 KB; 2000 × 200 KB was a 400 MiB lever
RENEW_TARGET_MARGIN = 30       # blocks ahead a statement-free renewal lands (the wallet's REG_TARGET_MARGIN)
POLL_EVERY = 20.0                # s between a wanting node's peer polls
_MAX_ATT, _MAX_CDJ, _MAX_RP = 16_000, 4_000, 253   # a TPM statement is ~5.4 KB base64, Android ~4 KB, Ledger/Trezor < 8 KB

_lock = threading.Lock()
_drops: dict = {}                # sender -> [ {"device": {att,cdj,rp}, "max_block": int, "at": float, "h": sha256(att)} ... ]
_bytes = [0]


def _is_ek_shape(device) -> bool:
    """The vendor-endorsed TPM statement (doc/tpm-attestation-without-a-ca.md): a certify under an
    attestation key an on-chain enrolment already proved, NOT a WebAuthn blob. It reaches this store by the
    same road and for the same reason — the machine that holds the chip cannot sign for the identity it is
    vouching for, so the finished proof waits here for that wallet to collect."""
    return (isinstance(device, dict)
            and isinstance(device.get("ek"), str) and 0 < len(device["ek"]) <= 128
            and isinstance(device.get("id"), str) and 0 < len(device["id"]) <= 64
            and isinstance(device.get("certinfo"), str) and 0 < len(device["certinfo"]) <= 4096
            and isinstance(device.get("sig"), str) and 0 < len(device["sig"]) <= 2048)


def _valid_device(device) -> bool:
    return _is_ek_shape(device) or (isinstance(device, dict)
            and isinstance(device.get("att"), str) and 0 < len(device["att"]) <= _MAX_ATT
            and isinstance(device.get("cdj"), str) and 0 < len(device["cdj"]) <= _MAX_CDJ
            and isinstance(device.get("rp"), str) and 0 < len(device["rp"]) <= _MAX_RP)


def _identity_and_size(device):
    """(dedupe key, byte size) for either shape. Keyed on the STATEMENT's own bytes so a forwarded echo of
    the same drop is recognised as a duplicate rather than stored twice."""
    import hashlib
    if _is_ek_shape(device):
        blob = "|".join((device["ek"], device["id"], device["certinfo"], device["sig"]))
    else:
        blob = device["att"]
        return hashlib.sha256(blob.encode()).hexdigest(), len(device["att"]) + len(device["cdj"]) + len(device["rp"])
    return hashlib.sha256(blob.encode()).hexdigest(), len(blob)


def drop_key(max_block, device) -> str:
    """The refusal/skip key of a statement: "<max_block>:<sha256 of the statement's own bytes>", for EITHER shape.
    THE LOST HELPER DROP (2026-09-14): the poller keyed a picked-up drop on device["att"], which only a WebAuthn
    statement has. A helper (vendor-endorsed) drop had already been CONSUMED from the local store when the
    KeyError fired, the peer loop logged it at debug level, and the node never registered from a statement its
    operator had just made; the peer poll skipped helper drops for the same reason inside its except-continue.
    One key derivation, shared by the store's dedupe and both pickup paths."""
    return f"{int(max_block)}:{_identity_and_size(device)[0]}"


# THE LAST THING THIS NODE DID WITH A STATEMENT (node-local, never consensus, served by /node_attest_status). An
# operator who tapped for a node and saw nothing land had no way to learn whether the drop was never found, was found
# and refused (and why), or was registered and lapsed — the poller's memory of a refusal was private. Written by the
# two submission paths below; read by the status route.
_last_attempt: dict = {}


def last_attempt() -> dict:
    return dict(_last_attempt)


def _note_attempt(kind: str, ok: bool, message, tip, **extra):
    _last_attempt.clear()
    _last_attempt.update({"kind": kind, "ok": bool(ok), "message": None if ok else (str(message)[:300] if message else None),
                          "at": int(time.time()), "tip": int(tip or 0), **extra})


def _ek_refusal(sender: str, mb: int, device) -> str:
    """Why the chain would refuse this vendor-endorsed statement as `sender`'s register at `mb`, or "" if it would
    not: the consensus verifier itself, against this node's anchor block, so the store and the register agree."""
    from ops.block_ops import get_block_hash_by_number
    from ops.transaction_ops import verify_register_device_ek
    from protocol import POSW_ANCHOR_OFFSET
    anchor = get_block_hash_by_number(max(0, mb - POSW_ANCHOR_OFFSET))
    if not anchor:
        return "anchor block unavailable on this node"
    try:
        verify_register_device_ek({"sender": sender, "max_block": mb, "device": device}, anchor)
    except AssertionError as e:
        return f"chip statement refused: {e}"[:200]
    except Exception as e:
        return f"chip statement unreadable: {type(e).__name__}"
    return ""


def _webauthn_refusal(sender: str, mb: int, device, tip: int) -> str:
    """Why this WebAuthn statement is not a real device's attestation for `sender` at `mb`, or "" if it is: the kernel's
    own check (the challenge bound to sender, anchor and max_block, the signature, the chain to a pinned root) at the
    agreed clock of the TIP. Node-local admission only: the register's verdict is still transaction_ops.
    verify_register_device at max_block's clock, so this refuses junk and what that would refuse, and accepts nothing."""
    import base64
    from ops.block_ops import get_block_hash_by_number
    from ops import attest_native
    from ops.transaction_ops import agreed_time, cert_verdict, register_device_challenge
    from protocol import DEVICE_ATTEST_FORMATS, DEVICE_ATTEST_RP_IDS, POSW_ANCHOR_OFFSET
    anchor = get_block_hash_by_number(max(0, mb - POSW_ANCHOR_OFFSET))
    if not anchor:
        return "anchor block unavailable on this node"
    try:
        att = base64.b64decode(device["att"], validate=True)
        cdj = base64.b64decode(device["cdj"], validate=True)
        rp = device["rp"]
        challenge = register_device_challenge(sender, anchor, mb)
        v = cert_verdict(lambda t: attest_native.verify(att, cdj, challenge, t, rp_ids=list(DEVICE_ATTEST_RP_IDS) + [rp]),
                         agreed_time(tip))
    except Exception as e:
        return f"device statement unreadable: {type(e).__name__}"
    if not v.get("ok"):
        return f"device statement refused: {v.get('reason')}"[:200]
    if v.get("fmt") not in DEVICE_ATTEST_FORMATS:
        return f"device attestation format not accepted: {v.get('fmt')}"[:200]
    return ""


def drop(sender: str, max_block, device, tip: int) -> dict:
    """Accept a wallet's attestation for `sender`. Both shapes are verified on arrival: a chip's certify by the chain's
    own rule (_ek_refusal), a WebAuthn statement by the kernel at the tip's agreed clock (_webauthn_refusal); the
    register's final verdict is still memserver.merge_transaction -> transaction_ops.verify_register_device. Returns
    {ok, reason}. Blocking (the kernel runs here): a caller on the event loop runs it in a thread."""
    from ops.address_ops import is_address
    if not is_address(sender):
        return {"ok": False, "reason": "sender is not an address"}
    try:
        mb = int(max_block)
    except Exception:
        return {"ok": False, "reason": "max_block missing"}
    # the tx must still be able to land: at most the wallet's proving budget ahead, and not already past
    if not (int(tip) < mb <= int(tip) + POSW_TARGET_MARGIN + 30):
        return {"ok": False, "reason": f"max_block {mb} not within ({tip}, {tip + POSW_TARGET_MARGIN + 30}]"}
    if not _valid_device(device):
        return {"ok": False, "reason": "device statement malformed or too large"}
    # A CHIP'S HAND-BACK IS VERIFIED ON ARRIVAL AND HAS ITS OWN SLOTS (2026-12-16 review). Shape-checked only, four
    # junk statements per sender filled the store and refused the real hand-back for its whole window. A vendor-
    # endorsed statement needs nothing the future decides — the enrolment record and the anchor block (150 below
    # max_block, so already ~30+ blocks deep at any drop this accepts) — so it is checked here exactly as the
    # register will be, and only a certify the chip really made for THIS sender is kept. Each shape is counted apart,
    # so neither crowds the other out.
    # A WEBAUTHN DROP IS VERIFIED ON ARRIVAL TOO (2026-12-17 audit). Shape-checked only, four junk statements naming a
    # sender filled that sender's slots on every relay (one forward hop reaches 32 peers, which skip the rate limit),
    # refilled each window, and ~500 of 16 KB filled the whole byte budget. Everything but the certificate clock is
    # known now and agreed_time(tip) is agreed data, so the kernel judges it here and a junk drop needs a real device.
    # INVARIANT: every drop in the store, of either shape, has passed the kernel for THIS sender, anchor and max_block,
    # and no WebAuthn drop counts against an ek drop's room (or the reverse).
    ek = _is_ek_shape(device)
    reason = _ek_refusal(sender, mb, device) if ek else _webauthn_refusal(sender, mb, device, int(tip))
    if reason:
        return {"ok": False, "reason": reason}
    h, size = _identity_and_size(device)
    dks = drop_binding_keys(device, mb)
    with _lock:
        _prune(int(tip))
        lst = _drops.get(sender)
        if lst is None:
            if len(_drops) >= MAX_DROPS and not ek:
                return {"ok": False, "reason": "drop store full"}
            lst = _drops[sender] = []
        if any(b["h"] == h for b in lst):
            return {"ok": True, "dup": True}                       # the same statement again (a forward echo)
        if sum(_is_ek_shape(b["device"]) == ek for b in lst) >= MAX_PER_SENDER:
            return {"ok": False, "reason": "too many pending statements for this sender"}
        if _bytes[0] + size > MAX_BYTES and not ek:
            return {"ok": False, "reason": "drop store byte budget exhausted"}
        # COPY THE STATEMENT BY ITS OWN SHAPE. This rebuilt the dict as {att, cdj, rp} unconditionally,
        # so a vendor-endorsed {ek, id, certinfo, sig} passed the validator two lines up and then died on
        # KeyError: 'att' here — and the caller wrapped the drop in a bare except, so the first TPM proof
        # produced on real silicon vanished with no error anywhere. Whitelist per shape rather than
        # storing the caller's dict wholesale, so an oversized or unexpected extra field cannot ride in.
        kept = ({k: device[k] for k in ("ek", "id", "certinfo", "sig")} if _is_ek_shape(device)
                else {k: device[k] for k in ("att", "cdj", "rp")})
        # the binding handle rides along so a wallet can tell its own device's proof from a stranger's (dropIsOwnDevice)
        lst.append({"device": kept, "devkey": dks[0] if dks else None, "devkeys": list(dks),
                    "max_block": mb, "at": time.time(), "h": h, "size": size})
        _bytes[0] += size
    return {"ok": True}


def _prune(tip: int):
    for s in list(_drops):
        keep = [b for b in _drops[s] if b["max_block"] > tip]
        _bytes[0] -= sum(b["size"] for b in _drops[s] if b["max_block"] <= tip)
        if keep:
            _drops[s] = keep
        else:
            _drops.pop(s, None)
    if _bytes[0] < 0:
        _bytes[0] = 0


def pickup(sender: str, tip: int, consume: bool = False):
    """The NEWEST drop for `sender`, or None (compat). `consume` removes every drop of the sender."""
    lst = pickup_all(sender, tip, consume)
    return lst[-1] if lst else None


def pickup_all(sender: str, tip: int, consume: bool = False):
    """Every live drop for `sender` (oldest first). `consume` removes them (the node that owns the key takes them)."""
    with _lock:
        _prune(int(tip))
        lst = _drops.get(sender) or []
        out = [dict(b) for b in lst]
        if lst and consume:
            _bytes[0] -= sum(b["size"] for b in lst)
            _drops.pop(sender, None)
        return out


def count() -> int:
    with _lock:
        return sum(len(v) for v in _drops.values())


# --- the node's side ------------------------------------------------------------------------------------------

def lease_state(address: str, tip: int) -> dict:
    """{registered, last_recert_epoch, epoch, renewable, wants} for the node's own identity.
    wants = no lease at all, or a timely renewal is possible (FIDELITY_MIN_GAP_EPOCHS since the last recert — the
    same spacing the fidelity step rewards, so a tap is never wasted on a renewal that earns nothing)."""
    from ops.account_ops import get_account
    from ops import kv_ops
    try:
        acc = get_account(address, create_on_error=False) or {}
    except Exception:
        acc = {}
    try:
        last = int(kv_ops.recert_latest(address))
    except Exception:
        last = -1
    epoch = int(tip) // EPOCH_LENGTH
    registered = int(acc.get("registered", 0) or 0) == 1
    renewable = last >= 0 and epoch - last >= FIDELITY_MIN_GAP_EPOCHS
    return {"address": address, "registered": registered, "last_recert_epoch": last, "epoch": epoch,
            "fidelity": int(acc.get("fidelity", 0) or 0), "renewable": renewable,
            "wants": (not registered) or renewable, **bind_info(address, acc)}


def bind_info(address: str, acc: dict | None = None) -> dict:
    """{bind_mode, bind_cls, bind_live, bind_epoch} for an identity (doc/device-attestation.md §"Binding modes"):
    bind_mode "perm" when the account's `devkey` row still points back at it in permanent mode (it renews without a
    statement), "lease" otherwise. Read-only, never raises."""
    from ops import kv_ops
    out = {"bind_mode": "lease", "bind_cls": None, "bind_handle": None, "bind_live": False, "bind_epoch": -1}
    try:
        if acc is None:
            from ops.account_ops import get_account
            acc = get_account(address, create_on_error=False) or {}
        dk = acc.get("devkey")
        if isinstance(dk, str) and dk:
            out["bind_cls"] = dk.split(":", 1)[0]
            # The HANDLE, not just the class. A reader shown "attested" with no identifier cannot check
            # anything; this is the exact value consensus binds on, so it can be compared against the
            # chain. Read-only and derived — it adds nothing to state.
            out["bind_handle"] = dk
            row = kv_ops.devbind_get(dk)
            if row and row[0] == address and row[2] == "perm":
                out.update({"bind_mode": "perm", "bind_live": True, "bind_epoch": int(row[1])})
    except Exception:
        pass
    return out


def _binding_live(key, address, epoch, mode, epoch_now: int, present) -> bool:
    """live = the chain says present AND the binding is current: a permanent row for life, an assert-class row (its
    credential renews without refreshing the statement epoch) while present, a leased row within its class's lease.
    ONE rule for the Devices donut and the device map, so the two can never count a different network."""
    from protocol import LEASE_ASSERT_CLASSES, lease_epochs_for
    cls = key.split(":", 1)[0]
    within = int(epoch_now) - int(epoch) <= lease_epochs_for(cls, epoch_now)
    return address in present and (mode == "perm" or cls in LEASE_ASSERT_CLASSES or within)


def device_histogram(rows, epoch_now: int, present) -> dict:
    """Device population by class, from devbind rows: {cls: {"total": n, "live": n}} plus totals.

    "/stats should display types of mining devices and their representation" (operator 2026-09-13).

    `rows` are (device_key, address, epoch, mode) as devbind_rows() returns them; `present` is the set of
    addresses in the open registry right now. A binding is LIVE when it still vouches for a present
    collector: a permanent one (Ledger/Trezor) for as long as its account is present, a leased one only
    while the lease from its last statement has not run out (POSW_LEASE_EPOCHS) AND the account is
    present. "total" counts every binding the chain has ever recorded under that class, live or not, so the
    two numbers together say both what the network runs on today and what it has seen. Pure — no reads,
    no clock — so it can be tested with a list."""
    out = {}
    present = set(present or ())
    for key, address, epoch, mode in rows:
        # NOT EVERY ROW IN THAT TABLE IS A DEVICE. "tpmek:<identity>" is kv_ops.tpm_enrol_open_set's
        # bookkeeping — one open enrolment per chip — parked in the devbind sub-DB. It surfaced on the
        # first live render as a fifth slice, "Attested device — 0.0%": four rows, none live, no device.
        if key.startswith("tpmek:"):
            continue
        cls = key.split(":", 1)[0] if ":" in key else "unknown"
        slot = out.setdefault(cls, {"total": 0, "live": 0})
        slot["total"] += 1
        if _binding_live(key, address, epoch, mode, epoch_now, present):
            slot["live"] += 1
    return {"classes": out,
            "live_total": sum(v["live"] for v in out.values()),
            "bound_total": sum(v["total"] for v in out.values())}


# The map's four markers. A class the map does not know yet is drawn as "other" rather than dropped, so a new device
# class shows up on the map the day it binds instead of silently shrinking the count.
DEVICE_MAP_KINDS = {"android-key": "phone", "apple": "phone", "tpm": "pc", "ek": "pc", "ledger": "wallet", "trezor": "wallet"}


def live_device_classes(rows, epoch_now: int, present) -> dict:
    """{address: class} for every LIVE binding — the same rows and the same liveness rule as device_histogram, so the
    map shows exactly the devices the donut counts. Pure."""
    present = set(present or ())
    out = {}
    for key, address, epoch, mode in rows:
        if key.startswith("tpmek:"):
            continue
        if _binding_live(key, address, epoch, mode, epoch_now, present):
            out[address] = key.split(":", 1)[0]
    return out


def device_map(live: dict, ips: dict, geo: dict) -> dict:
    """The device layer of the network map: live {address: class}, the last IP each address registered from
    (identity_log.latest_ips) and the relay's IP geolocation -> {"devices": [{lat, lon, kind, n, cc, country}],
    "device_counts": {kind: n, "unlocated": n}, "device_countries": [{cc, country, count}]}.

    PRIVACY: what leaves is a COUNT per whole-degree cell (~100 km) and per country. No address, no IP and no city
    is in the output — the identity log stays node-local (ops/identity_log), and a cell holding one phone names a
    region, not a street. Pure, so tests/test_a_device_map_places_every_live_device_and_names_no_one.py pins it."""
    cells, counts, by_country = {}, {}, {}
    for address, cls in sorted(live.items()):
        kind = DEVICE_MAP_KINDS.get(cls, "other")
        counts[kind] = counts.get(kind, 0) + 1
        g = geo.get(ips.get(address) or "") or {}
        if g.get("lat") is None or g.get("lon") is None:
            counts["unlocated"] = counts.get("unlocated", 0) + 1
            continue
        lat, lon = int(round(float(g["lat"]))), int(round(float(g["lon"])))
        cell = cells.setdefault((lat, lon, kind), {"lat": lat, "lon": lon, "kind": kind, "n": 0,
                                                   "cc": g.get("cc"), "country": g.get("country")})
        cell["n"] += 1
        key = (g.get("cc") or "??", g.get("country") or "Unknown")
        by_country[key] = by_country.get(key, 0) + 1
    return {"devices": [cells[k] for k in sorted(cells)],
            "device_counts": counts,
            "device_countries": [{"cc": cc, "country": c, "count": n}
                                 for (cc, c), n in sorted(by_country.items(), key=lambda kv: (-kv[1], kv[0]))]}


def renew_without_statement(memserver, tip: int, logger=None) -> dict:
    """A node bound for life to a hardware wallet renews its presence lease with a register tx that carries NO
    statement (accepted by validation only while its devbind row points back at it). Same merge + gossip path as
    a dropped statement; the identity log records it as bind "renew"."""
    from ops.transaction_ops import construct_register_tx
    target = int(tip) + RENEW_TARGET_MARGIN      # (>= 30: gen 25's DEVICE_BIND_PERMANENT_HEIGHT, 1 from gen 26, is deleted)
    tx = construct_register_tx(memserver.keydict, target)
    result = memserver.merge_transaction(tx, user_origin=True)
    ok = bool(isinstance(result, dict) and result.get("result"))
    _note_attempt("renew", ok, result.get("message") if isinstance(result, dict) else result, tip, max_block=target)
    try:
        from ops import identity_log
        identity_log.record("self", tx, ok, None if ok else (result.get("message") if isinstance(result, dict) else result))
    except Exception:
        pass
    if ok:
        try:
            memserver.enqueue_gossip(tx)
        except Exception:
            pass
    if logger:
        (logger.warning if ok else logger.error)(
            f"node attest: {'renewed' if ok else 'renewal REJECTED for'} own hardware-bound identity "
            f"{memserver.address[:12]}… without a statement (max_block {target})"
            + ("" if ok else f": {result.get('message') if isinstance(result, dict) else result}"))
    return result if isinstance(result, dict) else {"result": ok}


def _own_register_pending(memserver) -> bool:
    try:
        pool = memserver.transaction_pool
        txs = pool.values() if isinstance(pool, dict) else pool
        return any(isinstance(t, dict) and t.get("recipient") == "register" and t.get("sender") == memserver.address
                   for t in txs)
    except Exception:
        return False


def poll_peers(address: str, peers, port: int, timeout: float = 4.0, limit: int = 8, skip=None):
    """Ask up to `limit` peers for drops addressed to `address`; the first peer holding one the node has not already
    refused (`skip`: set of "max_block:sha256(att)") wins. Plain urllib — call it from a helper thread, never from
    the peer loop itself (a blocking probe there starved block sync on 2026-09-07)."""
    import json
    import urllib.request as _rq
    from config import hostport
    skip = skip or set()
    for peer in list(peers)[:limit]:
        try:
            with _rq.urlopen(f"http://{hostport(peer, port)}/node_attest_pickup?sender={address}", timeout=timeout) as r:  # nosec B310 # literal http:// to a peer/loopback host; redirects guarded process-wide (ops/outbound_guard.py)
                d = json.loads(r.read().decode())
            cands = d.get("drops") if isinstance(d, dict) and isinstance(d.get("drops"), list) else ([d.get("drop")] if isinstance(d, dict) else [])
            for b in reversed(cands):
                if not (isinstance(b, dict) and _valid_device(b.get("device")) and b.get("max_block")):
                    continue
                key = drop_key(b["max_block"], b["device"])      # either shape — see drop_key
                if key in skip:
                    continue
                return {"device": b["device"], "max_block": int(b["max_block"]), "from": peer, "key": key}
        except Exception:
            continue
    return None


def _tip_of(memserver) -> int:
    try:
        return int(memserver.latest_block["block_number"])
    except Exception:
        return 0


def drop_binding_keys(device, max_block) -> tuple:
    """The handles under which consensus takes `device` as the account's own device, for a register landing at
    `max_block` (the height validation derives them at, transaction_ops "at the tx's own height"): the canonical key with
    the phone apps pinned at that height, then the phone's certificate key when it differs (the same app instance moving
    to its phone-id key renews as the same phone). () when none can be derived. Node-local and advisory: validation
    derives its own."""
    try:
        import protocol as _p
        from ops.device_attest import device_binding_key
        apps = _p.android_device_apps_at(int(max_block))
        dkey = device_binding_key(device, _p.DEVICE_BIND_MAX_CERT_SECS, strict=True, canonical=True, device_apps=apps)
        out = [dkey] if dkey else []
        if apps:
            cert = device_binding_key(device, _p.DEVICE_BIND_MAX_CERT_SECS, strict=True, canonical=True)
            if cert and cert not in out:
                out.append(cert)
        return tuple(out)
    except Exception:
        return ()


def drop_binding_key(device, max_block):
    """The first of drop_binding_keys (the key the register would bind on), or None."""
    ks = drop_binding_keys(device, max_block)
    return ks[0] if ks else None


def _bound_elsewhere(own: str, address: str) -> bool:
    """True only when the chain's binding row for the account's device names ANOTHER address: that device has moved
    away and no longer vouches for this one, so the node is back where a node with no device starts.

    INVARIANT (2026-12-18 review): a node with no device takes the first statement that arrives, so a stranger can spend
    one real device to bind a fresh node, then move it away. Read only from `devkey`, the node then refused every other
    device for good, its operator's own included, until they found the attest_device config key. Releasing it here
    grants nothing a fresh node does not already grant. FAIL CLOSED: a missing or unreadable row keeps the node bound
    (only a row naming someone else releases it)."""
    try:
        from ops import kv_ops
        row = kv_ops.devbind_get(own)
        return bool(row) and str(row[0]) != str(address)
    except Exception:
        return False


def foreign_device_reason(address: str, device, max_block, config: dict | None = None) -> str:
    """"" when a dropped statement may renew `address` without its owner choosing it, else the reason it may not.
    It may when it is the account's own bound device (its `devkey`, under either handle drop_binding_keys names), when
    the account has no device yet (the operator's first statement) or its device has since been bound to another
    address (_bound_elsewhere), or when the operator named that device as
    `attest_device` in private/config.json (how a node moves to a new device). Anything else is a stranger's proof
    (see register_from_drop)."""
    own = bind_info(address).get("bind_handle")
    if not own or _bound_elsewhere(own, address):
        return ""
    keys = drop_binding_keys(device, max_block)
    if own in keys:
        return ""
    if config is None:
        try:
            from config import get_config
            config = get_config() or {}
        except Exception:
            config = {}
    pin = str(config.get("attest_device") or "")
    if pin and pin in keys:
        return ""
    key = keys[0] if keys else ""
    return (f"this node renews with its own device ({own[:28]}…); the proof that arrived is from another device "
            f"({(key or 'unknown')[:28]}…). To move the node to that device, set \"attest_device\": \"{key}\" "
            f"in private/config.json")


def register_from_drop(memserver, blob: dict, logger=None) -> dict:
    """Build + sign the node's own register tx around the dropped attestation and merge it like a wallet submission
    (the merge runs the full consensus validation, kernel included). Gossips on accept; logs to the identity log."""
    from ops.transaction_ops import construct_register_tx
    # ONLY THIS NODE'S OWN DEVICE RENEWS IT UNASKED (2026-12-18 review). A drop is verified as a proof made FOR this
    # address, not as one made BY the operator's device, and anyone's device can make one. Used as it arrived, a
    # stranger's proof rebound the node onto the stranger's device, and that device could later be moved away, ending
    # the node's lease. INVARIANT: every path that signs a register around a dropped statement passes here first
    # (the local store and the peer poll both reach this function; the wallet keeps the same rule, interface.js
    # dropIsOwnDevice).
    _why = foreign_device_reason(memserver.address, blob["device"], int(blob["max_block"]))
    if _why:
        _note_attempt("drop", False, _why, _tip_of(memserver), max_block=int(blob["max_block"]),
                      via=str(blob.get("from", "local")), shape="ek" if _is_ek_shape(blob["device"]) else "webauthn")
        if logger:
            logger.warning(f"node attest: left a dropped attestation unused: {_why}")
        return {"result": False, "message": _why}
    tx = construct_register_tx(memserver.keydict, blob["max_block"], device=blob["device"])
    result = memserver.merge_transaction(tx, user_origin=True)
    ok = bool(isinstance(result, dict) and result.get("result"))
    try:
        _tip = int(memserver.latest_block["block_number"])
    except Exception:
        _tip = 0
    _note_attempt("drop", ok, result.get("message") if isinstance(result, dict) else result, _tip,
                  max_block=int(blob["max_block"]), via=str(blob.get("from", "local")),
                  shape="ek" if _is_ek_shape(blob["device"]) else "webauthn")
    try:
        from ops import identity_log
        identity_log.record("self", tx, ok)
    except Exception:
        pass
    if ok:
        try:
            memserver.enqueue_gossip(tx)
        except Exception:
            pass
    if logger:
        (logger.warning if ok else logger.error)(
            f"node attest: {'registered' if ok else 'REJECTED'} own open-lane identity {memserver.address[:12]}… "
            f"from a dropped attestation (max_block {blob['max_block']}, via {blob.get('from', 'local')})"
            + ("" if ok else f": {result.get('message') if isinstance(result, dict) else result}"))
    return result if isinstance(result, dict) else {"result": ok}


class NodeAttestPoller:
    """Peer-loop helper: when the node wants a lease, look for a drop (local store first, then peers) every
    POLL_EVERY s and register from it. Cheap when nothing is wanted (one account read per poll).

    NEVER BLOCK THE CALLER. The first version polled up to 8 peers with 4 s timeouts INLINE on the peer loop; an
    unregistered relay (this box, 2026-09-07 13:14) therefore spent 21-33 s per peer-loop pass on it, the pass that
    also syncs blocks, and fell 100 blocks behind the fleet while wallets hit a stale relay. The peer poll now runs
    on its own daemon thread (one in flight at a time, short timeouts, a few peers per round, round-robin), and tick()
    returns immediately."""

    def __init__(self, memserver, logger, port: int):
        self.memserver, self.logger, self.port = memserver, logger, port
        self._last = 0.0
        self._thread = None
        self._rr = 0
        self.refused: dict = {}      # "max_block:sha256(att)" -> refused-at tip — never rebuild a statement the mempool refused

    def tick(self):
        now = time.time()
        if now - self._last < POLL_EVERY:
            return
        if self._thread is not None and self._thread.is_alive():
            return                                          # a poll is still running: never stack them
        self._last = now
        try:
            tip = int(self.memserver.latest_block["block_number"])
        except Exception:
            return
        try:
            st = lease_state(self.memserver.address, tip)
        except Exception:
            return
        if not st["wants"] or _own_register_pending(self.memserver):
            return
        # BOUND FOR LIFE (doc/device-attestation.md §"Binding modes"): the operator attested this node once with a
        # hardware wallet; from then on the node renews its own lease with a statement-free register — no drop, no
        # operator. One attempt per poll; a refusal (e.g. the device was rebound elsewhere) falls through to the drop
        # path, which is how a fresh statement reaches it.
        if st.get("bind_mode") == "perm" and st.get("bind_live"):
            r = renew_without_statement(self.memserver, tip, self.logger)
            if r.get("result"):
                return
        # forget refusals whose statement can no longer land
        for k in [k for k in self.refused if int(k.split(":")[0]) <= tip]:
            self.refused.pop(k, None)
        for blob in pickup_all(self.memserver.address, tip, consume=True):
            key = drop_key(blob["max_block"], blob["device"])    # either shape — see drop_key (the drop is already consumed)
            if key in self.refused:
                continue
            r = register_from_drop(self.memserver, blob, self.logger)
            if r.get("result"):
                return
            self.refused[key] = tip
        peers = list(self.memserver.peers)
        if not peers:
            return
        # a slice of 3 peers per round, rotating, so a dead peer costs at most one short timeout per minute
        self._rr = (self._rr + 3) % max(1, len(peers))
        batch = (peers + peers)[self._rr:self._rr + 3]
        self._thread = threading.Thread(target=self._poll_bg, args=(batch,), daemon=True, name="node-attest-poll")
        self._thread.start()

    def _poll_bg(self, batch):
        try:
            blob = poll_peers(self.memserver.address, batch, self.port, timeout=1.5, limit=3, skip=set(self.refused))
            if blob is not None:
                r = register_from_drop(self.memserver, blob, self.logger)
                if not r.get("result"):
                    self.refused[blob["key"]] = int(self.memserver.latest_block["block_number"])
        except Exception as e:
            if self.logger:
                self.logger.debug(f"node attest poll: {e}")
