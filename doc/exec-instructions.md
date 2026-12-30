# Execution-layer instructions (blobs) — developer reference

> **⚠ Runtime note (2026-07):** the `stackvm` runtime and `execnode/vm.py` were **removed** — the only
> runtime today is the **zkVM** (`execnode/zkvm2.py`, a 256-bit wrapping word and a BLAKE2s hash since the
> generation-29 reroll; `runtime: "zkvm"`, `DEFAULT_RUNTIME="zkvm"`),
> and contracts live at `execnode/games/*.py`, not `execnode/contracts/*.json`. The **blob envelope,
> submission, and read paths in this doc are still exactly current**; only the VALUE-opcode sections below
> (the `stackvm` primitives) and the `execnode/contracts/*.json` example cids are legacy. For authoring a
> live contract, read a shipped game (e.g. `execnode/games/_sealed.py`).

Every instruction the NADO execution layer understands, how to submit it, and how to read the result.

This is the operational companion to [`rollups-and-settlement.md`](rollups-and-settlement.md) (the whole
architecture), [`execution-layer.md`](execution-layer.md) (why the shape), and [`privacy.md`](privacy.md)
(shielded pool). Source of truth: `execnode/state.py` (`apply_blob`) and `execnode/execnode.py` (the
`/exec/*` read API + the L1 tail loop). Client builders live in `ops/transaction_ops.py`.

---

## 1. Model

An **instruction is a blob**: an opaque-to-L1 JSON object carried by an ordinary L1 transaction whose
`recipient` is the reserved name `"blob"`. L1 orders and stores the blob and burns its fee — it never
decodes it. The **execution node** tails L1, and for every FINALIZED block it replays that block's
exec-relevant txs in block order, dispatching each blob's `payload["op"]` through
`ExecState.apply_blob(payload, sender, txid)`.

Key rules:

- **Ordering.** Blobs apply in L1 block order, and within a block in tx order. This total order is the only
  thing that makes execution deterministic across nodes.
- **Finality.** Only FINALIZED blocks mutate persistent exec state (`tail_loop` reads L1 `/status`
  `finalized_height` and never applies past it), so the persistent cursor never has to handle a reorg.
- **Namespace.** Each blob targets a rollup namespace via `payload.ns` (default `"default"`). A node only
  applies a blob for a namespace it runs; others are ignored. `bridge`/`shield`/dividend are
  **default-layer** features.
- **Never raises.** `apply_blob` is wrapped in try/except and returns a short human string. A malformed,
  unknown, or reverting blob is a **no-op** — it returns `"skip: …"` or `"… -> revert (no-op)"` and mutates
  nothing. There is no error surfaced to the submitter; the fee is still burned by L1.
- **`sender`** is the L1 tx sender (its signed `sender` address). **`txid`** is the L1 txid, used as the
  default deploy nonce.
- **Provisional reads.** Any `/exec/*` read endpoint accepts `?provisional=1` (also `true`/`yes`), returning
  a fast **pre-finality** view: a clone of the finalized state with the unfinalized L1 tail (up to 64 blocks)
  speculatively applied, so a dApp sees a just-included move within ~one block (~6s) instead of a whole
  finality window. It is **display-only** and self-heals on reorg. **Settlement and all Merkle proofs read
  the finalized (plain, no-`provisional`) state.**

### L1-side recipients (not blobs)

Some exec-relevant actions are plain L1 txs with a reserved `recipient`, handled by the tail loop directly
(see `_apply_block` in `execnode/execnode.py`), not by `apply_blob`:

