"""The mempool door: what a node declines to POOL, whatever consensus would say of it. Node policy, never a validity rule:
a block is judged by validate_transaction alone, so history replays untouched by anything here.

INVARIANT: a rule about HOW a client builds its transaction applies only to user_origin, a transaction handed over by its
owner. Refused at its own entry door it exists on no node, so pools cannot differ by it. Gossip passes, because two nodes
that refuse different gossip hold different pools and build different blocks."""
from protocol import TX_LANDING_WINDOW

# Blocks a claim gives the network to see it before it may be mined. Wallets running a stale cached interface.js built
# claims with no min_block, and those seeded splits at h67961, h68851, h79050 and h80403.
PROPAGATION_BLOCKS = 4

# One in flight per sender: a second copy can never pay, release or register more. Wallets re-sent these on every poll until
# the first one landed: ~20 withdrawals shown as phantom credit, 19 copies of one dividend claim, 50 pooled registrations.
ONE_IN_FLIGHT = {
    "withdraw": "unbond withdrawal already pending — the earlier claim is still waiting to land",
    "dividend_withdraw": "dividend claim already pending — the earlier claim is still waiting to land",
    "register": "registration already pending — the earlier attempt is still waiting to land",
}

# Every honest validator sends the merged `duty` (doc/consensus-aggregation.md), which bounds the consensus load of an
# epoch to its committee. The single forms stay valid in blocks, because history carries them.
SUPERSEDED = frozenset(("attest", "commit", "reveal"))

# Messages whose sender may have no account row yet, so "Empty account" does not apply. Each is bounded by CONSENSUS: a
# registration and an enrolment by the vendor-signed device behind them, the other enrolment messages by the open record they
# answer, a legacy claim and an unshield by the one balance or exit they consume. Two were once left out and each stopped
# someone: tpm_commit comes from a throwaway identity (the first enrolment on real silicon ended there), and a private
# payment's recipient has no account until its first unshield lands.
# INVARIANT: never add a kind that validate_transaction does not bound itself. tpm_ready was here, and it let a never-funded
# address create accounts for free (protocol.py "NO FREE REPEATABLE TRANSACTIONS").
NO_ACCOUNT_NEEDED = frozenset(("register", "tpm_enrol", "tpm_challenge", "tpm_commit", "tpm_reveal", "legacy_claim",
                               "unshield"))

# Enrolment messages that "must land in a later block" than the one they answer (landing_height below).
_ANSWERS = frozenset(("tpm_challenge", "tpm_commit", "tpm_reveal"))


def _data(tx) -> dict:
    d = tx.get("data")
    return d if isinstance(d, dict) else {}


def _min_block(tx) -> int:
    """The first block a tx allows itself. A value that is not a number counts as none: one peer's malformed message must
    not raise here and take the rest of its batch with it."""
    m = tx.get("min_block")
    return m if isinstance(m, int) else 0


def _is_dividend_claim(tx) -> bool:
    """The claim, or the execution-layer blob that asks for it. Any other blob (a game, a dapp) is left alone."""
    return tx.get("recipient") == "dividend_withdraw" or (
        tx.get("recipient") == "blob" and _data(tx).get("op") == "collect_dividend")


def _in_flight(tx, pool) -> bool:
    """Does the pool hold this sender's earlier copy? Two dividend claims are copies only when their nonce is the same."""
    kind = tx.get("recipient")
    return any(t.get("recipient") == kind and t.get("sender") == tx.get("sender")
               and (kind != "dividend_withdraw" or _data(t).get("nonce") == _data(tx).get("nonce"))
               for t in pool)


def refusal(tx, tip: int, pool, user_origin: bool):
    """Why this transaction is not pooled, or None. Reads no database: a stale re-gossiped tx is the commonest refusal under
    load (peers re-serve their whole pool every second) and must cost integer compares, not a lookup."""
    if tx["max_block"] <= tip:              # selection needs max_block above the tip, so one AT the tip can never be mined
        return "Target block too low"
    if tx["max_block"] > tip + TX_LANDING_WINDOW:
        return "Target block too high"
    kind = tx.get("recipient")
    if user_origin:
        if _is_dividend_claim(tx) and _min_block(tx) < tip + PROPAGATION_BLOCKS:
            return ("min_block missing or too near: refresh your wallet — claims must give the network time to propagate "
                    "before they can be mined")
        if kind in ONE_IN_FLIGHT and _in_flight(tx, pool):
            return ONE_IN_FLIGHT[kind]
    if kind in SUPERSEDED:
        return "Superseded by the merged `duty` tx"
    return None


def landing_height(tx, tip: int) -> int:
    """The height a pooled tx is judged at: the tip, except for an enrolment answer, which is judged where it can first land.
    Judged at the tip, a commit sent while the last challenge was still the tip was refused, though it could only ever land
    after it, and the shipped helper exits on that refusal (2026-10-06). Every block re-validates at its real height.
    INVARIANT: only _ANSWERS — never a recipient whose rules read the current state at the tip."""
    return max(tip + 1, _min_block(tx)) if tx.get("recipient") in _ANSWERS else tip
