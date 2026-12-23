"""
Block AUTHORIZATION commitments: what a block hash says about the signatures the block needs.

    auth_root   a BLAKE2s commitment to the ordered authorization entries
    auth_count  the number of those entries
ops/block_ops.construct_block puts both inside the hash preimage; block_pipeline.verify_block recomputes them from the
block's own transactions and refuses a mismatch. The signatures themselves are the transactions' own, each checked by
validate_origin. (An envelope that could carry them apart from the block, raw or as an aggregate proof, was designed in
doc/zk-signature-aggregation.md, measured not to pay, and never shipped in a block.)

auth_leaf_i = BLAKE2s(canonical(AUTH_DOMAIN, AUTH_VERSION, block_height, tx_index, txid, sender,
                                authorization_kind, signature_count))
auth_root   = the BLAKE2s chain over the ordered leaves (_auth_root_b2)

THE LEAF CARRIES NO PUBLIC KEY, DELIBERATELY. Under PUBKEY-ONCE a transaction MAY omit public_key, so resolving it means
reading account state, and the block hash would then depend on state. `sender` IS the address derived from the key and
proof_sender() binds the two on every transaction, so the leaf stays a pure function of IN-BLOCK data.
"""

AUTH_DOMAIN = "nado-auth-v1"          # domain separator; a reroll-time constant
KIND_SINGLE_MLDSA44 = 1               # one ML-DSA-44 signature by the sender's own key
KIND_MULTISIG_MLDSA44 = 2             # a descriptor account: M member signatures over the same txid
# (from SIG_SCHEME_KEYS_HEIGHT a member's entry may name another scheme in its own `alg`: the leaf keeps kind 2 and the
# entry count, and the scheme rides in the body the block hash commits — a new kind would move every leaf, for nothing)
# ONE SIGNATURE BY THE SENDER'S OWN KEY IN ANOTHER SCHEME (protocol.py "USER-SELECTABLE SIGNATURE SCHEMES"): the leaf
# declares which, so a validity proof can never be checked as the wrong scheme's. A tx without `alg` keeps kind 1, so no
# existing leaf, root or block hash moves. INVARIANT: never reuse a kind number — the leaf is in the block-hash preimage.
# (slhdsa128f = 7 from SLHDSA128F_HEIGHT: a missing entry crashed every node's block build on the first 128f duty — the
# loopback walk, 2026-12-09. INVARIANT: every name in protocol.SIG_SCHEMES_OFFERED has a kind here; test_mldsa_block_auth pins it)
KIND_SINGLE_BY_ALG = {"mldsa65": 3, "mldsa87": 4, "slhdsa128s": 5, "fndsa512": 6, "slhdsa128f": 7}
AUTH_VERSION = 1


def auth_entries(block):
    """The ordered authorization entries of a block: every transaction that requires a signature check.

    Derived from the block body alone, in the block's own transaction order — which construct_block has
    already canonicalised by txid, so two nodes holding the same tx set produce the same entries and hence
    the same root."""
    h = int(block.get("block_number", 0))
    out = []
    for idx, tx in enumerate(block.get("block_transactions", []) or []):
        sender = tx.get("sender")
        if not sender:
            continue
        if tx.get("multisig") is not None:
            # A descriptor account authorises with M member signatures over the same txid, so the entry
            # declares BOTH a different kind and the real check count. Counting it as one would let a block
            # commit K checks and require more, which is the whole thing auth_count exists to pin.
            sigs = tx.get("signature")
            kind, n = KIND_MULTISIG_MLDSA44, (len(sigs) if isinstance(sigs, list) else 0)
        elif tx.get("alg"):
            kind, n = KIND_SINGLE_BY_ALG[tx["alg"]], 1          # admission refused any other alg (sig_scheme_check)
        else:
            kind, n = KIND_SINGLE_MLDSA44, 1
        e = {"height": h, "index": idx, "txid": tx.get("txid", ""), "sender": sender, "kind": kind, "sig_count": n}
        if tx.get("alg"):
            e["alg"] = tx["alg"]          # only when present: an untagged entry keeps its exact shape
        out.append(e)
    return out


def auth_root(entries, height=0):
    """Fold the ordered entries into one commitment — generation 29's root at EVERY height, block 0's header included
    (genesis calls this with height 0): the BLAKE2s chain of _auth_root_b2, domain-separated from the exec root and the
    calls chain by its personalizations (Goldilocks retirement G2). `height` stays in the signature because callers
    pass it."""
    # BLAKE_EXEC_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): the alghash chain over field leaves was gen 28's
    # auth root and is gone; no height of this chain is committed under it
    return _auth_root_b2(entries)


AUTH_PERSON_LEAF = b"NADOauL1"           # BLAKE2s personalizations of the gen-29 auth chain: disjoint from the exec
AUTH_PERSON_NODE = b"NADOauR1"           # root's (exec_root_b2) and the calls chain's, so no hash means two things


def _auth_root_b2(entries):
    """The gen-29 auth commitment: a BLAKE2s chain from 32 zero bytes over each entry's leaf, where the leaf is BLAKE2s
    of the entry's canonical bytes (the fields gen 28's field leaf hashed, uncompressed: no 52-bit limbs, no mod P). One
    compression per step. Returned as an int, so the header field keeps its type."""
    import hashlib
    from hashing import canonical_bytes
    node = bytes(32)
    for e in entries:
        leaf = hashlib.blake2s(canonical_bytes([AUTH_DOMAIN, AUTH_VERSION, int(e["height"]), int(e["index"]),
                                                str(e["txid"]), str(e["sender"]), int(e["kind"]), int(e["sig_count"])]),
                               digest_size=32, person=AUTH_PERSON_LEAF).digest()
        node = hashlib.blake2s(node + leaf, digest_size=32, person=AUTH_PERSON_NODE).digest()
    return int.from_bytes(node, "big")


def auth_commitments(block):
    """(auth_root, auth_count) for a block — what the block CORE carries and the native verifier recomputes.

    auth_count is the number of authorization ENTRIES; the number of SIGNATURE CHECKS is the sum of the entries'
    sig_count, which differs once a multisig entry is present. The header pins the entry count because that is what indexes
    the root; the check count rides inside each leaf and so is pinned too."""
    entries = auth_entries(block)
    return auth_root(entries, int(block.get("block_number", 0) or 0)), len(entries)