| L1 recipient | Effect on exec state | Builder |
|---|---|---|
| `bridge` | credits `sender`'s exec bridge balance by `amount` (`credit_deposit`) | `construct_bridge_deposit_tx` |
| `bridge_withdraw` | L1 verifies a Merkle proof against the settled root and releases escrow (the exit `bridge_withdraw` blob recorded the leaf) | `construct_bridge_withdraw_tx` |
| `xmsg` | L1-verified cross-rollup DELIVERY → folded into the receiver ns inbox (`apply_xmsg`) | `construct_xmsg_tx` |
| `shield` | shielded DEPOSIT → adds note(s) to the pool (`apply_shield` / `apply_field_shield`) | — |
| `settle` | bonded-validator state-root attestation | `construct_settle_tx` |

---

## 2. How to submit a blob

Build a signed L1 blob tx with `construct_blob_tx(keydict, payload, target_block, fee)`
(`ops/transaction_ops.py`):

```python
from ops.transaction_ops import construct_blob_tx
tx = construct_blob_tx(keys, {"op": "deploy", "code": {...}}, target_block, fee)
# -> {"sender":..., "recipient":"blob", "amount":0, "data":<payload>, "fee":..., "signature":...}
# POST tx to L1 /submit_transaction
```

The payload rides verbatim in the tx's `data` field; `recipient` is `"blob"` and `amount` is `0`. Submit the
signed tx to L1's `/submit_transaction`. Fee is per-byte (size-capped by L1). The Flipside dApp does not sign
locally — it **delegates signing to the wallet** (SSO), which builds the same blob tx.

Every op below is the `data`/`payload` object. All accept an optional `"ns"` field (default `"default"`).

---

## 3. Contract ops

### `deploy`

Deploy a contract to a pluggable runtime.

| field | req | meaning |
|---|---|---|
| `op` | yes | `"deploy"` |
| `code` | yes | contract code (map of method → bytecode; must pass `runtime.validate_code`) |
| `runtime` | no | runtime name, default `runtimes.DEFAULT_RUNTIME` (`zkvm`) |
| `nonce` | no | deploy nonce; **defaults to the L1 `txid`** |
| `abi` | no | non-consensus UX metadata `{method: {args, doc}}` (must be a dict, else ignored) |
| `upgradable` | no | **opt-out immutability flag**, default `true`. `false` deploys a contract that can *never* be `upgrade`d — permanently immutable from block zero. See [§9.1](#91-contract-upgradability--the-mainnet-trust-model). |
| `ns` | no | namespace |

The contract id is deterministic: `cid = blake2b_hash(["deploy", sender, code, nonce])[:32]`
(`ExecState.contract_id`). Because it depends only on known inputs, a deployer knows its cid **before** the
blob lands. If `code` contains a `"constructor"` method it is run at deploy; if it reverts, the contract
deploys with **empty storage**.

**Skips if:** payload not a dict; unknown runtime; `code` fails validation (raises `ZkVMError`, caught);
`cid` already exists.

```json
{"op":"deploy","code":{"constructor":"…","get":"…","set":"…"},"runtime":"zkvm",
 "upgradable":true,
 "abi":{"set":{"args":["key","value"],"doc":"store a value"}}}
```

### `call`

Invoke a method, persisting storage on success. Optionally **escrow NADO** into the contract for the call.

| field | req | meaning |
|---|---|---|
| `op` | yes | `"call"` |
| `contract` | yes | target `cid` |
| `method` | yes | method name to run |
| `args` | no | argument **list** (default `[]`; must be a list). Each arg is an **int in [0, 2^256)** (one VM word; anything outside is refused, not reduced) or an **address string** (digested at the call boundary to its 256-bit BLAKE2s digest, `runtimes.zkvm_addr_digest`, and registered so a payout to that digest resolves back to the address). Up to **1024 args**: the first 8 preload registers r0..r7, and the `ARG` opcode reaches all of them by dynamic index — variadic inputs (merkle proofs, batches) are first-class, no packing needed. |
| `value` | no | raw NADO to escrow from the caller's bridge INTO the contract for this call (`int >= 0`, bool rejected; default `0`) |
| `ns` | no | namespace |

Runs `method` on the contract's runtime with `sender` as caller. On success the returned storage replaces the
contract's storage; on **revert it is a no-op** (`"… -> revert (no-op)"`).

**Value / escrow semantics.** When `value > 0`, that many raw NADO are debited from `bridge[sender]` and
credited into the contract's own bridge balance (`bridge[cid]`) **before** the method runs, so the `VALUE`
opcode reflects it and `PAY` can draw on it. A **revert refunds the escrow exactly** — no NADO is created or
lost. Any `PAY` payouts the method schedules are applied **from the contract's balance** after it returns; a
call whose total payouts **exceed the contract's balance reverts** (and refunds), so a contract balance can
never go negative and no NADO is minted. This makes a contract able to **hold and move real bridged NADO** — a
generic escrow/staking primitive, not specific to any one dApp (see the Flipside example, §5).

**Skips if:** no such contract; `args` is not a list; `value` not a non-negative int; unknown runtime;
insufficient bridge balance for `value`.

```json
{"op":"call","contract":"<cid hex>","method":"set","args":["hello",42]}
{"op":"call","contract":"<cid hex>","method":"open","args":[7,<commit int>],"value":100000}
```

**VM value opcodes** (of the removed `stackvm` runtime, `execnode/vm.py`) — the primitives a contract uses to interact with
escrow: `VALUE` pushes the NADO escrowed with THIS call; `PAY` pops `amount` then `to` and schedules a payout
of `amount` raw NADO from the contract's escrow to `to` (max 16 payouts/call; `amount == 0` skipped; `to` must
be a non-empty string); `CURSOR` pushes the current L1 block height (for deadlines). `MSTORE` stores an int
**or** string (strings let a contract store addresses); a `0`/empty value deletes the key. `run()` returns
`(ok, return_value, new_storage, payouts)`.

