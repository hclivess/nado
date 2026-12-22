"""
Bulk state-snapshot sync over P2P.

Instead of replaying every block from genesis (O(chain height), unbounded as the
network ages), a joining/behind node downloads a verified snapshot of account
state at a recent checkpoint height C and then replays only the short C..tip tail.

The snapshot is the FULL consensus state at height C — every kv_ops.SNAPSHOT_DBS sub-DB
(account docs incl. registered/fidelity, totals, meta replay-guards + finalized floor,
recerts/recert_by_epoch, bond_since, commits/reveals, attestations, unbonds, aliases,
htlcs, settlements, treasury). Carrying the WHOLE state (not just balances) is what lets
a snapshot-synced node derive the SAME producer set and validate the C+1..tip tail. It is
split into deterministic chunks so it can be fetched in parallel, and carries a `state_root`
(a blake2b Merkle root over the (db,key,value) entries) so *any* peer re-derives the
identical root from its own DB — which is what lets a joiner accept a snapshot only when a
quorum agrees on its hash (or, for a lone donor, only a trusted operator seed).

The block + tx HISTORY indexes are intentionally NOT part of the snapshot — they are
explorer/history only and are rebuilt by replaying the tail. Snapshots verify against the
chain by anchoring to the block hash at C and replaying the tail through normal validation.
"""
import bisect
import contextlib
import hashlib
import threading
import time
import os
import shutil

from ops import codec
from protocol import INDEX_RETENTION_NUM, INDEX_RETENTION_HASH, EPOCHW_ROOT_WINDOWED

from ops.data_ops import get_home
from ops import kv_ops

# how many state entries (db, key, value triples) go into one transferable chunk
CHUNK_ROWS = int(os.environ.get("NADO_SNAPSHOT_CHUNK_ROWS", "25000"))
# checkpoints are captured at heights that are multiples of this (a checkpoint is only ADVERTISED once
# finalized, so it is always reorg-safe — no separate finality margin needed). Smaller = joiners see a
# fresher checkpoint sooner (shorter tail replay) at the cost of more frequent captures.
CHECKPOINT_INTERVAL = int(os.environ.get("NADO_SNAPSHOT_INTERVAL", "1000"))
# Minimum RESPONDING peers before a snapshot vote can be trusted (agree_snapshot's default, and the number
# the health line warns below). Two independent donors is the floor at which a super-majority means anything
# — with one, "agreement" is just that donor's word. Single source of truth so the gate and the operator
# warning can never drift apart.
SNAPSHOT_MIN_PEERS = 2


def _blake2b(data: bytes) -> str:
    """32-byte blake2b hex digest — the ONE hash used for state roots and manifest hashes, so every node
    derives identical commitments"""
    return hashlib.blake2b(data, digest_size=32).hexdigest()


def _leaf(triple) -> bytes:
    """canonical, length-framed encoding of one state entry (db_name:str, key:bytes, value:bytes) so no
    db/key/value byte pattern can collide with another entry's field boundary."""
    name, key, value = triple
    return codec.pack([name, key, value])


# triple -> 32B leaf digest, shared across every merkle_root call (see the cache note there). Keys are
# the (db, key, value) tuples themselves: identical bytes hash identically regardless of which walk
# produced them, and a changed value is simply a different key — no invalidation protocol needed.
_leaf_cache = {}


def merkle_root(triples) -> str:
    """deterministic blake2b Merkle root over the FULL consensus state. `triples` MUST already be in
    canonical sorted order (caller sorts). Every honest node re-derives the identical root from its own DB.

    LEAF-DIGEST CACHE (2026-08-20): the per-block state-root walk was 31% of ALL process CPU (measured
    by py-spy at ~100k rows / ~3.5s a walk — the docstring on l1_state_root predicted exactly this
    scaling), yet between consecutive walks only ~a dozen rows actually change. Caching each triple's
    leaf digest is PURE memoization — blake2b(_leaf(t)) is a pure function of the triple, so the root
    stays bit-identical — and turns an unchanged row's pack+hash into a dict hit. Bounded by a clear()
    at 500k entries (stale entries from deleted/rewritten rows just age out with the flush)."""
    if len(_leaf_cache) > 500_000:
        _leaf_cache.clear()
    _lc = _leaf_cache
    leaves = []
    for t in triples:
        d = _lc.get(t)
        if d is None:
            d = hashlib.blake2b(_leaf(t), digest_size=32).digest()
            _lc[t] = d
        leaves.append(d)
    return _merkle_from_leaves(leaves)


def _merkle_from_leaves(leaves):
    """the tree fold over leaf digests (in canonical leaf order) — shared by merkle_root and the root walk"""
    if not leaves:
        return _blake2b(b"")
    while len(leaves) > 1:
        if len(leaves) % 2:
            leaves.append(leaves[-1])  # duplicate last for odd counts
        leaves = [hashlib.blake2b(leaves[i] + leaves[i + 1], digest_size=32).digest()
                  for i in range(0, len(leaves), 2)]
    return leaves[0].hex()


def read_state(home=None):
    """The FULL consensus state as a canonical sorted list of (db_name, key_bytes, value_bytes) triples —
    every kv_ops.SNAPSHOT_DBS sub-DB: account docs (incl. registered/fidelity), totals, the deterministic
    meta replay-guards + finalized floor, recerts/recert_by_epoch (open-lane lease), bond_since (bonded
    ramp), commits/reveals (RANDAO beacon), attestations (FFG), unbonds, aliases, htlcs, settlements,
    treasury. This is exactly what a snapshot-synced node needs to derive the SAME producer set and validate
    the C+1..tip tail. Block + tx HISTORY indexes are excluded (the tail replay rebuilds them)."""
    kv_ops.init_env(home)
    triples = []
    # ONE MVCC snapshot across ALL sub-DBs (all_db_pairs) — a per-sub-DB txn could tear the state if a block
    # commits mid-walk, yielding a root for no committed height. CANONICALIZE empty accounts: skip any
    # all-default (absent-equivalent) account row — a zero doc reads identically to a missing one, so dropping
    # it makes the state_root INVARIANT to read-created-account residue (an betanet-7 h76000 seed-split cause).
    for name, k, v in kv_ops.all_db_pairs(kv_ops.SNAPSHOT_DBS):
        if name == "accounts" and kv_ops.account_value_is_default(v):
            continue
        triples.append((name, k, v))
    triples.sort(key=lambda t: (t[0], t[1], t[2]))
    return triples


# State carried in the snapshot for TRANSFER (a joiner's deep hash-lookbacks, block-body recovery, and
# operational metadata) but DELIBERATELY EXCLUDED from the consensus STATE ROOT, because it is NODE-LOCAL /
# PATH-DEPENDENT rather than a pure function of the canonical block sequence. The state root is committed
# into every block hash, so ANY input that two honest nodes applying the same blocks can legitimately differ
# on will fork the root and trip the fatal state-root gate. Two distinct sources of such divergence:
#
#   (1) ROOT_EXCLUDED_DBS — whole sub-DBs. block_by_num/block_by_hash are written on block ARRIVAL
#       (save_block), so their contents depend on a node's height, history-retention/pruning, and
#       orphan/fork bodies accumulated across reorgs. Including them made the root diverge between nodes
#       that agree on every block — the betanet-8 fresh-sync wedge (a catching-up node computed a different
#       as-of-parent root than the producer, tripping the gate at ~h62).
#         treasury_proposals — a WRITE-ONLY display index (the /treasury tab), NOT read by any consensus
#           path (treasury_execute takes its spend from the tx's own `data`, and quorum from treasury_votes).
#           treasury_proposal_put is first-writer-wins with NO _del, and the treasury_vote revert removes
#           only the vote — so a reorg that orphans a proposal's first vote leaves a GHOST proposal row on
#           the node that applied-then-reverted, which a forward-only/fresh-sync node lacks. That is the
#           exact execsum/divinflow rollback-asymmetry fork class; excluding it from the root (still carried
#           in the snapshot for display) makes the ghost harmless. If it is ever promoted to a consensus
#           read, it MUST first be made revert-symmetric (proposal_del + refcount) before re-inclusion.
#
#   (2) ROOT_EXCLUDED_META_KEYS — individual rows in the `meta` sub-DB that are NOT block-tx-derived:
#         finalized_height — the FFG finality floor, advanced by PEER CORROBORATION (a producer at tip
#           H>=FINALITY_DEPTH persists H-FINALITY_DEPTH; a catching-up node that does not yet consider its
#           tip corroborated leaves it at 0). Two nodes at the same tip can hold different values.
#         pruned_below     — the block-body prune watermark, advanced by LOCAL retention/pruning progress.
#       These pollute the root the moment finality first advances: at tip FINALITY_DEPTH the producer
#       commits finalized_height=1 while a fresh synchronizer still has 0, so the next block's as-of-parent
#       root differs and the gate correctly refuses it (observed exactly at block FINALITY_DEPTH+2 = 47).
#       They remain in the snapshot (a joiner needs the finality floor and prune watermark) — just not in
#       the committed root. Every meta row NOT listed here (replay guards, chain markers) IS block-derived
#       and stays in the root.
#
# Blocks are already secured by their own hash chain, and finality/pruning by their own monotonic rules;
# none of this belongs in the state commitment.
ROOT_EXCLUDED_DBS = frozenset(("block_by_num", "block_by_hash", "treasury_proposals"))
#         index_pruned_below_num / index_pruned_below_hash — the number<->hash INDEX prune watermarks,
#           advanced by LOCAL retention progress exactly like pruned_below. Omitting them forked the fleet
#           on 2026-08-14: the index prune first fires when finality crosses INDEX_RETENTION_HASH (10 000),
#           so at block 10047 every ROLLING node wrote index_pruned_below_hash into meta, its committed root
#           moved, and every ARCHIVE node — which never prunes and so never writes the row — computed the
#           old root and correctly refused to extend. A node's disk-retention policy must never be able to
#           move the consensus root; that is the whole reason this list exists.
#         hard_finality — the un-crossable floor (two-floor model): FFG checkpoint folded with the wide
#           liveness backstop, advanced through the node-LOCAL corroboration gate — so two honest nodes
#           at the same tip can legitimately hold different values (one was partitioned, one was not).
#           Including it would be the h10047 index-watermark fork all over again. Root-excluded from the
#           key's FIRST deploy, so a mixed fleet during the update wave computes identical roots: old
#           nodes never write the key, new nodes write it outside the commitment.
ROOT_EXCLUDED_META_KEYS = frozenset((b"finalized_height", b"pruned_below", b"hard_finality",
                                     b"index_pruned_below_num", b"index_pruned_below_hash"))

