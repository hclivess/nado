"""A PARTIAL compressed tree: an execnode/csmt.py tree with every subtree nobody needs cut down to its hash, and updated in
place to the root the full tree would have after the same writes (G4, the settlement verifier; execnode/settle_b2.py).

Why it exists. The settlement verifier never holds the exec state. It holds the pre root, the part of the tree the span
read or wrote, and the writes it derived itself by replaying the span. A stateless client computes the post root from
exactly that: every other subtree is an opaque hash that no write touches.

ONE TREE, NOT ONE PROOF PER KEY (#247, 2026-12-22). The witness is the cut tree itself, in preorder (encode): a leaf the
span needs in full, a node on the way to one, and 32 bytes for everything else. Until then it was one csmt.Tree.prove per
key plus a list of opened siblings. Neighbouring paths share their upper siblings, so the live spans sent about 1,160
hashes of which 510 were distinct, and left out nothing that another path already showed.

THE ONE AMBIGUITY. csmt is canonical: a leaf sits at the shortest prefix it alone owns, so deleting a key can collapse its
sibling upward, but only when that sibling is a LEAF. An opaque hash does not say whether it is a leaf or an internal
node, so the witness must reveal such a sibling one level deep. The prover finds out which by applying the changes to the
tree it is about to send (witness): the verifier's walk is the same walk over the same tree in the same order.

Soundness. decode() hashes the whole cut tree once and refuses it unless it is the pre root, so every leaf, every absence
and every opaque hash in it is the true tree's. It also refuses each shape csmt never produces: such a shape cannot reach a
true root, and the check keeps the rule independent of that argument. Writes then follow csmt's canonical shape rules; a
read or a write that needs an opaque subtree's contents raises Missing (the verifier reports the span as not provable from
this witness, never guesses). The tests fuzz it against csmt.Tree.
"""
from execnode import csmt
from execnode.csmt import EMPTY, bit, leaf_hash, node_hash

# the preorder encoding, one tag byte per node: EMPTY | OPAQUE hash(32) | LEAF key(32) len(4, big-endian) value | NODE left right
_T_EMPTY, _T_OPAQUE, _T_LEAF, _T_NODE = 0, 1, 2, 3


class Missing(Exception):
    """The witness does not reveal enough of the tree for this read or write."""


class _Opaque:
    __slots__ = ("h", "depth", "prefix")

    def __init__(self, h, depth, prefix):
        self.h, self.depth, self.prefix = h, depth, prefix     # position: so a prover can find what to open


class _Leaf:
    __slots__ = ("k", "v")

    def __init__(self, k, v):
        self.k, self.v = k, v


class _Node:
    __slots__ = ("l", "r", "_h")

    def __init__(self, l, r):
        self.l, self.r, self._h = l, r, None


_EMPTY = None          # the empty subtree


def _hash(n):
    if n is _EMPTY:
        return EMPTY
    if isinstance(n, _Opaque):
        return n.h
    if isinstance(n, _Leaf):
        return leaf_hash(n.k, n.v)
    if n._h is None:
        n._h = node_hash(_hash(n.l), _hash(n.r))
    return n._h


def _opaque(h, depth, prefix):
    return _EMPTY if h == EMPTY else _Opaque(h, depth, prefix)


def _opened(full, depth, prefix):
    """the subtree of the FULL tree at a position, revealed one level deep (the prover's side of a delete)"""
    lo = prefix << (256 - depth)
    keys = full.keys_between(lo, lo + (1 << (256 - depth)))
    if len(keys) == 1:
        return _Leaf(keys[0], full.get(keys[0]))
    split = csmt._first_with_bit(keys, depth)
    return _Node(_opaque(full._node(depth + 1, prefix << 1, keys[:split]), depth + 1, prefix << 1),
                 _opaque(full._node(depth + 1, (prefix << 1) | 1, keys[split:]), depth + 1, (prefix << 1) | 1))


def encode(tree: "csmt.Tree", keys, opened=()) -> bytes:
    """`tree` cut down to what `keys` need: each key's walk down to where it ends (its leaf, another key's leaf, or EMPTY)
    and the positions `opened` ({(depth, prefix)}) one level deep; every other subtree is its hash."""
    out = []

    def walk(depth, prefix, held, want):
        if not held:
            out.append(bytes([_T_EMPTY]))
        elif not want and (depth, prefix) not in opened:
            out.append(bytes([_T_OPAQUE]) + tree._node(depth, prefix, held))
        elif len(held) == 1:
            v = tree.get(held[0])
            out.append(bytes([_T_LEAF]) + held[0] + len(v).to_bytes(4, "big") + v)
        else:
            out.append(bytes([_T_NODE]))
            h, w = csmt._first_with_bit(held, depth), csmt._first_with_bit(want, depth)
            walk(depth + 1, prefix << 1, held[:h], want[:w])
            walk(depth + 1, (prefix << 1) | 1, held[h:], want[w:])
    walk(0, 0, tree._sorted, sorted(set(keys)))
    return b"".join(out)


