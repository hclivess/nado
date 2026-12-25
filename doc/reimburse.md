# NADO 2022 reimbursement claims

Issue #215. Holders of the previous network (NADO 2022, snapshot: `doc/previous-network-snapshot.md`) claim at
**https://reimburse.nadochain.com/**. The payout is **manual, from the treasury, after the distribution is voted on and
received** (operator, 2026-11-29): the site moves no money and touches no consensus state — it collects verified claims and
publishes them.

## How a claim works

1. The holder pastes their 2022 private key (64 hex, or the whole `keys.dat` the 2022 wallet saved) into the page.
2. **The page** derives the 2022 public key and address, looks up the address's balance, takes the NADO address to be
   repaid, and **signs the claim in the browser** (Ed25519, as the 2022 software did — it is defunct, so the page does it).
3. The page sends `{old, new, public_key, signature}` — never the key — and empties the key field.
4. The node checks the public key derives the 2022 address, the signature is over the exact message, the address is in the
   snapshot, and the new address is a valid NADO address; then records the claim.

The signed message, word for word: `NADO 2022 reimbursement claim\nold: <2022 address>\nnew: <NADO address>`.
A later valid claim for the same 2022 address replaces the earlier one, so a holder can change the address to be repaid.

## What a claim is worth

**Max claimable = the 2022 balance × (NADO issued a minute today ÷ NADO mined a minute on the 2022 network)** — operator
2026-11-29: "decided by nado mined per minute in protocol core", today's **actual** rate against 2022's maximum.

- **Today:** the chain's newest block reward (`BASE_SUBSIDY` × the bond-elastic multiplier, `ops/block_ops.get_block_reward`)
  × 60 / `protocol.BLOCK_TIME`. It moves with how much NADO is bonded: on 2026-11-29 the reward was 0.0194 NADO a 6 s block,
  0.194 a minute.
- **2022:** its `get_block_reward` cap, 0.5 NADO a block, one block every 60 s (git `3a5dd344`) — 0.5 NADO a minute.

So on 2026-11-29 the ratio was 0.388. The service reads the reward from the local node at most every 5 minutes; with the
node unreachable it shows no ratio rather than a guess. Each claim's max claimable, and the total, are in the public list —
the figure the vote and the treasury start from.

## The 2022 formats

From the 2022 code (git `3a5dd344`: `Curve25519.py`, `address.py`, `hashing.py`): a key is a raw Ed25519 seed; an address is
`ndo` + the public key's first 42 hex chars + a 2-byte BLAKE2b checksum **of that string's Python repr** (the 2022
`blake2b_hash` hashed `repr(data)`, so the quote marks are hashed). All 1,584 addresses of the snapshot pass this rule.

## The service — temporary, apart from the node

`scripts/reimburse_server.py` (logic in `reimburse.py`), its own process on the operator machine: the declared unit
`deploy/units/nado-reimburse.service` on `127.0.0.1:9177`, behind nginx (`website/nginx-reimburse.nadochain.com.conf`). The
node carries none of it (operator 2026-11-29: "it's just temporary"). **To remove it** when the reimbursement is paid: the
unit and its manifest entry, `scripts/reimburse_server.py`, `reimburse.py`, the page files and the nginx site — no node
release.

| endpoint | |
|---|---|
| `GET /` | the claim page, and only the five files it loads under `/static/` |
| `POST /reimburse/claim` | `{old, new, public_key, signature}` → `{result, claim}` or `{result: false, code, reason}`; 10/min per IP |
| `GET /reimburse/lookup?old=` | the address's snapshot balance and its current claim |
| `GET /reimburse/claims` | every claim with its 2022 balance, and the totals — **the treasury's payout list** |

Refusal codes: `notIn` (not in the snapshot), `key` (public key is not that address's), `sig` (signature does not verify),
`badNew` (not a NADO address), `form` (malformed). The page shows each in the reader's language (`static/i18n/reimb.json`).

Claims are kept at `~/nado/private/reimburse_claims.json` on the operator machine, one row per 2022 address, written
atomically. Ed25519 is verified in pure Python (RFC 8032): the node's environment signs with ML-DSA-44 and has no Ed25519
library.

## The page is self-contained

A private key is pasted into it, so it runs no third-party script: `i18n.js`, `reimburse.mjs`, and the vendored
`noble-ed25519.js` and `nado-crypto.js` (BLAKE2b) only. `tests/test_the_2022_claim_page_signs_in_the_browser_and_sends_no_key.mjs`
holds it to that.