#   (3) ROOT_EXCLUDED_META_PREFIXES — families of `meta` rows whose PRESENCE is retention / rollback-path
#       dependent rather than a pure function of the applied block sequence — the same exclusion class as
#       block storage, just living in the meta sub-DB.
#         execsum:<h> — the per-block exec-call summary. incorporate_block writes execsum:<h> AND prunes the
#           one falling out of the retention window (exec_summary_del(h - EXEC_SUMMARY_RETENTION)); but
#           rollback_one_block only deletes the block's OWN height and never restores the retention-dropped
#           row. So a node that has rolled back holds a DIFFERENT execsum set than a forward-only node at the
#           same tip — which forked the root and wedged the fleet (betanet-8 h4260: an emergency-mode
#           rollback storm dropped execsum:3301..3305 on the catching-up nodes; their l1_state_root diverged
#           from the canonical forward-only chain and the FATAL gate correctly refused them, forever). The
#           summaries stay CARRIED in the snapshot (settle-with-proof binding needs the window) — only the
#           root COMMITMENT drops them, so their retention/rollback path can never fork consensus.
#         tvprevE:<txid> / tvprevW:<txid> — the treasury re-vote REVERT JOURNAL (kv_ops.treasury_vote_prev_*):
#           the prior (existed?, weight) a re-vote overwrote, stashed to make the overwrite revertible. Like
#           every other revert journal (bond_since_revert/hb_revert/msgkey_revert/gc_revert live in _LOCAL_DBS),
#           it is rollback bookkeeping — written on apply, deleted only on revert — so a non-reverted vote
#           leaves it forever. It is deterministic (all nodes agree), so it is not a FORK, but it does not
#           belong in the consensus commitment and grows the root unbounded (2 rows/vote). Excluded here.
ROOT_EXCLUDED_META_PREFIXES = (b"execsum:", b"tvprevE:", b"tvprevW:")


#   (4) ROOT RETENTION WINDOW (2026-08-20) — the per-block-cost-must-not-scale-with-chain-age fix.
#       Six row families grow by construction every epoch forever (RANDAO commits/reveals, FFG
#       attestations, the att:/divnull:/settle: replay guards, settlement attestations, recert_by_epoch),
#       and l1_state_root walks + merkleizes ALL of them on EVERY block: measured 31% of process CPU at
#       ~100k rows on betanet-3 (O(chain²) total work; the leaf cache bought 9x but not a bound).
#       The root now commits only the LAST ROOT_RETENTION_EPOCHS epochs of those families. Nothing is
#       DELETED — readers keep full history on disk (deleting would need a revert journal, the exact
#       rollback-asymmetry class that corrupted roots at h4260) — rows merely leave the commitment.
#       The reference epoch is derived from the triples THEMSELVES (the max committed `epochw:<E>` row,
#       written unconditionally at every epoch boundary), so the filter is a pure function of committed
#       state: identical on every node, and rollback-symmetric for free (reverting a boundary block
#       deletes that epochw row, the window slides back one epoch, and the edge rows re-enter — exactly
#       the inverse of applying it). An unparseable key is KEPT (never silently excluded).
#       No activation gate: the window covers the whole chain until the reference epoch reaches
#       ROOT_RETENTION_EPOCHS, so old and new code compute IDENTICAL roots until then — the fleet has
#       until that epoch (60 epochs ≈ 6 h on a fresh chain) to carry the code, then the rule simply is.
#       The window (60 epochs) exceeds every consensus lookback that reads these rows: the settlement
#       activity window (SETTLE_ACTIVITY_CURSORS = 24 epochs), FFG justification, the RANDAO reveal lag.
#       divinflow: is NOT windowed — one row per epoch, the dividend replay's ground truth, which a
#       from-genesis exec reads in full. epochw:/epochwacc: were permanent on gen 23 and join the window on
#       gen 24+ (protocol.EPOCHW_ROOT_WINDOWED, just below); the rows themselves stay readable either way.
ROOT_RETENTION_EPOCHS = 60
ROOT_WINDOWED_DBS = frozenset(("commits", "reveals", "attestations", "settlements", "recert_by_epoch"))
# gen 24+: the per-epoch weight rows and their accumulator join the window (protocol.EPOCHW_ROOT_WINDOWED —
# an expression, so on gen 23 this tuple is byte-for-byte the old one and the root is unchanged).
# regsnap:<E> (the registry snapshot, protocol.py "RANDAO DUTY CONSISTENCY") grows one row per epoch like epochw and
# joins the window; no row existed before its (gen-28) gate, so adding the prefix moved no existing root.
ROOT_WINDOWED_META_PREFIXES = ((b"att:", b"divnull:", b"settle:", b"regsnap:")
                               + ((b"epochw:", b"epochwacc:") if EPOCHW_ROOT_WINDOWED else ()))
_EPOCHW_PREFIX = b"epochw:"


def _row_epoch(name, key):
    """The epoch a windowed row belongs to, derived from its KEY alone, or None when the key does not
    carry one (such a row is always kept). Formats (see ops/kv_ops.py writers):
      commits            <addr>|<epoch>              reveals / attestations / recert_by_epoch   8-byte BE epoch
      settlements        <ns>\\x00<8-byte BE cursor>   meta att:<addr>:<epoch>   divnull:<addr>:<epoch>
      meta settle:<ns>:<addr>:<cursor>                 (cursors map to epochs by // EPOCH_LENGTH)"""
    from protocol import EPOCH_LENGTH
    try:
        if name == "commits":
            return int(key.rsplit(b"|", 1)[1])
        if name in ("reveals", "attestations", "recert_by_epoch"):
            return int.from_bytes(key[:8], "big") if len(key) >= 8 else None
        if name == "settlements":
            return int.from_bytes(key[-8:], "big") // EPOCH_LENGTH if len(key) > 8 else None
        if name == "meta":
            if key.startswith((b"att:", b"divnull:", b"epochw:", b"epochwacc:", b"regsnap:")):
                return int(key.rsplit(b":", 1)[1])
            if key.startswith(b"settle:"):
                return int(key.rsplit(b":", 1)[1]) // EPOCH_LENGTH
    except (ValueError, IndexError):
        return None
    return None


def _root_reference_epoch(triples):
    """max committed epochw:<E> epoch among `triples`, or None when none is committed yet."""
    best = None
    for name, key, _v in triples:
        if name == "meta" and key.startswith(_EPOCHW_PREFIX):
            try:
                e = int(key[len(_EPOCHW_PREFIX):])
            except ValueError:
                continue
            if best is None or e > best:
                best = e
    return best


def _root_triples(triples):
    """the consensus subset of a full read_state() list — everything the state root commits (block storage
    and node-local / retention-dependent meta rows excluded; see ROOT_EXCLUDED_DBS / ROOT_EXCLUDED_META_KEYS
    / ROOT_EXCLUDED_META_PREFIXES), then the RETENTION WINDOW over the epoch-growing families (see (4)
    above). Order-preserving, so a pre-sorted input stays sorted."""
    base = [t for t in triples
            if t[0] not in ROOT_EXCLUDED_DBS
            and not (t[0] == "meta" and t[1] in ROOT_EXCLUDED_META_KEYS)
            and not (t[0] == "meta" and t[1].startswith(ROOT_EXCLUDED_META_PREFIXES))]
    ref = _root_reference_epoch(base)
    if ref is None or ref < ROOT_RETENTION_EPOCHS:
        return base                    # window covers the whole chain: byte-identical to the unwindowed root
    floor = ref - ROOT_RETENTION_EPOCHS
    out = []
    for t in base:
        name, key = t[0], t[1]
        if name in ROOT_WINDOWED_DBS or (name == "meta" and key.startswith(ROOT_WINDOWED_META_PREFIXES)):
            e = _row_epoch(name, key)
            if e is not None and e < floor:
                continue
        out.append(t)
    return out


# state-root cache: a SINGLE ((env_path, home, write_generation), root) tuple, held as one reference so a
# reader can never pair a stale key with a newer root under concurrent replacement (GIL-atomic load/store).
# Same pattern, and the same justification, as account_ops._bonded_reg_cache.
_root_cache = [None]
# herd lock (the latest_settled pattern, e2396baf): /state_health sweeps, _record_reject and the block path
# can all miss the generation at once — one walk per generation, the rest read the cached root.
_root_lock = threading.Lock()


# Sub-DBs whose keys START with the 8-byte big-endian epoch (kv_ops.be8): the retention floor is a single
# cursor seek instead of a walk over every windowed-out row. Every writer of these DBs keys by be8(epoch)
# (recert_put / reveal + attestation puts), so a key shorter than 8 bytes cannot exist — the slow path
# would KEEP such a key (_row_epoch → None), and the seek would skip it if it sorted below the floor;
# test_root_fast_walk pins the writers so the two paths stay identical.
_EPOCH_PREFIXED_DBS = frozenset(("reveals", "attestations", "recert_by_epoch"))

# (db, key) -> (value_bytes, leaf_digest) for the PLAIN (non-DUPSORT) root sub-DBs, so the per-block walk
# neither copies nor re-hashes an unchanged value: the LMDB buffer is compared against the cached bytes
# (memcmp, no allocation) and only a CHANGED row is materialised and hashed. Matters because `meta`
# carries the epochw:<E> weight snapshots — one ~18 KB row per epoch, ~25 MB at epoch 1.4k and growing
# with the chain — which the old walk copied and tuple-hashed on every block. Bounded like _leaf_cache.
_plain_leaf_cache = {}