def decode(data: bytes, root: bytes, full=None) -> "PartialTree":
    """The PartialTree `data` encodes; ValueError unless it is a canonical cut of the tree whose root is `root`."""
    pos = 0

    def take(n):
        nonlocal pos
        if pos + n > len(data):
            raise ValueError("the witness tree ends early")
        pos += n
        return data[pos - n:pos]

    def read(depth, prefix):
        tag = take(1)[0]
        if tag == _T_EMPTY:
            return _EMPTY
        if tag == _T_OPAQUE:
            h = take(32)
            if h == EMPTY:
                raise ValueError("an empty subtree written as a hash")
            return _Opaque(h, depth, prefix)
        if tag == _T_LEAF:
            k = take(32)
            if int.from_bytes(k, "big") >> (256 - depth) != prefix:
                raise ValueError("a leaf is not under its position")
            return _Leaf(k, take(int.from_bytes(take(4), "big")))
        if tag != _T_NODE or depth >= csmt.MAX_DEPTH:
            raise ValueError("not a tree node")
        n = _Node(read(depth + 1, prefix << 1), read(depth + 1, (prefix << 1) | 1))
        if (n.l is _EMPTY and (n.r is _EMPTY or isinstance(n.r, _Leaf))) or (n.r is _EMPTY and isinstance(n.l, _Leaf)):
            raise ValueError("a node csmt would have collapsed")
        return n
    node = read(0, 0)
    if pos != len(data):
        raise ValueError("bytes after the witness tree")
    if _hash(node) != bytes(root):
        raise ValueError("the witness tree does not hash to the pre root")
    return PartialTree(node, full)


def witness(tree: "csmt.Tree", keys, changes):
    """(encoding, post root): the cut of `tree` from which a verifier can read every key in `keys` and apply `changes`
    ({key: value or None}), and the root it then lands on.
    INVARIANT: the changes are applied to the same cut the verifier decodes, not to a tree that knows more. The prover once
    merged proofs the verifier did not (shadow span 8160 -> 8220, 2026-10-27), so it never noticed an opening was owed."""
    keys = set(keys) | set(changes)
    pt = decode(encode(tree, keys), tree.root(), full=tree)
    pt.apply(changes)
    return encode(tree, keys, pt.opened), pt.root()


class PartialTree:
    """What decode() returns: get, set/delete through apply, and root()."""

    def __init__(self, node, full=None):
        self.root_node = node
        self.full = full                        # prover side only: the whole tree, to open what a delete needs
        self.opened = set()                     # ...and the positions it opened

    # ---- reads
    def get(self, key: bytes):
        """the key's value, None if the tree shows it absent; Missing if its walk ends in an opaque subtree"""
        n, i = self.root_node, 0
        while isinstance(n, _Node):
            n, i = (n.r if bit(key, i) else n.l), i + 1
        if isinstance(n, _Opaque):
            raise Missing(f"the walk to a read key ends in an unrevealed subtree at depth {i}")
        return n.v if n is not _EMPTY and n.k == key else None

    # ---- writes
    def apply(self, changes):
        """Apply {key: value or None (delete)} in SORTED KEY ORDER. The root does not depend on the order (the shape is
        canonical), but WHICH siblings a delete needs opened does, so prover and verifier must walk the same order:
        this one, always."""
        for k in sorted(changes):
            if changes[k] is None:
                self.delete(k)
            else:
                self.set(k, changes[k])

    def set(self, key: bytes, value: bytes):
        self.root_node = self._set(self.root_node, bytes(key), bytes(value), 0)

    def _set(self, n, key, value, i):
        if n is _EMPTY:
            return _Leaf(key, value)
        if isinstance(n, _Leaf):
            if n.k == key:
                return _Leaf(key, value)
            return self._split(n, _Leaf(key, value), i)
        if isinstance(n, _Opaque):
            raise Missing(f"the walk to a written key ends in an unrevealed subtree at depth {i}")
        if bit(key, i):
            n.r = self._set(n.r, key, value, i + 1)
        else:
            n.l = self._set(n.l, key, value, i + 1)
        n._h = None
        return n

    @staticmethod
    def _split(a, b, i):
        """two leaves that share the prefix down to depth i: a chain of one-EMPTY-child nodes to their first
        differing bit (csmt's canonical shape)"""
        if i >= csmt.MAX_DEPTH:
            raise ValueError("two equal keys")
        ba, bb = bit(a.k, i), bit(b.k, i)
        if ba == bb:
            inner = PartialTree._split(a, b, i + 1)
            return _Node(inner, _EMPTY) if ba == 0 else _Node(_EMPTY, inner)
        return _Node(a, b) if ba == 0 else _Node(b, a)

    def delete(self, key: bytes):
        self.root_node = self._del(self.root_node, bytes(key), 0)

    def _del(self, n, key, i):
        if n is _EMPTY:
            return n
        if isinstance(n, _Leaf):
            return _EMPTY if n.k == key else n
        if isinstance(n, _Opaque):
            raise Missing(f"the walk to a deleted key ends in an unrevealed subtree at depth {i}")
        if bit(key, i):
            n.r = self._del(n.r, key, i + 1)
        else:
            n.l = self._del(n.l, key, i + 1)
        n._h = None
        return self._canon(n)

    def _canon(self, n):
        """csmt's shape after a delete below n: two EMPTY children are EMPTY, an EMPTY beside a LEAF collapses to the
        leaf; an EMPTY beside anything else stays. An opaque sibling is opened to tell a leaf from an internal node."""
        l, r = n.l, n.r
        if l is _EMPTY and r is _EMPTY:
            return _EMPTY
        if l is _EMPTY or r is _EMPTY:
            other = r if l is _EMPTY else l
            if isinstance(other, _Opaque):
                other = self._open(other)
                if l is _EMPTY:
                    n.r = other
                else:
                    n.l = other
            if isinstance(other, _Leaf):
                return other
        return n

    def _open(self, o):
        if self.full is None:
            raise Missing("a delete needs a sibling opened (leaf or node) that the witness does not open")
        self.opened.add((o.depth, o.prefix))
        return _opened(self.full, o.depth, o.prefix)

    def root(self) -> bytes:
        return _hash(self.root_node)
