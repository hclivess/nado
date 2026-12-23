"""EVERY EXIT GETS A PROOF L1 ACCEPTS, AND ONLY FOR ITSELF (#252).

A bridge withdrawal and an unshield leave the execution layer the same way: the exec node hands out a Merkle proof of the
recorded exit and L1 releases the coins against the settled root. Neither handler had a test. Driven through the real
handlers and L1's own verifier (exec_root_b2.verify_withdrawal / verify_unshield):
  1. the proof verifies for its own address, amount and nonce, and for no other, nor as the other kind of exit;
  2. an unknown exit is 404, a root this node does not hold is 409 (the wallet retries), for every kind;
  3. the address encoders L1 uses for foreign claims give the published BIP-173 address.
Run: python3 tests/test_every_exit_gets_a_proof_l1_accepts_and_only_for_itself.py
"""
import _harness
_harness.isolate("nado-test-exits-")
import asyncio
import json

from execnode import execnode as X
from execnode import exec_root_b2 as ER
from ops import foreign_sig

T = _harness.Report()
A, B = "ndo_" + "a" * 45, "ndo_" + "b" * 45


class Req:
    def __init__(self, **q):
        self.query, self.remote, self.headers = q, "127.0.0.1", {}


def ask(handler, **q):
    r = asyncio.run(handler(Req(**q)))
    return r.status, json.loads(r.body)


st = X.state
st.withdrawals.update({"1": {"addr": A, "amount": 700}, "2": {"addr": B, "amount": 900}})
st.unshield_withdrawals.update({"1": {"addr": A, "amount": 300}})
st._touch()
root = st.state_root()

for kind, handler, verify, amount, other in (
        ("bridge withdrawal", X.h_withdrawal_proof, ER.verify_withdrawal, 700, ER.verify_unshield),
        ("unshield", X.h_unshield_proof, ER.verify_unshield, 300, ER.verify_withdrawal)):
    code, d = ask(handler, nonce="1")
    T.check(f"{kind}: the record, its root and a proof", code == 200 and (d["addr"], d["amount"], d["nonce"], d["state_root"])
            == (A, amount, "1", root), (code, {k: v for k, v in d.items() if k != "proof"}))
    p = d["proof"]
    T.check(f"{kind}: L1 accepts it", verify(root, A, amount, "1", p) is True)
    T.check(f"{kind}: not for another address, amount or nonce", not any(
        (verify(root, B, amount, "1", p), verify(root, A, amount + 1, "1", p), verify(root, A, amount, "2", p))))
    T.check(f"{kind}: not as the other kind of exit", not other(root, A, amount, "1", p))
    T.check(f"{kind}: unknown is 404", ask(handler, nonce="77")[0] == 404 and ask(handler)[0] == 404)
    code, d = ask(handler, nonce="1", root="ab" * 32)
    T.check(f"{kind}: a root this node does not hold is 409, with the reason", code == 409 and "root not held" in d["error"], (code, d))
T.check("dividend: unknown is 404", ask(X.h_dividend_proof, nonce="77", root="ab" * 32)[0] == 404)
T.check("message: unknown is 404", ask(X.h_outbox_proof, seq="77")[0] == 404)

T.check("the BIP-173 example address", foreign_sig.segwit_v0("bc", bytes.fromhex("751e76e8199196d454941c45d1b3a323f1433bd6"))
        == "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4")
T.check("the same bytes without a witness version are another address",
        foreign_sig.bech32_encode("cosmos", bytes(20)).startswith("cosmos1" + "q" * 32))
T.done("ALL PASS — every exit gets a proof L1 accepts, and only for itself")
