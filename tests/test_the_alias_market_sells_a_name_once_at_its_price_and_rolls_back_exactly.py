"""THE ALIAS MARKET SELLS A NAME ONCE, AT ITS PRICE, AND ROLLS BACK EXACTLY (issue #221; operator 2026-12-07: "aliases
should follow nft standards and be dex tradeable" -> "L1 marketplace only" + "registered identity + higher fee").
ops/alias_ops (list / delist / buy, the registration rule), ops/account_ops (the seller is paid), kv_ops alias_listings.

Under BOTH rule sets (ALIAS_MARKET_HEIGHT moved to 1000 here):

  OLD (height 999) — list / delist / buy do not exist; a buy carrying coins is refused; anyone registers at the old fee.
  NEW (height 1000):
  1. registering needs a registered identity and 1 NADO;
  2. only the owner lists, at a positive int price below 2^62 (never 0, negative, a bool or a float); the name keeps
     resolving to its owner while listed; re-listing re-prices;
  3. a buy sends EXACTLY the listed price it names — a wrong price, a wrong amount, the owner buying, an unlisted name are
     refused; the buyer pays price + fee, the seller receives the price, the name is the buyer's, the listing is gone, and
     the same listing cannot sell twice;
  4. every ownership change ends the listing (transfer, unregister), so a new owner is never sold at the old price;
  5. EVERY op rolls back exactly — owner, listing (including a re-price's old price), both balances;
  6. a sale is filed in the SELLER's history as the coins are, through the real block index and its exact unindex;
  7. listings are consensus state (in the snapshot and root), their journal is not; the carry takes them with the names.

Run: python3 tests/test_the_alias_market_sells_a_name_once_at_its_price_and_rolls_back_exactly.py
"""
import os, sys, tempfile, logging
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-aliasmarket-")    # never the live database (assign)
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
logger = logging.getLogger("aliasmarket"); logger.addHandler(logging.NullHandler())
from genesis import create_indexers                                      # noqa: E402
create_indexers()
import protocol as P                                                     # noqa: E402
from ops import kv_ops, alias_ops                                        # noqa: E402
from ops.account_ops import create_account, get_account, reflect_transaction   # noqa: E402
from ops.transaction_ops import (construct_alias_tx, validate_transaction, index_transactions,   # noqa: E402
                                 unindex_transactions)
from ops.key_ops import generate_keys                                    # noqa: E402

fails = 0


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  [{detail}]"))
    fails += 0 if ok else 1


def refused(tx, h):
    try:
        validate_transaction(tx, logger, h)
        return False
    except Exception as e:
        if os.environ.get("WHY"):
            print("   why:", repr(e)[:200])
        return True


GATE = 1000
P.ALIAS_MARKET_HEIGHT = GATE                     # protocol.alias_market_live reads the module value at call time
OLD, NEW = GATE - 1, GATE
NADO, FEE = 10 ** 10, P.MIN_TX_FEE


def key(bal, registered=0):
    kd = generate_keys()
    create_account(kd["address"], balance=bal, registered=registered)
    return kd


def bal(kd):
    return get_account(kd["address"])["balance"]


def tx(kd, op, name, h, fee=FEE, **kw):
    return construct_alias_tx(kd, op, name, max_block=h, fee=fee, **kw)


def apply(t, h, revert=False):
    reflect_transaction(t, logger, h, revert=revert)


def state(name, *kds):
    return (kv_ops.alias_get(name), kv_ops.alias_listing_get(name), tuple(bal(k) for k in kds))


SELLER = key(100 * NADO, registered=1)
BUYER = key(100 * NADO, registered=1)
OTHER = key(100 * NADO, registered=0)

