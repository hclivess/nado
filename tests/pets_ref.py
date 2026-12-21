# tests/pets_ref.py — the Python reference for every chance formula in the NADO Pets contract.
#
# It DELEGATES to execnode/games/pets.py, which declares itself "the single source of truth" and is the
# module the deployed bytecode is assembled from. This file used to carry its own copy of all eight
# formulas, hashing with blake2b-256 — a leftover from before the zkVM port, when that WAS the contract's
# hash. The zkVM hashes with alghash over a ~62-bit field, so the reference had been computing genes 256
# bits wide against a chain producing 59-bit ones, and every downstream value (tier, species, stats,
# power, training, battles) differed. tests/pets_js_crosscheck.mjs was failing 854 of 1320 checks, which
# read as "the browser drifted from the chain" — the exact opposite was true: static/pets-genes.js matches
# the chain and this file did not. Verified against a live pet, whose on-chain gene is a field element.
#
# So the formulas now live in ONE place. What remains here are the ADAPTERS the older harnesses want: they
# pass a {index: hash} map plus an index where the contract module takes two hashes, and two legacy names
# (ref_species / ref_battle) predate the current ones.
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from execnode.games import _lib   # the contract's hash and word, per generation
from execnode.games.pets import (                    # noqa: F401 — re-exported for the harnesses
    DIE_PCT, CAP_BATTLE, TIER_CUM, TIER_BASE, TIER_COUNT, STAT_TIER_BONUS,
    roll32, ref_tier, ref_si, ref_stat, ref_power, ref_train_ok,
    # #249 deterministic rules: open eggs, the training meter, open battles, counter-driven gear
    EGG_PRICE, TRAIN_STEP, DROP_ONE_IN, GEAR_SLOTS, AFFIX_MUL, AFFIX_CAP,
    ref_gene_open, ref_egg_price, ref_train_step, ref_find_roll_open, ref_reroll_salt,
    ref_battle_open, ref_battle_expect, ref_affixes,
)
from execnode.games.pets import (
    ref_gene as _ref_gene,
    ref_train_roll as _ref_train_roll,
    ref_battle_turns as _ref_battle_turns,
    ref_battle_seed,
)


def vm_hash(v):
    """The contract's hash: alghash over the zkVM field, NOT blake2b. Anything derived from a gene has to
    go through this or it lands in a different number space entirely."""
    return _lib.vm_hash([v % _lib.vm_mod()])


def ref_gene(bh, b, pid):
    """gene from a {index: blockhash} map at index b — the shape the harnesses build."""
    return _ref_gene(bh[b], bh[b + 1], pid)


def ref_train_roll(bh, th, pid, i):
    return _ref_train_roll(bh[th], bh[th + 1], pid, i)


def ref_battle_turns(bh, wh, bid, eff_a, eff_b):
    return _ref_battle_turns(bh[wh], bh[wh + 1], bid, eff_a, eff_b)


def ref_battle_turns_cr(s1, s2, bid, eff_a, eff_b):
    """A commit-reveal battle (wm == 1): the duel over seed HASH(s1 + s2 + bid) in place of the block-hash pair."""
    return _ref_battle_turns(ref_battle_seed(s1, s2, bid), 0, bid, eff_a, eff_b)


def ref_species(gene):
    """legacy name: returns the TIER (sp) — callers use it as sp."""
    return ref_tier(gene)


def ref_battle(bh, wh, bid, pwa, pwb):
    """The pre-2026-07-11 power-only battle. Kept because older vectors still reference it; the live
    contract settles with ref_battle_turns, where every stat fights."""
    q = (bh[wh] % _lib.vm_mod() + bh[wh + 1] % _lib.vm_mod() + bid * 8) % _lib.vm_mod()
    sa = pwa * (75 + roll32((q + 1) % _lib.vm_mod()) % 100)
    sb = pwb * (75 + roll32((q + 2) % _lib.vm_mod()) % 100)
    return (sa > sb), (roll32((q + 3) % _lib.vm_mod()) % 100 < DIE_PCT)


# ---- the last commit-reveal code (#249) -----------------------------------------------------------------------------
# Since #249 challenge() issues OPEN battles (wm == 2) that settle inside accept(), so the current code can no longer
# CREATE a commit-reveal (wm == 1) battle — but the ones open on chain when the upgrade lands must still settle, carry
# and refund. Tests build such a battle under this commit's code and then upgrade in place, as the chain does.
PRE_OPEN = "cdb2d08c"


def commit_reveal_module():
    """execnode/games/pets.py as of PRE_OPEN, imported under its own name; None in a shallow clone without it."""
    import importlib.util
    import subprocess
    import tempfile
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    src = subprocess.run(["git", "-c", "safe.directory=*", "-C", root, "show", PRE_OPEN + ":execnode/games/pets.py"],
                         capture_output=True, text=True).stdout
    if "def build" not in src:
        return None
    path = os.path.join(tempfile.mkdtemp(dir=os.environ["HOME"]), "pets_commit_reveal.py")
    with open(path, "w") as f:
        f.write(src)
    spec = importlib.util.spec_from_file_location("pets_commit_reveal", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod
