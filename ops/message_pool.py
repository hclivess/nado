"""Off-chain end-to-end-encrypted message pool (doc/messaging.md).

A node-local, gossiped, EPHEMERAL store of opaque encrypted message envelopes — mirrors the transaction
mempool but is NEVER put in a block, never hashed into state, never validated by consensus. A node with a
corrupt/empty message pool is still a fully valid node. Messages carry a recipient DETECTION TAG (not a
cleartext recipient); a client lists tags since a cursor, matches its own, and fetches only its own bodies.

The pool does NOT decrypt anything — it stores/forwards ciphertext. It enforces only:
  - shape + size caps (a hard memory bound),
  - a fresh-enough timestamp,
  - a per-message proof-of-work (cheap for a human, painful for a flood),
  - REGISTERED sender + valid ML-DSA signature — injected by the node (chain + crypto live outside ops).

Pure and deterministic given (now, injected checks); unit-testable with stubbed checks. Thread-safe: every
mutator + save() holds an internal lock — the HTTP handlers run add_message/add_prekey on executor threads
concurrently while the message loop saves from its own thread (the old "caller's concern" note described a
lock discipline that never existed: concurrent adds could share a seq, and packb over a mid-insert dict
raised "dictionary changed size during iteration", failing the save exactly when the pool was busiest).
"""

import threading

from ops import codec

from hashing import blake2b_hash

# --- off-chain messaging parameters (NOT consensus — safe to tune per release) -----------------------------
MSG_POOL_MAX_BYTES = 5 * 1024 * 1024  # PRIMARY bound: total envelope bytes held; oldest-accepted ROTATED out
                                      # as new ones arrive (a ring buffer by seq), so an undelivered message
                                      # lives as long as the pool's churn allows — days to months on a quiet net
MSG_TTL_SECONDS   = 90 * 24 * 3600    # BACKSTOP only: the oldest a message may be (by ts on accept, by recv in
                                      # gc). Was 7 days as the primary reaper; rotation by bytes replaced that.
MSG_MAX_COUNT     = 100_000           # secondary hard cap on pooled message COUNT (oldest evicted first)
MSG_MAX_BYTES     = 16 * 1024         # max single envelope size (16 KiB) — ratchet header + body ciphertext
MSG_TS_SKEW       = 2 * 3600          # reject envelopes whose ts is >2 h in the future (clock-skew slack)
MSG_POW_BITS      = 12                # per-message hashcash difficulty (leading zero bits) — ~a few k hashes
PREKEY_MAX_BYTES  = 32 * 1024         # a prekey bundle (identity + signed prekey + one-time prekeys) cap

# Messaging hashcash domain (client mirror: static/messaging.js).
DOMAIN_MSG_POW = "msg-pow-v1"

# EVERY SCHEME FOR EVERY SURFACE (protocol.py, issue #219): an envelope and a prekey bundle carry the sender's public key
# and signature, sized for ML-DSA-44 under MSG_MAX_BYTES — an SLH-DSA signature alone (15,712 hex) is nearly the whole
# 16 KiB, so an account of that scheme could never send. Each cap grows by exactly what the sender's scheme carries
# beyond ML-DSA-44's key + signature (signatures.alg_of_key), so the body room is the same for every scheme.
def witness_extra(public_key) -> int:
    from signatures import algs_of_key
    from protocol import SIG_SCHEME_SIZES
    algs = algs_of_key(public_key)
    if not algs:
        return 0
    # an SLH-DSA key may be of either set (both 32 bytes, protocol.py "SLH-DSA-SHA2-128f"): room for the larger signature
    base_pk, base_sig, _ = SIG_SCHEME_SIZES["mldsa44"]
    return max(0, max(SIG_SCHEME_SIZES[a][0] + SIG_SCHEME_SIZES[a][1] for a in algs) - (base_pk + base_sig))


_ENVELOPE_FIELDS = ("v", "sender", "public_key", "tag", "hdr", "nonce", "ct", "ts", "pow", "sig")
_PREKEY_FIELDS   = ("address", "public_key", "ik_pub", "spk_pub", "spk_ts", "ts", "sig")


