import json
import os
import time

from ops import codec
import aiohttp
from .account_ops import get_bonded_registry, get_open_registry, fetch_totals, get_account
from config import get_timestamp_seconds, get_config, hostport
from .data_ops import average, get_home, is_hex_hash
from hashing import blake2b_hash_link, blake2b_hash
from signatures import sign as _sign_message, verify as _verify_message, unhex as _unhex, verify_with_key as _verify_with_key
from .address_ops import make_address
from . import kv_ops
from . import segment_store
from .mining_ops import (select_producer_two_lane, lane_of, epoch_of, compute_beacon,
                         total_bonded_shares, block_fork_weight, beacon_commitment)
from protocol import (CHAIN_ID, LATE_TX_SLOT, REWARD_WINDOW, BASE_SUBSIDY, GENESIS_BEACON, EPOCH_LENGTH,

                      B_MIN, TREASURY_GENESIS, BOND_ELASTIC_MULT_BPS, BLOCK_TIMESTAMP_DRIFT)
from protocol import CHAIN_GENERATION, GENESIS_TIMESTAMP, DOMAIN_BLOCKSIG
import zstandard as zstd

# Block bodies are stored as zstd(codec(block)) (#14) — ops/codec.py is a compact portable JSON
# container (it replaced msgpack, which cannot hold >64-bit ints), and zstd recovers the ~2x redundancy
# of hex signature/pubkey strings — important once post-quantum (ML-DSA) sigs bloat blocks. This is purely LOCAL/non-consensus (the block HASH is over
# canonical_bytes, never the stored file), so it can change with no fork. Genesis is also stored
# this way (genesis.make_genesis calls save_block).
# python-zstandard's ZstdCompressor/ZstdDecompressor are NOT thread-safe — a single instance shared across
# the node's threads (mining, peer sync, consensus, API disk-reads) corrupts memory and SEGVs backend_c.so.
# Give each thread its OWN context (cheap; reused within the thread, which is safe).
import threading as _threading
_zstd_tls = _threading.local()

def _zc():
    c = getattr(_zstd_tls, "c", None)
    if c is None:
        c = _zstd_tls.c = zstd.ZstdCompressor(level=3)
    return c

def _zd():
    d = getattr(_zstd_tls, "d", None)
    if d is None:
        d = _zstd_tls.d = zstd.ZstdDecompressor()
    return d


def _pack_block(block) -> bytes:
    """local zstd(codec) block-body encoding — non-consensus, see module note (#14)."""
    return _zc().compress(codec.pack(block))


def _unpack_block(raw: bytes):
    """inverse of _pack_block for locally-stored (trusted) block files."""
    return codec.unpack(_zd().decompress(raw))


# Bounded decompress for the zstd block-sync WIRE payload (get_blocks_after/before). max_output_size caps a
# decompression bomb from an untrusted peer (a tiny frame that expands to gigabytes); a full sync batch of
# real data is a few MB (SYNC_BATCH_BYTES bounds the serve side), so 64 MiB is a generous ceiling.
_ZSTD_WIRE_MAX = max(64 << 20, (__import__("protocol").MAX_INLINE_TX_BYTES * 2) + (64 << 20))

# Block-sync batch bounds, shared by the serve side (nado.py blocks_after/before: hard count cap + byte
# budget so a fat-block batch stays far under the client's _ZSTD_WIRE_MAX bomb cap) and the pull side
# (core_loop emergency sync asks for SYNC_BATCH_MAX; an old peer capped at 100 simply returns fewer —
# the puller never assumes a full batch). Mostly-empty ML-DSA blocks are ~7 KB, so 500 is ~3.5 MB typical.
SYNC_BATCH_MAX = 500
# RAISED for inline settle proofs: a single block can now carry a ~120 MiB proof, so a batch byte budget of
# 8 MiB would refuse to serve the very block that matters. See protocol.MAX_INLINE_TX_BYTES.
SYNC_BATCH_BYTES = max(8 << 20, __import__("protocol").MAX_INLINE_TX_BYTES + (8 << 20))

# Hard cap on the RAW (still-compressed) bytes we will buffer from a peer's block-sync response before
# decoding. The serve side bounds a batch to SYNC_BATCH_BYTES compressed; 2x that is generous headroom for
# framing while still stopping a hostile donor from streaming multi-GB into response.read() (pre-decode OOM,
# which _ZSTD_WIRE_MAX does NOT prevent — it only bounds the DECOMPRESSED side of an already-buffered body).
_SYNC_WIRE_CAP = 2 * SYNC_BATCH_BYTES


def _unpack_wire(body: bytes):
    """decode a peer's zstd block-sync wire payload under the decompression-bomb cap (_ZSTD_WIRE_MAX above).
    Uses the STREAMING bounded decompress: ZstdDecompressor.decompress(max_output_size=...) ignores that
    cap whenever the frame declares its content size (nado's compressor does), allocating the declared
    size up front — so a tiny frame claiming gigabytes would OOM us. Streaming bounds peak allocation."""
    from ops.net_ops import bounded_zstd_decompress
    return codec.unpack(bounded_zstd_decompress(body, _ZSTD_WIRE_MAX))



def bond_elastic_mult_bps() -> int:
    """Bond-elastic emission multiplier in basis points (super hard money — doc/bond-elastic-emission.md).
    The more the network bonds (ratio r = bonded / total_supply), the less is minted; combined with fee
    destruction this makes NADO net-deflationary under usage, with a perpetual tail so security never dies.

    Reads COMMITTED state (bonded registry + cumulative totals). This is deterministic for the SAME reason
    verify_block already recomputes cumulative_weight from live get_bonded_registry(): during sequential
    incorporation the committed state IS the block's parent state, and a snapshot node carries full state
    as-of its checkpoint — so every node type computes the identical multiplier. Integer-only (a runtime
    float could fork on last-ULP differences); the curve lives in the hardcoded BOND_ELASTIC_MULT_BPS table."""
    bonded = total_bonded_shares(get_bonded_registry()) * B_MIN
    t = fetch_totals() or {}
    supply = TREASURY_GENESIS + t.get("produced", 0) - t.get("fees", 0)
    if supply <= 0 or bonded <= 0:
        return BOND_ELASTIC_MULT_BPS[0]                 # r=0 -> full emission (bootstrap / genesis)
    pct = (bonded * 100) // supply
    return BOND_ELASTIC_MULT_BPS[min(100, pct)]


def get_block_reward():
    """FLAT base subsidy scaled by the BOND-ELASTIC multiplier — super hard money (doc/bond-elastic-emission.md).

        reward = BASE_SUBSIDY * m(bonded_ratio)          # m in (~0.24, 1], integer bps

    NO fee-weighted upside and NO ceiling. Fees are DESTROYED, so an emission that rose with fees would mint
    MORE exactly when more is being burned — softening the deflation. Flat mint + fee burn + bond suppression
    is strictly harder money. Because m <= 1:
        MAX emission/block = BASE_SUBSIDY (0.1 NADO, at bonded ratio 0),
        MIN emission/block = m_min * BASE_SUBSIDY (~0.024 NADO) — the perpetual tail; production never
        drops to zero, so there is no security cliff (and no hard cap).
    Deterministic: bond_elastic_mult_bps() reads committed parent state, the same basis verify_block already
    uses to recompute cumulative_weight, so full and snapshot/pruned nodes agree."""
    return BASE_SUBSIDY * bond_elastic_mult_bps() // 10000


def valid_block_timestamp(new_block):
    """Consensus gate: a block's timestamp may lie at most BLOCK_TIMESTAMP_DRIFT seconds in the
    FUTURE of the local clock. That is the ONLY timestamp rule — block_timestamp sits OUTSIDE the
    hash preimage (construct_block hashes it as None), so a producer can stamp wall-clock without
    changing the block hash. The drift window exists because clocks skew between HONEST nodes: with
    zero tolerance, a producer 1 s ahead of a validator got its block rejected, and the production
    clamp (max(now, parent_ts)) propagated one fast clock's stamp to every following producer —
    "Invalid block timestamp" with no attacker anywhere."""
    new_timestamp = new_block["block_timestamp"]
    if new_timestamp > get_timestamp_seconds() + BLOCK_TIMESTAMP_DRIFT:
        return False
    else:
        return True


