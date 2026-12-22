"""
Schemaless key-value index for NADO (LMDB / MDBX data model), replacing the SQLite index.

Per doc/storage-kv-migration.md: ONE memory-mapped, ACID, single-writer LMDB env with named
sub-DBs. Account/state records are *schemaless codec documents* (ops/codec.py JSON — no columns, no
DDL) so adding a field needs no migration. This module encapsulates ALL key-encoding (8-byte
big-endian ints) and value (de)serialization (the codec) so call-sites never touch raw bytes.

ATOMICITY: a whole block mutation (account docs + tx index + block index + totals + heartbeats)
commits in ONE env.begin(write=True) via the write_txn() context manager -> crash-atomic, directly
replacing the SQLite transaction() context (closes the LO-1/CO-4 window). LMDB is single-writer +
copy-on-write, so a crash mid-block leaves the block UNapplied, never half-applied.

DETERMINISM: LMDB stores keys (and DUPSORT dups) in sorted byte order, so range scans
(block_by_num iteration, heartbeats "epoch > E-PRESENCE_WINDOW", tx_by_* ordered-by-block history)
are deterministic and identical across nodes — required because get_open_registry and tx history
feed consensus selection.

The KV store is a DERIVED, rebuildable index. Block bodies are zstd(codec) records in append-only
segment files under blocks/ (ops/segment_store.py; the hash->locator `block_loc` sub-DB here is
NODE-LOCAL and snapshot-excluded, and records are self-describing so it stays rebuildable) —
consensus hashing stays canonical_bytes, untouched by any of this.
"""
import hashlib
import os
import re
import struct
import json
import threading

import lmdb
from ops import codec

from .data_ops import get_home

# --- env / schema configuration ------------------------------------------------------------------

# 16 GiB virtual address reservation (spec). LMDB has a fixed map_size (its only wart); set it large
# and bump if a MDB_MAP_FULL ever surfaces. With writemap=False a full map raises lmdb.MapFullError
# on put/commit (the write txn aborts cleanly) — it surfaces as an error and NEVER corrupts.
MAP_SIZE = 16 * 1024 * 1024 * 1024

# named sub-DBs and their flags, EXACTLY per the spec table.
#   accounts          address(utf8)            -> msgpack({balance,produced,bonded,registered,fidelity,...})
#   totals            b"totals"                -> msgpack({produced,fees})
#   block_by_num      block_number(8B BE)      -> block_hash(utf8)
#   block_by_hash     block_hash(utf8)         -> block_number(8B BE)
#   tx                txid(utf8)               -> msgpack({block_number,sender,recipient})
#   tx_by_sender      sender(utf8)             -> block_number(8B BE)||txid(utf8)   [DUPSORT]
#   tx_by_recipient   recipient(utf8)          -> block_number(8B BE)||txid(utf8)   [DUPSORT]
#   heartbeats        epoch(8B BE)             -> address(utf8)                     [DUPSORT]
#   meta              key(utf8)                -> msgpack(int)   (e.g. finalized_height)
#   attestations      target_epoch(8B BE)      -> "validator|target_hash"            [DUPSORT]  (FFG #6)
#   commits           "sender|target_epoch"    -> commitment                                   (RANDAO #7)
#   reveals           target_epoch(8B BE)      -> secret                            [DUPSORT]  (RANDAO #7)
#   unbonds           address                  -> msgpack({amount, release_block})         (unbond delay)
_PLAIN_DBS = ("devbind", "devbind_revert", "accounts", "totals", "block_by_num", "block_by_hash", "tx", "meta", "commits", "unbonds", "hb_revert", "aliases", "htlcs", "bond_since", "bond_since_revert", "treasury_proposals", "msgkey_revert", "pubkey_revert", "block_loc", "gc_revert", "execsum_revert", "attest_memo", "auth_revert", "undo", "alias_listings", "alias_list_revert")
_DUP_DBS = ("tx_by_sender", "tx_by_recipient", "attestations", "reveals", "settlements", "recerts", "recert_by_epoch", "treasury_votes", "auth_history")

# CONSENSUS STATE a snapshot carries: every sub-DB EXCEPT the block-body + tx HISTORY (explorer-only,
# rebuilt by replaying the C+1..tip tail). This is the FULL producer-selection + validation state — account
# docs (balance/produced/bonded/registered/fidelity), totals, the deterministic meta replay-guards +
# finalized floor, recerts/recert_by_epoch (open-lane lease), bond_since (bonded ramp), commits/reveals
# (RANDAO beacon), attestations (FFG), unbonds, aliases, htlcs, settlements, treasury — so a snapshot-synced
# node derives the SAME producer set on tail replay. Sorted for a canonical, cross-node state root.
#
# block_by_num / block_by_hash (the number<->hash INDEX, not the block bodies) ARE carried: a snapshot-synced
# node must resolve get_block_hash_by_number for beacon anchors ((epoch-1)*EPOCH_LENGTH), FFG epoch
# boundaries and PoSW anchors that sit BEFORE the snapshot height — which the C+1..tip tail replay never
# rebuilds. Without them epoch_beacon raises "finalized anchor #N missing" and the node can't produce/verify.
# This mirrors rolling mode (which likewise ALWAYS keeps num<->hash and drops only bodies). The heavy tx
# history + block BODIES stay out; the recent bodies a node still needs (the rollback window +
# serving peers; REWARD_WINDOW kept as margin) are backfilled in loops/core_loop.snapshot_bootstrap.
_HISTORY_DBS = frozenset(("tx", "tx_by_sender", "tx_by_recipient"))
# NODE-LOCAL sub-DBs — NEVER snapshot-carried (leaking them would fork the canonical state root):
#   block_loc — segment-store locators + per-segment live counters (another node's segments differ)
#   gc_revert — idle-GC rollback records keyed by height (ops/gc_ops.py): purely local rollback
#               support, pruned lazily below the finalized height with no determinism requirement
#   bond_since_revert / hb_revert / msgkey_revert — ROLLBACK BOOKKEEPING, not canonical state. Each stashes
#               the value a tx OVERWROTE so a rollback can restore it (keyed by txid or epoch|address). They
#               are REORG-PATH-DEPENDENT (two nodes reaching the same canonical tip via different reorg paths
#               legitimately retain different journal residue) and, unlike gc_revert, were never pruned — so
#               they grow unbounded with chain length. Carrying them in the state_root GUARANTEED divergent
#               snapshot hashes (the betanet-7 h76000 seed split: ~1730 bond_since_revert + hb/msgkey rows
#               differed). A snapshot's state is at a FINALIZED checkpoint C, and rollback can never cross the
#               finalized floor (>= C), so no journal entry for a block <= C is ever needed; the only journals
#               rollback ever reads are for the (finalized, tip] reorg window, all ABOVE C, which the normal
#               C+1..tip tail replay rebuilds byte-for-byte as it re-incorporates each block. wipe_non_carried_dbs
#               (all-DBs - SNAPSHOT_DBS) clears any stale residue on re-anchor. So they belong here, not in the root.
_LOCAL_DBS = frozenset(("block_loc", "gc_revert", "bond_since_revert", "hb_revert", "msgkey_revert",
                        "pubkey_revert", "execsum_revert", "attest_memo", "auth_revert", "devbind_revert", "undo",
                        "alias_list_revert"))
# alias_listings (name -> [seller, price], ALIAS_MARKET_HEIGHT) IS consensus state: in the snapshot and the root. An EMPTY
# table adds no rows to the root (it is a merkle over rows), so adding it changed no root before the gate's first listing.
# alias_list_revert is its rollback journal (txid -> the listing a tx overwrote or deleted), node-local like every *_revert.
# undo — the GENERIC per-block undo log (UNDO LOG below): the prior bytes of every consensus key a block's apply wrote,
# keyed be8(height). Node-local rollback bookkeeping exactly like the *_revert journals, so never in the root.
# (pool_revert — the staking-pool journal — was node-local, never in SNAPSHOT_DBS or the state root, and never written
# from generation 26 on; it left both tuples with the pool code, so SNAPSHOT_DBS and the root are unchanged.)
# devbind (device certificate -> {address, epoch}, ops/device_attest.device_binding_key) IS consensus state: written
# only by apply_register from gen 25's DEVICE_BIND_HEIGHT, block-derived, so it stays IN the snapshot and the root.
# devbind_revert is its rollback journal (keyed epoch|address), node-local like every other *_revert.
SNAPSHOT_DBS = tuple(sorted(set(_PLAIN_DBS + _DUP_DBS) - _HISTORY_DBS - _LOCAL_DBS))
DUP_DBS = frozenset(_DUP_DBS)     # the DUPSORT set, for readers that must treat multi-value keys differently

# account doc fields that default to 0 when missing on read (schemaless: extra fields pass through).
ACCOUNT_FIELDS = ("balance", "produced", "bonded", "registered", "fidelity", "last_hb_epoch")

_TOTALS_KEY = b"totals"

# one env per env-path (a node has exactly one; tests may use several HOMEs). Guarded so the first
# touch from any of the many Tornado reader threads opens it exactly once. Sub-DB handles are kept
# in a parallel dict (the lmdb Environment is a C type that rejects arbitrary attributes).
_envs = {}
_dbhandles = {}
_envs_lock = threading.Lock()

# per-thread active write transaction (set by write_txn()). When present, every helper reads AND
# writes through it so a read-modify-write inside a block sees the block's own uncommitted changes
# (e.g. two txs from one sender, or the producer credit after a tx debit) and the whole block is
# one atomic unit. When absent (a Tornado read path, or a standalone genesis write) each helper uses
# its own short transaction.
_local = threading.local()

# COMMITTED-WRITE GENERATION: bumped once per committed write (outermost write_txn or a standalone
# _write). Read-side caches (account_ops.get_bonded_registry) key on this: unchanged generation ==
# byte-identical committed state, so a cached derivation is exact, and ANY commit — block
# incorporation, rollback, snapshot restore, genesis — invalidates. Lock-guarded so two threads
# committing back-to-back can never merge into one bump (a lost bump would leave a cache stale).
_write_gen = 0
_write_gen_lock = threading.Lock()
_map_size_lock = threading.Lock()
_current_map_size = [MAP_SIZE]


def _grow_map():
    """Double the LMDB map ceiling after a MapFullError. Idempotent-ish under concurrency: the lock plus
    the doubled-since-we-looked check means N racing writers grow it once, not N times. set_mapsize only
    changes the ceiling — it never moves, rewrites or risks the data (writemap=False, so a full map
    raises cleanly and never corrupts)."""
    with _map_size_lock:
        want = _current_map_size[0] * 2
        try:
            get_env().set_mapsize(want)
        except Exception as e:                       # a failure here leaves the old ceiling; caller raises
            print(f"[kv] MAP FULL and set_mapsize({want}) failed: {e}", flush=True)
            return
        _current_map_size[0] = want
        print(f"[kv] LMDB map was FULL — grew to {want // (1024 ** 3)} GiB. The state DB is growing "
              f"past its provisioned ceiling; check disk headroom.", flush=True)


def _bump_write_gen():
    global _write_gen
    with _write_gen_lock:
        _write_gen += 1
        return _write_gen


# ---- ROOT WRITE TRACKING (2026-09-06) --------------------------------------------------------------------
# The L1 state root is a merkle over ~90k windowed rows and used to be re-WALKED from LMDB on every block
# (11 % of the core thread's wall time on the relay). Both places a write txn is created (_WriteTxn.__enter__
# and _write) now hand out a _TrackTxn proxy that records every (sub-DB name, key) it puts/deletes/pops/
# replaces — including through cursors — and publishes that set to the listeners below when the txn COMMITS.
# ops/snapshot_ops keeps an incremental leaf structure from it and re-reads only the touched keys.
# INVARIANTS (the root is consensus; a stale leaf forks THIS node off the fleet):
#   * every LMDB write goes through one of the two wrapped txn sites — never call get_env().begin(write=True)
#     anywhere else (tests/test_root_incremental pins this);
#   * a txn.drop() marks the txn `dropped` and the listener rebuilds from a full walk;
#   * a commit that bumps write_generation without publishing (there is none today) is detected by the
#     listener comparing generations and also forces a rebuild;
#   * snapshot_ops cross-checks the incremental root against the full walk in the background every
#     NADO_ROOT_CHECK_EVERY_S seconds (NADO_ROOT_INC=trust, the default; =verify walks every block), logs any mismatch, and
#     verify_block confirms by the walk before refusing a block over its root (snapshot_ops.confirm_l1_state_root).
_root_listeners = []
_handle_names = {}      # env path -> {id(handle): sub-DB name}


def register_root_listener(fn):
    """fn(touched: set[(name, key_bytes)], dropped: bool, gen: int) — called right after each COMMIT."""
    _root_listeners.append(fn)


def _handle_name(db):
    if db is None:
        return None
    path = env_path()
    m = _handle_names.get(path)
    if m is None or id(db) not in m:
        m = _handle_names[path] = {id(h): n for n, h in _dbhandles.get(path, {}).items()}
    return m.get(id(db))


class _TrackCursor:
    """lmdb Cursor proxy: mutations are recorded on the owning _TrackTxn; everything else passes through."""
    __slots__ = ("_c", "_name", "_tx")

    def __init__(self, c, name, tx):
        self._c, self._name, self._tx = c, name, tx

    def put(self, key, value, *a, **k):
        self._tx._touch(self._name, key)
        return self._c.put(key, value, *a, **k)

    def putmulti(self, items, *a, **k):
        items = list(items)
        for key, _v in items:
            self._tx._touch(self._name, key)
        return self._c.putmulti(items, *a, **k)

    def delete(self, *a, **k):
        self._tx._touch(self._name, self._c.key())
        return self._c.delete(*a, **k)

    def pop(self, key, *a, **k):
        self._tx._touch(self._name, key)
        return self._c.pop(key, *a, **k)

    def replace(self, key, value, *a, **k):
        self._tx._touch(self._name, key)
        return self._c.replace(key, value, *a, **k)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self._c.close()
        return False

    def __iter__(self):
        return iter(self._c)

    def __getattr__(self, n):
        return getattr(self._c, n)


class _TrackTxn:
    """lmdb write-Transaction proxy — see ROOT WRITE TRACKING above."""
    __slots__ = ("_t", "touched", "dropped")

    def __init__(self, txn):
        self._t, self.touched, self.dropped = txn, set(), False

    def _touch(self, name, key):
        if name is not None:
            k = bytes(key)
            self.touched.add((name, k))
            u = getattr(_local, "undo", None)
            if u is not None and name in _UNDO_DBS and (name, k) not in u["rec"]:
                u["rec"][(name, k)] = _undo_prior(self._t, name, k)   # BEFORE the write: _touch precedes every mutation

    # Signatures mirror lmdb.Transaction EXACTLY (positional db included): `txn.cursor(handle)` and
    # `txn.put(k, v, True, True, False, handle)` are legal lmdb calls, and a `*a, db=None` proxy turned the
    # first into "TypeError: duplicate argument: db" (tests/test_tx_history_prune, 2026-09-06).
    def put(self, key, value, dupdata=True, overwrite=True, append=False, db=None):
        self._touch(_handle_name(db), key)
        return self._t.put(key, value, dupdata, overwrite, append, db)

    def delete(self, key, value=b"", db=None):
        self._touch(_handle_name(db), key)
        return self._t.delete(key, value, db)

    def replace(self, key, value, db=None):
        self._touch(_handle_name(db), key)
        return self._t.replace(key, value, db)

    def pop(self, key, db=None):
        self._touch(_handle_name(db), key)
        return self._t.pop(key, db)

    def drop(self, db, delete=True):
        self.dropped = True
        return self._t.drop(db, delete)

    def cursor(self, db=None):
        return _TrackCursor(self._t.cursor(db), _handle_name(db), self)

    def __getattr__(self, n):
        return getattr(self._t, n)


def _publish_commit(txn, gen):
    for fn in list(_root_listeners):
        try:
            fn(txn.touched, txn.dropped, gen)
        except Exception:
            pass


def write_generation() -> int:
    """Monotonic committed-state version (see _write_gen). Cheap cache key for derived reads."""
    return _write_gen


def in_write_txn() -> bool:
    """True while THIS thread holds an open write_txn — derived-read caches must bypass themselves
    then, because in-txn reads see the block's own uncommitted mutations."""
    return getattr(_local, "wtxn", None) is not None


def env_path(home=None):
    """Filesystem dir of the LMDB env for `home` (index/state under the node home) — the _envs cache key."""
    return os.path.join(home or get_home(), "index", "state")


def get_env(home=None):
    """Open (once) and return the LMDB env for `home`, with all named sub-DBs created.
    Sub-DB handles are stashed on the env as `_nado_dbs`."""
    path = env_path(home)
    env = _envs.get(path)
    if env is not None:
        return env
    with _envs_lock:
        env = _envs.get(path)
        if env is not None:
            return env
        os.makedirs(path, exist_ok=True)
        env = lmdb.open(
            path,
            map_size=MAP_SIZE,
            max_dbs=40,          # headroom over the named sub-DBs (_PLAIN_DBS + _DUP_DBS)
            subdir=True,
            readahead=False,     # random point lookups dominate
            writemap=False,      # safe: a full map raises MapFullError (no corruption), per spec
            metasync=True,
            sync=True,           # durable commits -> the crash-atomic guarantee
            max_readers=512,     # many Tornado reader threads
        )
        dbs = {}
        # open_db creates the sub-DB on first call; the DUPSORT flag is persisted and must be
        # passed consistently on every later open.
        for name in _PLAIN_DBS:
            dbs[name] = env.open_db(name.encode())
        for name in _DUP_DBS:
            dbs[name] = env.open_db(name.encode(), dupsort=True)
        _dbhandles[path] = dbs
        _envs[path] = env
        return env


def _dbs():
    get_env()  # ensure opened
    return _dbhandles[env_path()]


def db_handles(home=None):
    """The named sub-DB handles of `home`'s env ({name: handle}), opening it if needed — for callers that
    run their own single read txn across several sub-DBs (snapshot_ops.read_root_state)."""
    get_env(home)
    return _dbhandles[env_path(home)]


def init_env(home=None):
    """Open the env + sub-DBs (replaces SQLite CREATE TABLE DDL). Idempotent."""
    get_env(home)


def close_all():
    """Close every cached env (test teardown). After this, get_env reopens lazily."""
    with _envs_lock:
        for env in _envs.values():
            try:
                env.close()
            except Exception:
                pass
        _envs.clear()
        _dbhandles.clear()


# --- key / value encoding (the ONLY place that touches raw bytes) ---------------------------------

def be8(n: int) -> bytes:
    """8-byte big-endian unsigned: preserves numeric order under LMDB's bytewise key sort."""
    return struct.pack(">Q", int(n))


def un_be8(b: bytes) -> int:
    """Inverse of be8: decode an 8-byte big-endian unsigned int."""
    return struct.unpack(">Q", b)[0]


def _dup_tx_value(block_number: int, txid: str) -> bytes:
    """tx_by_sender / tx_by_recipient dup value: block_number(8B BE)||txid. Sorts by block (BE)
    then txid, and makes the rollback delete key UNAMBIGUOUS (exact dup written on apply)."""
    return be8(block_number) + txid.encode()


def _split_dup_tx_value(v: bytes):
    """Inverse of _dup_tx_value: (block_number, txid)."""
    return un_be8(v[:8]), v[8:].decode()


def _pack(doc) -> bytes:
    """codec-encode a stored value (same content always yields the same bytes, which
    revert-symmetry and the state root depend on)."""
    return codec.pack(doc)


def _unpack(raw: bytes):
    """Decode codec bytes written by _pack."""
    return codec.unpack(raw)


# --- transaction plumbing -------------------------------------------------------------------------

class _WriteTxn:
    """Group ALL of a block's mutations into ONE atomic env.begin(write=True). Re-entrant (mirrors
    the old sqlite transaction() depth): a nested `with write_txn()` reuses the outer txn and only
    the outermost commits (on success) or aborts (on any exception). This is what makes
    incorporate_block / rollback_one_block all-or-nothing."""

    def __enter__(self):
        """Open the env write txn only at depth 0; nested entries just bump the depth and reuse it.

        GROWS the map instead of dying on it. map_size is a FIXED 16 GiB and nothing anywhere called
        set_mapsize, so the day the file fills, EVERY write fails and the only recovery is an operator
        editing a constant and restarting — an unrecoverable outage from a foreseeable condition. Doubling
        on MapFullError is the documented lmdb remedy and is safe here: it only raises the ceiling, never
        moves or rewrites data. Logged loudly because a node that has started doubling is a node whose
        disk needs attention."""
        depth = getattr(_local, "wdepth", 0)
        if depth == 0:
            try:
                _local.wtxn = _TrackTxn(get_env().begin(write=True))
            except lmdb.MapFullError:
                _grow_map()
                _local.wtxn = _TrackTxn(get_env().begin(write=True))
        _local.wdepth = depth + 1
        return _local.wtxn

    def __exit__(self, exc_type, exc, tb):
        """Outermost exit commits on success / aborts on any exception; inner exits only decrement.
        Never suppresses the exception — the caller must see the failure that voided the block.

        A commit that fails MapFull grows the map and is retried ONCE. The txn is dead either way, so the
        retry cannot double-apply: if the grow+retry does not succeed the exception propagates and the
        block is voided exactly as before, just with a bigger ceiling for the next attempt."""
        _local.wdepth -= 1
        if _local.wdepth == 0:
            txn = _local.wtxn
            _local.wtxn = None
            undo, _local.undo = getattr(_local, "undo", None), None
            if exc_type is None and undo is not None:
                _undo_store(txn, undo)          # in the SAME txn: the record exists iff the block's writes committed
            if exc_type is None:
                try:
                    txn.commit()
                except lmdb.MapFullError:
                    try:
                        txn.abort()
                    except Exception:
                        pass
                    _grow_map()
                    raise
                _publish_commit(txn, _bump_write_gen())
            else:
                txn.abort()
        return False  # never suppress


