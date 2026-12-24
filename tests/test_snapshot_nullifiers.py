"""
Audit M-8: a full-state snapshot must carry the consensus replay-guard nullifiers (withdrawal/payout/slash),
so a snapshot-synced node cannot re-accept an already-applied unshield/bridge/dividend/treasury payout or slash
(escrow double-spend / double-slash). Under the complete-state snapshot the guards travel inside the state
chunks (the whole `meta` sub-DB is carried), so any tamper fails the per-chunk sha256 / recomputed state_root
gate, and consensus meta (incl. finalized_height) is restored on import.

Run: python3 tests/test_snapshot_nullifiers.py
"""
import _harness
_harness.own_tmp("nado-test-")
import os, sys, tempfile, traceback

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

fails = 0
def check(name, cond, detail=""):
    """Print PASS/FAIL for boolean cond (with detail on failure) and count failures."""
    global fails
    if cond:
        print(f"PASS  {name}")
    else:
        fails += 1
        print(f"FAIL  {name}: {detail}")


def main():
    """Prove a full-state snapshot carries every replay-guard nullifier (shield/bridge/dividend/treasury/slash) plus consensus meta to a fresh joiner, and that a tampered chunk is rejected without mutation."""
    donor = tempfile.mkdtemp()
    joiner = tempfile.mkdtemp()

    # --- DONOR: seed accounts + every class of replay guard, then build a snapshot ---
    os.environ["HOME"] = donor
    from ops import kv_ops, snapshot_ops
    kv_ops.close_all()
    kv_ops.init_env()
    with kv_ops.write_txn():
        kv_ops.put_account("shield", {"balance": 1000})
        kv_ops.put_account("ndoalice", {"balance": 50})
        kv_ops.totals_add(0, 0)
    kv_ops.shield_nullifier_put("ndoalice", "7")
    kv_ops.bridge_nullifier_put("default", "ndobob", "3")
    kv_ops.dividend_nullifier_put("ndocarol", "9")
    kv_ops.treasury_executed_put("pid-abc")
    kv_ops.slash_record("ndodave", 42)
    kv_ops.meta_set_int("finalized_height", 100)   # consensus meta — carried by the full-state snapshot

    manifest, chunks = snapshot_ops.build_snapshot(snapshot_height=0, block_hash="anchor", protocol=1, version="t")

    check("manifest is self-consistent", manifest["snapshot_hash"] == snapshot_ops.manifest_hash(manifest))

    # --- JOINER: fresh empty home, import, and confirm the guards are reinstated ---
    kv_ops.close_all()
    os.environ["HOME"] = joiner
    kv_ops.init_env()
    check("joiner starts WITHOUT the guard", not kv_ops.shield_nullifier_exists("ndoalice", "7"))

    # a donor cannot silently alter/drop a guard: every guard lives inside a state chunk, so any tamper fails
    # the per-chunk sha256 / recomputed state_root gate and import is rejected with NO mutation.
    bad = list(chunks)
    if bad:
        b = bytearray(bad[0]); b[len(b) // 2] ^= 0xFF; bad[0] = bytes(b)
    check("tampered chunk rejected on import", not snapshot_ops.import_snapshot(manifest, bad))
    check("state untouched after a rejected import", not kv_ops.shield_nullifier_exists("ndoalice", "7"))

    ok = snapshot_ops.import_snapshot(manifest, chunks)
    check("import_snapshot succeeded", ok)
    check("shield unshield guard restored", kv_ops.shield_nullifier_exists("ndoalice", "7"))
    check("bridge guard restored", kv_ops.bridge_nullifier_exists("default", "ndobob", "3"))
    check("dividend guard restored", kv_ops.dividend_nullifier_exists("ndocarol", "9"))
    check("treasury payout guard restored", kv_ops.treasury_executed_exists("pid-abc"))
    check("slash guard restored", kv_ops.slash_exists("ndodave", 42))
    # finalized_height is deliberately NOT carried by the payload any more: it is a node-local view of
    # FFG corroboration, so donors legitimately disagree on it at the same height, and shipping it made
    # two importers of the same snapshot end up with different state (which then desynced their
    # execsum: sets and split snapshot identity fleet-wide). The importer now STAMPS it to the snapshot
    # height instead — correct by construction and identical on every importer, so the donor cannot
    # forge a value that wedges rollback. Donor had 100; the joiner must take the snapshot height (0).
    check("finalized_height is stamped to the snapshot height, not carried from the donor",
          kv_ops.meta_get_int("finalized_height", -1) == 0)
    check("account state restored", kv_ops.get_account("shield").get("balance") == 1000)


try:
    main()
except Exception as e:
    fails += 1
    print(f"FAIL  exception: {e}")
    traceback.print_exc()

print(f"\n{'ALL PASSED' if not fails else str(fails)+' FAILED'}")
sys.exit(1 if fails else 0)