def _lands_flexibly(transaction, block_number=None):
    """True if a tx has NO landing-block-dependent protocol timing, so it may be included in ANY block in its
    [min_block, max_block] window (a plain EXPIRY window) instead of one exact height. Value transfers, `blob`
    (exec-layer, applied in L1 order regardless of which block), bridge in/out, and `dividend_withdraw` (a
    fee-exempt, at-most-once, Merkle-proof-against-the-SETTLED-root claim — the proof stays valid at any later
    height since settlement is final, so pinning it to one block only made it expire and re-gossip-flood
    "Target block too low") simply apply when included. Everything else — epoch-timed RANDAO
    (commit/reveal/attest), release-timed bond/unbond, PoW-anchored register/msgkey, settle, governance —
    keeps EXACT landing so its timing invariants hold. max_block still bounds the tx's life (mempool gate:
    tip < max_block < tip + TX_LANDING_WINDOW), so an unincluded tx still expires and can't be replayed."""
    # is_address(), NOT startswith(ADDRESS_PREFIX). The prefix is gone at betanet-14, and an empty prefix
    # makes startswith() true for EVERY string — bond, register, attest and settle would all be classified
    # flexibly-landing and quietly lose the exact-landing timing invariant they depend on. It would not
    # raise; it would just change consensus. The sniff was never a test anyway: "mldsa44" + garbage passed.
    from ops.address_ops import is_address
    r = transaction.get("recipient")
    # WINDOWED DUTY (DUTY_WINDOW_ACTIVATION, 2026-08-19): a duty tx that CARRIES min_block lands
    # flexibly in [min_block, max_block]. Every duty timing rule binds to max_block — attest epoch is
    # tb // EPOCH_LENGTH, commit targets epoch_of(tb)+2, the reveal window asserts lo <= tb <= hi —
    # never to the landing height, so any landing at or below max_block preserves the exact same
    # semantics while removing the landing cliff that seeded every remaining organic fork (a producer
    # including its own duty one gossip-hop before the rest of the fleet had it). LEGACY duties carry
    # no min_block and keep EXACT landing below — historical replay is byte-identical.
    if r == "duty" and "min_block" in transaction:
        return True
    # `faucet` BELONGS HERE and was simply missed when the reserved recipient was added. A donation is the
    # same shape as a bridge deposit — validate_transaction checks only "amount > 0" and "fee >= MIN_TX_FEE"
    # — so it carries no landing-block-dependent timing whatsoever. Left out, it took the EXACT-landing
    # branch below and was includable only in the single block numbered exactly max_block, so a donation
    # sat in the mempool and expired unmined. Observed on betanet-3: a faucet tx pending across 47 blocks,
    # validating cleanly at every height (no exclusion logged) and never selected, which is precisely the
    # signature of exact-landing on a tx nobody targets exactly. It is also part of why the faucet has
    # never held a balance on any generation.
    # `auth` (account authentication, doc/key-rotation.md) likewise carries no landing-height timing of its
    # own: its rules (version, policy, freeze, pending effective = landing height + AUTH_DELAY) are checked
    # by validate_transaction at whatever height it lands, identically on every node.
    # The four TPM enrolment messages (doc/tpm-attestation-without-a-ca.md) land flexibly, and leaving them
    # out reproduced the faucet bug above exactly: 12 tpm_enrol transactions sat in the mempool validating
    # cleanly at every height and never being selected, because each was includable only in the one block
    # numbered exactly its max_block. The client, seeing nothing land, resubmitted every ten seconds.
    #
    # They carry no landing-height timing that flexible landing would break. Every ordering rule the
    # exchange depends on is a comparison against the height a message ACTUALLY landed at — a challenge
    # after the enrolment, a commitment after every challenge, a reveal after the commitment — so it holds
    # whatever block each lands in, and every node evaluates it against the same landing height. The
    # challenger draw is likewise a function of the landing height, so it too is identical on every node.
    # What would NOT be safe is an exact-landing message whose timing bound was computed from max_block
    # and then applied at a different height; there is no such rule here.
    if (r in ("blob", "bridge", "bridge_withdraw", "dividend_withdraw", "faucet", "auth",
              "tpm_enrol", "tpm_challenge", "tpm_commit", "tpm_reveal", "tpm_ready") or is_address(r)):
        return True
    # A PAYMENT TO A MULTISIG ACCOUNT is a value transfer like any other, but is_address() deliberately refuses the
    # MSIG_PREFIX, so it took the exact-landing branch and — like the faucet above — was includable only in the one
    # block numbered exactly its max_block: a shared account could not be funded by an ordinary transfer (found by the
    # scheme-wallet walk, 2026-11-04: accepted into every mempool, never mined). From MSIG_PAY_FLEXIBLE_HEIGHT it lands
    # in [min_block, max_block]; below it the old classification stands so history replays. INVARIANT: both callers
    # (match_transactions_target, check_target_match) pass the block number, so producer and verifier agree.
    from protocol import MSIG_PREFIX, MSIG_PAY_FLEXIBLE_HEIGHT
    from ops.address_ops import validate_address
    return (block_number is not None and int(block_number) >= MSIG_PAY_FLEXIBLE_HEIGHT and isinstance(r, str)
            and bool(MSIG_PREFIX) and r.startswith(MSIG_PREFIX) and validate_address(r, allow_reserved=False))


def lands_in_slot(transaction, block_number) -> bool:
    """May WE BUILD this flexibly-landing tx into block_number? At its min_block, then every LATE_TX_SLOT blocks after
    it; at any height once no further slot is left before max_block (waiting may cost a tx blocks, never its life).

    WHY SLOTS (measured 2026-12-22 on the relay's fork_diffs, 128 split seeds in 9 days): 97 differed by exactly ONE tx,
    nearly always a duty that reached the fleet after its window had opened. Such a tx was eligible at every height, so
    every slot boundary it arrived on was a coin toss between two blocks. Three rules tried to settle that from what a
    node had SEEN: a one-slot arrival hold (09-13, 12-17) only moved the boundary by a slot, and a majority of same-tip
    peers (12-19) gave each node a different answer because each counts a different set of peers; it even split on-time
    txs the whole fleet held (785303, 788425).
    INVARIANT: this reads the signed tx and the height, NOTHING ELSE: no arrival time, no peer answers, no clock. Two
    nodes holding the same tx then always agree, and a late tx can only split the fleet when it arrives in the one slot
    in LATE_TX_SLOT where it lands. Counted from the tx's own min_block, so late txs do not pile into one block."""
    lo, hi, h = int(transaction.get("min_block", 0)), int(transaction["max_block"]), int(block_number)
    if not lo <= h <= hi:
        return False
    past = (h - lo) % LATE_TX_SLOT
    return past == 0 or h - past + LATE_TX_SLOT > hi


def check_target_match(transaction_list, block_number, logger):
    """Verification-side gate: EVERY transaction in the block must target exactly this block number
    (max_block binds a tx to one height, so it cannot be replayed into a different block).
    Fails CLOSED — a malformed transaction returns False, never a pass."""
    try:
        for transaction in transaction_list:
            tb = transaction["max_block"]
            if _lands_flexibly(transaction, block_number):
                # eligible window [min_block, max_block] (see match_transactions_target): too-early is as
                # invalid as expired, so no producer can front-run a tx before it has propagated.
                if block_number < transaction.get("min_block", 0) or block_number > tb:
                    return False
            elif tb != block_number:             # timing-critical: must land at exactly max_block
                return False
        return True
    except Exception as e:
        logger.error(f"Error when checking transaction target block: {e}")
        return False


def match_transactions_target(transaction_list, block_number, logger):
    """Producer-side pool filter — the assembly mirror of check_target_match: keep only txs targeting
    this block number, drop duplicate reserved txs and cap blobs to the per-block byte budget, i.e.
    pre-apply everything verify_block will enforce so an honest producer never assembles a block its
    peers must reject. False on error."""
    try:
        from ops import kv_ops
        matched_txs = []
        seen = set()

        for transaction in transaction_list:
            # PER-TX containment: one malformed tx (non-int max/min_block etc.) must SKIP, never abort
            # the whole match — an aborted match (False) empties/refuses the ENTIRE candidate, so a
            # single poison mempool tx would otherwise halt production on every node that holds it.
            # (validate_transaction now rejects malformed min_block at admission; this is the belt.)
            try:
                tb = transaction["max_block"]
                txid = transaction.get("txid")
                # AT-MOST-ONCE (2026-07): never re-select a txid already mined (in the on-chain tx-index) or
                # already picked for THIS candidate. A flexibly-landing tx is otherwise eligible for every
                # block up to its max_block; without this it was re-included (and re-applied) each block —
                # the bridge-deposit double-credit. verify_block enforces the same rule for remote blocks.
                if txid in seen or kv_ops.tx_get(txid) is not None:
                    continue
                if _lands_flexibly(transaction, block_number):
                    # INCLUSION DELAY: a flexibly-landing tx becomes eligible only from its sender-set
                    # min_block (default 0). Set to submit_tip + a couple blocks by wallets, this guarantees
                    # the tx has gossiped to EVERY producer before any of them may include it — so all nodes
                    # hold the identical mature tx set at each height and build byte-identical blocks (the
                    # deterministic fast-forward then always hits). min_block is in the signed txid, so every
                    # node agrees on the eligibility window; absent -> 0 keeps historical blocks valid.
                    # A tx that missed min_block waits for its next slot (lands_in_slot): builder policy only.
                    if lands_in_slot(transaction, block_number):
                        matched_txs.append(transaction)
                        seen.add(txid)
                elif tb == block_number:             # timing-critical: exact landing
                    matched_txs.append(transaction)
                    seen.add(txid)
            except Exception as e:
                logger.error(f"Skipping malformed pool tx during target match: {e}")
                continue

        # AUDIT FIX: drop duplicate reserved txs (e.g. two withdraws of one unbond, two heartbeats of
        # one epoch) so an honest producer never assembles a block verify_block would reject.
        from ops.transaction_ops import dedupe_reserved, cap_block_blobs, cap_block_budget
        # DA cap: keep blob txs only up to the per-block byte budget so the assembled block passes
        # assert_block_blob_cap (excess blobs wait for a later block). Then the block-wide budget
        # (from block 1): the same bound assert_block_budget enforces on every block validated.
        return cap_block_budget(cap_block_blobs(dedupe_reserved(matched_txs), logger), block_number, logger)
    except Exception as e:
        logger.error(f"Error when matching transactions to target block: {e}")
        return False


def derive_header(parent: dict, block_number: int) -> dict:
    """THE header fields every node derives for block `block_number` on top of `parent`, from committed parent state:
    {"creator", "reward", "block_weight", "lane", "open_n", "bonded_n", "eligible_n"}. creator is None when no lane has an
    eligible producer.

    ONE function for production (get_block_candidate), rebuild (CoreClient.rebuild_block) and verification
    (verify_block / validate_block_producer). Three hand-kept copies of this derivation halted the chain at 135625
    (2026-10-09): the draw input was switched to the epoch's frozen registry and the same variable fed the fork weight at
    production while verification weighed from the live registry.
    INVARIANT: the producer DRAW reads the registry frozen at the epoch's anchor (bonded_registry_for_epoch, behind the
    RANDAO gate); the fork WEIGHT reads the LIVE as-of-parent registry (withholding and the snapshot must not move
    fork-choice); the reward is get_block_reward(). Nothing else derives these."""
    epoch = epoch_of(block_number)
    beacon = epoch_beacon(epoch)
    open_registry = get_open_registry(epoch)
    bonded_registry = bonded_registry_for_epoch(epoch)
    eligible_bonded = randao_eligible_bonded(bonded_registry, epoch)
    creator = select_producer_two_lane(open_registry, eligible_bonded, beacon, slot=block_number)
    return {"creator": creator, "reward": get_block_reward(),
            "block_weight": block_fork_weight(get_bonded_registry(), block_number),
            "lane": lane_of(block_number, beacon), "open_n": len(open_registry),
            "bonded_n": len(bonded_registry), "eligible_n": len(eligible_bonded)}


