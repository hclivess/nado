# The Faucet — the airdrop-play PRIZE BANK

Status: **LIVE**. Owner: games/exec layer. One L1 reserved recipient (`faucet`) + one fixed-name
exec contract (cid = the literal string `"faucet"`, `execnode/games/faucet.py`).

## 1. What it is

The faucet is a **prize bank**, not a handout tap. There is **no self-serve claim** — no PoW grind,
no per-address grants, no enrollment registry. The loop:

1. **Funding in** — anyone sends NADO to the literal L1 address `faucet` (a plain transfer from any
   wallet; the exec node mirrors each donation into the contract's balance), the treasury can pay it
   via a governance spend (`treasury_vote`/`treasury_execute` allow the reserved `faucet` recipient),
   and anyone can top it up exec-side with the contract's `fund()`.
2. **Airdrop play** — enrolled games offer free play; the results land on each game's scoreboard.
3. **Prizes out, daily** — the operator's distributor (`scripts/operator/_faucet_rewards.py`, run by
   `deploy/units/nado-faucet-rewards.timer`) tallies every
   enrolled game's leaderboard off-chain — a PROVABLE computation: the boards derive from the game
   contracts' on-chain storage, so anyone can recompute them and audit that the right addresses were
   paid — and calls the contract's `reward(idx, day, rank, addr, amount)` per top finisher
   (rank shares 40/25/15/12/8% of each game's daily budget).

## 2. The contract

Three methods, nothing else (`defund` is described below):

- `fund()[value]` — anyone tops the bank up; zero-value reverts.
- `reward(idx, day, rank, addr, amount)` — **operator-only**; **idempotent** per `(game, day, rank)`
  via an `H(idx, day, rank)` marker, so a re-run of the distributor can never double-pay; an
  underfunded payout reverts (fails closed).

The operator gets no new powers over user funds: the faucet balance is donations earmarked for
prizes, and every payout is publicly attributable to a scoreboard placement anyone can verify.

## 2a. Pay-per-post pays from here too (2026-12-07)

Operator: *"replace it with faucet, one point of management"*, *"upgrade contract in place"*. Two methods were added in place
(fund / reward / defund byte-identical; build pin moved deliberately):

- `post_reward(key, addr, amount)` — operator only, like `reward` (the judge signs with the operator key; a separate judge
  address admitted by the first upgrade was removed by a second the same day), at most once per
  `key` (marker `H(POST_TAG, key, 0)`, never a game's `H(idx, day, rank)`), at most `POST_MAX` (100 NADO) a call, spending
  the operator's own donations first exactly as `reward` does; an underfunded call reverts and leaves the key payable.
- `post_paid(key)` — a view: 1 once that payout landed. The judge confirms by it and resends a lost call with the same key.

So funding the faucet funds both airdrop-play prizes and invite & earn (doc/referrals.md). Tests:
`tests/test_the_faucet_pays_a_post_once_to_its_judge_within_its_cap.py`.

## 2b. Scheduling the distributor — the step that is easy to miss

**Donations do not pay themselves out.** `reward()` is operator-only and nothing in the node calls it, so a
faucet with no scheduled distributor accumulates forever and every airdrop-play board goes unpaid. That was
the live state on betanet-3: a funded bank, 14 enrolled games, and no distributor on the box — the code was
written and simply never scheduled, with nothing in the repo to notice was missing.

    # declared in deploy/units/ (role operator) and installed by the job reconciler after every update — doc/jobs.md
    systemctl list-timers 'nado-*'          # confirm it is armed
    curl -s localhost:9173/status | python3 -c "import json,sys; print(json.load(sys.stdin)['jobs']['problems'])"
    systemctl start nado-faucet-rewards     # run one now; safe, see below

Runs daily at 00:20 UTC — after the boundary the boards are keyed on, because they rank YESTERDAY's
verified play. `Persistent=true`, so a box that was down at 00:20 still pays that day rather than silently
skipping it, and `RandomizedDelaySec` keeps several operators out of the same block.

Re-running is safe by construction: the contract marks `(game, day, rank)` and reverts a repeat, an
underfunded payout reverts, and the per-game daily budget is capped in the script — so a stuck or
double-firing timer cannot double-pay or drain the bank.

## 3. Enrolling a game

Add the game to `scripts/operator/_faucet_rewards.py`'s `GAMES` list with its cid and a replay-verified
`<game>-daily` kind (e.g. `battleship-daily` or `hexholm-daily`), which also needs its oracle in `DAILY_VERIFY`. Only a
replay-verified board may be paid: one person can sit on both seats of a free duel, so a tally of won duels proves nothing.
Then turn on the scoreboard prize column in the game's
client (`renderScore(..., prize=true)`), and set `faucet:true` on its hub tile. That's the whole
enrollment — the prize note on the scoreboard (`sdk.prizeNote`) tells players the top K win daily.

Math Sword (number 14) has its own repository and page. Its oracle `tests/mathsword_daily_verify.mjs` plays the entries again
with the rules of the page published on the operator's host, and ranks only accounts registered with a device. Without that
page on the host the board stays unpaid. The page states the prize itself (`PRIZE` in the game's own repository), equal to `BUDGET`.

AutoCiv (number 15) has no contract: its server plays every match and is the judge. Its oracle `tests/autociv_cup_verify.mjs`
asks the server on the operator's host for the players of the ended day, best rating first, and keeps the accounts registered
with a device. The server counts a match only when everybody in it was signed in with a registered account of their own, and
names accounts only to its own host (`/api/cup`). Without that server on the host the board stays unpaid.

## defund(amount) — the operator's own money can come back; nobody else's ever can

Added 2026-08-29. The faucet keeps two counters in its own storage: **DONATED** (slot 7) — NADO the
operator put in, whether by an exec-side `fund()` from the operator or an L1 donation the exec node
mirrors — and **DEFUNDED** (slot 8) — what `defund()` has taken back. `defund(amount)` is operator-only
and requires `DONATED − DEFUNDED ≥ amount`; a treasury → faucet payout raises the faucet's balance but
never DONATED, so public money in the faucet cannot leave through this path, for anyone. Both counters
are readable in the contract's view (`donated`, `defunded`), so the take-back is auditable on chain.

When the upgrade that introduces `defund` is applied, DONATED is seeded once with the faucet's balance
at that block: everything in it until then was the operator's funding (the treasury had never paid in —
checked against the ordered stream before shipping). Every node applies the same upgrade at the same
height and reads the same balance, so the seed is deterministic. `tests/test_faucet_defund.py`.