def _walk_root_rows(home=None, snapshot=None):
    """Yield the consensus-root rows as (db, key_bytes, value_buffer) in CANONICAL order, materialising
    only what survives the filter. Byte-for-byte the row set of _root_triples(read_state(home)) — the
    exclusions and the retention window are applied to KEYS before a value is ever copied — but the
    walk touches only the root sub-DBs (ROOT_EXCLUDED_DBS never opened: block_by_num/block_by_hash are
    ~2 rows per block of the chain, more than half of what read_state used to read and discard), and the
    epoch-prefixed families seek straight to the retention floor.

    Order: sub-DBs in sorted name order (SNAPSHOT_DBS is sorted), keys in LMDB order, DUPSORT values in
    LMDB order. LMDB compares keys and dup values as unsigned byte strings — exactly Python's bytes
    ordering — so this IS the (db, key, value) sort the slow path performs; test_root_fast_walk asserts it.

    The whole walk is ONE read txn (a single MVCC snapshot, the same tearing argument as all_db_pairs).
    Values are yielded as LMDB buffers valid only until the cursor advances — the consumer must copy
    (bytes(v)) anything it keeps beyond the current row. `snapshot`: walk this open buffers=True read txn instead of
    the current state (the background cross-check); the caller ends it."""
    kv_ops.init_env(home)
    env = kv_ops.get_env(home)
    dbs = kv_ops.db_handles(home)
    names = [n for n in kv_ops.SNAPSHOT_DBS if n not in ROOT_EXCLUDED_DBS]
    with (contextlib.nullcontext(snapshot) if snapshot is not None else env.begin(write=False, buffers=True)) as txn:
        # Reference epoch first: the max committed epochw:<E> row (keys only — the values are the big ones).
        # `epochw:` keys are DECIMAL, so lexicographic order is not numeric order: scan the prefix range.
        ref = None
        with txn.cursor(db=dbs["meta"]) as cur:
            if cur.set_range(_EPOCHW_PREFIX):
                for k in cur.iternext(keys=True, values=False):
                    k = bytes(k)
                    if not k.startswith(_EPOCHW_PREFIX):
                        break
                    try:
                        e = int(k[len(_EPOCHW_PREFIX):])
                    except ValueError:
                        continue
                    if ref is None or e > ref:
                        ref = e
        floor = None if (ref is None or ref < ROOT_RETENTION_EPOCHS) else ref - ROOT_RETENTION_EPOCHS
        for name in names:
            windowed_db = floor is not None and name in ROOT_WINDOWED_DBS
            windowed_meta = floor is not None and name == "meta"
            with txn.cursor(db=dbs[name]) as cur:
                if windowed_db and name in _EPOCH_PREFIXED_DBS:
                    if not cur.set_range(kv_ops.be8(floor)):
                        continue
                elif not cur.first():
                    continue
                for k, v in cur.iternext(keys=True, values=True):
                    k = bytes(k)
                    if name == "meta":
                        if k in ROOT_EXCLUDED_META_KEYS or k.startswith(ROOT_EXCLUDED_META_PREFIXES):
                            continue
                        if windowed_meta and k.startswith(ROOT_WINDOWED_META_PREFIXES):
                            e = _row_epoch(name, k)
                            if e is not None and e < floor:
                                continue
                    elif windowed_db:
                        e = _row_epoch(name, k)
                        if e is not None and e < floor:
                            continue
                    if name == "accounts" and kv_ops.account_value_is_default(bytes(v)):
                        continue
                    yield name, k, v


def read_root_state(home=None):
    """The consensus-root triples (db, key_bytes, value_bytes), canonical order — identical to
    _root_triples(read_state(home)), via the root-only walk. For diagnostics (state_fingerprint) and
    tests; l1_state_root hashes straight off the walk without materialising."""
    return [(n, k, bytes(v)) for n, k, v in _walk_root_rows(home)]


def _root_from_walk(home=None, snapshot=None):
    """merkle_root over the root walk, with the plain-DB (db, key) → (value, digest) cache so an unchanged
    row costs one memcmp. DUPSORT rows (small values) go through the triple-keyed _leaf_cache as before.
    Same tree, same leaves, same root as merkle_root(read_root_state(home))."""
    if len(_plain_leaf_cache) > 500_000:
        _plain_leaf_cache.clear()
    if len(_leaf_cache) > 500_000:
        _leaf_cache.clear()
    plain, dup, dup_dbs = _plain_leaf_cache, _leaf_cache, kv_ops.DUP_DBS
    leaves = []
    for name, k, v in _walk_root_rows(home, snapshot):
        if name in dup_dbs:
            t = (name, k, bytes(v))
            d = dup.get(t)
            if d is None:
                d = hashlib.blake2b(_leaf(t), digest_size=32).digest()
                dup[t] = d
        else:
            ck = (name, k)
            hit = plain.get(ck)
            if hit is not None and hit[0] == v:          # buffer == bytes: memcmp, no copy
                d = hit[1]
            else:
                vb = bytes(v)
                d = hashlib.blake2b(_leaf((name, k, vb)), digest_size=32).digest()
                plain[ck] = (vb, d)
        leaves.append(d)
    return _merkle_from_leaves(leaves)


# ---- INCREMENTAL ROOT (2026-09-06) -----------------------------------------------------------------------
# _root_from_walk re-walks every windowed row from LMDB on every block: 11 % of the core thread on the relay
# (~90k rows). kv_ops now publishes the (db, key) set each commit touched (ROOT WRITE TRACKING there); this
# keeps, per root sub-DB, the sorted key list and each key's leaf digests, re-reads ONLY the touched keys
# and folds the same leaves in the same canonical order — bit-identical to the walk by construction, and
# CHECKED against it:
#   NADO_ROOT_INC=verify            incremental AND walk every block; the walk's root is the one used; any
#                                    mismatch is logged and rebuilds the structure. Costs slightly MORE than
#                                    the walk alone — this mode existed to prove equivalence on live data first.
#   NADO_ROOT_INC=trust (default)   incremental only. A full walk of the same snapshot checks it in the BACKGROUND
#                                    every ROOT_CHECK_EVERY_S seconds; a difference makes the next root walk inline,
#                                    which decides (log, rebuild, use the walk). PER-NODE: a node that trusts a wrong
#                                    incremental root diverges alone and resyncs.
#   NADO_ROOT_INC=off               the walk, as before.
#
# TRUST IS THE DEFAULT (operator decision 2026-10-19). The relay ran trust from 2026-09-06 with ZERO mismatches (760
# walk cross-checks in its latest run alone), while every other node paid verify's walk on EVERY block: measured inc
# 57 ms + walk 577 ms per block on the relay, the floor on a resync's speed. What makes trusting safe is
# confirm_l1_state_root: verify_block never REFUSES a block over its root without first confirming ours by the full
# walk, so a wrong incremental root can cost at most a block we build (it loses; the network's block is then accepted
# after the confirming walk, which also drops the structure), never a valid block we reject. INVARIANT: any new caller
# that refuses or purges because the root differs must confirm it first.
# Rebuilt from a full walk whenever: nothing is cached yet, a txn dropped a sub-DB, a commit landed without
# publishing (write generation moved more than the listener saw), the env object changed, or the retention
# floor moved BACK (a rollback over an epoch edge: rows nobody touched re-enter the window).
#
# NO WALK ON THE BLOCK PATH (2026-12-22). The check used to run inline every N roots and the structure was rebuilt at
# every epoch edge, so one block in five (one in 25 on other nodes) waited for a walk that had grown to 1.5-3.8 s with
# the state: 63 % of the relay's core thread by profile, while every logged check since 2026-09-06 matched. Now the
# check runs beside the block path, and an advancing floor just drops the rows it passes. INVARIANT: nothing that
# grows with the state may run once per block, or on every Nth block, on the core thread.
ROOT_CHECK_EVERY_S = float(os.environ.get("NADO_ROOT_CHECK_EVERY_S") or 600)
_check = {"last": None, "running": False, "suspect": False}
_inc_lock = threading.Lock()
_inc_dirty = set()
_inc_flags = {"dropped": False, "gen": None}
_inc = None            # {"env": id, "gen", "floor", "keys": {name: [key,...] sorted}, "leaves": {name: {key: [digest,...]}}, "flat": {name: [digest,...] | None}}
_inc_stats = {"inc": 0, "walk": 0, "mismatch": 0, "inc_ms": 0.0, "walk_ms": 0.0, "rebuilds": 0, "trusted": 0}


def _root_inc_mode():
    return (os.environ.get("NADO_ROOT_INC") or "trust").strip().lower()


def _on_commit_touched(touched, dropped, gen):
    with _inc_lock:
        _inc_dirty.update(touched)
        if dropped:
            _inc_flags["dropped"] = True
        _inc_flags["gen"] = gen


kv_ops.register_root_listener(_on_commit_touched)


def _inc_floor(txn, dbs):
    """(reference epoch, retention floor) exactly as _walk_root_rows derives them."""
    ref = None
    with txn.cursor(db=dbs["meta"]) as cur:
        if cur.set_range(_EPOCHW_PREFIX):
            for k in cur.iternext(keys=True, values=False):
                k = bytes(k)
                if not k.startswith(_EPOCHW_PREFIX):
                    break
                try:
                    e = int(k[len(_EPOCHW_PREFIX):])
                except ValueError:
                    continue
                if ref is None or e > ref:
                    ref = e
    return None if (ref is None or ref < ROOT_RETENTION_EPOCHS) else ref - ROOT_RETENTION_EPOCHS


def _inc_digest(name, k, v):
    """leaf digest through the SAME caches _root_from_walk uses (v: bytes)."""
    if name in kv_ops.DUP_DBS:
        t = (name, k, v)
        d = _leaf_cache.get(t)
        if d is None:
            d = hashlib.blake2b(_leaf(t), digest_size=32).digest()
            _leaf_cache[t] = d
        return d
    ck = (name, k)
    hit = _plain_leaf_cache.get(ck)
    if hit is not None and hit[0] == v:
        return hit[1]
    d = hashlib.blake2b(_leaf((name, k, v)), digest_size=32).digest()
    _plain_leaf_cache[ck] = (v, d)
    return d


def _inc_row_kept(name, k, floor):
    """the KEY-level filter of _walk_root_rows (exclusions + retention window); value filters are separate"""
    if name == "meta":
        if k in ROOT_EXCLUDED_META_KEYS or k.startswith(ROOT_EXCLUDED_META_PREFIXES):
            return False
        if floor is not None and k.startswith(ROOT_WINDOWED_META_PREFIXES):
            e = _row_epoch(name, k)
            if e is not None and e < floor:
                return False
    elif floor is not None and name in ROOT_WINDOWED_DBS:
        e = _row_epoch(name, k)
        if e is not None and e < floor:
            return False
    return True


def _inc_leaves_for(txn, dbs, name, k, floor):
    """current leaf digests of (name, key) in canonical order — [] when the row is absent or filtered"""
    if not _inc_row_kept(name, k, floor):
        return []
    if name in kv_ops.DUP_DBS:
        out = []
        with txn.cursor(db=dbs[name]) as cur:
            if cur.set_key(k):
                for v in cur.iternext_dup(keys=False, values=True):
                    out.append(_inc_digest(name, k, bytes(v)))
        return out
    v = txn.get(k, db=dbs[name])
    if v is None:
        return []
    v = bytes(v)
    if name == "accounts" and kv_ops.account_value_is_default(v):
        return []
    return [_inc_digest(name, k, v)]


