# Memoization and caches

Every cache in the node, the exec node and the browser: what it remembers, what drops it, and whether a wrong entry could
change consensus. A cache is a consensus component when it sits under a hash.

Several incidents were a cache that was missing, keyed on the wrong thing, or recomputed on a hot path: a state-root walk at
31 % of the node's CPU, 37 s blocks while every reader recomputed `latest_settled` at once, a settle verdict keyed on what the
proof claimed, which accepted a tampered proof, and an exec node that fell 44 blocks behind while serving dividend proofs.

`tests/test_the_cache_inventory_names_every_cache_and_only_real_ones.py` checks this page against the code: each name below
stands in the file beside it, and each module-level cache of the node has a row.

## The rules

1. **Key on the input's bytes, never on its claims.** A cache that answers for input it never saw is not a cache.
2. **A read derived from committed L1 state keys on `kv_ops.write_generation()`** and bypasses itself inside a write
   transaction (`in_write_txn()`): there the state has moved and the generation has not. The exec side does the same with
   `ExecState._mut_gen`.
3. **A read derived from committed blocks keys on the window and the hash of its last block**, so a reorg asks a new question
   instead of getting the replaced blocks' answer.
4. **One reference swap.** `(key, value)` is one tuple in a one-element list, so no reader pairs an old key with a new value.
5. **A pure function may be cached forever.** Anything else needs a generation, a time limit or a ring, and a bound.
6. **Lock what many readers can recompute at once.** Without a lock, N readers at a new block are N recomputations.
7. **Never remember a failure to know.** "Peer did not answer" and "block not held" say nothing about the answer.

## The node: caches consensus depends on

| name | file | remembers | dropped when |
|---|---|---|---|
| `_root_cache` | `ops/snapshot_ops.py` | the L1 state root, which is in every block hash | write generation; `_root_lock` |
| `_confirmed_cache` | `ops/snapshot_ops.py` | a root the full walk confirmed before a refusal | write generation |
| `_leaf_cache` | `ops/snapshot_ops.py` | row → leaf digest | pure; cleared at its size bound |
| `_plain_leaf_cache` | `ops/snapshot_ops.py` | key → (value, digest), so an unchanged row is compared and not hashed | the value differs; size bound |
| `_bonded_reg_cache` | `ops/account_ops.py` | the bonded producer registry | write generation |
| `_open_reg_cache` | `ops/account_ops.py` | the open-lane registry of an epoch | write generation, epoch |
| `_duty_committee_cache` | `ops/block_ops.py` | the epoch's duty committee and its seats | write generation, epoch |
| `_randao_elig_memo` | `ops/block_ops.py` | the epoch's opened commitments | the set of secrets differs |
| `_latest_settled_cache` | `ops/settlement_ops.py` | the justified exec cursor and root per namespace | write generation; `_latest_settled_lock` |
| `_recent_settled_cache` | `ops/settlement_ops.py` | the last k justified roots a dividend claim may use | write generation; `_recent_settled_lock` |
| `_agreed_time_cache` | `ops/transaction_ops.py` | the committee's median clock over a window | window and its last block's hash |
| `_tpm_producer_cache` | `ops/transaction_ops.py` | who produced in the challenger window | window and its last block's hash |
| `_tpm_proven_cache` | `ops/transaction_ops.py` | the proven challengers and their weights | window and its last block's hash |
| `_tpm_presence_cache` | `ops/transaction_ops.py` | the epochs each address was present | window and its last block's hash |
| `_epoch_duty_cache` | `ops/transaction_ops.py` | who sent a duty in an epoch | window and its last block's hash |
| `_STWO_VERIFY_MEMO` | `ops/transaction_ops.py` | the verdict on a settlement proof | keyed on the proof's bytes, the span and the rules; 64 entries |
| `_ENC_MATRIX_CACHE` | `ops/da.py` | the Reed-Solomon generator matrix | pure |
| `_GENESIS_HASH_CACHE` | `ops/block_ops.py` | block 0's hash | never: a reroll restarts the process |
| `attest_memo` | `ops/kv_ops.py` | the target this node attested in an epoch; on disk, so a restart cannot make it vote twice | pruned by epoch |