# ---- the OLD rules ----------------------------------------------------------------------------------------------------
t = tx(OTHER, "register", "oldname", OLD, fee=P.ALIAS_REGISTRATION_FEE)
check("OLD: an unregistered account registers at the old fee", not refused(t, OLD))
apply(t, OLD)
for op, kw in (("list", {"price": NADO}), ("delist", {}), ("buy", {"price": NADO})):
    check(f"OLD: '{op}' does not exist below the height", refused(tx(OTHER if op != "buy" else BUYER, op, "oldname", OLD, **kw), OLD))

# ---- 1. registration ----------------------------------------------------------------------------------------------------
check("1. NEW: an unregistered account cannot register a name", refused(tx(OTHER, "register", "squat", NEW, fee=P.ALIAS_REGISTRATION_FEE_V2), NEW))
check("1. NEW: a registered identity at the old fee cannot", refused(tx(SELLER, "register", "squat", NEW, fee=P.ALIAS_REGISTRATION_FEE), NEW))
t = tx(SELLER, "register", "goldname", NEW, fee=P.ALIAS_REGISTRATION_FEE_V2)
check("1. NEW: a registered identity paying 1 NADO can", not refused(t, NEW) and P.ALIAS_REGISTRATION_FEE_V2 == NADO)
apply(t, NEW)

# ---- 2. listing ---------------------------------------------------------------------------------------------------------
check("2. only the owner lists", refused(tx(BUYER, "list", "goldname", NEW, price=NADO), NEW))
for bad in (0, -1, True, 1.5, 1 << 62, "5"):
    t = tx(SELLER, "list", "goldname", NEW, price=1)
    t["data"]["price"] = bad
    check(f"2. a price of {bad!r} is refused", refused(t, NEW))
t = tx(SELLER, "list", "goldname", NEW, price=7 * NADO, )
check("2. the owner lists at a price", not refused(t, NEW))
before = state("goldname", SELLER)
apply(t, NEW)
check("2. ...the listing is [seller, price] and the name still resolves to its owner",
      kv_ops.alias_listing_get("goldname") == [SELLER["address"], 7 * NADO] and alias_ops.resolve_alias("goldname") == SELLER["address"])
apply(t, NEW, revert=True)
check("5. a listing rolls back exactly (no listing, the fee back)", state("goldname", SELLER) == before, (state("goldname", SELLER), before))
apply(t, NEW)
t2 = tx(SELLER, "list", "goldname", NEW, price=9 * NADO)
apply(t2, NEW)
check("2. re-listing re-prices", kv_ops.alias_listing_get("goldname") == [SELLER["address"], 9 * NADO])
apply(t2, NEW, revert=True)
check("5. ...and its rollback restores the OLD price, not no listing", kv_ops.alias_listing_get("goldname") == [SELLER["address"], 7 * NADO])

# ---- 3. buying ---------------------------------------------------------------------------------------------------------------
check("3. a buy naming another price is refused", refused(tx(BUYER, "buy", "goldname", NEW, price=6 * NADO), NEW))
t = tx(BUYER, "buy", "goldname", NEW, price=7 * NADO); t["amount"] = 6 * NADO
check("3. a buy whose amount is not its price is refused", refused(t, NEW))
check("3. the owner cannot buy its own name", refused(tx(SELLER, "buy", "goldname", NEW, price=7 * NADO), NEW))
check("3. an unlisted name cannot be bought", refused(tx(BUYER, "buy", "oldname", NEW, price=NADO), NEW))
buy = tx(BUYER, "buy", "goldname", NEW, price=7 * NADO)
check("3. a buy at the listed price validates", not refused(buy, NEW))
before = state("goldname", SELLER, BUYER)
apply(buy, NEW)
after = state("goldname", SELLER, BUYER)
check("3. the buyer pays price + fee, the seller receives the price, the name is the buyer's, the listing is gone",
      after == (BUYER["address"], None, (before[2][0] + 7 * NADO, before[2][1] - 7 * NADO - FEE)), (before, after))