def _inc_rebuild(home):
    """full walk -> fresh structure (one MVCC snapshot); returns the structure"""
    # the per-DB key lists built here are SORTED: _root_from_inc keeps them so with bisect.insort
    keys, leaves = {}, {}
    names = [n for n in kv_ops.SNAPSHOT_DBS if n not in ROOT_EXCLUDED_DBS]
    for n in names:
        keys[n] = []
        leaves[n] = {}
    gen_before = kv_ops.write_generation()
    env = kv_ops.get_env(home)
    dbs = kv_ops.db_handles(home)
    with env.begin(write=False, buffers=True) as txn:
        floor = _inc_floor(txn, dbs)
    for name, k, v in _walk_root_rows(home):
        d = _inc_digest(name, k, bytes(v))
        kl = keys[name]
        if not kl or kl[-1] != k:
            kl.append(k)                      # the walk yields keys in LMDB (= bytes) order
            leaves[name][k] = [d]
        else:
            leaves[name][k].append(d)         # further DUPSORT values of the same key
    _inc_stats["rebuilds"] += 1
    return {"env": id(env), "gen": gen_before, "floor": floor, "keys": keys, "leaves": leaves,
            "flat": dict.fromkeys(names), "names": names}


def _floor_of(st):
    """The retention floor from the structure's own epochw rows: the newest one is always inside the window, so this
    needs no scan of the table (13,000 rows at height 790,000, one more every epoch)."""
    kl, ref = st["keys"]["meta"], None
    for i in range(bisect.bisect_left(kl, _EPOCHW_PREFIX), len(kl)):
        if not kl[i].startswith(_EPOCHW_PREFIX):
            break
        try:
            e = int(kl[i][len(_EPOCHW_PREFIX):])
        except ValueError:
            continue
        ref = e if ref is None or e > ref else ref
    return None if (ref is None or ref < ROOT_RETENTION_EPOCHS) else ref - ROOT_RETENTION_EPOCHS


def _set_leaves(st, name, k, ds):
    """Put key k's leaf digests (none = the row is gone) in the structure. In a plain sub-DB every key is one leaf, so
    its position in the key list IS its position in the flat list and that list is patched, not rebuilt."""
    kl, lv, flat = st["keys"][name], st["leaves"][name], st["flat"][name]
    present = k in lv
    if not ds and not present:
        return
    if name in kv_ops.DUP_DBS:
        flat = st["flat"][name] = None
    i = bisect.bisect_left(kl, k)
    if ds:
        lv[k] = ds
        if present:
            if flat is not None:
                flat[i] = ds[0]
        else:
            kl.insert(i, k)
            if flat is not None:
                flat.insert(i, ds[0])
    else:
        del lv[k], kl[i]
        if flat is not None:
            del flat[i]


def _drop_below_floor(st, floor):
    """The window's edge moved forward: the rows it passed leave the commitment though no write touched them."""
    for name in st["names"]:
        if name != "meta" and name not in ROOT_WINDOWED_DBS:
            continue
        kl, lv = st["keys"][name], st["leaves"][name]
        keep = [k for k in kl if _inc_row_kept(name, k, floor)]
        if len(keep) != len(kl):
            for k in set(kl).difference(keep):
                del lv[k]
            st["keys"][name], st["flat"][name] = keep, None


def _root_from_inc(home=None):
    """merkle root from the incremental structure (caller holds _root_lock). Rebuilds when it cannot
    prove the structure current — see the mode note above."""
    global _inc
    with _inc_lock:
        dirty = set(_inc_dirty)
        _inc_dirty.clear()
        dropped = _inc_flags["dropped"]
        _inc_flags["dropped"] = False
        seen_gen = _inc_flags["gen"]
    env = kv_ops.get_env(home)
    dbs = kv_ops.db_handles(home)
    cur_gen = kv_ops.write_generation()
    # INVARIANT: the touched keys were taken above, so an exception anywhere below must leave NO structure behind; a
    # half-updated one would serve a stale root for ever after.
    st, _inc = _inc, None
    rebuild = (st is None or dropped or st["env"] != id(env)
               or (seen_gen is not None and seen_gen != cur_gen))
    if not rebuild:
        with env.begin(write=False, buffers=True) as txn:
            for name, k in dirty:
                if name in st["leaves"]:
                    _set_leaves(st, name, k, _inc_leaves_for(txn, dbs, name, k, st["floor"]))
        floor = _floor_of(st)
        if floor != st["floor"]:
            rebuild = floor is None or (st["floor"] is not None and floor < st["floor"])
            if not rebuild:
                _drop_below_floor(st, floor)
                st["floor"] = floor
    if rebuild:
        with _inc_lock:
            _inc_dirty.clear()
        st = _inc_rebuild(home)
    st["gen"] = cur_gen
    flat = []
    for name in st["names"]:
        part = st["flat"][name]
        if part is None:
            lv = st["leaves"][name]
            part = st["flat"][name] = [d for k in st["keys"][name] for d in lv[k]]
        flat.extend(part)
    root, st["levels"] = _fold_levels(st.get("levels"), flat)
    _inc = st
    return root


def _changed_positions(old, new):
    """indices of `new` whose digest differs from `old` at the same index, plus every index past old's end.
    Compared in slices first (C speed, identity-short-circuited — an untouched key keeps the same digest object),
    so a block that changed a handful of rows costs a few slice compares, not a Python loop over every leaf."""
    lo, out, step = min(len(old), len(new)), [], 512
    for a in range(0, lo, step):
        b = min(a + step, lo)
        if old[a:b] != new[a:b]:
            first = next(i for i in range(a, b) if old[i] != new[i])
            if len(old) != len(new):
                return range(first, len(new))     # an insert/delete shifted everything after it: no point comparing
            out.extend(i for i in range(first, b) if old[i] != new[i])
    out.extend(range(lo, len(new)))
    return out


def _fold_levels(levels, flat):
    """(root, levels): _merkle_from_leaves(flat), BIT-IDENTICAL, re-hashing only the pairs whose inputs changed
    since `levels` (the previous call's tree, level 0 = its flat leaf list; None = fold everything).

    WHY (2026-10-19): the incremental root kept the LEAVES current but re-folded the whole tree every block — ~2N
    blake2b calls, 57 ms of the relay's 57 ms incremental root and the largest node cost in a resync, growing with
    the state. Most blocks only change values (balances, counters): positions do not move, so only the k changed
    leaves' paths to the top are re-hashed, O(k log N). An insertion or deletion shifts every later position and
    re-hashes from there on — never more than the full fold.
    THE ARGUMENT, per level: pair j hashes elements 2j and 2j+1 (or 2j twice when 2j is the last, odd element).
    If neither index changed and both exist in the old and new level alike, the pair is unchanged and is copied.
    So the next level's changed set is {i // 2 for changed i}, plus every pair past the old level's end, plus the
    last pair whenever the level's length changed (its partner, or its padding, may differ though no element did).
    tests/test_the_incremental_state_root_refolds_only_what_changed.py checks it against _merkle_from_leaves over
    random edit sequences; trust mode's periodic walk cross-checks it on live data."""
    if not flat:
        return _blake2b(b""), None
    new_levels = [flat]
    changed = range(len(flat)) if not levels else _changed_positions(levels[0], flat)
    lvl, k, h = flat, 0, hashlib.blake2b
    while len(lvl) > 1:
        n, m = len(lvl), (len(lvl) + 1) // 2
        old_next = levels[k + 1] if levels and k + 1 < len(levels) and levels[k + 1] else None
        if old_next is None:
            nxt, todo = [None] * m, range(m)
        else:
            todo = {i >> 1 for i in changed}
            todo.update(range(len(old_next), m))
            if n != len(levels[k]):
                todo.add((n - 1) >> 1)
            nxt = old_next[:m]
            if m > len(nxt):
                nxt.extend([None] * (m - len(nxt)))
            todo = sorted(todo)
        for j in todo:
            a = lvl[2 * j]
            nxt[j] = h(a + (lvl[2 * j + 1] if 2 * j + 1 < n else a), digest_size=32).digest()
        new_levels.append(nxt)
        changed, lvl, k = todo, nxt, k + 1
    return lvl[0].hex(), new_levels


def _root_current(home=None):
    """the root for l1_state_root's cache miss, by NADO_ROOT_INC mode (caller holds _root_lock)"""
    mode = _root_inc_mode()
    if mode == "off" or (home is not None and home != get_home()):
        return _root_from_walk(home)
    t0 = time.perf_counter()
    try:
        inc_root = _root_from_inc(home)
    except Exception as e:                       # never let the fast path take the node down
        _inc_stats["mismatch"] += 1
        _log_inc("error", f"state root incremental path raised {e!r} — using the walk")
        return _root_from_walk(home)
    t1 = time.perf_counter()
    _inc_stats["inc"] += 1
    _inc_stats["inc_ms"] += (t1 - t0) * 1000
    if _inc_stats["inc"] % 100 == 0:
        n, w = _inc_stats["inc"], max(1, _inc_stats["walk"])
        _log_inc("info", f"state root incremental: {n} roots, {_inc_stats['walk']} walk cross-checks, "
                         f"{_inc_stats['mismatch']} mismatches, {_inc_stats['rebuilds']} rebuilds; inc "
                         f"{_inc_stats['inc_ms']/n:.0f} ms vs walk {_inc_stats['walk_ms']/w:.0f} ms per root (mode {mode})")
    if mode == "trust" and not _check["suspect"]:
        _inc_stats["trusted"] += 1
        _check_in_background(home, inc_root)
        return inc_root
    _check["suspect"] = False
    walk_root = _root_from_walk(home)
    t2 = time.perf_counter()
    _inc_stats["walk"] += 1
    _inc_stats["walk_ms"] += (t2 - t1) * 1000
    if walk_root != inc_root:
        _inc_stats["mismatch"] += 1
        global _inc
        _inc = None
        _log_inc("error", f"STATE ROOT INCREMENTAL MISMATCH: inc={inc_root[:16]} walk={walk_root[:16]} "
                          f"(mismatch #{_inc_stats['mismatch']}, gen {kv_ops.write_generation()}) — "
                          f"structure dropped, walk root used")
    return walk_root