## The node: pool, peers and pages

| name | file | remembers | dropped when |
|---|---|---|---|
| `_txid_set_cache` | `memserver.py` | the pool's txids, for the re-gossip every second | the pool changes (`pool_gen`) |
| `_pool_hash_cache` | `memserver.py` | the pool hash peers compare | the pool changes |
| `_upcoming_hash_cache` | `memserver.py` | the content hash of the next block | the pool, the parent or the state changes |
| `_tx_reject_cache` | `memserver.py` | a refused txid's retry time, graded by the reason | per entry, seconds to a minute |
| `_SIZE_CACHE` | `ops/pool_ops.py` | txid → size | pure; size bound |
| `_config_memo` | `config.py` | the parsed config file | its time, size or inode changes |
| `_HOME_MEMO` | `ops/data_ops.py` | the resolved home directory | `HOME` changes |
| `_sync_donor` | `loops/core_loop.py` | the last donor blocks came from | it fails a check |
| `_genesis_id_cache` | `loops/core_loop.py` | whether a peer is on this chain | 600 s |
| `_probe_memo` | `loops/core_loop.py` | a peer's signed hash at a height; failures are not kept | 90 s |
| `_fork_state_cache` | `loops/core_loop.py` | the fork verdict | `FORK_STATE_TTL_S`, or this node's tip changes |
| `_tie_theirs_cache` | `loops/core_loop.py` | the other side's hash in a tie | 60 s |
| `_sync_corrob_memo` | `loops/core_loop.py` | the depth-floor check while catching up | `SYNC_CORROB_TTL_S` |
| `_seeds_answering_memo` | `loops/chain_recovery.py` | whether any seed answers | `SEED_PROBE_MEMO_S` |
| `_rules_eval_memo` | `loops/history_duties.py` | whether this node holds the blocks its rules read | epoch, or a gap is filled |
| `_snap_advert_cache` | `loops/consensus_loop.py` | the checkpoint hash it advertises | a new checkpoint |
| `_tpm_identity_cache` | `loops/tpm_duties.py` | this machine's TPM identity, or that it has none | never |
| `_own_addresses_cache` | `loops/message_loop.py` | the wallets this node receives messages for | never |
| `_own_ip_cache` | `ops/peer_ops.py` | this node's public address | refreshed when asked |
| `_local_ips_cache` | `ops/peer_ops.py` | the machine's own addresses | never |
| `_repo_head_cache` | `ops/self_update.py` | the checkout's commit; git is a subprocess | 60 s |
| `_buckets` | `ops/ratelimit.py` | requests per caller | a sliding window |
| `_ms_lanes_cache` | `ops/block_ops.py` | the lane totals on the mining page | write generation, epoch |
| `_ENC_CACHE` | `nado.py` | encoded answers for the latest block and accounts | write generation |
| `_HASH_ATTEST_CACHE` | `nado.py` | the signed hash of a height, so nobody can make the node sign at will | the tip changes |
| `_wealth_cache` | `nado.py` | the account scan behind the wealth page | a new block; one scan at a time |
| `_rich_list_cache` | `nado.py` | the rich list | a new block; one scan at a time |
| `_device_stats_cache` | `nado.py` | the device statistics | a new block; one scan at a time |
| `_live_dev_cache` | `nado.py` | which devices are live | a new block |
| `_tpm_duty_cache` | `nado.py` | open TPM work per wallet | a new block |
| `_refused_ek_summary_cache` | `nado.py` | the summary of refused TPM keys | `_REFUSED_EK_SUMMARY_TTL` |
| `_geo_state` | `nado.py` | where peers are | 6 h; the old answer is served meanwhile |
| `_IDX` | `ops/mining_history.py` | the reward history of an address; display only | the anchor block's hash differs |
| `_prop_cache` | `ops/mcp_api.py` | treasury proposals | time limit |
| `_envs` | `ops/kv_ops.py` | open database handles | `close_all()` |

