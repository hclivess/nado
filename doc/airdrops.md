# Airdrops

Issue #224: a claimable campaign. A creator deposits NADO (from their playable balance) or one token and lists who gets
how much; each recipient claims their share in their wallet before a deadline; after it, anyone can send whatever was
not claimed back to the creator.

| piece | where |
|---|---|
| contract | `execnode/games/airdrop.py` — `create(c, root, end, listHash)[value]`, `claim(c, amount, s1..s20)`, `sweep(c)` |
| tree (browser) | `static/airdrop-tree.js` — leaf `hash(K_LEAF, c, digest(addr), amount)`, node `hash(K_NODE, min, max)` |
| index | `execnode/airdrop_index.py` — `GET /exec/airdrops?address=&creator=` (non-consensus, finalized blocks) |
| wallet | Assets tab: Airdrops for you · Send an airdrop (a list, or a token's holders) · Your airdrops; a home-card line when one waits |
| contract id | `static/interface.js` `AIRDROP_CID` (1ddc97b8…) — the index and `redeploy.py` read that line |

**The list never enters state.** It rides the signed create blob as a `list` field beside the call
(`"addr:amount,addr:amount,…"`, which the exec node ignores), and the call's arg 3 is its BLAKE2s-256 hash. Passed as a
string argument it would have been registered in the digest→address registry, which is persisted exec state.

**Bounds.** Up to 2^20 leaves in the contract; the wallet sends at most 5,000 recipients (a blob is at most 512 KiB). A
campaign is claimable for one day to one year. Each leaf is claimed once, never beyond what the campaign holds.

**Every unit has an exit.** A recipient claims before the deadline; after it, `sweep` — callable by anyone — pays the rest
to the creator. Neither exit closes, so a reroll's clock jump (deadlines are the chain's agreed TIME) can move a
deadline but never strand funds; campaigns carry as they are (`CARRY_STORAGE`).

Tests: `tests/test_airdrops_pay_each_listed_recipient_once_and_return_the_rest.py`,
`tests/test_the_wallet_sends_and_claims_airdrops.mjs`.

## Other networks — anyone with an active wallet

The operator's ask (2026-12-13): "airdrop nado to other networks", recipients = "anyone with an active wallet", funded by
the same self-organised campaigns. A list cannot name people with no NADO address, so an **open campaign** has no root:

| piece | where |
|---|---|
| contract | `create_open(c, perClaim, end, rulesHash, verifier)[value]` (the blob carries `rules`), `grant(c, to, walletKey)` — the named verifier only, once per foreign wallet AND once per NADO identity, exactly `perClaim`, never past what is left or after the deadline |
| wallet proofs | `ops/foreign_sig.py`, all over `claim_message(campaign, nado_address)`: Ethereum, BNB Chain, Base and Arbitrum personal_sign (pure keccak-256, `ops/keccak.py`; one key = ONE wallet on all four, one `wallet_key`), Solana Ed25519, Bitcoin signmessage (P2PKH, P2SH-P2WPKH, bech32), TON `ton_proof` with the claim message as its payload (key read from the wallet contract, `get_public_key`), Cosmos Hub ADR-036 `signArbitrary`, Starknet SNIP-12 rev-1 typed data (Poseidon hash pinned to starknet.js's vectors; the account contract's own `is_valid_signature` judges it) |
| verifier | `ops/airdrop_verifier.py` in the posts server (`POST https://posts.nadochain.com/posts/airdrop_claim`): the signature, the wallet's activity on its own network (≥ the campaign's `min_tx`: the EVM nonce on the chain claimed, Solana signatures, Bitcoin confirmed transactions, the TON seqno, the Cosmos account sequence, the Starknet nonce — from the public endpoints in `RPC`), a registered NADO identity with an attested device, nothing paid or in flight — then it signs `grant` |
| claim page | **https://airdrop.nadochain.com/** — the nginx vhost serves `static/airdrop.html` at the root, like dex./lend.; every link the wallet makes uses it (`AD_CLAIM_PAGE`), never a `/static/` path; **https://faucet.nadochain.com/** 301-redirects to it (args kept), a second vhost by hand. The page wears the shared dApp look (nadodapp.js, lend's cards and buttons). `static/airdrop.html` (`?c=` a campaign, `?to=` the NADO address the wallet's own link fills in): MetaMask (or any EVM wallet), Phantom, Tonkeeper or any TonConnect wallet (`static/tonconnect-manifest.json`), Keplr/Leap, Argent/Braavos, or any Bitcoin wallet's "Sign message" — injected wallet APIs only, no SDK (the page CSP allows no CDN) |
| wallet | Send an airdrop → "Anyone with an active wallet" (networks, per-claim amount, minimum transactions) → a share link; a home-card line "Free NADO for your wallet on another network" while open campaigns exist |

**What keeps it from being farmed.** One claim per NADO identity per campaign, and an identity is a registered, attested
device — bought or fresh wallets on the other network do not multiply claims. The activity minimum keeps out wallets made
for the purpose. The verifier is the one party the contract trusts, and the contract bounds it: at worst it spends one
campaign's budget in per-claim slices; the creator's sweep after the deadline stays open.

Adding a network: `NETWORKS` in `ops/foreign_sig.py` is the one list (the contract index imports it); add its proof, its
activity read in `ops/airdrop_verifier.py`, an icon, name and sign path in `static/airdrop.html` and a checkbox in the
wallet's create form — `tests/test_every_airdrop_network_proves_its_wallet_and_counts_once.py` fails until all are there.

Tests: `tests/test_cross_network_airdrop_claims_are_verified_once_per_wallet_and_identity.py`,
`tests/test_every_airdrop_network_proves_its_wallet_and_counts_once.py`,
`tests/test_the_airdrop_claim_page_proves_a_wallet_with_one_signature.mjs`.