def _check_in_background(home, inc_root):
    """Every ROOT_CHECK_EVERY_S, walk the state inc_root describes on a thread of its own and compare.

    The snapshot is opened HERE, so later blocks do not move it. INVARIANT: a difference only marks the root SUSPECT:
    a commit from another thread can land between the root and the snapshot, so the verdict belongs to the next inline
    walk (_root_current), which also logs it and drops the structure."""
    now = time.monotonic()
    if _check["last"] is None:
        _check["last"] = now                 # the structure was just built BY a walk
    if _check["running"] or now - _check["last"] < ROOT_CHECK_EVERY_S:
        return
    _check["last"], _check["running"] = now, True
    txn = kv_ops.get_env(home).begin(write=False, buffers=True)

    def run():
        t0 = time.perf_counter()
        try:
            _check["suspect"] = _root_from_walk(home, snapshot=txn) != inc_root
            _inc_stats["walk"] += 1
            _inc_stats["walk_ms"] += (time.perf_counter() - t0) * 1000
        except Exception as e:
            _log_inc("warning", f"state root background check did not finish: {e!r}")
        finally:
            _check["running"] = False
            try:
                txn.abort()
            except Exception:
                pass                         # the environment was closed under us: the txn is gone already

    threading.Thread(target=run, name="root-check", daemon=True).start()


def _log_inc(level, msg):
    try:
        import logging
        getattr(logging.getLogger("main_logger"), level)(msg)
    except Exception:
        pass


def l1_state_root(home=None):
    """The canonical L1 consensus state root: merkle over read_state() MINUS the block-storage DBs. This is
    the value committed into every block hash (construct_block/verify_block) and into a snapshot manifest, so
    it MUST be a pure function of the applied block sequence — hence the block-store exclusion.

    MEMOISED on the write generation. Being a pure function of COMMITTED state is exactly what makes this
    safe: an unchanged write generation cannot have changed the root, so the cached value is bit-identical,
    not an approximation. The walk plus merkle is ~17 us/row and every leaf hash is pure-Python blake2b
    under the GIL — 4 ms at today's 1.5k rows, but ~165 ms at 11k and ~2 s at 100k, and the block we
    PRODUCE pays it twice (construct_block, then verify_block). The cache removes the second call and makes
    /state_health and _record_reject's per_db_roots free between blocks. It cannot skip the once-per-block
    computation, because incorporate_block bumps the generation.

    Bypassed inside a write txn: mid-transaction reads see uncommitted rows, so caching one would poison
    every later reader (get_bonded_registry takes the same escape hatch)."""
    if kv_ops.in_write_txn():
        return merkle_root(_root_triples(read_state(home)))
    key = (kv_ops.env_path(home), home, kv_ops.write_generation())
    entry = _root_cache[0]
    if entry is not None and entry[0] == key:
        return entry[1]
    with _root_lock:
        entry = _root_cache[0]                    # re-check: a herd resolves to ONE walk per generation
        if entry is not None and entry[0] == key:
            return entry[1]
        root = _root_current(home)
        _root_cache[0] = (key, root)
    return root


def confirm_l1_state_root(home=None):
    """l1_state_root by the FULL WALK, bypassing the incremental structure — the root to rely on before refusing
    anything over a root mismatch (see TRUST IS THE DEFAULT above). Memoised per write generation, so a diverged node
    retrying the same parent walks once, not once per retry. When the walk disagrees with the incremental root that
    is a mismatch: counted, logged, the structure dropped (rebuilt on the next call), and l1_state_root's cache
    corrected to the walk's root so every later reader sees it."""
    if kv_ops.in_write_txn():
        return merkle_root(_root_triples(read_state(home)))   # mid-txn: l1_state_root walks here too, uncached
    key = (kv_ops.env_path(home), home, kv_ops.write_generation())
    entry = _confirmed_cache[0]
    if entry is not None and entry[0] == key:
        return entry[1]
    with _root_lock:
        global _inc
        walk_root = _root_from_walk(home)
        entry = _root_cache[0]
        if entry is not None and entry[0] == key and entry[1] != walk_root:
            _inc_stats["mismatch"] += 1
            _inc = None
            _log_inc("error", f"STATE ROOT INCREMENTAL MISMATCH (confirmed before a refusal): inc={entry[1][:16]} "
                              f"walk={walk_root[:16]} (mismatch #{_inc_stats['mismatch']}) — structure dropped, walk root used")
        _root_cache[0] = (key, walk_root)
        _confirmed_cache[0] = (key, walk_root)
    return walk_root


_confirmed_cache = [None]


def state_fingerprint(home=None):
    """(l1_state_root, {sub_db: (merkle_root, row_count)}) derived from ONE read_state() walk — a single
    MVCC snapshot, so the overall root and its per-DB breakdown are guaranteed consistent with EACH OTHER.
    Pure DIAGNOSTIC (no consensus path): comparing the map between two nodes at the same tip localizes a
    state divergence to the exact sub-DB in one shot (the betanet-8 h4260 wedge needed a replay harness for
    this). Computing root and breakdown from separate walks would let a block commit between them and produce
    a root that doesn't correspond to its own breakdown — a self-inconsistent diagnostic."""
    triples = read_root_state(home)
    by = {}
    for name, key, value in triples:
        by.setdefault(name, []).append((name, key, value))
    return merkle_root(triples), {name: (merkle_root(rows), len(rows)) for name, rows in by.items()}


def per_db_roots(home=None):
    """{sub_db: (merkle_root, row_count)} — the breakdown half of state_fingerprint (one walk)."""
    return state_fingerprint(home)[1]


def _pack_chunks(triples):
    """split sorted state triples into deterministic msgpack chunks; returns (chunk_bytes_list, chunk_meta_list)"""
    chunk_bytes, chunk_meta = [], []
    for cid, start in enumerate(range(0, len(triples), CHUNK_ROWS)):
        part = triples[start:start + CHUNK_ROWS]
        packed = codec.pack([[n, k, v] for (n, k, v) in part])
        chunk_bytes.append(packed)
        chunk_meta.append({
            "id": cid,
            "sha256": hashlib.sha256(packed).hexdigest(),
            "bytes": len(packed),
            "rows": len(part),
        })
    return chunk_bytes, chunk_meta


# TRANSFER-PAYLOAD CANONICALIZATION. Excluding a row from the state ROOT is NOT enough to make the
# SNAPSHOT identity agree: the payload still carries it, so it feeds entry_count (hashed into
# manifest_hash), the chunk bytes/sha256, and state_digest. Four honest nodes at the same checkpoint
# advertised four different snapshot_hashes for identical state_root because of exactly this — two had
# finalized_height, two did not, and their execsum: sets differed. agree_snapshot then cannot converge.
# These rows are node-local or retention/rollback-path dependent, so they must be ABSENT from the payload
# identity entirely; the importer reconstructs what it needs deterministically (see import_snapshot).
# treasury_proposals is written first-writer-wins with NO _del, and the treasury_vote revert removes only
# the vote — so a node that applied-then-reverted a proposal's first vote keeps a GHOST row a forward-only
# node never had. It is already root-excluded for that reason, but it still rode in the payload, shifting
# entry_count and state_digest and splitting snapshot identity between honest nodes. Unlike the execsum
# case that split NEVER heals: nothing ever deletes the ghost. block_by_num/block_by_hash stay CARRIED —
# a joiner needs them for deep hash-lookbacks, and their index writes are exact inverses that no path prunes.
SNAPSHOT_PAYLOAD_EXCLUDED_DBS = frozenset(("treasury_proposals",))
# hard_finality + the index-pruning watermarks joined finalized_height/pruned_below on 2026-08-19,
# after a live payload diff at checkpoint 81000 found them as the ONLY divergence (3 rows of 156277)
# between an archive node and the rolling fleet — state_root IDENTICAL, snapshot_hash split anyway:
#   meta:hard_finality            80390 vs 80400   (backstop pacing vs the objective FFG boundary —
#                                                   node-LOCAL pacing, exactly like finalized_height)
#   meta:index_pruned_below_hash  56954 vs 70954   (retention POLICY watermarks: archive prunes less;
#   meta:index_pruned_below_num   16954 vs 30954    the WINDOW is already normalized to a pure function
#                                                   of C by _index_row_in_window, but the watermark rows
#                                                   still leaked the local policy into the digest)
# Every one of these was introduced AFTER this exclusion set was written and never added — the h10047
# lesson ("any new meta row enters consensus surfaces unless excluded") applying to the DIGEST instead
# of the root. A split digest splits agree_snapshot's bootstrap vote for no state reason at all. All
# three rows are node-derivable: a joiner re-grows hard_finality from FFG/backstop exactly as it already
# re-derives finalized_height, and absent watermarks merely make its first prune sweep start from 0.
SNAPSHOT_PAYLOAD_EXCLUDED_META_KEYS = frozenset((b"finalized_height", b"pruned_below",
                                                 b"hard_finality",
                                                 b"index_pruned_below_num", b"index_pruned_below_hash"))
# execsum: is deliberately NOT excluded. Block VALIDITY depends on it — validate_transaction resolves
# every summary in a settle-with-proof span and fails closed on a miss — so a joiner that lacked the
# pre-checkpoint window would REJECT a settle-with-proof block its peers ACCEPT: a validity fork between
# honest nodes, which the state-root gate cannot catch because they never agree the block is legal.
# Anything block validity depends on must be either committed in the root or GUARANTEED PRESENT on every
# node. It cannot be in the root (a joiner can never reconstruct pre-checkpoint summaries — it never had
# those bodies — so root inclusion would wedge every snapshot-synced node permanently), therefore it must
# travel in the payload. That is only safe because execsum is now a pure function of the applied blocks:
# incorporate journals the retention-pruned row and rollback restores it, so two nodes at the same height
# hold the identical window. Before that fix it diverged, which is why it was briefly excluded here.
SNAPSHOT_PAYLOAD_EXCLUDED_META_PREFIXES = (b"tvprevE:", b"tvprevW:")


def _index_row_in_window(name, key, value, checkpoint_height):
    """Is this number<->hash index row inside the carried window for a snapshot of `checkpoint_height`?

    THE STANDARD (protocol.INDEX_RETENTION_NUM / INDEX_RETENTION_HASH, doc/index-pruning.md). These two
    sub-DBs are the only stores that grow forever in every mode — 144 B/block, ~7 GiB per decade — and they
    could not be pruned as a node policy because every carried row feeds state_digest: two nodes retaining
    different depths emit different snapshot_hash values for the SAME checkpoint and fail quorum. So the
    depth is fixed by a rule keyed on the one height every node already agrees on, the checkpoint height C
    the snapshot is OF. The window is a pure function of C, so every honest node builds a byte-identical
    payload — which is what makes local pruning below it unobservable, and therefore allowed.

    Rows AT OR BELOW C only. A row above C cannot exist in an honest snapshot of C, and admitting one would
    let a donor smuggle a forged future anchor past the filter that exists to stop exactly that.

    Non-index rows are not this function's business and are passed through by the caller."""
    if checkpoint_height is None:                     # unbounded (tests / callers with no checkpoint)
        return True
    if name == "block_by_num":
        height = int.from_bytes(key, "big")           # key IS the height (8B BE)
        lo = checkpoint_height - INDEX_RETENTION_NUM
    elif name == "block_by_hash":
        height = int.from_bytes(value, "big")         # key is the hash; the VALUE is the height
        lo = checkpoint_height - INDEX_RETENTION_HASH
    else:
        return True
    return lo <= height <= checkpoint_height