def pow_preimage(env: dict) -> list:
    """The canonical hashcash pre-image: everything the PoW commits to EXCEPT the pow nonce + signature."""
    return [DOMAIN_MSG_POW, env.get("sender", ""), env.get("tag", ""), env.get("ct", ""), env.get("ts", 0)]


def pow_ok(env: dict, bits: int = MSG_POW_BITS) -> bool:
    """A message's `pow` is valid iff blake2b(preimage + [pow]) has >= `bits` leading zero BITS.
    Deterministic + browser-reproducible (same blake2b_hash the rest of the chain uses)."""
    digest = blake2b_hash(pow_preimage(env) + [env.get("pow", "")])
    return _leading_zero_bits(digest) >= bits


def _leading_zero_bits(hexdigest: str) -> int:
    """leading zero BITS of a hex digest (nibble-walk, integer-only) — the hashcash difficulty measure"""
    n = 0
    for ch in hexdigest:
        v = int(ch, 16)
        if v == 0:
            n += 4
            continue
        # partial nibble: 8->0b1000 (0 leading), 4->1, 2->2, 1->3
        n += (3 - (v.bit_length() - 1))
        break
    return n


def message_id(env: dict) -> str:
    """Content id = blake2b over the whole envelope (all fields incl. sig). Dedup key + fetch handle."""
    return blake2b_hash([env.get(f, "") for f in _ENVELOPE_FIELDS])


_SIGNED_FIELDS = tuple(f for f in _ENVELOPE_FIELDS if f != "sig")


def signing_digest(env: dict) -> str:
    """The blake2b hash the sender's ML-DSA signature covers — every envelope field EXCEPT `sig` (so it
    binds the pow + content; pow is mined BEFORE signing, no circularity). The client signs unhex(this);
    the node verifies the same. Browser-reproducible (identical field order + canonical_bytes)."""
    return blake2b_hash([env.get(f, "") for f in _SIGNED_FIELDS])


_PREKEY_SIGNED_FIELDS = tuple(f for f in _PREKEY_FIELDS if f != "sig")


def prekey_signing_digest(bundle: dict) -> str:
    """The blake2b hash a prekey bundle's ML-DSA self-signature covers (every field except `sig`)."""
    return blake2b_hash([bundle.get(f, "") for f in _PREKEY_SIGNED_FIELDS])


