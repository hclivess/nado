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
| contract id | `static/interface.js` `AIRDROP_CID` — the index and `redeploy.py` read that line |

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
