"""
Daily network telemetry sampler (ops/daily_stats.py) — the data behind the wallet Stats tab's
txs/fees/miners/peers per-day charts (/daily_stats).

Load-bearing properties: the block walk credits each block to ITS OWN timestamp's UTC day (catch-up
backfills the right day); the walk resumes from last_height across restarts and is BOUNDED (a
long-dead node must not replay days); the first pass ever starts AT the tip (no history replay);
gauges keep the daily MAX; unobserved days serve null — never a fake zero; per-day fees are the
delta of cumulative_fees between observed days, serialized as strings (raw units can pass 2^53).

Run: python3 tests/test_daily_stats.py
"""
import json, os, sys, time, traceback, types

import _harness
_harness.isolate("nado_dstats_")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from ops import daily_stats as DS

_report = _harness.Report()
check = _report.run


NOW = int(time.time())
# The sampler reads this same clock: with its own, a run that crosses midnight UTC looks for "today" under yesterday's
# date (CI went red at 00:00 on 2026-12-26).
DS.time = types.SimpleNamespace(time=lambda: NOW, strftime=time.strftime,
                                gmtime=lambda ts=None: time.gmtime(NOW if ts is None else ts))
DAY = lambda off: time.strftime("%Y-%m-%d", time.gmtime(NOW - off * 86400))


def mkchain(n_blocks, txs_per_block=2, fee=5, day_offset_of=lambda h: 0):
    """height -> block stub: `n_blocks` blocks, each with txs and a running cumulative_fees; each
    block's timestamp lands on the UTC day day_offset_of(height) days ago."""
    def load(h):
        if not (1 <= h <= n_blocks):
            return False
        return {"block_number": h, "block_timestamp": NOW - day_offset_of(h) * 86400,
                "block_transactions": [{} for _ in range(txs_per_block)], "cumulative_fees": h * fee}
    return load


def reset():
    try: os.remove(DS._stats_path())
    except FileNotFoundError: pass


def t_first_pass_starts_at_tip():
    """A fresh node must not replay history — pass one walks exactly the tip block."""
    reset()
    r = DS.sample(100, mkchain(100), {})
    assert r["walked"] == 1, r
    assert DS._load()["last_height"] == 100


def t_walk_resumes_and_credits_block_days():
    """Blocks land on their OWN day: a catch-up walk spanning yesterday+today fills BOTH days."""
    reset()
    load = mkchain(20, day_offset_of=lambda h: 1 if h <= 10 else 0)   # 1-10 yesterday, 11-20 today
    DS.sample(1, load, {})                        # first pass: at height 1 (yesterday's first block)
    r = DS.sample(20, load, {})                   # catch-up: walks 2..20 across the day boundary
    assert r["walked"] == 19, r
    days = DS._load()["days"]
    assert days[DAY(1)]["txs"] == 20 and days[DAY(1)]["blocks"] == 10, days.get(DAY(1))
    assert days[DAY(0)]["txs"] == 20 and days[DAY(0)]["blocks"] == 10, days.get(DAY(0))
    assert days[DAY(1)]["fees_last"] == 50 and days[DAY(0)]["fees_last"] == 100


def t_walk_is_bounded():
    """A node dead for ages resumes near the tip: one pass never walks more than _MAX_WALK."""
    reset()
    load = mkchain(50000)
    DS.sample(1, load, {})
    r = DS.sample(50000, load, {})
    assert r["walked"] == DS._MAX_WALK, r
    assert DS._load()["last_height"] == 50000, "must land ON the tip after the bounded walk"


def t_gauges_keep_daily_max():
    """Gauges are daily peaks; a missing gauge stays absent (served null), never a fake 0."""
    reset()
    load = mkchain(3)
    DS.sample(3, load, {"peers": 5, "open": 2})
    DS.sample(3, load, {"peers": 3, "open": 7, "bonded": 30})
    today = DS._load()["days"][DAY(0)]
    assert today["peers"] == 5 and today["open"] == 7 and today["bonded"] == 30, today
    assert "mempool" not in today, "unreported gauge must stay ABSENT, not zero"