def get_block_candidate(
        transaction_pool, logger, latest_block
):
    """Deterministically assemble the NEXT block on top of latest_block. Every honest node must
    build the IDENTICAL candidate from committed parent state: the two-lane draw (open registry +
    RANDAO-gated bonded registry under the epoch beacon) picks the SAME winner everywhere, the tx
    set is the pool subset targeting this height (deduped, blob-capped), and construct_block sorts
    by txid — so the network converges on one hash even when the winner is offline (win-offline).
    Only the timestamp is local (outside the hash preimage). Returns None when no lane has an
    eligible producer; the caller skips the slot."""
    block_number = latest_block["block_number"] + 1

    # S4.4 TWO-LANE: select the producer from the OPEN registry (registered+present, zero-coin) and
    # the BONDED registry (locked stake) per the lane this slot falls in (lane_of). The split is a
    # beacon permutation of slot indices, so the open lane is exactly OPEN_BPS of blocks regardless
    # of identity count (Sybil bound). Every node computes the SAME winner deterministically from
    # committed parent state and builds the identical block crediting the winner ADDRESS. block_ip
    # is set to the winner address so the hashed body is identical per node.
    hdr = derive_header(latest_block, block_number)
    winner = hdr["creator"]
    if winner is None:
        logger.error("No eligible producer (open+bonded empty / bonded slot skipped); skipping block")
        return None
    logger.info(f"Block {block_number} producer [{hdr['lane']} lane]: {winner} "
                f"(open:{hdr['open_n']} bonded:{hdr['eligible_n']}/{hdr['bonded_n']})")

    targeted_transactions = match_transactions_target(transaction_list=transaction_pool.copy(),
                                                      block_number=block_number,
                                                      logger=logger)

    block = construct_block(
        # Wall-clock, kept monotonic (>= parent). The old `parent + block_time` was anchored to the
        # genesis epoch, so block times drifted from real time (froze near genesis) — breaking the
        # explorer's dates + the since_last_block timing heuristic. valid_block_timestamp only requires
        # <= now, so this is safe.
        block_timestamp=max(get_timestamp_seconds(), latest_block["block_timestamp"]),
        block_number=block_number,
        parent_hash=latest_block["block_hash"],
        creator=winner,
        transaction_pool=targeted_transactions,
        block_reward=hdr["reward"],
        parent_cumulative_fees=latest_block.get("cumulative_fees", 0),
        parent_cumulative_weight=latest_block.get("cumulative_weight", 0),
        chain_id=CHAIN_ID,   # informational label on new blocks (not hashed); a rename shows up here
        block_weight=hdr["block_weight"],   # as derive_header: the LIVE as-of-parent registry, never the draw snapshot
    )
    return block


def recommended_fee(latest_block) -> int:
    """Integer mean fee of the TIP block's transactions (0 when it carried none) — the wallet fee
    hint served by /get_recommended_fee. Pure in-memory read of the caller's latest block: the old
    fee_over_blocks helper claimed a 250-block average but only ever re-read the tip's tx list 250
    times over, while ALSO re-loading block bodies from disk on every API call."""
    fees = [t["fee"] for t in latest_block.get("block_transactions", [])]
    return average(fees) if fees else 0


def _stamp_child(block):
    """Stamp the DERIVED child pointer onto a loaded block: child = the CANONICAL block at height+1
    (number->hash index). The old model persisted child_hash into the parent's stored body
    (update_child_in_latest_block rewrote the file), which the append-only segment store forbids —
    and deriving is strictly MORE reorg-correct: a stored pointer kept naming a rolled-back orphan
    until its replacement arrived, while the index always names the live canonical child (or None
    at the tip). The forward sync walk (/get_blocks_after) and the explorer read this field."""
    try:
        block["child_hash"] = kv_ops.hash_by_number(block["block_number"] + 1)
    except Exception:
        block["child_hash"] = None
    return block


def _load_body(block_hash: str):
    """Verified block dict from the segment store via the hash->locator index, or None. Every
    failure mode (no locator, deleted segment, crc/hash mismatch) is a clean miss."""
    loc = kv_ops.block_loc_get(block_hash)
    if loc is None:
        return None
    payload = segment_store.read(loc[0], loc[1], loc[2], block_hash)
    if payload is None:
        return None
    return _stamp_child(_unpack_block(payload))


def get_block(block):
    """return a block by its hash"""
    # SECURITY: `block` reaches here from the unauthenticated /get_block?hash= arg;
    # validate it is a real block hash so a malformed value can never resolve to a body
    # (also collapses the missing-vs-malformed responses into one 'not found').
    if not is_hex_hash(block):
        return False
    body = _load_body(block)
    return body if body is not None else False


def get_block_number(number):
    """block dict by HEIGHT via the number->hash index; False if unindexed, pruned, or unreadable."""
    try:
        block_hash = kv_ops.hash_by_number(number)
        if not block_hash:
            return False
        return get_block(block_hash)
    except Exception:
        return False


_GENESIS_HASH_CACHE = [None]


def genesis_hash_cached():
    """Block 0's hash, computed once per process — immutable for a running node (a reroll purges and
    restarts). None while genesis hasn't landed yet; callers treat a missing value as unknown, never as
    foreign. The single memo for /status and the peer loop (they used to keep one each)."""
    if _GENESIS_HASH_CACHE[0] is None:
        try:
            _GENESIS_HASH_CACHE[0] = get_block_hash_by_number(0)
        except Exception:
            return None
    return _GENESIS_HASH_CACHE[0]


def get_block_hash_by_number(number):
    """block hash for a block number from the block index, or None (no block-file read)."""
    try:
        return kv_ops.hash_by_number(number)
    except Exception:
        return None


def prune_tx_history_window(finalized_height: int, retention: int, logger) -> int:
    """ROLLING MODE, tx half: prune tx-history rows below `finalized_height - retention`.

    This is the term that dominates a busy node's disk at scale — bodies plateau under rolling mode but
    the tx history never did, so at 20 tx/block it is ~97% of a ten-year footprint (tools/sim_disk_growth.py).

    THE FLOOR IS THE WHOLE SAFETY ARGUMENT. The at-most-once replay guard reads this index, and a tx
    mined at H is unreplayable once the chain passes H + TX_LANDING_WINDOW (its max_block cannot reach
    further). So the retained window must exceed TX_LANDING_WINDOW, plus FINALITY_DEPTH because a reorg
    may re-apply blocks, plus margin. TX_HISTORY_MIN_RETENTION encodes that and is enforced here rather
    than trusted to config: an operator setting a small number must get a safe one, not a replay hole."""
    from protocol import TX_HISTORY_MIN_RETENTION
    keep = max(int(retention or 0), TX_HISTORY_MIN_RETENTION)
    cutoff = int(finalized_height) - keep
    if cutoff <= 0:
        return 0
    from ops import kv_ops
    n = kv_ops.prune_tx_history(cutoff)
    if n:
        logger.info(f"Rolling prune: dropped {n} tx-history row(s) below #{cutoff} "
                    f"(keeping {keep} blocks; floor {TX_HISTORY_MIN_RETENTION})")
    return n


def prune_block_bodies(finalized_height: int, retention: int, logger) -> int:
    """ROLLING MODE (doc/rolling-mode-and-da.md): unreference block BODIES (drop their segment-store
    locators) for FINALIZED heights older than the retention window, while KEEPING the number<->hash
    index (so the beacon/FFG hash lookbacks via get_block_hash_by_number still resolve) and STATE
    (never touched). Segment FILES are reclaimed wholesale once every body in them is unreferenced;
    blob-bearing bodies are copied forward into the active segment first (contract history).

    Correctness floor: the deepest consensus read of a historical BODY today is rollback, which
    re-reads bodies within FINALITY_DEPTH of the tip (the old get_block_reward lookback at
    tip-REWARD_WINDOW no longer exists — emission is flat * bond-elastic from committed state, and
    REWARD_WINDOW survives only as extra margin here). We NEVER prune within
    max(retention, REWARD_WINDOW+FINALITY_DEPTH+1) of the finalized height — even a misconfigured tiny
    `retention` cannot break a legal rollback. Returns the number of files pruned.

    Idempotent + incremental: a `pruned_below` watermark (meta) records the height under which bodies
    are already gone, so each call scans only the new delta; per-call work is capped so enabling this on
    a long chain never stalls the loop (the rest prunes on later ticks). Monotonic — finalized_height
    only rises and pruned heights are far below any rollback window, so bodies are never wrongly removed."""
    from protocol import (FINALITY_DEPTH, HISTORY_RETENTION_BLOCKS, POSW_ANCHOR_OFFSET, POSW_DIFF_TRAIL)
    retention = int(retention) if retention and int(retention) > 0 else HISTORY_RETENTION_BLOCKS
    # The v2 registration-difficulty read (ops/reg_difficulty) COUNTS registers in block BODIES over the
    # POSW_DIFF_TRAIL epochs before a register's anchor (max_block - POSW_ANCHOR_OFFSET). If a rolling node
    # prunes a body inside that window it UNDER-counts and derives a lower difficulty than archive nodes, so a
    # register carrying the lower-difficulty proof is valid on the rolling node yet rejected elsewhere -> the
    # node forks/wedges on any register-bearing block. Never prune within the whole read window (a hard
    # consensus floor, independent of the config'd retention).
    reg_diff_floor = POSW_ANCHOR_OFFSET + POSW_DIFF_TRAIL * EPOCH_LENGTH + FINALITY_DEPTH
    floor = max(REWARD_WINDOW + FINALITY_DEPTH + 1, reg_diff_floor)   # hard safety floor, independent of config
    eff_retention = max(retention, floor)
    prune_below = int(finalized_height) - eff_retention
    if prune_below <= 0:
        return 0
    start = kv_ops.meta_get_int("pruned_below", 0)
    if start >= prune_below:
        return 0
    end = min(prune_below, start + 4000)                      # bound per-call work (first enable on a long chain)
    pruned = 0
    kept_blob = 0
    for h in range(start, end):
        bh = kv_ops.hash_by_number(h)                         # index is kept -> still resolvable after prune
        if not bh:
            continue
        loc = kv_ops.block_loc_get(bh)
        if loc is None:
            continue                                          # already unreferenced
        # CONTRACT-DATA SAFETY (2026-07-11): the execution node reads `blob` payloads (contract
        # deploys/calls) DIRECTLY out of block bodies as it tails finalized blocks. If a blob-bearing
        # body is pruned before a lagging / cold-starting exec node consumes it, that contract data is
        # gone forever (the exec tail skips body-less blocks). So NEVER prune a body that carries a
        # blob tx — COPY IT FORWARD into the active segment instead (locator repoints, old segment is
        # unpinned), keeping the full contract history replayable while whole old segments still GC.
        # (Bodies are loaded only during pruning, which is incremental + bounded; blob blocks are rare.)
        try:
            body = load_block_from_hash(bh, logger)
            if body and any(t.get("recipient") == "blob" for t in body.get("block_transactions", [])):
                if loc[0] != segment_store.active_segment():   # already in the active segment -> nothing to do
                    payload = segment_store.read(loc[0], loc[1], loc[2], bh)
                    if payload is None:
                        continue                               # can't read it -> never touch it (fail-safe)
                    seg, off, ln = segment_store.append(bh, payload)
                    kv_ops.block_loc_put(bh, seg, off, ln)     # repoint; old segment's live count drops
                kept_blob += 1
                continue
        except Exception:
            continue                                           # can't inspect it -> never delete it (fail-safe)
        if kv_ops.block_loc_del(bh):
            pruned += 1
    kv_ops.meta_set_int("pruned_below", end)                  # advance past gap heights too (idempotent, monotonic)
    # WHOLE-SEGMENT GC: a segment whose live-locator count reached zero holds only unreferenced
    # garbage — reclaim the file. The ACTIVE segment is never deleted (segment_store refuses).
    reclaimed = 0
    try:
        active = segment_store.active_segment()
        live = kv_ops.seg_live_counts()                       # segments with >0 live locators
        for name in os.listdir(f"{get_home()}/blocks"):
            if not (name.startswith("seg-") and name.endswith(".dat")):
                continue
            seg = int(name[4:-4], 16)
            if seg != active and live.get(seg, 0) == 0 and segment_store.delete_segment(seg):
                reclaimed += 1
    except Exception as e:
        logger.warning(f"prune: segment GC pass failed (non-fatal): {e}")
    # Keep the earliest-block pointer at the earliest RETAINED body (height `end`, which is NOT pruned), so
    # get_block_ends_info never loads a pruned body (which returns False and 403s /status).
    neh = kv_ops.hash_by_number(end)
    if neh:
        try:
            _update_block_ends({"earliest_block": neh}, logger=logger)
        except Exception as e:
            logger.warning(f"prune: earliest-pointer update failed: {e}")
    if pruned or kept_blob or reclaimed:
        logger.info(f"Rolling mode: unreferenced {pruned} block bodies below height {end} "
                    f"(retention {eff_retention}, finalized {finalized_height}); carried {kept_blob} "
                    f"blob-bearing bodies forward (contract history); reclaimed {reclaimed} dead "
                    f"segment file(s); all indexes + state kept.")
    return pruned


