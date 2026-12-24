"""
Execution-layer SETTLEMENT (Phase 2): derive the canonical SETTLED execution-layer state root from bonded
validators' settlement attestations. A (exec_cursor, state_root) is SETTLED when the bonded shares
attesting it strictly exceed SETTLE_NUM/SETTLE_DEN of the total bonded shares — the same stake-quorum
shape as FFG-lite finality (ops/attestation_ops). Pure, deterministic, integer-only over committed state.

settlement_justified() is the single predicate L1 uses to accept an execution-layer state root. It is
justified TWO ways, both pure functions of committed on-chain state (so every node agrees — no fork):
  • VALIDITY PROOF (Phase-2b, trustless): a `settle`-with-proof tx carried a succinct recursion proof that
    every node verified DETERMINISTICALLY at block-validation, recording the on-chain marker
    kv_ops.settlement_proven(ns, cursor, root). One proven root justifies with NO quorum.
  • BONDED QUORUM (Phase-2a, liveness floor): bonded shares attesting the same (cursor, root) exceed
    SETTLE_NUM/SETTLE_DEN of the ACTIVE settler shares (the participation-windowed inactivity leak) AND
    protocol.SETTLE_FLOOR_NUM/SETTLE_FLOOR_DEN of ALL bonded shares (the stake floor that closes the lone-settler
    drain: an empty or silent active set can no longer make one small bond the quorum).
The proof path is checked first (cheapest + trustless); the quorum path keeps settlement live when no proof
has landed yet. The old node-local verifier callback is GONE — proof authority now lives on-chain, where
transaction-validation reads (cross-msg / dividend / unshield / bridge exit) stay deterministic by construction.
"""
import threading

from ops import kv_ops
from ops.account_ops import get_bonded_registry
from ops.mining_ops import total_bonded_shares, selection_shares
from protocol import SETTLE_NUM, SETTLE_DEN, DEFAULT_NS, SETTLE_ACTIVITY_CURSORS


def active_settler_shares(ns: str, bonded_registry: dict) -> int:
    """SETTLEMENT INACTIVITY LEAK (protocol.SETTLE_ACTIVITY_CURSORS — participation-windowed quorum):
    total bonded shares of validators that posted a settle attestation for `ns` within the activity
    window of the HIGHEST attested cursor. Bonded validators that never run an exec+settle node LEAK
    from the quorum denominator instead of blocking settlement forever — going dark forfeits their
    say in the settled root (their bond is untouched), and they re-enter the moment they attest.
    Deterministic: attestations are committed on-chain state, so every node derives the same set."""
    top = kv_ops.settlement_max_cursor(ns)
    if top < 0:
        return 0
    from protocol import SETTLE_ANCHOR_LONG_CURSORS
    # gen 25's SETTLE_ANCHOR_HEIGHT was 1 from gen 26 (deleted). A namespace whose top attested cursor is 0 (the exec
    # genesis) was below it and keeps the rule it always had there: the window of the highest attested cursor.
    if top < 1:
        active = kv_ops.settlement_validators_since(ns, top - SETTLE_ACTIVITY_CURSORS)
        return sum(selection_shares(bonded_registry[v]["bonded"]) for v in active if v in bonded_registry)
    # THE STAKE ANCHOR: anchor the window by STAKE (protocol.SETTLE_ANCHOR_LONG_CURSORS). `last` = each recently attesting bonded
    # validator's highest cursor; the anchor is the highest cursor that validators holding more than a third of that
    # stake have reached (ties broken by address, so the order is total). A tiny bond at the top cannot move it.
    last = kv_ops.settlement_last_cursors(ns, top - SETTLE_ANCHOR_LONG_CURSORS)
    shares = {v: selection_shares(bonded_registry[v]["bonded"]) for v in last if v in bonded_registry}
    shares = {v: sh for v, sh in shares.items() if sh > 0}
    total = sum(shares.values())
    if total == 0:
        return 0
    anchor, acc = None, 0
    for v in sorted(shares, key=lambda v: (-last[v], v)):
        acc += shares[v]
        if acc * 3 > total:
            anchor = last[v]
            break
    return sum(sh for v, sh in shares.items() if last[v] >= anchor - SETTLE_ACTIVITY_CURSORS)


class _Electorate:
    """The two stake totals every (cursor, root) of one namespace is judged against: the active settlers' shares and
    all bonded shares. Neither depends on the cursor or the root, so ONE walk computes them ONCE, and only if a root
    without a proof marker is met. INVARIANT: never keep an instance beyond the walk that made it — both totals change
    with the next attestation or bond."""
    __slots__ = ("_ns", "_reg", "_active", "_bonded")

    def __init__(self, ns: str, bonded_registry: dict):
        self._ns, self._reg, self._active, self._bonded = ns, bonded_registry, None, None

    def active(self) -> int:
        if self._active is None:
            self._active = active_settler_shares(self._ns, self._reg)
        return self._active

    def bonded(self) -> int:
        if self._bonded is None:
            self._bonded = total_bonded_shares(self._reg)
        return self._bonded


