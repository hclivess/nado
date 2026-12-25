"""A settlement witness shows the verifier every subtree it needs and each hash once (execnode/csmt_partial.witness, the
one construction both sides of a settlement proof use).

WHY. (1) 2026-10-28: the G8 shadow run refused its own proof of span 8160 -> 8220: "a delete needs a sibling opened (leaf
or node) that the witness does not open". The prover built its partial tree from the proofs of EVERY key the span touched,
the verifier only from the CHANGED keys', so the prover did not notice an opening was owed. Prover and verifier now walk
the same cut tree. (2) 2026-12-22 (#247): the witness was one Merkle proof per key; the live spans sent about 1,160 hashes
of which 510 were distinct, and every byte travelled as two hex characters.
Pins, on random csmt trees (sparse keys, deep shared prefixes) and random batches of reads, deletes, updates and inserts:
  1. from the witness alone the verifier reads every key's true value and lands on csmt's own post root, on every batch;
  2. a cut without the opened siblings leaves some batch short, and the verifier says Missing rather than guess;
  3. no 32-byte hash is in a witness twice, and it is smaller than the per-key proofs' distinct hashes plus their leaves;
  4. every shape csmt never produces is refused, and so is a leaf outside its position, even when the root is made to match;
  5. pack/unpack is exact, refuses what is not exactly one bundle, and bounds the JSON's nesting by a fixed number, in one pass over the text;
  6. nothing in settle_b2 builds a tree another way.

Run: python3 tests/test_a_span_witness_opens_every_sibling_a_delete_collapses_into.py
"""
import _harness
HOME = _harness.isolate("nado-test-span-witness-opens-")
import json
import os
import random
import time

from execnode import csmt, csmt_partial as C, settle_b2 as S

T = _harness.Report()
rnd = random.Random(20261028)


def key(prefix_bits, rest):
    """A 32-byte key whose first bits are `prefix_bits` (a '0'/'1' string): clusters keys so subtrees are deep."""
    n = int(prefix_bits + format(rest, "0%db" % (256 - len(prefix_bits))), 2) if prefix_bits else rest
    return n.to_bytes(32, "big")


def random_tree():
    items = {}
    for _ in range(rnd.randint(4, 40)):
        pre = "".join(rnd.choice("01") for _ in range(rnd.randint(0, 12)))
        items[key(pre, rnd.getrandbits(256 - len(pre)))] = rnd.getrandbits(64).to_bytes(8, "big")
    return items


def refused(data, root):
    try:
        C.decode(data, root)
        return False
    except ValueError:
        return True