def epoch_beacon(epoch):
    """Per-epoch, grind-resistant selection beacon (S4.3).

    Epochs 0-1 use the fixed GENESIS_BEACON (no finalized prior epoch exists yet). For epoch>=2
    the beacon chains GENESIS_BEACON with the hash of the FIRST block of the immediately-preceding
    epoch ((epoch-1)*EPOCH_LENGTH) -- a block that is >= EPOCH_LENGTH blocks behind the first slot
    this beacon governs, so it is deeply finalized and is NOT the grindable parent hash (audit M6).
    The per-slot rotation comes from select_producer hashing [beacon, slot].

    INVARIANT: max_rollbacks < FINALITY_DEPTH < EPOCH_LENGTH (enforced in memserver, #17 step 1), so
    the anchor block is FINALIZED before any epoch it governs goes live and can never be reorged out
    from under that epoch (otherwise the whole epoch's winners would flip). The full on-chain
    commit-reveal RANDAO (mining_ops.compute_beacon over revealed secrets) is the hardening step.

    FAIL-LOUD (#18 step 4): the old code SILENTLY substituted GENESIS_BEACON when the anchor was
    missing locally. That is a consensus split — a node lacking the (finalized) anchor would draw a
    DIFFERENT producer set for the whole epoch than synced nodes. Since finality guarantees the anchor
    exists for any node properly synced past it, a missing anchor means THIS node is not adequately
    synced; we now RAISE instead of substituting, so the block is skipped (the caller resyncs) rather
    than the node forking onto a divergent beacon."""
    if epoch < 2:
        return GENESIS_BEACON  # genuinely no finalized prior epoch yet (not a fallback)
    anchor = get_block_hash_by_number((epoch - 1) * EPOCH_LENGTH)
    if not anchor:
        raise ValueError(
            f"epoch_beacon: finalized anchor block #{(epoch - 1) * EPOCH_LENGTH} for epoch {epoch} is "
            f"missing locally — refusing to substitute GENESIS_BEACON (would fork the producer set); "
            f"this node must resync")
    # COMMIT-REVEAL RANDAO (#7 step 7): mix the finalized anchor with the bonded validators' REVEALED
    # secrets for this epoch, so no single anchor-producer controls the beacon. Secrets are committed
    # in epoch E-2 and revealed in E-1's FINALIZED window (validation bounds the reveal's max_block
    # to <= E*EPOCH_LENGTH - FINALITY_DEPTH - 1), so they are immutable when this beacon is first needed
    # (block E*EPOCH_LENGTH) -> deterministic + grind-resistant. With zero reveals the beacon falls back
    # to the anchor-only value (liveness); compute_beacon re-sorts, so input order is irrelevant.
    secrets = kv_ops.reveals_for_epoch(epoch)
    return compute_beacon(GENESIS_BEACON, [anchor] + secrets)


def bonded_registry_for_epoch(epoch: int) -> dict:
    """The bonded registry epoch `epoch`'s producer draw and duty committee read. From epoch 2 it is the registry
    FROZEN by the epoch's anchor block (epoch - 1) * EPOCH_LENGTH (kv_ops.regsnap_put, written in incorporate_block) —
    the same block the epoch's beacon is anchored on — so a bond landing after the anchor cannot move that epoch's
    draw. Epochs 0-1 read the live registry (epoch 1's anchor is genesis, which writes no row).
    FAIL-LOUD like epoch_beacon: a missing row from epoch 2 means this node has not applied the anchor block, and
    substituting the live registry would draw a different set than synced nodes.
    INVARIANT: block production, block verification and the duty committee all read the registry through this."""
    e = int(epoch)
    # REGISTRY_SNAPSHOT_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): `(e - 1) * EPOCH_LENGTH < 1` cannot hold
    # for e >= 2, so `e < 2` alone decides — and must keep matching incorporate_block's `_bn >= 1` anchor test.
    if e < 2:
        return get_bonded_registry()
    snap = kv_ops.regsnap_get(e)
    if snap is None:
        raise RuntimeError(f"registry snapshot for epoch {e} missing (anchor block {(e - 1) * EPOCH_LENGTH} not applied)")
    return snap


# memo for randao_eligible_bonded: {(epoch, sorted-secrets-tuple): {opened commitments}} — reveals
# for an epoch are FINALIZED before its first slot (reveal window ends EPOCH_LENGTH*E - FINALITY_DEPTH - 1),
# so during epoch E the set is immutable; keying by the secret tuple makes the memo self-correcting
# anyway (an E-1 reorg that removes a reveal changes the key). Bounded to one entry.
_randao_elig_memo = {}


def randao_eligible_bonded(bonded_registry: dict, epoch: int) -> dict:
    """RANDAO participation gate for the bonded-lane producer draw (consensus). With
    RANDAO_ENFORCED off (current policy — see protocol.py), revealing is OPTIONAL and this is a
    pass-through: the draw runs over the FULL bonded registry, and reveals only strengthen the
    beacon when someone chooses to contribute.

    When RANDAO_ENFORCED is on, epoch E only admits bonded identities that REVEALED their
    committed secret for E — no reveal, no production rights that epoch (the withholding penalty
    the RANDAO design deferred: the last revealer's 1-bit reveal/withhold choice then forfeits an
    epoch of bonded rewards instead of being free). Deterministic: reveals/commits are committed
    parent state, finalized before epoch E begins, so every node filters identically at any time
    (replay included). Epochs 0-1 are exempt (no commit window exists for them — validation
    requires target_epoch >= 2). An ALL-withheld epoch filters to {} which
    select_producer_two_lane treats as an empty bonded lane -> open-lane fallback: liveness is
    never at stake. FFG/settlement/treasury quorums intentionally stay on the FULL registry —
    finality must not hinge on beacon participation. Fork weight (block_fork_weight) also stays on
    the FULL registry, else withholding would manipulate fork-choice."""
    from protocol import RANDAO_ENFORCED
    if not RANDAO_ENFORCED or epoch < 2 or not bonded_registry:
        return bonded_registry
    secrets = tuple(sorted(kv_ops.reveals_for_epoch(epoch)))
    memo_key = (epoch, secrets)
    revealed = _randao_elig_memo.get(memo_key)
    if revealed is None:
        revealed = {beacon_commitment(s) for s in secrets}
        _randao_elig_memo.clear()
        _randao_elig_memo[memo_key] = revealed
    return {a: info for a, info in bonded_registry.items()
            if kv_ops.commit_get(a, epoch) in revealed}


# duty-committee cache: one ((env, write_generation, epoch), committee) tuple — same discipline
# as the registry caches (GIL-atomic single slot; any commit invalidates; in-txn reads bypass).
_duty_committee_cache = [None]


def duty_committee_for_epoch(epoch: int) -> dict:
    """{address: seats} for epoch `epoch`'s duty committee, from committed state: the bonded
    registry + epoch_beacon(epoch) (fixed before the epoch starts, grind-resistant — the same
    anchor producer selection uses). Raises like epoch_beacon when the anchor is missing (an
    under-synced node must not derive a divergent committee). Cached per committed-write
    generation + epoch."""
    from ops.mining_ops import duty_committee
    if kv_ops.in_write_txn():
        return duty_committee(bonded_registry_for_epoch(epoch), epoch_beacon(epoch), epoch)
    key = (kv_ops.env_path(), kv_ops.write_generation(), int(epoch))
    entry = _duty_committee_cache[0]
    if entry is None or entry[0] != key:
        entry = (key, duty_committee(bonded_registry_for_epoch(epoch), epoch_beacon(epoch), epoch))
        _duty_committee_cache[0] = entry
    return dict(entry[1])


