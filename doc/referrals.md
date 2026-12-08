# Referrals and funded invite links

Live from block 1 on betanet-10 (`REFERRAL_HEIGHT`, block 107000 on betanet-9, was inlined in G9). Operator-approved 2026-10-06.

## What a user sees

1. **Invite & earn** (wallet): share your link (see "Invite & earn" below) — or pick an amount — say 1 NADO — and the wallet makes a link. The amount leaves your
   balance into escrow now. Send the link to one person.
2. Your friend opens the link, creates a wallet and registers their phone or PC. Their first registration names you
   as their referrer, and the wallet claims the NADO you put in the link automatically.
3. For the next 30 days you earn **10 % of your friend's presence dividend** — while you are both present. They keep
   90 %, and they started with your gift instead of nothing.
4. A link nobody claims expires (7 days by default, at most 30). Your wallet offers to reclaim it.

## Why the reward is a slice, not a bonus

The first idea was a fidelity bump — a higher reward for whoever onboards someone. Any reward the **shared pool**
pays per onboarded identity is a per-identity rule, and per-identity rules are linear in the number of identities
(doc/device-attestation.md): a farm of N attested devices refers itself in a ring — device 1 onboards device 2,
2 onboards 3 — and every one of them collects the bump. Because the pool is fixed, the bump is paid by honest users who
did not refer anyone. It would have moved dividend from honest users to farms.

So the referrer's reward is cut from the **newcomer's own weight**:

* from the gate's epoch every dividend weight is scaled by `REFERRAL_SCALE` (10), so a 10 % slice is an integer;
* a newcomer inside its window pays `REFERRAL_SHARE` (1) × its base weight to its referrer and keeps the other 9;
* the total is exactly 10 × the old total, so every identity outside a referral keeps exactly its share;
* a ring of identities that all refer each other nets **zero** — each gives one slice and receives one.

The slice is cut from the newcomer's base weight only, never from what another referral moved, so it never
compounds: A ← B ← C pays one level per link.

## Invite & earn — the faucet's boost (not consensus; `posts.py`, `scripts/posts_server.py`)

Operator 2026-12-07, replacing pay-per-post (#218: posts on Telegram/Bluesky paid 1 NADO each — the first week's payouts
went largely to throwaway channels): *"when a user clicks the link, it should go back to the node and the node knows that
someone clicked.. since they have to vouch their real device, this cannot be scammed"*, *"maybe they should be unified"*,
*"shouldnt they split the faucet reward?"*, *"automate it as much as possible"*.

