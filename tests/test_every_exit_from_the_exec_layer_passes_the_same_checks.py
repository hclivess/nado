"""bridge_withdraw, dividend_withdraw and unshield each release real coins against a settled execution-layer root. They
were three copies of the same checks; now they share ops/transaction_ops._settled_exit, and this test drives all three
through the same list of bad claims: each is refused for its own reason, and an honest claim passes.

Run: python3 tests/test_every_exit_from_the_exec_layer_passes_the_same_checks.py
"""
import _harness

HOME = _harness.isolate("nado-test-exits-")

from memserver import MemServer                                     # noqa: E402
from ops import kv_ops, settlement_ops, transaction_ops as TO      # noqa: E402

T = _harness.Report()
A, B = "ndo" + "a" * 46, "ndo" + "b" * 46
ROOTS = [(9, "r9"), (6, "r6"), (3, "r3")]
STATE = {"window": ROOTS, "claimed": False, "pool": 1000}


class Root:
    """A verifier that accepts one claim, settled in the oldest root of the window: the claim itself is the proof."""
    @staticmethod
    def of(root, addr, amount, nonce, proof):
        return root == "r3" and proof == {"is": [addr, amount, nonce]}
    verify_withdrawal = verify_dividend = verify_unshield = of


TO.exit_root_module = lambda cursor: Root
settlement_ops.recent_settled_roots = lambda ns="default", k=3: STATE["window"][:k]
for n in ("bridge_nullifier_exists", "dividend_nullifier_exists", "shield_nullifier_exists"):
    setattr(kv_ops, n, lambda *a: STATE["claimed"])
kv_ops.bridge_escrow_ns = lambda ns: STATE["pool"]
TO.get_account = lambda address, create_on_error=False: {"balance": STATE["pool"]}


def claim(**change):
    data = {"addr": A, "amount": 5, "nonce": "n1"}
    data.update({k: v for k, v in change.items() if k in ("addr", "amount", "nonce")})
    data["proof"] = change.get("proof", {"is": [data["addr"], data["amount"], data["nonce"]]})
    return {"sender": A, "amount": change.get("l1", 0), "fee": change.get("fee", 0), "data": data}


def verdict(validate, tx, **state):
    kept = dict(STATE)
    STATE.update(state)
    try:
        validate(tx, 800_000)
        return "accepted"
    except AssertionError as e:
        return str(e)
    finally:
        STATE.update(kept)


for kind, validate in (("bridge_withdraw", TO._validate_bridge_withdraw), ("dividend_withdraw", TO._validate_dividend_withdraw),
                       ("unshield", TO._validate_unshield)):
    T.check(f"{kind}: an honest claim settled in the oldest root of the window is accepted",
            verdict(validate, claim()) == "accepted", verdict(validate, claim()))
    for what, tx, state, why in (
            ("an amount on L1", claim(l1=1), {}, "carries no L1 amount"),
            ("a fee", claim(fee=1), {}, "fee-exempt"),
            ("another account's exit", claim(addr=B), {}, "self-claimed"),
            ("a zero amount", claim(amount=0), {}, "amount"),
            ("a boolean amount", claim(amount=True), {}, "amount"),
            ("a fractional amount", claim(amount=1.5), {}, "amount"),
            ("a nonce that is no text", claim(nonce=7), {}, "nonce/proof"),
            ("a proof that is no record", claim(proof="x"), {}, "nonce/proof"),
            ("a claim no settled root holds", claim(proof={"is": [A, 6, "n1"]}), {},
             "is not proven against the settled execution-layer root window"),
            ("a claim before any root settled", claim(), {"window": []}, "no settled execution-layer root yet"),
            ("a claim whose root left the window", claim(), {"window": [(12, "r12")] + ROOTS},
             "is not proven against the settled execution-layer root window"),
            ("a second claim of one exit", claim(), {"claimed": True}, "was already"),
            ("a claim larger than the pool", claim(), {"pool": 4}, "underfunded")):
        got = verdict(validate, tx, **state)
        T.check(f"{kind}: {what} is refused", why in got, got)
        if "settled" in why:      # the claim may be good one settle later: the mempool must retry it at once
            T.check(f"{kind}: {what} may be offered again at once", MemServer.reject_cooldown_s(got, False) == 0, got)
T.done("ALL PASS — the three exits are checked by one rule")
