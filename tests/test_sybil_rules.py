"""SYBIL RULES after the gen-25 real-device reroll (protocol "SYBIL RULES", doc/device-attestation.md).

Gen 23/24 answered free-to-mint identities with probation (no dividend, open weight 1 until the first timely
renewal) and per-IP budgets. Gen 25 makes every identity an attested device, so those are RETIRED and this file
pins what replaced them:
  1. no activation gate survives, and nothing named probation does either;
  2. the dividend weight is ONE clean line over every fidelity level — fidelity 1 (the first lease) pays 1,
     linear to 30 — and open_shares is the plain 2..10 floor+bonus curve from the first lease;
  3. weights_at_epoch lists a day-one identity at weight 1 (only fidelity 0 is absent);
  4. the wallet says, next to the lease countdown, that a saved seed phrase renews nothing, and no per-IP
     budget or probation wording survives in the node or the wallet."""
import os as _os  # ISOLATION FIRST (CLAUDE.md rule 4): never the live node's HOME or exec files
import _harness
_harness.isolate("nado-test-")
_os.environ["NADO_EXEC_STATE"] = _os.path.join(_os.environ["HOME"], "exec_state.json")
_os.environ["NADO_EXEC_DA"] = _os.path.join(_os.environ["HOME"], "exec_da")
import os
import re
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
_fails = []


def check(name, cond, detail=""):
    print(("PASS  " if cond else "FAIL  ") + name + ("" if cond else f": {detail}"))
    if not cond:
        _fails.append(name)


def t1_gate_expression():
    """The gen-23 gate was retired at the gen-24 reroll: no gate name survives, the rules are unconditional."""
    import protocol as P
    src = open(os.path.join(ROOT, "protocol.py")).read()
    for name in ("SYBIL_RULES_HEIGHT", "SYBIL_RULES_EPOCH", "_GEN23_SYBIL_ACTIVATION"):
        check(f"{name} is gone", re.search(r"^\s*%s\b" % name, src, re.M) is None)
    check("gen 25+", P.CHAIN_GENERATION >= 25)
    check("probation retired: no rule carries the name", not hasattr(P, "on_probation"))
    check("PROBATION_FIDELITY is gone", re.search(r"^\s*PROBATION_FIDELITY\b", src, re.M) is None)


def t2_clean_curve():
    """One line over every fidelity level, for the dividend and for the open-lane draw, from the first lease."""
    import protocol as P
    from ops.mining_ops import open_shares
    E1 = 0
    # capped at DIVIDEND_WEIGHT_CAP_V2 (15) at every epoch since gen 26 (gen 25 ran the flat 30 until its epoch 110)
    check("dividend: fidelity 1 pays 1 from the first lease, linear to 15, capped",
          [P.dividend_weight(f, E1) for f in (None, 0, 1, 2, 10, 15, 30, 31)] == [0, 0, 1, 2, 10, 15, 15, 15])
    check("dividend: every level 1..15 is on the line (no skipped level)",
          [P.dividend_weight(f, E1) for f in range(1, 16)] == list(range(1, 16)))
    check("dividend: the epoch never gates the curve", all(P.dividend_weight(1, e) == 1 for e in (0, 1, 400, 10**6)))
    check("open draw: floor+bonus from the first lease, epoch or not",
          [open_shares(f, E1) for f in (None, 0, 1, 2, 30)] == [2, 2, 2, 2, 10] and open_shares(0) == 2 and open_shares(1, 999) == 2)


def t3_weights_at_epoch_lists_day_one():
    d = tempfile.mkdtemp(prefix="nado-sybil-")
    os.environ["HOME"] = d
    from ops import kv_ops
    kv_ops.close_all(); kv_ops.init_env()
    import protocol as P
    from ops.dividend_ops import weights_at_epoch
    E = 400 + 10
    a, b = "a" * 46, "b" * 46
    kv_ops.recert_put(a, E - 1)                                 # fresh: one recert -> fidelity 1 -> weight 1
    kv_ops.recert_put(b, E - 1 - P.FIDELITY_MIN_GAP_EPOCHS)     # renewed timely -> fidelity 2 -> weight 2
    kv_ops.recert_put(b, E - 1)
    # Every weight is scaled by REFERRAL_SCALE so a referral's slice is an integer — shares unchanged (REFERRAL_HEIGHT,
    # gen 28's gate, inlined in G9). The unscaled pre-gate reading is retired in G9: generation 28's rules.
    w29 = weights_at_epoch(E)
    check("a day-one identity is IN the committed weight set at weight 1; the renewed one at 2, each scaled by REFERRAL_SCALE",
          w29 == {a: P.REFERRAL_SCALE * 1, b: P.REFERRAL_SCALE * 2}, w29)
    kv_ops.close_all()


def t4_wiring():
    nado = open(os.path.join(ROOT, "nado.py")).read()
    ms = open(os.path.join(ROOT, "memserver.py")).read()
    js = open(os.path.join(ROOT, "static", "interface.js")).read()
    dops = open(os.path.join(ROOT, "ops", "dividend_ops.py")).read()
    check("no per-IP registration budget survives in the node", "max_registrations_per_ip" not in ms and "allow_registration(" not in nado)
    check("live open weights list only positive weights (fidelity 0 absent)", "live_weights(reg, epoch)" in nado[nado.index("async def get_open_weights"):nado.index("async def duty_committee")] and "if w > 0:" in dops[dops.index("def live_weights("):dops.index("def referral_split(")])
    check("wallet: lease truth next to the countdown", "a saved seed phrase does not renew itself" in js)
    check("wallet: no probation wording is shown any more", 'i18("wal.probation' not in js)
    check("dividend replay uses the epoch-aware weight", "dividend_weight(fidelity_at_epoch(addr, epoch), epoch)" in dops)


if __name__ == "__main__":
    for name in ("t1_gate_expression", "t2_clean_curve", "t3_weights_at_epoch_lists_day_one", "t4_wiring"):
        try:
            globals()[name]()
        except Exception:
            import traceback; traceback.print_exc(); _fails.append(name)
    print("ALL PASS" if not _fails else f"{len(_fails)} FAILURE(S): {_fails}")
    raise SystemExit(1 if _fails else 0)