# /mining_status lane totals, memoized per (env, committed-write generation, epoch): the wallet polls this
# ~4/s through the relay and every call summed open_shares over the whole open registry (1,125 entries)
# on top of get_open_registry's own per-block rebuild — 17 % of relay GIL time (py-spy, 2026-09-06). The
# address-specific part is two dict lookups, so only the lane totals are cached. Single slot + lock, the
# _open_reg_cache pattern (e2396baf).
_ms_lanes_cache = [None]
_ms_lanes_lock = _threading.Lock()


def _mining_status_lanes(epoch):
    from .mining_ops import open_shares, open_weight, selection_shares, bond_ramp_weight

    # apply the producer-selection ramp to the DISPLAY weights too, so a freshly-bonded miner's "expected
    # time to mine" honestly reflects that its bonded weight ramps up over BOND_RAMP_EPOCHS (consensus draw
    # is the source of truth; this just keeps the estimate consistent with it).
    def _bwt(info):
        """display-side bonded weight: selection shares with the bond-age ramp applied (mirrors the consensus draw)"""
        return bond_ramp_weight(selection_shares(info["bonded"], info.get("fidelity")),
                                info.get("bond_since"), epoch)

    key = (kv_ops.env_path(), kv_ops.write_generation(), epoch)
    entry = _ms_lanes_cache[0]
    if entry is None or entry[0] != key:
        with _ms_lanes_lock:
            entry = _ms_lanes_cache[0]
            if entry is None or entry[0] != key:
                beacon = epoch_beacon(epoch)
                open_reg = get_open_registry(epoch)
                # DISPLAY MIRRORS THE DRAW: the wallet's "expected time to mine" and lane totals go through the same
                # registry functions the consensus draw calls (mining_ops.bonded_producer_registry /
                # open_lane_draw_registry), never a re-derivation at this call site.
                from .mining_ops import bonded_producer_registry
                bonded_reg = bonded_producer_registry(bonded_registry_for_epoch(epoch), open_reg, epoch * EPOCH_LENGTH)
                from .mining_ops import open_lane_draw_registry
                open_draw = open_lane_draw_registry(open_reg, epoch * EPOCH_LENGTH)
                # mining_ops.open_weight: THE draw's weight, seasoning included (protocol.PHONE_KEY_SEASON_HEIGHT)
                total_open = sum(open_weight(i, epoch) for i in open_draw.values())
                total_bonded = sum(_bwt(i) for i in bonded_reg.values())
                entry = (key, beacon, open_reg, bonded_reg, total_open, total_bonded)
                _ms_lanes_cache[0] = entry
    _, beacon, open_reg, bonded_reg, total_open, total_bonded = entry
    return beacon, open_reg, bonded_reg, total_open, total_bonded, _bwt, open_shares


def mining_status(address, latest_block_number, block_time):
    """Two-lane mining snapshot for the wallet's 'expected time to mine' + selection visualization.
    Pure read of committed state. Weights are integer/deterministic; the time ESTIMATE uses floats
    (display only, never consensus). For the slot after the tip: reports the lane split, each lane's
    total weight + size, and `address`'s open/bonded weight, then derives expected blocks/seconds
    between wins from this identity's share of each lane."""
    from protocol import K_OPEN
    next_block = latest_block_number + 1
    epoch = epoch_of(next_block)
    beacon, open_reg, bonded_reg, total_open, total_bonded, _bwt, open_shares = _mining_status_lanes(epoch)
    from .mining_ops import open_lane_draw_registry
    _open_draw = open_lane_draw_registry(open_reg, next_block)
    my_open = open_shares(open_reg[address]["fidelity"], epoch) if address in _open_draw and not open_reg[address].get("seasoning") else 0
    my_bonded = _bwt(bonded_reg[address]) if address in bonded_reg else 0
    # SAY WHY A PRESENT PHONE EARNS 0 (2026-12-19): an owner whose new phone key was seasoning (protocol.key_seasoning) saw
    # "Collecting" beside "collecting 0.0000 · dividend 0.0000" and nothing else, and asked whether it was broken. The
    # wallet reads these two fields and names the epoch from which the key's next renewal ends the season.
    # INVARIANT: read from the registry's own `seasoning` flag (the draw's truth), never a second evaluation of the rule.
    seasoning = bool(address in open_reg and open_reg[address].get("seasoning"))
    season_ends_epoch = None
    if seasoning:
        from protocol import FIDELITY_MIN_GAP_EPOCHS
        starts = [int(k) for k in ((get_account(address, create_on_error=False) or {}).get("keystarts") or ())
                  if int(k) <= epoch]
        if starts:
            season_ends_epoch = max(starts) + FIDELITY_MIN_GAP_EPOCHS
    open_frac = K_OPEN / EPOCH_LENGTH
    bonded_frac = (EPOCH_LENGTH - K_OPEN) / EPOCH_LENGTH
    expected_wins_per_block = 0.0
    if total_open:
        expected_wins_per_block += open_frac * (my_open / total_open)
    if total_bonded:
        expected_wins_per_block += bonded_frac * (my_bonded / total_bonded)
    expected_blocks = (1.0 / expected_wins_per_block) if expected_wins_per_block > 0 else None
    return {
        "epoch": epoch, "beacon": beacon, "next_block": next_block,
        "epoch_length": EPOCH_LENGTH, "k_open": K_OPEN, "block_time": block_time,
        "open_registry_size": len(open_reg), "total_open_weight": total_open,
        "bonded_registry_size": len(bonded_reg), "total_bonded_shares": total_bonded,
        "address": address, "registered_present": address in open_reg,
        # read through open_lane_draw_registry, which excludes nobody since the gen-25 exclusion gates went: False
        # for every address, kept because wallets read it
        "open_excluded_bonded": bool(address in open_reg and address not in _open_draw),
        "my_open_weight": my_open, "my_bonded_shares": my_bonded,
        "seasoning": seasoning, "season_ends_epoch": season_ends_epoch,
        # The savings lane is plain stake (protocol.py "THE SAVINGS LANE IS PLAIN STAKE"): no device is required and
        # weight = stake. The two flags stay because wallets read them; the gen-25 cap / knee / pool fields went with
        # the gates (bond_cap_active, pools_retired, bond_device_cap, bond_knee and the delegation view).
        "bond_attest_required": False,
        "bonded_producing": address in bonded_reg,
        "my_bonded_raw": int((get_account(address, create_on_error=False) or {}).get("bonded", 0) or 0) if address else 0,
        "my_bonded_effective": int(bonded_reg[address]["bonded"]) if address in bonded_reg else 0,
        "bond_plain": True,
        "expected_blocks_between_wins": expected_blocks,
        "expected_seconds_between_wins": (expected_blocks * block_time) if expected_blocks else None,
        "bonded_producer_cut": int(__import__("protocol").split_bonded_block_reward(int(get_block_reward()))[0]),
    }


def block_already_indexed(block_hash):
    """True if this exact block was already incorporated (its hash is in the block index).
    Used to make incorporate_block idempotent against a re-fetched / replayed block."""
    try:
        return kv_ops.block_hash_indexed(block_hash)
    except Exception:
        return False


def load_block_from_hash(block_hash: str, logger):
    """load a block body by hash, returning False instead of raising — sync and block-ends paths
    probe for bodies that may legitimately be absent (rolling-mode pruned). The hash is validated
    so a peer-supplied value can never resolve outside the locator index; the segment read is
    crc+hash verified, so a corrupt record is a clean miss, never junk."""
    # SECURITY: reachable from the unauthenticated /get_blocks_after / /get_blocks_before hash arg.
    if not is_hex_hash(block_hash):
        return False
    try:
        body = _load_body(block_hash)
        return body if body is not None else False
    except Exception as e:
        logger.info(f"Failed to load block {block_hash}: {e}")
        return False




def block_content_hash(block: dict) -> str:
    """Recompute a block's hash from its CONTENT exactly as construct_block does: transactions sorted by
    txid, and block_hash / child_hash / block_timestamp excluded from the hashed preimage. A block whose
    stored block_hash != this is hash-INCONSISTENT (a forgery, or a block corrupted by a half-completed
    reorg that rewrote a hashed field — e.g. parent_hash — without re-hashing)."""
    txs = sorted(block.get("block_transactions", []), key=lambda t: t["txid"])
    preimage = {
        "block_number": block["block_number"], "block_hash": None, "parent_hash": block["parent_hash"],
        "block_creator": block["block_creator"], "block_timestamp": None, "block_transactions": txs,
        "child_hash": None, "block_reward": block["block_reward"],
        "cumulative_fees": block["cumulative_fees"], "cumulative_weight": block["cumulative_weight"],
        # STATE-ROOT BINDING (see construct_block): the committed L1 state root AND the L2 settled exec
        # (cursor, root) are part of the hash, so re-deriving a block's hash reproduces the producer's
        # committed roots exactly — a body whose committed root was altered no longer hashes to its own
        # block_hash and is refused by save_block.
        "state_root": block["state_root"],
        "exec_root": block["exec_root"],
        "exec_cursor": block["exec_cursor"],
        # AUTHORIZATION COMMITMENT — MUST mirror construct_block exactly. This function is the RE-DERIVATION
        # half of the hash, and save_block refuses (raises) any block whose content does not hash to its own
        # block_hash. So a field added to construct_block's preimage and NOT added here does not cause a
        # subtle mismatch somewhere: it makes EVERY block unpersistable and halts the chain outright. These
        # two dicts are one definition written twice, and that is exactly why they drift.
        "auth_root": block["auth_root"],
        "auth_count": block["auth_count"],
        "chain_id": None,   # NON-HASHED (see construct_block): genesis-hash + parent linkage identify the
                            # chain, so a CHAIN_ID change never alters a block hash or breaks genesis sync.
    }
    return blake2b_hash_link(link_from=block["parent_hash"], link_to=preimage)


