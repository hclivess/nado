"""
Alias system: a human-readable name -> owner address, so a user can send to a short name instead of a
49-char ndo… address. Three on-chain ops via the reserved recipient "alias" (the operation is carried
in the tx `data`: {"op": "register"|"transfer"|"unregister", "name": <alias>, "to": <addr>}):

  * register    — claim a FREE name; the sender becomes the owner. Pays ALIAS_REGISTRATION_FEE (anti-squat).
  * transfer    — the owner reassigns the name to another address (`to`). Pays MIN_TX_FEE.
  * unregister  — the owner frees the name. Pays MIN_TX_FEE.

From ALIAS_MARKET_HEIGHT (issue #221), the MARKET: the owner `list`s a name at a price or `delist`s it, and anyone `buy`s a
listed name by sending exactly its price (to the seller) in the same tx that hands over the name. Registering then needs
a registered identity and ALIAS_REGISTRATION_FEE_V2.

And RESOLUTION: an ordinary transfer whose recipient is a registered alias credits the alias's CURRENT
owner (account_ops.reflect_transaction resolves it). All revert-symmetric with NO side record — the tx
`sender` is always the prior owner for transfer/unregister, and a register only succeeds on a free name,
so rollback restores the exact prior mapping (and reverts are LIFO, so resolution is consistent too).
"""
import re

from ops import kv_ops
from ops.address_ops import validate_address
from protocol import (RESERVED_RECIPIENTS, ALIAS_MIN_LEN, ALIAS_MAX_LEN,

                      ALIAS_REGISTRATION_FEE, MIN_TX_FEE, ALIAS_REGISTRATION_FEE_V2, ALIAS_PRICE_MAX,
                      alias_market_live)
from protocol import MSIG_PREFIX

_ALIAS_RE = re.compile(r"^[a-z][a-z0-9_-]*$")


def valid_alias_name(name) -> bool:
    """A syntactically valid, non-colliding alias name: ALIAS_MIN_LEN..ALIAS_MAX_LEN chars, lowercase
    [a-z0-9_-] starting with a letter, NOT a reserved word, and NOT address-shaped (does not VALIDATE as an
    address, and does not carry MSIG_PREFIX). Address-shapedness is a real check rather than a prefix sniff:
    the keyed-address prefix was removed at betanet-14, and startswith("") matches everything."""
    if not isinstance(name, str):
        return False
    if not (ALIAS_MIN_LEN <= len(name) <= ALIAS_MAX_LEN):
        return False
    if not _ALIAS_RE.match(name):
        return False
    if name in RESERVED_RECIPIENTS:
        return False
    # is_address() rather than a prefix sniff: with the prefix removed, startswith("") is true for every
    # name and this would reject the entire alias namespace.
    from ops.address_ops import is_address
    if is_address(name) or (MSIG_PREFIX and name.startswith(MSIG_PREFIX)):   # never alias-as-address
        return False
    return True


def resolve_alias(name):
    """The owner address if `name` is a registered alias, else None. A plain address / reserved word is
    not an alias (returns None), so callers do `resolve_alias(r) or r`."""
    if not isinstance(name, str) or not valid_alias_name(name):
        return None
    return kv_ops.alias_get(name)


def _op_fields(transaction):
    """(op, name, to) from an alias tx's `data`; raises AssertionError (rejecting the tx) when data
    isn't an object, so validate/apply never touch a malformed payload."""
    data = transaction.get("data")
    if not isinstance(data, dict):
        raise AssertionError("alias tx data must be an object")
    return data.get("op"), data.get("name"), data.get("to")


def _price(data):
    """The listing price a list/buy names: a positive int below 2^62 raw (never a bool or a float)."""
    p = (data or {}).get("price")
    assert isinstance(p, int) and not isinstance(p, bool) and 0 < p <= ALIAS_PRICE_MAX, f"Invalid alias price {p!r}"
    return p