class MessagePool:
    def __init__(self, ttl_seconds=MSG_TTL_SECONDS, max_count=MSG_MAX_COUNT,
                 max_bytes=MSG_MAX_BYTES, pow_bits=MSG_POW_BITS, max_pool_bytes=MSG_POOL_MAX_BYTES):
        """Every cap/difficulty is injectable so tests run with tiny limits and cheap PoW; production
        uses the module defaults. Nothing here is consensus — two nodes with different knobs still agree
        on the chain."""
        self.ttl = ttl_seconds
        self.max_count = max_count
        self.max_bytes = max_bytes
        self.max_pool_bytes = max_pool_bytes
        self.pow_bits = pow_bits
        self._seq = 0                 # monotonic cursor; every accepted message gets the next seq
        self.messages = {}            # msg_id -> {"env": envelope, "recv": ts, "seq": n, "size": wire bytes}
        self.total_bytes = 0          # running sum of record["size"] — the rotation budget's meter
        self.prekeys = {}             # address -> {"bundle": bundle, "ts": spk_ts-or-ts}
        self._lock = threading.Lock() # guards every mutation + save snapshot (see module docstring)
        self._dirty = False           # set on mutation; save() skips (and clears) when nothing changed

    # ---- messages -----------------------------------------------------------------------------------------
    def add_message(self, env, now, is_registered, verify_sig) -> tuple:
        """Validate + insert an envelope. Returns (ok: bool, reason: str, msg_id: str|None).
        `is_registered(addr) -> bool` and `verify_sig(public_key, sender, env) -> bool` are injected by the
        node (chain state + ML-DSA verification). Idempotent: re-adding a known msg_id is a benign no-op."""
        if not isinstance(env, dict):
            return False, "not a dict", None
        if any(f not in env for f in _ENVELOPE_FIELDS):
            return False, "missing field", None
        size = _rough_size(env)
        if size > self.max_bytes + witness_extra(env.get("public_key")):
            return False, "too big", None
        ts = env.get("ts")
        if not isinstance(ts, int):
            return False, "bad ts", None
        if ts > now + MSG_TS_SKEW:
            return False, "ts in the future", None
        if ts < now - self.ttl:
            return False, "ts too old", None
        if not pow_ok(env, self.pow_bits):
            return False, "insufficient pow", None
        mid = message_id(env)
        if mid in self.messages:
            return True, "duplicate", mid            # already have it — benign
        # crypto/chain gates last (most expensive): registered sender + valid signature
        if not is_registered(env["sender"]):
            return False, "sender not registered", None
        if not verify_sig(env["public_key"], env["sender"], env):
            return False, "bad signature", None
        with self._lock:
            if mid in self.messages:                 # re-check under the lock (raced duplicate)
                return True, "duplicate", mid
            self._seq += 1
            self.messages[mid] = {"env": env, "recv": now, "seq": self._seq, "size": size}
            self.total_bytes += size
            self._evict_over_cap()
            self._dirty = True
        return True, "ok", mid

    def get_message(self, msg_id):
        """Fetch one envelope by content id, or None if unknown/expired/evicted. Recipients call this
        only for the tags they matched in list_tags, so the node never learns which tags are theirs
        beyond the fetch pattern itself."""
        row = self.messages.get(msg_id)
        return row["env"] if row else None

    def list_tags(self, since_seq=0, limit=5000) -> list:
        """Ordered [{"seq", "tag", "id"}] for seq > since_seq — the recipient scans these, matches its own
        tags, then fetches only its own bodies. `next` cursor = the max seq returned."""
        # under the lock: add_message (HTTP worker thread) and gc/_evict_over_cap (message loop) mutate
        # `messages` concurrently, and iterating a dict while another thread resizes it raises
        # RuntimeError ("dictionary changed size during iteration") — /tags answered 500 to the reader
        with self._lock:
            rows = [r for r in self.messages.values() if r["seq"] > since_seq]
        rows.sort(key=lambda r: r["seq"])
        return [{"seq": r["seq"], "tag": r["env"]["tag"], "id": message_id(r["env"])} for r in rows[:limit]]

    def cursor(self) -> int:
        """current max seq — the since_seq a client resumes list_tags from to see only new arrivals"""
        return self._seq

    def drop(self, msg_id) -> bool:
        """Explicit removal (e.g. on a delivery ack). Returns True if it was present."""
        with self._lock:
            rec = self.messages.pop(msg_id, None)
            if rec is not None:
                self.total_bytes -= rec.get("size", 0)
                self._dirty = True
            return rec is not None

    # ---- prekey bundles (the off-chain directory) -------------------------------------------------------
    def add_prekey(self, bundle, is_registered, verify_sig) -> tuple:
        """Publish/replace an address's signed prekey bundle. Newest (by spk_ts/ts) wins."""
        if not isinstance(bundle, dict) or any(f not in bundle for f in _PREKEY_FIELDS):
            return False, "bad bundle"
        if _rough_size(bundle) > PREKEY_MAX_BYTES + witness_extra(bundle.get("public_key")):
            return False, "too big"
        addr = bundle["address"]
        if not is_registered(addr):
            return False, "not registered"
        if not verify_sig(bundle["public_key"], addr, bundle):
            return False, "bad signature"
        new_ts = bundle.get("spk_ts") or bundle.get("ts") or 0
        with self._lock:
            cur = self.prekeys.get(addr)
            if cur and cur["ts"] >= new_ts:
                return True, "stale"                 # keep the newer one already held
            self.prekeys[addr] = {"bundle": bundle, "ts": new_ts}
            self._dirty = True
        return True, "ok"

    def get_prekey(self, address):
        """newest published prekey bundle for an address, or None — verified at add_prekey time,
        returned as-is"""
        row = self.prekeys.get(address)
        return row["bundle"] if row else None

    # ---- housekeeping -----------------------------------------------------------------------------------
    def gc(self, now) -> int:
        """Reap TTL-expired messages. Returns how many were removed. Called from the message loop
        each save interval (it previously had NO caller, so expired envelopes lived until restart)."""
        with self._lock:
            dead = [mid for mid, r in self.messages.items() if now - r["recv"] > self.ttl]
            for mid in dead:
                self.total_bytes -= self.messages.pop(mid).get("size", 0)
            self._dirty = self._dirty or bool(dead)
            return len(dead)

    def _evict_over_cap(self):
        """ROTATION: enforce the byte budget (max_pool_bytes, the primary bound) and the count cap by
        evicting the LOWEST-seq (oldest-accepted) messages first — a ring buffer keyed by arrival order.
        A flood can therefore only displace old traffic, never grow the pool, and each displacing message
        still costs its own PoW (DoS floor). Caller holds the lock. Inserts are append-only in seq order,
        so the dict's iteration order IS seq order (except after load(), which sorts once)."""
        if len(self.messages) <= self.max_count and self.total_bytes <= self.max_pool_bytes:
            return
        for mid in list(self.messages):                          # oldest first
            if len(self.messages) <= self.max_count and self.total_bytes <= self.max_pool_bytes:
                break
            self.total_bytes -= self.messages.pop(mid).get("size", 0)

    def stats(self) -> dict:
        """pool counters for the node's status/monitoring surface"""
        return {"messages": len(self.messages), "prekeys": len(self.prekeys), "cursor": self._seq,
                "bytes": self.total_bytes, "max_bytes": self.max_pool_bytes}

    # ---- persistence: survive a node RESTART (the pool is otherwise in-memory, so a restart silently
    #      dropped every undelivered DM + published prekey). Opaque encrypted envelopes, so this is just bytes.
    def save(self, path) -> bool:
        """Atomically persist messages + prekeys + cursor to `path` (tmp + fsync + os.replace).
        Skips (returns False) when nothing changed since the last save — the pool was previously
        re-packed + fsynced every interval even when idle. The pack runs on a snapshot taken under
        the lock, so a concurrent add can no longer raise mid-pack (see module docstring)."""
        import os
        with self._lock:
            if not self._dirty:
                return False
            snapshot = {"seq": self._seq, "messages": dict(self.messages), "prekeys": dict(self.prekeys)}
            self._dirty = False
        blob = codec.pack(snapshot)
        tmp = f"{path}.tmp"
        with open(tmp, "wb") as f:
            f.write(blob); f.flush(); os.fsync(f.fileno())
        os.replace(tmp, path)
        return True

    def load(self, path, now) -> int:
        """Load a persisted pool on boot, dropping TTL-expired messages. Returns messages kept. No-op if
        the file is missing/corrupt (a fresh/empty pool is always valid)."""
        import os
        if not os.path.isfile(path):
            return 0
        try:
            with open(path, "rb") as f:
                data = codec.unpack(f.read())
        except Exception:
            return 0
        self._seq = int(data.get("seq", 0) or 0)
        kept = [(k, v) for k, v in (data.get("messages") or {}).items()
                if isinstance(v, dict) and now - int(v.get("recv", 0)) <= self.ttl]
        kept.sort(key=lambda kv: kv[1].get("seq", 0))            # restore seq order (rotation relies on it)
        for _, v in kept:
            if "size" not in v:                                  # pre-rotation file: size it once now
                v["size"] = _rough_size(v.get("env"))
        self.messages = dict(kept)
        self.total_bytes = sum(v["size"] for v in self.messages.values())
        self.prekeys = dict(data.get("prekeys") or {})
        before = len(data.get("messages") or {})
        self._evict_over_cap()                                   # budget may have shrunk between releases
        # dirty iff the load itself changed state vs the file (reap/rotation dropped something):
        # a drop must be persisted by the next save, an untouched load needs no re-write.
        self._dirty = len(self.messages) != before
        return len(self.messages)


def _rough_size(obj) -> int:
    """EXACT wire size of the envelope (the JSON codec bytes). This is the ONLY size gate on an untrusted
    message, so it must be exact: the previous heuristic summed len() of string values and charged every
    non-string value a flat 8 bytes — a nested list/dict field (e.g. ct=[0,0,…] up to the 1 MiB body cap)
    sized as ~8 bytes and passed the 16 KiB cap, then expanded into MBs of live Python objects per message
    (× MSG_MAX_COUNT = a multi-GB OOM that also gossips network-wide). Serializing is bounded work: the raw
    body was already capped upstream."""
    return len(codec.pack(obj))