def _payload_triples(triples, checkpoint_height=None):
    """The canonical TRANSFER payload: read_state() minus the rows two honest nodes can legitimately differ
    on, and minus number<->hash index rows outside the retention window for `checkpoint_height`.
    Order-preserving. Everything dropped here is already outside the state root, so state_root is
    unchanged whether it is computed over the full list or this one.

    `checkpoint_height` is threaded through BOTH sides on purpose. On export it bounds what we send; on
    IMPORT it re-derives the same window from the manifest's own snapshot_height, so a donor that ships
    out-of-window index rows has them dropped rather than trusted — the same reason finalized_height and
    execsum rows are re-filtered here instead of being taken on faith."""
    return [t for t in triples
            if t[0] not in SNAPSHOT_PAYLOAD_EXCLUDED_DBS
            and not (t[0] == "meta"
                     and (t[1] in SNAPSHOT_PAYLOAD_EXCLUDED_META_KEYS
                          or t[1].startswith(SNAPSHOT_PAYLOAD_EXCLUDED_META_PREFIXES)))
            and _index_row_in_window(t[0], t[1], t[2], checkpoint_height)]


def state_digest(triples, checkpoint_height=None):
    """blake2b over the FULL canonical (db, key, value) triple list — every row a snapshot carries, INCLUDING
    the ones _root_triples excludes from the consensus root. This is the payload authenticator: it rides in
    manifest_hash, so the quorum-agreed snapshot_hash commits to every transferred byte, while staying
    INVARIANT to how the payload is split into chunks (unlike the chunk sha256 list it replaces, which was
    keyed by the NADO_SNAPSHOT_CHUNK_ROWS env). Order is the caller's canonical sort."""
    h = hashlib.blake2b(digest_size=32)
    for t in _payload_triples(triples, checkpoint_height):
        h.update(hashlib.blake2b(_leaf(t), digest_size=32).digest())
    return h.hexdigest()


def build_snapshot(snapshot_height, block_hash, protocol, version, home=None):
    """build a manifest + chunk payloads committing the FULL consensus state at the given checkpoint height.
    Returns (manifest_dict, list_of_chunk_bytes). Pure function of the state DB."""
    home = home or get_home()
    triples = read_state(home)
    # ROOT excludes block storage (deterministic consensus subset); CHUNKS still carry everything so a
    # joiner's deep hash-lookbacks resolve. The two roles are intentionally different — see ROOT_EXCLUDED_DBS.
    # state_root over the consensus subset of the FULL state; everything else (what we TRANSFER and what
    # identifies it) over the canonical payload, so two honest nodes at the same checkpoint emit the
    # identical entry_count / chunks / state_digest / snapshot_hash.
    state_root = merkle_root(_root_triples(triples))
    payload = _payload_triples(triples, snapshot_height)
    chunk_bytes, chunk_meta = _pack_chunks(payload)

    manifest = {
        "snapshot_height": snapshot_height,
        "block_hash": block_hash,
        "state_root": state_root,
        # PAYLOAD DIGEST over the FULL triple list — including every row the state_root EXCLUDES
        # (block storage, finalized_height/pruned_below, execsum:, tvprev*). Chunking-invariant (it
        # hashes the canonical rows, not the transport split), so it authenticates the whole payload
        # without re-introducing the CHUNK_ROWS-sensitivity that chunk_count/sha256 had. See
        # manifest_hash + import_snapshot: without this, a donor matching an honest snapshot_hash could
        # substitute arbitrary EXCLUDED rows (a forged finalized_height permanently wedges rollback; a
        # forged block_by_num row forges the epoch-beacon anchor) — entry_count alone is only a count.
        "state_digest": state_digest(payload, snapshot_height),
        "entry_count": len(payload),
        "chunk_count": len(chunk_meta),
        "chunks": chunk_meta,
        "payload": "canonical-v1",   # transfer-payload format (see _payload_triples)
        "protocol": protocol,
        "version": version,
    }
    manifest["snapshot_hash"] = manifest_hash(manifest)
    return manifest, chunk_bytes


def manifest_hash(manifest) -> str:
    """blake2b over the CONSENSUS-RELEVANT manifest identity (excludes the snapshot_hash field itself).

    `version` is DELIBERATELY NOT hashed: it is a git-describe BUILD string (…-gSHA, plus `-dirty` on any
    uncommitted tree), not a property of the snapshot PAYLOAD. Two nodes with byte-identical state — same
    state_root, entry_count, and per-chunk sha256 — but a different build (most commonly one clean and one
    `-dirty`) were producing DIFFERENT snapshot_hashes, which split agree_snapshot's vote so a fresh node
    could never reach a bootstrap quorum despite the snapshots being equal. The payload fields (state_root +
    chunk sha256s) already pin the bytes exactly; `protocol` STAYS as the real compatibility gate (snapshots
    from different protocol eras are genuinely incompatible). Regenerate on-disk manifests after changing this
    (their stored snapshot_hash must match the new formula) — no chain purge / CHAIN_GENERATION bump: the L1
    state root is untouched, this is snapshot-TRANSFER identity only.

    `chunk_count` and `chunks` (the per-chunk sha256 list) are ALSO excluded, for the same reason: chunking
    is a TRANSPORT detail keyed by `CHUNK_ROWS` (an `os.environ` value, NADO_SNAPSHOT_CHUNK_ROWS), so two
    nodes with byte-identical state but a different chunk size would split the payload into different
    boundaries → different chunk_count / sha256s → different snapshot_hash → the same agree_snapshot quorum
    split as `version`. `state_root` + `entry_count` already pin the payload bytes exactly (import_snapshot
    reassembles all chunks and re-derives state_root against the manifest), and each chunk's sha256 still
    guards DOWNLOAD integrity via verify_chunk — it just no longer participates in the consensus identity."""
    core = {k: manifest[k] for k in (
        "snapshot_height", "block_hash", "state_root", "state_digest", "entry_count", "protocol")
        if k in manifest}
    # _canonical (above) sorts keys recursively -> deterministic serialization across peers/python
    # versions; codec.pack itself does NOT sort (see ops/codec.py), so the _canonical call is load-bearing.
    packed = codec.pack(_canonical(core))
    return _blake2b(packed)


def _canonical(obj):
    """recursively sort dict keys so serialization is identical everywhere"""
    if isinstance(obj, dict):
        return {k: _canonical(obj[k]) for k in sorted(obj)}
    if isinstance(obj, list):
        return [_canonical(x) for x in obj]
    return obj


def verify_chunk(chunk_bytes, meta) -> bool:
    """per-chunk integrity gate: downloaded bytes are UNTRUSTED until they match the sha256 pinned in the
    (hash-verified) manifest — a donor can't substitute chunk content without failing here"""
    return hashlib.sha256(chunk_bytes).hexdigest() == meta["sha256"]


def import_snapshot(manifest, chunk_bytes_list, home=None, logger=None):
    """Verify the chunks against the manifest, recompute the state_root locally, assert it equals the
    manifest, then atomically replace the ENTIRE consensus state (kv_ops.SNAPSHOT_DBS). Block + tx history
    indexes are left untouched — the caller replays the C+1..tip tail, which rebuilds them.

    Returns True on success. A donor cannot feed corrupted state without failing the recomputed state_root
    (consensus rows) or the recomputed state_digest (EVERY row, including the root-excluded ones — block
    storage, finalized_height/pruned_below, execsum:, tvprev*), and it can only write into the allowed
    SNAPSHOT_DBS sub-DBs. Both are bound into snapshot_hash, which the peer quorum agreed on."""
    home = home or get_home()

    # 1) manifest self-consistency
    if manifest.get("snapshot_hash") != manifest_hash(manifest):
        _log(logger, "error", "snapshot manifest hash mismatch")
        return False
    if len(chunk_bytes_list) != manifest["chunk_count"]:
        _log(logger, "error", "snapshot chunk count mismatch")
        return False

    # 2) per-chunk integrity + reassembly into (db, key, value) triples, restricted to allowed sub-DBs
    allowed = set(kv_ops.SNAPSHOT_DBS)
    triples = []
    for meta, cb in zip(manifest["chunks"], chunk_bytes_list):
        if not verify_chunk(cb, meta):
            _log(logger, "error", f"snapshot chunk {meta['id']} sha256 mismatch")
            return False
        for row in codec.unpack(cb):
            if (not isinstance(row, (list, tuple)) or len(row) != 3 or row[0] not in allowed
                    or not isinstance(row[1], (bytes, bytearray))
                    or not isinstance(row[2], (bytes, bytearray))):
                _log(logger, "error", "snapshot chunk holds a malformed / out-of-scope state entry")
                return False
            triples.append((row[0], bytes(row[1]), bytes(row[2])))

    # 3) CANONICALIZE the received payload, then verify. Dropping the excluded rows here (rather than
    # trusting the donor to have omitted them) means an injected finalized_height / execsum row can never
    # reach our DB NOR shift entry_count/state_digest — it is simply not part of the identity.
    # Re-derive the index window from the manifest's own snapshot_height, exactly as the donor should
    # have. A donor shipping rows outside it has them dropped here, so they can neither enter our DB nor
    # shift entry_count/state_digest — the same posture already applied to finalized_height and execsum.
    _C = int(manifest.get("snapshot_height") or 0) or None
    triples = _payload_triples(triples, _C)
    triples.sort(key=lambda t: (t[0], t[1], t[2]))
    if len(triples) != manifest["entry_count"]:
        _log(logger, "error", "snapshot entry_count mismatch")
        return False
    if merkle_root(_root_triples(triples)) != manifest["state_root"]:
        _log(logger, "error", "snapshot state_root mismatch after reassembly")
        return False
    # PAYLOAD AUTHENTICATION: state_root covers only the CONSENSUS subset, so without this a donor matching
    # the quorum-agreed snapshot_hash could substitute any EXCLUDED row (a forged finalized_height wedges
    # rollback permanently; a forged block_by_num forges the epoch-beacon anchor). entry_count is a count,
    # not a digest, so an in-place value edit keeps it exact. state_digest covers every transferred row.
    if manifest.get("state_digest") != state_digest(triples, _C):
        _log(logger, "error", "snapshot state_digest mismatch after reassembly (payload tampered)")
        return False

    # The NODE-LOCAL rows are not transferred (see _payload_triples). Reconstruct the one the joiner
    # actually needs, deterministically: a checkpoint is only ever advertised once FINALIZED, so
    # finalized_height == snapshot_height is correct by construction and identical on every importer — no
    # donor input, so no forged-floor wedge is possible. pruned_below stays absent (local pruning advances
    # it). The execsum WINDOW *is* transferred, because settle-with-proof block validity depends on it and
    # a joiner cannot rebuild pre-checkpoint summaries from bodies it never had.
    _h = int(manifest.get("snapshot_height") or 0)
    triples.append(("meta", b"finalized_height", codec.pack(_h)))
    triples.sort(key=lambda t: (t[0], t[1], t[2]))

    # 4) atomically replace the WHOLE consensus state (all SNAPSHOT_DBS) in ONE write txn
    kv_ops.init_env(home)
    with kv_ops.write_txn() as txn:
        kv_ops.restore_snapshot_state(triples, txn)
    _log(logger, "info",
         f"Imported snapshot height {manifest['snapshot_height']} "
         f"({manifest['entry_count']} state entries, state_root {manifest['state_root'][:16]}...)")
    return True