check("3. ...sends to the name now reach the buyer", alias_ops.resolve_alias("goldname") == BUYER["address"])
check("3. the same listing cannot sell twice", refused(tx(OTHER, "buy", "goldname", NEW, price=7 * NADO), NEW))
apply(buy, NEW, revert=True)
check("5. a sale rolls back exactly: owner, listing and both balances", state("goldname", SELLER, BUYER) == before,
      (state("goldname", SELLER, BUYER), before))

# ---- 4. an ownership change ends the listing ------------------------------------------------------------------------------------
before = state("goldname", SELLER)
t = tx(SELLER, "transfer", "goldname", NEW, to=OTHER["address"])
apply(t, NEW)
check("4. a transfer ends the listing (the new owner is never sold at the old owner's price)",
      kv_ops.alias_get("goldname") == OTHER["address"] and kv_ops.alias_listing_get("goldname") is None
      and refused(tx(BUYER, "buy", "goldname", NEW, price=7 * NADO), NEW))
apply(t, NEW, revert=True)
check("5. ...and its rollback brings the listing back with the owner", state("goldname", SELLER) == before)
t = tx(SELLER, "unregister", "goldname", NEW)
apply(t, NEW)
check("4. unregistering ends the listing", kv_ops.alias_get("goldname") is None and kv_ops.alias_listing_get("goldname") is None)
apply(t, NEW, revert=True)
check("5. ...and its rollback brings both back", state("goldname", SELLER) == before)
t = tx(SELLER, "delist", "goldname", NEW)
check("2. only a listed name can be delisted, by its owner", refused(tx(BUYER, "delist", "goldname", NEW), NEW) and not refused(t, NEW))
apply(t, NEW)
check("2. delisting ends the listing, the name stays the owner's", state("goldname", SELLER)[:2] == (SELLER["address"], None))
check("2. ...and a delisted name cannot be delisted again", refused(tx(SELLER, "delist", "goldname", NEW), NEW))
apply(t, NEW, revert=True)
check("5. a delist rolls back exactly", state("goldname", SELLER) == before)

# ---- 6. the sale in the seller's history, through the real block index -------------------------------------------------------------
H = NEW + 5
buy = tx(BUYER, "buy", "goldname", H, price=7 * NADO)
before = state("goldname", SELLER, BUYER)
index_transactions({"block_number": H, "block_transactions": [buy]}, [buy], logger)
hist = lambda kd: [txid for _bn, txid in kv_ops.tx_of_account(kd["address"], 0, 100)]   # [(block_number, txid)]
check("6. a sale is filed in the seller's history (the coins went there) and the buyer's",
      buy["txid"] in hist(SELLER) and buy["txid"] in hist(BUYER), (hist(SELLER), hist(BUYER)))
unindex_transactions({"block_number": H, "block_transactions": [buy]}, logger, H)
check("6. ...and the block's unindex removes it and restores the state exactly",
      buy["txid"] not in hist(SELLER) and buy["txid"] not in hist(BUYER) and state("goldname", SELLER, BUYER) == before)
check("5. no journal row is left behind by a rolled-back block", kv_ops.alias_list_revert_get(buy["txid"]) is None)

# ---- 7. consensus state, carry ---------------------------------------------------------------------------------------------------
check("7. listings are in the snapshot (and so the root); their journal is node-local",
      "alias_listings" in kv_ops.SNAPSHOT_DBS and "alias_list_revert" not in kv_ops.SNAPSHOT_DBS)
carry = open(os.path.join(ROOT, "tools", "alphanet6_carryforward.py")).read()
gen = open(os.path.join(ROOT, "genesis.py")).read()
rk = open(os.path.join(ROOT, "tools", "rekey_v2.py")).read()
check("7. a reroll carries names for sale with their names (collected, re-keyed, seeded only while the seller owns it)",
      '"alias_listings": alias_listings' in carry and 'x["alias_listings"]' in rk and "_owners.get(name) == seller" in gen)

print(f"\n{'ALL PASS — the alias market sells a name once, at its price, and rolls back exactly' if not fails else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)