def save_block(block: dict, logger):
    """Persist a block body into the append-only SEGMENT store (ops/segment_store.py) — the single
    storage choke point, where the HASH-CONSISTENCY invariant is enforced: the (peer-supplied) hash
    must be a real hex hash, and a non-genesis block whose content does not hash to its own
    block_hash is REFUSED with a raise — persisting a forged or reorg-corrupted body and chaining
    onto it would fork every honest node that later re-derives the true hash. Crash-safe, same
    contract as the old temp+fsync+os.replace file: the record is APPENDED and FSYNCED before its
    LMDB locator commits, so a reader can never resolve a half-written body (a crash between the
    two leaves inert unreferenced bytes). Re-saving a hash appends a fresh record and repoints the
    locator (last-write-wins, mirroring the old file overwrite). Bounded retries then raise, so a
    persistent error (full disk, permissions) fails LOUDLY instead of silently wedging the caller."""
    # SECURITY: a synced block's hash is peer-supplied; refuse anything that isn't a real hex hash.
    if not is_hex_hash(block.get("block_hash")):
        logger.warning(f"Refusing to save block with invalid hash {block.get('block_hash')!r}")
        return False

    # HASH-CONSISTENCY INVARIANT (anti-fork, storage choke point): NEVER persist a block whose stored hash
    # does not match its own content. A half-completed reorg or a forged block could otherwise land on disk
    # and get chained onto, forking every honest node that later re-derives the true hash (the "stuck /
    # rolls back and forth" wedge). Genesis (block 0) is hashed differently (over timestamp+[] only), skip it.
    _hashed = ("block_number", "parent_hash", "block_creator", "block_transactions", "block_reward",
               "cumulative_fees", "cumulative_weight", "state_root", "exec_root", "exec_cursor",
               "auth_root", "auth_count")   # chain_id NON-hashed
    if block.get("block_number", 0) != 0 and all(k in block for k in _hashed):
        expected = block_content_hash(block)
        if expected != block["block_hash"]:
            logger.error(f"Refusing to save hash-INCONSISTENT block #{block.get('block_number')}: its content "
                         f"hashes to {expected[:16]} but block_hash={str(block.get('block_hash'))[:16]} "
                         f"(forged or corrupt) — this would fork the chain")
            raise ValueError(f"hash-inconsistent block #{block.get('block_number')} refused")

    # child_hash is DERIVED at read time from the number->hash index (_stamp_child) — normalize it
    # to None in the stored record so the append-only store never carries a stale pointer.
    stored = dict(block)
    stored["child_hash"] = None

    last_error = None
    for _ in range(60):
        try:
            payload = _pack_block(stored)
            seg, off, ln = segment_store.append(block["block_hash"], payload)   # fsynced
            kv_ops.block_loc_put(block["block_hash"], seg, off, ln)             # then referenced
            return True
        except Exception as e:
            last_error = e
            logger.warning(f"Failed to save block {block['block_hash']} due to {e}")
            time.sleep(0.5)
    raise RuntimeError(f"Could not save block {block['block_hash']} after retries: {last_error}")


def get_block_ends_info(logger):
    """Load the chain ends as FULL block dicts: {"earliest_block", "latest_block"} resolved from the
    hash pointers in index/block_ends.dat. ROLLING-MODE recovery: the recorded earliest BODY may
    have been pruned, so on a failed load walk up from the pruned_below watermark to the earliest
    RETAINED body (last resort: the latest block) and repair the pointer — earliest_block must
    ALWAYS come back as a real dict, or every /status call 403s and stalls the exec node + wallet
    connection. Returns None on failure (logged)."""
    try:
        with open(f"{get_home()}/index/block_ends.dat", "r") as ends_file:
            block_ends = json.load(ends_file)

            latest_block = load_block_from_hash(block_hash=block_ends["latest_block"],
                                                logger=logger)
            earliest_block = load_block_from_hash(block_hash=block_ends["earliest_block"],
                                                  logger=logger)

            # ROLLING MODE: the recorded earliest BODY may have been pruned, so load_block_from_hash
            # returns False. Recover to the earliest RETAINED body via the pruned_below watermark (bodies
            # at/above it are kept) so memserver.earliest_block is ALWAYS a real dict — otherwise every
            # /status (earliest_block["block_hash"]) 403s, which stalls the exec node + wallet connection.
            if not earliest_block:
                floor_h = kv_ops.meta_get_int("pruned_below", 0)
                for h in (floor_h, floor_h + 1, floor_h + 2):
                    bh = kv_ops.hash_by_number(h)
                    cand = load_block_from_hash(block_hash=bh, logger=logger) if bh else None
                    if cand:
                        earliest_block = cand
                        break
                if not earliest_block:
                    earliest_block = latest_block          # last resort — the latest body is always kept
                if earliest_block and earliest_block.get("block_hash"):
                    try:
                        _update_block_ends({"earliest_block": earliest_block["block_hash"]}, logger=logger)
                    except Exception:
                        pass

            block_ends = {"earliest_block": earliest_block,
                          "latest_block": latest_block}

            return block_ends

    except Exception as e:
        logger.info(f"Failed to get block ends info: {e}")


def unindex_block(block, logger):
    """Rollback mirror of index_block_number + save_block: remove both directions of the
    number<->hash mapping AND the body's segment locator INSIDE the active rollback write txn — so
    a failure aborts the WHOLE rollback atomically (index/unindex must be exact inverses or a
    replayed block double-applies), and an aborted rollback RESTORES the body reference too. This
    is strictly stronger than the old best-effort file unlink, which could delete a body whose
    rollback then aborted. The unreferenced record bytes stay in the segment as inert garbage
    (whole-segment GC reclaims them); the orphan can never be served — every lookup goes through
    the locator."""
    kv_ops.block_index_del(block_number=block['block_number'], block_hash=block['block_hash'])
    kv_ops.block_loc_del(block['block_hash'])


def _update_block_ends(updates: dict, logger):
    """Atomically merge `updates` into index/block_ends.dat (temp file + fsync + os.replace).

    Replaces the old write-then-read-back-and-compare `while not old_hash == new_hash` spin:
    that inner loop never exited if the read-back didn't match (concurrent writer, fs cache,
    full disk), wedging the single block-processing thread forever. block_ends is written only
    by the core thread (genesis/snapshot/incorporate/rollback), so an atomic replace is safe
    and needs no readback. Bounded retries, then raise rather than hang."""
    path = f"{get_home()}/index/block_ends.dat"
    tmp = f"{path}.tmp"
    last_error = None
    for _ in range(30):
        try:
            current = {}
            if os.path.exists(path):
                with open(path, "r") as infile:
                    current = json.load(infile)
            current.update(updates)
            with open(tmp, "w") as outfile:
                json.dump(current, outfile)
                outfile.flush()
                os.fsync(outfile.fileno())
            os.replace(tmp, path)
            return current
        except Exception as e:
            last_error = e
            logger.info(f"Failed to update block_ends {updates}: {e}")
            time.sleep(0.5)
    raise RuntimeError(f"Could not persist block_ends {updates} after retries: {last_error}")


def set_earliest_block_info(earliest_block: dict, logger):
    """persist the earliest-block pointer (rolling-mode retention floor) into block_ends.dat; returns the block."""
    _update_block_ends({"earliest_block": earliest_block["block_hash"]}, logger=logger)
    return earliest_block


def set_latest_block_info(latest_block: dict, logger):
    """Advance the latest-block pointer in block_ends.dat (atomic replace via _update_block_ends)
    and re-put the number<->hash mapping. Shared by incorporate, rollback and genesis/snapshot; the
    'applied' source of truth stays the IN-TXN index_block_number marker, this pointer is just the
    fast path to the tip."""
    _update_block_ends({"latest_block": latest_block["block_hash"]}, logger=logger)

    # idempotent number<->hash mapping (already written inside the incorporate txn by
    # index_block_number; re-putting the same pair here is a no-op).
    kv_ops.block_index_put(block_number=latest_block['block_number'],
                           block_hash=latest_block['block_hash'])

    return latest_block


def index_block_number(block):
    """Insert the block's number<->hash mapping — the 'applied' marker that block_already_indexed
    checks. Called INSIDE the incorporate write txn so the marker commits ATOMICALLY with the
    balance/totals mutations: a crash either applies the whole block or none of it, so a replay
    on restart can never double-credit (audit LO-1/CO-4)."""
    kv_ops.block_index_put(block_number=block["block_number"], block_hash=block["block_hash"])


