# NADO execution node (Phase 1 — sovereign, "beside the node")

This is the **separate execution layer** for NADO smart contracts. It does **not** run inside L1 and is
**not** part of consensus. L1 does the two things a base layer is uniquely good at — **ordering** and
**data availability** — by carrying opaque `blob` transactions; this process replays those blobs through
the deterministic **zkVM** and keeps the resulting contract state. A bug in this VM can never fork the
chain. Phones mine L1 and never run any of this. See `doc/execution-layer.md` for the full design and
`doc/zk-execution-proofs.md` for the provable-execution stack (issue #85).

> **As of betanet-5 (v1.0.0-alpha.9), the zkVM is the ONLY runtime.** The old string/BLAKE2b stack VM was
> deleted — no legacy, no history replay. Contract *execution is provable*: since generation 29 the VM is
> `execnode/zkvm2.py` (256-bit word, BLAKE2s), and a span of calls can settle on one Stwo proof
> (`execnode/settle_b2.py`, `native/stwo_settle`) once `STWO_SETTLE_HEIGHT` is set; until then the bonded quorum
> settles. `doc/zk-execution-proofs.md` is the Goldilocks-era design; doc/stwo-migration.md is the current one.

```
   ┌────────────────────┐    reads finalized blocks    ┌────────────────────────────┐
   │  NADO L1 node      │  ── (blob txs) over HTTP ──▶  │  execution node (this)     │
   │  orders + stores   │                               │  VM + contract state +     │
   │  opaque blobs      │                               │  read-only query API       │
   └────────────────────┘                               └────────────────────────────┘
```

## Pieces

| file | role |
|------|------|
| `zkvm2.py` | the PROVABLE register VM: a 256-bit word wrapping mod 2^256, a BLAKE2s HASH, an ordered I/O log (doc/stwo/g3-vm-word.md). Replaced the Goldilocks-word `zkvm.py` at generation 29; that file was deleted in G9 |
| `zkvmasm.py` | **zkasm** — the zkVM assembly language + assembler (labels, `slot`/`hash`/`rem`/`gte`/`arg` macros) contracts are written in |
| `zkvm_examples.py` | starter library (counter / tip-jar / commit-box) served at `/exec/examples` |
| `settle_b2.py` | the Stwo settlement statement of a span (stateless replay against BLAKE2s openings; the VM run is proved by `native/stwo_settle`), dormant behind `STWO_SETTLE_HEIGHT`. The Goldilocks execution AIR (`stark/vm_circuit.py`) and `settlement_proofs.py` were deleted in G9 |
| `exec_root_b2.py`, `csmt.py` | the exec state root: BLAKE2s over a compressed sparse Merkle tree |
| `shielded_stwo.py` | the Stwo shielded pool (BLAKE2s notes, depth-48 tree; proofs verified by `native/stwo_js`) |
| `runtimes.py` | runtime registry — ships one engine, `"zkvm"`; addresses enter as their 256-bit BLAKE2s digests |
| `state.py` | contract store; applies blob `deploy`/`call` payloads; canonical `state_root`; `decode_view` |
| `execnode.py` | tails an L1 node, extracts `blob` txs from **finalized** blocks, applies them, serves queries |
| `submit_blob.py` | CLI to build + submit a `blob` (deploy/call) to L1 |
| `games/` | the ported on-chain games (flipside, wheelwright, sixfold, tictactoe, …) + `deploy.py` |

## Contract model

A contract is `{ "<method>": [[op, d, s, imm], …], … }` — zkVM bytecode (8 registers r0..r7 of 256-bit words, flat
`slots` storage, a BLAKE2s HASH, BLOCKHASH/BEACON chain randomness). Method `constructor` (optional) runs once
at deploy with `caller = deployer`. Storage is `{"slots": {slot: value}}`; addresses enter as 256-bit digests
(resolved back via the exec node's registry). A contract can carry an `abi._view` schema so the exec node
presents its flat slots as the named maps a frontend expects (`decode_view`) — so a ported game changes only
its cid. State is canonical (integers only), so every honest node computes the same `state_root`.

**Args are variadic (up to 1024).** The first 8 call args preload r0..r7; the `ARG rd rs` opcode loads
`args[rs]` by dynamic index, proven by a dedicated LogUp lookup into the public args table — so merkle proofs
and batch inputs are first-class call arguments, no bitmask packing. Gas/trace ceiling is the full proof
capacity (`GAS_LIMIT = 131070` steps, one 2^17-row trace). Design rule: the VM carries as few limits as
possible — the *proof* is the gate, not re-execution — every remaining bound is soundness-mandated (DIVMOD/LT
windows) or proof capacity, never taste (`tests/test_zkvm_args.py` covers the soundness negatives).

A blob payload is JSON:
- deploy: `{"op":"deploy","runtime":"zkvm","code":{…}|"codez":…,"abi":{…},"nonce":"…"}` → cid = `blake2b(["deploy",deployer,code,nonce])[:32]`
- call: `{"op":"call","contract":"<cid>","method":"<m>","args":[…],"value":<raw>}`
- proven: `/exec/verify_call` verifies a proven call (the prover runs where the caller is; the node's `/exec/prove_call` was removed with the delegated provers, security review 2026-09-23 Z7).

## Run it

```bash
# 1) run an execution node against an L1 node
NADO_L1_URL=http://127.0.0.1:9173 NADO_EXEC_STATE=./exec_state.json python execnode/execnode.py

# 2) deploy a ported game (HOME points at your wallet's data dir with keys.dat); prints its cid
HOME=/root/nado python -m execnode.games.deploy flipside
HOME=/root/nado python -m execnode.games.deploy sixfold --upgrade <cid>     # replace a contract's code in place

# 3) call a method (stake escrowed as VALUE)
HOME=/root/nado python execnode/submit_blob.py call <cid> open '[12345]'

# 4) query the execution node (read-only) — /exec/contract returns the decode_view'd named maps
curl localhost:9273/exec/root
curl 'localhost:9273/exec/contract?cid=<cid>'
```

## Phase 2 — settlement + bridge (built)

The execution layer is no longer only sovereign: L1 now **settles** its state root and a **bridge** moves
coins across, trust-minimized by the bonded stake.

- **Settlement.** A bonded validator running an exec node posts a `settle` attestation of its
  `(cursor, state_root)` (enable with `NADO_EXEC_SETTLE=1`; needs its `keys.dat` via `HOME`). When bonded
  shares attesting the same root exceed 2/3, L1 records it as the **canonical settled root** (`/get_settled`).
  `settlement_ops.settlement_justified()` is the pluggable verifier seam, and **Phase-2b is now built**:
  `settlement_proofs.settlement_verifier()` installs a STARK validity-proof check there — an epoch of zkVM
  calls proves `pre_root → post_root` in one proof, so L1 can justify a root by math, not just by quorum.
- **Bridge.** `bridge` (deposit) locks L1 coins in escrow; this node credits the depositor exec-side
  (`/exec/bridge`). A `bridge_withdraw` blob op burns the exec-side balance and records a withdrawal;
  `/exec/withdrawal_proof?nonce=N` returns its **Merkle proof against the settled root**, which the user
  submits to L1's `bridge_withdraw` — L1 verifies that ONE proof, checks the nullifier, and releases escrow.

The exec `state_root` is now a **Merkle root** over all state, so any leaf (a withdrawal) is provable to L1.

## Status

> The paragraph below is the Goldilocks-era status (proofs, recursion and the alghash sponge it names were deleted in
> G9). Today: contracts run on `zkvm2.py`; settlement is the bonded quorum until `STWO_SETTLE_HEIGHT`, after which a
> span may settle on a Stwo proof (`settle_b2.py`, `native/stwo_settle`); the Stwo tests are `tests/test_a_stwo_*`.

Built + tested: `tests/test_blob.py` (DA channel + per-block cap), `tests/test_zkvm*.py` (VM, execution AIR,
epoch aggregation, runtime + 3-way differential), `tests/test_stark_aux.py` (LogUp), `tests/test_settlement.py`
(bonded-quorum; the Goldilocks epoch validity proof and its tests were retired in G9 — the Stwo settlement is
`execnode/settle_b2.py`), `tests/test_bridge.py` (Merkle +
full deposit→withdraw→settle→release round-trip), `tests/test_zkvm_args.py` (the `ARG` indexed-args bus +
`DIVMODW`, with soundness negatives). **Provable execution is live** (per-call + epoch proofs,
`/exec/prove_call`, the settlement seam). Epochs larger than one trace **segment and chain their state
roots** (`prove_settlement`/`verify_settlement`), so proof coverage is unbounded-epoch-safe. **Still open:**
**recursion** — folding the per-segment proofs into one O(1)-verify proof (needs an in-VM STARK verifier over
a wide-sponge alghash), the DA availability/pruning window, and full-state (non-zkVM op families)
settlement. **Games: all 15 ported + live on betanet-5** (coinflip/roulette/slots +
tictactoe/connect4/reversi/chess + sixfold + minelayer + twentyfold + crossweave + eightbox + trailpaws + bet + battleship + pets, in `execnode/games/`, all
E2E-tested in `tests/test_games_e2e.py`). See `doc/zk-execution-proofs.md`.

**Contract upgradability (mainnet trust model).** Contracts are mutable by their owner by default and
immutable once locked. `deploy` records an `upgradable` flag (default `true`; pass `{"upgradable": false}` to
be immutable from birth); `upgrade` replaces code while preserving cid + storage, but is refused once locked;
`lock` permanently renounces upgradability (one-way, no unlock); `transfer_contract` hands the owner right on.
The flag is consensus state (committed in `state_root`) and surfaced by `/exec/contract`. Full reference:
`doc/exec-instructions.md` §9.1.
