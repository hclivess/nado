# Pay-per-post — NADO for posting about NADO

Issue #218. Operator, 2026-12-06: *"I want you to start a socials dapp where I can load the treasury and people get paid
NADO for posting on socials on it. There also must be a leaderboard, extra rewards, maybe interlink it with the referral
program somehow. This must be fully automated and easy for users to use. We had something similar for Bismuth but it was
very complicated."* Decisions the same day: Telegram and Bluesky from launch, X and Reddit once their official API keys exist
(their readers are not in the code until then); 1 NADO a post, at most 3 a day per identity. 2026-12-07: *"replace it with faucet, one point of
management"*, *"upgrade contract in place"* — **every payout comes from the faucet**; there is no separate pool.

## For a user — one card, three steps

**Earn by posting**, on the wallet's Overview tab:

1. **Copy the ready post.** It carries your **personal code** (`NADO-` + six letters), a line about NADO, and a link — your
   open reusable invite sticker's when you have one, so a reader who joins through it is your referral.
2. **Post it** — the card's buttons open Telegram or Bluesky with the text filled in. On Telegram it must be a **public
   channel**; the judge only reads what anyone can read.
3. **Paste the post's link and press Get paid.** The wallet signs the submission with your account's current key (any
   scheme). The card then lists your posts and what became of each, this week's leaderboard, and the pool.

A post is paid when it is public, at most a week old, carries **your** code and names NADO (the word or nadochain.com — the
code alone does not count). It is paid **once**, after an hour's hold, and re-read first: a deleted post is not paid.
**The payout lands in your “🪙 Playable” balance** (the faucet is an exec-layer contract) — spend it in the apps or cash it
out to your wallet any time; the card says so.

## The rewards (the operator's knobs, `posts_config.json`)

| | default | |
|---|---|---|
| `reward_raw` | 1 NADO | each verified post |
| `daily_cap` | 3 | paid posts per identity per UTC day; a 4th is refused ("post again tomorrow") |
| `daily_budget_raw` | 30 NADO | EVERY payout in one UTC day — posts, weekly bonuses and referral bonuses |
| `bonus_share_bps` / `bonus_top` | 10 % / 10 | each closed week: 10 % of its POST payouts (never of bonuses), split among the top 10 by paid posts, in proportion |
| `ref_bonus_raw` / `ref_bonus_weekly_cap` | 5 NADO / 10 | each identity that registers through the poster's referral after their first paid post — on top of the referral tree's own share (protocol.py "THE REFERRAL TREE") |
| `hold_s`, `max_age_s` | 1 h, 7 days | |
| `unknown_give_up_s` | 1 day | a post no platform or node could answer for is refused "unreadable" after this (it can be sent again) |
| `platforms` | telegram, bluesky | |

## What keeps it honest

- **A registered identity only.** Registration is device-attested — one device, one identity — so a farm of addresses is a
  farm of devices.
- **The code ties a post to its payee.** Copying someone's code only pays them. A **social handle binds** to the first address
  it earned for; it cannot earn for another.
- **Once per post** — the post itself, not the link: a Bluesky post is its author's DID + record key, so its handle link and
  its DID link are one post. **Re-read before paying**, the daily cap per identity, and the daily budget over every payout.
- **A refused submission frees its post.** Anyone may submit any public link, so a stranger can submit your post first; it is
  refused (the code is yours, not theirs) and you can still submit it.
- **Unknown is not no.** A node restarting or a platform answering 5xx / 429 / not-JSON leaves a submission pending; only a
  definite answer refuses one. One bad answer never stops the round for anyone else.
- **A signed submission**, taken within 10 minutes of the time it names, so a published signature cannot be replayed.
- **Exactly once, by the contract.** Each payout is ONE `faucet.post_reward(key, addr, amount)` call for ONE thing — a post
  (`post|<post>`), one week's bonus to one address, one referred identity — and its key is fixed by that thing alone; the
  contract pays a key at most once. So a crash between the send and the record, a lost call or a late landing can never pay
  twice: the resend carries the same key. After a call's window the judge asks `faucet.post_paid(key)` and resends what
  never landed. (Grouping several posts into one call made the key depend on the grouping — review 2026-12-07.)
- **Operator only, capped per call.** The contract takes `post_reward` from the faucet's operator alone, at most `POST_MAX`
  (100 NADO) a call.
- **The cost of signing with the operator key**: the judge is an internet-facing process holding the key that is also the
  faucet's operator (`reward`, `defund`). The operator chose this (one point of management); it parses platform replies
  with fixed hosts, regexes and JSON only, fetches no URL a user supplies, and never logs or returns the key.

## How it runs

`scripts/posts_server.py` (logic in `posts.py`) is its own process beside the node: the declared unit
`deploy/units/nado-posts.service` on `127.0.0.1:9178`, behind `posts.nadochain.com`
(`website/nginx-posts.nadochain.com.conf`; everything but `/posts/*` redirects to the wallet's card). It touches no consensus
state and imports node modules only against a throwaway `HOME`.

- **Reading posts** — only through each platform's official public interface: Telegram's post embed (the widget Telegram
  publishes) and Bluesky's public AppView API.
- **The pool is the faucet.** **To fund posting, send NADO to the L1 address `faucet`** — the same place that funds
  airdrop-play prizes (doc/faucet.md): one point of management. Each payout is a `post_reward` call, visible on chain.
- **The judge's key is the faucet's operator key** (`--key private/keys.dat`, read from that explicit path under the
  judge's throwaway `HOME`) — the key that already signs the daily prize distributor's calls and pays their fees, so
  nothing but the faucet needs funding (operator 2026-12-07: *"judge doesnt have to be a separate contract address"*).
  Without `--key` (a testnet) the judge generates its own key beside its state.
- **State** — `posts_state.json` in `--data`, written atomically (a unique temp file, fsync, rename); every read and write
  holds one lock, because the HTTP handlers and the payout round run in different threads.

| endpoint | |
|---|---|
| `GET /posts/info` | the pool (`faucet`) and its balance, the signing (operator) address and its fee balance, the rewards, the platforms on, the totals |
| `GET /posts/code?address=` | the personal code and the exact message the wallet signs |
| `POST /posts/submit` | `{address, public_key, url, at, signature}` → `{result, record}` or `{result: false, code}`: `form`, `stale`, `sig`, `unregistered`, `url`, `platform`, `dup`, `rate`, `busy` (the node is restarting) |
| `GET /posts/mine?address=` | that address's posts and what became of each (public: a social handle is tied to its address by the code in its posts anyway) |
| `GET /posts/leaderboard[?week=]` | the week's ranking, its bonus pool so far, last week's bonus |

The signed message, word for word: `NADO pay-per-post\naddress: <address>\nurl: <url>\nat: <unix seconds>`.

Tests: `tests/test_pay_per_post_pays_verified_posts_once_and_caps_every_identity.py` (the rules and the HTTP service, with real
signatures and the platforms' real markup, against a faucet modelled as the contract behaves);
`tests/test_the_faucet_pays_a_post_once_to_its_judge_within_its_cap.py` (the contract itself, upgraded in place on the real
VM); `tests/earn_card_ui_e2e.mjs` (the card, walked in a browser; `REAL_POSTS=1` against the live judge).