def settlement_justified(ns: str, cursor: int, state_root: str, bonded_registry: dict, electorate=None) -> bool:
    """True when (ns, cursor, state_root) is justified: an ON-CHAIN validity-proof marker is set for it
    (a settle-with-proof verified deterministically at block-validation) OR the bonded shares attesting it
    STRICTLY EXCEED SETTLE_NUM/SETTLE_DEN of the ACTIVE settler shares (the inactivity leak above — the
    denominator was ALL bonded stake, which froze settlement, and with it every dividend/bridge/unshield
    claim, as soon as non-settling validators bonded past 1/3). Both branches read only committed on-chain
    state, so the result is identical on every node. Integer comparison (attesting*SETTLE_DEN > total*SETTLE_NUM).
    The attesting shares must ALSO exceed SETTLE_FLOOR_NUM/SETTLE_FLOOR_DEN of total_bonded_shares, at every
    cursor — see the comment at the check.

    TRUSTLESS PROOF: with protocol.SETTLE_PROOF_TRUSTLESS on (it is) the marker alone justifies the root. The settle
    branch in ops/transaction_ops binds the proof to the committed per-block EXEC SUMMARIES (pruning-immune, not block
    bodies) and requires a namespace's first settlement to be by quorum. A summary-derivation failure is FAIL-STOP in
    the block pipeline, so one node's out-of-memory can never leave it refusing a proof its peers accept."""
    from protocol import SETTLE_PROOF_TRUSTLESS
    if SETTLE_PROOF_TRUSTLESS and kv_ops.settlement_proven(ns, cursor, state_root):
        return True   # the proof was verified deterministically at block-validation; no quorum needed
    electorate = electorate or _Electorate(ns, bonded_registry)
    total = electorate.active()
    if total == 0:
        return False
    attesting = 0
    for validator, root in kv_ops.settlements_for_cursor(ns, cursor):
        if root == state_root and validator in bonded_registry:
            attesting += selection_shares(bonded_registry[validator]["bonded"])
    if not attesting * SETTLE_DEN > total * SETTLE_NUM:
        return False
    # STAKE FLOOR (protocol.SETTLE_FLOOR_NUM/DEN; audit 2026-09-25 HIGH, the lone-settler drain). `total` above is
    # the stake that attested RECENTLY, which is empty on a fresh chain or namespace and after the other settlers have
    # been silent for SETTLE_ANCHOR_LONG_CURSORS — then the first bonded account to settle was its own 2/3 and paid
    # itself the escrows through exits proven against its root. The floor is measured against ALL bonded stake, which
    # silence cannot shrink. INVARIANT: keep this AFTER the active-quorum test and never divide it by `total` — the
    # floor exists precisely because `total` can be made as small as the attacker. Unconditional, cursor 0 included:
    # gen 27's SETTLE_STAKE_FLOOR_HEIGHT (1 from gen 28, deleted) was judged at max(cursor, 1), which every cursor meets.
    from protocol import SETTLE_FLOOR_NUM, SETTLE_FLOOR_DEN
    return attesting * SETTLE_FLOOR_DEN > electorate.bonded() * SETTLE_FLOOR_NUM


# latest_settled cache: one ((env_path, write_generation, ns), result) tuple, same single-reference,
# GIL-atomic pattern as account_ops._bonded_reg_cache and snapshot_ops._root_cache.
_latest_settled_cache = [None]
# THUNDERING-HERD LOCK (2026-08-20): the unjustified-top-cursor cliff (docstring below) is expensive,
# and it is reached from EVERY claim validation in the mempool merge, twice per block, and /get_settled
# — a dozen Tornado worker threads all miss the generation key at once after every write txn and each
# re-ran the full walk CONCURRENTLY, serialising on the GIL. py-spy (11:55, node 60 blocks behind):
# ~80% of busy samples were parallel copies of this walk, starving the core thread to 37s/block applies.
# One computer per generation; everyone else waits for its cached result instead of duplicating it.
_latest_settled_lock = threading.Lock()


