"""Every collected fork seed was an "only_ours" SYSTEM tx — the node that created it included it
before gossip delivered it anywhere. Three classes, two mechanisms, pinned here:

  dividend_withdraw (h66894)  FLEXIBLY-landing -> min_block is the propagation guard; the constructor
                              now takes it and the auto-collector passes tip + TX_INCLUSION_DELAY.
  settle            (h66830)  EXACT-landing -> the target IS the deadline; tip+2 (12 s) was the whole
                              race, now tip+12.
  duty              (h66680)  EXACT-landing -> DUTY_TX_MARGIN 12 -> 20, deadline clamps still bound it.

Run: python3 tests/test_fork_seed_landing_margins.py
"""
import _harness
_harness.own_tmp("nado-test-")
import _harness
import os
import re
import subprocess
import sys
import tempfile

if os.environ.get("_LM_CHILD") != "1":
    tmp = tempfile.mkdtemp(prefix="lm_")
    env = dict(os.environ, HOME=tmp, _LM_CHILD="1", NADO_ALLOW_PYTHON_KERNELS="1",
               PYTHONDONTWRITEBYTECODE="1")
    r = subprocess.run([sys.executable, os.path.abspath(__file__)], env=env)
    sys.exit(r.returncode)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.makedirs(os.path.expanduser("~/nado"), exist_ok=True)

FAILS = []


def check(name, fn):
    try:
        fn()
        print("PASS  " + name)
    except AssertionError as e:
        print("FAIL  " + name + " — " + str(e))
        FAILS.append(name)
    except Exception as e:
        import traceback; traceback.print_exc()
        print(f"FAIL  {name} — {type(e).__name__}: {e}")
        FAILS.append(name)


def t_dividend_withdraw_carries_a_verified_min_block():
    """min_block must be inside the SIGNED body (txid + signature) and enforced by the window check."""
    from ops.key_ops import generate_keys
    from ops.transaction_ops import construct_dividend_withdraw_tx
    from ops.block_ops import check_target_match
    keys = generate_keys()
    tx = construct_dividend_withdraw_tx(keys, 5, "n1", {"p": 1}, max_block=1000, min_block=108)
    assert tx.get("min_block") == 108, "min_block did not make it into the tx"
    from ops.transaction_ops import create_txid
    body = {k: v for k, v in tx.items() if k not in ("txid", "signature")}
    assert create_txid(body) == tx["txid"], "min_block is OUTSIDE the txid — strippable in flight"
    class _L:
        def __getattr__(self, _n):
            return lambda *a, **k: None
    _log = _L()
    assert not check_target_match([tx], 100, _log), "landed BELOW min_block — the h66894 fork exactly"
    assert check_target_match([tx], 108, _log) and check_target_match([tx], 500, _log), \
        "the window itself broke"
    legacy = construct_dividend_withdraw_tx(keys, 5, "n1", {"p": 1}, max_block=1000)
    assert "min_block" not in legacy and check_target_match([legacy], 100, _log), \
        "legacy (no min_block) txs must keep landing anywhere up to max_block"


def t_the_auto_collector_passes_the_guard():
    s = _harness.core_source()
    site = s[s.index("construct_dividend_withdraw_tx("):]
    site = site[:site.index(")") + 200]
    assert "TX_INCLUSION_DELAY" in site.split("construct_dividend_withdraw_tx(", 1)[0] or \
           "min_block=" in site, "the auto-collector builds unguarded claims again"


def t_settle_targets_give_propagation_headroom():
    """No settle submission path may aim closer than 12 blocks ahead of the tip it read."""
    s = open(os.path.join(ROOT, "execnode", "execnode.py"), encoding="utf8").read()
    bad = re.findall(r'block_number"\]\)\s*\+\s*[2-9]\b', s)
    assert not bad, f"a settle target aims < 12 blocks ahead again: {bad}"
    # three submission sites, one of them with the proof margin (which the pattern above cannot see, so read its value)
    assert s.count('block_number"]) + 12') == 2, "the widened targets are gone"
    assert s.count('block_number"]) + (SETTLE_PROOF_TX_MARGIN if stwo_c else 12)') == 1, "the proof/no-proof margin regressed"
    margin = int(re.search(r"^SETTLE_PROOF_TX_MARGIN\s*=\s*(\d+)", s, re.M).group(1))
    assert margin >= 12, f"a proof-carrying settle aims {margin} blocks ahead"


