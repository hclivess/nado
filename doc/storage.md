# Storage, crash safety and the state root

## A schemaless LMDB key-value index

Derived state lives in one memory-mapped, ACID key-value store (LMDB), opened by `ops/kv_ops.py` at `index/state/`.
Records are documents with no columns, packed by `ops/codec.py` (JSON, because a 256-bit integer has to round-trip), so
a new account field needs no migration. The index is derived: the block bodies are the source.

**Why LMDB.** It is embedded, ACID and needs no server, so a node runs on small hardware. MDBX, its fork, grows its map
by itself, but its Python binding corrupted memory on a plain close (`MDBX_EBADSIGN`), which rules it out under a ledger.
LMDB's fixed map starts at 16 GiB of address space and `kv_ops` doubles it when it fills; a full map aborts the write
cleanly and corrupts nothing.

The named sub-DBs (`_PLAIN_DBS` and `_DUP_DBS`; *dup* = several sorted, de-duplicated values per key):

| sub-DB | what it maps |
|--------|--------------|
| `accounts` | address → `{balance, produced, bonded, registered, fidelity, …}` |
| `totals` | one row: `{produced, fees}` |
| `meta` | replay guards, the finalized height, counters |
| `block_by_num`, `block_by_hash` | height → block hash, and back |
| `tx` | txid → `{block_number, sender, recipient}` |
| `tx_by_sender`, `tx_by_recipient` (dup) | address → height ‖ txid, the account history |
| `recerts`, `recert_by_epoch` (dup) | address → epoch, and epoch → address: the presence lease from both sides |
| `devbind` | device key → the address and epoch it is bound to; also referral, eviction and lease rows |
| `bond_since` | when a stake was bonded, for the producer ramp ([takeover-resistance.md](takeover-resistance.md)) |
| `unbonds` | address → the amount being unbonded and the block that releases it |
| `attestations` (dup) | target epoch → validator and checkpoint hash: the finality votes |
| `commits`, `reveals` (dup) | the RANDAO beacon's commitments and secrets |
| `settlements` (dup) | execution-layer settlement claims |
| `treasury_proposals`, `treasury_votes` (dup) | treasury spending |
| `aliases`, `alias_listings` | names and their owners, and the names for sale |
| `htlcs` | hash-time-locked swaps ([htlc.md](htlc.md)) and funded invites |
| `auth_history` (dup) | past signing policies of an account ([key-rotation.md](key-rotation.md)) |
| `block_loc` | node-local: where each block body is stored |
| `attest_memo` | node-local: remembered attestation verdicts |
| `undo`, `gc_revert`, `hb_revert`, `bond_since_revert`, `devbind_revert`, `msgkey_revert`, `pubkey_revert`, `auth_revert`, `alias_list_revert`, `execsum_revert` | node-local: what a block overwrote, so a rollback restores it exactly |

Node-local tables never enter a snapshot or the state root: two nodes at one tip hold different ones.

Integer keys are 8-byte big-endian, so LMDB's byte order is numeric order and a range scan returns the same rows in the
same order on every node. Producer selection reads those scans, so it has to.

**Presence is a lease.** A `register` transaction with a fresh device attestation makes an identity eligible in the open
lane for its class's lease (`LEASE_EPOCHS_BY_CLASS` in [protocol-constants.md](protocol-constants.md)); without a renewal
it drops out of `get_open_registry`. Fidelity counts consecutive renewals ([presence-dividend.md](presence-dividend.md)).

(Block **bodies** live in append-only **segment files** — `blocks/seg-<n>.dat`, ~64 MB each,
`zstd(codec)` records addressed by a `hash -> (segment, offset, len)` locator in the node-LOCAL
`block_loc` sub-DB (excluded from snapshots; see `ops/segment_store.py`). Records are crc-guarded
and self-describing (they carry their block hash), so the locator index stays derived/rebuildable.
Crash safety mirrors the old per-file temp+fsync+rename: a record is appended + fsynced BEFORE its
locator commits, torn tails are truncated at startup, and deletion is by UNREFERENCING inside the
caller's write txn — whole segments are reclaimed once empty. Consensus hashing is over canonical
JSON, never the stored bytes, so none of this touches consensus.)

## Crash-atomic block application (audit LO-1 / CO-4)

