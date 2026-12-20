"""A PHONE KEY COMING BACK TO ITS IDENTITY STARTS NO NEW SEASON (protocol.py "A KEY COMING BACK HAS ALREADY LASTED").

On one phone Google's passkey (the browser wallet) and the NADO app attest under two different keys, and neither proves
the other, so each switch between them was "a key new to the identity" and restarted the ~22 h season at zero. Measured
2026-12-20 on a tester's account: starts at epochs 12387 (passkey), 12423 (app), 12639 (the SAME passkey key again).
From PHONE_KEY_RETURN_HEIGHT a key whose devbind row already names the sender, bound FIDELITY_MIN_GAP_EPOCHS or more
before the statement, starts nothing. Pinned under BOTH rule sets:
  1. below the gate the tester's passkey -> app -> passkey sequence writes three starts (history replays);
  2. from the gate the same sequence writes two, and the identity earns at the return;
  3. a key back within the season (bound fewer than FIDELITY_MIN_GAP_EPOCHS ago) still starts one;
  4. a factory reset's new key, and a key moved from ANOTHER identity, still season;
  5. a rollback of the returning statement restores the account and the row exactly;
  6. the gate is generation-keyed, ledgered, and later than the season gate.
Run: python3 tests/test_a_phone_key_coming_back_to_its_identity_starts_no_new_season.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-key-return-")
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import hashlib, logging, re, sys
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

LIVE_SEASON, LIVE_RETURN = P.PHONE_KEY_SEASON_HEIGHT, P.PHONE_KEY_RETURN_HEIGHT
EL, GAP = P.EPOCH_LENGTH, P.FIDELITY_MIN_GAP_EPOCHS
P.PHONE_KEY_SEASON_HEIGHT = 10 * EL
RETURN_EPOCH = 2000
P.PHONE_KEY_RETURN_HEIGHT = RETURN_EPOCH * EL
log = logging.getLogger("key-return-test")


def key(tag):
    return "android-key:" + hashlib.sha256(tag.encode()).hexdigest()


def reg(addr, epoch, dk, revert=False):
    account_ops.apply_register(address=addr, epoch=epoch, logger=log, revert=revert, device_key=dk,
                               permanent=False, legacy_key=None, height=epoch * EL, cert_key=None)


def starts(addr):
    return (kv_ops.get_account(addr) or {}).get("keystarts")


def earns(addr, epoch):
    info = account_ops.get_open_registry(epoch).get(addr)
    return bool(info) and not info.get("seasoning") and mining_ops.open_weight(info, epoch) > 0


# the tester's sequence, shifted: passkey at B, app at B+36, the same passkey at B+252 (12387, 12423, 12639)
def tester(addr, B):
    reg(addr, B, key(addr + "-passkey"))
    reg(addr, B + 36, key(addr + "-app"))
    reg(addr, B + 36 + GAP, key(addr + "-app"))          # the app key renews after it lasted (the renew key's recerts)
    reg(addr, B + 252, key(addr + "-passkey"))

# ---- 1. below the gate -------------------------------------------------------------------------------------------------
tester("old", 100)
check("1. below the gate a passkey -> app -> passkey switch writes three season starts (history replays)",
      starts("old") == [100, 136, 352], starts("old"))
check("1. below the gate the return to the passkey leaves the identity seasoning", not earns("old", 352))

# ---- 2. from the gate --------------------------------------------------------------------------------------------------
B = RETURN_EPOCH + 10
tester("new", B)
check("2. from the gate the same switch writes only the two keys' first starts",
      starts("new") == [B, B + 36], starts("new"))
check("2. the identity earns at the return to a passkey key it held for a whole season",
      earns("new", B + 252) and "new" in dividend_ops.weights_at_epoch(B + 252))
check("2. the passkey's row now names the identity at the return epoch",
      tuple(kv_ops.devbind_get(key("new-passkey"))[:2]) == ("new", B + 252), kv_ops.devbind_get(key("new-passkey")))

# ---- 3. back within the season ------------------------------------------------------------------------------------------
C = RETURN_EPOCH + 600
reg("quick", C, key("quick-passkey"))
reg("quick", C + 10, key("quick-app"))
reg("quick", C + 10 + GAP - 1, key("quick-passkey"))   # the passkey was bound GAP + 9 epochs ago — that is lasted
check("3. a key bound FIDELITY_MIN_GAP_EPOCHS or more ago comes back without a start",
      starts("quick") == [C, C + 10], starts("quick"))
reg("quick2", C, key("quick2-passkey"))
reg("quick2", C + 10, key("quick2-app"))
reg("quick2", C + GAP - 1, key("quick2-passkey"))      # bound GAP - 1 epochs ago: it has not lasted yet
check("3. a key back within the season (bound fewer than FIDELITY_MIN_GAP_EPOCHS ago) starts one",
      starts("quick2") == [C, C + 10, C + GAP - 1], starts("quick2"))

# ---- 4. a reset and a move still season ---------------------------------------------------------------------------------
D = RETURN_EPOCH + 1200
reg("reset", D, key("reset-1"))
reg("reset", D + 300, key("reset-2"))
check("4. a factory reset's new key (no row) still starts a season", starts("reset") == [D, D + 300], starts("reset"))
reg("donor", D, key("shared"))
reg("taker", D, key("taker-own"))
reg("taker", D + 300, key("shared"))                    # the key's row names "donor", not "taker"
check("4. a key moved from another identity still starts a season on the new one",
      starts("taker") == [D, D + 300], starts("taker"))

# ---- 5. rollback ------------------------------------------------------------------------------------------------------
E = RETURN_EPOCH + 1800
reg("rb", E, key("rb-passkey"))
reg("rb", E + 36, key("rb-app"))
before, row_before = kv_ops.get_account("rb"), kv_ops.devbind_get(key("rb-passkey"))
reg("rb", E + 252, key("rb-passkey"))
reg("rb", E + 252, key("rb-passkey"), revert=True)
check("5. rolling back the returning statement restores the account doc exactly", kv_ops.get_account("rb") == before,
      (before, kv_ops.get_account("rb")))
check("5. ... and the key's row exactly", kv_ops.devbind_get(key("rb-passkey")) == row_before,
      (row_before, kv_ops.devbind_get(key("rb-passkey"))))

# ---- 7. every signature scheme (CLAUDE.md rule 12) ----------------------------------------------------------------------
# The rule keys on the sender ADDRESS and the device key, both strings for every scheme; this runs the tester's sequence
# under a real wallet of each offered scheme (an address that commits to its scheme, ops/address_ops.address_body_v2),
# so the return is recognised whatever key signs, and two schemes' wallets never share a row.
from signatures import generate_keydict
wallets = {alg: generate_keydict(alg)["address"] for alg in P.SIG_SCHEMES_OFFERED}
check("7. each offered scheme's wallet has its own address", len(set(wallets.values())) == len(wallets), wallets)
per = {}
for i, (alg, addr) in enumerate(sorted(wallets.items())):
    Bs = RETURN_EPOCH + 2000 + i * 1000
    tester(addr, Bs)
    per[alg] = (starts(addr) == [Bs, Bs + 36], earns(addr, Bs + 252))
check("7. under every offered scheme the return writes no start and the identity earns at it",
      all(a and b for a, b in per.values()), per)
# the same phone key bound under one scheme's wallet is a key NEW to another scheme's wallet: it seasons there
A0, A1 = wallets["mldsa44"], wallets["slhdsa128f"]
Bx = RETURN_EPOCH + 9000
reg(A0, Bx, key("shared-phone"))
reg(A1, Bx + GAP + 5, key("shared-phone"))
check("7. a phone key moved from an ML-DSA-44 wallet to an SLH-DSA-128f wallet seasons there (not 'returning')",
      (starts(A1) or [])[-1:] == [Bx + GAP + 5] and not earns(A1, Bx + GAP + 5), starts(A1))

# ---- 6. the gate ------------------------------------------------------------------------------------------------------
src = open(os.path.join(ROOT, "protocol.py")).read()
check("6. the gate is generation-keyed, live from block 1 on a fresh chain, on an epoch boundary, after the season gate",
      re.search(r"^PHONE_KEY_RETURN_HEIGHT = \d+ if CHAIN_GENERATION == 29 else 1\b", src, re.M) is not None
      and (LIVE_RETURN == 765600 if P.CHAIN_GENERATION == 29 else LIVE_RETURN == 1) and LIVE_RETURN % EL == 0
      and LIVE_RETURN >= LIVE_SEASON, LIVE_RETURN)
check("6. the gate is in the GATE LEDGER and doc/reroll.md",
      src.count("PHONE_KEY_RETURN_HEIGHT (765600") == 1
      and "`PHONE_KEY_RETURN_HEIGHT`" in open(os.path.join(ROOT, "doc", "reroll.md")).read())

sys.exit(_report.fails and 1)