def construct_block(
        block_timestamp: int,
        block_number: int,
        parent_hash: str,
        creator: str,
        transaction_pool: list,
        block_reward: int,
        parent_cumulative_fees: int = 0,
        parent_cumulative_weight: int = 0,
        block_weight: int = 0,
        chain_id: str = None,
        state_root: str = None,
        exec_root: str = None,
        exec_cursor: int = None,
):
    """timestamp is approximate so hash matches across the network.

    chain_id is a NON-HASHED informational field (like block_timestamp / child_hash): it is stamped on the
    block for display + the peer handshake but is EXCLUDED from block_content_hash and the authorship
    signature. A chain is identified by its GENESIS HASH (unique via GENESIS_TIMESTAMP) and every block's
    parent-hash linkage back to it — so a foreign/pre-reboot block can never replay here (its parent_hash
    won't match our genesis). Keeping chain_id out of the hash is what makes 'sync from genesis always works'
    invariant to the CHAIN_ID constant: bumping it changes tx domain-separation + the network handshake
    (meaningful) but can NEVER retroactively change a block hash or break validation of historical blocks.
    (Transaction replay across chains is prevented separately by the per-tx chain_id.)"""
    if chain_id is None:
        chain_id = CHAIN_ID

    # STATE-ROOT BINDING (L1): commit the AS-OF-PARENT L1 state root (merkle_root over the canonical
    # SNAPSHOT_DBS — the exact snapshot root) INTO the hashed preimage, so account/producer STATE is bound
    # to L1 consensus. On the PRODUCE path state_root is None and we derive it from committed parent state
    # (this block is not yet applied — tip == parent); on the REBUILD path the caller passes the incoming
    # block's own committed root through UNCHANGED (so the deterministic hash reconstruction stays
    # byte-identical to the producer's), and verify_block separately re-derives + enforces it. Result: a
    # node whose state diverged from the producer — for ANY reason — rejects the block at validation
    # instead of silently carrying a different state that only surfaces, unbreakably, at snapshot sync.
    if state_root is None:
        from ops.snapshot_ops import l1_state_root
        state_root = l1_state_root()   # consensus subset only — block storage is NOT in the root (determinism)

    # STATE-ROOT BINDING (L2): commit the L1-JUSTIFIED SETTLED exec (cursor, root) as-of-parent — a pure read
    # of on-chain settlement attestations (already inside state_root), NOT the local exec VM's live root
    # (which lags by ~FINALITY_DEPTH and lives in a separate process, so it has no defined value at block
    # time). On PRODUCE these are None and we derive them; on REBUILD the caller passes the incoming block's
    # own committed pair through UNCHANGED, and verify_block re-derives + enforces it. This folds the L2
    # settled root into the immutable L1 hash so it is reorg-consistent and a relay cannot present a block
    # carrying a settled root that isn't actually justified as-of-parent. Both are bound so (cursor, root)
    # is pinned together (the root alone does not commit the cursor).
    if exec_root is None or exec_cursor is None:
        from ops.settlement_ops import settled_header_commitment
        _c, _r = settled_header_commitment()
        if exec_cursor is None:
            exec_cursor = _c
        if exec_root is None:
            exec_root = _r

    # CO-8: canonical in-block transaction order. Sort by txid so any two honest nodes that select
    # the SAME tx set produce the IDENTICAL block hash — they can no longer fork on ordering alone
    # (audit CO-8). Deterministic and integer/string-only (browser-reproducible).
    transaction_pool = sorted(transaction_pool, key=lambda t: t["txid"])

    block_fees = sum(transaction["fee"] for transaction in transaction_pool)

    # AUTHORIZATION COMMITMENT (signature aggregation, doc/zk-signature-aggregation.md). Commit, inside the
    # hash preimage, a field-native root over the ordered authorization entries and the exact number of them.
    # This is what gives an aggregate validity proof a statement it CANNOT choose: the entries are derived
    # from the block's own transactions (verify_block recomputes both and rejects on mismatch), so a prover
    # can only attest the checks the block actually demands.
    #
    # A PURE function of committed block data — no state read, no pubkey resolution (see
    # mldsa_block_auth's docstring). That is deliberate: state_root is the one state-dependent header field
    # and a mismatch there is fatal by design; a second one would add a divergence surface for no binding,
    # since `sender` is the address derived from the key and proof_sender() ties them natively per tx.
    from ops import mldsa_block_auth as _auth
    _auth_root, _auth_count = _auth.auth_commitments(
        {"block_number": block_number, "block_transactions": transaction_pool})

    block_message = {
        "block_number": block_number,
        "block_hash": None,
        "parent_hash": parent_hash,
        # block_creator = the winning producer ADDRESS (RELAUNCH-2: the old IP-era `block_ip` duplicate and
        # the vestigial `block_producers_hash` were removed from the block body — selection is fully
        # address-based via select_producer_two_lane, so neither field affected consensus).
        "block_creator": creator,
        "block_timestamp": None,
        "block_transactions": transaction_pool,
        "child_hash": None,
        "block_reward": block_reward,
        # running fee total committed in the header so the elastic reward is verifiable from
        # headers alone (see get_block_reward); chain_id binds the block to this chain.
        "cumulative_fees": parent_cumulative_fees + block_fees,
        # FORK-CHOICE WEIGHT (#16/#17 step 2): running sum of each block's total_bonded_shares
        # (as-of-its-parent). Committed INSIDE the hash preimage like cumulative_fees, recomputed in
        # rebuild_block and verified as-of-parent in verify_block, so a relay cannot forge it. Carried
        # + verified here; the fork-choice switch to argmax(cumulative_weight) lands in step 3.
        "cumulative_weight": parent_cumulative_weight + block_weight,
        # STATE-ROOT BINDING (L1 + L2): the as-of-parent L1 state root AND the L1-justified settled L2 exec
        # (cursor, root) are committed HERE, inside the hash preimage, so NEITHER layer's committed state can
        # change without producing a different block hash (and being rejected). See the notes above +
        # verify_block. exec_root is the SETTLED root (quorum-justified, ~FINALITY_DEPTH lag), not a live
        # per-block root — the live root has no defined value at block time (separate lagged process).
        "state_root": state_root,
        "exec_root": exec_root,
        "exec_cursor": exec_cursor,
        # AUTHORIZATION COMMITMENT (see above): the ordered-entry root and the exact entry count. Hashed, so
        # neither can change without changing block identity; recomputed and enforced in verify_block.
        "auth_root": _auth_root,
        "auth_count": _auth_count,
        "chain_id": None,          # EXCLUDED from the hash (see docstring); stamped as the real value below
    }
    block_hash = blake2b_hash_link(link_from=parent_hash, link_to=block_message)
    block_message.update(block_hash=block_hash)
    block_message.update(block_timestamp=block_timestamp)
    block_message.update(chain_id=chain_id)      # informational field, not part of block_hash
    return block_message


# --- detached winner authorship signature (#15 step 5) -------------------------------------------
# The signature authenticates that the SELECTED winner endorsed this specific block. It is DETACHED
# and OPTIONAL: stored OUTSIDE the hash preimage (so it never enters block_hash / cumulative_weight /
# validity / reward), and absent on a relay-built block for an OFFLINE winner (win-offline preserved).
# Only the winner, holding its own key, can produce a valid one. Two valid signatures by the same
# winner over two different blocks at the same height+parent are a portable EQUIVOCATION proof (slash).

# The chain's identity as the block store itself defines it: block 0's hash is blake2b_hash_link(GENESIS_TIMESTAMP, [])
# (genesis.make_genesis; nado.py's boot check purges on-disk data that disagrees). Fixed for the chain's whole life.
_GENESIS_HASH = blake2b_hash_link(link_from=GENESIS_TIMESTAMP, link_to=[])


def _block_sig_message_fields(block_number, parent_hash, block_hash) -> bytes:
    """The exact bytes a winner signs to authenticate a block. Field-based so an equivocation proof can reconstruct
    it without a full block dict — which is also why it must name the chain by itself: a proof carries no block.

    blake2b(DOMAIN_BLOCKSIG, CHAIN_GENERATION, genesis hash, height, parent_hash, block_hash). The chain-less form
    blake2b(height, parent_hash, block_hash) (gen 27's) named no chain, and verify_equivocation_proof never checks the
    proof's parent is ours, so a double-sign from ANY chain the key ever signed on (every earlier generation — keys
    carry across rerolls, slash markers do not — or one that reused this genesis, as gens 7-9 and 26/27 did) slashed
    the carried bond here (audit 2026-09-25 "cross-generation slash replay",
    tests/test_slash_evidence_is_this_chain_only.py).

    The chain-less form survives ONLY for a height that is not an int >= 1 — gen 27's BLOCK_SIG_CHAIN_BIND_HEIGHT,
    1 from gen 28 (deleted). No winner signs block 0 and sign_block only ever signs tip + 1, so no signature this
    chain makes uses it; it is kept so a height-0 or malformed height is judged exactly as it was under the gate
    (verify_equivocation_proof refuses height-0 evidence judged at any block; see there).
    INVARIANT: sign_block, verify_block_signature and verify_equivocation_proof all reach the signed bytes through
    THIS function and nothing else; a second spelling of the message is a place where a foreign-chain signature
    verifies again. Never bind the CHAIN_ID label here: a CHAIN_ID rename must not change a signature's bytes
    (tests/test_genesis_sync_invariant, the relaunch-3 -> alphanet-1 sync wedge); the generation and the genesis hash
    cannot change without the chain changing."""
    # isinstance, not a bare comparison: a malformed height must fail verification exactly as it did before the gate,
    # never raise from here (verify_block_signature runs before the rebuild that would refuse it).
    if isinstance(block_number, int) and not isinstance(block_number, bool) and block_number >= 1:
        return _unhex(blake2b_hash([DOMAIN_BLOCKSIG, CHAIN_GENERATION, _GENESIS_HASH,
                                    block_number, parent_hash, block_hash]))
    return _unhex(blake2b_hash([block_number, parent_hash, block_hash]))


def block_signature_message(block) -> bytes:
    """Bytes the winner signs over its block; binds the block's identity so a signature cannot be
    replayed onto another block or onto another chain (see _block_sig_message_fields). Hex/int only."""
    return _block_sig_message_fields(block["block_number"], block["parent_hash"], block["block_hash"])


def hash_attest_message(height: int, block_hash: str, as_of_height: int) -> bytes:
    """Bytes a node signs when ATTESTING its canonical hash at a height for the fork-verdict probes
    (stake-signed verdicts; doc/finality.md §3a). Binds chain identity + the claim + freshness:
      * chain_id — a signature from another generation must not count;
      * height/block_hash — the claim itself;
      * as_of_height — the signer's tip when it signed, so a STALE signature (captured before the signer
        itself reorged) is refused by the prober's freshness window instead of counting forever.
    Replay of a FRESH signature is harmless: it restates a live claim the signer would make again."""
    return f"hashattest|{CHAIN_ID}|{int(height)}|{str(block_hash)}|{int(as_of_height)}".encode()