def agree_snapshot(statuses, min_peers=SNAPSHOT_MIN_PEERS, threshold=0.8, seed_ips=None):
    """Decide whether a super-majority of peers agree on one snapshot.

    statuses: list of peer /status dicts (None for unreachable peers).
    Returns {snapshot_height, snapshot_hash, votes, responders} for the agreed
    snapshot, or None. This is the Sybil-resistance gate: a joining node only
    accepts a (height, hash) that >= `threshold` of responding peers advertise,
    so a single malicious peer can't feed it a forged state. Pure function."""
    votes = {}
    responders = 0
    for s in statuses:
        if not s:
            continue
        responders += 1
        h = s.get("snapshot_hash")
        height = s.get("snapshot_height")
        if h and height is not None:
            votes[(height, h)] = votes.get((height, h), 0) + 1
    if responders < min_peers or not votes:
        return None
    # SEED ANCHORING. The vote above is a per-IP headcount, so a bootstrapping node with a thin peer set is
    # decided by whoever shows up: two Sybils advertising the same forged (height, hash) satisfy both
    # responders >= 2 and 0.8, and state_digest does not help because the attacker's payload is authentic to
    # its OWN forged state. Require an operator seed among the agreeing voters when any seed responded at
    # all — that binds the checkpoint to an identity the operator chose, without making seeds mandatory for
    # a fleet that has none reachable (in which case we fall back to the headcount, as before).
    try:
        from ops.peer_ops import seed_peers
        seeds = set(seed_peers() or ())
    except Exception:
        seeds = set()
    seed_votes = {}
    if seeds and seed_ips:
        for ip, st in zip(seed_ips, statuses):
            if st and ip in seeds:
                k = (st.get("snapshot_height"), st.get("snapshot_hash"))
                if k[0] is not None and k[1]:
                    seed_votes[k] = seed_votes.get(k, 0) + 1
    if seed_votes:
        votes = {k: v for k, v in votes.items() if k in seed_votes}   # only seed-corroborated candidates
        if not votes:
            return None
        # Recompute the DENOMINATOR over the surviving candidates. Dividing a filtered numerator by the
        # full responder count made the threshold near-unsatisfiable: a seed that has merely crossed a
        # CHECKPOINT_INTERVAL boundary advertises (H+1000, Y) while four healthy peers advertise (H, X),
        # so 4/5 = 0.8 (pass) became 1/5 = 0.2 (fail) and snapshot bootstrap died fleet-wide until the
        # seed resynced. Seed anchoring must narrow WHICH candidates are eligible, not silently raise the bar.
        # BE HONEST ABOUT THE SEMANTIC: once filtered, the threshold below is effectively vacuous — if a seed
        # advertises a snapshot we take it. That IS the weak-subjectivity rule (the operator-chosen seed is
        # the trust anchor, not an anonymous majority), and it is safe: a seed that is merely out of step
        # offers a valid checkpoint on the same chain, costing only a longer tail replay. The headcount
        # remains the rule only when NO seed responded.
        responders = sum(votes.values())
    (best_height, best_hash), count = max(votes.items(), key=lambda kv: kv[1])
    if count / responders >= threshold:
        return {"snapshot_height": best_height, "snapshot_hash": best_hash,
                "votes": count, "responders": responders}
    return None


async def fetch_block(target, port, block_hash, timeout=15):
    """fetch a single block dict from a peer by hash, or None"""
    import aiohttp
    from ops.net_ops import read_capped, unpack_zstd_peer, MAX_PEER_BODY
    from config import hostport
    url = f"http://{hostport(target, port)}/get_block?hash={block_hash}&compress=zstd"
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=timeout)) as session:
            # allow_redirects=False: a peer's 302 to 127.0.0.1 would be a loopback-authorized GET here (ops/outbound_guard.py)
            async with session.get(url, allow_redirects=False) as r:
                if r.status != 200:
                    return None
                block = unpack_zstd_peer(await read_capped(r, MAX_PEER_BODY))   # bomb-capped zstd wire
                return block if isinstance(block, dict) else None
    except Exception:
        return None


async def fetch_snapshot(target, port, logger=None, concurrency=8, timeout=120):
    """download a peer's snapshot manifest then all chunks in parallel.
    Returns (manifest, chunk_bytes_list) or (None, None) on failure."""
    import aiohttp
    from ops.net_ops import read_capped, unpack_zstd_peer, MAX_PEER_BODY, MAX_SNAPSHOT_TOTAL, MAX_SNAPSHOT_ACCOUNTS
    from config import hostport
    base = f"http://{hostport(target, port)}"
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=timeout)) as session:
            # allow_redirects=False: a peer's 302 to 127.0.0.1 would be a loopback-authorized GET here (ops/outbound_guard.py)
            async with session.get(f"{base}/get_snapshot_manifest?compress=zstd", allow_redirects=False) as r:
                if r.status != 200:
                    _log(logger, "info", f"No snapshot manifest from {target} (HTTP {r.status})")
                    return None, None
                manifest = unpack_zstd_peer(await read_capped(r, MAX_PEER_BODY))

            # VALIDATE the manifest BEFORE allocating anything sized by its (untrusted) fields. A lone donor
            # under weak-subjectivity could otherwise advertise a huge chunk_count/entry_count and OOM us
            # before the per-chunk sha256 / state_root checks (which only run later, in import_snapshot) fire.
            # The manifest body is already byte-capped above; verify its self-hash so the chunk meta (bytes,
            # rows) is trustworthy, then bound the totals we are about to allocate/download.
            if not isinstance(manifest, dict) or manifest.get("snapshot_hash") != manifest_hash(manifest):
                _log(logger, "warning", f"Snapshot manifest from {target} failed self-hash — rejecting")
                return None, None
            chunk_meta = manifest.get("chunks")
            # entry_count = number of (db, key, value) state triples; each chunk's "rows" must sum to it.
            # (The full-consensus-state snapshot supersedes the old accounts-only "account_count" field.)
            cc, ec = manifest.get("chunk_count"), manifest.get("entry_count")
            # chunk_count / chunks[] are NOT covered by manifest_hash (only state_root+state_digest+
            # entry_count pin the payload bytes), so a source echoing the honest snapshot_hash can still
            # serve an arbitrary chunk array. Require every chunk to carry >=1 row: with sum(rows)==ec that
            # forces cc <= ec <= MAX_SNAPSHOT_ACCOUNTS, so a padded chunk_count (e.g. 4M empty chunks → OOM
            # on `[None]*cc` + gather) cannot get past this gate before allocation.
            if not (isinstance(chunk_meta, list) and isinstance(cc, int) and cc == len(chunk_meta)
                    and isinstance(ec, int) and 0 <= ec <= MAX_SNAPSHOT_ACCOUNTS
                    and all(int(m.get("rows", 0)) > 0 for m in chunk_meta)
                    and sum(int(m.get("rows", 0)) for m in chunk_meta) == ec):
                _log(logger, "warning", f"Snapshot manifest from {target} has inconsistent counts — rejecting")
                return None, None
            total = sum(int(m.get("bytes", 0)) for m in chunk_meta)
            if not (0 <= total <= MAX_SNAPSHOT_TOTAL):
                _log(logger, "warning", f"Snapshot from {target} exceeds size ceiling ({total} bytes) — rejecting")
                return None, None

            chunks = [None] * cc
            height = manifest["snapshot_height"]     # pin chunks to the manifest we just fetched
            sem = __import__("asyncio").Semaphore(concurrency)

            async def _one(cid):
                """fetch chunk `cid` under the concurrency semaphore, read-capped to chunk_meta[cid]['bytes']
                (trusted because the manifest passed its self-hash) — the donor can't over-feed us"""
                async with sem:
                    # allow_redirects=False: a peer's 302 to 127.0.0.1 would be a loopback-authorized GET here (ops/outbound_guard.py)
                    async with session.get(f"{base}/get_snapshot_chunk?id={cid}&height={height}", allow_redirects=False) as cr:
                        if cr.status != 200:
                            raise IOError(f"chunk {cid} HTTP {cr.status}")
                        # chunk_meta[cid]['bytes'] is NOT self-hash-covered, but the per-read cap + the total
                        # bytes ceiling (<= MAX_SNAPSHOT_TOTAL, checked above) still bound what the donor feeds
                        # us; the imported state is re-derived and root-checked regardless.
                        chunks[cid] = await read_capped(cr, int(chunk_meta[cid].get("bytes", 0)))

            await __import__("asyncio").gather(*(_one(i) for i in range(cc)))
            return manifest, chunks
    except Exception as e:
        _log(logger, "error", f"Failed to fetch snapshot from {target}: {e}")
        return None, None


def _log(logger, level, msg):
    """log at `level` if a logger was passed (falling back to .info for unknown levels); silent no-op
    without one, so library callers and tests need not wire up logging"""
    if logger:
        getattr(logger, level, logger.info)(msg)


