"""
Block AUTHORIZATION commitments (ops/mldsa_block_auth.py): auth_root and auth_count come from the block's own
transactions, every offered scheme has its own leaf kind, and any change to an entry or to the order moves the root.

Run: python3 tests/test_mldsa_block_auth.py
"""
import os, sys, tempfile, traceback

os.environ["HOME"] = tempfile.mkdtemp(prefix="nado_blockauth_")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)   # leave no /tmp home behind (9,600 leaked by 2026-09-22)
os.environ["NADO_TESTNET"] = "1"
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)

from ops import mldsa_block_auth as BA
# The auth root is gen 29's BLAKE2s chain at every height (BLAKE_EXEC_HEIGHT inlined in G9; gen 28's alghash chain over
# field leaves, which this file pinned under gen 28's gate, retired with it).

fails = 0
def check(name, ok):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name)
    if not ok:
        fails += 1


def _block(n=3, height=100):
    txs = []
    for i in range(n):
        txs.append({"sender": f"mldsa44sender{i:039d}", "txid": f"{i:064x}",
                    "public_key": bytes([i]) * 32, "signature": bytes([0xAA + i]) * 2420,
                    "recipient": "x", "amount": 1})
    return {"block_number": height, "parent_hash": "ab" * 32, "block_transactions": txs}


def t_commitments_are_recomputed():
    b = _block()
    root, count = BA.auth_commitments(b)
    check("auth_count equals the number of signing transactions", count == 3)
    # EVERY OFFERED SCHEME HAS A LEAF KIND, never reused (the loopback walk of 2026-12-09: SLH-DSA-128f was offered with
    # no kind, and every node's block build died on the first 128f duty with KeyError 'slhdsa128f')
    import protocol as _P
    check("every offered scheme but ML-DSA-44 has its own block-auth kind, none reused",
          all(a in BA.KIND_SINGLE_BY_ALG for a in _P.SIG_SCHEMES_OFFERED if a != _P.SIG_DEFAULT)
          and len(set(BA.KIND_SINGLE_BY_ALG.values()) | {BA.KIND_SINGLE_MLDSA44, BA.KIND_MULTISIG_MLDSA44})
          == len(BA.KIND_SINGLE_BY_ALG) + 2)
    # "auth_root is a field element" retired in G9: generation 28's rules — gen 29's root is a 256-bit BLAKE2s int
    check("auth_root is a 256-bit int", isinstance(root, int) and 0 <= root < 1 << 256)
    # changing ANY committed field changes the root
    b2 = _block()
    b2["block_transactions"][1]["txid"] = "ff" * 32
    root2, _ = BA.auth_commitments(b2)
    check("a changed txid changes auth_root", root != root2)
    b3 = _block(height=101)
    check("a changed height changes auth_root", BA.auth_commitments(b3)[0] != root)
    b4 = _block()
    b4["block_transactions"][0], b4["block_transactions"][1] = b4["block_transactions"][1], b4["block_transactions"][0]
    check("reordering transactions changes auth_root (order is bound)", BA.auth_commitments(b4)[0] != root)


if __name__ == "__main__":
    try:
        t_commitments_are_recomputed()
    except Exception as e:
        fails += 1; print(f"FAIL  exception: {e}"); traceback.print_exc()
    print("\nALL PASS — the block's authorization commitments are recomputed from its own transactions"
          if fails == 0 else f"\n{fails} FAILURES")
    sys.exit(1 if fails else 0)