def t_floors_keep_daily_min():
    """Consensus floors are daily MINIMA (the low is the alarm side of an agreement gauge); a pass
    without floors (quorum unformed) leaves them untouched — never a boot-artifact 0."""
    reset()
    load = mkchain(3)
    DS.sample(3, load, {}, {"up_agree": 96, "tip_agree": 100})
    DS.sample(3, load, {}, {"up_agree": 99, "tip_agree": 88})
    DS.sample(3, load, {}, {})                       # quorum unformed pass: no floor values at all
    today = DS._load()["days"][DAY(0)]
    assert today["up_agree"] == 96 and today["tip_agree"] == 88, today
    row = DS.daily_counts(days=1)[-1]
    assert row["up_agree"] == 96 and row["tip_agree"] == 88, row
    reset()
    DS.sample(3, load, {})                           # floors never reported -> served null
    assert DS.daily_counts(days=1)[-1]["up_agree"] is None


def t_series_nulls_vs_fees_delta():
    """Unobserved days are null throughout; fees is the delta between OBSERVED days, as a string;
    the first observed day (no baseline) has null fees."""
    reset()
    data = {"last_height": 30, "days": {
        DAY(3): {"txs": 40, "blocks": 10, "fees_last": 2 ** 60, "peers": 4},
        DAY(1): {"txs": 60, "blocks": 20, "fees_last": 2 ** 60 + 12345},
    }}
    with open(DS._stats_path(), "w") as f:
        json.dump(data, f)
    rows = DS.daily_counts(days=5)
    assert len(rows) == 5 and rows[-1]["date"] == DAY(0)
    by = {r["date"]: r for r in rows}
    assert by[DAY(4)]["txs"] is None and by[DAY(4)]["fees"] is None, "unobserved day must be null"
    assert by[DAY(3)]["fees"] is None, "first observed day has no fees baseline"
    assert by[DAY(1)]["fees"] == "12345", f"delta skips the unobserved gap: {by[DAY(1)]}"
    assert isinstance(by[DAY(1)]["fees"], str), "raw fees must ride as strings (2^53 hazard)"
    assert by[DAY(3)]["peers"] == 4 and by[DAY(1)]["peers"] is None, "per-field nulls preserved"


def t_corrupt_file_and_retention():
    """Garbage on disk = empty history (never raises); old days fall off, newest stay."""
    with open(DS._stats_path(), "w") as f:
        f.write("]not json")
    assert DS._load()["days"] == {}
    assert DS.daily_counts(days=3)[-1]["txs"] is None
    reset()
    with open(DS._stats_path(), "w") as f:
        json.dump({"last_height": 5, "days": {f"2001-01-{d:02d}": {"txs": 1, "blocks": 1} for d in range(1, 11)}}, f)
    real, DS._RETENTION_DAYS = DS._RETENTION_DAYS, 3
    try:
        DS.sample(6, mkchain(6), {})
    finally:
        DS._RETENTION_DAYS = real
    kept = DS._load()["days"]
    assert len(kept) == 3 and DAY(0) in kept and "2001-01-01" not in kept, sorted(kept)


def t_tx_type_split():
    """Each day's txs are split by type: recipient decides the bucket (plain address=transfer, bond/unbond/
    withdraw=stake, attest/commit/reveal/duty/register=consensus, every other reserved name=other). The split
    rides daily_counts() as a dense {category:count} dict; the sum equals the day's total txs. Days with no
    `types` recorded (pre-feature) serve null."""
    reset()
    recips = ["ndoAliceAddress", "bond", "unbond", "attest", "duty", "settle", "bridge", "ndoBobAddress"]

    def load(h):
        if not (1 <= h <= 1):
            return False
        return {"block_number": h, "block_timestamp": NOW,
                "block_transactions": [{"recipient": r} for r in recips], "cumulative_fees": h}

    DS.sample(1, load, {})
    day = DS.daily_counts(1)[-1]
    assert day["txs"] == len(recips), day
    ty = day["types"]
    assert ty == {"transfer": 2, "stake": 2, "consensus": 2, "other": 2}, ty
    assert sum(ty.values()) == day["txs"], (ty, day["txs"])
    # unobserved days carry a null split, not zeros
    assert DS.daily_counts(2)[0]["types"] is None


