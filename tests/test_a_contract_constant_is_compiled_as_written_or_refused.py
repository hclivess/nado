"""A constant in a zkpy contract reaches the VM as written, over the whole 256-bit word, and one outside the word is refused.
Until 2026-12-25 it was cut to 64 bits without a word: 2^70 became 0 and `x + (-1)` added 2^64 - 1. No shipped contract did.

Run: python3 tests/test_a_contract_constant_is_compiled_as_written_or_refused.py
"""
import os
import sys

import _harness
os.environ["HOME"] = _harness.isolate("nado-test-const-")
sys.path.insert(0, _harness.ROOT)

from execnode.zkpy import Contract       # noqa: E402

T = _harness.Report()


def immediates(n):
    c = Contract()
    with c.method("f") as m:
        m.ret(m.arg(0) + n)
    return [ins[3] for ins in c.build()["f"] if ins[0] == "MOVI"]


def refused(n):
    try:
        immediates(n)
    except RuntimeError as e:
        return "256-bit" in str(e)
    return False


for n in (0, 7, 1 << 63, 1 << 70, (1 << 256) - 1):
    T.check(f"{n:#x} is compiled as written", immediates(n) == [n])
T.check("a negative constant is refused", refused(-1))
T.check("a constant past the word is refused", refused(1 << 256))
T.done()