# --- UNDO LOG (generic per-block rollback record, SHADOW MODE) -------------------------------------------------------
# Every hand-written revert path re-derives or journals what one feature overwrote, and the same three bugs were
# re-learned journal by journal (first write wins, delete vs restore, no journal vs no row). The generic record is
# correct by construction: while a block applies (undo_begin inside incorporate_block's write txn), the FIRST write to
# each consensus key records the bytes it held before — the full dup list for a DUPSORT DB, None when absent — and the
# record is stored with the block's commit. SHADOW MODE: rollback still runs the existing reverts, then
# undo_shadow_verify compares every recorded key with what they restored and counts any mismatch (/status
# "undo_shadow"). Once mismatches stay at zero long enough, rollback can replay the record instead.
# INVARIANT: recording reads through the RAW txn (never tracked, never journaled) and covers exactly the consensus DBs.
_UNDO_DBS = frozenset(set(_PLAIN_DBS + _DUP_DBS) - _HISTORY_DBS - _LOCAL_DBS)
UNDO_SHADOW = {"recorded": 0, "checked": 0, "mismatch": 0, "last_mismatch": None}


def _undo_prior(raw, name, key):
    db = _dbs()[name]
    if name in _DUP_DBS:
        with raw.cursor(db=db) as cur:
            if not cur.set_key(key):
                return None
            return [bytes(v) for v in cur.iternext_dup(keys=False, values=True)]
    v = raw.get(key, db=db)
    return None if v is None else bytes(v)


def undo_begin(height: int):
    """Start recording block `height`'s prior values (call inside the block's write txn). Off with NADO_UNDO_SHADOW=0."""
    if os.environ.get("NADO_UNDO_SHADOW", "1") == "0":
        return
    _local.undo = {"h": int(height), "rec": {}}


def _undo_store(txn, undo):
    rows = [[n, k, p] for (n, k), p in undo["rec"].items()]
    txn._t.put(be8(undo["h"]), _pack(rows), db=_dbs()["undo"])
    UNDO_SHADOW["recorded"] += 1


def undo_shadow_verify(height: int, logger=None) -> list:
    """After rollback's reverts ran (inside its txn): every key block `height` wrote must hold exactly its recorded prior
    value. Returns the mismatches [(db, key hex, expected, got)], counts them in UNDO_SHADOW and logs them; pops the
    record. A block applied before the undo log existed has no record and is skipped."""
    def _do(txn):
        raw_txn = txn._t if isinstance(txn, _TrackTxn) else txn
        k = be8(int(height))
        raw = raw_txn.get(k, db=_dbs()["undo"])
        if raw is None:
            return None
        raw_txn.delete(k, db=_dbs()["undo"])
        out = []
        for name, key, prior in _unpack(bytes(raw)):
            got = _undo_prior(raw_txn, name, bytes(key))
            want = prior if prior is None or isinstance(prior, (bytes, bytearray)) else [bytes(x) for x in prior]
            if got != want:
                out.append((name, bytes(key).hex()[:64], want, got))
        return out
    res = _write(_do)
    if res is None:
        return []
    UNDO_SHADOW["checked"] += 1
    if res:
        UNDO_SHADOW["mismatch"] += len(res)
        UNDO_SHADOW["last_mismatch"] = {"height": int(height), "keys": [(n, kh) for n, kh, _w, _g in res[:8]]}
        if logger is not None:
            logger.error(f"UNDO SHADOW: rollback of {height} left {len(res)} key(s) different from their recorded "
                         f"prior value: {[(n, kh) for n, kh, _w, _g in res[:8]]}")
    return res


def undo_prune(below_height: int) -> int:
    """Drop undo records below HARD finality — rollback can never reach them (node-local). The caller passes the
    hard floor, never finalized_height: rollback crosses the depth floor (see core_loop's prune site)."""
    def _do(txn):
        n = 0
        with txn.cursor(db=_dbs()["undo"]) as cur:
            if cur.first():
                while un_be8(cur.key()) < int(below_height):
                    if not cur.delete():
                        break
                    n += 1
                    # deleting the LAST record leaves the cursor unpositioned and key() == b'', which un_be8
                    # cannot unpack: re-seat it (gc_revert_prune's guard), or a store wholly below the floor raises
                    if not cur.first():
                        break
        return n
    return _write(_do)


def write_txn():
    """The atomic-block context manager: `with write_txn():` makes every kv helper inside it read and
    write through ONE LMDB write txn (crash-atomic, re-entrant — see _WriteTxn)."""
    return _WriteTxn()


def _read(fn):
    """Run fn(txn): inside the active write txn if one is open in this thread (so it sees the
    block's own uncommitted writes), else in a fresh short read-only txn."""
    active = getattr(_local, "wtxn", None)
    if active is not None:
        return fn(active)
    with get_env().begin(write=False) as txn:
        return fn(txn)


def _write(fn):
    """Run fn(txn): inside the active write txn if open (no commit here — the context commits),
    else in a fresh write txn committed on success."""
    active = getattr(_local, "wtxn", None)
    if active is not None:
        return fn(active)
    with get_env().begin(write=True) as raw:
        txn = _TrackTxn(raw)
        result = fn(txn)
    _publish_commit(txn, _bump_write_gen())
    return result


# --- accounts (schemaless docs) -------------------------------------------------------------------

def _normalize(body: dict) -> dict:
    """Canonical field order so the same doc content always serializes to the SAME bytes
    (deterministic -> revert returns a doc byte-identical to before). Extra/schemaless fields are
    appended in sorted order. `address` is the KEY, never stored in the value."""
    out = {f: int(body.get(f, 0)) for f in ACCOUNT_FIELDS}
    for k in sorted(body):
        if k not in ACCOUNT_FIELDS and k != "address":
            out[k] = body[k]
    return out


def _get_body(txn, address: str):
    """Raw account doc via the CALLER's txn (so read-modify-writes see the block's own uncommitted
    state), or None if the address has no row. No field defaulting — that's get_account's job."""
    raw = txn.get(address.encode(), db=_dbs()["accounts"])
    return _unpack(raw) if raw is not None else None


def get_account(address: str):
    """Return the account doc {address, balance, produced, bonded, registered, fidelity, ...} with
    missing fields defaulted to 0, or None if the address has never been touched. (No side effects:
    auto-creation of empty rows on a read would make the persisted account set non-deterministic
    across nodes — write paths create rows as needed.)"""
    body = _read(lambda txn: _get_body(txn, address))
    if body is None:
        return None
    return _account_doc(address, body)


def _account_doc(address: str, body):
    """get_account's defaulting, shared with get_accounts_many: ACCOUNT_FIELDS default to 0, extra
    (schemaless) fields pass through, `address` is echoed from the key."""
    acc = {"address": address}
    for f in ACCOUNT_FIELDS:
        acc[f] = body.get(f, 0)
    for k, v in body.items():
        if k not in acc:
            acc[k] = v
    return acc


def get_accounts_many(addresses):
    """{address: doc} for every address in `addresses` that has a row — the SAME docs get_account returns,
    read in ONE txn instead of one env.begin() per address. Derived-read computes (the open-lane registry)
    read hundreds of docs per generation; a txn per doc was most of that cost."""
    def _do(txn):
        out = {}
        for address in addresses:
            body = _get_body(txn, address)
            if body is not None:
                out[address] = _account_doc(address, body)
        return out
    return _read(_do)


def account_value_is_default(value: bytes) -> bool:
    """True iff a raw `accounts` value is the ABSENT-EQUIVALENT doc: every ACCOUNT_FIELDS entry is
    0/falsy AND there are no schemaless extras (public_key, kem_pub, alias binding, …). get_account
    returns the IDENTICAL zero doc whether such a row is present or missing (missing fields default to
    0), so an all-default row is semantically indistinguishable from no row — yet its physical presence
    changes the snapshot state_root. get_account no longer persists on read, but historical
    read-created-account residue can still sit in one node's DB and not another's (the betanet-7 h76000
    seed split had one such ghost row). read_state skips these so the root is invariant to the residue.
    Deliberately STRICTER than gc_ops._trivially_empty: `registered`/`fidelity`/`last_hb_epoch` must also
    be 0 here, because a nonzero one of those is real open-lane/heartbeat state, NOT absent-equivalent."""
    doc = _unpack(value)
    if not isinstance(doc, dict):
        return False
    if any(doc.get(f) for f in ACCOUNT_FIELDS):
        return False
    return all(k in ACCOUNT_FIELDS or k == "address" for k in doc)


def put_account(address: str, fields: dict):
    """Create-or-replace an account doc (used by create_account / snapshot import / reindex)."""
    def _do(txn):
        txn.put(address.encode(), _pack(_normalize(fields)), db=_dbs()["accounts"])
    _write(_do)


def create_account_if_absent(address: str, **fields):
    """INSERT-OR-IGNORE: write the doc only if the address has no row yet (idempotent seeding)."""
    def _do(txn):
        if txn.get(address.encode(), db=_dbs()["accounts"]) is None:
            txn.put(address.encode(), _pack(_normalize(fields)), db=_dbs()["accounts"])
    _write(_do)


def account_adjust(address: str, field: str, delta: int, floor_zero: bool = True) -> bool:
    """Read-modify-write one numeric field of an account doc (creating the doc with zero fields if
    absent). With floor_zero, refuse to drive the field below 0 (return False, leave doc unchanged)
    so a bad/mismatched revert fails closed instead of going negative. Runs in the active write txn
    so the new value reflects earlier mutations in the same block."""
    def _do(txn):
        body = _get_body(txn, address) or {}
        new_val = int(body.get(field, 0)) + delta
        if floor_zero and new_val < 0:
            return False
        body[field] = new_val
        txn.put(address.encode(), _pack(_normalize(body)), db=_dbs()["accounts"])
        return True
    return _write(_do)


def account_set(address: str, field: str, value: int):
    """Set one field to an absolute value (creating the doc if absent). Used for the registered
    flag (apply -> 1, revert -> 0)."""
    def _do(txn):
        body = _get_body(txn, address) or {}
        body[field] = int(value)
        txn.put(address.encode(), _pack(_normalize(body)), db=_dbs()["accounts"])
    _write(_do)


def account_set_field(address: str, field: str, value):
    """Set a NON-integer schemaless field (e.g. the pubkey-once `public_key` hex string) on an
    existing-or-new account doc. _normalize passes extra fields through in sorted order."""
    def _do(txn):
        body = _get_body(txn, address) or {}
        body[field] = value
        txn.put(address.encode(), _pack(_normalize(body)), db=_dbs()["accounts"])
    _write(_do)


def account_del_field(address: str, field: str):
    """Remove a schemaless field from an account doc if present (revert-symmetric pubkey-once clear).
    No-op if the account or field is absent."""
    def _do(txn):
        body = _get_body(txn, address)
        if body is not None and field in body:
            del body[field]
            txn.put(address.encode(), _pack(_normalize(body)), db=_dbs()["accounts"])
    _write(_do)


_BONDED_RE = re.compile(rb'"bonded":(-?\d+)')


def bonded_map(min_bonded: int):
    """{address: bonded} for every account whose `bonded` >= min_bonded — the bonded registry's input.
    Same result as scanning iter_accounts() and reading doc["bonded"] (default 0), read ~10x cheaper: the
    raw doc is a codec.pack (json.dumps, ":" separator) of kv_ops._normalize's fixed field order, so
    `"bonded":<int>` is the third key of every doc and a byte regex finds it without decoding a 3.5 KB
    ML-DSA-pubkey-bearing document per account per block. A doc without the field (never written by
    _normalize, defensive) falls back to a full decode. Still O(accounts) per write generation — the day
    the account set is 10k+, this needs a bonded INDEX, not a faster scan."""
    def _do(txn):
        out = {}
        with txn.cursor(db=_dbs()["accounts"]) as cur:
            for k, v in cur:
                m = _BONDED_RE.search(v)
                if m is not None:
                    b = int(m.group(1))
                else:
                    b = int(_unpack(v).get("bonded", 0))
                if b >= min_bonded:
                    out[bytes(k).decode()] = b
        return out
    return _read(_do)