### `upgrade`

Replace a contract's code (and optionally runtime/abi), **preserving its cid and storage**.

| field | req | meaning |
|---|---|---|
| `op` | yes | `"upgrade"` |
| `contract` | yes | target `cid` |
| `code` | yes | new code (validated before install) |
| `runtime` | no | new runtime, default the contract's current runtime |
| `abi` | no | new abi (installed only if a dict) |
| `ns` | no | namespace |

**Ownership rule:** only the current owner may upgrade — `sender` must equal `contracts[cid].deployer`.

**Immutability rule:** the upgrade is **refused if the contract is locked** — i.e. it was deployed with
`{"upgradable": false}` or later `lock`ed. This is the mainnet trust model: a contract can be made permanently
immutable, and until it is, its owner may iterate freely. See
[§9.1](#91-contract-upgradability--the-mainnet-trust-model).

**Skips if:** no such contract; `sender` is not the owner; **the contract is locked**; unknown runtime;
new `code` fails validation.

```json
{"op":"upgrade","contract":"<cid hex>","code":{"constructor":"…","set":"…"}}
```

---

### `lock`

**Permanently renounce upgradability.** A one-way switch: after `lock`, the contract's code can *never* be
changed again — every future `upgrade` is refused. Storage, code, and cid are untouched; only the
`upgradable` flag flips to `false`. This is the on-chain primitive that lets a deployer *prove* immutability
to users (the same guarantee an immutable-from-birth `{"upgradable": false}` deploy gives, but reached after
a period of iteration). Idempotent — locking an already-locked contract is a no-op.

| field | req | meaning |
|---|---|---|
| `op` | yes | `"lock"` |
| `contract` | yes | target `cid` |
| `ns` | no | namespace |

**Rule:** only the current owner may lock — `sender` must equal `contracts[cid].deployer`. There is **no
unlock** — immutability is irreversible by design.

**Skips if:** no such contract; `sender` is not the owner.

```json
{"op":"lock","contract":"<cid hex>"}
```

---

### `transfer_contract`

Hand a contract's **ownership** — the deployer right (who may `upgrade` or `transfer_contract` it) — to another
address. Code, storage, and cid are unchanged; only `contracts[cid].deployer` is reassigned. Lets a contract
be handed to a new maintainer without redeploying.

| field | req | meaning |
|---|---|---|
| `op` | yes | `"transfer_contract"` |
| `contract` | yes | target `cid` |
| `to` | yes | new owner address (non-empty string) |
| `ns` | no | namespace |

**Rule:** only the current owner may transfer — `sender` must equal `contracts[cid].deployer`. After transfer,
the new owner alone can `upgrade`/`transfer_contract`; the old owner can no longer.

**Skips if:** no such contract; `sender` is not the current owner; `to` missing/empty.

```json
{"op":"transfer_contract","contract":"<cid hex>","to":"<new owner address>"}
```

### Asset ops

The fungible-asset ledger has its own blob ops — `asset_create`, `asset_transfer`, `asset_approve`,
`asset_transfer_from`, `asset_burn`, `asset_mint`, `asset_renounce`, `asset_set_uri` (`execnode/state.py`
`_apply_blob_inner`). Their fields, rules and the wallet's Assets tab are specified in [`assets.md`](assets.md).

---

## 4. Value / bridge ops

Deposits are **L1-side** (send an L1 tx to recipient `bridge` with an `amount`; the tail loop credits the
sender's exec bridge balance via `credit_deposit`). Exits are blobs that burn exec balance and record a
provable withdrawal leaf; after the carrying `state_root` **settles** on L1 you claim the L1 coins with a
Merkle proof.

### `bridge_withdraw`

| field | req | meaning |
|---|---|---|
| `op` | yes | `"bridge_withdraw"` |
| `amount` | yes | positive `int` raw units (bool rejected) |
| `ns` | no | namespace |

Burns `amount` from `bridge[sender]`, increments `wd_nonce`, records
`withdrawals[str(nonce)] = {"addr": sender, "amount": amount}`. Fetch the proof from
`/exec/withdrawal_proof?nonce=` and submit it to L1's `bridge_withdraw` recipient (via
`construct_bridge_withdraw_tx`) once settled. Once that L1 claim FINALIZES (nullifier burned),
every exec node GCs the record (`drop_claimed`) — exit records don't accumulate in `state_root`.

**Skips if:** `amount` not a positive int; bridge balance `< amount`.

```json
{"op":"bridge_withdraw","amount":100000}
```

### `collect_dividend`

Collect the sender's whole accrued presence-dividend (see [`presence-dividend.md`](presence-dividend.md)).

| field | req | meaning |
|---|---|---|
| `op` | yes | `"collect_dividend"` |
| `ns` | no | namespace |

Burns the entire `dividend[sender]` into `dividend_withdrawals[str(dw_nonce)] = {"addr", "amount"}`. Claim on
L1 with the proof from `/exec/dividend_proof?nonce=` after settlement (fee-exempt `dividend_withdraw` tx);
the record is GC'd once the finalized claim burns its nullifier (same pattern as `bridge_withdraw`).

**Skips if:** no accrued dividend for `sender` (`amount <= 0`).

```json
{"op":"collect_dividend"}
```

---

## 5. Flipside (example contract)

Flipside is **not a native module**: there is no game-specific op or API. It is an ordinary on-chain contract
(`execnode/games/flipside.py`, runtime `zkvm`) exercised entirely through the generic `call`/`view`/`upgrade` surface, and
it shows the **`VALUE`/`PAY` escrow pattern** (§3): stakes are real bridged NADO escrowed via `call`'s `value`, and the pot
is paid out via `PAY`. `gameId` is an integer chosen by the opener; the whole deal is a hash of it, visible to both players
before either stakes. The methods come from the shared sealed duel (`execnode/games/_sealed.py`):

| method | args | value | effect |
|---|---|---|---|
| `open` | `gameId, commit` | `= stake` | open a game and escrow the stake; `commit = H(TAG, gameId, x)`, `x = run + salt · 2^RUN_BITS` |
| `join` | `gameId, run` | `= stake` | the challenger's run, scored at once; the stake must equal the opener's; sets the reveal deadline |
| `reveal` | `gameId, x` | `0` | reverts unless it matches the seal; scores the opener's run and pays the pot to the better score (a tie returns both stakes) |
| `timeout` | `gameId` | `0` | 14400 blocks after the join without a reveal: the challenger takes the pot |
| `cancel` | `gameId` | `0` | the opener, before a join, twice: the first call closes the table to runs landing more than 60 blocks later, the second returns the stake after them |

Every method reverts on a bad precondition (wrong stake, a run the rules refuse, wrong seal, already settled), and a revert
refunds the call's `value`; together with the "payouts ≤ contract balance" rule (§3) no NADO is minted or lost.

The page (`flipside.nadochain.com`) derives game / lobby / scoreboard from the contract's storage maps via the generic
`GET /exec/contract` endpoint (§8).

```json
{"op":"call","contract":"<cid>","method":"open","args":[7,<commit int>],"value":100000}
{"op":"call","contract":"<cid>","method":"join","args":[7,<run int>],"value":100000}
{"op":"call","contract":"<cid>","method":"reveal","args":[7,<x int>]}
```

---

## 6. Cross-domain messaging

### `emit`

Commit a cross-domain message into the outbox (committed in `state_root`, provable via
`/exec/outbox_proof`). The outbox is keyed by a persisted monotonic `seq` (never reused); a message
is GC'd once its finalized `xmsg` delivery burns the `(from_ns, seq)` L1 nullifier.

| field | req | meaning |
|---|---|---|
| `op` | yes | `"emit"` |
| `to_ns` | yes | non-empty string: destination namespace |
| `data` | no | arbitrary payload |
| `ns` | no | source namespace |

Appends `{"seq": len(outbox), "from": sender, "to_ns": to_ns, "data": data}` (append-only; `seq == index`).
This blob only **commits** the message. Delivery is separate: a consumer verifies the outbox proof against
the emitter's **settled** L1 root, then submits an `xmsg` L1 tx (`construct_xmsg_tx`, recipient `xmsg`) that
L1 verifies and folds into the receiver ns's inbox (`apply_xmsg`). See
[`rollups-and-settlement.md`](rollups-and-settlement.md) §7.4.

**Skips if:** `to_ns` is not a non-empty string.

```json
{"op":"emit","to_ns":"myrollup","data":{"kind":"ping","n":1}}
```

---

## 7. Privacy ops

Shielded deposits are **L1-side** (recipient `shield`). The two shielded-transfer instructions are blobs;
they carry proofs/commitments and are verified by the pool. Full detail: [`privacy.md`](privacy.md).

### `field_transfer`

A private transfer or unshield in the **Stwo pool** (`execnode/shielded_stwo.py`): the bundle carries a `stwo_js`
join-split proof the wallet builds on-device (`static/stark/stwo_js.js`). The op keeps its pre-Stwo name. The
bundle rides as an **opaque JSON string** so its large ints survive JSON round-trips.

| field | req | meaning |
|---|---|---|
| `op` | yes | `"field_transfer"` |
| `bundle_json` | one of | the bundle as a JSON **string** (preferred; big ints preserved) |
| `bundle` | one of | the bundle as a JSON object |
| `proof_da` | no | DA commitment; the tail loop resolves the bundle from DA before applying (block stalls if unavailable) |
| `ns` | no | namespace |

Applied via `apply_field_transfer`. **Skips if:** `bundle_json` unparsable; bundle not a dict; the bundle carries no
`stwo_js` proof. The legacy field pool's `joinsplit`/`joinsplit2` and the wide pool's `joinsplit3` paths were deleted
in G9 slice 5 (both pools were empty).

### `shielded_transfer`

> **HISTORICAL (G9 slice 5c):** the legacy pool is deleted; this op is skipped at every height (`skip shielded_transfer: the legacy shielded pool is closed`) and moves nothing. Private transfers are `field_transfer` (the Stwo pool).

Phase-1 join-split / unshield against the shielded pool.

| field | req | meaning |
|---|---|---|
| `op` | yes | `"shielded_transfer"` |
| `public` | yes | public inputs dict (root, nullifiers, `out_commitments`, `public_value`, `fee`, optional `withdraw_addr`) |
| `proof` | yes | proof dict |
| `ns` | no | namespace |

Verified + applied by `apply_transfer` (double-spend + value conservation checked). If
`public.public_value < 0` the coins **leave** the pool (unshield): a provable exit
`unshield_withdrawals[nonce] = {"addr": withdraw_addr, "amount": -public_value}` is recorded for L1 to release
from `SHIELD_ESCROW` against the settled root (claim proof at `/exec/unshield_proof?nonce=`).

**Skips if:** `public`/`proof` not dicts; `public_value > 0`; a `stark` bundle in `proof` (refused on this op since
the privacy pause); verifier rejects; unshield missing `withdraw_addr`.

### `private_call`

Shielded contract notes. **Refused** on the current generation: the privacy pause (`PRIVACY_PAUSE_HEIGHT`, from
block 1) makes every `private_call` a no-op (`skip private_call: shielded contract notes are paused`).

---

## 8. Read-endpoints reference

All are `GET /exec/*` on the exec node. All namespaced endpoints accept `?ns=` (default `default`) and
`?provisional=1` (pre-finality, display-only). Proof endpoints return `state_root` alongside the proof and
must be read from the **finalized** state for a valid claim.

| path | purpose | key query params |
|---|---|---|
| `/exec/root` | node summary: `state_root`, `cursor`, contract count, L1 url | `ns`, `provisional` |
| `/exec/settlement` | per-ns `(cursor, state_root)`, settle flags/cadence, all served namespaces | `ns`, `provisional` |
| `/exec/contracts` | contract list (cid, deployer, methods, runtime, abi); storage omitted | `ns`, `deployer`, `prefix`, `limit` (default 100, max 500), `provisional` |
| `/exec/contract` | one contract in full incl. entire storage; 404 if unknown | `cid`, `ns`, `provisional` |
| `/exec/view` | read-only method call (storage never persisted); `result` null on missing/revert | `cid`, `method`, `args` (JSON list), `ns`, `provisional` |
| `/exec/outbox` | cross-domain outbox messages `{seq, from, to_ns, data}` | `ns`, `provisional` |
| `/exec/outbox_proof` | Merkle proof that outbox `seq` is in the ns `state_root` | `ns`, `seq` |
| `/exec/inbox` | messages delivered to this ns (from L1-verified `xmsg`) | `ns`, `provisional` |
| `/exec/bridge` | all exec bridge balances + recorded withdrawal records | — |
| `/exec/withdrawal_proof` | Merkle proof for a `bridge_withdraw` record vs current `state_root` | `nonce` |
| `/exec/dividend` | accrued presence-dividend (with `?address=` also pending withdrawals) | `address` |
| `/exec/dividend_proof` | Merkle proof for a collected dividend withdrawal | `nonce` |
| `/exec/unshields` | pending unshield exits for an L1 `?addr=` | `addr` |
| `/exec/unshield_proof` | Merkle proof for an unshield exit vs current `state_root` | `nonce` |
| `/exec/field_shielded` | Stwo pool status (root, note/nullifier counts, depth, `"pool": "stwo"`) | — |
| `/exec/field_leaves` | full Stwo-pool commitment list (build a Merkle path on-device) | — |
| `/exec/examples` | starter contract library (`contract_lib.LIBRARY`) | — |
| `/exec/runtimes` | available runtimes + default | — |

(There is also a `/da/*` data-availability API — publish/fetch erasure-coded proof objects by commitment.)

---

## 9. Contract lifecycle

1. **deploy** — pick a runtime, submit `{op:"deploy", code, …}`. The cid is
   `blake2b_hash(["deploy", sender, code, nonce])[:32]`, deterministic and knowable before the blob lands
   (nonce defaults to the L1 txid). A `constructor`, if present, runs at deploy; a reverting constructor
   yields empty storage. Pass `{"upgradable": false}` to deploy **immutable from birth** (see §9.1).
2. **call** — `{op:"call", contract, method, args}` mutates storage on success, no-ops on revert. Use
   `/exec/view` for read-only calls.
3. **upgrade** — `{op:"upgrade", contract, code}` replaces code but keeps the cid and storage. Owner-only
   (`sender == deployer`) **and refused once the contract is locked** (see §9.1).
4. **lock** — `{op:"lock", contract}` permanently renounces upgradability (one-way; no unlock). Owner-only.
5. **transfer_contract** — `{op:"transfer_contract", contract, to}` hands ownership (the upgrade/lock/transfer
   right) to `to`. Owner-only; code, storage, and cid are unchanged.

Because every write is a blob ordered by L1, contract state is a pure function of the finalized blob stream —
identical on every exec node and committed in `state_root`.

### 9.1 Contract upgradability — the mainnet trust model

NADO contracts are **mutable by their owner by default, and immutable once locked.** This is a deliberate
middle path between "always mutable" (convenient, but users must trust the owner forever) and "always
immutable" (trustless, but unshippable — you can never fix a bug). Every contract carries one boolean,
`upgradable`, and the lifecycle around it is:

| State | How you get there | `upgrade` allowed? | Reversible? |
|---|---|---|---|
| **Upgradable** (default) | `deploy` with no flag, or `{"upgradable": true}` | ✅ owner only | — |
| **Immutable from birth** | `deploy` with `{"upgradable": false}` | ❌ never | ❌ one-way |
| **Locked after iteration** | any upgradable contract → `lock` | ❌ never | ❌ one-way |

The design intent for **mainnet**:

- **Ship, iterate, then commit.** Deploy upgradable, fix bugs and tune parameters through `upgrade` (the cid
  and all user state are preserved across every upgrade), and when the contract is battle-tested, `lock` it.
  From that block on, users have a cryptographic guarantee — anchored in `state_root` — that the code can
  never change, exactly as if it had been immutable from day one.
- **Or commit up front.** A contract that must be trustless from its first transaction (a token, a vault, a
  game bank) deploys with `{"upgradable": false}` and skips the mutable phase entirely.
- **Immutability is one-way.** There is no `unlock` op and no governance override. Once `upgradable` is
  `false` it stays `false` for the life of the chain — that irreversibility is the whole point.
- **Ownership is separable from mutability.** `transfer_contract` hands the owner right to a new maintainer
  without touching the lock state. A locked contract stays locked no matter who owns it; transferring an
  upgradable contract hands the new owner the ability to `upgrade` *and* to `lock`.

**Reading the flag.** `/exec/contract?cid=…&ns=…` returns `"upgradable": <bool>` alongside the contract's
code/runtime/deployer, so a wallet or explorer can show users whether a contract can still change under them.
The `deploy`/`lock` log lines also mark a locked contract (`… (zkvm, LOCKED) …`).

**Enforcement** is in `ExecState._apply_blob_inner` (`state.py`): `deploy` records `upgradable`
(`payload.get("upgradable", True) is not False`); `lock` flips it to `false` for the owner; `upgrade` refuses
with `skip: contract … is locked (immutable)` when the flag is `false`. Because all three are ordinary
L1-ordered blobs, the lock state is consensus state — every exec node agrees on it and it is committed in
`state_root`.