The files behind the daily statistics, treasury history and rollback counts are caches too. Each carries the chain it was made
on, and a file from another chain is thrown away.

## The exec node

`ExecState._touch()` is called by everything that changes the root. It clears the root and moves the generation, and the rest
follows from that. `clone()` inherits none of it.

| name | file | remembers | dropped when |
|---|---|---|---|
| `_mut_gen` | `execnode/state.py` | the version of the state | — |
| `_blake_trees` | `execnode/state.py` | the storage and records trees, updated along changed paths | rebuilt on restore |
| `_root_cache` | `execnode/state.py` | the exec root, which L1 settles | `_touch()` |
| `_root_ring` | `execnode/state.py` | recent roots with what a proof against them needs | the oldest leaves the ring |
| `_ring_stores` | `execnode/state.py` | the records tree of a ring root | its root leaves the ring |
| `_cache` | `execnode/csmt.py` | subtree hashes of one tree | the paths an update touches |
| `block_hashes` | `execnode/state.py` | height → block hash, for contracts | the oldest leaves the ring |
| `beacons` | `execnode/state.py` | epoch → random beacon, for contracts | the oldest leaves |
| `prov_states` | `execnode/execnode.py` | the finalized state plus the unfinalized tail, extended block by block | a reorg, a dividend accrual, and every `PROV_FULL_EVERY` polls |
| `_settled_snapshots` | `execnode/execnode.py` | the state at the last accepted settles, which the prover starts from | the newest few stay |
| `_l1_settled_hint` | `execnode/execnode.py` | L1's justified root, for proof requests | 6 s |
| `_peer_cache` | `execnode/execnode.py` | the node's peers | 10 min |
| `_otc_cache` | `execnode/execnode.py` | the decoded swap book | a new cursor |
| `_CACHE` | `execnode/exec_genesis.py` | the genesis file | never: it is a constant of the chain |

A guard that lets one thread do a job (`_settle_proving`, `_settle_publishing`, `_DA_PREFETCHING`) is not a cache, but it has
the same failure: its lifetime must match the job it guards, so it is released in a `finally` or a done-callback.

## The browser

Here a missing memo costs the user money: each of these stops a second transaction that pays a fee for nothing.

| name | file | stops |
|---|---|---|
| `_divClaimGate` | `static/interface.js` | a second claim of one dividend while the first can still land |
| `DIV_CLAIMS_PER_TICK` | `static/interface.js` | a burst of claims in one refresh |
| `_unbondClaimTarget` | `static/interface.js` | a second unbond withdrawal |
| `_divInFlight` | `static/interface.js` | a double click on collect |
| `_renewSubmitted` | `static/interface.js` | a second renewal in one epoch |
| `_autoVoted` | `static/interface.js` | a second treasury vote; the node's own `voted` flag decides |
| `_autoTried` | `static/nadodapp.js` | a settle attempt repeated within its retry window |
| `LS_CLICK` | `static/nadodapp.js` | a game move sent twice while the first is pending |
| `_settleBlocked` | `static/nadodapp.js` | a second settle of the same phase |
| `_anchDrive` | `static/provable.js` | the daily anchor sent on every retry |

What a page may believe about the chain:

| name | file | rule |
|---|---|---|
| `_bhFinal` | `static/nadodapp.js` | a finalized hash is kept for good; a provisional one (`_bh`) is asked for again, since a reorg changes it |
| `horizonVerdict` | `static/nadodapp.js` | a miss is never remembered: "pruned for ever" is how a payable stake would be refunded |
| `_claimCache` | `static/provable.js` | keyed on the claim's content, because a rollback gives its number to another claim |
| `lsChainGet` | `static/interface.js` | a stored value belongs to one chain and is dropped on another |

Every read of the chain is made with `cache: "no-store"`. Pages are stamped with `?v=<hash>`, so a release replaces old modules.
Some things in local storage look like caches and are the only copy: a game's commit secret, a private note, the message
ratchet. Nothing may evict them.