# --------------------------------------------------------------------------------------------------
# PERSISTENT STATE CHECKPOINTS (rolling-node sync).
#
# A node captures a snapshot of its account state at each checkpoint height C at the MOMENT it
# incorporates block C — so accounts.db == state@C by construction (no historical-state derivation,
# nothing to get wrong). The snapshot (manifest + chunks) is written under snapshots/<C>/ and is
# advertised in /status ONLY once C is finalized (reorg-safe), so a joiner can bulk-import verified
# state@C and then replay only the short C+1..tip tail. Every honest node produces the identical
# deterministic checkpoint, which is what lets a joiner accept one on a super-majority quorum.
# --------------------------------------------------------------------------------------------------

def _snap_dir(home=None):
    """root of the persisted checkpoints (snapshots/<height>/ per checkpoint)"""
    return f"{home or get_home()}/snapshots"


def _ckpt_path(height, home=None):
    """directory of the checkpoint at `height`; int() sanitizes a peer-supplied height (no path traversal)"""
    return f"{_snap_dir(home)}/{int(height)}"


def list_checkpoint_heights(home=None):
    """persisted checkpoint heights on disk, ascending (ignores in-progress .tmp dirs)"""
    d = _snap_dir(home)
    if not os.path.isdir(d):
        return []
    heights = []
    for name in os.listdir(d):
        if name.endswith(".tmp"):
            continue
        try:
            heights.append(int(name))
        except ValueError:
            pass
    return sorted(heights)


def _prune_old_checkpoints(keep, home=None):
    """drop all but the newest `keep` checkpoints — every node deterministically re-captures the same
    ones, so old checkpoints are pure disk weight, not history worth keeping. keep<=0 disables pruning."""
    if keep <= 0:
        return
    for h in list_checkpoint_heights(home)[:-keep]:
        shutil.rmtree(_ckpt_path(h, home), ignore_errors=True)


def persist_checkpoint(height, block_hash, protocol, version, home=None, keep=2):
    """Build a snapshot of the CURRENT account state (== state@height when called at the incorporation
    of block `height`) and atomically persist manifest + chunks under snapshots/<height>/. Keeps the
    newest `keep` checkpoints. Returns the manifest. Correct by construction — never derives past state."""
    home = home or get_home()
    manifest, chunk_bytes = build_snapshot(height, block_hash, protocol, version, home=home)
    final = _ckpt_path(height, home)
    tmp = final + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp, exist_ok=True)
    with open(f"{tmp}/manifest.json", "wb") as f:
        f.write(codec.pack(manifest))
    for cid, cb in enumerate(chunk_bytes):
        with open(f"{tmp}/chunk_{cid}.bin", "wb") as f:
            f.write(cb)
    shutil.rmtree(final, ignore_errors=True)
    os.rename(tmp, final)                      # atomic publish (a partial write never becomes visible)
    _prune_old_checkpoints(keep, home)
    return manifest


def _checkpoint_is_canonical(height, home=None):
    """True iff the persisted checkpoint at `height` anchors to the block the CURRENT canonical chain
    has at that height (number->hash index compare). Only the boot-time sweep needs this: at runtime
    every persisted checkpoint is canonical BY CONSTRUCTION (see latest_final_checkpoint_height)."""
    manifest = load_checkpoint_manifest(height, home)
    if not isinstance(manifest, dict):
        return False
    return kv_ops.hash_by_number(height) == manifest.get("block_hash")


def latest_final_checkpoint_height(finalized_height, home=None):
    """the highest persisted checkpoint at/below finalized_height (safe to advertise/serve), or None.
    Canonical BY CONSTRUCTION — no runtime re-check needed: capture happens on the just-incorporated
    block, rollback drops reverted checkpoints (drop_checkpoints_above), a re-anchor wipes them all
    (adopt_new_identity), and sweep_noncanonical_checkpoints cleans pre-invariant disks at boot."""
    finals = [h for h in list_checkpoint_heights(home) if h <= int(finalized_height)]
    return finals[-1] if finals else None


def drop_all_checkpoints(home=None):
    """delete every persisted checkpoint, returning how many were dropped (identity-change wipe:
    checkpoints captured on an abandoned identity are statements about a dead chain)."""
    heights = list_checkpoint_heights(home)
    for h in heights:
        shutil.rmtree(_ckpt_path(h, home), ignore_errors=True)
    return len(heights)


def sweep_noncanonical_checkpoints(home=None):
    """BOOT hygiene: drop any persisted checkpoint whose anchor is not this node's canonical block at
    that height. With adopt_new_identity wiping checkpoints on every re-anchor and rollback dropping
    reverted ones, no new non-canonical checkpoint can come into existence — this cleans disks that
    predate that invariant. (A poisoned advertised checkpoint wedges a fresh joiner at birth: it
    bootstraps onto a chain no donor can extend — observed live at height 13000.) Returns the count."""
    dropped = 0
    for h in list_checkpoint_heights(home):
        if not _checkpoint_is_canonical(h, home):
            shutil.rmtree(_ckpt_path(h, home), ignore_errors=True)
            dropped += 1
    return dropped


def adopt_new_identity(logger=None, home=None):
    """LOCAL IDENTITY CHANGE — the root-cause invariant. When a node abandons its chain for another
    (snapshot re-anchor), every artifact DERIVED from the abandoned chain must die with it, atomically
    and by construction — not via per-artifact cleanup patches. import_snapshot has already replaced
    the carried consensus state wholesale (restore_snapshot_state drops + repopulates SNAPSHOT_DBS);
    this retires everything else that could still speak for the dead chain:
      - the non-carried LMDB sub-DBs (tx history, block locators, GC reverts) — the set is COMPUTED
        as all-minus-carried, so future sub-DBs are stale-safe by default,
      - the block-body segment store (orphaned fork bodies were the "donor knows my tip" bait),
      - our own persisted checkpoints (captured on the abandoned identity — the exact poison that
        wedged a fresh joiner at 13000).
    After this returns, the node's disk makes no statement the new identity does not vouch for.

    BLOCK BODIES ARE THE EXCEPTION, AND THE INVARIANT STILL HOLDS. A body is keyed by its hash and the
    hash covers its content, so a body whose hash sits on the adopted chain IS a statement the new
    identity vouches for — byte for byte. Most of a re-anchoring node's bodies are exactly that: the
    canonical chain below the fork point, common to both sides. Wiping them made every wedge recovery an
    archive truncation (2026-08-17: history 0->49735, then ->56735, on a node nothing had pruned). So the
    locators and segments are KEPT here and reconciled by loops/core_loop against the adopted chain via
    ops/canonical_restore: canonical bodies stay referenced, fork bodies are unreferenced (the "donor knows
    my tip" bait was fork bodies, and they still go), and missing canonical bodies are fetched. Until that
    reconcile runs, a stale locator can only ever resolve to a body that verifies against its own hash."""
    kv_ops.wipe_non_carried_dbs()          # keeps block_loc — see there
    dropped = drop_all_checkpoints(home)
    if logger:
        logger.warning("Adopted new chain identity: wiped tx history and local indexes and "
                       f"{dropped} checkpoint(s) of the abandoned chain; block bodies retained for "
                       "canonical reconcile")


def load_checkpoint_manifest(height, home=None):
    """the persisted manifest of checkpoint `height` (served over /get_snapshot_manifest and advertised in
    /status), or None if absent. Fetchers re-verify its self-hash, so no trust rides on this read."""
    p = f"{_ckpt_path(height, home)}/manifest.json"
    if not os.path.isfile(p):
        return None
    with open(p, "rb") as f:
        return codec.unpack(f.read())


def migrate_checkpoint_hashes(logger=None, home=None):
    """One-time, idempotent boot migration: rewrite each on-disk checkpoint manifest whose stored
    `snapshot_hash` no longer equals manifest_hash() under the CURRENT formula (e.g. after `version` was
    dropped from the hashed identity). CHEAP — the payload + chunks are unchanged, only the stored hash
    field is corrected — so a node that just updated to a new manifest_hash keeps SERVING its existing
    checkpoints (and reaching agree_snapshot quorum with peers) instead of having them rejected by the
    self-hash gate (import_snapshot / snapshot_manifest) until the next CHECKPOINT_INTERVAL rebuild. Never
    fatal: a bad manifest is skipped; a stale checkpoint costs a donor slot, never a block."""
    fixed = dropped = 0
    try:
        heights = list_checkpoint_heights(home)
    except Exception:
        return 0
    for h in heights:
        try:
            m = load_checkpoint_manifest(h, home)
            if not isinstance(m, dict):
                continue
            # FORMAT CHECK FIRST. A pre-canonical manifest can still be SELF-CONSISTENT (its stored hash
            # matches manifest_hash, which does not cover the payload format), so checking the hash first
            # and `continue`-ing would leave it in place forever — observed live: a peer kept advertising a
            # pre-canonical checkpoint after the upgrade, which is exactly the identity no other node
            # reproduces. Drop on format, THEN consider re-stamping.
            if not m.get("state_digest") or m.get("payload") != "canonical-v1":
                shutil.rmtree(_ckpt_path(h, home), ignore_errors=True)
                dropped += 1
                continue
            correct = manifest_hash(m)          # reads only the core keys — independent of m's stored hash/version
            if m.get("snapshot_hash") == correct:
                continue
            m["snapshot_hash"] = correct
            path = f"{_ckpt_path(h, home)}/manifest.json"
            tmp = path + ".tmp"
            with open(tmp, "wb") as f:
                f.write(codec.pack(m))
            os.replace(tmp, path)               # atomic: a partial rewrite never becomes visible
            fixed += 1
        except Exception:
            continue
    if (fixed or dropped) and logger:
        logger.warning(f"Checkpoint manifest migration: {fixed} re-stamped to the current snapshot-identity "
                       f"formula, {dropped} dropped (predate the payload digest; will rebuild)")
    return fixed


def load_checkpoint_chunk(height, cid, home=None):
    """raw bytes of one persisted chunk (served verbatim to joiners over /get_snapshot_chunk), or None if
    missing. int() on the peer-supplied cid (like height in _ckpt_path) forecloses path traversal."""
    p = f"{_ckpt_path(height, home)}/chunk_{int(cid)}.bin"
    if not os.path.isfile(p):
        return None
    with open(p, "rb") as f:
        return f.read()


def drop_checkpoints_above(height, home=None):
    """On rollback: discard checkpoints whose height exceeds the new tip — they may reflect a state
    that is being reverted. (Advertised checkpoints are always finalized, so this only ever removes
    not-yet-final ones, keeping the on-disk set consistent with the chain.)"""
    for h in list_checkpoint_heights(home):
        if h > int(height):
            shutil.rmtree(_ckpt_path(h, home), ignore_errors=True)
