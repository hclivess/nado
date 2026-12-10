"""posts.py — INVITE & EARN (doc/referrals.md "Invite & earn"): for every NEW PERSON who registers their device through a
referrer's link, the faucet pays the referrer AND welcomes the newcomer — the 5 NADO split 2.5 / 2.5 (operator 2026-12-07:
"shouldnt they split the faucet reward?"); clicks on the link are counted for a weekly leaderboard.

    "when a user clicks the link, it should go back to the node and the node knows that someone clicked.. since they have
     to vouch their real device, this cannot be scammed" · "there is little difference between it and the referrals"
     (operator 2026-12-07; it replaced paying per social-media post)

THE VOUCH IS THE CHAIN'S: a referral link row is written only by a FRESH device's first attested registration that names
its referrer (ops/account_ops.referral_to_write) — one device, one newcomer, ever. The payer reads those rows (GET
/referral_links) and pays, per newcomer, `ref_bonus_raw` to the referrer and `welcome_raw` to the newcomer: at most `ref_bonus_weekly_cap` a week per referrer
(over it: never paid), inside a daily budget over every payout (over it: paid on a later day). Clicks pay nothing, so
faking them gains nothing.

PAYOUTS ARE IDEMPOTENT BY CONSTRUCTION: one faucet.post_reward(key, addr, amount) call per half, keyed by the newcomer
alone ("ref|<newcomer>" to the referrer, "welcome|<newcomer>" to the newcomer), so a resend after a crash, a lost call or a late landing carries the same key and the contract
pays it once. Confirmation is faucet.post_paid(key).

THE LINK IS A NUMBER (operator 2026-12-08: "you could even have like incremental numbers like nadochain.com/r/1 ... but you
had to pick this monstrosity"): nadochain.com/r/<n>, n handed out in order to each device-registered address the first
time its card asks (`codes`) and never reused or reassigned — a printed sticker carries it for good.
"""
import hashlib
import json
import os
import tempfile
import threading

RAW = 10_000_000_000                        # 1 NADO in raw units
DEFAULTS = {
    "ref_bonus_raw": 25 * RAW // 10,        # to the referrer, per newcomer who registers a fresh device through the link
    "welcome_raw": 25 * RAW // 10,          # to that newcomer (operator: "5 NADO", then "split" 2.5 / 2.5)
    "ref_bonus_weekly_cap": 10,             # newcomers paid per referrer per week
    "daily_budget_raw": 30 * RAW,           # EVERY payout in one UTC day (operator: "lower the ceiling to 30")
}
STATE_KEYS = ("payouts", "capped", "clicks", "seen", "start_height", "codes")
WEEK_S, DAY_S = 7 * 86400, 86400


def payout_key(ident: str) -> int:
    """The faucet payout key for `ident` (what is paid): 62 bits of blake2b — the same ident is always the same key."""
    return int.from_bytes(hashlib.blake2b(f"nado-invite-earn|{ident}".encode(), digest_size=8).digest(), "big") >> 2


def nado(raw) -> str:
    """raw units as NADO for a sentence: 25000000000 -> "2.5" (integer arithmetic, no float)."""
    w, f = divmod(int(raw), RAW)
    return str(w) + ("." + str(f).rjust(10, "0").rstrip("0") if f else "")


def day_of(t) -> int:
    return int(t) // DAY_S


def week_of(t) -> int:
    return int(t) // WEEK_S