def t_reroll_resets_watermark():
    """This file survives a reroll purge, so its last_height can outlive the abandoned chain. When the fresh
    chain's tip sits far below that watermark, the sampler must RESET (restart at the new tip) instead of
    walking an empty range forever. A small dip (ordinary reorg) must NOT reset (would double-count)."""
    reset()
    DS.sample(84776, mkchain(84776, day_offset_of=lambda h: 1), {})   # old chain, high watermark, yesterday
    assert DS._load()["last_height"] == 84776
    # fresh chain after a reroll: tip is far below the watermark -> reset + record from the new tip
    r = DS.sample(50, mkchain(50, txs_per_block=3), {})
    assert r["walked"] == 1 and DS._load()["last_height"] == 50, (r, DS._load()["last_height"])
    assert DS.daily_counts(1)[-1]["types"] == {"transfer": 3, "stake": 0, "consensus": 0, "other": 0}
    # a small dip (bounded reorg, within the walk window) does NOT reset: last stays, no re-walk
    DS.sample(48, mkchain(50), {})
    assert DS._load()["last_height"] == 50


def t_block_days_follow_the_range():
    """#243 (operator: "why the fuck is this separate and not subject to configurable timeframe"): the block interval,
    rewards and transactions per block are DAILY series on the range — the sampler records each day's rewards (raw, served
    as a string), its block-time span, its longest gap between two blocks walked back to back, and how many blocks those
    cover (the day they shipped began mid-day, after `blocks`). A day walked before carries null."""
    reset()
    ts = {h: NOW - 600 + h * 7 + (30 if h >= 8 else 0) for h in range(1, 13)}       # 7 s apart; block 8 comes 37 s after 7
    load = lambda h: h in ts and {"block_number": h, "block_timestamp": ts[h], "block_transactions": [{}],
                                  "cumulative_fees": h, "block_reward": 192300000}
    DS.sample(3, load, {})                       # first pass: block 3 only
    DS.sample(12, load, {})                      # walks 4..12 back to back
    t = DS.daily_counts(1)[-1]
    assert t["rewards"] == str(10 * 192300000) and isinstance(t["rewards"], str), t
    assert t["span_blocks"] == 10 and t["ts_first"] == ts[3] and t["ts_last"] == ts[12], (t, ts[3], ts[12])
    assert t["gap_max"] == 37, t                 # the late block's gap; the first pass measured none
    # a reset (a reroll) never measures the span from the abandoned chain's last stamp as a gap
    DS.sample(12 + DS._MAX_WALK + 5, lambda h: {"block_number": h, "block_timestamp": NOW, "block_transactions": []}, {})
    assert DS.daily_counts(1)[-1]["gap_max"] == 37
    # a day recorded before these fields existed is served null, not 0
    data = DS._load(); data["days"][DAY(1)] = {"txs": 5, "blocks": 5}
    with open(DS._stats_path(), "w") as f: json.dump(data, f)
    y = DS.daily_counts(2)[0]
    assert y["blocks"] == 5 and y["rewards"] is None and y["span_blocks"] is None and y["gap_max"] is None, y
    assert all(k in DS.daily_counts(3)[0] and DS.daily_counts(3)[0][k] is None for k in ("rewards", "ts_first", "ts_last", "gap_max", "span_blocks"))


for name, fn in [
    ("block interval, rewards and txs per block are daily series on the range (#243)", t_block_days_follow_the_range),
    ("first pass starts AT the tip (no history replay)", t_first_pass_starts_at_tip),
    ("walk resumes and credits blocks to their own day", t_walk_resumes_and_credits_block_days),
    ("catch-up walk is bounded", t_walk_is_bounded),
    ("gauges keep the daily max; absent stays absent", t_gauges_keep_daily_max),
    ("consensus floors keep the daily min", t_floors_keep_daily_min),
    ("nulls for unobserved days; fees delta as string", t_series_nulls_vs_fees_delta),
    ("corrupt file tolerated; retention prunes oldest", t_corrupt_file_and_retention),
    ("transactions split by type per day; null before the feature", t_tx_type_split),
    ("reroll resets the watermark; bounded reorg does not", t_reroll_resets_watermark),
]:
    check(name, fn)

print("ALL PASSED" if not _report.fails else f"{_report.fails} FAILED")
sys.exit(1 if _report.fails else 0)
