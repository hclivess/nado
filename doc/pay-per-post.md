# Pay-per-post — NADO for posting about NADO

Issue #218. Operator, 2026-12-06: *"I want you to start a socials dapp where I can load the treasury and people get paid
NADO for posting on socials on it. There also must be a leaderboard, extra rewards, maybe interlink it with the referral
program somehow. This must be fully automated and easy for users to use. We had something similar for Bismuth but it was
very complicated."* Decisions the same day: Telegram and Bluesky from launch, X and Reddit as soon as their official API keys
are in the config; 1 NADO a post, at most 3 a day per identity. 2026-12-07: *"replace it with faucet, one point of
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
| `daily_cap` | 3 | paid posts per identity per UTC day; a 4th waits for the next day |
| `daily_budget_raw` | 300 NADO | all post payouts in one UTC day |
| `bonus_share_bps` / `bonus_top` | 10 % / 10 | each closed week: 10 % of its post payouts, split among the top 10 by paid posts, in proportion |
| `ref_bonus_raw` / `ref_bonus_weekly_cap` | 5 NADO / 10 | each identity that registers through the poster's referral after their first paid post — on top of the referral tree's own share (protocol.py "THE REFERRAL TREE") |
| `hold_s`, `max_age_s` | 1 h, 7 days | |
| `platforms` | telegram, bluesky on; x, reddit off | |
| `x_bearer`, `reddit_client_id` / `_secret` | empty | X's API v2 bearer token; a Reddit API app — set one and turn its platform on |

## What keeps it honest

- **A registered identity only.** Registration is device-attested — one device, one identity — so a farm of addresses is a
  farm of devices.
- **The code ties a post to its payee.** Copying someone's code only pays them. A **social handle binds** to the first address
  it earned for; it cannot earn for another.
- **Once per post** (the platform's own post id), **re-read before paying**, the daily cap per identity, and the daily budget.
- **A signed submission**, taken within 10 minutes of the time it names, so a published signature cannot be replayed.
- **Exactly once, by the contract.** Each payout is `faucet.post_reward(key, addr, amount)` with a key derived from what
  it pays; the contract pays a key at most once. After a call's window the judge asks `faucet.post_paid(key)`: a call that
  never landed is sent again with the SAME key, so a late original and its resend cannot both pay.
- **A stolen judge key is bounded.** The contract lets only the operator and the judge's address call `post_reward`, at most
  `POST_MAX` (100 NADO) a call; larger sums go as numbered chunks.

## How it runs

`scripts/posts_server.py` (logic in `posts.py`) is its own process beside the node: the declared unit
`deploy/units/nado-posts.service` on `127.0.0.1:9178`, behind `posts.nadochain.com`
(`website/nginx-posts.nadochain.com.conf`; everything but `/posts/*` redirects to the wallet's card). It touches no consensus
state and imports node modules only against a throwaway `HOME`.

- **Reading posts** — only through each platform's official public interface: Telegram's post embed (the widget Telegram
  publishes), Bluesky's public AppView API, X's API v2 with the operator's token, Reddit's API with the operator's app.
- **The pool is the faucet.** **To fund posting, send NADO to the L1 address `faucet`** — the same place that funds
  airdrop-play prizes (doc/faucet.md): one point of management. Each payout is a `post_reward` call, visible on chain.
- **The judge's key** — its own, generated on first start in its data directory (`posts_key.json`, mode 600; never a
  user's or the node's key — CLAUDE.md rule 8). It only signs the payout calls; its L1 address pays their fee
  (`MIN_TX_FEE`, 1e-7 NADO each), so **0.01 NADO sent to it once covers ~100,000 payouts**. `GET /posts/info` shows it
  (`judge_address`, `judge_fee_raw`). The faucet contract names this address (`faucet.POSTS_JUDGE`); a new judge key
  moves it with an in-place upgrade.
- **State** — `posts_state.json` beside the key, written atomically.

| endpoint | |
|---|---|
| `GET /posts/info` | the pool (`faucet`) and its balance, the judge's fee address and balance, the rewards, the platforms on, the totals |
| `GET /posts/code?address=` | the personal code and the exact message the wallet signs |
| `POST /posts/submit` | `{address, public_key, url, at, signature}` → `{result, record}` or `{result: false, code}`: `form`, `stale`, `sig`, `unregistered`, `url`, `platform`, `dup`, `rate` |
| `GET /posts/mine?address=` | that address's posts and what became of each |
| `GET /posts/leaderboard[?week=]` | the week's ranking, its bonus pool so far, last week's bonus |

The signed message, word for word: `NADO pay-per-post\naddress: <address>\nurl: <url>\nat: <unix seconds>`.

Tests: `tests/test_pay_per_post_pays_verified_posts_once_and_caps_every_identity.py` (the rules and the HTTP service, with real
signatures and the platforms' real markup, against a faucet modelled as the contract behaves);
`tests/test_the_faucet_pays_a_post_once_to_its_judge_within_its_cap.py` (the contract itself, upgraded in place on the real
VM); `tests/earn_card_ui_e2e.mjs` (the card, walked in a browser; `REAL_POSTS=1` against the live judge).