class Book:
    """The payer's state, JSON at `path`, written atomically (a unique temp file, fsync, replace). EVERY read and write holds
    the lock: the HTTP handlers and the payout round run in different threads."""

    def __init__(self, path, cfg=None):
        self.path, self.lock = path, threading.RLock()
        self.cfg = {k: (cfg or {}).get(k, v) for k, v in DEFAULTS.items()}
        self.s = {"payouts": [], "capped": {}, "clicks": {}, "seen": {}, "start_height": None, "codes": {}}
        if path and os.path.exists(path):
            with open(path) as f:
                old = json.load(f)
            self.s.update({k: old[k] for k in STATE_KEYS if k in old})   # anything else is a past model's: dropped

    def save(self):
        if not self.path:
            return
        with self.lock:
            fd, tmp = tempfile.mkstemp(dir=os.path.dirname(self.path) or ".", prefix=".posts_state.")
            with os.fdopen(fd, "w") as f:
                json.dump(self.s, f, sort_keys=True)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, self.path)

    def start_at(self, tip):
        """The first height whose referrals are paid: fixed at the tip the first time the payer runs, so referrals made
        before the program existed are not paid retroactively."""
        with self.lock:
            if self.s.get("start_height") is None and tip:
                self.s["start_height"] = int(tip)
                self.save()
            return self.s.get("start_height")

    # -- the link's number -------------------------------------------------------------------------------------------------
    def code(self, address, assign=False):
        """`address`'s link number; with `assign`, the next one if it has none (the caller has checked the address is a
        registered device identity: that, not this file, is what bounds how many numbers exist)."""
        with self.lock:
            n = self.s["codes"].get(address)
            if n is None and assign:
                n = self.s["codes"][address] = len(self.s["codes"]) + 1
                self.save()
            return n

    def address_of(self, n):
        """The address a link number was given to, or None."""
        with self.lock:
            return next((a for a, c in self.s["codes"].items() if c == n), None)

    # -- clicks -----------------------------------------------------------------------------------------------------------
    def click(self, referrer, visitor_hash, now):
        """Count a click on `referrer`'s link — once per visitor (a salted hash, never the address) per UTC day. Only today's
        hashes are kept. Returns True when it counted."""
        d = str(day_of(now))
        with self.lock:
            if d not in self.s["seen"]:
                self.s["seen"] = {d: []}                          # yesterday's visitors are forgotten
            key = f"{referrer}|{visitor_hash}"
            if key in self.s["seen"][d]:
                return False
            self.s["seen"][d].append(key)
            day = self.s["clicks"].setdefault(d, {})
            day[referrer] = day.get(referrer, 0) + 1
            self.save()
            return True

    def _clicks(self, week):
        """{referrer: clicks} in `week`, or over all time when `week` is None (every day's count is kept; only the
        visitor hashes are forgotten)."""
        out = {}
        for d, n in self.s["clicks"].items():
            if week is None or week_of(int(d) * DAY_S) == week:
                for a, c in n.items():
                    out[a] = out.get(a, 0) + c
        return out

    # -- paying ------------------------------------------------------------------------------------------------------------
    def to_pay(self, links, now):
        """From the chain's link rows [{newcomer, referrer, height}] at or after the start, the payouts due NOW — each HALF on
        its own, [(kind, newcomer, to, raw)]: "ref" to the referrer, "welcome" to the newcomer. A half is due until it is
        sent (its key pays once). The referrer's half is held to `ref_bonus_weekly_cap` a week (over it: never paid — a
        banked backlog is not owed); the newcomer's welcome is not. Over the day's budget, the rest waits for a later day."""
        with self.lock:
            start = self.s.get("start_height")
            if start is None:
                return []
            d, wk, c = day_of(now), week_of(now), self.cfg
            left = c["daily_budget_raw"] - sum(p["raw"] for p in self.s["payouts"] if day_of(p["at"]) == d)
            sent = {p["ident"] for p in self.s["payouts"]}
            done = {}
            for p in self.s["payouts"]:
                if p["kind"] == "ref" and week_of(p["at"]) == wk:
                    done[p["to"]] = done.get(p["to"], 0) + 1
            halves = []
            for ln in sorted(links, key=lambda x: (int(x.get("height", 0)), str(x.get("newcomer")))):
                n, r = ln.get("newcomer"), ln.get("referrer")
                if isinstance(n, str) and isinstance(r, str) and int(ln.get("height", -1)) >= start:
                    halves += [("ref", n, r, c["ref_bonus_raw"]), ("welcome", n, n, c["welcome_raw"])]
            out, capped = [], False
            for kind, n, to, raw in halves:
                ident = kind + "|" + n
                if ident in sent or ident in self.s["capped"]:
                    continue
                if kind == "ref" and done.get(to, 0) >= c["ref_bonus_weekly_cap"]:
                    self.s["capped"][ident], capped = True, True
                    continue
                if raw > left:
                    break                                         # the day's budget is spent: the rest waits
                out.append((kind, n, to, raw))
                left -= raw
                done[to] = done.get(to, 0) + (kind == "ref")
            if capped:
                self.save()
            return out

    def paid(self, kind, newcomer, to, raw, txid, now, height):
        """Record the faucet call sent for one half — kind "ref" (to the referrer) or "welcome" (to the newcomer); its
        contract key is payout_key(kind + "|" + newcomer)."""
        ident = kind + "|" + newcomer
        with self.lock:
            self.s["payouts"].append({"kind": kind, "ident": ident, "key": payout_key(ident), "to": to, "raw": int(raw),
                                      "referred": newcomer, "txid": txid or "", "at": int(now), "height": height, "confirmed": False})
            self.save()

    def unconfirmed(self, tip, settle=60):
        """Payouts whose call's landing window is over and not yet confirmed by the faucet."""
        with self.lock:
            return [dict(p) for p in self.s["payouts"] if not p["confirmed"] and p.get("height") is not None and tip >= int(p["height"]) + settle]

    def confirm(self, ident, landed, tip, txid=None):
        """faucet.post_paid said 1 -> confirmed; 0 -> the call was resent with the same key (txid) and is looked up again."""
        with self.lock:
            for p in self.s["payouts"]:
                if p["ident"] == ident and not p["confirmed"]:
                    if landed:
                        p["confirmed"] = True
                    else:
                        p["height"], p["txid"], p["resends"] = int(tip), txid or "", int(p.get("resends", 0)) + 1
            self.save()

    # -- what the wallet shows ----------------------------------------------------------------------------------------------
    def leaderboard(self, week):
        """[{address, newcomers, clicks}] for `week` (None: all time — operator 2026-12-10 "weekly stats are not enough
        there should be overall stats too"): by newcomers paid, then clicks."""
        with self.lock:
            rows = {}
            for p in self.s["payouts"]:
                if p["kind"] == "ref" and (week is None or week_of(p["at"]) == week):
                    rows.setdefault(p["to"], {"address": p["to"], "newcomers": 0, "clicks": 0})["newcomers"] += 1
            for a, c in self._clicks(week).items():
                rows.setdefault(a, {"address": a, "newcomers": 0, "clicks": 0})["clicks"] += c
            return sorted(rows.values(), key=lambda x: (-x["newcomers"], -x["clicks"], x["address"]))

    def stats(self, address, now):
        """{clicks_week, newcomers_week, clicks, newcomers, earned_raw, welcome_raw, rank, rank_all} for `address` — clicks and
        newcomers over all time, earned_raw what its link brought it, welcome_raw what it got as a newcomer itself, rank its
        place on this week's board and rank_all on the all-time one (None: not on it)."""
        with self.lock:
            wk = week_of(now)
            mine = [p for p in self.s["payouts"] if p["to"] == address and p["kind"] == "ref"]
            welcome = sum(p["raw"] for p in self.s["payouts"] if p["to"] == address and p["kind"] == "welcome")
            board = [r["address"] for r in self.leaderboard(wk)]
            ever = [r["address"] for r in self.leaderboard(None)]
            return {"clicks_week": self._clicks(wk).get(address, 0), "newcomers_week": sum(1 for p in mine if week_of(p["at"]) == wk),
                    "clicks": self._clicks(None).get(address, 0), "newcomers": len(mine),
                    "earned_raw": sum(p["raw"] for p in mine), "welcome_raw": welcome,
                    "rank": board.index(address) + 1 if address in board else None,
                    "rank_all": ever.index(address) + 1 if address in ever else None}

    def totals(self):
        """Social proof for the card: {newcomers, referrers, paid_raw} — people who joined through a link, people whose
        link brought someone, and every NADO this program paid (both halves)."""
        with self.lock:
            refs = [p for p in self.s["payouts"] if p["kind"] == "ref"]
            return {"newcomers": len({p.get("referred") for p in refs}), "referrers": len({p["to"] for p in refs}),
                    "paid_raw": sum(p["raw"] for p in self.s["payouts"] if p["kind"] in ("ref", "welcome"))}
