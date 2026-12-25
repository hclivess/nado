"""HOW DEEP A PRIVATE TRANSFER'S BUNDLE NESTS IS JUDGED BY A FIXED NUMBER (protocol.BUNDLE_NESTING_HEIGHT; 2026-12-25).

The bundle travels as JSON text. json.loads gives up at a depth that differs between Python versions, so two exec nodes
could read one text differently. From the gate the text is counted first and refused past code_codec.MAX_NESTING; below it
the old reading stays, so history replays. The stall check (execnode._block_carries_stwo_spend) reads through the same line."""
import json
import os

import _harness
HOME = _harness.isolate("nado-test-nesting-")
os.environ["HOME"] = HOME
os.environ["NADO_EXEC_STATE"] = os.path.join(HOME, "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(HOME, "exec_da")

import protocol as P
from execnode import code_codec, execnode, state

T = _harness.Report()
GATE = P.BUNDLE_NESTING_HEIGHT = 100
MAX = code_codec.MAX_NESTING


def text(depth):
    """a bundle whose unused field `x` brings the whole text to `depth` brackets"""
    return ('{"stark": {"stwo_js": {}}, "x": ' + "[" * (depth - 1) + "]" * (depth - 1) + "}")


def read(bj, h):
    return state.field_transfer_bundle({"op": "field_transfer", "bundle_json": bj}, h)


T.check("at the gate a bundle at the limit is read", read(text(MAX), GATE)[0] is not None)
T.check("one deeper is refused", read(text(MAX + 1), GATE) == (None, "skip: bundle_json nests too deep"))
T.check("one block below the gate the deeper one is still read", read(text(MAX + 1), GATE - 1)[0] is not None)
T.check("far past any Python's limit it is the same refusal", read(text(200000), GATE)[1] == "skip: bundle_json nests too deep")
for enc in ("utf-8", "utf-16", "utf-32-le"):
    T.check(f"bytes in {enc} are counted as the text they are",
            read(text(MAX + 1).encode(enc), GATE)[1] == "skip: bundle_json nests too deep"
            and read(text(MAX).encode(enc), GATE)[0] == json.loads(text(MAX)))
T.check("brackets inside a string do not count",
        read(json.dumps({"stark": {}, "x": "[" * 500 + '"' + "{" * 500}), GATE)[0] is not None)
T.check("what is not JSON is refused as before", all(read(b, h) == (None, "skip: bad bundle_json")
                                                     for b in ("[", {}, 5, b"\xff") for h in (GATE - 1, GATE)))


def block(bj):
    return {"block_transactions": [{"txid": "t", "recipient": "blob", "data": {"op": "field_transfer", "bundle_json": bj}}]}


T.check("the stall check reads the same line as apply",
        [execnode._block_carries_stwo_spend(block(text(d)), {}, h) for d, h in
         ((MAX, GATE), (MAX + 1, GATE), (MAX + 1, GATE - 1))] == [True, False, True])
st = state.ExecState(os.environ["NADO_EXEC_STATE"])
got = {}
for h in (GATE - 1, GATE):
    st._applying = h
    got[h] = st.apply_blob({"op": "field_transfer", "bundle_json": text(MAX + 1)}, "s", "t")
T.check("apply judges by the block being applied", "nests too deep" not in got[GATE - 1] and "nests too deep" in got[GATE], str(got))
T.done()