def t_duty_margin_is_widened_but_still_clamped():
    # DUTY_TX_MARGIN died with the DUTY_WINDOW_ACTIVATION gate (2026-08-20, post-activation deletion):
    # duties are windowed unconditionally, so the deadline clamps ARE the bound — pin that they exist
    # and that no margin/constant crept back in.
    s = _harness.core_source()
    assert "reveal_hi" in s and "epoch_hi" in s, "the deadline clamps are gone"
    assert "DUTY_TX_MARGIN" not in s and "DUTY_WINDOW_ACTIVATION" not in s, \
        "the deleted duty gate/margin crept back into the builder"


def t_windowed_duty_lands_flexibly_and_legacy_stays_exact():
    """DUTY_WINDOW_ACTIVATION: a duty CARRYING min_block lands anywhere in [min_block, max_block]
    (the last organic fork class was a duty racing its own exact landing); a legacy duty (no
    min_block) keeps exact landing so historical replay is byte-identical."""
    from ops.key_ops import generate_keys
    from ops.transaction_ops import construct_duty_tx, create_txid
    from ops.block_ops import check_target_match
    keys = generate_keys()
    class _L:
        def __getattr__(self, _n):
            return lambda *a, **k: None
    _log = _L()
    tx = construct_duty_tx(keys, 600, attest={"target_epoch": 9, "target_hash": "x"}, min_block=520)
    assert tx.get("min_block") == 520, "min_block did not make it into the duty tx"
    body = {k: v for k, v in tx.items() if k not in ("txid", "signature")}
    assert create_txid(body) == tx["txid"], "duty min_block is OUTSIDE the txid — strippable in flight"
    assert not check_target_match([tx], 519, _log), "landed BELOW min_block — the exact race reborn"
    assert check_target_match([tx], 520, _log) and check_target_match([tx], 600, _log), \
        "the duty window itself broke"
    assert not check_target_match([tx], 601, _log), "landed past the deadline"
    legacy = construct_duty_tx(keys, 600, attest={"target_epoch": 9, "target_hash": "x"})
    assert "min_block" not in legacy, "legacy duty grew a min_block"
    assert check_target_match([legacy], 600, _log) and not check_target_match([legacy], 599, _log), \
        "legacy duty must stay EXACT-landing (historical replay)"


def t_duty_builder_activation_gate():
    # The 81000 activation gate was DELETED 2026-08-20 (post-activation, per operator directive):
    # the builder emits windowed duties unconditionally. Pin that the gate stayed dead and the
    # windowed construction stands.
    s = _harness.core_source()
    assert "DUTY_WINDOW_ACTIVATION" not in s, "the deleted activation gate crept back"
    assert 'min_block = latest["block_number"] + TX_INCLUSION_DELAY' in s, \
        "the windowed duty construction is gone"

def t_one_block_splits_resolve_inline_without_emergency():
    """The inline fast path: check_mode tries _inline_tip_swap before entering emergency mode, and the
    swap only fires for an ancestor exactly one below the tip (deeper divergence keeps the full
    machinery)."""
    s = _harness.core_source()
    cm = s[s.index("def check_mode"):]
    cm = cm[:cm.index("\n    def ")]
    assert "_inline_tip_swap" in cm and "emergency_mode = not self._inline_tip_swap()" in cm, \
        "check_mode no longer tries the inline swap before emergency"
    sw = s[s.index("def _inline_tip_swap"):]
    sw = sw[:sw.index("\n    def ")]
    assert 'v.get("ancestor") != tip - 1' in sw, "the swap is no longer limited to one-block splits"
    assert "_adopt_branch(tip - 1)" in sw, "the swap no longer reuses the tested adoption path"


for name, fn in [(n, f) for n, f in list(globals().items()) if n.startswith("t_")]:
    check(name[2:].replace("_", " "), fn)

print()
print(f"{len(FAILS)} FAILURE(S): {FAILS}" if FAILS else "SYSTEM TXS NOW OUTRUN THEIR OWN INCLUSION")
sys.exit(1 if FAILS else 0)