- **One link, on the invite card**: `https://nadochain.com/r/<your number>` — nothing else. The number is handed out in
  order, the first time a device-registered address's card asks, and is kept for good (`posts.Book.code`). Operator
  2026-12-08: *"the length is not acceptable"*, *"incremental numbers like nadochain.com/r/1"*, *"what are the plus 43
  characters? why are they needed?"*. A gift needs no secret in the link: every gift is a public sticker, and what bounds
  it is the chain (only a registered device claims, one gift an identity, the sticker's people cap). Its key comes from
  its owner's address and a counter (`giftSeedOf`), so a newcomer's wallet that came through the link finds the open gift
  in the owner's public `GET /invites?address=` (`inviteFromRef`) and claims it once its device is registered. The first
  forms — `posts.nadochain.com/r/<address>`, `#i=<the 43-character seed>` and the day-old `#g=<code>` — keep working until
  the next reroll (SCHEDULED_CLEANUPS.md).
  The link counts the click — once per visitor per UTC day, by a salted hash of the IP that is kept for that day only —
  and forwards to the wallet with `?ref=<address>`. The wallet remembers it (`localStorage nado_pending_ref`) and names it
  as referrer when the visitor registers (`registerData`; an invite's sender wins when there is one). No gift is needed.
- **The vouch is the chain's**: a referral row is written only by a fresh device's first attested registration
  (`referral_to_write`). The payer polls `GET /referral_links?since=<start>` and, for every newcomer from the height it
  first ran at, pays two halves from the faucet: **+2.5 NADO to the referrer, +2.5 NADO to the newcomer** — one
  `faucet.post_reward` call each, keyed `ref|<newcomer>` / `welcome|<newcomer>`, so neither can be paid twice. Both land in
  the "🪙 Playable" balance within about a minute of the registration.
- **Bounds**: the referrer's half at most 10 newcomers a week (over it: never paid); every payout inside 30 NADO a UTC day
  (over it: paid on a later day). Clicks pay nothing — they only rank the weekly leaderboard.
- **Why this is not the rejected bump above**: that one came out of the shared dividend pool, so honest users paid for a
  farm. This comes out of the faucet — a fixed budget the operator funds. A ring of devices referring each other is still
  paid (that is the device-cost floor, doc/device-attestation.md), but at most the day's budget, and only for real devices.
- Endpoints (posts.nadochain.com; `/r/` also on nadochain.com): `GET /r/<n>`, `GET /posts/info` (the pool = the faucet,
  the rewards), `GET /posts/stats?address=` (the link's number, clicks this week, newcomers, earned), `GET /posts/leaderboard[?week=]`.
- Tests: `tests/test_invite_and_earn_pays_each_newcomer_once_from_the_faucet.py`, `tests/invite_earn_ui_e2e.mjs`.

## The rules (consensus)

| | rule | where |
|---|---|---|
| link | a `register` from the gate may carry `data = {"referrer": <keyed address ≠ sender>}`; anything else but `""` is refused | `transaction_ops.validate_register_referrer` |
| first only | the link is written only when: the tx carries a real device statement; the sender never recerted; its account has no device stamp; it has no link yet; and the device is bound to nobody (a device MOVING to a new address is not a newcomer) | `account_ops.referral_to_write` |
| storage | devbind row `referral:<newcomer>` → `[referrer, height]`; immutable; deleted only by the rollback of the block that wrote it | `kv_ops.referral_*` |
| window | `REFERRAL_EPOCHS` = 7200 epochs (30 days) from the link's epoch | `dividend_ops.referral_split` |
| presence | the referrer earns only in epochs it is itself in the weight set; otherwise the newcomer keeps the whole weight | same |
| one function | the committed `epochw` rows, the exec accrual and the live `/get_open_weights` all go through `referral_split` | same |

A link made after an epoch never changes that epoch, so a past epoch reconstructs identically whenever it is
recomputed.

## Funded invites (consensus)

A newcomer starts with nothing, not even the fee for a first transfer. The invite carries the start.

| tx | who | what |
|---|---|---|
| `invite_lock` | referrer | escrows `amount` in `INVITE_ESCROW` (`"invite"`) under a throwaway ML-DSA-44 key; data `{key, expiry}`; id = `blake2b(["invite-id-v1", CHAIN_ID, key])`; expiry `max_block + 1440 … + 432000` |
| `invite_claim` | newcomer | fee-exempt; data `{id, key, sig}`; `sig` is the LINK key's signature over `blake2b(["invite-claim-v1", CHAIN_ID, id, claimant])`; only an attested identity (device stamp + a recert); before expiry; not the referrer |
| `invite_refund` | referrer | fee-exempt; at or after expiry; returns the amount |

**Why a signature, not a hashlock.** A hashlock claim reveals its secret in the mempool, and anyone who sees it can
copy it into a claim of their own. The link key's signature names the claimant, so a copied claim cannot be
re-pointed at another address.

**The link** is `https://<wallet>/#invite=<32-byte seed hex>`. A browser never sends the `#fragment` to a server.
The seed is a throwaway made for this one link — it is never the wallet's own key and never derived from it.

**Not a farm target.** Nothing is minted: every coin a claim pays out was put in by the referrer, for a link they
chose to hand out.

**Storage:** `invite:<id>` rows in the `htlcs` DB, a list `[sender, amount, expiry, status, claimant]`, never a dict
(dict order would make two byte strings of one state). `htlc_all` skips the prefix and `htlc_get` refuses an id
carrying it, so an `htlc_claim` can never read an invite as a swap.

## The referral tree and stickers (consensus, from `REFERRAL_TREE_HEIGHT`; issue #214)

Operator design, 2026-11-29/30. The pyramid is "dynamic so it can go deep smoothly", starting at 10 % and halving at
each level. Stickers "don't want it to expire". Each identity may claim "once per identity, ever". Invites carry IDs,
because "refs should have ids … part of the sticker … so people can keep track". All of it must be built so "there is
no way to abuse the system".

**The pyramid.** A newcomer inside its 30-day window pays from its own dividend weight:

* its referrer gets 10 %;
* that referrer's referrer gets 5 %;
* each level above gets half the level below, for 11 levels. Level 11 gets 1 unit of 10,240 (0.0098 %).

That is 19.99 % in all, so the newcomer always keeps at least 80 %. From the gate epoch, weights scale ×10,240 so the
halving stays an integer 11 levels deep. A dividend is each epoch's weights read as a ratio, so the scale itself pays
nobody anything.

Why it cannot be farmed:

* **The cut is from the newcomer's own base weight.** No other identity's share moves.
* **Rings and cycles gain nothing.** A ring of equal weights ends exactly where it started. A cycle (A names B, B
  names A) stops at the first repeat.
* **Absent ancestors earn nothing.** A level whose ancestor is not present keeps its cut with the newcomer, and the
  walk carries on to the levels above it.
* **Links cannot be rearranged.** They are immutable, and an epoch is never reached by a link made after it.

The rule lives in `dividend_ops._referral_tree_split`. Every epoch below the gate keeps the one-level rule byte for
byte.

**Stickers (reusable invites).** A sticker is created with `invite_lock {key, gift, claims}`:

* **Escrow:** `gift × claims` is set aside at creation. There is no expiry.
* **Claims:** each claim pays one `gift`. The last claim leaves the sticker `spent`.
* **Refill:** the owner adds claims with `invite_lock {id, claims}`, escrowing `gift × claims` more. A spent sticker
  opens again.
* **Withdraw:** `invite_refund {id}` returns `gift × remaining` to the owner at any time and ends the sticker.
* **Why a refill is an `invite_lock` form, not a new recipient name:** `invite_refill` is a legal alias today.
  Reserving it would refuse an alias registration that a node one release behind accepts, which would fork the fleet
  during the update wave.
* **Record:** `[sender, gift, 0, status, remaining, claimed]`, with status `open`, `spent` or `withdrawn`. A
  single-use invite keeps its five fields and its exact bytes.

**One gift per identity.** After the gate, any invite claim writes `invclaim:<address>`, and an identity holding that
marker is refused every later gift, from either kind of invite. Two claims by one identity cannot share a block (an
`invite_claimant` uniqueness key). Draining every public sticker therefore costs one attested device per gift, exactly
what onboarding a real person costs, and it is the owner's coins, never the pool's.

**IDs.** An invite's id is blake2b of its key, and the first 8 hex characters are printed on the sticker. `/referrals`
names the sticker that brought each referral (`invite`) and counts the tree below by level (`downline`).

**The sticker** is printable from the wallet: an SVG with the QR code, the NADO logo, the gift, a short link and the
id. The short link is `#i=<the seed in 43 base64url characters>`. The seed is the gift itself, so it cannot be any
shorter.

## Gate, reroll, endpoints

* `REFERRAL_HEIGHT` (gen 28's gate, 1 from gen 29) was inlined in G9: at height 0 every invite tx is refused and
  register `data` is not read. `"invite"` (the escrow) can never be paid directly — the names became reserved with the gate, and a
  reserved name with no branch would otherwise fall through to an ordinary transfer and be accepted where an older
  node refuses it.
* **Reroll:** every open invite is carried under its id, with the blocks it had left and its coins still in
  `INVITE_ESCROW` (`tools/alphanet6_carryforward.carried_invites`, `genesis.py`; doc/reroll.md). Open HTLC locks are
  refunded to whoever funded them, debited from their escrow (`open_escrow_refunds`). Referral links are not carried; a 30-day window does
  not outlive a reroll in any meaningful way.
* `REFERRAL_TREE_HEIGHT` (487500 on gen 29, 1 on a fresh chain): the tree, stickers, refills and one gift per identity.
* **Stickers carry:** open and spent ones, as `[key, sender, gift, 0, remaining, claimed]`. So do the one-gift
  markers, as `[address, "key", key]` or `[address, "id", old id]`; genesis re-hashes a key under the new chain's id.
* `GET /invite?id=[&me=]`: with `me`, the reply adds `got_this` (this identity's gift came from this invite) and
  `gift_used` (it took its one gift).
* `GET /invites?address=`.
* `GET /referrals?address=`: includes `tree`, `downline` and, for each referral, `invite`.
* `GET /referral_links?since=<height>`: every link row from that height, `[{newcomer, referrer, height}]` (read-only).
* The TPM helper registering its OWN address (`apps/nado-tpm-attest`, not the hand-back to a wallet) sends `data: ""`
  and so never names a referrer; the wallet path does.

Tests: `tests/test_the_referral_tree_halves_up_the_chain_and_a_sticker_pays_once_per_identity.py` (both rule sets),
`tests/test_wallet_invite_flow.mjs` (stickers, refill, the printed sticker), `tests/test_invite_link_pays_only_the_named_claimant.py`, `tests/test_referral_slice_is_farm_neutral.py`,
`tests/test_reroll_refunds_open_invites_and_htlcs.py`, and the wallet tests that ship with the wallet half.