def latest_settled(ns: str = DEFAULT_NS):
    """The (exec_cursor, state_root) with the HIGHEST cursor currently justified in namespace `ns`, or
    (-1, None) if none. DERIVED (not a stored watermark) so it is revert-safe — rolling back a settle tx
    removes its attestation and this recomputes. Uses the current committed bonded registry.

    MEMOISED on the write generation: a pure function of committed settlement attestations plus the
    committed bonded registry, so an unchanged generation gives an identical answer. It is called twice
    per block from the block path (construct_block and verify_block, via settled_header_commitment) and
    again per dividend/bridge/unshield/xmsg claim during tx validation. The happy path returns on the
    first iteration, but if the top cursors are NOT justified — a drifted validator set, an inactivity
    leak, a settling node going dark — it degrades to a walk over every cursor ever attested, each
    calling settlement_justified (which itself range-scans the activity window). That is a cliff which
    appears exactly when the network is already unhealthy, and it ran twice per block regardless.

    Bypassed inside a write txn, like the other derived-read caches: in-txn reads see the block's own
    uncommitted attestations."""
    if kv_ops.in_write_txn():
        return _latest_settled_uncached(ns)
    key = (kv_ops.env_path(), kv_ops.write_generation(), ns)
    entry = _latest_settled_cache[0]
    if entry is not None and entry[0] == key:
        return entry[1]
    with _latest_settled_lock:
        entry = _latest_settled_cache[0]          # re-check: the herd resolves to one compute
        if entry is not None and entry[0] == key:
            return entry[1]
        result = _latest_settled_uncached(ns)
        _latest_settled_cache[0] = (key, result)
        return result


def _justified_descending(ns: str, k: int) -> list:
    """The `k` highest justified (cursor, root) pairs of `ns`, highest first, one root per cursor. The one walk behind
    latest_settled and recent_settled_roots. It runs inside every block's write transaction (where the caches below are
    bypassed), so it steps down one cursor at a time and shares one _Electorate: on 2026-12-22 the walk took a third of
    the relay's core thread, listing every cursor in history and recounting the electorate for each root it met."""
    reg = get_bonded_registry()
    if total_bonded_shares(reg) == 0:
        return []
    out, electorate = [], _Electorate(ns, reg)
    cursor = kv_ops.settlement_cursor_below(ns)
    while cursor >= 0:
        seen = set()
        for _v, root in kv_ops.settlements_for_cursor(ns, cursor):
            if root in seen:
                continue
            seen.add(root)
            if settlement_justified(ns, cursor, root, reg, electorate):
                out.append((cursor, root))
                break                                   # one justified root per cursor
        if len(out) >= max(1, int(k)):
            break
        cursor = kv_ops.settlement_cursor_below(ns, cursor)
    return out


def _latest_settled_uncached(ns: str = DEFAULT_NS):
    found = _justified_descending(ns, 1)
    return found[0] if found else (-1, None)


# recent_settled_roots cache: same single-reference generation-keyed pattern as latest_settled — AND the
# same herd lock. It is reached from every dividend_withdraw validation in the mempool merge, so after each
# write txn a dozen worker threads miss the generation key together; without the lock each re-ran the
# justification walk concurrently, exactly the 37s/block pattern latest_settled was locked for.
_recent_settled_cache = [None]
_recent_settled_lock = threading.Lock()


def recent_settled_roots(ns: str = DEFAULT_NS, k: int = 3):
    """The last `k` JUSTIFIED (cursor, root) pairs for `ns`, descending — the validity WINDOW for
    settlement-proven claims (dividend_withdraw). Validating a claim against ONLY latest_settled()
    meant every claim died the moment the next settle landed: a claim proven against root R became
    permanently unminable once R+1 justified, so the auto-claimer rebuilt it every epoch and the pool
    carried a growing graveyard of claims some peers held and others refused — measured as the
    dominant residual fork/slow-block driver on 2026-08-18 (16 dead claims in one pool). A window of
    the last k roots gives every claim ~k settle intervals to land; the per-(addr, nonce) NULLIFIER
    (kv_ops.dividend_nullifier_exists) already guarantees a claim pays at most once, against whichever
    root it proves.

    DETERMINISTIC: a pure read of committed settlement attestations + the bonded registry (both inside
    the L1 state root), same as latest_settled — every node at the same parent state derives the
    identical window. Memoised on the write generation; bypassed inside a write txn."""
    if kv_ops.in_write_txn():
        return _recent_settled_uncached(ns, k)
    key = (kv_ops.env_path(), kv_ops.write_generation(), ns, int(k))
    entry = _recent_settled_cache[0]
    if entry is not None and entry[0] == key:
        return entry[1]
    with _recent_settled_lock:
        entry = _recent_settled_cache[0]          # re-check: the herd resolves to one compute
        if entry is not None and entry[0] == key:
            return entry[1]
        result = _recent_settled_uncached(ns, k)
        _recent_settled_cache[0] = (key, result)
        return result