right, short, repeats, larger, batches = 0, 0, 0, 0, 600
for _ in range(batches):
    items = random_tree()
    t = csmt.Tree(items)
    keys = sorted(items)
    changes = {k: None for k in rnd.sample(keys, rnd.randint(1, max(1, len(keys) // 3)))}
    for k in rnd.sample(keys, min(len(keys), rnd.randint(0, 3))):
        changes.setdefault(k, b"upd" + rnd.getrandbits(32).to_bytes(4, "big"))
    for _ in range(rnd.randint(0, 3)):
        changes[key("", rnd.getrandbits(256))] = b"new"
    reads = rnd.sample(keys, rnd.randint(0, 3)) + [key("", rnd.getrandbits(256))]
    want = {k: v for k, v in {**items, **changes}.items() if v is not None}
    data, post = C.witness(t, reads, changes)
    pt = C.decode(data, t.root())
    values = all(pt.get(k) == items.get(k) for k in [*reads, *changes])
    pt.apply(changes)
    right += values and pt.root() == post == csmt.root_of(want)
    try:                                                  # the cut without the siblings the deletes look inside
        pt = C.decode(C.encode(t, [*reads, *changes]), t.root())
        pt.apply(changes)
    except C.Missing:
        short += 1
    proofs = [t.prove(k) for k in {*reads, *changes}]
    sibs = {s for p in proofs for s in p[0]} - {csmt.EMPTY}
    leaves = {p[1] for p in proofs if p[1][0] == "leaf"}
    hashes = []

    def collect(n):
        if isinstance(n, C._Opaque):
            hashes.append(n.h)
        elif isinstance(n, C._Node):
            collect(n.l)
            collect(n.r)
    collect(C.decode(data, t.root()).root_node)
    repeats += len(set(hashes)) != len(hashes)
    larger += len(C.encode(t, [*reads, *changes])) > 34 * len(sibs) + sum(38 + len(v) for _, _, v in leaves) + 2
T.check(f"1. on {batches} random batches the verifier reads the true values and lands on csmt's post root",
        right == batches, right)
T.check(f"2. without the opened siblings the verifier says Missing ({short} of {batches} batches)", short > 0, short)
T.check("3. no hash is sent twice, and the cut is never larger than the per-key proofs' distinct parts",
        not repeats and not larger, (repeats, larger))

# ---- 4: shapes csmt never produces, each under the root it hashes to, so only the shape rule can refuse it
E, O, L, N = (bytes([i]) for i in range(4))
k0, k1 = bytes(32), bytes([0x80]) + bytes(31)
leaf = lambda k, v=b"x": L + k + len(v).to_bytes(4, "big") + v  # noqa: E731
h0, h1 = csmt.leaf_hash(k0, b"x"), csmt.leaf_hash(k1, b"x")
T.check("4a. the control: two leaves in their places decode", not refused(N + leaf(k0) + leaf(k1), csmt.node_hash(h0, h1)))
for name, data, root in (
        ("two empty children", N + E + E, csmt.node_hash(csmt.EMPTY, csmt.EMPTY)),
        ("a leaf beside an empty child", N + leaf(k0) + E, csmt.node_hash(h0, csmt.EMPTY)),
        ("an empty subtree written as a hash", O + csmt.EMPTY, csmt.EMPTY),
        ("leaves in each other's places", N + leaf(k1) + leaf(k0), csmt.node_hash(h1, h0)),
        ("an unknown tag", b"\x04", csmt.EMPTY),
        ("a chain deeper than a key has bits", N * 5000, csmt.EMPTY)):
    T.check(f"4b. refused: {name}", refused(data, root))

# ---- 5: the wire form
b = {"v": S.BUNDLE_VERSION, "openings": [["bridge", ["a[[["], 1]], "tree": {"kv": "00", "rec": "01" + "ab" * 32}, "vm_proof": None}
plain, fold = {**b, "vm_proof": "c0de"}, {**b, "vm_fold": {"blake_log": 7, "bundle": "f01d"}}
T.check("5a. pack then unpack gives the same bundle: no VM proof, a plain one, a folded one",
        all(S.unpack(S.pack(x)) == x for x in (b, plain, fold)))
T.check("5b. raw bytes travel as bytes: 1,000 proof bytes cost 1,000",
        len(S.pack({**b, "vm_proof": "ab" * 1000})) - len(S.pack(b)) == 1000)


def not_a_bundle(raw):
    try:
        S.unpack(raw)
        return False
    except Exception:
        return True


raw = S.pack(plain)
T.check("5c. a cut, extended or old-format blob is not a bundle",
        not_a_bundle(raw[:-1]) and not_a_bundle(raw + b"\0") and not_a_bundle(b"") and not_a_bundle(b'{"v":1}'))


def nested(n):
    text = b"[" * n + b"]" * n
    text = b'{"x":' + text + b"}"
    return len(text).to_bytes(4, "big") + text + bytes(12)


T.check("5d. nesting is refused past a fixed number, far below where an interpreter's own limit would decide",
        not not_a_bundle(nested(S.MAX_NESTING - 1)) and not_a_bundle(nested(S.MAX_NESTING)) and S.MAX_NESTING <= 100)

src = open(os.path.join(_harness.ROOT, "execnode", "settle_b2.py")).read()
# The text of a header is the prover's: reading it costs one pass, whatever it holds (a string left open once cost n^2).
for name, text in (("a string left open over escaped quotes", '"' + '\\"' * 300_000),
                   ("the same, ending in a backslash", '"' + '\\"' * 300_000 + "\\")):
    t = time.process_time()
    deep = S.json_nesting(text)
    spent = time.process_time() - t
    T.check(f"5e. {name}: read in one pass", deep == 0 and spent < 5, f"{spent:.1f} s")
T.check("5f. brackets inside strings do not count, escaped quotes included", S.json_nesting('{"[[[\\"[[":["]"]}') == 2)
for cursor in ("Infinity", "-Infinity", "NaN", "null", "[]"):
    bad = dict(b, cursor=json.loads(cursor))
    ok, why, _root = S.verify_span(7, "00" * 32, [], None, S.unpack(S.pack(bad)))
    T.check(f"5g. a cursor of {cursor} is a refusal, not a crash", ok is False and "malformed" in why, why)
halves = {"kv": csmt.EMPTY, "rec": bytes.fromhex("ab" * 32)}
root = S.B2.full_root(halves["kv"], halves["rec"]).hex()
whole = dict(b, cursor=7, kv_pre=halves["kv"].hex(), rec_pre=halves["rec"].hex(), openings=[], runs=[], post_root=root)
chain = S.Chain(None, 0, None)
good = S.verify_span(7, root, [], chain, whole)
T.check("5h. the control: this bundle is judged to the end", good == (True, "ok", root), good)
for field, value in (("kv_pre", 5), ("rec_pre", None), ("tree", 5), ("tree", {"kv": 5, "rec": "00"}), ("openings", 5),
                     ("openings", [5]), ("openings", [[[], [], 1]]), ("vm_proof", 5), ("vm_fold", 5), ("post_root", 5)):
    ok, why, _root = S.verify_span(7, root, [], chain, dict(whole, **{field: value}))
    T.check(f"5i. {field} = {value!r} is a refusal, not a crash", ok is False, why)

T.check("6. settle_b2 reaches the cut tree through witness() once and decode() once, and builds none itself",
        src.count("csmt_partial.witness(") == 1 and src.count("csmt_partial.decode(") == 1 and "PartialTree(" not in src
        and ".prove(" not in src.replace("prove_span(", ""))
T.done()
