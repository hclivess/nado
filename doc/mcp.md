# One MCP for the whole of NADO

`POST https://get.nadochain.com/mcp` — every node serves it (`nado.py` `mcp_endpoint`, catalogue in `ops/mcp_api.py`).
Issue #229: the operator chose **one MCP for everything**, and asked that it make **improvement proposals** easy.
The page people find from every app's header is [`static/api.html`](../static/api.html)
(`https://get.nadochain.com/static/api.html`, an anchor per app).

```bash
claude mcp add --transport http nado https://get.nadochain.com/mcp
```

Other clients: `{ "mcpServers": { "nado": { "type": "http", "url": "https://get.nadochain.com/mcp" } } }`.

## Protocol

JSON-RPC 2.0 over Streamable HTTP with JSON responses and no session, protocol `2025-06-18` — the same shape as the
DEX's endpoint (`execnode/otc_api.py`). `initialize`, `ping`, `tools/list`, `tools/call`; a notification (no `id`) gets
`202`. A batch is at most 20 messages, a body at most 64 KiB, 120 requests a minute per IP. `GET /mcp` answers how to
connect (405 with the instructions).

## What it is, and what it never is

* **Read-only.** Every tool is a GET of a public endpoint the node, the exec node or the posts server already serves,
  made over loopback with the caller's IP in `X-Forwarded-For` — so the answer is what the public API returns, each
  caller meets each route's own per-IP limit, and a forwarded request is never "local" (`_is_local_request`).
* **Nothing private**: no messaging pool, no peer IPs, no admin, update or attestation routes. Reads that could be
  unbounded are bounded here (a required address or id, row caps, answers cut at 60,000 characters).
* **Nothing signs or moves funds.** To act with a key, use the DEX's local MCP (`static/nadodex-mcp.mjs`), which signs
  with the bot's OWN key on its own machine — never a wallet's key ([dex-api.md](dex-api.md)).
* The DEX's own `dex_*` tools are listed and answered here too (proxied to `/exec/otc/mcp`).

## The whole domain, as text

The chain tools answer numbers; `nado_pages`, `nado_read` and `nado_search_content` answer words — what NADO says about
itself, so an agent asked "how does collecting work?" or "what is Land?" reads the answer instead of being handed a URL.
They cover three folders of the node's own checkout and nothing else (ops/mcp_content.py):

| kind | source | url given |
|---|---|---|
| `site` | `website/*.html` | `https://nadochain.com/<page>` |
| `app` | `static/*.html` | the app's subdomain (`https://land.nadochain.com/`), else `https://get.nadochain.com/static/<page>` |
| `doc` | `doc/**/*.md`, `doc/*.txt` | the file on GitHub |

A page is read only by an id the list itself produced, so no argument can reach another path. An app page is mostly a
script; its text is what it shows before the script runs: headings, labels, and the English default of every string.

## Improvement proposals

`nado_propose` never posts: it returns `submit_url`, a link to the forum's **Proposals** board
(`https://forum.nadochain.com/#/b/proposals?title=…&body=…`) that opens a new thread filled in from the proposal —
sections Summary / Motivation / Proposal / Alternatives, the area on top — for a **person** to read, sign in with their
NADO wallet and post. No key is asked for and nothing an agent can spam: posting needs a registered address, under the
forum's own rate limits. The draft rides in the URL fragment, which no server receives, and the forum page
(`forum/static/app.js`) keeps it in the browser through the wallet sign-in, so it is still there on the way back. A draft
past the forum's post size (20,000 characters) is cut there and says so. `nado_proposals` lists the board's threads
(cached 10 minutes); `nado_proposal_template` says how to write a good one. The board is created on the forum's start
(`forum/server.py` `PROPOSALS_BOARD`).

**A proposal has a shape, and both sides hold to it.** `forum/proposal_rules.py` is the one definition: a title of
10–120 characters, an `**Area:**` line naming one of the listed areas, and the sections **Summary** (20+ characters),
**Motivation** (60+) and **Proposal** (100+); **Alternatives** is optional. The forum refuses an opening post on the
Proposals board without them, naming every problem at once, and refuses an edit that would strip them (replies are free;
moderators are free, for a pinned how-to). The board's form starts from the skeleton (`GET /api/proposal_rules`).
`nado_propose` checks the draft against the same rules before it hands out a link, so an agent never gives a person a
draft the board would refuse; its schema lists the areas and the required sections.

**A proposal names its reward.** Under the Area, a `**Reward:** <amount> NADO` line states what the author asks from the
treasury if the proposal is built (`0` asks nothing); `nado_propose` takes it as the required `reward`. Nothing in the
forum or the MCP moves a coin: the thread shows the amount and a button that opens the wallet's Quorum tab with that
treasury spend filled in (`#treasury?to=<author>&amount=<NADO>&memo=<thread>`), for a person to read and propose, and
the bonded stakers decide whether it is paid (doc/treasury.md). The thread shows the open vote for it when there is
one, and says so when the amount is over what one treasury proposal may spend.

## Tools