def validate_alias_op(transaction, block_height=None):
    """Validate an `alias` reserved-recipient tx (raises on invalid). Reads committed alias state
    (deterministic). Fee sufficiency vs. the sender's balance is enforced by the spending validators.
    From ALIAS_MARKET_HEIGHT (protocol.alias_market_live): list / delist / buy exist, and register needs a registered
    identity and ALIAS_REGISTRATION_FEE_V2. Below it, exactly the three old ops and the old fee (history replays)."""
    sender = transaction["sender"]
    op, name, to = _op_fields(transaction)
    market = alias_market_live(block_height)
    data = transaction.get("data")
    if op == "buy" and market:
        assert transaction["amount"] == _price(data), "a buy sends exactly the price it names"
    else:
        assert transaction["amount"] == 0, "alias op moves no coins (amount must be 0)"
    assert valid_alias_name(name), f"Invalid alias name {name!r}"
    owner = kv_ops.alias_get(name)
    if op == "register":
        assert owner is None, f"Alias {name!r} is already registered"
        if market:
            # names are sellable from here, so a squatter's cost must be real: a device-attested identity and 1 NADO
            acc = kv_ops.get_account(sender) or {}
            assert int(acc.get("registered", 0) or 0) == 1, "only a registered identity can register an alias"
            assert transaction["fee"] >= ALIAS_REGISTRATION_FEE_V2, "alias registration fee too low"
        else:
            assert transaction["fee"] >= ALIAS_REGISTRATION_FEE, "alias registration fee too low"
    elif op == "transfer":
        assert owner == sender, f"Only the owner can transfer alias {name!r}"
        assert validate_address(to, allow_reserved=False), f"Invalid alias transfer target {to!r}"
        assert transaction["fee"] >= MIN_TX_FEE, "alias transfer fee too low"
    elif op == "unregister":
        assert owner == sender, f"Only the owner can unregister alias {name!r}"
        assert transaction["fee"] >= MIN_TX_FEE, "alias unregister fee too low"
    elif op == "list" and market:
        assert owner == sender, f"Only the owner can list alias {name!r}"
        _price(data)
        assert transaction["fee"] >= MIN_TX_FEE, "alias list fee too low"
    elif op == "delist" and market:
        assert owner == sender, f"Only the owner can delist alias {name!r}"
        assert kv_ops.alias_listing_get(name) is not None, f"Alias {name!r} is not listed"
        assert transaction["fee"] >= MIN_TX_FEE, "alias delist fee too low"
    elif op == "buy" and market:
        listing = kv_ops.alias_listing_get(name)
        assert listing is not None, f"Alias {name!r} is not for sale"
        # INVARIANT (kv_ops alias_listings): a listing lives only while its seller owns the name; checked anyway, so a
        # stale row can never sell a name its seller no longer holds
        assert listing[0] == owner, f"Alias {name!r} is not for sale"
        assert sender != owner, "you already own this alias"
        # the buyer names the price it agreed to: a seller re-pricing upward between view and inclusion fails the buy
        assert _price(data) == int(listing[1]), f"Alias {name!r} is listed at {listing[1]}, not {_price(data)}"
        assert transaction["fee"] >= MIN_TX_FEE, "alias buy fee too low"
    else:
        raise AssertionError(f"Unknown alias op {op!r}")


def _drop_listing(txid, name, revert):
    """An ownership change ends the name's listing (journaled, so its rollback brings it back). REGRESSION SITE: every op
    that changes a name's owner must call this — a listing that outlives its seller would sell the NEW owner's name at
    the old owner's price."""
    if revert:
        found, prior = kv_ops.alias_list_revert_pop(txid)
        if found and prior is not None:
            kv_ops.alias_listing_put(name, prior[0], prior[1])
        return
    prior = kv_ops.alias_listing_get(name)
    if prior is not None:                       # (no listing, no write: history before the market writes nothing new)
        kv_ops.alias_list_revert_put(txid, prior)
        kv_ops.alias_listing_del(name)


def apply_alias(transaction, sender, logger, revert=False):
    """Apply/revert the alias registry change. Owners are derivable from the tx (register only on a free name; the sender
    is the prior owner of a transfer / unregister / list / delist); a LISTING a tx overwrote or deleted is journaled by
    txid (kv_ops alias_list_revert). Returns the SELLER for a buy (whom the price is paid to), else None."""
    op, name, to = _op_fields(transaction)
    txid = transaction["txid"]
    if op == "register":
        kv_ops.alias_del(name) if revert else kv_ops.alias_put(name, sender)
    elif op == "transfer":
        kv_ops.alias_put(name, sender if revert else to)   # revert restores the sender as owner
        _drop_listing(txid, name, revert)
    elif op == "unregister":
        kv_ops.alias_put(name, sender) if revert else kv_ops.alias_del(name)
        _drop_listing(txid, name, revert)
    elif op == "list":
        if revert:
            found, prior = kv_ops.alias_list_revert_pop(txid)
            if found and prior is not None:
                kv_ops.alias_listing_put(name, prior[0], prior[1])   # a re-price: the old price back
            else:
                kv_ops.alias_listing_del(name)
        else:
            prior = kv_ops.alias_listing_get(name)
            if prior is not None:
                kv_ops.alias_list_revert_put(txid, prior)
            kv_ops.alias_listing_put(name, sender, transaction["data"]["price"])
    elif op == "delist":
        _drop_listing(txid, name, revert)
    elif op == "buy":
        if revert:
            found, prior = kv_ops.alias_list_revert_pop(txid)
            assert found and prior is not None, f"no journaled listing to restore for buy {txid}"
            seller = prior[0]
            kv_ops.alias_listing_put(name, prior[0], prior[1])
            kv_ops.alias_put(name, seller)
            return seller
        prior = kv_ops.alias_listing_get(name)
        kv_ops.alias_list_revert_put(txid, prior)
        kv_ops.alias_listing_del(name)
        kv_ops.alias_put(name, sender)
        return prior[0]
    return None
