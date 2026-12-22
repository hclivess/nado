from .data_ops import get_byte_size

_SIZE_CACHE = {}          # txid -> get_byte_size(tx). SOUND because txid commits the tx content, so a
_SIZE_CACHE_MAX = 20000   # given txid always has the same size; a different body is a different txid.


def _tx_size(tx):
    """Byte size of one tx, memoised on its txid.

    The under-limit fast path used to be `get_byte_size(buffer)`, which repr()s the ENTIRE mempool just
    to answer "am I under the cap" — 13 ms and ~6 MB of garbage per call at a full 4 MiB pool, on the
    ~1 Hz core pass, every pass, forever. Sizing per tx and summing is the same measure the eviction
    loop below already uses (so the gate and the loop can no longer disagree) and it caches: after the
    first sight of a tx, the check is a dict lookup.

    Non-consensus by construction — get_byte_size is explicitly non-deterministic across builds."""
    txid = tx.get("txid")
    if txid is None:
        return get_byte_size(tx)
    size = _SIZE_CACHE.get(txid)
    if size is None:
        if len(_SIZE_CACHE) >= _SIZE_CACHE_MAX:
            _SIZE_CACHE.clear()          # cheap bound; the pool re-populates it in one pass
        size = _SIZE_CACHE[txid] = get_byte_size(tx)
    return size


def cull_buffer(buffer, limit) -> list:
    """Keep the pool under `limit` bytes (LOCAL anti-DoS policy, not consensus): the lowest fees go first, ties by txid so
    nodes with one pool keep one pool, and a fee-exempt transaction never goes.
    INVARIANT: "fee-exempt" is fee == 0, the test memserver._free_pool_admit bounds per sender. validate_transaction lets
    only the exempt kinds through with a zero fee, so no list of them is needed: the list that stood here never learned of
    `duty`, `unshield` or the swap and invite exits, and a full pool dropped the validators' votes before any paid spam.
    Sizes are computed once and a running total is kept; measuring the rest again after each drop took minutes in a flood."""
    sizes = {id(tx): _tx_size(tx) for tx in buffer}
    total = sum(sizes.values())
    if total <= limit:
        return buffer
    drop = set()
    for tx in sorted((t for t in buffer if t.get("fee") != 0), key=lambda t: (t.get("fee") or 0, str(t.get("txid")))):
        if total <= limit:
            break
        drop.add(id(tx))
        total -= sizes[id(tx)]
    return [t for t in buffer if id(t) not in drop] if drop else buffer


def get_from_pool(pool, source, target):
    """project one field of the peer status pool into `target` IN PLACE: target[peer] =
    status[source] for every peer. Iterates a shallow copy so a concurrent status refresh from
    another loop cannot resize the dict mid-iteration. .get(): a peer status admitted WITHOUT the
    field (version skew, malicious minimal dict) must not KeyError — that aborted EVERY consensus
    pass forever (the peer answers /status fine, so it was never purged), freezing the majority +
    heaviest-tip refresh. A None value is already handled by the callers' None guards."""
    for item in pool.copy().items():
        target[item[0]] = item[1].get(source)
