# How to become a NADO validator

There is no application, no whitelist and no hardware tier. **Every node builds every block**, and each block slot is won
by an address, drawn by weight. The only question is which lane your address is drawn in, and one of them costs nothing.

All figures are constants in `protocol.py`; if this page and the code disagree, the code is right.

| | Open lane | Bonded lane |
|---|---|---|
| **Cost to enter** | free, no coins | 10 NADO per share (`B_MIN`) |
| **Share of block slots** | 30 % | 70 % |
| **What decides your weight** | steady presence | stake, one for one, no cap |
| **Device** | one real device ([PoSEA](device-attestation.md)) | none |
| **Risk** | none | stake can be slashed; about a day to unbond |
| **How to start** | open the wallet, press *Start collecting* | bond coins you have |

Start in the open lane: it needs no coins, and it earns the coins you may bond later. Doing both is allowed. Bonding does
not remove you from the open lane.

---

## The open lane

### Get in

- **Phone or browser.** Open <https://get.nadochain.com>, create a wallet, press **Start collecting** and follow the offer that
  fits your device: the NADO app on Android, Windows and Linux, or a Ledger or Trezor.
- **A node.** One line, the only supported install:

  ```bash
  curl -sSfL https://raw.githubusercontent.com/hclivess/nado/main/scripts/install.sh | sudo bash -s -- --service --user nado --pq-native
  ```

  On a machine with a vendor-certified TPM the node enrols its own chip, then registers and renews by itself. Without one,
  use *Attest a node you run* on the wallet's Wallet page, or run the node for the bonded lane.

One device backs one identity. A second address from the same device is refused while its binding is live.

### Stay in

Registration is a **lease**. You are eligible while it runs, whether or not anything is switched on.

| Device | Lease (`LEASE_EPOCHS_BY_CLASS`) | Renewal |
|---|---|---|
| Android phone | 360 epochs, 36 hours | the NADO app attests again by itself |
| PC with a TPM, Ledger, Trezor, node | 1,680 epochs, 7 days | a signature; the NADO app or the node does it by itself |

Times assume 6-second blocks and run a little longer at the live pace. The wallet renews at 80 % of the lease while it is
open; the NADO app lets you choose earlier or later. [renewal.md](renewal.md) has every case.

### Your weight

```
open_weight = 2 + min(fidelity, 30) × 8 // 30          2 … 10
```

**Fidelity** is your streak. A renewal adds 1 for every 192 epochs (about 22 hours) since the previous one, so the full
weight takes about a month of unbroken presence, however often you renew. A lapse halves it. Collect to **one** address:
another one needs another device.

A phone key that is new to an identity earns nothing until the same key has renewed once, about 22 hours later.

---

## Getting paid

**Block rewards** arrive in your balance when you win a block.

**The presence dividend** is paid to everyone present, in proportion to `min(fidelity, 15)`, from 70 % of each open block and
40 % of each bonded block. For most people it is the larger number, so watch it rather than your block wins. It accrues on
the execution layer and reaches your balance in two steps:

1. `collect_dividend` turns the accrued amount into a withdrawal. It costs the minimum fee.
2. `dividend_withdraw` moves it to your balance, free of charge, once the execution layer has settled that epoch.

| Where you collect | Collected for you? |
|---|---|
| Browser wallet | yes, while it is open |
| Node with the execution node (the default) | yes, about once an epoch, when at least 0.001 NADO has accrued |
| Node installed with `--no-exec` | no. It keeps accruing; open the same address in the wallet to collect it |

---

## The bonded lane

- **10 NADO is one share**, with no cap. Splitting stake over addresses changes nothing.
- **New stake ramps up** over 30 epochs, about 3 hours (`BOND_RAMP_EPOCHS`). The ramp applies to the block draw only, never to
  finality votes ([takeover-resistance.md](takeover-resistance.md)).
- **Unbonding** takes 14,400 blocks, about a day. The stake stops earning at once and stays slashable until it is released.
  You can cancel the request during that time.
- **Slashing.** Signing two different blocks for one slot, or two conflicting finality votes, burns stake. It usually
  happens by running one key on two machines at once: run each key in one place.
- **Compounding.** A node bonds 99 % of its block rewards by default (`auto_bond_percent` in `private/config.json`). The
  wallet has the same setting for its own rewards.

---

## Reading the wallet's lane panel

| What you see | What it means |
|---|---|
| participants, open lane | identities with a running lease |
| `18/60 slots` | the fixed split: 18 of the 60 slots in every epoch belong to the open lane. It is not a progress bar |
| participants, savings lane | addresses with bonded stake |
| shares | all shares together, at 10 NADO each |

A sudden drop in open participants means leases ran out, not that the network failed.

## If your node is not earning

Read `/status` on the node, or `journalctl -u nado -f`:

- `Ports open (reachable)` should appear in the health line. If it does not, forward port 9173.
- `pq_degraded` should be `null`. Otherwise the native verifier is missing; run the install line again.
- `latest_block_height` should match <https://get.nadochain.com/status>, read twice about a minute apart.
- `running_commit` should match the other nodes; see [updates-and-rerolls.md](updates-and-rerolls.md).

NADO is a betanet. Balances are real and are carried across upgrades and rerolls, and parameters may still change.
