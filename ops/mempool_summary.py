"""What the mempool holds for one address: the coins on their way in and out, before a block confirms them.

Pure over (pool, address, height); the only reads are alias lookups and the L1 record of exits already paid."""
from ops import kv_ops
from ops.address_ops import is_address
from ops.transaction_ops import reserved_uniqueness_key
from protocol import DEFAULT_NS

# Exits that pay one recorded amount exactly once, however many claims of it are sent.
ONE_SHOT_EXITS = ("bridge_withdraw", "unshield", "withdraw")


def exit_paid_out(tx) -> bool:
    """True when L1 has already paid the record this exit claims, so this copy can never enter a block."""
    data = tx.get("data") if isinstance(tx.get("data"), dict) else {}
    recipient, addr, nonce = tx.get("recipient"), data.get("addr"), data.get("nonce")
    if recipient == "bridge_withdraw":
        return kv_ops.bridge_nullifier_exists(data.get("ns", DEFAULT_NS), addr, nonce)
    if recipient == "unshield":
        return kv_ops.shield_nullifier_exists(addr, nonce)
    return kv_ops.unbond_get(tx.get("sender")) is None       # withdraw: the pending unbond is gone once paid


def summarize(pool, addr, height, resolve_alias, paid_out=exit_paid_out):
    """{address, height, free_in, free_out, exec_in, exec_out, txs}. Expired leftovers are skipped."""
    free_in = free_out = exec_in = exec_out = 0
    # HALT-CLASS belt (audit 2026-07): read UNVALIDATED payload numbers through a safe coercion. A
    # non-int data field used to make this O(mempool) scan's bare int() raise, and the one outer
    # except returned 403 for EVERY address while the poison sat in the pool. Admission now rejects
    # such a blob so it cannot be pooled; this keeps the endpoint up even if one somehow were.
    def _si(x):
        return int(x) if isinstance(x, int) and not isinstance(x, bool) else 0
    txs, exits_seen = [], set()
    for tx in list(pool):
        if not isinstance(tx, dict):
            continue
        if int(tx.get("max_block") or 0) <= height:
            continue    # expired leftover — can never enter a block, so it isn't "confirming"
        sender, recipient = tx.get("sender"), tx.get("recipient")
        amount, fee = int(tx.get("amount") or 0), int(tx.get("fee") or 0)
        data = tx.get("data") if isinstance(tx.get("data"), dict) else {}
        # ONE PAYOUT PER RECORD (user report 2026-12-31: a 5 NADO cash-out read "10 on the way", also after it had
        # arrived). The pool can hold several claims of one exit — the wallet tab, a game's background signer and a
        # reload each send their own — and L1 pays exactly one. INVARIANT: a claim adds to the total once per record and
        # only while L1 has not paid that record; every other copy is dead weight that stays pooled until its max_block.
        if recipient in ONE_SHOT_EXITS:
            key = repr(reserved_uniqueness_key(tx))
            if key in exits_seen or paid_out(tx):
                continue
            exits_seen.add(key)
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
                to = resolve_alias(recipient) or recipient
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