def verify_equivocation_proof(proof, judge_height=None) -> tuple:
    """Verify a block-authorship EQUIVOCATION proof: the SAME identity validly signed TWO DIFFERENT
    blocks at the SAME height+parent (#15 step 5C). proof = {block_number, parent_hash, public_key,
    block_hash_a, signature_a, block_hash_b, signature_b}. Returns (offender_address, block_number)
    when valid, else None. Pure verification (no state); integer/hex only.

    Why this is unforgeable: only the identity holding the key can produce EITHER valid signature, so
    a valid proof is irrefutable evidence that identity double-authored a slot — there is no honest
    reason to sign two conflicting blocks for one slot."""
    try:
        if not isinstance(proof, dict):
            return None
        ha, hb = proof.get("block_hash_a"), proof.get("block_hash_b")
        pk = proof.get("public_key")
        bn, parent = proof.get("block_number"), proof.get("parent_hash")
        if not (ha and hb and pk and parent) or not isinstance(bn, int) or isinstance(bn, bool):
            return None
        if ha == hb:
            return None  # not conflicting — same block
        # THIS CHAIN ONLY (audit 2026-09-25 "cross-generation slash replay"): the signatures below are checked over
        # _block_sig_message_fields, which names this generation and genesis for every height >= 1, so a pair signed
        # for another chain does not verify. Height-0 evidence (which no winner signs) would be checked in the
        # chain-less form, so it is refused outright when judged at a block. `>= 1` / `< 1` are gen 27's
        # BLOCK_SIG_CHAIN_BIND_HEIGHT, 1 from gen 28 (deleted): judging height 0 (mempool admission on a genesis tip)
        # or None (the in-block uniqueness key, the watchtower) was below the gate and keeps its verdict.
        # INVARIANT: never verify evidence through any message other than _block_sig_message_fields.
        if judge_height is not None and judge_height >= 1 and bn < 1:
            return None
        for bh, sig in ((ha, proof.get("signature_a")), (hb, proof.get("signature_b"))):
            # (the key's own scheme — EVERY SCHEME FOR EVERY SURFACE; key_valid_at below still binds it to its account
            # under the judging height's rule, so below SIG_EVERYWHERE_HEIGHT only an ML-DSA-44 key convicts)
            if not sig or not _verify_with_key(signed=sig, public_key=pk,
                                               message=_block_sig_message_fields(bn, parent, bh)):
                return None
        # ACCOUNT AUTHENTICATION: the offender is the account the key authorized AT THAT HEIGHT — named in
        # the proof when the key was a rotated-in authenticator (it no longer derives the address), else the
        # address the key derives. Either way key_valid_at answers from auth_history, so a rotated-away
        # key's past double-signs stay slashable and a key can never be pinned on an account it never held.
        from ops.auth_ops import key_valid_at, key_alg_signed
        # (the address the key derives under ITS scheme from SIG_EVERYWHERE_HEIGHT, judged at the judging block — else a
        # validator of another scheme could double-sign and never be convicted; ML-DSA-44 below the height, as before.
        # An SLH-DSA key's set is the one its signatures were made in — their length names it, SLHDSA128F_HEIGHT)
        offender = proof.get("offender") or make_address(pk, alg=key_alg_signed(pk, proof.get("signature_a"), judge_height))
        if not isinstance(offender, str) or not key_valid_at(pk, offender, bn, judge_height):
            return None
        return offender, bn
    except Exception:
        return None


def sign_block(block, private_key, public_key, alg=None):
    """Attach the detached winner signature. Added AFTER block_hash (outside the preimage), so it does
    NOT change the hash. Caller must only call this when it IS the winner (holds block_creator's key).
    `alg`: the key's scheme (None = ML-DSA-44) — verify_block_signature verifies under the scheme the key names."""
    block["block_signature"] = {
        "public_key": public_key,
        "signature": _sign_message(private_key, block_signature_message(block), alg=alg),
    }
    return block


def verify_block_signature(block) -> bool:
    """Verify the detached winner signature IF present. Absent -> True (optional; offline winner or a
    deterministically-rebuilt block). Present -> the signer's pubkey MUST hash to block_creator (only
    the selected winner could sign) AND the ML-DSA signature must verify (signatures.verify()==True,
    never equality). A present-but-invalid signature is a forgery/tamper signal and is REJECTED."""
    sig = block.get("block_signature")
    if not sig:
        return True
    pubkey = sig.get("public_key")
    signature = sig.get("signature")
    if not pubkey or not signature:
        return False
    from ops.auth_ops import key_authorized
    if not key_authorized(pubkey, block["block_creator"], height=block.get("block_number")):
        return False  # signer is not (a key that authorizes) the selected winner for this slot
    # the key's own scheme (EVERY SCHEME FOR EVERY SURFACE): key_authorized above bound it to the winner under that scheme
    return _verify_with_key(signed=signature, public_key=pubkey, message=block_signature_message(block))


# --- authorization evidence: the node-side halves the pure commitment module cannot have -------------
# mldsa_block_auth is deliberately state-free (it must be importable by a prover, a browser miner, and the
# test suite without a database). Resolution and proof verification are the two things that genuinely need
# the node, so they live here and are passed IN.

def resolve_sender_pubkey(sender):
    """The sender's on-chain public key under PUBKEY-ONCE — the verifier's OWN resolution, which is what
    makes detached evidence unforgeable: an envelope that could name its own key would verify against
    itself. None when the address has not yet published a key (its first tx must carry one, and that tx's
    signature is checked natively from the tx body)."""
    try:
        from ops.account_ops import get_account
        acc = get_account(sender, create_on_error=False)
        return (acc or {}).get("public_key") or None
    except Exception:
        return None


def verify_auth_proof(circuit_id, proof, statement):
    """Verify an AGGREGATE authorization proof against the verifier-derived statement.

    `statement` is built by mldsa_block_auth from OUR recomputed (auth_root, auth_count, height, parent) —
    never from the envelope. Returns False on anything unexpected: an envelope that cannot be verified is
    not evidence, and a block that ships one is making a claim it cannot back."""
    # THE AGGREGATE PATH IS GONE. An aggregate STARK envelope is never accepted; a block that ships one is
    # making a claim nothing here can check, so this is False unconditionally.
    #
    # It was removed because the economics never worked, and the measurements are worth keeping: ONE
    # ML-DSA-44 signature verifies natively in 120 us and occupies 2420 bytes. Proving even the BUTTERFLY
    # half of one signature's w' cost 7.11 min, produced a 1.87 MB proof, and took 6.98 s to verify -- ~770x
    # the size and ~58,000x the verify time of the thing it replaces. Aggregation can only win by
    # amortising over a batch, and break-even needed ~116 signatures for size and ~12 for verify while the
    # trace-row budget capped a batch near 7. ZK pays where CHECKING is much cheaper than DOING; verifying a
    # signature is already cheap, so there was nothing to save.
    #
    # The state proof is the right shape and already exists: settlement_proofs proves a whole epoch as ONE
    # zkVM trace and L1 verifies it in ~0.3 s INDEPENDENT of the call count, replacing re-execution, which
    # genuinely is expensive. See SETTLE_PROOF_RECURSIVE.
    return False


def check_block_auth_evidence(block):
    """(ok, reason) for a block's DETACHED authorization envelope, or (True, ...) when it ships none.

    The one node-side entry point: it recomputes the commitment, resolves keys itself, and verifies either
    raw signatures or an aggregate proof. Absent envelope -> the per-tx signatures validated natively ARE
    the evidence, which is what every block ships today."""
    from ops import mldsa_block_auth as _auth
    ev = block.get("block_auth_evidence")
    if ev is None:
        return True, "no detached envelope (per-tx signatures are the evidence)"
    return _auth.evidence_ok(
        ev, block,
        resolve_pubkey=resolve_sender_pubkey,
        verify_sig=lambda sig, pk, txid, alg=None: bool(pk) and bool(
            _verify_message(signed=sig, public_key=pk, message=_unhex(txid), alg=alg)),
        verify_proof=verify_auth_proof)


async def knows_block(target_peer, port, hash, number, logger):
    """TRI-STATE: is OUR block at height `number` on the peer's canonical chain?

        True   the peer serves OUR hash at that height — it knows the block.
        False  the peer ANSWERED with a DIFFERENT hash at that height — positive evidence our block is
               not on its chain. (Storing the hash is NOT knowing it: a fork leftover lingering in the
               peer's store by hash must not count, because a donor that "knows" a block it cannot
               extend baits the fast-forward leg into serves-nothing tip rejection.)
        None   the peer COULD NOT ANSWER — unreachable, timeout, non-200 (it may simply not have the
               height yet: a donor momentarily behind us 404s), malformed body.

    THE DISTINCTION IS LOAD-BEARING. The old contract collapsed None into False ("an unreachable peer
    just counts as not knowing"), and emergency sync ROLLS BACK A REAL BLOCK on False — so every donor
    timeout converted directly into a reverted block, and a flaky donor could eat an entire 40-block
    burst (measured 2026-08-17: 2,609 rollbacks, 20 exhausted bursts, in one day, while the chain was
    healthy). Absence of information is never evidence of divergence — the same rule the exec layer's
    finality-revert probe enforces, for the same reason (2026-08-03). Truthiness-only callers are
    unaffected (None is falsy, the conservative read for donor qualification)."""
    try:
        url_construct = f"http://{hostport(target_peer, port)}/get_block?number={int(number)}"

        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=5)) as session:
            # allow_redirects=False: a peer's 302 to 127.0.0.1 would be a loopback-authorized GET here (ops/outbound_guard.py)
            async with session.get(url_construct, allow_redirects=False) as response:
                if response.status != 200:
                    return None
                data = await response.json(content_type=None)
                if not isinstance(data, dict) or not data.get("block_hash"):
                    return None
                return True if data.get("block_hash") == hash else False

    except Exception as e:
        logger.error(f"Failed to check block {hash} (height {number}) from {target_peer}: {e}")
        return None


async def get_blocks_after(target_peer, from_hash, logger, count=50, compress="zstd"):
    """Fetch up to `count` blocks AFTER from_hash from a peer (forward sync). The default zstd wire
    is decoded through the bomb-capped _unpack_wire, so an untrusted peer cannot balloon a tiny
    frame into gigabytes. Falsy on any failure (non-200, timeout, bad payload) — the caller moves
    on to another peer. connect stays tight (a dead peer fails in 5s) while total allows a full
    SYNC_BATCH_MAX batch to transfer on a slow link."""
    from ops.net_ops import read_capped   # local import: keep net_ops off block_ops' import-time graph
    try:
        url_construct = f"http://{hostport(target_peer, get_config()['port'])}/get_blocks_after?hash={from_hash}&count={count}&compress={compress}"

        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=60, connect=5)) as session:
            # allow_redirects=False: a peer's 302 to 127.0.0.1 would be a loopback-authorized GET here (ops/outbound_guard.py)
            async with session.get(url_construct, allow_redirects=False) as response:
                code = response.status

                if code == 200 and compress == "zstd":
                    return _unpack_wire(await read_capped(response, _SYNC_WIRE_CAP))
                elif code == 200:
                    return json.loads((await read_capped(response, _SYNC_WIRE_CAP)).decode())["blocks_after"]
                else:
                    return False

    except Exception as e:
        logger.error(f"Failed to get blocks after {from_hash} from {target_peer}: {e}")
