"""A contract's pro-rata split is exact for divisors and quotients of any size, `muldiv` and `a * b // c` agree, a zero
divisor reverts the call, and a product past 2^256 wraps: the bound a contract must set itself.

Run: python3 tests/test_a_contract_divides_over_the_whole_word_and_reverts_on_zero.py
"""
import os
import sys

import _harness
os.environ["HOME"] = _harness.isolate("nado-test-div-")
sys.path.insert(0, _harness.ROOT)

from execnode import zkvm2               # noqa: E402
from execnode.zkpy import Contract       # noqa: E402

T = _harness.Report()
c = Contract()
with c.method("split") as m:
    m.ret(m.muldiv(m.arg(0), m.arg(1), m.arg(2)))
with c.method("plain") as m:
    m.ret(m.arg(0) * m.arg(1) // m.arg(2))
CODE = c.build()


def call(method, *args):
    """(ok, returned value)"""
    return zkvm2.run(CODE, method, 1, list(args), {})[:2]


for a, b, d in ((7, 9, 4), (10 ** 20, 3, 1 << 15), (1 << 100, 5, (1 << 31) + 1), (1 << 200, 1 << 50, 3)):
    for method in ("split", "plain"):
        ok, got = call(method, a, b, d)
        T.check(f"{method} {a:#x} * {b:#x} // {d:#x}", ok and got == a * b // d, (ok, got))
for method in ("split", "plain"):
    T.check(f"{method} by zero reverts", call(method, 5, 5, 0)[0] is False)
    T.check(f"{method} wraps a product past the word", call(method, 1 << 255, 2, 1) == (True, 0))
T.done()