`incorporate_block` (`loops/block_pipeline.py`) wraps **all** of a block's mutations — the tx index,
balance / treasury / produced / totals mutations, the presence recert record (and any of the other
sub-DB writes above), and the `block_by_*`
"applied" marker — in **one** `env.begin(write=True)` transaction (`kv_ops.write_txn()`,
re-entrant). LMDB is single-writer + copy-on-write, so a crash mid-apply leaves the block
**fully un-applied**, and `block_already_indexed` (the `block_by_hash` marker) lets the replay
re-apply it cleanly — instead of the old behaviour where a crash between balance writes and the
tip update **double-credited** the reward on restart. `rollback_one_block` runs in the same kind
of single write transaction (all reversals atomic), with the tip pointer (`block_ends.dat`)
advanced **after** the commit.

Account field writes go through `account_adjust` — a guarded read-modify-write that refuses to
drive a field below zero (returns `False`, leaves the doc unchanged) — so a bad/mismatched revert
fails **closed** instead of going negative. Because doc encoding is canonicalized (deterministic
field order), every revert returns a document **byte-identical** to its pre-apply state.

## No disk operation may hang the core thread

- `set_latest_block_info` / `set_earliest_block_info` write through one atomic `_update_block_ends`
  (temp file + fsync + `os.replace`).
- `save_block` appends to the segment and fsyncs BEFORE the locator commits, with bounded retries, then
  **raises**. Storage is append-only: `child_hash` is derived from the number→hash index at read time,
  which also keeps it correct across a reorg.
- `rollback_one_block` → raises `MissingParentError` when the parent block is missing (e.g. a
  snapshot-bootstrapped node rolling back past its checkpoint), and `FinalityViolation` when the
  reorg would cross the enforced finality floor; `core_loop` catches both and resyncs forward.
- Peer files written atomically (`peer_ops._atomic_write_json`) so a crash mid-write can't
  leave a corrupt peer file.

## Snapshot sync

`ops/snapshot_ops.py` lets a joining node download verified account state at a checkpoint and
replay only the short tail. Import is an atomic wholesale replace inside one LMDB write
transaction (`snapshot_ops.import_snapshot` replaces every `kv_ops.SNAPSHOT_DBS` sub-DB). The verified `state_root` (a blake2b Merkle root over the rows) includes
the `bonded` field, so a snapshot commits mining stake too.

The state root is `snapshot_ops.l1_state_root()` — a Merkle root over the **consensus subset** of
`SNAPSHOT_DBS` only (`SNAPSHOT_DBS − ROOT_EXCLUDED_DBS`). Block storage (`block_by_num`,
`block_by_hash`) is deliberately **carried in the snapshot chunks but excluded from the root**: its
contents depend on a node's height/retention/reorg history, not on the block sequence, so committing it
made catching-up nodes diverge (the betanet-8 fresh-sync wedge — see
[determinism-and-chain-id.md](determinism-and-chain-id.md)). Blocks stay secured by their own hash chain.

The number↔hash index is bounded by a rule on the checkpoint height C, never by a node's own policy: a
snapshot carries `block_by_num` for the last `INDEX_RETENTION_NUM` heights and `block_by_hash` for the last
`INDEX_RETENTION_HASH`, so every node builds the same `snapshot_hash` and may prune below the window. Why the
second window can be far shallower is in [index-pruning.md](index-pruning.md). The per-epoch registry snapshots
(`meta regsnap:`) follow the same kind of rule: the last `REGSNAP_RETENTION_EPOCHS` epochs, from `SNAPSHOT_REGSNAP_WINDOW_HEIGHT`.

## Computing the state root on every block

The root is in every block hash, so it is computed for every block, and walking the whole state each time grew
with the chain. `snapshot_ops` keeps the sorted keys and leaf digests of the last root, re-reads only the rows
the last commits touched, and folds the same leaves in the same order. The result is the walk's root, bit for
bit, and it is checked:

- every `ROOT_CHECK_EVERY_S` a thread beside the block path walks a snapshot of the same state. A difference
  marks the root suspect, and the next root is walked inline, which decides, logs and rebuilds;
- a block is never refused over its root until `confirm_l1_state_root` has walked the state in full.

`NADO_ROOT_INC` picks the mode per node: `trust` (the default, as above), `verify` (walk every block and use the
walk) or `off` (walk only). **Nothing that grows with the state may run once per block, or on every Nth block, on
the core thread.**

## Rebuilding the transaction history

The one rebuild from block bodies is the resumable tx-history reindex (`HistoryDuties._start_tx_reindex` in `loops/history_duties.py`, marker
`index/tx_reindex.json`), which rebuilds only the `tx*` history rows from the canonical bodies.