def _recent_settled_uncached(ns: str, k: int):
    return _justified_descending(ns, k)


def settled_header_commitment(ns: str = DEFAULT_NS):
    """The (exec_cursor, exec_root) the L1 block header commits to BIND L2 into the L1 hash chain: the
    highest L1-JUSTIFIED settled (cursor, root) for `ns` as of committed state, or the empty sentinel
    (-1, EXEC_GENESIS_ROOT) before any settlement is justified (so the field is always a valid 64-hex).

    This is a PURE read of on-chain settlement attestations + the bonded registry — BOTH of which already
    live in SNAPSHOT_DBS and are therefore already folded into the L1 state_root. So every node at the same
    parent state derives the IDENTICAL pair, which is exactly what makes it safe to fold into the block
    hash. The live per-block exec root can NOT be committed (the exec node applies only FINALIZED blocks —
    a ~FINALITY_DEPTH lag — in a separate process, and the root is expensive + prunable), so the strongest
    per-block-available L2 anchor is this justified SETTLED root. It binds the settled root into the
    immutable L1 hash (reorg-consistent, unforgeable-by-a-relay, first-class for exits/light-clients); it
    does NOT by itself re-derive the exec computation — that trust stays on the bonded settle quorum until
    the trustless proof path is enabled. Default ns only is committed EXPLICITLY; every other ns stays bound
    transitively through the settlement attestations already inside state_root."""
    # the sentinel is the generation's empty exec root (exec_root_b2.genesis_canary: the BLAKE2s root on gen 29, the
    # alghash constant on gen 28 — byte-identical there), so a gen-29 header never carries a Goldilocks root
    from execnode.exec_root_b2 import genesis_canary
    cursor, root = latest_settled(ns)
    if root is None:
        return -1, genesis_canary()
    return int(cursor), root


def _vote_activated(info: dict, current_epoch: int) -> bool:
    """A validator's bonded stake counts toward a treasury vote only once it has AGED
    TREASURY_VOTE_ACTIVATION_EPOCHS (anti flash/exchange capture). bond_since == 0 is genesis/fully-aged."""
    from protocol import TREASURY_VOTE_ACTIVATION_EPOCHS
    bs = int(info.get("bond_since", 0) or 0)
    return bs == 0 or (current_epoch - bs) >= TREASURY_VOTE_ACTIVATION_EPOCHS


def treasury_approving(pid: str, bonded_registry: dict, current_epoch: int, block_height) -> int:
    """The activated shares approving proposal `pid`, as the quorum counts them (the ONE sum: the payout rule and the
    page that shows the vote both read it). Each approval counts at the weight SNAPSHOTTED when the vote was cast, so
    topping up bonded stake AFTER voting cannot inflate it, and a voter no longer in the registry contributes nothing.
    INVARIANT (BLOCK_LEDGER_HEIGHT): never more than the voter's live activated stake. The denominator is live, so stake
    that left its voter and is counted there again would weigh in twice."""
    from protocol import BLOCK_LEDGER_HEIGHT
    live = block_height is not None and int(block_height) >= BLOCK_LEDGER_HEIGHT
    approving = 0
    for voter in kv_ops.treasury_voters(pid):
        info = bonded_registry.get(voter)
        if info is None:
            continue
        weight = kv_ops.treasury_vote_weight(pid, voter)
        if live:
            weight = min(weight, selection_shares(info["bonded"]) if _vote_activated(info, current_epoch) else 0)
        approving += weight
    return approving


def treasury_justified(pid: str, bonded_registry: dict, current_epoch: int, block_height) -> bool:
    """True when the ACTIVATED bonded shares that voted to approve treasury proposal `pid` STRICTLY EXCEED
    SETTLE_NUM/SETTLE_DEN of the total ACTIVATED bonded shares — the identical 2/3 stake quorum shape as
    settlement/finality (approving*SETTLE_DEN > total*SETTLE_NUM, integer-only). The electorate is bonded
    stake that has aged past TREASURY_VOTE_ACTIVATION_EPOCHS, so freshly-bonded stake neither approves NOR
    dilutes the vote. Sole authorization for a treasury_execute payout; the bonded lane IS the multisig.
    (doc/treasury.md §3.3)"""
    # DENOMINATOR: the live activated electorate (fresh stake is outside it entirely).
    total = sum(selection_shares(info["bonded"]) for info in bonded_registry.values() if _vote_activated(info, current_epoch))
    if total == 0:
        return False
    approving = treasury_approving(pid, bonded_registry, current_epoch, block_height)
    return approving * SETTLE_DEN > total * SETTLE_NUM
