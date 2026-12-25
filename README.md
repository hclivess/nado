<p align="center">
  <a href="https://nadochain.com"><img src="graphics/bauhaus.png" alt="NADO" width="520" /></a>
</p>

<p align="center">
    <a href="https://discord.gg/6aEBWTvcTV"><img src="graphics/discord.png" alt="Discord" height="40" /></a>
    &emsp;
    <a href="https://twitter.com/nadochain"><img src="graphics/twitter.png" alt="Twitter/X" height="40" /></a>
</p>

# NADO

**A phone-validated, fair-launch, post-quantum, lightweight blockchain.**

A registered phone, PC or hardware wallet can win block rewards and collects a share of a presence dividend. The device
does no mining computation: its secure chip proves that it is a genuine device, and the chain draws the winners.

One browser page is the wallet, the block explorer and the alias manager. Every node serves it, and
<https://get.nadochain.com> is the public one: open it on any device and you can use the whole chain, with no install,
no sync and no account. Block production is a **deterministic weighted draw** instead of a hash race, so a phone wins
blocks on equal terms with a datacenter. There is **no premine**: every coin was minted as a block reward. Every
signature is **post-quantum**.

> **Status: live betanet.** Balances are real and carry forward: when a consensus change needs a fresh genesis (a
> *reroll*), every balance, bond, contract and asset moves to the new chain ([doc/reroll.md](doc/reroll.md)). Economic
> parameters may still change. The current network's name is the `chain_id` field of any node's `/status`. Read
> [Security](#security) for what protects the chain and what is still open.

**Contents:** [Features](#key-features) · [How blocks are won](#how-blocks-are-won) · [Economics](#economics) ·
[Run a node](#quickstart--run-a-node) · [Device identities (PoSEA)](#proof-of-secure-element-attestation-posea) ·
[Take part from a phone](#take-part-from-a-phone) · [Clients](#clients) · [Security](#security) ·
[Cryptography](#cryptography--determinism) · [Storage](#storage) · [Learn more](#learn-more) ·
[For developers](#for-developers)

---

## Key features

- **One page, any device.** Wallet, explorer, aliases, multisig, staking, governance, assets and contracts, in 17
  languages. Sharing NADO is sending a link.
- **Everyone present earns.** Most of each free-lane block goes to a **presence dividend** shared by every present participant,
  weighted by how steadily they show up. It accrues off-chain and is swept into your balance
  ([doc/presence-dividend.md](doc/presence-dividend.md)).
- **One device, one identity.** Collecting for free takes a genuine device whose secure chip vouches for it, checked by every
  node against vendor roots pinned in the protocol ([PoSEA](#proof-of-secure-element-attestation-posea)).
- **Two lanes.** 30 % of blocks are free to win with no coins; 70 % are won with refundable stake.
- **Post-quantum, in the scheme you choose.** ML-DSA-44/65/87 or SLH-DSA-128s/128f, for every transaction type.
- **A provable execution layer.** Contracts run on a zkVM with a 256-bit word. It carries skill games, a DEX with
  cross-chain swaps, NFTs, assets, lending, launchpad sales, a shielded pool and encrypted messaging.
- **A treasury nobody holds a key to.** 10 % of each block goes to a keyless account that only a two-thirds vote of bonded
  stake can spend, and that burns what sits idle ([doc/treasury.md](doc/treasury.md)).
- **Lightweight.** One LMDB store, compressed block bodies, optional pruning, and hashing over canonical JSON, so a
  browser reproduces every address and transaction id byte for byte.

---

## How blocks are won

> **Just want to start?** [How to become a NADO validator](doc/become-a-validator.md) is the practical version.

Time is divided into **epochs** of `EPOCH_LENGTH = 60` slots, each keyed by a randomness **beacon**. Each slot has
exactly one winner, found by one computation that any node or browser can repeat:

```
draw   = int( blake2b([beacon, slot]) ) % total_weight
winner = the address whose cumulative-weight band contains `draw`
```

There is nothing to grind, so faster hardware gains nothing. The winner is an **address**, credited whether or not it is
online: **every node assembles every block** from the same parent and the same transactions, and no proposer can censor
or be waited for ([doc/leaderless-assembly.md](doc/leaderless-assembly.md)).

A beacon-keyed permutation splits each epoch's slots into two lanes. The split is over slots, not identities, so the free
lane holds the same share of blocks however many identities register. An empty open slot falls back to the bonded lane,
never the reverse.

### The OPEN lane (free)

`K_OPEN = 18` of 60 slots (30 %), for any registered, present identity, with zero coins.

- **Register** with a statement from your device's secure hardware. It is a fee-exempt transaction that every node
  verifies in full.
- **Registration is a lease.** You are eligible while it runs, screen on or off: 36 hours for an Android phone, 7 days for
  every other device. Renewing it is the only presence signal. The [renewal apps](#clients) and nodes renew by
  themselves ([doc/renewal.md](doc/renewal.md)).
- **Weight comes from continuity**, never from coins: a flat floor of 2, plus up to 8 more as your streak grows to 30
  days. A lapse halves the streak. Use one address; a second one needs a second real device.

### The BONDED lane (optional stake)

The other 42 slots, won in proportion to stake, from 10 NADO (`B_MIN`).

- **Weight is stake, one for one.** No cap, no curve and no device. Splitting a stake across addresses changes nothing.
- **Nothing to run.** The beacon draws you and any node builds your block. New stake ramps to full weight over
  `BOND_RAMP_EPOCHS = 30` epochs.
- **Unbonding takes about a day** (`BOND_UNLOCK_DELAY = 14400` blocks). The stake stops earning when you ask, stays
  slashable until it is released, and you can cancel the request at any time before `withdraw`.
- **Bonded stake secures the chain.** It votes finality checkpoints, settles the execution layer and governs the treasury.
  Signing two blocks for one slot, or two conflicting votes for one epoch, burns stake.

---

## Economics

`protocol.py` is the source of truth. Amounts are integers in raw units: **1 NADO = 10,000,000,000 raw**. Full reference:
[doc/tokenomics.md](doc/tokenomics.md).

| | |
|---|---|
| Premine | none; genesis mints zero coins |
| Block reward | `0.1 NADO × m(r)`, where `r` is the bonded share of supply and `m(r) = 0.15 + 0.85·e^(−4r)`, a fixed integer table ([doc/bond-elastic-emission.md](doc/bond-elastic-emission.md)) |
| Floor | `m` never drops below about 0.166, so blocks are always rewarded; there is no hard cap |
| Open-lane block | 20 % winner, 70 % presence dividend, 10 % treasury |
| Bonded-lane block | 50 % winner, 40 % presence dividend, 10 % treasury |
| Fees | destroyed. The floor is 1,000 raw, scaled by signature size; `register`, `unbond` and `withdraw` are free |
| Treasury | spent only by a 2/3 vote of bonded stake, at most 25 % of the balance per proposal; 1 % of the idle balance burns every 14,400 blocks |

The more of the supply is bonded, the less is minted, and fees are destroyed, so real use pulls supply down. Stake cannot
be earned for free: the only way from no coins to a bond is the block rewards and dividend a free-lane participant earns.

---

## Quickstart — run a node

NADO runs on Linux with systemd and Python 3.10+. **This line is the only supported way to install, upgrade or repair a
node:**

```bash
curl -sSfL https://raw.githubusercontent.com/hclivess/nado/main/scripts/install.sh | sudo bash -s -- --service --user nado --pq-native
```

It clones the repository, builds the virtual environment, installs a systemd service that starts on boot, and runs the
node as its own unprivileged account from `/srv/nado-home/nado`. It is safe to re-run: your keys (`private/`) and chain
data are never touched, and an older install is converted in place. A node set up any other way falls off the update path.

`--pq-native` builds the native signature verifier, installing Rust if needed. Keep it: without it a node verifies about
55 times slower and falls behind under load. To confirm, `/status` shows `"pq_degraded": null`.

| Flag | Effect |
|---|---|
| `--user <name>` | run as a dedicated account (recommended) |
| `--no-exec` | leave out the execution node on port 9273. Without it the node earns its presence dividend but does not collect it |
| `--auto-bond <pct>` | share of block rewards to bond automatically |
| `--home <dir>` | keep chain data in `<dir>/nado` |
| `--dir <path>` | where an existing node lives, if not in a standard place |

Open <http://127.0.0.1:9173> for the interface, and forward **port 9173** so others can reach you.

```bash
systemctl status nado        # health
journalctl -u nado -f        # live logs
systemctl stop nado          # clean shutdown; never kill -9, which can corrupt the database
```

To resync from scratch, stop the service and run `nado_venv/bin/python purge.py` from the checkout. It clears chain data
and keeps keys and peers.

### What a node does by itself

- **Updates.** It checks the official `main` every 15 minutes and whenever a peer runs a newer commit, fast-forwards,
  rebuilds what changed and restarts. `/status` shows `running_commit` and `update_capable`. A reroll is part of the same
  path ([doc/updates-and-rerolls.md](doc/updates-and-rerolls.md)).
- **Recovers from forks.** It measures the highest block it shares with the majority of peers and acts on that alone:

  | shared ancestor | state | action |
  |---|---|---|
  | our own tip | `BEHIND` | sync forward |
  | at or above `hard_finality` | `REORG` | roll back to it, then sync |
  | below `hard_finality` | `DEAD_FORK` | clear chain data and resync, after repeated confirmation |
  | no majority answers | `UNKNOWN` | change nothing |

- **Produces blocks.** With a vendor-certified TPM it enrols its own chip and keeps its open-lane lease. Without one, bind it to a
  device from the wallet's Overview page (*Attest a node you run*).
- **Compounds and collects.** By default it bonds 99 % of its block rewards, at most once an epoch (`auto_bond_percent` in
  `private/config.json`; `0` keeps everything spendable), and it collects its presence dividend.

### Windows and macOS

Not node platforms; use a Linux VM or WSL2. To take part from them, use the browser wallet, with the NADO app on Windows or a
hardware wallet on a Mac.

### Local testnet

```bash
python3 scripts/testnet/run_testnet.py 4 240     # nodes, seconds
```

This runs a throwaway mesh on loopback addresses ([doc/testnet.md](doc/testnet.md)). Never set `NADO_TESTNET` on a real
node.

---

## Proof of Secure Element Attestation (PoSEA)

Any earning rule written *per identity* (a waiting time, a per-address cap, a work proof) costs a farm exactly what it
costs an honest participant, so it only works if identities are scarce. NADO makes an identity a **physical secure chip**:
one device, one identity. Before this rule about a thousand farmed identities took roughly 40 % of all emission.

The device signs one challenge chosen by the chain, inside its secure hardware. Every node checks the result offline
against vendor roots pinned in `protocol.py`; no node ever contacts a vendor, and roots change only by a protocol commit.
It proves a genuine device. It is not a login, and it never touches your wallet key.

| Device | How | Lease |
|---|---|---|
| Android phone (Android 13+, locked bootloader) | the NADO app and the phone's secure element | 36 hours |
| Windows or Linux PC, or a node, with a physical TPM 2.0 | the NADO app or the node enrols the chip | 7 days, bound for life |
| Ledger | the factory device key, over WebHID in Chrome, Edge or Brave | 7 days, bound for life |
| Trezor Safe 3 / 5 / 7 | the secure element's certificate, over WebUSB | 7 days, bound for life |

- **Bound for life** means the device vouches once and renewals need only a signature. A phone's key rotates, so it
  attests again at each renewal.
- **Without a device of your own** (iPhone, iPad, a Mac without a hardware wallet): *Attest from another device* on the
  Wallet page lets an accepted device vouch for your wallet. Your coins never leave it, and that device can then back no
  second identity.
- **Refused:** virtual TPMs, emulators, rooted phones, FIDO2 security keys and Apple passkeys, because nothing in them
  identifies a single unit. Windows Hello identities made earlier keep renewing; new Windows PCs use the NADO app.
- **Holding, sending and staking need no device.** Attestation is for free-lane rewards and the presence dividend.

Design, verifier and every rule: [doc/device-attestation.md](doc/device-attestation.md). TPM enrolment without a
certificate authority: [doc/tpm-attestation-without-a-ca.md](doc/tpm-attestation-without-a-ca.md), published as *Proof of
Secure Element Attestation Without a Certificate Authority*,
[doi:10.5281/zenodo.22749219](https://doi.org/10.5281/zenodo.22749219), with a reference implementation at
[github.com/hclivess/posea](https://github.com/hclivess/posea).

---

## Take part from a phone

A registered phone can win block rewards and collects a share of the presence dividend. It computes nothing to earn them:
the app renews the phone's proof that it is a genuine device, and every node makes the draw itself.

1. Open <https://get.nadochain.com> (or `http://<node-ip>:9173` for a node you run) and create a wallet.
2. Install the NADO app when the wallet offers it, and tap **Allow** once.
3. The app renews your lease from then on, and you keep winning blocks with the phone locked.

The wallet's cryptography is vendored and tested against the node at each start. It keeps its key in the browser's local
storage, so treat it as a hot wallet and back it up. For larger amounts, use a multisig account or the **safety hold**,
which delays payments so that you can cancel one you did not make ([doc/key-rotation.md](doc/key-rotation.md)).

## Clients

- **Browser wallet and explorer** — `static/interface.html`, served by every node at `/`.
- **NADO app** — tray app for Windows and Linux, headless mode for servers, and an Android app. It proves a device and
  renews the lease with a key that can do nothing else ([doc/apps.md](doc/apps.md)).
- **Command line** — `scripts/nado_cli.py`: payments, staking, aliases, multisig, treasury votes, dividends
  ([doc/cli.md](doc/cli.md)).
- **HTTP API** — JSON on every node ([doc/api.md](doc/api.md)); [DEX API and SDK](doc/dex-api.md); [MCP
  server](doc/mcp.md); [exchange guide](doc/exchange-integration.md).

---

## Security

### Can a relay steal your keys?

No. The wallet signs in the browser and a relay receives only signed bytes. **The way to lose a key is to load the wallet
page itself from an untrusted site**, so use `get.nadochain.com` or your own node, and bookmark it.

A hostile relay can answer wrongly: a false balance, a stale tip, a wrong alias. So the wallet uses another relay only if
it has the same finalized block as the one it was loaded from, checks alias answers against that one, and shows the exact
address before you sign ([doc/relays.md](doc/relays.md)).

### What protects the chain

- **Objective fork choice.** The heaviest chain wins by cumulative stake weight, computed from committed state and bound
  into the block hash. A crowd of peers without stake adds nothing.
- **Two finality floors** ([doc/finality.md](doc/finality.md)). A block 45 deep is final in ordinary operation. A checkpoint
  attested by more than two thirds of active bonded stake can never be rolled back. A validator that goes dark leaves the
  quorum after 30 epochs (about 3.4 hours), so finality keeps moving, yet the two halves of a shorter network split
  do not finalize against each other.
- **Slashing.** Anyone can submit a proof of double signing, for blocks or finality votes.
- **State in every block hash.** Each block commits to the state root, so two nodes that agree on a block agree on every
  balance.
- **Bounded abuse.** Free transactions are limited per identity, lapsed empty accounts are swept, and peer tables cap each
  network range.

### What is still open

- **Eclipse resistance** covers address ranges (/16), not yet whole providers, and there are no pinned anchor peers.
- **Snapshot bootstrap** trusts a large majority of the peers it asks, not a signed checkpoint.
- **The randomness beacon** accepts secrets voluntarily, so the last participants to reveal can choose between a few
  outcomes by withholding. One honest late reveal removes that.
- **Execution-layer settlement** rests on two thirds of bonded stake, the same assumption as finality. Settling on a
  validity proof is built and runs in shadow.

Audits and reviews are indexed in [doc/README.md](doc/README.md). To report a vulnerability, see
[SECURITY.md](SECURITY.md).

---

## Cryptography & determinism

- **Signatures** — ML-DSA-44/65/87 (FIPS 204) and SLH-DSA-SHA2-128s/128f (FIPS 205). New wallets use SLH-DSA-128f, which is
  hash-based and survives a break of lattice cryptography. Keys are 32-byte seeds
  ([doc/signature-schemes.md](doc/signature-schemes.md)).
- **Addresses** — 50 hex characters: a BLAKE2b hash of the whole public key plus a checksum
  ([doc/address-format.md](doc/address-format.md)). An [alias](doc/aliases.md) is a name that stands for one.
- **Account security** — change keys, add a recovery key or require several, with the address unchanged
  ([doc/key-rotation.md](doc/key-rotation.md)). M-of-N multisig addresses need no setup transaction.
- **Hashing** — BLAKE2b over compact, sorted-key, float-free JSON. Every transaction binds the chain id, so none replays on
  another network ([doc/determinism-and-chain-id.md](doc/determinism-and-chain-id.md)).

### Zero-knowledge proof stack

Everything is hash-based and post-quantum, with no trusted setup.

- **Prover** — [Stwo](https://github.com/starkware-libs/stwo), StarkWare's Circle STARK, in Rust with no fallback
  ([doc/rust-only-proving.md](doc/rust-only-proving.md)).
- **Contract VM** — `execnode/zkvm2.py`: 256-bit wrapping word, BLAKE2s, an ordered input/output log. Contracts are written
  in zkasm ([doc/exec-instructions.md](doc/exec-instructions.md)).
- **Shielded pool** — join-split proofs built in the browser and verified natively by every node
  ([doc/privacy.md](doc/privacy.md)).
- **Settlement** — a quorum of bonded stake settles the execution root each epoch. Stwo settlement proofs run in shadow
  until their activation height is set ([doc/stwo-migration.md](doc/stwo-migration.md)).

## Storage

State is one memory-mapped LMDB store (`ops/kv_ops.py`). A block's changes commit in a single write transaction, so a
crash leaves it fully applied or not at all. Block bodies are zstd records in append-only segment files
([doc/storage.md](doc/storage.md)).

A node keeps every block by default. Set `archive = false` in `private/config.json` (or `NADO_ARCHIVE=0`) to drop bodies
older than 100,800 blocks, about a week; it stays a full validator ([doc/rolling-mode-and-da.md](doc/rolling-mode-and-da.md)).

A node's key is `private/keys.dat` in its data directory: `/srv/nado-home/nado/private/` for the install above, otherwise
`~/nado/private/`. Back it up.

---

## Learn more

- **[Documentation index](doc/README.md)** — every document, with what it covers.
- **[Whitepaper](doc/whitepaper.md)** — the mechanism and the full constants table.
- **[Roadmap](ROADMAP.md)** and **[open issues](https://github.com/hclivess/nado/issues)** — what comes next.
- **[Release notes](RELEASE_NOTES.md)** — per network. Between them the chain updates continuously from `main`; the
  commit log and the closed issues say what changed.
- **[Previous-network snapshot](doc/previous-network-snapshot.md)** — the final balances of the 2022 network (1,583 holders).
- **[nadochain.com](https://nadochain.com)** — the project site, with [block production explained
  live](https://nadochain.com/production).

`protocol.py` and `ops/` are the source of truth: where a document disagrees, the code wins.

## History

NADO was started by **hclivess** (<https://github.com/hclivess>); the repository,
[github.com/hclivess/nado](https://github.com/hclivess/nado), begins on **2022-07-31** — the date of its first commit.
Today's network is a relaunch of that project, restarted from a fresh genesis at each reroll with balances carried
forward; [doc/reroll.md](doc/reroll.md) records how. NANO, IDENA, NYZO and Vertcoin inspired it.

Related: [.NET SDK](https://github.com/blocksentinel/nado-dotnet-sdk) ·
[media kit](https://github.com/hclivess/nado-media-kit) · [web repository](https://github.com/hclivess/nado-web)

---

## For developers

| Path | What it is |
|---|---|
| `protocol.py` | consensus constants, the rule heights and their ledger |
| `nado.py`, `memserver.py` | the HTTP surface, and the state its loops share |
| `loops/` | the threads: `core_loop.py` (mode, sync, fork choice) with `block_pipeline.py`, `chain_recovery.py` and the `*_duties.py` files; consensus, peer and message loops; `pass_loop.py`, the run loop all four share |
| `ops/` | consensus operations: transactions, accounts, blocks, storage, attestation |
| `execnode/` | the execution layer: VM, contracts, games, settlement |
| `native/` | Rust: signature and attestation verifiers, provers |
| `static/`, `apps/`, `forum/` | the wallet and dApps, the NADO app, the forum |
| `tests/`, `scripts/testnet/` | tests, each named after the property it pins; the loopback network |

A block goes through `construct_block` → `rebuild_block` → `verify_block` → `incorporate_block`. Nodes keep one mempool each
and converge by exchanging transaction ids and fetching only what they lack.

Two rules decide most questions here: consensus code is a **pure function of agreed data** (no clocks, network reads,
floats or dict order), and every change ships **with its test**. Start with [CONTRIBUTING.md](CONTRIBUTING.md), and with
[CLAUDE.md](CLAUDE.md) for the working rules and the incidents behind them.

```bash
scripts/run_tests.sh --fast      # each test in its own HOME
```

## License

Copyright (C) 2022-2026 Jan Kučera (hclivess).

NADO is free software licensed under the **GNU Affero General Public License v3.0**
(see [`LICENSE`](LICENSE)). The AGPL's network clause (§13) means that anyone who
runs a modified version of NADO as a network service must make their modified source
available to its users — you may fork and build on it, but derivative networks must
stay open. This replaces the project's earlier MIT license going forward; copies
already distributed under MIT remain under their MIT grant.