def iter_accounts():
    """Yield (address:str, doc:dict) for every account, ordered by address (LMDB key sort ==
    bytewise == Python str sort for ASCII addresses). Used by snapshot read + reindex merge."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["accounts"]) as cur:
            for k, v in cur:
                body = _unpack(v)
                acc = {f: body.get(f, 0) for f in ACCOUNT_FIELDS}
                for kk, vv in body.items():
                    if kk not in acc:
                        acc[kk] = vv
                out.append((k.decode(), acc))
        return out
    return _read(_do)


# --- totals ---------------------------------------------------------------------------------------

def totals_get() -> dict:
    """Global running totals {produced, fees} (zeros before totals_seed) — feeds emission/reward math."""
    def _do(txn):
        raw = txn.get(_TOTALS_KEY, db=_dbs()["totals"])
        return _unpack(raw) if raw is not None else {"produced": 0, "fees": 0}
    t = _read(_do)
    return {"produced": t.get("produced", 0), "fees": t.get("fees", 0)}


def totals_seed():
    """Seed totals to {0,0} once (idempotent re-run), mirroring the old INSERT-once."""
    def _do(txn):
        if txn.get(_TOTALS_KEY, db=_dbs()["totals"]) is None:
            txn.put(_TOTALS_KEY, _pack({"produced": 0, "fees": 0}), db=_dbs()["totals"])
    _write(_do)


def totals_add(produced: int, fees: int):
    """Add signed deltas to totals (rollback passes NEGATIVE deltas -> revert-symmetric)."""
    def _do(txn):
        raw = txn.get(_TOTALS_KEY, db=_dbs()["totals"])
        t = _unpack(raw) if raw is not None else {"produced": 0, "fees": 0}
        t = {"produced": t.get("produced", 0) + produced, "fees": t.get("fees", 0) + fees}
        txn.put(_TOTALS_KEY, _pack(t), db=_dbs()["totals"])
    _write(_do)


def totals_set(produced: int, fees: int):
    """Overwrite totals with absolute values (snapshot import / reindex). Block apply/rollback must use
    the delta form totals_add to stay revert-symmetric."""
    def _do(txn):
        txn.put(_TOTALS_KEY, _pack({"produced": int(produced), "fees": int(fees)}), db=_dbs()["totals"])
    _write(_do)


# --- meta (small persisted scalars: finalized_height, ...) -----------------------------------------

def meta_get_int(key: str, default: int = 0) -> int:
    """Read a persisted integer scalar from the meta sub-DB (default when absent)."""
    def _do(txn):
        raw = txn.get(key.encode(), db=_dbs()["meta"])
        return int(_unpack(raw)) if raw is not None else default
    return _read(_do)


def meta_set_int(key: str, value: int):
    """Persist an integer scalar. Used for the monotonic finalized_height floor (#17)."""
    def _do(txn):
        txn.put(key.encode(), _pack(int(value)), db=_dbs()["meta"])
    _write(_do)


def meta_del(key: str):
    """Delete a meta scalar if present (revert-symmetric clears)."""
    def _do(txn):
        txn.delete(key.encode(), db=_dbs()["meta"])
    _write(_do)


# --- committed epoch weights: the presence-dividend's IMMUTABLE per-epoch input --------------------

def epoch_weights_commit(epoch: int, weights: dict = None, revert: bool = False):
    """Persist (or on revert DELETE) the open-lane weights for a COMPLETED epoch — the dividend's
    consensus input, frozen into L1 state the moment the epoch ends.

    WHY COMMITTED, NOT RECONSTRUCTED (2026-08-19, the frozen-quorum post-mortem's last debt):
    weights_at_epoch(E) is "deterministic and reconstructible" only against ONE version of the ramp
    code — replaying a 6-hour-old epoch under today's build produced a DIFFERENT answer than the
    fleet computed live (measured: three reconstruction attempts missed the historically-justified
    exec root, including one replaying the node's own journal-recorded accrual boundaries). Any
    fidelity/pool code change silently rewrites history for whoever reconstructs after it. A row
    committed AT the boundary is computed exactly once, at one code version, at the same height, on
    every node — version-independent forever after, and it rides the state root so a divergent
    answer is a root split, not a silent drift.

    Canonical JSON (sort_keys, no spaces) so the stored bytes — and with them the root — are
    independent of dict insertion order. Revert DELETES the key (canonical-absent, the divinflow
    lesson: a phantom row forks the root against a forward-only node)."""
    from protocol import EPOCHW_ROOT_WINDOWED
    k = f"epochw:{int(epoch)}".encode()
    ka = f"epochwacc:{int(epoch)}".encode()
    kprev = f"epochwacc:{int(epoch) - 1}".encode()
    if revert:
        def _do(txn):
            txn.delete(k, db=_dbs()["meta"])
            if EPOCHW_ROOT_WINDOWED:
                txn.delete(ka, db=_dbs()["meta"])          # revert = DELETE (canonical-absent), same as epochw
    else:
        blob = json.dumps({str(a): int(w) for a, w in (weights or {}).items()},
                          sort_keys=True, separators=(",", ":")).encode()
        def _do(txn):
            txn.put(k, blob, db=_dbs()["meta"])
            if EPOCHW_ROOT_WINDOWED:
                # ACCUMULATOR (protocol.EPOCHW_ROOT_WINDOWED): chain this epoch's weight blob onto the previous
                # accumulator so the newest acc row — always inside the root window — commits every epochw row
                # ever written. Pure function of committed rows (prev acc, or empty for the first epoch).
                prev = txn.get(kprev, db=_dbs()["meta"]) or b""
                txn.put(ka, hashlib.blake2b(bytes(prev) + blob, digest_size=32).digest(), db=_dbs()["meta"])
    _write(_do)


def regsnap_put(epoch: int, registry: dict):
    """Freeze the bonded registry an epoch's producer draw and duty committee read (epoch >= 2,
    protocol.py "RANDAO DUTY CONSISTENCY"):
    meta regsnap:<epoch>, canonical JSON (sort_keys, no spaces), written by the epoch's anchor block
    (epoch - 1) * EPOCH_LENGTH. INVARIANT: the stored bytes are independent of dict order, so the root is too."""
    blob = json.dumps({str(a): dict(i) for a, i in (registry or {}).items()},
                      sort_keys=True, separators=(",", ":")).encode()
    _write(lambda txn: txn.put(f"regsnap:{int(epoch)}".encode(), blob, db=_dbs()["meta"]))


def regsnap_del(epoch: int):
    """Exact inverse of regsnap_put: rolling back the anchor block DELETES the row (canonical-absent, as epochw)."""
    _write(lambda txn: txn.delete(f"regsnap:{int(epoch)}".encode(), db=_dbs()["meta"]))


def regsnap_get(epoch: int):
    """The frozen bonded registry for `epoch` as {address: info}, or None when no row is committed."""
    def _do(txn):
        raw = txn.get(f"regsnap:{int(epoch)}".encode(), db=_dbs()["meta"])
        return None if raw is None else json.loads(bytes(raw))
    return _read(_do)


def epoch_weights_acc(epoch: int):
    """The 32-byte epochw accumulator committed for `epoch` (gen 24+), or None."""
    return _read(lambda txn: txn.get(f"epochwacc:{int(epoch)}".encode(), db=_dbs()["meta"]))


def epoch_weights_get(epoch: int):
    """The COMMITTED weights for `epoch` as {address: shares}, or None if no row (pre-activation
    epoch, or the boundary block hasn't landed yet)."""
    def _do(txn):
        raw = txn.get(f"epochw:{int(epoch)}".encode(), db=_dbs()["meta"])
        return None if raw is None else {a: int(w) for a, w in json.loads(raw).items()}
    return _read(_do)


# --- slashing replay guard (#15/#16 step 5C/6): one slash per (offender, height) ------------------

def _slash_key(address: str, height: int) -> str:
    """meta key of the one-slash-per-(offender, height) marker."""
    return f"slash:{address}:{int(height)}"


def slash_exists(address: str, height: int) -> bool:
    """True if (offender, height) was already slashed — the replay guard that stops a re-broadcast
    slashing proof from punishing the same offense twice."""
    return meta_get_int(_slash_key(address, height), 0) == 1


def slash_record(address: str, height: int):
    """Mark (offender, height) slashed (apply-side; atomic with the penalty inside the block txn)."""
    meta_set_int(_slash_key(address, height), 1)


def slash_clear(address: str, height: int):
    """Revert slash_record exactly (rollback deletes the marker so a re-applied block can re-slash)."""
    meta_del(_slash_key(address, height))


# --- FFG attestations (#6): tally per (epoch, checkpoint) + one-per-(validator, epoch) uniqueness ---

def _attest_unique_key(validator: str, epoch: int) -> str:
    """meta key of the one-attestation-per-(validator, epoch) uniqueness marker."""
    return f"att:{validator}:{int(epoch)}"


def attestation_exists(epoch: int, validator: str) -> bool:
    """True if `validator` already has an attestation recorded for `epoch` (on-chain double-vote guard)."""
    return meta_get_int(_attest_unique_key(validator, epoch), 0) == 1


def attestation_put(epoch: int, validator: str, target_hash: str):
    """Record a bonded validator's attestation of checkpoint (epoch, target_hash). The DUPSORT row
    feeds the per-(epoch,checkpoint) tally; the meta marker enforces ONE attestation per validator per
    epoch (so a validator can never on-chain double-vote). Revert via attestation_del."""
    def _do(txn):
        txn.put(be8(epoch), f"{validator}|{target_hash}".encode(), db=_dbs()["attestations"], dupdata=True)
    _write(_do)
    meta_set_int(_attest_unique_key(validator, epoch), 1)


def attestation_del(epoch: int, validator: str, target_hash: str):
    """Revert attestation_put exactly (rollback): delete the precise DUPSORT row + the uniqueness marker."""
    def _do(txn):
        txn.delete(be8(epoch), f"{validator}|{target_hash}".encode(), db=_dbs()["attestations"])
    _write(_do)
    meta_del(_attest_unique_key(validator, epoch))


def attestations_for_epoch(epoch: int):
    """List (validator, target_hash) attestations recorded for `epoch`, in deterministic DUPSORT order."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["attestations"]) as cur:
            if cur.set_key(be8(epoch)):
                for v in cur.iternext_dup(keys=False, values=True):
                    s = v.decode()
                    validator, target_hash = s.split("|", 1)
                    out.append((validator, target_hash))
        return out
    return _read(_do)


# --- Execution-layer settlement (Phase 2): tally per (exec_cursor, state_root) + one-per-(validator,cursor) ---

def _settle_key(ns: str, cursor: int) -> bytes:
    """DUPSORT key for the settlements db: namespace + NUL + big-endian cursor. The fixed 8-byte cursor
    tail lets settlement_cursors() split ns from cursor by prefix. Namespacing lets many rollups settle
    to L1 independently under one bonded quorum."""
    return ns.encode() + b"\x00" + be8(cursor)


def _settle_unique_key(ns: str, validator: str, cursor: int) -> str:
    """meta key of the one-settlement-per-(ns, validator, exec_cursor) uniqueness marker."""
    return f"settle:{ns}:{validator}:{int(cursor)}"


def settlement_exists(ns: str, cursor: int, validator: str) -> bool:
    """True if `validator` already attested a settlement for (ns, exec_cursor) (one-per-validator guard)."""
    return meta_get_int(_settle_unique_key(ns, validator, cursor), 0) == 1


def settlement_put(ns: str, cursor: int, validator: str, state_root: str):
    """Record a bonded validator's settlement attestation of (ns, exec_cursor, state_root)."""
    def _do(txn):
        txn.put(_settle_key(ns, cursor), f"{validator}|{state_root}".encode(), db=_dbs()["settlements"], dupdata=True)
    _write(_do)
    meta_set_int(_settle_unique_key(ns, validator, cursor), 1)


def settlement_del(ns: str, cursor: int, validator: str, state_root: str):
    """Revert settlement_put exactly (rollback): delete the DUPSORT row + the uniqueness marker."""
    def _do(txn):
        txn.delete(_settle_key(ns, cursor), f"{validator}|{state_root}".encode(), db=_dbs()["settlements"])
    _write(_do)
    meta_del(_settle_unique_key(ns, validator, cursor))


# --- per-block EXEC SUMMARY (prune-safe settle-with-proof binding) --------------------------------
#
# The settle-with-proof DA binding used to re-read every block BODY in the settled span to rebuild the
# calls commitment. Bodies are node-local prunable AND are wiped wholesale by a snapshot re-anchor
# (snapshot_ops.adopt_new_identity -> segment_store.reset), so the same tx validated differently across the
# fleet -> consensus FORK. Since the checks are bare asserts in validate_transaction, the pruned node
# REJECTED THE WHOLE BLOCK the archive node accepted.
#
# Fix: derive the facts ONCE, at incorporate time, when the body is present by definition, and persist them
# as committed state. Pruning never touches the KV store, so the settle branch can then be a pure function
# of state that every node provably has. Stored per BLOCK HEIGHT:
#     {"inert": 0|1, "calls": {ns: [call_leaf, ...]}}
# `calls` holds the ORDERED call leaves (not a running chain) so the settle branch folds them itself — the
# span is bounded by the settled tip, folding is cheap, and there is no running-chain state to keep in sync
# or to GC incorrectly. `inert` is calls_commit.block_records_inert (the records-frozen precondition).
#
# The block header DOES commit an L1 state_root (over SNAPSHOT_DBS) and an L2 exec_root, but exec summaries
# live in `meta` which is snapshot-carried, so an exec-root committed at L2 finality lag is bound to
# consensus without these per-block rows themselves being in a hash preimage — writing them cannot fork
# block validity on its own; only READING them in the settle branch can, which is why the settle branch
# must refuse any span it lacks a summary for rather than treating absence as "no calls".

def _exec_summary_key(height: int) -> str:
    """meta key of a block's exec summary."""
    return f"execsum:{int(height)}"


def exec_summary_put(height: int, inert: bool, calls_by_ns: dict, records=None, derivable=None,
                     div_carry=None):
    """Persist block `height`'s exec summary. Called inside incorporate_block's atomic write txn, so it
    commits with the block or not at all. `calls_by_ns` maps namespace -> ordered list of call leaves.

    `records` / `derivable` (records_bind.block_records_effects) carry the block's RECORDS-half effects, so
    the settle branch can bind a records transition without reading a prunable body — the reason
    records_bind was unreachable before. They are written ONLY when SETTLE_PROOF_RECORDS is on, because
    these summaries live in the `meta` sub-DB which FEEDS THE L1 STATE ROOT: writing the field on a live
    chain would change the root on upgraded nodes only and fork the fleet. The flag flips at a reroll, where
    every node re-derives from a fresh genesis and therefore agrees.

    `derivable=False` is recorded EXPLICITLY rather than omitted. A missing key is ambiguous between "this
    block moves nothing we cannot derive" and "written by a node that had the feature off", and the settle
    branch must be able to tell those apart — the first is settleable, the second must refuse.
    """
    doc = {"inert": 1 if inert else 0,
           "calls": {str(ns): [int(x) for x in leaves] for ns, leaves in (calls_by_ns or {}).items() if leaves}}
    from protocol import SETTLE_PROOF_RECORDS
    if SETTLE_PROOF_RECORDS and derivable is not None:
        doc["rd"] = 1 if derivable else 0
        if derivable:
            # [tag, [parts…], delta] — a list, not a dict, because ORDER is part of the derivation and the
            # codec must not be free to reorder it.
            doc["rec"] = [[int(tag), [str(p) for p in parts], int(delta)]
                          for (tag, parts, delta) in (records or ())]
        # PRESENCE-DIVIDEND CARRY. Written only on an epoch-boundary block, where it is that epoch's
        # leftover sub-unit remainder — the ONE input to the accrual that is not already on L1. The next
        # boundary reads it as its carry-in, so the chain lives entirely in these summaries and inherits
        # their atomicity AND their rollback inverse (rollback_one_block restores the whole journaled doc: exec_summary_restore).
        # Keeping it here rather than in a separate accumulator row is the point: a new meta row would have
        # needed its own rollback, and a meta row whose rollback is not the exact inverse of its write is
        # what corrupted the L1 state root at h4260.
        if div_carry is not None:
            doc["dc"] = int(div_carry)
    def _do(txn):
        txn.put(_exec_summary_key(height).encode(), _pack(doc), db=_dbs()["meta"])
    _write(_do)


def exec_summary_restore(height: int, doc: dict):
    """Write back an exec summary EXACTLY as it was journaled (rollback of a retention prune): the whole document —
    inert, calls and any records-half fields (rd/rec/dc) — byte for byte. INVARIANT: revert restores what apply
    overwrote; it never re-derives it through exec_summary_put, which would drop the fields it is not given."""
    def _do(txn):
        txn.put(_exec_summary_key(height).encode(), _pack(doc), db=_dbs()["meta"])
    _write(_do)


def exec_summary_get(height: int):
    """A block's exec summary dict, or None if this node has none for that height (pre-upgrade block,
    below a snapshot anchor, or GC'd). The settle branch MUST treat None as 'refuse the span' — never as
    'this block had no calls', which would let a prover settle a span whose calls it cannot see."""
    def _do(txn):
        raw = txn.get(_exec_summary_key(height).encode(), db=_dbs()["meta"])
        return _unpack(raw) if raw is not None else None
    return _read(_do)


# THE MEMO OUTLIVES EVERY PURGE (2026-10-27 incident survey; cometbft/cometbft#6031 is the same class). The LMDB memo
# lives in index/state, which purge_chain_data(dead_fork=True) deletes wholesale (ops/data_ops.py) — so a node that
# purged and resynced inside the same epoch had lost the very interlock wipe_non_carried_dbs keeps on a re-anchor, and
# could sign a second, different attestation for an epoch it had already attested on the fork: a valid equivocation
# proof against itself. A sidecar under private/ (which no purge touches) mirrors every memo; reads take either.
# Keyed by CHAIN_ID so a reroll's epoch numbers (restarting at 0) never read an old chain's memos — an attestation
# pair across chain ids is no equivocation (the CHAIN_ID bind). tests/test_the_attest_memo_survives_a_dead_fork_purge.py.
_attest_memo_lock = threading.Lock()


def _attest_memo_path():
    return os.path.join(get_home(), "private", "attest_memo.json")


def _attest_memo_load():
    from protocol import CHAIN_ID
    try:
        with open(_attest_memo_path()) as f:
            d = json.load(f)
    except (OSError, ValueError):
        return {}
    if not isinstance(d, dict) or d.get("chain_id") != CHAIN_ID or not isinstance(d.get("memos"), dict):
        return {}
    return {str(k): str(v) for k, v in d["memos"].items()}


def _attest_memo_store(memos):
    """Atomic and durable: write a temp file, fsync it, rename over, fsync the directory — a crash leaves the old
    file or the new one, never a torn one, and the rename itself survives a power cut."""
    from protocol import CHAIN_ID
    path = _attest_memo_path()
    d = os.path.dirname(path)
    os.makedirs(d, exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump({"chain_id": CHAIN_ID, "memos": dict(sorted(memos.items(), key=lambda kv: int(kv[0])))}, f)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)
    fd = os.open(d, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def attest_memo_get(epoch: int):
    """The checkpoint hash this node has ALREADY signed an attestation for at `epoch`, or None.

    EQUIVOCATION SELF-PROTECTION. An attestation signs {target_epoch, target_hash}. The duty loop re-reads
    target_hash from the local tip every pass while its attestation has not landed, so a reorg that
    rewrites the epoch's checkpoint block makes an HONEST node sign a SECOND attestation: same epoch,
    different hash. Both are gossiped, and together they are a valid, unforgeable equivocation proof —
    anyone who scraped both can slash this validator's bond for a reorg it did not cause. The mempool
    dedup guard does not help: the first tx leaves the pool ~5 blocks later when max_block passes, and it
    is not persisted, so a restart forgets entirely. NODE-LOCAL (attest_memo is in _LOCAL_DBS): this is a
    safety interlock about THIS node's signing history, never consensus state."""
    def _do(txn):
        raw = txn.get(f"{int(epoch)}".encode(), db=_dbs()["attest_memo"])
        return raw.decode() if raw is not None else None
    got = _read(_do)
    if got is None:                       # the LMDB copy is gone after a dead-fork purge; the sidecar is not
        with _attest_memo_lock:
            got = _attest_memo_load().get(str(int(epoch)))
    return got


def attest_memo_put(epoch: int, target_hash: str):
    """Record (epoch -> target_hash) BEFORE signing. Write-then-sign is the crash-safe order: a crash
    after the write costs at most a skipped attestation, whereas a crash after signing but before the
    write would let the node re-sign a DIFFERENT hash for the same epoch — the exact slashable event."""
    # the SIDECAR FIRST: it is the copy a purge cannot take; then the LMDB copy as before
    with _attest_memo_lock:
        memos = _attest_memo_load()
        memos[str(int(epoch))] = str(target_hash)
        _attest_memo_store(memos)

    def _do(txn):
        txn.put(f"{int(epoch)}".encode(), str(target_hash).encode(), db=_dbs()["attest_memo"])
    _write(_do)


def attest_memo_prune(below_epoch: int):
    """Drop memos for epochs far behind — an epoch that can no longer be attested cannot be equivocated."""
    def _do(txn):
        with txn.cursor(db=_dbs()["attest_memo"]) as cur:
            for k, _v in list(cur):
                try:
                    if int(k.decode()) < int(below_epoch):
                        txn.delete(k, db=_dbs()["attest_memo"])
                except Exception:
                    continue
    _write(_do)
    with _attest_memo_lock:
        memos = _attest_memo_load()
        kept = {k: v for k, v in memos.items() if int(k) >= int(below_epoch)}
        if kept != memos:
            _attest_memo_store(kept)


def execsum_revert_put(block_height: int, pruned_height: int, doc):
    """Journal the exec summary that incorporate_block is about to RETENTION-prune while applying
    `block_height`, so rollback_one_block can put it back. incorporate does put(h) AND del(h-RETENTION);
    rollback only del(h) — so without this every reorg punched a PERMANENT hole in the summary window.
    That is not cosmetic: settle-with-proof validation reads exec_summary_get(h) across a proof span, so a
    node with a hole REJECTS a block its peers accept (a validity fork), and it made two honest nodes hold
    different execsum sets, which is what split their snapshot identity. NODE-LOCAL (execsum_revert is in
    _LOCAL_DBS): rollback bookkeeping never belongs in the root or a snapshot."""
    if doc is None:
        return
    def _do(txn):
        txn.put(f"{int(block_height)}".encode(), _pack([int(pruned_height), doc]),
                db=_dbs()["execsum_revert"])
    _write(_do)


def execsum_revert_pop(block_height: int):
    """Take back the summary pruned while applying `block_height` — (pruned_height, doc) or None."""
    key = f"{int(block_height)}".encode()
    def _do(txn):
        raw = txn.get(key, db=_dbs()["execsum_revert"])
        if raw is None:
            return None
        txn.delete(key, db=_dbs()["execsum_revert"])
        v = _unpack(raw)
        return (int(v[0]), v[1])
    return _write(_do)


def execsum_revert_prune(below_height: int):
    """Drop journal entries below HARD finality — rollback can never reach them (it crosses the depth floor)."""
    def _do(txn):
        with txn.cursor(db=_dbs()["execsum_revert"]) as cur:
            for k, _v in list(cur):
                try:
                    if int(k.decode()) < int(below_height):
                        txn.delete(k, db=_dbs()["execsum_revert"])
                except Exception:
                    continue
    _write(_do)


def exec_summary_del(height: int):
    """Revert exec_summary_put exactly (rollback), and the GC path below the settled cursor."""
    def _do(txn):
        txn.delete(_exec_summary_key(height).encode(), db=_dbs()["meta"])
    _write(_do)


def _settle_proof_key(ns: str, cursor: int, state_root: str) -> str:
    """meta key of the on-chain VALIDITY-PROOF marker. A `settle`-with-proof tx whose recursion proof
    verified DETERMINISTICALLY at block-validation records (ns, cursor, state_root) as proven. This is the
    committed-state replacement for the old node-local proof cache: settlement_justified reads it, so a
    validity-proven root justifies WITHOUT a bonded quorum and IDENTICALLY on every node (no fork). Stored
    as an integer REFCOUNT (not a bool) so it is revert-symmetric even if two validators land a proof for
    the same (ns, cursor, root) in one block — deleting one leaves the marker set while the other stands."""
    return f"settleproof:{ns}:{int(cursor)}:{state_root}"


def settlement_proven(ns: str, cursor: int, state_root: str) -> bool:
    """True iff an on-chain settle-with-proof committed a VERIFIED recursion proof for exactly
    (ns, cursor, state_root). Pure committed-state read — the cryptography ran once, at the settling
    block's validation; every node just reads the same marker."""
    return meta_get_int(_settle_proof_key(ns, cursor, state_root), 0) > 0


def settlement_proof_put(ns: str, cursor: int, state_root: str):
    """Mark (ns, cursor, state_root) validity-PROVEN on-chain (a settle-with-proof tx applied). Refcount++."""
    k = _settle_proof_key(ns, cursor, state_root)
    meta_set_int(k, meta_get_int(k, 0) + 1)


def settlement_proof_del(ns: str, cursor: int, state_root: str):
    """Revert settlement_proof_put exactly (rollback). Refcount--; clears the marker at zero."""
    k = _settle_proof_key(ns, cursor, state_root)
    n = meta_get_int(k, 0) - 1
    if n > 0:
        meta_set_int(k, n)
    else:
        meta_del(k)


def settlements_for_cursor(ns: str, cursor: int):
    """List (validator, state_root) settlement attestations recorded for (ns, cursor), DUPSORT order."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["settlements"]) as cur:
            if cur.set_key(_settle_key(ns, cursor)):
                for v in cur.iternext_dup(keys=False, values=True):
                    validator, state_root = v.decode().split("|", 1)
                    out.append((validator, state_root))
        return out
    return _read(_do)


def settlement_max_cursor(ns: str) -> int:
    """Highest exec cursor with at least one settlement attestation in `ns`, or -1. Range-seek on
    the (ns, cursor) key prefix — O(log n), never a full scan."""
    prefix = ns.encode() + b"\x00"
    def _do(txn):
        best = -1
        with txn.cursor(db=_dbs()["settlements"]) as cur:
            # seek just past the ns prefix space, then step back to the last key inside it
            if cur.set_range(prefix + b"\xff" * 8):
                if cur.prev_nodup() and cur.key().startswith(prefix) and len(cur.key()) == len(prefix) + 8:
                    best = int.from_bytes(cur.key()[len(prefix):], "big")
            elif cur.last():
                if cur.key().startswith(prefix) and len(cur.key()) == len(prefix) + 8:
                    best = int.from_bytes(cur.key()[len(prefix):], "big")
        return best
    return _read(_do)


def settlement_validators_since(ns: str, floor_cursor: int) -> set:
    """Validators with ANY settle attestation for `ns` at a cursor >= floor_cursor — the ACTIVE
    settler set for the settlement inactivity leak (protocol.SETTLE_ACTIVITY_CURSORS). Range scan
    from the floor key; O(attestations inside the window), independent of total history."""
    prefix = ns.encode() + b"\x00"
    start = prefix + be8(max(0, int(floor_cursor)))
    def _do(txn):
        out = set()
        with txn.cursor(db=_dbs()["settlements"]) as cur:
            if cur.set_range(start):
                for k, v in cur.iternext(keys=True, values=True):
                    if not k.startswith(prefix) or len(k) != len(prefix) + 8:
                        break
                    out.add(v.decode().split("|", 1)[0])
        return out
    return _read(_do)


def settlement_last_cursors(ns: str, floor_cursor: int) -> dict:
    """{validator: its HIGHEST attested cursor} over attestations for `ns` at cursors >= floor_cursor — the input to the
    stake-weighted settlement anchor (settlement_ops.active_settler_shares). Range scan from the floor key, ascending,
    so the last write per validator is its maximum. O(attestations inside the window)."""
    prefix = ns.encode() + b"\x00"
    start = prefix + be8(max(0, int(floor_cursor)))
    def _do(txn):
        out = {}
        with txn.cursor(db=_dbs()["settlements"]) as cur:
            if cur.set_range(start):
                for k, v in cur.iternext(keys=True, values=True):
                    if not k.startswith(prefix) or len(k) != len(prefix) + 8:
                        break
                    out[v.decode().split("|", 1)[0]] = int.from_bytes(k[len(prefix):], "big")
        return out
    return _read(_do)


def settlement_cursors(ns: str):
    """All exec_cursors in namespace `ns` that have at least one settlement attestation, ascending.

    SEEKS to the namespace prefix and STOPS when it leaves it — the old form started at cur.first() and
    iterated every nodup key in the whole settlements DB (all namespaces, all history) filtering in
    Python. Same shape settlement_validators_since already used correctly. `settlements` is in
    SNAPSHOT_DBS and grows monotonically, and latest_settled walks this twice per block, so the full
    scan was an O(history) cost on the block path that only ever got worse."""
    prefix = ns.encode() + b"\x00"
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["settlements"]) as cur:
            if cur.set_range(prefix):
                for k in cur.iternext_nodup(keys=True, values=False):
                    if not k.startswith(prefix):
                        break                       # keys are sorted: past the namespace, nothing follows
                    if len(k) == len(prefix) + 8:
                        out.append(int.from_bytes(k[len(prefix):], "big"))
        return out
    return _read(_do)


def settlement_cursor_below(ns: str, below: int = None) -> int:
    """The highest attested exec cursor in `ns` strictly below `below` (None = the highest of all), or -1.
    One key seek. INVARIANT: the settled-tip walks step DOWN with this and stop at the root they need — never list
    settlement_cursors() on the block path, it reads every cursor ever attested."""
    if below is None:
        return settlement_max_cursor(ns)
    if below <= 0:
        return -1
    prefix = ns.encode() + b"\x00"
    def _do(txn):
        with txn.cursor(db=_dbs()["settlements"]) as cur:
            # the first key at or after `below`, then one key back; past the last key of the DB, its last key
            if not (cur.prev_nodup() if cur.set_range(prefix + be8(int(below))) else cur.last()):
                return -1
            k = cur.key()
            if not k.startswith(prefix) or len(k) != len(prefix) + 8:
                return -1
            return int.from_bytes(k[len(prefix):], "big")
    return _read(_do)


# --- Registration PoSW recerts (renewable presence lease): DUPSORT address -> epoch, revert-safe like
# heartbeats (insert on apply, delete on rollback). Eligibility = a recert within POSW_LEASE_EPOCHS. ---

def recert_put(address: str, epoch: int):
    """Record a PoSW recert of `address` at `epoch` in BOTH indexes (apply-side, inside the block txn).
    DUPSORT treats an exact-dup put as a no-op, so replaying the same block is idempotent."""
    # Two revert-safe indexes: recerts (address -> epoch) for recert_latest, and recert_by_epoch
    # (epoch -> address) so get_open_registry can range-scan the currently-leased set (like heartbeats did).
    def _do(txn):
        txn.put(address.encode(), be8(int(epoch)), db=_dbs()["recerts"], dupdata=True)
        txn.put(be8(int(epoch)), address.encode(), db=_dbs()["recert_by_epoch"], dupdata=True)
    _write(_do)


def recert_del(address: str, epoch: int):
    """Revert recert_put exactly (rollback): delete the precise (address, epoch) dup from both indexes."""
    def _do(txn):
        txn.delete(address.encode(), be8(int(epoch)), db=_dbs()["recerts"])
        txn.delete(be8(int(epoch)), address.encode(), db=_dbs()["recert_by_epoch"])
    _write(_do)


def recert_addresses_after(floor_epoch: int):
    """Set of addresses with a recert in some epoch > floor_epoch — i.e. the OPEN-lane present set (a valid
    lease). Range-scan the epoch index from floor_epoch+1. This replaces heartbeat_addresses_after: presence
    IS a fresh PoSW recert, so there's no separate heartbeat mechanism (doc/presence-dividend.md §2.4)."""
    start = max(0, floor_epoch + 1)
    def _do(txn):
        addrs = set()
        with txn.cursor(db=_dbs()["recert_by_epoch"]) as cur:
            if cur.set_range(be8(start)):
                for _, v in cur.iternext(keys=True, values=True):
                    addrs.add(v.decode())
        return addrs
    return _read(_do)


def recert_addresses_in_epoch(epoch: int) -> list:
    """Addresses with a recert recorded in exactly `epoch` (the DUPSORT values under that key), ascending."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["recert_by_epoch"]) as cur:
            if cur.set_key(be8(int(epoch))):
                for v in cur.iternext_dup(keys=False, values=True):
                    out.append(bytes(v).decode())
        return out
    return _read(_do)


def recert_count_in_window(lo_epoch: int, hi_epoch: int) -> int:
    """Number of recerts/registrations recorded in epochs [lo_epoch, hi_epoch] inclusive, from the
    recert_by_epoch index. CONSENSUS-BOUND since reg-difficulty v3 (protocol 4): the index is snapshot-
    carried + state_root-validated at import, apply_register maintains it revert-symmetrically, and the
    one-register-per-(sender,epoch) validation guard makes the DUPSORT pair-collapse unreachable — so the
    count is a pure function of the applied chain, independent of local BODY retention (the property the
    v2 block-scan lacked: it silently counted 0 for pruned epochs and forked snapshot-booted nodes)."""
    if hi_epoch < lo_epoch:
        return 0
    lo = max(0, lo_epoch)
    def _do(txn):
        n = 0
        with txn.cursor(db=_dbs()["recert_by_epoch"]) as cur:
            if cur.set_range(be8(lo)):
                for k, _v in cur.iternext(keys=True, values=True):
                    if un_be8(k) > hi_epoch:
                        break
                    n += 1
        return n
    return _read(_do)


def backfill_recert_by_epoch() -> int:
    """One-time, IDEMPOTENT migration. The recert_by_epoch (epoch->address) index was introduced AFTER the
    recerts (address->epoch) index already held rows, so on an existing chain it starts EMPTY — and
    get_open_registry reads recert_by_epoch, so any miner whose recert predates the index shows up as
    ABSENT even though its lease is valid (a permanent stuck-'absent'). Copy every (address, epoch) from
    recerts into recert_by_epoch; DUPSORT dedups exact pairs, so re-running is a no-op. Returns rows copied."""
    def _do(txn):
        rows = []
        with txn.cursor(db=_dbs()["recerts"]) as cur:          # key=address, value=be8(epoch)
            for k, v in cur:
                rows.append((bytes(v), bytes(k)))              # recert_by_epoch: key=be8(epoch), value=address
        rbe = _dbs()["recert_by_epoch"]
        for ekey, addr in rows:
            txn.put(ekey, addr, db=rbe, dupdata=True)          # exact-dup put is a silent no-op under DUPSORT
        return len(rows)
    return _write(_do)


def recert_latest(address: str) -> int:
    """The most recent recert epoch for `address` (DUPSORT values sort ascending, so the last dup is the
    max), or -1 if none. Used for the presence-lease eligibility check + revert (clear `registered` if
    no recert remains)."""
    def _do(txn):
        with txn.cursor(db=_dbs()["recerts"]) as cur:
            if cur.set_key(address.encode()):
                cur.last_dup()
                return un_be8(cur.value())
        return -1
    return _read(_do)


def recert_epochs(address: str, upto_epoch: int = None) -> list:
    """ALL recert epochs for `address`, ascending (optionally only those <= upto_epoch). The full PoSW-lease
    history — used to reconstruct fidelity AS OF a past epoch (dividend fraud-proof, doc/dividend-fraud-proof.md):
    fidelity is a deterministic function of this immutable, revert-safe recert sequence, so any node can replay
    the exact ramp the live apply_register applied. Values sort ascending under DUPSORT."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["recerts"]) as cur:
            if cur.set_key(address.encode()):
                for v in cur.iternext_dup(keys=False, values=True):
                    e = un_be8(v)
                    if upto_epoch is not None and e > upto_epoch:
                        break                                   # ascending -> the rest are all > upto_epoch
                    out.append(e)
        return out
    return _read(_do)


# --- Bridge withdrawal nullifiers (Phase 2): each (addr, nonce) exit may be claimed on L1 at most once ---

def bridge_nullifier_exists(ns: str, addr: str, nonce: str) -> bool:
    """True if the (ns, addr, nonce) bridge exit was already claimed (double-claim replay guard). Namespaced
    so two rollups that reuse the same (addr, nonce) — near-certain with per-rollup sequential nonces — can
    each claim their own settled exit against the shared escrow without colliding."""
    return meta_get_int(f"bridgenull:{ns}:{addr}:{nonce}", 0) == 1


def bridge_nullifier_put(ns: str, addr: str, nonce: str):
    """Burn the (ns, addr, nonce) bridge-exit nullifier (apply-side, atomic with the exit)."""
    meta_set_int(f"bridgenull:{ns}:{addr}:{nonce}", 1)


def bridge_nullifier_del(ns: str, addr: str, nonce: str):
    """Revert bridge_nullifier_put exactly (rollback un-burns the nullifier)."""
    meta_del(f"bridgenull:{ns}:{addr}:{nonce}")


# --- Per-namespace bridge escrow ledger (Phase 2 SECURITY): the bridge escrow account is GLOBAL, but a
# withdrawal is authorized against a namespace's settled root — and a lone bonded validator is 100% of the
# settler quorum in any FRESH namespace (settlement_ops.active_settler_shares denominator), so it could
# self-settle a fabricated root and drain the whole escrow. Cap each namespace's exits at what was actually
# DEPOSITED targeting it: a fresh/attacker namespace holds 0, so a captured-quorum root can release nothing
# beyond that namespace's own deposits. This ledger is the L1 conservation boundary, independent of the root.
def bridge_escrow_ns(ns: str) -> int:
    """Coins currently escrowed to namespace `ns` (deposits minus exits). Never negative in a valid chain."""
    return meta_get_int(f"bridgeescrow:{ns}", 0)


def _escrow_set(k: str, v: int):
    """CANONICAL-ZERO write: a present `meta` int of 0 merkleizes differently from an ABSENT key, but 0
    escrow == no escrow == absent. Reverting the FIRST deposit to a namespace (add creates the key, revert
    subtracts back to 0) MUST delete it, or rollback leaves a phantom `bridgeescrow:<ns>=0` that forks the
    root vs a forward-only node — the same rollback-asymmetry class as divinflow. So collapse 0 to absent."""
    if v == 0:
        meta_del(k)
    else:
        meta_set_int(k, v)


def bridge_escrow_ns_add(ns: str, amount: int):
    """Credit a namespace's escrow on a bridge deposit (revert subtracts)."""
    k = f"bridgeescrow:{ns}"
    _escrow_set(k, meta_get_int(k, 0) + int(amount))


def bridge_escrow_ns_sub(ns: str, amount: int):
    """Debit a namespace's escrow on a bridge exit (revert adds back)."""
    k = f"bridgeescrow:{ns}"
    _escrow_set(k, meta_get_int(k, 0) - int(amount))


# --- Cross-rollup message (xmsg) nullifiers: each (from_ns, seq) message may be delivered on L1 at most once ---

def xmsg_nullifier_exists(from_ns: str, seq: int) -> bool:
    """True if the (from_ns, seq) cross-domain message was already delivered (replay guard)."""
    return meta_get_int(f"xmsgnull:{from_ns}:{int(seq)}", 0) == 1


def xmsg_nullifier_put(from_ns: str, seq: int):
    """Burn the (from_ns, seq) xmsg nullifier (apply-side, atomic with the delivery record)."""
    meta_set_int(f"xmsgnull:{from_ns}:{int(seq)}", 1)


def xmsg_nullifier_del(from_ns: str, seq: int):
    """Revert xmsg_nullifier_put exactly (rollback un-burns the nullifier)."""
    meta_del(f"xmsgnull:{from_ns}:{int(seq)}")


# --- Per-epoch DIVIDEND inflow: the total credited to DIVIDEND_POOL during each epoch, so the execution
# node distributes a DETERMINISTIC, epoch-bound amount (over weights_at_epoch) instead of a live pool-balance
# delta. Revert-symmetric (a rolled-back block subtracts its credit). Makes accrual a pure function of the
# finalized block stream. ---

def dividend_inflow_add(epoch: int, amount: int, revert: bool = False):
    """Accumulate (revert=False) or reverse (revert=True) the DIVIDEND_POOL inflow credited during `epoch`.

    CANONICAL-ZERO (rollback determinism): a `meta` int row present with value 0 is NOT the same in the
    state_root as an ABSENT key — read_state emits the row either way, so it merkleizes differently — even
    though meta_get_int reads both as 0. Forward only ever ADDS positive inflow (credit_block_reward calls
    this under `if dividend:`), so a key is present iff its running total is > 0. Reverting the FIRST inflow
    of an epoch back to 0 must therefore DELETE the key, not store a 0 — otherwise rollback leaves a phantom
    `divinflow:<e>=0` row that forks the root vs a forward-only node (an betanet-8 rollback-asymmetry wedge
    cause; see snapshot_ops.ROOT_EXCLUDED_META_PREFIXES for its sibling)."""
    k = f"divinflow:{int(epoch)}"
    new = meta_get_int(k, 0) + (-int(amount) if revert else int(amount))
    if new == 0:
        meta_del(k)                 # canonicalize 0 == absent so apply/rollback round-trips exactly
    else:
        meta_set_int(k, new)


def dividend_inflow_get(epoch: int) -> int:
    """Total dividend inflow credited during `epoch` (0 if none)."""
    return meta_get_int(f"divinflow:{int(epoch)}", 0)


# --- Shielded-pool UNSHIELD nullifiers: each (addr, nonce) unshield exit is claimable on L1 exactly once ---
def shield_nullifier_exists(addr: str, nonce: str) -> bool:
    """True if the (addr, nonce) unshield exit was already claimed (double-claim replay guard)."""
    return meta_get_int(f"shieldnull:{addr}:{nonce}", 0) == 1


def shield_nullifier_put(addr: str, nonce: str):
    """Burn the (addr, nonce) unshield nullifier (apply-side, atomic with the exit)."""
    meta_set_int(f"shieldnull:{addr}:{nonce}", 1)


def shield_nullifier_del(addr: str, nonce: str):
    """Revert shield_nullifier_put exactly (rollback un-burns the nullifier)."""
    meta_del(f"shieldnull:{addr}:{nonce}")


# --- Presence-dividend collection nullifiers: each (addr, nonce) dividend claim is spendable on L1 once ---

def dividend_nullifier_exists(addr: str, nonce: str) -> bool:
    """True if the (addr, nonce) dividend claim was already spent (double-claim replay guard)."""
    return meta_get_int(f"divnull:{addr}:{nonce}", 0) == 1


def dividend_nullifier_put(addr: str, nonce: str):
    """Burn the (addr, nonce) dividend-claim nullifier (apply-side, atomic with the payout)."""
    meta_set_int(f"divnull:{addr}:{nonce}", 1)


def dividend_nullifier_del(addr: str, nonce: str):
    """Revert dividend_nullifier_put exactly (rollback un-burns the nullifier)."""
    meta_del(f"divnull:{addr}:{nonce}")


# --- Treasury governance (doc/treasury.md): bonded-validator votes on a treasury_spend proposal, keyed by the
# proposal id `pid`. DUPSORT pid -> validator, one vote per (validator, pid); mirrors the settlement helpers.
def treasury_vote_exists(pid: str, validator: str) -> bool:
    """True if `validator` already voted for proposal `pid` (one-vote-per-validator guard)."""
    return meta_get_int(f"tvote:{pid}:{validator}", 0) == 1


def treasury_vote_put(pid: str, validator: str, weight: int):
    """Record a bonded validator's approval vote for treasury proposal `pid`, with the ACTIVATED vote weight
    SNAPSHOTTED at vote time. treasury_justified sums these stored weights, so a validator that tops up its
    bond AFTER voting cannot inflate its approval (the anti-flash-capture guarantee)."""
    def _do(txn):
        txn.put(pid.encode(), validator.encode(), db=_dbs()["treasury_votes"], dupdata=True)
    _write(_do)
    meta_set_int(f"tvote:{pid}:{validator}", 1)
    meta_set_int(f"tvw:{pid}:{validator}", int(weight))


def treasury_vote_del(pid: str, validator: str):
    """Revert treasury_vote_put exactly (rollback): delete the DUPSORT row + the uniqueness + weight markers."""
    def _do(txn):
        txn.delete(pid.encode(), validator.encode(), db=_dbs()["treasury_votes"])
    _write(_do)
    meta_del(f"tvote:{pid}:{validator}")
    meta_del(f"tvw:{pid}:{validator}")


def treasury_vote_weight(pid: str, validator: str) -> int:
    """The ACTIVATED weight `validator` had when it voted for `pid` (snapshot; 0 if it wasn't activated then).
    A withdrawn / 'no' vote stores weight 0, so treasury_justified (which sums these) simply excludes it."""
    return meta_get_int(f"tvw:{pid}:{validator}", 0)


# A vote can be CHANGED/WITHDRAWN by re-voting (it overwrites). To revert that overwrite exactly, we stash the
# PRIOR (existed?, weight) keyed by the overwriting tx's txid, and restore it on rollback.
def treasury_vote_prev_put(txid: str, existed: bool, weight: int):
    """Stash the PRIOR vote state (existed?, snapshotted weight) under the overwriting vote-tx's txid,
    so rolling back a re-vote restores exactly what it replaced."""
    meta_set_int(f"tvprevE:{txid}", 1 if existed else 0)
    meta_set_int(f"tvprevW:{txid}", int(weight))


def treasury_vote_prev_get(txid: str):
    """The stashed prior vote state for txid as (existed: bool, weight: int); (False, 0) if no record."""
    return (meta_get_int(f"tvprevE:{txid}", 0) == 1, meta_get_int(f"tvprevW:{txid}", 0))


def treasury_vote_prev_del(txid: str):
    """Drop the stashed prior-vote record for txid (consumed on rollback)."""
    meta_del(f"tvprevE:{txid}"); meta_del(f"tvprevW:{txid}")


def treasury_voters(pid: str):
    """List of validator addresses that have voted to approve proposal `pid`, DUPSORT order."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["treasury_votes"]) as cur:
            if cur.set_key(pid.encode()):
                for v in cur.iternext_dup(keys=False, values=True):
                    out.append(v.decode())
        return out
    return _read(_do)


# --- executed-proposal nullifier: a pid pays out AT MOST ONCE (revert-safe, mirror of dividend_nullifier) ---
def treasury_executed_exists(pid: str) -> bool:
    """True if proposal `pid` already paid out (the at-most-once execution guard)."""
    return meta_get_int(f"tspend:{pid}", 0) == 1


def treasury_executed_put(pid: str):
    """Burn the executed-proposal nullifier for `pid` (apply-side, atomic with the payout)."""
    meta_set_int(f"tspend:{pid}", 1)


def treasury_executed_del(pid: str):
    """Revert treasury_executed_put exactly (rollback re-arms the proposal)."""
    meta_del(f"tspend:{pid}")


# --- anti-hoard self-burn: amount burned at a period-boundary block, stored so rollback restores it exactly ---
def treasury_burn_get(height: int) -> int:
    """Amount self-burned at boundary block `height` (0 if none) — read by rollback to re-credit exactly."""
    return meta_get_int(f"tburn:{height}", 0)


def treasury_burn_put(height: int, amount: int):
    """Record the anti-hoard amount burned at `height` (apply-side revert record)."""
    meta_set_int(f"tburn:{height}", int(amount))


def treasury_burn_del(height: int):
    """Drop the burn record for `height` (rollback, after the amount is restored)."""
    meta_del(f"tburn:{height}")


# --- proposal metadata index (NON-consensus, NOT in the state root): the spend content per pid, so the Quorum
# tab can list proposals. Written first-writer-wins on the first vote for a pid; a purely local display aid. ---
def treasury_proposal_put(pid: str, spend: dict):
    """INSERT-OR-IGNORE the spend content for `pid` (first vote wins) — display metadata for the
    Quorum tab; votes/weights/execution stay in the consensus helpers above."""
    def _do(txn):
        if txn.get(pid.encode(), db=_dbs()["treasury_proposals"]) is None:
            txn.put(pid.encode(), _pack(dict(spend)), db=_dbs()["treasury_proposals"])
    _write(_do)


def treasury_proposals_all():
    """All (pid, spend_doc) proposal-metadata rows in key order (Quorum tab listing)."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["treasury_proposals"]) as cur:
            for k, v in cur:
                out.append((k.decode(), _unpack(v)))
        return out
    return _read(_do)


# --- RANDAO commit-reveal (#7): one commit per (sender, target_epoch) + revealed secrets per epoch ---

def _commit_key(sender: str, target_epoch: int) -> bytes:
    """commits key "sender|target_epoch" — exactly one commitment slot per (sender, epoch)."""
    return f"{sender}|{int(target_epoch)}".encode()


def commit_get(sender: str, target_epoch: int):
    """The commitment a bonded sender published for target_epoch (None if none)."""
    def _do(txn):
        v = txn.get(_commit_key(sender, target_epoch), db=_dbs()["commits"])
        return v.decode() if v is not None else None
    return _read(_do)


def commit_put(sender: str, target_epoch: int, commitment: str):
    """Store sender's RANDAO commitment for target_epoch (apply-side; revert via commit_del)."""
    def _do(txn):
        txn.put(_commit_key(sender, target_epoch), commitment.encode(), db=_dbs()["commits"])
    _write(_do)


def commit_del(sender: str, target_epoch: int):
    """Revert commit_put exactly (rollback deletes the commitment slot)."""
    def _do(txn):
        txn.delete(_commit_key(sender, target_epoch), db=_dbs()["commits"])
    _write(_do)


def reveal_put(target_epoch: int, secret: str):
    """Record a revealed secret seeding target_epoch's beacon (DUPSORT auto-dedups identical secrets)."""
    def _do(txn):
        txn.put(be8(target_epoch), secret.encode(), db=_dbs()["reveals"], dupdata=True)
    _write(_do)


def reveal_del(target_epoch: int, secret: str):
    """Revert reveal_put exactly (rollback deletes the precise secret dup)."""
    def _do(txn):
        txn.delete(be8(target_epoch), secret.encode(), db=_dbs()["reveals"])
    _write(_do)


def reveals_for_epoch(target_epoch: int):
    """Sorted list of revealed secrets seeding target_epoch's beacon (deterministic DUPSORT order)."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["reveals"]) as cur:
            if cur.set_key(be8(target_epoch)):
                for v in cur.iternext_dup(keys=False, values=True):
                    out.append(v.decode())
        return out
    return _read(_do)


# --- unbond delay (#unbond): one pending withdrawal per address {amount, release_block} ------------

def unbond_get(address: str):
    """The pending unbond {amount, release_block} for address, or None. The coins remain in `bonded`
    (slashable + weighted) until a matured `withdraw` moves them to spendable balance."""
    def _do(txn):
        raw = txn.get(address.encode(), db=_dbs()["unbonds"])
        return _unpack(raw) if raw is not None else None
    return _read(_do)


def unbond_put(address: str, amount: int, release_block: int):
    """Create-or-replace the single pending unbond for `address` (unbond apply; rollback of a
    withdraw re-puts the doc it consumed)."""
    def _do(txn):
        txn.put(address.encode(), _pack({"amount": int(amount), "release_block": int(release_block)}),
                db=_dbs()["unbonds"])
    _write(_do)


def unbond_del(address: str):
    """Delete the pending unbond (matured withdraw apply, or rollback of the unbond tx)."""
    def _do(txn):
        txn.delete(address.encode(), db=_dbs()["unbonds"])
    _write(_do)


# --- bonded producer RAMP: stake-weighted bond age (epoch) per address. Absent => 0 (fully aged: existing
# and genesis-seeded stakes are full-weight; only a NEW bond via the bond tx sets a recent epoch and ramps).
def bond_since_get(address: str) -> int:
    """Bond-age epoch for `address`, defaulting the unset case to 0 (== fully aged, full weight).
    Use bond_since_get_raw when 'unset' must stay distinguishable (exact revert)."""
    def _do(txn):
        raw = txn.get(address.encode(), db=_dbs()["bond_since"])
        return un_be8(raw) if raw is not None else 0
    return _read(_do)


def bond_since_get_raw(address: str):
    """The stored bond-age epoch, or None if unset (needed to make revert exact — restore vs delete)."""
    def _do(txn):
        raw = txn.get(address.encode(), db=_dbs()["bond_since"])
        return un_be8(raw) if raw is not None else None
    return _read(_do)


def bond_since_many(addresses):
    """Batch-read {address: bond_since_epoch or None} in ONE read txn — used by get_bonded_registry so
    building the producer registry stays a single scan. None (unset) means a GENESIS-seeded or pre-existing
    stake, which the ramp treats as fully aged (full weight); only a bond TX sets a concrete epoch to ramp."""
    def _do(txn):
        db = _dbs()["bond_since"]
        out = {}
        for a in addresses:
            raw = txn.get(a.encode(), db=db)
            out[a] = un_be8(raw) if raw is not None else None
        return out
    return _read(_do)


def bond_since_put(address: str, epoch: int):
    """Set the bond-age epoch (a bond tx starts/refreshes the stake-weight ramp at its epoch)."""
    def _do(txn):
        txn.put(address.encode(), be8(int(epoch)), db=_dbs()["bond_since"])
    _write(_do)


def bond_since_del(address: str):
    """Delete the bond-age record, returning the address to the unset (fully aged) default —
    the exact revert when bond_since_revert_pop says there was no prior value."""
    def _do(txn):
        txn.delete(address.encode(), db=_dbs()["bond_since"])
    _write(_do)


def bond_since_revert_put(txid: str, prev):
    """Store the bond_since value that existed BEFORE a bond tx (prev=None => was unset), keyed by txid, so a
    rollback restores it exactly. prev is packed with msgpack so None survives round-trip."""
    def _do(txn):
        txn.put(txid.encode(), _pack(prev), db=_dbs()["bond_since_revert"])
    _write(_do)


def bond_since_revert_pop(txid: str):
    """Return the stored prior bond_since for txid (None if unset/missing) and delete the record."""
    def _do(txn):
        raw = txn.get(txid.encode(), db=_dbs()["bond_since_revert"])
        if raw is None:
            return None
        txn.delete(txid.encode(), db=_dbs()["bond_since_revert"])
        return _unpack(raw)
    return _write(_do)


# --- HTLC store (cross-chain atomic swaps): htlc_id -> {sender,claimant,amount,hashlock,expiry,status,...} ---
# One doc per lock, keyed by the lock tx's txid. Mutated in place by claim/refund (status open->claimed/
# refunded), which is revert-symmetric: the doc is self-describing so rollback restores the prior status.
def htlc_get(htlc_id: str):
    """The HTLC doc for `htlc_id` (the lock tx's txid), or None if no such lock."""
    # INVARIANT: an id is client-supplied (htlc_claim / htlc_refund data), and the invite rows share this DB under
    # "invite:<id>" — never answer one as a swap, or an htlc_claim naming it would read an invite record as an HTLC.
    # (Invite rows exist from block 1, protocol.py "FUNDED INVITE LINKS".)
    # (and the once-per-identity invite markers, "invclaim:<address>", REFERRAL_TREE_HEIGHT)
    if str(htlc_id).encode().startswith((_INVITE_PREFIX, _INVITE_CLAIM_PREFIX, _HOLD_PREFIX)):
        return None
    def _do(txn):
        raw = txn.get(htlc_id.encode(), db=_dbs()["htlcs"])
        return _unpack(raw) if raw is not None else None
    return _read(_do)


def htlc_put(htlc_id: str, doc: dict):
    """Create-or-replace the HTLC doc (lock apply, claim/refund status flips, and their exact reverts —
    the self-describing doc carries the prior status)."""
    def _do(txn):
        txn.put(htlc_id.encode(), _pack(doc), db=_dbs()["htlcs"])
    _write(_do)


def htlc_del(htlc_id: str):
    """Delete the HTLC doc (rollback of the lock tx removes the lock it created)."""
    def _do(txn):
        txn.delete(htlc_id.encode(), db=_dbs()["htlcs"])
    _write(_do)


def htlc_all():
    """Every HTLC doc {id: doc} (read-only; for the /htlcs explorer + wallet listing). Bounded by the
    number of open swaps, which is small."""
    def _do(txn):
        out = {}
        with txn.cursor(db=_dbs()["htlcs"]) as cur:
            for k, v in cur:
                if k.startswith((_INVITE_PREFIX, _INVITE_CLAIM_PREFIX, _HOLD_PREFIX)):
                    continue          # an invite, an invite-claim marker or a held transfer (below) shares this DB; none is a swap
                out[k.decode()] = _unpack(v)
        return out
    return _read(_do)


# --- INVITES (protocol.py "FUNDED INVITE LINKS"; doc/referrals.md): "invite:<id>" in the htlcs DB -> msgpack LIST
# [sender, amount, expiry, status, claimant]. A list, never a dict: two nodes building the record in a different key
# order would commit two byte strings for one state. Mutated in place by claim/refund (status "open" -> "claimed" /
# "refunded", claimant "" -> address) and restored exactly on revert, like an HTLC doc. Same DB as the HTLCs so no new
# sub-DB enters the state root; htlc_all skips the prefix.
_INVITE_PREFIX = b"invite:"
# A REUSABLE INVITE (REFERRAL_TREE_HEIGHT; a printed sticker): SIX fields [sender, gift, expiry, status, remaining, claimed]
# — expiry 0 is "never" (the owner withdraws instead), status "open" / "spent" (no claims left) / "withdrawn". A single-use
# invite keeps its five fields and its exact bytes. And one marker per identity that ever claimed an invite gift after the
# gate, "invclaim:<address>" -> the invite id: an identity takes ONE gift in its life (operator 2026-11-30, the anti-drain
# rule), so draining public stickers costs one attested device per gift. Same DB, a prefix htlc_get / htlc_all refuse.
_INVITE_CLAIM_PREFIX = b"invclaim:"


def invite_get(invite_id: str):
    """[sender, amount, expiry, status, claimant] for invite `invite_id`, or None."""
    def _do(txn):
        raw = txn.get(_INVITE_PREFIX + str(invite_id).encode(), db=_dbs()["htlcs"])
        return None if raw is None else list(_unpack(raw))
    return _read(_do)


def invite_put(invite_id: str, rec):
    """A single-use invite [sender, amount, expiry, status, claimant] (its bytes as ever), or a reusable one
    [sender, gift, expiry, status, remaining, claimed] — told apart by length."""
    if len(rec) == 6:
        sender, gift, expiry, status, remaining, claimed = rec
        row = [str(sender), int(gift), int(expiry), str(status), int(remaining), int(claimed)]
    else:
        sender, amount, expiry, status, claimant = rec
        row = [str(sender), int(amount), int(expiry), str(status), str(claimant)]
    def _do(txn):
        txn.put(_INVITE_PREFIX + str(invite_id).encode(), _pack(row), db=_dbs()["htlcs"])
    _write(_do)


def invite_claimed_get(address: str):
    """The invite id `address` claimed its one gift from (after REFERRAL_TREE_HEIGHT), or None."""
    def _do(txn):
        raw = txn.get(_INVITE_CLAIM_PREFIX + str(address).encode(), db=_dbs()["htlcs"])
        return None if raw is None else str(_unpack(raw))
    return _read(_do)


def invite_claimed_all() -> dict:
    """{address: invite id} for every identity that claimed its one gift (read-only: the reroll carry)."""
    def _do(txn):
        out = {}
        with txn.cursor(db=_dbs()["htlcs"]) as cur:
            if cur.set_range(_INVITE_CLAIM_PREFIX):
                for k, v in cur:
                    if not k.startswith(_INVITE_CLAIM_PREFIX):
                        break
                    out[k[len(_INVITE_CLAIM_PREFIX):].decode()] = str(_unpack(v))
        return out
    return _read(_do)


def invite_claimed_put(address: str, invite_id: str):
    def _do(txn):
        txn.put(_INVITE_CLAIM_PREFIX + str(address).encode(), _pack(str(invite_id)), db=_dbs()["htlcs"])
    _write(_do)


def invite_claimed_del(address: str):
    def _do(txn):
        txn.delete(_INVITE_CLAIM_PREFIX + str(address).encode(), db=_dbs()["htlcs"])
    _write(_do)


def invite_del(invite_id: str):
    def _do(txn):
        txn.delete(_INVITE_PREFIX + str(invite_id).encode(), db=_dbs()["htlcs"])
    _write(_do)


def invite_all():
    """{id: [sender, amount, expiry, status, claimant]} for every invite (read-only: /invites, the reroll refund)."""
    def _do(txn):
        out = {}
        with txn.cursor(db=_dbs()["htlcs"]) as cur:
            if cur.set_range(_INVITE_PREFIX):
                for k, v in cur:
                    if not k.startswith(_INVITE_PREFIX):
                        break
                    out[k[len(_INVITE_PREFIX):].decode()] = list(_unpack(v))
        return out
    return _read(_do)


# --- alias registry (human-readable name -> owner address) ----------------------------------------

def alias_get(name: str):
    """Owner address for alias `name`, or None if unregistered. Deterministic KV read."""
    def _do(txn):
        raw = txn.get(name.encode(), db=_dbs()["aliases"])
        return raw.decode() if raw is not None else None
    return _read(_do)


def alias_put(name: str, owner: str):
    """Map alias `name` -> `owner` (register/transfer apply; rollback re-puts the prior owner —
    alias_ops needs no side record because the tx itself names it)."""
    def _do(txn):
        txn.put(name.encode(), owner.encode(), db=_dbs()["aliases"])
    _write(_do)


def alias_del(name: str):
    """Free alias `name` (unregister apply, or rollback of a register)."""
    def _do(txn):
        txn.delete(name.encode(), db=_dbs()["aliases"])
    _write(_do)


def aliases_of(owner: str):
    """All alias names currently owned by `owner` (explorer/wallet convenience; O(registry) scan)."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["aliases"]) as cur:
            for k, v in cur:
                if v.decode() == owner:
                    out.append(k.decode())
        return out
    return _read(_do)


def _keys_with_prefix(db: str, prefix: str, limit: int):
    """Up to `limit` (key, value) pairs of `db` whose key starts with `prefix`, in key order. SEEKS to the prefix
    and stops at the first key past it, so it costs O(limit), not O(table) — the explorer's search box asks this on
    every keystroke (GET /suggest)."""
    p = prefix.encode()

    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()[db]) as cur:
            if p and cur.set_range(p):
                for k, v in cur:
                    if not k.startswith(p) or len(out) >= limit:
                        break
                    out.append((bytes(k).decode(), bytes(v)))
        return out
    return _read(_do)


def aliases_with_prefix(prefix: str, limit: int = 8):
    """[(name, owner)] of registered aliases starting with `prefix` (lowercase), by name."""
    return [(k, v.decode()) for k, v in _keys_with_prefix("aliases", prefix, limit)]


def accounts_with_prefix(prefix: str, limit: int = 8):
    """[(address, balance + bonded)] of accounts whose address starts with `prefix`, by address."""
    out = []
    for k, v in _keys_with_prefix("accounts", prefix, limit):
        body = _unpack(v)
        out.append((k, int(body.get("balance", 0)) + int(body.get("bonded", 0))))
    return out


def suggest(q: str, limit: int = 8):
    """GET /suggest: what the explorer's search box completes `q` to — {q, aliases: [{name, address}], addresses:
    [{address, total}]}. Lowercased; anything that cannot begin an alias or an address seeks nothing; accounts only for
    a hex prefix of 2+ characters (one character would offer every 16th address)."""
    q = (q or "").strip().lower()[:64]
    if not re.fullmatch(r"[a-z0-9_-]+", q or "-"):
        return {"q": q, "aliases": [], "addresses": []}
    names = aliases_with_prefix(q, limit)
    addrs = accounts_with_prefix(q, limit) if len(q) >= 2 and re.fullmatch(r"[0-9a-f]+", q) else []
    return {"q": q, "aliases": [{"name": n, "address": a} for n, a in names],
            "addresses": [{"address": a, "total": t} for a, t in addrs]}


# --- alias MARKET (ALIAS_MARKET_HEIGHT; ops/alias_ops): name -> [seller, price raw]. A listing exists only while its
# seller owns the name — every ownership change (transfer, unregister, buy) deletes it — so a new owner is never sold at
# the old owner's price. Rollback restores a deleted/overwritten listing from alias_list_revert (keyed by txid).

def alias_listing_get(name: str):
    """[seller, price] of the live listing of `name`, or None."""
    def _do(txn):
        raw = txn.get(name.encode(), db=_dbs()["alias_listings"])
        return list(_unpack(raw)) if raw is not None else None
    return _read(_do)


def alias_listing_put(name: str, seller: str, price: int):
    def _do(txn):
        txn.put(name.encode(), _pack([seller, int(price)]), db=_dbs()["alias_listings"])
    _write(_do)


def alias_listing_del(name: str):
    def _do(txn):
        txn.delete(name.encode(), db=_dbs()["alias_listings"])
    _write(_do)


def alias_listings(limit: int = 500):
    """[(name, seller, price)] of the live listings, by name (the marketplace's page; bounded)."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["alias_listings"]) as cur:
            for k, v in cur:
                if len(out) >= limit:
                    break
                seller, price = _unpack(v)
                out.append((bytes(k).decode(), seller, int(price)))
        return out
    return _read(_do)


def alias_list_revert_put(txid: str, prior):
    """Journal the listing (or None) a tx is about to overwrite or delete, so its rollback restores it exactly."""
    def _do(txn):
        txn.put(txid.encode(), _pack([prior]), db=_dbs()["alias_list_revert"])
    _write(_do)


def alias_list_revert_get(txid: str):
    """The listing a tx journaled (or None), WITHOUT consuming it — the tx index reads a buy's seller from it."""
    def _do(txn):
        raw = txn.get(txid.encode(), db=_dbs()["alias_list_revert"])
        return _unpack(raw)[0] if raw is not None else None
    return _read(_do)


def alias_list_revert_pop(txid: str):
    """(True, prior listing or None) and DELETE the record, or (False, None) when the tx journaled nothing."""
    def _do(txn):
        key = txid.encode()
        raw = txn.get(key, db=_dbs()["alias_list_revert"])
        if raw is None:
            return (False, None)
        txn.delete(key, db=_dbs()["alias_list_revert"])
        return (True, _unpack(raw)[0])
    return _write(_do)


# --- block number <-> hash index ------------------------------------------------------------------

def block_index_put(block_number: int, block_hash: str):
    """INSERT-OR-IGNORE the number<->hash mapping in both directions. The applied marker that
    block_already_indexed checks; written INSIDE the incorporate txn so it commits atomically."""
    def _do(txn):
        bn = be8(block_number)
        bh = block_hash.encode()
        # idempotent: only write if not already present (matches INSERT OR IGNORE)
        if txn.get(bn, db=_dbs()["block_by_num"]) is None:
            txn.put(bn, bh, db=_dbs()["block_by_num"])
        if txn.get(bh, db=_dbs()["block_by_hash"]) is None:
            txn.put(bh, bn, db=_dbs()["block_by_hash"])
    _write(_do)


def prune_index_window(upto_height: int, keep_num: int, keep_hash: int, max_rows: int = 4000):
    """Drop number<->hash index rows below the retention window (doc/index-pruning.md). Returns
    {"num": n, "hash": m} — how many rows each direction lost.

    SAFE ONLY BECAUSE THE SNAPSHOT PAYLOAD IS BOUNDED BY THE SAME RULE. These sub-DBs are in SNAPSHOT_DBS
    and every carried row feeds state_digest, so before the payload was windowed, a node that pruned them
    locally would emit a different snapshot_hash for the same checkpoint and fail quorum — a consensus
    split caused by a disk setting. With snapshot_ops._payload_triples filtering to [C-N, C] on both the
    export and import sides, rows below the window are outside the snapshot identity, and dropping them
    locally is unobservable.

    TWO WATERMARKS, because the two directions have DIFFERENT depths (protocol.INDEX_RETENTION_*): 50 000
    heights of block_by_num for ~20 consensus lookbacks, 10 000 of block_by_hash for one tip-local dedupe
    guard. A single watermark is wrong and quietly leaks: heights between lo_num and lo_hash have their
    hash row dropped while the num row must stay, so a shared watermark advances past them and their num
    row is never collected once the deeper window catches up.

    Both passes iterate block_by_num, which maps height->hash directly, so a hash row is only deleted when
    we can name it — the reverse index is keyed by hash, and finding a height in it means decoding every
    value. Each pass is bounded (max_rows) so enabling this on a long chain never stalls the caller."""
    lo_num = int(upto_height) - int(keep_num)
    lo_hash = int(upto_height) - int(keep_hash)

    def _do(txn):
        dbs = _dbs()
        out = {"num": 0, "hash": 0}

        def _mark_get(key):
            """Read a watermark INSIDE this txn. meta_get_int/meta_set_int open their own transactions,
            and LMDB refuses a second write txn on the same thread — the sweep must stay in one."""
            raw = txn.get(key.encode(), db=dbs["meta"])
            return int(_unpack(raw)) if raw is not None else 0

        def _mark_set(key, value):
            txn.put(key.encode(), _pack(int(value)), db=dbs["meta"])

        def _sweep(mark_key, limit, drop):
            """Walk block_by_num from the watermark up to `limit`, applying `drop(txn, key, hash)`."""
            if limit <= 0:
                return 0
            start = _mark_get(mark_key)
            if start >= limit:
                return 0
            n = last = 0
            with txn.cursor(db=dbs["block_by_num"]) as cur:
                if not cur.set_range(be8(max(0, start))):
                    return 0
                for k, v in cur.iternext(keys=True, values=True):
                    h = int.from_bytes(k, "big")
                    if h >= limit or n >= max_rows:
                        break
                    if drop(txn, k, v):
                        n += 1
                    last = h
            # advance only over heights actually visited, so nothing is skipped unswept
            _mark_set(mark_key, min(last + 1, limit))
            return n

        # HASH first: its window is shallower, and while the num row still exists we can name the hash.
        out["hash"] = _sweep("index_pruned_below_hash", lo_hash,
                             lambda t, k, v: t.delete(bytes(v), db=dbs["block_by_hash"]))
        # NUM second, deeper. Its rows are what the hash sweep reads, so it must never run ahead of it.
        out["num"] = _sweep("index_pruned_below_num", lo_num,
                            lambda t, k, v: t.delete(k, db=dbs["block_by_num"]))
        return out
    return _write(_do)


def block_index_del(block_number: int, block_hash: str):
    """Delete both directions of the mapping (rollback unindex)."""
    def _do(txn):
        txn.delete(be8(block_number), db=_dbs()["block_by_num"])
        txn.delete(block_hash.encode(), db=_dbs()["block_by_hash"])
    _write(_do)


def hash_by_number(block_number: int):
    """Block hash at height `block_number`, or None if unindexed (beacon/FFG anchors resolve through this)."""
    def _do(txn):
        v = txn.get(be8(block_number), db=_dbs()["block_by_num"])
        return v.decode() if v is not None else None
    return _read(_do)



def number_by_hash(block_hash: str):
    """Height of an INDEXED (canonical-or-orphan) block hash from block_by_hash, or None. Two-KV-read
    predicates (majority_on_our_canonical) need only the height; loading the full body for it cost the
    health report and the corroboration probe a zstd+JSON decode of every majority tip (8 % of relay GIL,
    2026-09-06) — and a settle block's body is 10 MiB."""
    raw = _read(lambda txn: txn.get(block_hash.encode(), db=_dbs()["block_by_hash"]))
    return int.from_bytes(raw, "big") if raw else None


def block_hash_indexed(block_hash: str) -> bool:
    """True if this exact block hash is in the index (idempotency guard for incorporate)."""
    return _read(lambda txn: txn.get(block_hash.encode(), db=_dbs()["block_by_hash"]) is not None)


# --- block-body LOCATORS (segment store, ops/segment_store.py) -------------------------------------
# hash(hex utf8) -> ">IQI" (segment, offset, record_len) in the NODE-LOCAL `block_loc` sub-DB
# (excluded from snapshots — see _LOCAL_DBS). Per-segment LIVE-locator counters live in the SAME
# sub-DB under b"\x00seg:<n>" keys (the \x00 prefix can never collide with a hex-hash key) so a
# locator put/del and its counter move commit in ONE txn — rolling-mode GC deletes a segment file
# exactly when its live count reaches zero.

_LOC = struct.Struct(">IQI")


def _seg_key(seg: int) -> bytes:
    return b"\x00seg:" + be8(seg)


def _seg_adjust(txn, seg: int, delta: int):
    db = _dbs()["block_loc"]
    k = _seg_key(seg)
    raw = txn.get(k, db=db)
    n = (un_be8(raw) if raw is not None else 0) + delta
    if n > 0:
        txn.put(k, be8(n), db=db)
    else:
        txn.delete(k, db=db)


def block_loc_put(block_hash: str, seg: int, offset: int, length: int):
    """Point a block hash at its segment record (last-write-wins, mirroring the old file overwrite).
    Maintains the per-segment live counters atomically (old segment --, new segment ++)."""
    def _do(txn):
        db = _dbs()["block_loc"]
        key = block_hash.encode()
        old = txn.get(key, db=db)
        if old is not None:
            old_seg, _o, _l = _LOC.unpack(old)
            _seg_adjust(txn, old_seg, -1)
        txn.put(key, _LOC.pack(seg, offset, length), db=db)
        _seg_adjust(txn, seg, +1)
    _write(_do)


def block_loc_get(block_hash: str):
    """(segment, offset, record_len) for a block body, or None (absent/pruned)."""
    def _do(txn):
        raw = txn.get(block_hash.encode(), db=_dbs()["block_loc"])
        return _LOC.unpack(raw) if raw is not None else None
    return _read(_do)


def block_loc_del(block_hash: str) -> bool:
    """Unreference a block body (rollback / rolling-mode prune) — joins the caller's write txn, so
    a rollback abort restores the locator (STRICTLY better than the old best-effort file unlink).
    The segment bytes become inert garbage; whole-segment GC reclaims them. True if it existed."""
    def _do(txn):
        db = _dbs()["block_loc"]
        key = block_hash.encode()
        raw = txn.get(key, db=db)
        if raw is None:
            return False
        seg, _o, _l = _LOC.unpack(raw)
        txn.delete(key, db=db)
        _seg_adjust(txn, seg, -1)
        return True
    return _write(_do)


def seg_live_counts() -> dict:
    """{segment: live locator count} — rolling-mode GC deletes segment files whose count is gone."""
    def _do(txn):
        out = {}
        with txn.cursor(db=_dbs()["block_loc"]) as cur:
            if cur.set_range(b"\x00seg:"):
                for k, v in cur:
                    if not k.startswith(b"\x00seg:"):
                        break
                    out[un_be8(k[len(b"\x00seg:"):])] = un_be8(v)
        return out
    return _read(_do)


# --- transaction index (primary + DUPSORT secondaries) --------------------------------------------

def tx_index_put(txid: str, block_number: int, sender: str, recipient: str):
    """Index one tx: primary (txid -> body) + the two DUPSORT secondaries (sender/recipient ->
    block||txid). INSERT-OR-IGNORE on the primary so (re)indexing is idempotent. DUPSORT dedups
    identical dups, so a replayed index is also a no-op on the secondaries."""
    def _do(txn):
        tdb = _dbs()["tx"]
        key = txid.encode()
        if txn.get(key, db=tdb) is None:
            txn.put(key, _pack({"block_number": block_number, "sender": sender,
                                "recipient": recipient}), db=tdb)
        dv = _dup_tx_value(block_number, txid)
        txn.put(sender.encode(), dv, db=_dbs()["tx_by_sender"], dupdata=True)
        txn.put(recipient.encode(), dv, db=_dbs()["tx_by_recipient"], dupdata=True)
    _write(_do)


def tx_index_put_many(rows):
    """Index many txs in ONE write txn: rows = iterable of (txid, block_number, sender, recipient), same
    semantics per row as tx_index_put. THE STARVED CORE LOOP (185.100.232.5, 2026-09-13): the reindex walk
    called tx_index_put per row, i.e. one durable (sync=True) commit per transaction, tens of thousands
    back to back with no gap. LMDB has a single writer lock and it is not fair; the core loop needs it
    every pass and waited behind the walk for 15+ minutes — reported_uptime frozen at 6 s, every block
    deferred. A background rebuild commits in batches and YIELDS between them (core_loop._start_tx_reindex)."""
    def _do(txn):
        dbs = _dbs()
        tdb, sdb, rdb = dbs["tx"], dbs["tx_by_sender"], dbs["tx_by_recipient"]
        for txid, block_number, sender, recipient in rows:
            key = txid.encode()
            if txn.get(key, db=tdb) is None:
                txn.put(key, _pack({"block_number": block_number, "sender": sender,
                                    "recipient": recipient}), db=tdb)
            dv = _dup_tx_value(block_number, txid)
            txn.put(sender.encode(), dv, db=sdb, dupdata=True)
            txn.put(recipient.encode(), dv, db=rdb, dupdata=True)
    _write(_do)


def prune_tx_history(cutoff_height: int, max_rows: int = 20000):
    """ROLLING MODE, tx half: drop tx-history rows for blocks strictly below `cutoff_height`.
    Returns the number of primary rows deleted. NODE-LOCAL and non-consensus by construction.

    WHY THIS IS SAFE. The three history sub-DBs are already excluded from the state root AND from
    snapshots (_HISTORY_DBS), so deleting rows cannot move the root or change what a peer downloads —
    every snapshot-synced node ALREADY runs with no pre-checkpoint tx history and validates fine.

    THE ONE CONSENSUS-RELEVANT READER is the at-most-once replay guard (`tx_get` in
    block_ops.match_transactions_target and core_loop's verify path), and it has a natural horizon: a tx
    is admitted only while `max_block <= tip + TX_LANDING_WINDOW` and can be included only at
    `block_number <= max_block`, so a tx mined at H is unreplayable past H + TX_LANDING_WINDOW. Keeping
    anything beyond that window is dead weight for consensus. The caller enforces the floor
    (block_ops.prune_tx_history_window); this function is the mechanism.

    Rollback safety: a revert can never cross `finalized_height`, and the floor keeps the retained window
    far above FINALITY_DEPTH, so tx_index_del is never asked to remove a row that was already pruned.

    Bounded per call (`max_rows`) so a node with years of history catches up over several passes instead
    of blocking the core loop on one enormous transaction."""
    def _do(txn):
        tdb, sdb, rdb = _dbs()["tx"], _dbs()["tx_by_sender"], _dbs()["tx_by_recipient"]
        cur = txn.cursor(tdb)
        doomed = []
        for key, raw in cur:                      # the primary is keyed by txid, so this is a scan
            try:
                rec = _unpack(raw)
            except Exception:
                continue                          # unreadable row: leave it rather than guess
            if int(rec.get("block_number", 0)) < cutoff_height:
                doomed.append((key, rec))
                if len(doomed) >= max_rows:
                    break
        for key, rec in doomed:
            txn.delete(key, db=tdb)
            dv = _dup_tx_value(int(rec["block_number"]), key.decode())
            # delete the exact dup written on apply; a missing dup is not an error (an older build may
            # have indexed only the primary), so failures here must not abort the whole prune.
            for db, addr in ((sdb, rec.get("sender")), (rdb, rec.get("recipient"))):
                if not addr:
                    continue
                try:
                    txn.delete(addr.encode(), dv, db=db)
                except Exception:
                    pass
        return len(doomed)
    return _write(_do)


def tx_index_del(txid: str, block_number: int, sender: str, recipient: str):
    """Revert tx_index_put EXACTLY: delete the primary and the precise dups written on apply
    (the block||txid encoding makes each dup key unambiguous)."""
    def _do(txn):
        txn.delete(txid.encode(), db=_dbs()["tx"])
        dv = _dup_tx_value(block_number, txid)
        txn.delete(sender.encode(), dv, db=_dbs()["tx_by_sender"])
        txn.delete(recipient.encode(), dv, db=_dbs()["tx_by_recipient"])
    _write(_do)


def tx_get(txid: str):
    """Primary tx-index doc {block_number, sender, recipient} for txid, or None — locates the block
    that carries the tx (get_transaction then reads the full tx from the block body)."""
    def _do(txn):
        raw = txn.get(txid.encode(), db=_dbs()["tx"])
        return _unpack(raw) if raw is not None else None
    return _read(_do)


def _scan_dup_from(txn, db, key: str, min_block: int):
    """Yield (block_number, txid) dups for `key` with block_number >= min_block, ascending by
    (block, txid). Positions the cursor at the first dup >= block||'' via set_range_dup."""
    out = []
    with txn.cursor(db=db) as cur:
        if not cur.set_range_dup(key.encode(), be8(min_block)):
            return out
        # set_range_dup landed on the first dup of `key` with value >= be8(min_block); walk its dups.
        for v in cur.iternext_dup(keys=False, values=True):
            out.append(_split_dup_tx_value(v))
    return out


def tx_of_account(address: str, min_block: int, limit: int):
    """Account history UNION: merge the sender and recipient DUPSORT cursors (both ordered by
    block), restrict to block_number >= min_block, dedup by txid, order by block, take `limit`.
    Returns a list of (block_number, txid). Deterministic (LMDB sorts dups)."""
    def _do(txn):
        rows = _scan_dup_from(txn, _dbs()["tx_by_sender"], address, min_block)
        rows += _scan_dup_from(txn, _dbs()["tx_by_recipient"], address, min_block)
        seen = set()
        merged = []
        for bn, txid in rows:
            if txid not in seen:
                seen.add(txid)
                merged.append((bn, txid))
        merged.sort(key=lambda r: (r[0], r[1]))
        return merged[:limit]
    return _read(_do)


def hb_revert_put(epoch: int, address: str, prev_epoch: int, net_delta: int, fields=None):
    """FIDELITY DECAY (revert record): store the EXACT inverse of a heartbeat's fidelity update — the
    account's PREVIOUS last-seen epoch and the NET fidelity delta applied — keyed (epoch,address), plain
    KV. Rollback reads this to restore fidelity + last_hb_epoch byte-identically. Written inside the
    incorporate write txn (atomic with the heartbeat itself).
    `fields` (LEASE_V2_EPOCH): [prev_devkey, prev_devcred] — the account fields a statement register overwrote
    (None = the field did not exist). A two-element record is the legacy shape and restores nothing."""
    def _do(txn):
        rec = [int(prev_epoch), int(net_delta)]
        if fields is not None:
            rec.append([(None if v is None else str(v)) for v in fields])
        txn.put(be8(epoch) + address.encode(), _pack(rec), db=_dbs()["hb_revert"])
    _write(_do)


def hb_revert_pop(epoch: int, address: str):
    """Read + DELETE the revert record for (epoch,address); returns (prev_epoch, net_delta, fields) or None
    (None => nothing to invert, e.g. a heartbeat from before this feature). `fields` is None for a legacy record,
    else [prev_devkey, prev_devcred] to restore exactly. Runs in the active txn."""
    def _do(txn):
        key = be8(epoch) + address.encode()
        raw = txn.get(key, db=_dbs()["hb_revert"])
        if raw is None:
            return None
        txn.delete(key, db=_dbs()["hb_revert"])
        rec = _unpack(raw)
        prev, net = rec[0], rec[1]
        fields = [(None if v is None else str(v)) for v in rec[2]] if len(rec) > 2 and rec[2] is not None else None
        return int(prev), int(net), fields
    return _write(_do)


# --- LEASE GRANTS (gen 25's LEASE_V2_EPOCH) --------------------------------------------------------------------
# "lease:<address>:<epoch>" -> msgpack([lease_epochs]) in the devbind sub-DB — the same trick the eviction and
# enrolment rows use: consensus state, in the root, snapshot-carried, NO new sub-DB (a pre-gate root is untouched and a
# node syncing across the gate needs no schema change). A recert's grant is what presence at any epoch is measured
# against; a recert with no row (written before the gate) reads as POSW_LEASE_EPOCHS, the rule it was made under.
# devbind_rows() cannot decode these (one-element record) and skips them, so /device_stats never sees a lease as a device.
def _lease_key(address: str, epoch: int) -> bytes:
    return f"lease:{address}:{int(epoch)}".encode()


def lease_grant_put(address: str, epoch: int, lease_epochs: int):
    def _do(txn):
        txn.put(_lease_key(address, epoch), _pack([int(lease_epochs)]), db=_dbs()["devbind"])
    _write(_do)


def lease_grant_del(address: str, epoch: int):
    def _do(txn):
        txn.delete(_lease_key(address, epoch), db=_dbs()["devbind"])
    _write(_do)


def lease_grant_get(address: str, epoch: int):
    """The lease granted by the recert at (address, epoch), or None when that recert predates the gate."""
    def _do(txn):
        raw = txn.get(_lease_key(address, epoch), db=_dbs()["devbind"])
        return None if raw is None else int(_unpack(raw)[0])
    return _read(_do)


def lease_of(address: str, recert_epoch: int) -> int:
    """How long the recert at `recert_epoch` keeps `address` present — ONE reader for the live registry, the
    fraud-proof reconstruction and the continuity rule of the fidelity ramp. Pre-gate recerts: POSW_LEASE_EPOCHS."""
    from protocol import POSW_LEASE_EPOCHS
    if recert_epoch is None or int(recert_epoch) < 0:
        return POSW_LEASE_EPOCHS
    g = lease_grant_get(address, int(recert_epoch))
    return POSW_LEASE_EPOCHS if g is None else g


# --- ONE DEVICE, ONE IDENTITY (gen 25's DEVICE_BIND_HEIGHT; ops/device_attest.device_binding_key) ---------------
# devbind: <device key str> -> msgpack([address, epoch]) (leased) or msgpack([address, epoch, "perm"]) (permanent, from
# DEVICE_BIND_PERMANENT_HEIGHT) — which identity a device certificate vouches for and the epoch of the LAST STATEMENT that
# bound it (a leased binding is live for POSW_LEASE_EPOCHS from that epoch; a permanent one for life, movable after it).
# Consensus state. devbind_revert: epoch|address -> msgpack([key, prev_address|None, prev_epoch[, prev_mode, prev_devkey]])
# — the EXACT inverse for rollback.

def devbind_get(key: str):
    """(address, epoch, mode) bound to a device key, or None. mode is "lease" or "perm" (doc/device-attestation.md
    §"Binding modes"); rows written before DEVICE_BIND_PERMANENT_HEIGHT are two elements and decode as "lease"."""
    def _do(txn):
        raw = txn.get(key.encode(), db=_dbs()["devbind"])
        if raw is None:
            return None
        rec = _unpack(raw)
        mode = str(rec[2]) if len(rec) > 2 else "lease"
        return str(rec[0]), int(rec[1]), mode
    return _read(_do)


def devbind_rows():
    """Every device binding: [(device_key, address, epoch, mode), ...]. One cursor walk of the devbind sub-DB.

    The reverse index (account -> devkey) is stamped only for permanent classes, so the only place the
    fleet's DEVICE POPULATION can be read is this table, keyed by the device handle consensus binds on
    ("ek:<identity>", "android-key:<cert>", "ledger:<serial>", ...). Read-only; feeds /device_stats."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["devbind"]) as cur:
            for k, raw in cur.iternext(keys=True, values=True):
                # NOT A DEVICE: "tpmek:<identity>" is the open-enrolment marker (tpm_enrol_open_set), a packed STRING,
                # which indexes character by character — rec[0] = "3", rec[1] = "6" — and so passed as a binding of
                # address "3". The gen-27 carry seeded 7 such rows into genesis (2026-09-25) and the gen-28 rehearsal
                # refused on them ("a device binding names 3"). A device row is always a list [address, epoch(, mode)].
                # The eviction and lease-grant rows share the table too and used to be skipped only because their
                # records happen not to decode as one; name them, so a record-shape change cannot turn them into devices.
                # The enrolment records share a PREFIX with a real device class ("tpm:<enrol id>" vs the binding
                # "tpm:<ek>"), so they are told apart by shape: a binding has 2 or 3 fields, an enrolment 13 (16 for v2)
                # (_TPM_ENROL_FIELDS) — it used to be skipped only because its hex ek failed int().
                # A REFERRAL LINK ("referral:<newcomer>" -> [referrer, height]) is two fields and WOULD decode as a binding
                # of the referrer: skipped by name, so a referral can never be carried or counted as a device.
                # The enrolment EXPIRY INDEX ("tpmx:<reach>:<id>", tpm_enrol_set) is a packed 0, never a device: skipped by name.
                if k.startswith((b"tpmek:", b"evict:", b"lease:", b"tpmretry:", _TPM_INDEX_PREFIX, _REFERRAL_PREFIX)):
                    continue
                try:
                    rec = _unpack(raw)
                    if not isinstance(rec, (list, tuple)) or not 2 <= len(rec) <= 3:
                        continue
                    out.append((k.decode(), str(rec[0]), int(rec[1]), str(rec[2]) if len(rec) > 2 else "lease"))
                except Exception:
                    continue                                   # a row we cannot decode is not a device
        return out
    return _read(_do)


def devbind_set(key: str, address: str, epoch: int, mode: str = "lease"):
    """mode "lease" writes the historical two-element row (byte-identical to pre-gate rows — replay of old blocks and
    the state root depend on it); "perm" writes the three-element row."""
    def _do(txn):
        rec = [str(address), int(epoch)] + ([str(mode)] if mode != "lease" else [])
        txn.put(key.encode(), _pack(rec), db=_dbs()["devbind"])
    _write(_do)


def devbind_del(key: str):
    def _do(txn):
        txn.delete(key.encode(), db=_dbs()["devbind"])
    _write(_do)


# --- REFERRAL LINKS (protocol.py "REFERRALS"): "referral:<newcomer>" in the devbind DB -> msgpack [referrer, height].
# Written once, by the newcomer's FIRST attested registration (account_ops), never changed; deleted only by the
# rollback of that same block (the stored height names it). Consensus state like every devbind row. devbind_rows skips
# the prefix — a two-field record would otherwise read as a device binding of the referrer.
_REFERRAL_PREFIX = b"referral:"


def referral_get(newcomer: str):
    """(referrer, height) the newcomer named at its first registration, or None."""
    def _do(txn):
        raw = txn.get(_REFERRAL_PREFIX + str(newcomer).encode(), db=_dbs()["devbind"])
        if raw is None:
            return None
        rec = _unpack(raw)
        return str(rec[0]), int(rec[1])
    return _read(_do)


def referral_set(newcomer: str, referrer: str, height: int):
    def _do(txn):
        txn.put(_REFERRAL_PREFIX + str(newcomer).encode(), _pack([str(referrer), int(height)]), db=_dbs()["devbind"])
    _write(_do)


def referral_del(newcomer: str):
    def _do(txn):
        txn.delete(_REFERRAL_PREFIX + str(newcomer).encode(), db=_dbs()["devbind"])
    _write(_do)


def referrals_by(referrer: str) -> list:
    """[(newcomer, height)] that named `referrer`, sorted — a cursor walk of the link rows (read-only: /referrals)."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["devbind"]) as cur:
            if cur.set_range(_REFERRAL_PREFIX):
                for k, v in cur:
                    if not k.startswith(_REFERRAL_PREFIX):
                        break
                    rec = _unpack(v)
                    if str(rec[0]) == referrer:
                        out.append((k[len(_REFERRAL_PREFIX):].decode(), int(rec[1])))
        return sorted(out)
    return _read(_do)


def referral_links_since(height: int, limit: int = 1000) -> list:
    """[(newcomer, referrer, height)] of every link row written at or after `height`, by height then newcomer, at most
    `limit` — ONE cursor walk (read-only: GET /referral_links, which the invite-and-earn payer polls)."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["devbind"]) as cur:
            if cur.set_range(_REFERRAL_PREFIX):
                for k, v in cur:
                    if not k.startswith(_REFERRAL_PREFIX):
                        break
                    rec = _unpack(v)
                    if int(rec[1]) >= int(height):
                        out.append((k[len(_REFERRAL_PREFIX):].decode(), str(rec[0]), int(rec[1])))
        return sorted(out, key=lambda r: (r[2], r[0]))[:limit]
    return _read(_do)


def referral_children() -> dict:
    """{referrer: [newcomer, ...] sorted} over every link row — ONE cursor walk, for /referrals' downline (read-only)."""
    def _do(txn):
        out = {}
        with txn.cursor(db=_dbs()["devbind"]) as cur:
            if cur.set_range(_REFERRAL_PREFIX):
                for k, v in cur:
                    if not k.startswith(_REFERRAL_PREFIX):
                        break
                    out.setdefault(str(_unpack(v)[0]), []).append(k[len(_REFERRAL_PREFIX):].decode())
        return {r: sorted(c) for r, c in out.items()}
    return _read(_do)


# EVICTION ROWS (DEVICE_REBIND_INSTANT_HEIGHT) live in the devbind DB under "evict:<address>" — a msgpack list of
# [evict_epoch, voided_recert_epoch] pairs, ascending. Consensus state (in the root, snapshot-carried) like every other
# devbind row; no new DB, so the root of every pre-gate state is untouched. present(addr, E) requires a recert NEWER
# than max(voided_recert_epoch over evictions with evict_epoch <= E): the identity a device left is out of the open
# registry and out of the epoch weights from the block of the move, and back the moment it registers again.

def devevict_get(address: str) -> list:
    def _do(txn):
        raw = txn.get(("evict:" + address).encode(), db=_dbs()["devbind"])
        return [(int(a), int(b)) for a, b in _unpack(raw)] if raw is not None else []
    return _read(_do)


def devevict_set(address: str, pairs):
    def _do(txn):
        k = ("evict:" + address).encode()
        if pairs:
            txn.put(k, _pack([[int(a), int(b)] for a, b in pairs]), db=_dbs()["devbind"])
        else:
            txn.delete(k, db=_dbs()["devbind"])
    _write(_do)


def devevict_voided(address: str, upto_epoch: int) -> int:
    """The newest recert epoch voided by an eviction at or before `upto_epoch` (-1 if never evicted) — the presence
    floor: only a recert strictly newer than this counts. Deterministic for any past epoch."""
    v = -1
    for ev, voided in devevict_get(address):
        if ev <= upto_epoch and voided > v:
            v = voided
    return v


def devbind_revert_put(epoch: int, address: str, key: str, prev, prev_devkey=None, perm: bool = False, evicted=None, prev_evict=None):
    """Journal what a register's binding OVERWROTE: prev = (address, epoch[, mode]) or None, plus the sender's previous
    `devkey` account field (permanent bindings only). Always written on apply so pop can distinguish 'no prior binding'
    (delete on revert) from 'no record' (pre-gate register). A leased binding writes the historical three-element record
    (node-local, but keep the old shape anyway); a permanent one the five-element record."""
    def _do(txn):
        pa, pe = (prev[0], int(prev[1])) if prev else (None, -1)
        pm = (prev[2] if prev and len(prev) > 2 else "lease")
        if evicted is not None:
            # instant-move record (8 fields): explicit perm flag + the evicted address and its previous eviction list
            rec = [str(key), pa, pe, str(pm), prev_devkey, bool(perm), str(evicted), [[int(a), int(b)] for a, b in (prev_evict or [])]]
        else:
            rec = [str(key), pa, pe] + ([str(pm), prev_devkey] if perm else [])
        txn.put(be8(int(epoch)) + address.encode(), _pack(rec), db=_dbs()["devbind_revert"])
    _write(_do)


def devbind_revert_pop(epoch: int, address: str):
    """Read + DELETE the binding journal for (epoch, address): (key, prev_address|None, prev_epoch, prev_mode,
    prev_devkey|None, perm, evicted_address|None, prev_eviction_list|None) or None. Legacy records fill the tail."""
    def _do(txn):
        k = be8(int(epoch)) + address.encode()
        raw = txn.get(k, db=_dbs()["devbind_revert"])
        if raw is None:
            return None
        txn.delete(k, db=_dbs()["devbind_revert"])
        rec = _unpack(raw)
        key, pa, pe = rec[0], rec[1], rec[2]
        if len(rec) >= 8:                      # instant-move record: explicit flags + eviction
            pm, pdk, perm = str(rec[3]), (str(rec[4]) if rec[4] is not None else None), bool(rec[5])
            evicted, prev_evict = str(rec[6]), [(int(a), int(b)) for a, b in (rec[7] or [])]
        else:
            perm = len(rec) > 3
            pm = str(rec[3]) if perm else "lease"
            pdk = (str(rec[4]) if perm and rec[4] is not None else None)
            evicted, prev_evict = None, None
        return str(key), (str(pa) if pa is not None else None), int(pe), pm, pdk, perm, evicted, prev_evict
    return _write(_do)



# --- VENDOR-ENDORSED TPM ENROLMENT (gen 25's DEVICE_ATTEST_EK_HEIGHT; ops/tpm_enrol) ------------------------
# Rows live in the devbind DB under "tpm:<enrol id>", the same trick the eviction rows use: consensus state, in
# the state root and carried by snapshots like every other devbind row, with NO NEW SUB-DB — so the root of
# every state written before the gate fires is untouched, and a node that syncs across the gate needs no
# schema migration.
#
# THE RECORD IS PACKED POSITIONALLY, NEVER AS A DICT. msgpack preserves insertion order, so two nodes that
# happen to build the same record with their keys in a different order write different bytes for identical
# state — a root split that would only surface once a real enrolment landed. The field order below IS the
# wire format: append to it, never reorder it.
_TPM_ENROL_FIELDS = ("state", "ek", "ekpub", "name", "pub", "owner", "h", "challengers", "blobs",
                     "commit", "hc", "reveals", "hp")
# A v2 RECORD (protocol.py "TPM CHALLENGER POOL v2", ops/tpm_enrol.is_v2) APPENDS three fields: the pool it is drawn from
# ("pool": sorted [address, weight] pairs), its k, and the misses it carried from the expired record it superseded
# ("missed": sorted [expiry, address] pairs). APPENDED, so every record written before the gate keeps its 13-field
# bytes — and the state root of every block before it — exactly. INVARIANT: a row is 13 fields (legacy) or 16 (v2),
# chosen by whether the record carries "k"; never write a legacy record in the long form or a v2 record in the short.
_TPM_ENROL_FIELDS_V2 = _TPM_ENROL_FIELDS + ("pool", "k", "missed")


def _tpm_enrol_row(rec: dict) -> list:
    """The positional row for an enrolment record — the legacy 13 fields, or the v2 16 when it carries "k"."""
    fields = _TPM_ENROL_FIELDS_V2 if "k" in rec else _TPM_ENROL_FIELDS
    return [rec[k] for k in fields]


def _tpm_enrol_from_row(row) -> dict:
    fields = _TPM_ENROL_FIELDS_V2 if len(row) == len(_TPM_ENROL_FIELDS_V2) else _TPM_ENROL_FIELDS
    return {k: row[i] for i, k in enumerate(fields)}


def _tpm_enrol_key(enrol_id: str) -> bytes:
    return ("tpm:" + str(enrol_id)).encode()


def _is_enrol_record(rec) -> bool:
    """Distinguish an enrolment row from a WebAuthn device binding that shares its prefix.

    THE PREFIX COLLIDES AND CANNOT BE CHANGED. device_attest.device_binding_key returns
    "tpm:" + sha256(AIK certificate) for the Windows Hello class, and those rows have lived in this DB
    since long before enrolments existed. Enrolment rows were then added at "tpm:" + enrol id, so a scan
    of the prefix returns both — and unpacking a 2-element binding into 13 fields raised IndexError
    inside the challenger duty on every node, every block, silently, for as long as any enrolment
    existed. The first real enrolment on this chain sat unanswered because of it.

    Renaming the prefix would be the obvious fix and is the WRONG one: these rows are in the state root,
    so a node replaying the chain would write them under a different key than the nodes that applied
    those blocks live, and the two would disagree on the root. Telling them apart by SHAPE changes no
    stored byte. A binding is 2 or 3 elements; an enrolment is exactly as many as _TPM_ENROL_FIELDS, or as
    _TPM_ENROL_FIELDS_V2 for a v2 record (every record apply writes from gen 29's block 1)."""
    return isinstance(rec, (list, tuple)) and len(rec) in (len(_TPM_ENROL_FIELDS), len(_TPM_ENROL_FIELDS_V2))


def tpm_enrol_get(enrol_id: str):
    """The enrolment record for `enrol_id`, or None. Shape: ops/tpm_enrol.new_record."""
    def _do(txn):
        raw = txn.get(_tpm_enrol_key(enrol_id), db=_dbs()["devbind"])
        if raw is None:
            return None
        rec = _unpack(raw)
        if not _is_enrol_record(rec):
            return None                      # a device binding that happens to share the prefix
        return _tpm_enrol_from_row(rec)
    return _read(_do)


# THE EXPIRY INDEX (TPM_EXPIRY_INDEX_HEIGHT, 2026-12-19 review F2). transaction_ops._tpm_excluded used to unpack EVERY
# enrolment row ever written, at every tpm_enrol validation and apply; rows are never collected and an enrolment is
# free for anyone holding a copied (public) endorsement chain, so its cost grew without bound at the attacker's pace.
# A record matters to the exclusion only while its REACH — the later of its expiry and the newest miss it carries — is
# inside the last TPM_MISS_EXCLUDE_BLOCKS, so a record written at or after the gate also keeps a row
# "tpmx:<reach, 12 digits>:<enrol id>" and the scan walks only the reach window. A PURE FUNCTION OF THE RECORD ROW:
# set and del move it together with the row, so a rollback (which restores the journaled row through these two
# functions) restores the index exactly, and a snapshot carries it like every devbind row. It is in the L1 root,
# which is why it is gated on the record's own height and never written for an older record.
# INVARIANT: every write of an enrolment row goes through tpm_enrol_set / tpm_enrol_del.
_TPM_INDEX_PREFIX = b"tpmx:"


def tpm_index_reach(rec: dict) -> int:
    """The last height at which `rec` can still exclude a challenger: its expiry, or a carried miss if later."""
    from ops.tpm_enrol import expiry
    reach = int(expiry(rec))
    for e, _a in (rec.get("missed") or []):
        reach = max(reach, int(e))
    return reach


def _tpm_index_key(enrol_id: str, rec: dict):
    """The record's index row, or None for a record written below the gate (those were never indexed)."""
    from protocol import TPM_EXPIRY_INDEX_HEIGHT
    if int(rec["h"]) < TPM_EXPIRY_INDEX_HEIGHT:
        return None
    return _TPM_INDEX_PREFIX + b"%012d:" % tpm_index_reach(rec) + str(enrol_id).encode()


def _tpm_unindex(txn, enrol_id: str):
    raw = txn.get(_tpm_enrol_key(enrol_id), db=_dbs()["devbind"])
    if raw is None:
        return
    row = _unpack(raw)
    if not _is_enrol_record(row):
        return                               # a device binding sharing the prefix: never indexed
    k = _tpm_index_key(enrol_id, _tpm_enrol_from_row(row))
    if k is not None:
        txn.delete(k, db=_dbs()["devbind"])


def tpm_enrol_set(enrol_id: str, rec: dict):
    def _do(txn):
        _tpm_unindex(txn, enrol_id)          # the row being replaced may sit at another reach
        txn.put(_tpm_enrol_key(enrol_id), _pack(_tpm_enrol_row(rec)), db=_dbs()["devbind"])
        k = _tpm_index_key(enrol_id, rec)
        if k is not None:
            txn.put(k, _pack(0), db=_dbs()["devbind"])
    _write(_do)


def tpm_enrol_del(enrol_id: str):
    def _do(txn):
        _tpm_unindex(txn, enrol_id)
        txn.delete(_tpm_enrol_key(enrol_id), db=_dbs()["devbind"])
    _write(_do)


def tpm_enrols_reaching(floor: int):
    """(id, record) for every INDEXED enrolment whose reach is above `floor`, in index order. Records written below
    TPM_EXPIRY_INDEX_HEIGHT are not here: the caller (_tpm_excluded) uses this only once none of them can reach."""
    def _do(txn):
        out = []
        db = _dbs()["devbind"]
        with txn.cursor(db=db) as cur:
            if cur.set_range(_TPM_INDEX_PREFIX + b"%012d:" % (max(int(floor), -1) + 1)):
                for k, _v in cur:
                    if not k.startswith(_TPM_INDEX_PREFIX):
                        break
                    eid = k[len(_TPM_INDEX_PREFIX) + 13:].decode()
                    raw = txn.get(_tpm_enrol_key(eid), db=db)
                    if raw is None:
                        continue
                    row = _unpack(raw)
                    if _is_enrol_record(row):
                        out.append((eid, _tpm_enrol_from_row(row)))
        return out
    return _read(_do)


def tpm_enrol_open_for_ek(ek_identity: str):
    """The id of the enrolment currently OPEN for this chip, or None.

    ONE AT A TIME, PER CHIP. This is what lets tpm_enrol into the empty-account bypass without opening a
    spam hole: an endorsement certificate is public, so anyone can copy one, but they cannot use it to
    open a second enrolment while the first is alive. An attacker's ceiling becomes the number of genuine
    vendor-signed certificates they hold, once per expiry window, rather than unbounded.

    A marker row rather than a scan: the scan is bounded and would silently stop bounding once there were
    more live enrolments than its limit."""
    def _do(txn):
        raw = txn.get(("tpmek:" + str(ek_identity)).encode(), db=_dbs()["devbind"])
        return _unpack(raw) if raw is not None else None
    return _read(_do)


def tpm_enrol_open_set(ek_identity: str, enrol_id):
    # INVARIANT: every apply-side call is preceded by tpm_enrol_open_revert_put for the same (height, chip), and
    # every revert-side call restores the JOURNALED value, never a re-derived one. This row is in devbind, so in the
    # L1 root; the revert used to delete it outright, which is only the prior value for a chip's FIRST enrolment
    # (audit 2026-09-25, HIGH: a rolled-back second enrolment left the chip with no marker — a state-root split).
    def _do(txn):
        k = ("tpmek:" + str(ek_identity)).encode()
        if enrol_id:
            txn.put(k, _pack(str(enrol_id)), db=_dbs()["devbind"])
        else:
            txn.delete(k, db=_dbs()["devbind"])
    _write(_do)


def _tpm_enrol_open_revert_key(height: int, ek_identity: str) -> bytes:
    return be8(int(height)) + ("tpmek:" + str(ek_identity)).encode()


def tpm_enrol_open_revert_put(height: int, ek_identity: str, prev_enrol_id):
    """Journal the chip's open-enrolment marker as it stood BEFORE a tpm_enrol overwrote it: the enrolment id it
    named, or None when there was no marker. Always written, so pop can tell "there was no marker" (delete on
    revert) from "no journal" (a block applied before this journal existed).

    THE REVERT USED TO DELETE THE MARKER instead of restoring it (audit 2026-09-25, HIGH). That is the prior value
    only for a chip's first enrolment: once an earlier attempt had expired, a rolled-back second enrolment left the
    chip with NO marker where every node that never applied the block still named the first — and a re-open of an
    expired record under the same id left the marker on that id instead of the one it replaced. The marker is in
    devbind, so in the L1 root: either one is a state-root split from an ordinary one-block reorg.

    Node-local (devbind_revert is in _LOCAL_DBS): rollback bookkeeping, never in the root or a snapshot, so adding
    it changes no forward state. FIRST WRITE WINS within a block, exactly like tpm_enrol_revert_put — two
    enrolments of one chip can land in one block (each validates against the parent), and the journal must hold
    the marker as it stood before the BLOCK, not the one the first enrolment of the block wrote."""
    def _do(txn):
        k = _tpm_enrol_open_revert_key(height, ek_identity)
        if txn.get(k, db=_dbs()["devbind_revert"]) is not None:
            return
        txn.put(k, _pack(str(prev_enrol_id) if prev_enrol_id else None), db=_dbs()["devbind_revert"])
    _write(_do)


def tpm_enrol_open_revert_pop(height: int, ek_identity: str):
    """Read + DELETE the marker journal for (height, chip): (found, previous enrolment id or None)."""
    def _do(txn):
        k = _tpm_enrol_open_revert_key(height, ek_identity)
        raw = txn.get(k, db=_dbs()["devbind_revert"])
        if raw is None:
            return False, None
        txn.delete(k, db=_dbs()["devbind_revert"])
        return True, _unpack(raw)
    return _write(_do)


def tpm_enrol_revert_put(height: int, enrol_id: str, prev):
    """Journal what an enrolment message OVERWROTE: the whole previous record, or None when the message
    CREATED the row. Always written on apply, so pop can tell "there was no row" (delete on revert) from
    "no journal" (a block from before the gate) — the distinction devbind_revert_put learned the hard way."""
    # FIRST WRITE WINS within a block: the journal holds the record as it stood BEFORE the block. Two challengers
    # answering in the same block is the ordinary case; the second put used to overwrite the first, so a rollback
    # restored the mid-block record, left the first blob behind, and re-applying the block then raised "this
    # challenger already challenged this enrolment" — the node could not re-take its own block (review 2026-09-25).
    def _do(txn):
        k = be8(int(height)) + _tpm_enrol_key(enrol_id)
        if txn.get(k, db=_dbs()["devbind_revert"]) is not None:
            return
        rec = _tpm_enrol_row(prev) if prev else None   # the v2 fields too: a revert restores the record exactly
        txn.put(k, _pack(rec), db=_dbs()["devbind_revert"])
    _write(_do)


def tpm_enrol_revert_pop(height: int, enrol_id: str):
    """Read + DELETE the journal for (height, enrol_id): (found, previous record or None)."""
    def _do(txn):
        k = be8(int(height)) + _tpm_enrol_key(enrol_id)
        raw = txn.get(k, db=_dbs()["devbind_revert"])
        if raw is None:
            return False, None
        txn.delete(k, db=_dbs()["devbind_revert"])
        rec = _unpack(raw)
        return True, (_tpm_enrol_from_row(rec) if rec is not None else None)
    return _write(_do)


def tpm_enrols_live(limit=64, tip: int = None):
    """(id, record) for every enrolment still in progress — the challenger loop's work list. A PROVEN
    record is skipped: it needs nothing from anyone, and the loop must not keep re-reading it forever.
    Bounded, because this runs once per block on every node.

    With `tip`, an EXPIRED incomplete record (tip >= h + enrol_window(h), the same edge /tpm_enrol_status calls
    expired) is skipped too. Incomplete rows are never collected (nothing deletes them), so they
    accumulate for the life of the chain; counted against `limit` in key order, 64 dead rows sorting before a
    fresh enrolment id hid it from every challenger, and the enrolment expired unanswered. The skip happens
    BEFORE the limit, so the limit bounds live work only. A node-local read: nothing consensus calls this.

    `limit=None` is UNBOUNDED, and the challenger loop and /tpm_duty pass it (2026-12-19 review): a cap counted in key
    order hid every live enrolment past the 64th from every challenger, and ids are hashes an enroller can grind to sort
    first, so 64 open records made the rest expire unanswered — charging every drawn challenger a miss and excluding
    it from the pool for a day. Live rows are bounded by the window and by one open record per chip.
    INVARIANT: a caller that acts on the list (a duty) never passes a numeric limit."""
    from ops.tpm_enrol import enrol_window    # local: tpm_enrol is a leaf, but keep kv_ops' import graph flat

    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["devbind"]) as cur:
            if cur.set_range(b"tpm:"):
                for k, v in cur:
                    if not k.startswith(b"tpm:") or (limit is not None and len(out) >= limit):
                        break
                    rec = _unpack(v)
                    if not _is_enrol_record(rec):
                        continue             # a device binding sharing the "tpm:" prefix
                    if rec[0] == "proven":
                        continue
                    h = int(rec[6])          # rec[6] is "h" — keep in step with _TPM_ENROL_FIELDS
                    if tip is not None and int(tip) >= h + enrol_window(h):
                        continue             # expired: nobody can answer it any more (see docstring)
                    out.append((k[4:].decode(), _tpm_enrol_from_row(rec)))
        return out
    return _read(_do)


def tpm_enrols_all():
    """(id, record) for EVERY enrolment row, in key order, unbounded — the v2 pool's exclusion scan
    (transaction_ops._tpm_excluded) must see every record whose expiry falls in its window, and a bound would make
    the answer depend on how many dead rows sort before the one that matters (the tpm_enrols_live lesson). A
    consensus read: inside a block's write txn it sees the block's own writes, like every other kv read."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["devbind"]) as cur:
            if cur.set_range(b"tpm:"):
                for k, v in cur:
                    if not k.startswith(b"tpm:"):
                        break
                    rec = _unpack(v)
                    if not _is_enrol_record(rec):
                        continue             # a device binding sharing the "tpm:" prefix
                    out.append((k[4:].decode(), _tpm_enrol_from_row(rec)))
        return out
    return _read(_do)


def msgkey_revert_put(txid: str, prev_value):
    """MSGKEY (revert record): store the EXACT inverse of a msgkey update — the sender's PREVIOUS kem_pub
    (hex str) or None if it had none — keyed by txid, plain KV. Rollback reads this to restore kem_pub
    byte-identically. A record is ALWAYS written on apply (even when prev is None) so pop can distinguish
    'no prior key' (delete on revert) from 'no record' (legacy / double-revert guard)."""
    def _do(txn):
        txn.put(txid.encode(), _pack([prev_value]), db=_dbs()["msgkey_revert"])
    _write(_do)


def msgkey_revert_pop(txid: str):
    """Read + DELETE the msgkey revert record for txid. Returns (True, prev_value) where prev_value is the
    previous kem_pub hex str or None; returns (False, None) if no record exists. Runs in the active txn."""
    def _do(txn):
        key = txid.encode()
        raw = txn.get(key, db=_dbs()["msgkey_revert"])
        if raw is None:
            return (False, None)
        txn.delete(key, db=_dbs()["msgkey_revert"])
        (prev,) = _unpack(raw)
        return (True, prev)
    return _write(_do)


def pubkey_revert_put(txid: str):
    """PUBKEY-ONCE (revert record): mark that applying tx `txid` is what ESTABLISHED its sender's
    stored public_key. Written ONLY when index_transactions actually set the field (idempotent
    apply skips senders whose key is already stored, and then no record is written). Rollback
    deletes the sender's public_key ONLY when this record exists — the old heuristic asked
    tx_of_account for an earlier tx, which on a snapshot-bootstrapped or pruned node reads pruned
    history, returns empty for a long-established sender, and CULLED the key (two accounts lost
    their pubkey in the 2026-07-30 h15076 wedge — an accounts-root state divergence)."""
    def _do(txn):
        txn.put(txid.encode(), b"1", db=_dbs()["pubkey_revert"])
    _write(_do)


def pubkey_revert_pop(txid: str) -> bool:
    """Read + DELETE the pubkey-establishment record for txid; True iff this tx set the sender's
    public_key on apply (so its revert must delete it). Runs in the active txn."""
    def _do(txn):
        key = txid.encode()
        raw = txn.get(key, db=_dbs()["pubkey_revert"])
        if raw is None:
            return False
        txn.delete(key, db=_dbs()["pubkey_revert"])
        return True
    return _write(_do)


# --- maintenance helpers (prune) ------------------------------------------------------------------



def drop_tx_index():
    """Empty all three tx sub-DBs (reindex rebuild)."""
    def _do(txn):
        for name in ("tx", "tx_by_sender", "tx_by_recipient"):
            txn.drop(_dbs()[name], delete=False)
    _write(_do)


def iter_db_pairs(name):
    """Yield every (key_bytes, value_bytes) of sub-DB `name` in LMDB sorted order (DUPSORT yields each dup).
    Used to build a complete, canonical state snapshot."""
    env = get_env()
    db = _dbs()[name]
    with env.begin() as txn:
        with txn.cursor(db=db) as cur:
            for k, v in cur:
                yield bytes(k), bytes(v)


def all_db_pairs(names):
    """Yield (db_name, key_bytes, value_bytes) across every sub-DB in `names` within ONE read txn — a single
    MVCC snapshot. read_state() must use this rather than a per-sub-DB iter_db_pairs: a fresh txn per sub-DB
    lets a block commit land BETWEEN two sub-DBs, tearing the state (e.g. accounts@N + totals@N+1) so the
    merkle root corresponds to no committed height — which surfaced as spurious /state_health root mismatches
    when l1_state_root() runs on an HTTP worker thread while the core loop commits. LMDB read txns are
    snapshot-isolated, so one begin() sees a consistent view for the whole walk."""
    env = get_env()
    with env.begin() as txn:
        for name in names:
            with txn.cursor(db=_dbs()[name]) as cur:
                for k, v in cur:
                    yield name, bytes(k), bytes(v)


def restore_snapshot_state(triples, txn=None):
    """Wipe every SNAPSHOT_DBS sub-DB and repopulate from (db_name, key_bytes, value_bytes) triples — the
    snapshot-import primitive. DUPSORT dbs get dupdata puts. Runs inside the caller's write txn (atomic)."""
    dup = set(_DUP_DBS)
    def _do(t):
        for name in SNAPSHOT_DBS:
            t.drop(_dbs()[name], delete=False)     # empty, keep the handle
        for name, key, value in triples:
            t.put(key, value, db=_dbs()[name], dupdata=(name in dup))
    if txn is not None:
        _do(txn)
    else:
        _write(_do)


def wipe_non_carried_dbs(txn=None):
    """Empty every sub-DB a snapshot does NOT carry (history + node-local): on a chain-identity change
    (re-anchor) these are records about the ABANDONED chain — tx-history rows that trip the at-most-once
    replay gate, block locators pointing at retired segments, GC revert records for heights that no
    longer exist. COMPUTED as all-DBs-minus-SNAPSHOT_DBS, so any sub-DB added in the future is wiped by
    default on identity change unless it is explicitly promoted into the snapshot carry-set."""
    # CHAIN-INDEPENDENT SAFETY STATE SURVIVES. attest_memo records which checkpoint hash THIS node has
    # already signed per epoch — it is a slashing interlock about our own signing history, not a record of
    # the abandoned chain, and the attestations it guards were GOSSIPED and are still out there. Wiping it
    # on a re-anchor is precisely the guard's motivating scenario: we attested epoch X with H1 on the old
    # fork, re-anchor, find attestation_exists(X) False and no memo, and sign a SECOND attestation for X
    # with H2 — a valid same-generation equivocation proof against ourselves (the CHAIN_ID bind only stops
    # CROSS-generation pairs). So it is excluded from the wipe.
    # BLOCK BODIES ARE NOT "ABOUT THE ABANDONED CHAIN" — most of them are the canonical chain, common to
    # both sides of the fork, and this node was serving them a minute ago. Dropping block_loc wholesale is
    # what turned every wedge recovery into an archive truncation (2026-08-17: 0->49735, then ->56735).
    # The locators are now retained here and RECONCILED against the adopted chain by
    # ops/canonical_restore + core_loop: canonical bodies stay referenced, fork bodies are unreferenced.
    names = sorted(set(_PLAIN_DBS + _DUP_DBS) - set(SNAPSHOT_DBS) - {"attest_memo", "block_loc"})
    def _do(t):
        for name in names:
            t.drop(_dbs()[name], delete=False)     # empty, keep the handle
    if txn is not None:
        _do(txn)
    else:
        _write(_do)


# --- canonical-chain restore across a re-anchor (ops/canonical_restore.py) ------------------------

def block_by_num_items():
    """Every (height, hash) row of the number->hash index, ascending. Captured BEFORE import_snapshot so
    the deep rows the windowed payload drops can be re-put afterwards (they are outside the snapshot
    identity, so restoring them is unobservable to consensus)."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["block_by_num"]) as cur:
            for k, v in cur:
                out.append((un_be8(k), v.decode()))
        return out
    return _read(_do)


def block_index_put_many(pairs):
    """INSERT-OR-IGNORE many number<->hash rows in ONE write txn (block_index_put per row would open
    tens of thousands of txns for an archive's deep index)."""
    def _do(txn):
        nd, hd = _dbs()["block_by_num"], _dbs()["block_by_hash"]
        n = 0
        for h, bh in pairs:
            bn, bhb = be8(int(h)), bh.encode()
            if txn.get(bn, db=nd) is None:
                txn.put(bn, bhb, db=nd); n += 1
            if txn.get(bhb, db=hd) is None:
                txn.put(bhb, bn, db=hd)
        return n
    return _write(_do)


def block_loc_hashes():
    """Every block hash that currently has a body locator (the \\x00-prefixed per-segment counters are
    skipped). Used to find the fork bodies to unreference after a re-anchor."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["block_loc"]) as cur:
            for k, _v in cur:
                if not k.startswith(b"\x00"):
                    out.append(k.decode())
        return out
    return _read(_do)


# --- idle-account GC support (ops/gc_ops.py — CONSENSUS sweeps, NODE-LOCAL revert records) ---------

def account_raw_get(address: str):
    """The FULL normalized account doc including schemaless extras (public_key, kem_pub, ...), or
    None if absent — the GC eligibility check must see extras, which get_account also passes through
    but this makes the None-vs-empty distinction explicit."""
    def _do(txn):
        raw = txn.get(address.encode(), db=_dbs()["accounts"])
        return _normalize(_unpack(raw)) if raw is not None else None
    return _read(_do)


def account_raw_put(address: str, body: dict):
    """Restore a GC'd account doc byte-identically (gc revert path)."""
    def _do(txn):
        txn.put(address.encode(), _pack(_normalize(body)), db=_dbs()["accounts"])
    _write(_do)


def account_del(address: str) -> bool:
    """Delete an account doc (idle-GC apply path; joins the block's write txn). True if it existed."""
    def _do(txn):
        return txn.delete(address.encode(), db=_dbs()["accounts"])
    return _write(_do)


def recert_bucket_addresses(epoch: int) -> list:
    """All addresses with a recert recorded AT `epoch`, in LMDB dup order (sorted -> deterministic
    on every node). The idle-GC candidate enumerator: an idle address's LATEST recert sits in some
    old bucket, so scanning each bucket exactly once (watermarked) visits every candidate."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["recert_by_epoch"]) as cur:
            if cur.set_key(be8(int(epoch))):
                for v in cur.iternext_dup(keys=False, values=True):
                    out.append(v.decode())
        return out
    return _read(_do)


def recert_bucket_del(epoch: int) -> list:
    """Delete the WHOLE recert bucket at `epoch` from BOTH indexes (row-retention sweep). Returns
    the deleted (address, epoch) pairs for the gc revert record."""
    def _do(txn):
        pairs = []
        with txn.cursor(db=_dbs()["recert_by_epoch"]) as cur:
            if cur.set_key(be8(int(epoch))):
                for v in cur.iternext_dup(keys=False, values=True):
                    pairs.append(v.decode())
        for addr in pairs:
            txn.delete(addr.encode(), be8(int(epoch)), db=_dbs()["recerts"])
            txn.delete(be8(int(epoch)), addr.encode(), db=_dbs()["recert_by_epoch"])
        return [(addr, int(epoch)) for addr in pairs]
    return _write(_do)


def gc_revert_put(height: int, record: dict):
    """Persist the idle-GC revert record for the boundary block at `height` (NODE-LOCAL; commits
    inside the block's write txn, so it exists exactly iff the sweep's mutations committed)."""
    def _do(txn):
        txn.put(be8(int(height)), _pack(record), db=_dbs()["gc_revert"])
    _write(_do)


def gc_revert_pop(height: int):
    """Fetch + delete the revert record for `height` (rollback path), or None if the sweep at that
    height was a complete no-op (then the revert is too)."""
    def _do(txn):
        key = be8(int(height))
        raw = txn.get(key, db=_dbs()["gc_revert"])
        if raw is None:
            return None
        txn.delete(key, db=_dbs()["gc_revert"])
        return _unpack(raw)
    return _write(_do)


def gc_revert_prune(below_height: int) -> int:
    """Drop revert records below the finalized height — rollback can never reach them (NODE-LOCAL,
    so this needs no cross-node determinism). Returns rows dropped."""
    def _do(txn):
        n = 0
        with txn.cursor(db=_dbs()["gc_revert"]) as cur:
            if cur.first():
                while un_be8(cur.key()) < below_height:
                    if not cur.delete():
                        break
                    n += 1
                    if not cur.first():
                        break
        return n
    return _write(_do)


# --- ACCOUNT AUTHENTICATION (doc/key-rotation.md): history of every auth config an address held (DUPSORT,
# CONSENSUS STATE — in the root) + the txid-keyed revert journal (node-local). ---
def auth_history_put(address: str, from_height: int, version: int, keys: list):
    """Append 'from `from_height`, config `version` authorized `address` with `keys`' (`keys` = blake2b digests
    of the authenticators — a DUPSORT value is capped at 511 bytes). Values sort by the big-endian height
    prefix, so the newest entry is last and a range read by height is a scan."""
    def _do(txn):
        txn.put(address.encode(), be8(int(from_height)) + _pack([int(version), list(keys)]),
                db=_dbs()["auth_history"], dupdata=True)
    _write(_do)


def auth_history_del(address: str, from_height: int, version: int, keys: list):
    """Revert auth_history_put exactly (rollback): delete the precise dup."""
    def _do(txn):
        txn.delete(address.encode(), be8(int(from_height)) + _pack([int(version), list(keys)]),
                   db=_dbs()["auth_history"])
    _write(_do)


def auth_history(address: str) -> list:
    """[(from_height, version, key_digests), ...] ascending by from_height."""
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["auth_history"]) as cur:
            if cur.set_key(address.encode()):
                for v in cur.iternext_dup(keys=False, values=True):
                    ver, keys = _unpack(v[8:])
                    out.append((un_be8(v[:8]), int(ver), list(keys)))
        return out
    return _read(_do)


# --- HELD TRANSFERS (protocol.py "DELAYED, CANCELLABLE TRANSFERS"): "hold:<release, 12 digits>:<txid>" in the htlcs DB ->
# msgpack LIST [sender, recipient, amount], the recipient already alias-resolved at landing. Same DB as the HTLCs and invites,
# so no new sub-DB enters the state root and the snapshot carries it; htlc_all skips the prefix. The zero-padded height makes
# one block's releases one contiguous range (hold_due) and the whole table sort by release.
_HOLD_PREFIX = b"hold:"


def _hold_key(release: int, txid: str) -> bytes:
    return _HOLD_PREFIX + b"%012d:" % int(release) + str(txid).encode()


def hold_get(release: int, txid: str):
    """[sender, recipient, amount] of the transfer `txid` held until `release`, or None."""
    def _do(txn):
        raw = txn.get(_hold_key(release, txid), db=_dbs()["htlcs"])
        return None if raw is None else list(_unpack(raw))
    return _read(_do)


def hold_put(release: int, txid: str, sender: str, recipient: str, amount: int):
    def _do(txn):
        txn.put(_hold_key(release, txid), _pack([str(sender), str(recipient), int(amount)]), db=_dbs()["htlcs"])
    _write(_do)


def hold_del(release: int, txid: str):
    def _do(txn):
        txn.delete(_hold_key(release, txid), db=_dbs()["htlcs"])
    _write(_do)


def hold_rows(release: int = None) -> list:
    """[(release, txid, [sender, recipient, amount]), ...] in key order — the rows due at exactly `release`, or every
    held transfer when it is None (the /held listing, the reroll carry). Runs in the active txn when there is one."""
    pre = _HOLD_PREFIX + (b"%012d:" % int(release) if release is not None else b"")
    def _do(txn):
        out = []
        with txn.cursor(db=_dbs()["htlcs"]) as cur:
            if cur.set_range(pre):
                for k, v in cur:
                    if not k.startswith(pre):
                        break
                    h, txid = k[len(_HOLD_PREFIX):].decode().split(":", 1)
                    out.append((int(h), txid, list(_unpack(v))))
        return out
    return _read(_do)


def hold_release_journal(height: int, rows=None, pop=False):
    """The rows block `height` paid out (node-local, in the auth_revert DB under "hold@<height>"), so rollback restores
    exactly those rows — never re-derived. rows=None + pop=True reads and deletes; returns [] when there is none."""
    key = b"hold@%d" % int(height)
    def _do(txn):
        if not pop:
            txn.put(key, _pack([[int(h), t, list(r)] for h, t, r in rows]), db=_dbs()["auth_revert"])
            return None
        raw = txn.get(key, db=_dbs()["auth_revert"])
        if raw is None:
            return []
        txn.delete(key, db=_dbs()["auth_revert"])
        return [(int(h), t, list(r)) for h, t, r in _unpack(raw)]
    return _write(_do)


def auth_revert_put(txid: str, prev_auth, prev_pending, prev_freeze, hist_row):
    """The EXACT inverse of one `auth` tx: the account's prior (auth, auth_pending, auth_freeze) fields
    (None = absent) and the auth_history row it appended (None if none). Keyed by txid, node-local."""
    def _do(txn):
        txn.put(txid.encode(), _pack([prev_auth, prev_pending, prev_freeze, hist_row]), db=_dbs()["auth_revert"])
    _write(_do)


def auth_revert_pop(txid: str):
    """Read + DELETE the auth revert record. (True, prev_auth, prev_pending, prev_freeze, hist_row) or
    (False, None, None, None, None) when no record exists. Runs in the active txn."""
    def _do(txn):
        key = txid.encode()
        raw = txn.get(key, db=_dbs()["auth_revert"])
        if raw is None:
            return (False, None, None, None, None)
        txn.delete(key, db=_dbs()["auth_revert"])
        a, p, f, h = _unpack(raw)
        return (True, a, p, f, h)
    return _write(_do)


# --- TPM RETRY COUNT (ops/tpm_enrol retry spacing): "tpmretry:<ek identity>" in the devbind DB -> msgpack [n], the
# chip's client-failed enrolments, counted. Consensus state; devbind_rows skips the prefix.
def tpm_retry_get(ek_identity: str) -> int:
    def _do(txn):
        raw = txn.get(("tpmretry:" + str(ek_identity)).encode(), db=_dbs()["devbind"])
        return 0 if raw is None else int(_unpack(raw)[0])
    return _read(_do)


def tpm_retry_set(ek_identity: str, n: int):
    def _do(txn):
        k = ("tpmretry:" + str(ek_identity)).encode()
        if int(n) > 0:
            txn.put(k, _pack([int(n)]), db=_dbs()["devbind"])
        else:
            txn.delete(k, db=_dbs()["devbind"])
    _write(_do)


def tpm_retry_revert_put(height: int, ek_identity: str, prev: int, count_key=None):
    """Journal the retry count as it stood BEFORE the block (first write wins, node-local devbind_revert). `count_key`
    is the row it belongs to when that is not the chip's own (tpm_enrol.retry_key, per opener: "<ek>:<owner>").
    INVARIANT: revert restores this value into this row; it never re-derives the count or the row."""
    def _do(txn):
        k = be8(int(height)) + ("tpmretry:" + str(ek_identity)).encode()
        if txn.get(k, db=_dbs()["devbind_revert"]) is not None:
            return
        row = [int(prev)] if count_key is None or str(count_key) == str(ek_identity) else [int(prev), str(count_key)]
        txn.put(k, _pack(row), db=_dbs()["devbind_revert"])
    _write(_do)


def tpm_retry_revert_pop(height: int, ek_identity: str):
    """Read + DELETE the retry-count journal for (height, chip): (found, previous count, the row it belongs to)."""
    def _do(txn):
        k = be8(int(height)) + ("tpmretry:" + str(ek_identity)).encode()
        raw = txn.get(k, db=_dbs()["devbind_revert"])
        if raw is None:
            return False, 0, str(ek_identity)
        txn.delete(k, db=_dbs()["devbind_revert"])
        row = _unpack(raw)
        return True, int(row[0]), (str(row[1]) if len(row) > 1 else str(ek_identity))
    return _write(_do)
