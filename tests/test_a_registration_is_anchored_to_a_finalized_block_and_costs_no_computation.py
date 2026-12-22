"""A `register` binds a device statement to the block POSW_ANCHOR_OFFSET below its max_block. What has to hold for every
client: the anchor already exists when the prompt opens, it is finalized by then, and the target lands inside the mempool
window. And the sequential proof-of-work retired at gen 25 is gone: no node module, wallet file, endpoint or constant of it
is left to be called by mistake (the CLI once computed a whole proof before saying "retired", 2026-09-30)."""
import _harness
HOME = _harness.isolate("nado-test-anchor-")
import os
import re

T = _harness.Report()


def rd(*p):
    with open(os.path.join(_harness.ROOT, *p), encoding="utf-8") as f:
        return f.read()


def main():
    import protocol as P
    depth = P.POSW_ANCHOR_OFFSET - P.POSW_TARGET_MARGIN
    T.check("a client's target never anchors past the tip", P.POSW_TARGET_MARGIN <= P.POSW_ANCHOR_OFFSET)
    T.check("the anchor is finalized when the statement is made", depth >= P.FINALITY_DEPTH, depth)
    T.check("the target stays inside the mempool's landing window", P.POSW_TARGET_MARGIN <= P.TX_LANDING_WINDOW)
    T.check("the anchor exists at every tip, a fresh chain's too",
            all(max(0, tip + P.POSW_TARGET_MARGIN - P.POSW_ANCHOR_OFFSET) <= tip for tip in range(0, 10_001)))

    js = rd("static", "interface.js")
    imp = re.search(r'import \{([^}]*)\} from "/protocol\.js"', js)
    names = set(re.findall(r"\w+", imp.group(1))) if imp else set()
    T.check("the wallet reads both numbers from the relay, never its own copy",
            {"POSW_ANCHOR_OFFSET", "POSW_TARGET_MARGIN"} <= names and "const POSW_" not in js)
    T.check("everything the wallet imports from /protocol.js is exported", names <= set(P.CLIENT_EXPORTS),
            sorted(names - set(P.CLIENT_EXPORTS)))

    # the proof-of-work is gone everywhere a caller could still reach it
    for gone in ("ops/posw.py", "ops/reg_difficulty.py", "static/posw.js", "static/vendor/blake2b-wasm.js"):
        T.check(f"{gone} is gone", not os.path.exists(os.path.join(_harness.ROOT, gone)))
    left = [n for n in dir(P) if re.match(r"POSW_(T|S|K|DIFF_\w+|ENTRY_\w+)$", n)]
    T.check("protocol.py carries no proof-of-work parameter", not left, left)
    T.check("the node serves no difficulty", "posw_difficulty" not in rd("nado.py") and "posw_difficulty" not in js)
    T.check("the wallet neither proves nor sizes work", not re.search(r"poswProve|poswRate|reqT|powJob|miningHashDeps", js))
    cli = rd("scripts", "nado_cli.py")
    body = cli[cli.index("def c_register("):].split("\ndef ", 1)[0].split('"""')[-1]
    code = [ln.strip() for ln in body.splitlines() if ln.strip() and not ln.strip().startswith("#")]
    T.check("the CLI's register refuses before doing any work", len(code) == 1 and code[0].startswith("raise SystemExit("), code)

    # entry or renewal, as the node logs it: decided by the lease at the anchor's epoch
    from ops import kv_ops, identity_log
    kv_ops.init_env()
    a, b, new = "a" * 46, "b" * 46, "c" * 46
    e = 1000
    mb = e * P.EPOCH_LENGTH + P.POSW_ANCHOR_OFFSET
    kv_ops.recert_put(a, e - P.POSW_LEASE_EPOCHS)
    kv_ops.recert_put(b, e - P.POSW_LEASE_EPOCHS - 1)
    T.check("inside the lease is a renewal", identity_log.registration_kind(a, mb) == "renewal")
    T.check("one epoch past the lease is an entry again", identity_log.registration_kind(b, mb) == "entry")
    T.check("an address never seen is an entry", identity_log.registration_kind(new, mb) == "entry")
    kv_ops.recert_put(new, e + 1)
    T.check("a recert after the anchor does not count", identity_log.registration_kind(new, mb) == "entry")
    T.check("an unreadable height says unknown, never raises", identity_log.registration_kind(a, "x") == "unknown")
    kv_ops.close_all()


main()
T.done("ALL PASS — registrations anchor to a finalized block and compute nothing")
