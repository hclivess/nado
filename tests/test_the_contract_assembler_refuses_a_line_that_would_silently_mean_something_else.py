"""The assembler refuses a label written twice (every jump would go to the later one) and a `slot` whose destination is its
own key (every key would address one slot). Both assembled without a word until 2026-12-25; no shipped contract held either.

Run: python3 tests/test_the_contract_assembler_refuses_a_line_that_would_silently_mean_something_else.py
"""
import os
import sys

import _harness
os.environ["HOME"] = _harness.isolate("nado-test-asm-")
sys.path.insert(0, _harness.ROOT)

from execnode import zkvm2, zkvmasm       # noqa: E402

T = _harness.Report()


def refused(text):
    try:
        zkvmasm.assemble(text)
    except zkvm2.ZkVMError as e:
        return str(e)
    return ""


T.check("a label written twice is refused by name", "@win" in refused("jmp @win\nwin:\nret r0\nwin:\nret r1"))
T.check("slot over its own key is refused", "key" in refused("slot r1 3 r1\nret r1"))
T.check("rem over its own divisor is refused", bool(refused("rem r1 r1\nret r1")))
T.check("two labels and a slot beside its key assemble as before",
        zkvmasm.assemble("a:\nslot r2 3 r1\njmp @b\nb:\nret r2")
        == [["MOVI", 2, 0, 3 << 32], ["ADD", 2, 1, 0], ["JMP", 0, 0, 3], ["RET", 0, 2, 0]])
T.done()