| Tool | What it reads |
|---|---|
| `nado_status` | The node's view of the chain now: tip height and hash, finalized height, chain id, version, peers. |
| `nado_latest_block` | The newest block (header and transactions). |
| `nado_block` | One block, by height (number) or by hash. |
| `nado_transaction` | One transaction by its txid. |
| `nado_supply` | NADO's supply now: produced, fees burned, treasury, total and circulating (readable NADO). |
| `nado_fee` | The recommended transaction fee now (raw units; 1 NADO = 10^10). |
| `nado_protocol` | The protocol's public constants (block time, epoch, lease lengths, fees, gates...). |
| `nado_account` | An account: balance, bonded stake, registration, fidelity, device binding, messaging key. |
| `nado_account_transactions` | An address's transactions, newest first (at most `limit`, default 50; from the last `blocks` blocks, default 20,000). |
| `nado_resolve_alias` | Who owns an alias (and its sale price if it is listed). |
| `nado_aliases_of` | The aliases an address owns. |
| `nado_alias_market` | Aliases for sale, with their prices. |
| `nado_search` | Search aliases and addresses by prefix — the explorer's suggestions. |
| `nado_rich_list` | The richest accounts (top n, at most 100). |
| `nado_wealth` | How NADO is spread across wallets: count, buckets by holdings, concentration. |
| `nado_mining_status` | An address's collecting status: lane, presence, odds, expected time between wins. |
| `nado_mining_history` | What an address earned per day (open lane, savings, dividend), up to `days`. |
| `nado_unbond` | An address's pending savings withdrawal, if any. |
| `nado_devices` | What collectors run on: device bindings by class (live and all-time). |
| `nado_duty_committee` | The duty committee of an epoch (who attests, commits and reveals). |
| `nado_treasury` | The treasury: balance, open spend proposals and their votes. |
| `nado_treasury_history` | Treasury payouts that were executed (newest first, at most 100). |
| `nado_daily_stats` | Per-day network telemetry over the last `days` (up to 400): transactions by type, fees, collectors, peers, consensus health, supply, wallets, identities. |
| `nado_invariants` | The chain's conservation checks (supply, escrows) as the node last measured them. |
| `nado_invite` | One funded invite (sticker) by id. |
| `nado_invites_of` | The invites an address made. |
| `nado_referrals` | An address's referral tree: who it brought in and its share. |
| `nado_invite_earn` | Invite & earn: the faucet's rewards and this week's (or all-time) leaderboard. |
| `nado_exec_status` | The execution layer now: its cursor (the L1 height it has applied) and contract count. |
| `nado_apps` | NADO's apps and games: name, what it is, its page and its contract id (use the cid with nado_contract / nado_contract_view). |
| `nado_contracts` | Contracts on the execution layer (at most 100), optionally by deployer. |
| `nado_contract` | A contract's code summary and decoded storage (cut to 60,000 characters). Game state lives here. |
| `nado_contract_view` | Call a contract's read-only view method (e.g. bet's claimable_of with an address). |
| `nado_assets` | Tokens on NADO — the ones an address issued or holds. |
| `nado_asset` | One token: name, symbol, supply, mintable — and one holder's balance if `holder` is given (else the 50 largest holders). |
| `nado_asset_history` | A token's transfers, newest first (at most 200). |
| `nado_dividend` | An address's presence dividend: accrued and pending claims. |
| `nado_withdrawals` | An address's withdrawals from the execution layer to the main chain. |
| `nado_price` | What 1 NADO costs: in each cross-chain market's coin (NADO is traded against real BTC, ETH and SOL) and in US dollars (that coin's exchange price; a label, not a NADO market). |
| `nado_proposals` | Improvement proposals for NADO: the threads of the forum's Proposals board, most recently active first. |
| `nado_proposal_template` | How to write a good improvement proposal for NADO, and the sections it needs. |
| `nado_history` | NADO's project history from its git repository: who started it and when, how many changes, the newest, and (with `query`) the changes that mention something. This chain's block 0 is the current network's start, not the project's. |
| `nado_pages` | Every page of the domain an agent can read: the nadochain.com site, each app's page, and the docs. Filter by kind: site, app, doc. |
| `nado_read` | One page or doc as text, by its id from `nado_pages` (or its url); a long one in parts (`offset`, `next_offset`). |
| `nado_search_content` | The text of the whole domain searched for every word of a query, best first, with snippets. |
| `nado_propose` | Draft an improvement proposal for any part of NADO and get a link that opens it, filled in, as a new thread on the NADO forum's Proposals board, for a person to read over, sign in with their NADO wallet and post. Nothing is posted by this tool. |

…plus the DEX's `dex_*` tools ([dex-api.md](dex-api.md)).

`nado_apps` reads each game's contract id from the game's own page script (`const CID = "…"` in `static/<game>.js`) —
the constant the page uses and a redeploy rewires — so the MCP and the page cannot disagree.

Test: `tests/test_one_mcp_reads_the_whole_of_nado_and_drafts_proposals.py`.

## The wallet's guide answers with this MCP (#240)

"Ask me anything" in the wallet's guide (Nado) posts `{question, lang, address, history}` to the relay's `POST /guide`
(ops/guide.py). The node hands the question to a small model (Haiku, through the `claude` CLI signed in as the node's
own account) whose ONLY tools are this MCP's read tools over loopback. It has no shell, no files and no settings, and
`nado_propose` is refused by name. The model can read and link; it cannot sign, send or post. The answer comes back with
its sources (links to nadochain.com and this repository only) and up to three `[[go:PLACE]]` buttons into the wallet.
The wallet draws the answer as text: only those links, **bold** and line breaks become markup.

- **Who pays:** the operator's Claude subscription. The per-answer budget is `BUDGET_USD`. Each connection is limited
  to `PER_IP_HOUR` and `PER_IP_DAY` questions, everyone together to `DAILY_ANSWERS` a day, `CONCURRENT` at once and
  `QUEUE_MAX` waiting. Every refusal has its own wallet text in all 17 languages.
- **On by default:** `GET /guide` says `available: true` once the CLI is signed in. Turn it off with `"guide": false`
  in private/config.json. Point `guide_cli` at another binary if `claude` is not on the node account's PATH.
- **Sign in once, as the node's account:** `sudo -u nado -H ~nado/.local/bin/claude auth login`. A node that is not
  signed in shows the tour as before, with no button that cannot answer.
- **Never a key:** the wallet sends only the public address, and the system prompt refuses to discuss private keys.
