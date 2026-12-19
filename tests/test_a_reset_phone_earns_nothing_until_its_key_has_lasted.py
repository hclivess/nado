"""A RESET PHONE EARNS NOTHING UNTIL ITS KEY HAS LASTED (protocol.py "A NEW PHONE KEY EARNS AFTER IT HAS LASTED").

A factory reset gives a phone a new Android ID, so the NADO app attests a new phone key and nothing links it to the old
one. Before the gate each reset signed up one more identity, present for a whole android-key lease (~41 h) and earning
from its first block. From PHONE_KEY_SEASON_HEIGHT a phone key new to an identity SEASONS: the identity stays present
with its fidelity, but weighs 0 in the open draw and the dividend until the SAME key renews it FIDELITY_MIN_GAP_EPOCHS
(~22 h) after it started. Pinned under BOTH rule sets:
  1. below the gate a new phone key starts nothing and earns from its first epoch (history replays);
  2. from it a new key weighs 0 in the open draw, the wallet's mining estimate and the dividend — also when that epoch is
     replayed after the key has seasoned;
  3. a renewal closer than FIDELITY_MIN_GAP_EPOCHS keeps it seasoning; the same key renewing at the gap earns;
  4. churn: identities made one reset after another on one phone earn nothing while each key lasts under the gap;
  5. a statement proving the bound phone (its certificate or raw-bytes key IS the current device) starts nothing, a move
     to another phone does, and a non-phone class never does;
  6. a rollback restores the account byte-identically (the journal, not a pop);
  7. liveness: when every open identity is seasoning the draw still seats one, and it seats only seasoned ones otherwise;
  8. the gate is generation-keyed and in the ledger.
Run: python3 tests/test_a_reset_phone_earns_nothing_until_its_key_has_lasted.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-key-season-")
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import hashlib, json, logging, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "tests"))
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()
import protocol as P
from ops import kv_ops, account_ops, dividend_ops, mining_ops

import _harness
_report = _harness.Report()
check = _report.check

LIVE_GATE = P.PHONE_KEY_SEASON_HEIGHT
EL = P.EPOCH_LENGTH
GAP = P.FIDELITY_MIN_GAP_EPOCHS
GATE_EPOCH = 100
P.PHONE_KEY_SEASON_HEIGHT = GATE_EPOCH * EL
log = logging.getLogger("key-season-test")


def key(tag, cls="android-key"):
    return f"{cls}:" + hashlib.sha256(tag.encode()).hexdigest()


def reg(addr, epoch, dk, revert=False, cert_key=None, legacy_key=None):
    account_ops.apply_register(address=addr, epoch=epoch, logger=log, revert=revert, device_key=dk,
                               permanent=dk.split(":", 1)[0] in P.permanent_classes_at(epoch * EL),
                               legacy_key=legacy_key, height=epoch * EL, cert_key=cert_key)


def seasoning(addr, epoch):
    return bool(account_ops.get_open_registry(epoch).get(addr, {}).get("seasoning"))


def open_w(addr, epoch):
    info = account_ops.get_open_registry(epoch).get(addr)
    return None if info is None else mining_ops.open_weight(info, epoch)


def paid(addr, epoch):
    return addr in dividend_ops.weights_at_epoch(epoch)


# ---- 1. below the gate ------------------------------------------------------------------------------------------------
reg("old_phone", 50, key("old-phone"))
reg("pre_new", 60, key("pre-new"))
check("1. below the gate a new phone key writes no key start",
      "keystarts" not in (kv_ops.get_account("pre_new") or {}), kv_ops.get_account("pre_new"))
check("1. below the gate a new phone key weighs in the open draw and the dividend from its first epoch",
      not seasoning("pre_new", 60) and open_w("pre_new", 60) > 0 and paid("pre_new", 61),
      (open_w("pre_new", 60), dividend_ops.weights_at_epoch(61)))

# ---- 2/3. from the gate ------------------------------------------------------------------------------------------------
S = 110
reg("newbie", S, key("newbie"))
check("2. from the gate a new phone key starts a season at its epoch",
      kv_ops.get_account("newbie").get("keystarts") == [S], kv_ops.get_account("newbie"))
check("2. a seasoning identity is present (in the registry) but weighs 0 in the open draw",
      "newbie" in account_ops.get_open_registry(S) and open_w("newbie", S) == 0)
check("2. a seasoning identity is absent from the dividend weights", not paid("newbie", S + 1))
reg("newbie", S + GAP - 1, key("newbie"))
check("3. a renewal one epoch short of FIDELITY_MIN_GAP_EPOCHS keeps it seasoning",
      seasoning("newbie", S + GAP - 1) and open_w("newbie", S + GAP - 1) == 0 and not paid("newbie", S + GAP - 1))
# 2b. the wallet is TOLD why a present phone earns 0 (2026-12-19: an owner saw "collecting 0.0000 · dividend 0.0000" beside
# "Collecting" and asked whether it was broken). mining_status names the season and the epoch the key has lasted from.
from ops import block_ops
block_ops.epoch_beacon = lambda e: "00" * 32           # no blocks in this DB; the beacon does not enter any weight
block_ops.get_block_reward = lambda *a, **k: 10 ** 10
block_ops.bonded_registry_for_epoch = lambda e: {}     # nobody bonded here; the open lane is what is under test
ms = block_ops.mining_status("newbie", (S + GAP - 1) * EL, 6)
check("2b. mining_status reports a seasoning key, its 0 open weight and the epoch its season can end",
      ms["registered_present"] and ms["seasoning"] is True and ms["my_open_weight"] == 0
      and ms["season_ends_epoch"] == S + GAP, {k: ms.get(k) for k in ("seasoning", "season_ends_epoch", "my_open_weight")})
ms_old = block_ops.mining_status("old_phone", (S + GAP - 1) * EL, 6)
check("2b. an identity that is not seasoning reports seasoning False and no end epoch",
      ms_old["seasoning"] is False and ms_old["season_ends_epoch"] is None, ms_old.get("seasoning"))
reg("newbie", S + GAP, key("newbie"))
check("3. the same key renewing FIDELITY_MIN_GAP_EPOCHS after it started earns",
      not seasoning("newbie", S + GAP) and open_w("newbie", S + GAP) > 0 and paid("newbie", S + GAP))
ms2 = block_ops.mining_status("newbie", (S + GAP) * EL, 6)
check("2b. once the key has lasted, mining_status stops reporting the season",
      ms2["seasoning"] is False and ms2["season_ends_epoch"] is None and ms2["my_open_weight"] > 0,
      {k: ms2.get(k) for k in ("seasoning", "season_ends_epoch", "my_open_weight")})
src_js = open(os.path.join(ROOT, "static", "interface.js")).read()
check("2b. the wallet shows the season line instead of bare collecting/dividend zeros",
      "if (ms.seasoning)" in src_js and "mine.seasoningUntil" in src_js and "mine.seasoningNext" in src_js)
check("2. replaying an epoch inside the season after the key seasoned still pays it nothing",
      not paid("newbie", S + 5) and not paid("newbie", S + GAP - 1))
check("3. the identity kept its fidelity through the season (seasoning is not a lapse)",
      int(kv_ops.get_account("newbie").get("fidelity", 0)) >= 1, kv_ops.get_account("newbie"))

# ---- 4. churn: one phone, one reset an hour ---------------------------------------------------------------------------
churn = []
for i in range(40):                                  # ~ one reset every 9 epochs (~1 h) across the lease
    a, e = f"reset_{i}", S + i * 9
    reg(a, e, key(f"reset-{i}"))
    churn.append((a, e))
earning = [a for a, e in churn for E in range(e, e + P.LEASE_EPOCHS_BY_CLASS["android-key"], 37)
           if open_w(a, E) or paid(a, E)]
check("4. forty identities made one factory reset after another (each key wiped, never renewed) earn nothing, ever",
      not earning, earning[:5])

# ---- 5. the same phone, another phone, another class --------------------------------------------------------------
reg("app_move", 70, key("app-cert"))                   # bound before the gate under its certificate key
reg("app_move", 120, key("app-dev"), cert_key=key("app-cert"))
check("5. a statement whose certificate key IS the bound device (the app's move to its phone id) starts nothing",
      "keystarts" not in kv_ops.get_account("app_move") and open_w("app_move", 120) > 0)
reg("raw_move", 70, key("raw-bytes"))
reg("raw_move", 120, key("raw-canon"), legacy_key=key("raw-bytes"))
check("5. a statement whose carried raw-bytes key IS the bound device starts nothing",
      "keystarts" not in kv_ops.get_account("raw_move"))
reg("old_phone", 130, key("old-phone"))
check("5. a pre-gate phone renewing with its own key starts nothing",
      "keystarts" not in kv_ops.get_account("old_phone") and open_w("old_phone", 130) > 0)
reg("old_phone", 140, key("new-phone"))
check("5. the same identity moving to another phone key seasons it",
      kv_ops.get_account("old_phone").get("keystarts") == [140] and open_w("old_phone", 140) == 0)
reg("chip", 120, key("chip", cls="ek"))
check("5. a non-phone class (a TPM chip) never seasons", "keystarts" not in kv_ops.get_account("chip"))

# ---- 6. rollback is the exact inverse ---------------------------------------------------------------------------------
before = kv_ops.get_account("old_phone")
reg("old_phone", 150, key("third-phone"))
check("6. a second move appends a second start", kv_ops.get_account("old_phone").get("keystarts") == [140, 150])
reg("old_phone", 150, key("third-phone"), revert=True)
check("6. rolling the move back restores the account doc exactly", kv_ops.get_account("old_phone") == before,
      (before, kv_ops.get_account("old_phone")))
before = kv_ops.get_account("fresh") or None
reg("fresh", 160, key("fresh"))
reg("fresh", 160, key("fresh"), revert=True)
check("6. rolling back a first registration leaves no `keystarts` behind",
      "keystarts" not in (kv_ops.get_account("fresh") or {}), kv_ops.get_account("fresh"))

# ---- 7. liveness of the draw --------------------------------------------------------------------------------------
beacon = "ab" * 32
all_seasoning = {f"s{i}": {"fidelity": 3, "bonded": 0, "seasoning": True} for i in range(5)}
seats = [mining_ops.select_producer_two_lane(dict(all_seasoning), {}, beacon, GATE_EPOCH * EL + s) for s in range(EL)]
check("7. when every open identity is seasoning (and nothing is bonded) every slot still seats a producer",
      all(w in all_seasoning for w in seats), seats)
mixed = dict(all_seasoning, seasoned={"fidelity": 1, "bonded": 0})
seats = [mining_ops.select_producer_two_lane(dict(mixed), {}, beacon, GATE_EPOCH * EL + s) for s in range(EL)]
check("7. beside one seasoned identity, no seasoning one is ever seated", set(seats) == {"seasoned"}, set(seats))
plain = {k: {kk: vv for kk, vv in v.items() if kk != "seasoning"} for k, v in mixed.items()}
check("7. with nobody seasoning (every epoch below the gate) the draw is exactly the old one",
      [mining_ops.select_producer_two_lane(dict(plain), {}, beacon, s) for s in range(EL)] ==
      [mining_ops._weighted_draw(plain, lambda i: mining_ops.open_shares(i.get("fidelity"), 0), beacon, s)
       for s in range(EL)])

# ---- the pure rule, and the gate -------------------------------------------------------------------------------------
check("8. key_seasoning: no start = never; a start after the epoch is ignored; the gap is exact",
      not P.key_seasoning(None, 5, 5) and not P.key_seasoning([10], 5, 5) and P.key_seasoning([10], 10 + GAP - 1, 400)
      and not P.key_seasoning([10], 10 + GAP, 400) and P.key_seasoning([10, 300], 300, 300))
src = open(os.path.join(ROOT, "protocol.py")).read()
check("8. the gate is generation-keyed and live from block 1 on a fresh chain",
      re.search(r"^PHONE_KEY_SEASON_HEIGHT = \d+ if CHAIN_GENERATION == 29 else 1\b", src, re.M) is not None
      and (LIVE_GATE == 733800 if P.CHAIN_GENERATION == 29 else LIVE_GATE == 1) and LIVE_GATE % EL == 0, LIVE_GATE)
check("8. the gate is in the GATE LEDGER and doc/reroll.md",
      src.count("PHONE_KEY_SEASON_HEIGHT (733800") == 1
      and "`PHONE_KEY_SEASON_HEIGHT`" in open(os.path.join(ROOT, "doc", "reroll.md")).read())

sys.exit(_report.fails and 1)
