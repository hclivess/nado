"""posts.py — PAY-PER-POST (issue #218; doc/pay-per-post.md): people post about NADO on the socials and are paid NADO from the
faucet, automatically, with a weekly leaderboard, a weekly bonus and a referral bonus.

    "I want you to start a socials dapp where I can load the treasury and people get paid NADO for posting on socials on it.
     There also must be a leaderboard, extra rewards, maybe interlink it with the referral program somehow. This must be fully
     automated and easy for users to use. We had something similar for Bismuth but it was very complicated." (2026-12-06)
    "replace it with faucet, one point of management" · "make sure the implementation is not overcomplicated and is secure"

A user posts, publicly, a post carrying their personal code (code_for) and naming NADO, on a platform the judge reads (Telegram
public channels, Bluesky), and pastes its link in the wallet, which signs {address, url, time} with the account's own key. The
judge reads the post through the platform's official public interface and pays it from the faucet once, after an hour's hold
and a re-read: 1 NADO a post, at most 3 a day per registered identity, inside a daily budget that counts EVERY payout.

PAYOUTS ARE IDEMPOTENT BY CONSTRUCTION: each is one faucet.post_reward(key, addr, amount) call whose key is fixed by WHAT it
pays — one post ("post|<post>"), one week's bonus to one address, one referred identity — so a resend after a crash, a lost
call or a late landing carries the same key, and the contract pays a key at most once. Confirmation is faucet.post_paid(key).

UNKNOWN IS NOT NO (review 2026-12-07): a node or platform that did not answer leaves a submission pending for the next round —
only a definite answer refuses it. Pure logic over a JSON state under one lock; the network is injected. No consensus state.
"""
import base64
import hashlib
import html
import json
import os
import re
import tempfile
import threading

RAW = 10_000_000_000                        # 1 NADO in raw units
POST_MAX_RAW = 100 * RAW                    # the most one faucet.post_reward call pays (execnode/games/faucet.py POST_MAX)
DEFAULTS = {
    "reward_raw": 1 * RAW,                  # a verified post (operator 2026-12-06: "1 NADO a post, cap 3 a day")
    "daily_cap": 3,                         # paid posts per identity per UTC day
    "daily_budget_raw": 30 * RAW,           # EVERY payout in one UTC day — posts, bonuses, referrals (operator: "lower the ceiling to 30")
    "max_age_s": 7 * 86400,                 # a post older than this when submitted is not paid
    "hold_s": 3600,                         # a verified post is re-read and paid this long after verification
    "unknown_give_up_s": 86400,             # a post no one could read for a day (platform down, node down) is refused
    "bonus_share_bps": 1000,                # the weekly bonus: 10 % of the week's POST payouts...
    "bonus_top": 10,                        # ...split among the week's top ten by paid posts
    "ref_bonus_raw": 5 * RAW,               # an identity registered through a poster's referral after their first paid post
    "ref_bonus_weekly_cap": 10,             # referral bonuses per poster per week
    "platforms": {"telegram": True, "bluesky": True},
}
WEEK_S, DAY_S = 7 * 86400, 86400
# THE SIGNED SUBMISSION, word for word (the wallet signs these bytes); `at` keeps a published signature from being replayed.
MESSAGE = "NADO pay-per-post\naddress: {address}\nurl: {url}\nat: {at}"
FRESH_S = 600


class Unknown(Exception):
    """The platform or the node did not give a definite answer — try again next round, never refuse on it."""


def code_for(address: str) -> str:
    """The personal code a post must carry to pay `address`: "NADO-" + 6 base32 characters of blake2b(address). A post with
    someone else's code pays them, never the poster."""
    h = hashlib.blake2b(("nado-post-code|" + str(address)).encode(), digest_size=8).digest()
    return "NADO-" + base64.b32encode(h).decode().rstrip("=")[:6]


def message(address: str, url: str, at: int) -> bytes:
    return MESSAGE.format(address=address, url=url, at=int(at)).encode()


def payout_key(ident: str) -> int:
    """The faucet payout key for `ident` (what is paid): 62 bits of blake2b — the same ident is always the same key."""
    return int.from_bytes(hashlib.blake2b(f"nado-pay-per-post|{ident}".encode(), digest_size=8).digest(), "big") >> 2


def day_of(t) -> int:
    return int(t) // DAY_S


def week_of(t) -> int:
    return int(t) // WEEK_S


# ---- which post a link names (only fixed hosts; the ids are what the judge fetches — no URL from a user is ever fetched) ----
_TG = re.compile(r"^https?://(?:www\.)?t\.me/(?:s/)?([A-Za-z][A-Za-z0-9_]{3,31})/(\d{1,10})/?(?:\?.*)?$")
_BSKY = re.compile(r"^https?://bsky\.app/profile/([A-Za-z0-9._:-]{3,253})/post/([a-z0-9]{8,20})/?(?:\?.*)?$")


def parse_url(url: str):
    """(platform, post id, canonical url) for a post link, or None."""
    url = (url or "").strip()
    m = _TG.match(url)
    if m:
        return "telegram", f"{m.group(1).lower()}/{m.group(2)}", f"https://t.me/{m.group(1)}/{m.group(2)}"
    m = _BSKY.match(url)
    if m:
        return "bluesky", f"{m.group(1).lower()}/{m.group(2)}", f"https://bsky.app/profile/{m.group(1)}/post/{m.group(2)}"
    return None


# ---- reading a post through the platform's official public interface -----------------------------------------------------
# A reader returns {"text", "author", "created" (unix s), "canon"} — canon names the post itself, whatever link reached it — or
# None when the platform says definitely that it is not there (gone, private); it raises Unknown when it got no clear answer.
# `get(url) -> (status, body)`; status 0 = no answer.
def _answer(st):
    if st == 0 or st == 429 or st >= 500:
        raise Unknown(f"status {st}")


def _iso(s):
    from datetime import datetime
    return int(datetime.fromisoformat(str(s).replace("Z", "+00:00")).timestamp())


def read_telegram(post_id: str, get):
    """A PUBLIC channel's post through Telegram's own embed widget. canon = channel/number (a renamed channel's posts are new
    links under a new, unbound handle — the daily cap still bounds them)."""
    chan, num = post_id.split("/")
    st, body = get(f"https://t.me/{chan}/{num}?embed=1&mode=tme")
    _answer(st)
    if st != 200 or "tgme_widget_message_error" in body:
        return None
    m = re.search(r'<div class="tgme_widget_message_text[^"]*"[^>]*>(.*?)</div>', body, re.S)
    t = re.search(r'<time[^>]*datetime="([^"]+)"', body)
    if not m or not t:
        return None
    try:
        created = _iso(t.group(1))
    except ValueError:
        return None
    return {"text": html.unescape(re.sub(r"<[^>]+>", " ", m.group(1))).strip(), "author": chan.lower(), "created": created,
            "canon": f"telegram:{chan.lower()}/{num}"}


def read_bluesky(post_id: str, get):
    """Through Bluesky's public AppView API (no account). canon = the author's DID + record key, so the handle form and the
    DID form of one link are one post."""
    handle, rkey = post_id.split("/")
    did = handle
    if not handle.startswith("did:"):
        st, body = get(f"https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle={handle}")
        _answer(st)
        if st != 200:
            return None
        try:
            did = (json.loads(body) or {}).get("did")
        except ValueError:
            raise Unknown("resolveHandle answered no JSON")
        if not isinstance(did, str) or not did.startswith("did:"):
            return None
    st, body = get(f"https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=at://{did}/app.bsky.feed.post/{rkey}&depth=0")
    _answer(st)
    if st != 200:
        return None
    try:
        post = ((json.loads(body) or {}).get("thread") or {}).get("post") or {}
    except ValueError:
        raise Unknown("getPostThread answered no JSON")
    rec = post.get("record") or {}
    text, made = rec.get("text"), rec.get("createdAt")
    if not isinstance(text, str) or not text or not isinstance(made, str):
        return None
    try:
        created = _iso(made)
    except ValueError:
        return None
    return {"text": text, "author": did, "created": created, "canon": f"bluesky:{did}/{rkey}"}


def read_post(platform, post_id, get, cfg):
    if not (cfg.get("platforms") or {}).get(platform):
        return None
    return {"telegram": read_telegram, "bluesky": read_bluesky}[platform](post_id, get)


_CODE = re.compile(r"NADO-[A-Z2-7]{6}", re.I)


def mentions_nado(text: str) -> bool:
    """The post names NADO — the word or nadochain.com; the personal code itself does not count (it begins "NADO-")."""
    return bool(re.search(r"\bnado\b|nadochain\.com", _CODE.sub(" ", text or ""), re.I))


# ---- the book -----------------------------------------------------------------------------------------------------------
class Book:
    """The judge's state, JSON at `path`, written atomically (a unique temp file, fsync, replace). EVERY read and write holds
    the lock: the HTTP handlers and the payout round run in different threads."""

    def __init__(self, path, cfg=None):
        self.path, self.lock = path, threading.RLock()
        self.cfg = dict(DEFAULTS, **(cfg or {}))
        self.cfg["platforms"] = {p: bool((self.cfg.get("platforms") or {}).get(p)) for p in DEFAULTS["platforms"]}
        self.s = {"subs": {}, "handles": {}, "payouts": [], "weeks_paid": [], "ref_paid": {}, "first_paid": {}}
        if path and os.path.exists(path):
            with open(path) as f:
                self.s.update(json.load(f))
        # A STATE FROM BEFORE ONE-CALL-PER-PAYOUT (2026-12-07) held grouped payouts with numbered chunks: each chunk becomes
        # its own payout under its OWN contract key (kept as it was — the contract knows it by that), confirmed as any other.
        flat = []
        for p in self.s["payouts"]:
            if "chunks" not in p:
                flat.append(p)
                continue
            for c in p["chunks"]:
                flat.append({"kind": p["kind"], "ident": f"legacy|{c['key']}", "key": int(c["key"]), "to": p["to"], "raw": int(c["amount"]),
                             "txid": c.get("txid", ""), "at": p["at"], "height": p.get("height"), "confirmed": False})
        self.s["payouts"] = flat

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

    # -- submitting ---------------------------------------------------------------------------------------------------------
    def submit(self, address, url, now):
        """Record a signed submission (the caller verified the signature and the identity). (code, record): "" when recorded;
        "url" (not a post link the judge reads), "platform" (off), "dup" (this post is already someone's live submission).
        A REFUSED submission does not hold its post: anyone can submit it again (the review's front-running case — a stranger
        submitting your post first, getting it refused, used to lock you out with "dup")."""
        p = parse_url(url)
        if not p:
            return "url", None
        platform, pid, canon_url = p
        if not self.cfg["platforms"].get(platform):
            return "platform", None
        key = f"{platform}:{pid}"
        with self.lock:
            old = self.s["subs"].get(key)
            if old and old["status"] != "refused":
                return "dup", dict(old)
            rec = {"key": key, "platform": platform, "url": canon_url, "address": address, "status": "pending", "reason": "",
                   "at": int(now), "reward_raw": 0, "author": "", "canon": "", "verified_at": 0}
            self.s["subs"][key] = rec
            self.save()
            return "", dict(rec)

    def due(self):
        with self.lock:
            return [dict(r) for r in self.s["subs"].values() if r["status"] == "pending"]

    def _spent_today(self, now):
        """EVERY payout counted on its UTC day: post rewards by their verification day, bonuses and referrals by payment day."""
        d = day_of(now)
        posts = sum(r["reward_raw"] for r in self.s["subs"].values() if r["status"] in ("verified", "paid") and day_of(r["verified_at"]) == d)
        other = sum(p["raw"] for p in self.s["payouts"] if p["kind"] != "post" and day_of(p["at"]) == d)
        return posts + other

    def _paid_today(self, address, now):
        d = day_of(now)
        return sum(1 for r in self.s["subs"].values() if r["address"] == address and r["status"] in ("verified", "paid")
                   and day_of(r["verified_at"]) == d)

    def judge(self, key, post, now, registered):
        """Decide the pending submission `key` from the post as read and whether its address is a registered identity. Every
        outcome is FINAL (verified, or refused with a reason) — the caller keeps a submission pending only when it got no
        definite answer (Unknown). Over the cap or the budget is refused, not deferred: a deferred backlog let a few
        identities bank posts and take each new day's whole budget (review 2026-12-07)."""
        with self.lock:
            rec = self.s["subs"].get(key)
            if not rec or rec["status"] != "pending":
                return None
            why = ""
            if not registered:
                why = "unregistered"
            elif post is None:
                why = "unreadable"
            elif code_for(rec["address"]).lower() not in post["text"].lower():
                why = "nocode"
            elif not mentions_nado(post["text"]):
                why = "nonado"
            elif post["created"] < rec["at"] - self.cfg["max_age_s"] or post["created"] > now + 300:
                why = "old"
            elif any(o is not rec and o.get("canon") == post["canon"] and o["status"] in ("verified", "paid") for o in self.s["subs"].values()):
                why = "dup"                                   # one post, reached by another link form, already paid
            elif self.s["handles"].get(f"{rec['platform']}:{post['author']}", rec["address"]) != rec["address"]:
                why = "handle"
            elif self._paid_today(rec["address"], now) >= self.cfg["daily_cap"]:
                why = "cap"
            elif self._spent_today(now) + self.cfg["reward_raw"] > self.cfg["daily_budget_raw"]:
                why = "budget"
            if post is not None:
                rec["author"], rec["canon"] = post["author"], post["canon"]
            if why:
                rec["status"], rec["reason"] = "refused", why
            else:
                rec["status"], rec["reward_raw"], rec["verified_at"] = "verified", self.cfg["reward_raw"], int(now)
                self.s["handles"].setdefault(f"{rec['platform']}:{post['author']}", rec["address"])
            self.save()
            return why

    def give_up(self, key, now):
        """A submission nobody could read for unknown_give_up_s is refused "unreadable" (it can be submitted again)."""
        with self.lock:
            rec = self.s["subs"].get(key)
            if rec and rec["status"] == "pending" and now - rec["at"] >= self.cfg["unknown_give_up_s"]:
                rec["status"], rec["reason"] = "refused", "unreadable"
                self.save()

    # -- paying ----------------------------------------------------------------------------------------------------------------
    def payable(self, now):
        with self.lock:
            return [dict(r) for r in self.s["subs"].values() if r["status"] == "verified" and now - r["verified_at"] >= self.cfg["hold_s"]]

    def gone(self, key):
        """The post was deleted before payday: not paid (its owner may post again)."""
        with self.lock:
            rec = self.s["subs"].get(key)
            if rec and rec["status"] == "verified":
                rec["status"], rec["reason"] = "refused", "deleted"
                self.save()

    def paid(self, kind, ident, to, raw, txid, now, height, sub=None, **extra):
        """Record a faucet call sent for `ident` (payout_key(ident) is its contract key)."""
        with self.lock:
            self.s["payouts"].append(dict({"kind": kind, "ident": ident, "key": payout_key(ident), "to": to, "raw": int(raw),
                                           "txid": txid or "", "at": int(now), "height": height, "confirmed": False}, **extra))
            if sub:
                rec = self.s["subs"].get(sub)
                if rec and rec["status"] == "verified":
                    rec["status"] = "paid"
                    self.s["first_paid"].setdefault(rec["address"], {"at": int(now), "height": height})
            self.save()

    def unconfirmed(self, tip, settle=60):
        """Payouts whose call's landing window is over (a call lands by its height + 25) and not yet confirmed by the faucet."""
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

    # -- the leaderboard, the weekly bonus, the referral bonus -------------------------------------------------------------------
    def leaderboard(self, week):
        """[{address, posts, earned_raw}] for `week`, by paid posts, then who got there first."""
        with self.lock:
            rows = {}
            for r in self.s["subs"].values():
                if r["status"] in ("verified", "paid") and week_of(r["verified_at"]) == week:
                    x = rows.setdefault(r["address"], {"address": r["address"], "posts": 0, "earned_raw": 0, "first": r["verified_at"]})
                    x["posts"] += 1
                    x["earned_raw"] += r["reward_raw"]
                    x["first"] = min(x["first"], r["verified_at"])
            for p in self.s["payouts"]:
                if p["kind"] != "post" and week_of(p["at"]) == week and p["to"] in rows:
                    rows[p["to"]]["earned_raw"] += p["raw"]
            out = sorted(rows.values(), key=lambda x: (-x["posts"], x["first"]))
            for x in out:
                x.pop("first")
            return out

    def bonus_pool(self, week):
        """bonus_share of the week's POST rewards only (a bonus never feeds the next week's pool)."""
        with self.lock:
            posts = sum(r["reward_raw"] for r in self.s["subs"].values() if r["status"] in ("verified", "paid") and week_of(r["verified_at"]) == week)
            return posts * self.cfg["bonus_share_bps"] // 10000

    def week_bonus(self, week):
        """[(address, raw)] for a CLOSED week: the pool split among the top bonus_top in proportion to their paid posts."""
        pool, top = self.bonus_pool(week), self.leaderboard(week)[: self.cfg["bonus_top"]]
        n = sum(x["posts"] for x in top)
        if not pool or not n:
            return []
        parts = [[x["address"], pool * x["posts"] // n] for x in top]
        parts[0][1] += pool - sum(v for _, v in parts)
        return [(a, min(v, POST_MAX_RAW)) for a, v in parts if v > 0]       # one call each, within the contract's cap

    def weeks_to_bonus(self, now):
        with self.lock:
            weeks = {week_of(r["verified_at"]) for r in self.s["subs"].values() if r["status"] == "paid"}
            return sorted(w for w in weeks if w < week_of(now) and w not in self.s["weeks_paid"])

    def week_done(self, week):
        with self.lock:
            if week not in self.s["weeks_paid"]:
                self.s["weeks_paid"].append(week)
                self.save()

    def ref_bonuses(self, poster, referred, now):
        """Referred addresses ([{address, since_height}] from the node's /referrals) that earn `poster` the bonus now: registered
        at or after the poster's first paid post, never paid before, within the poster's weekly cap AND the day's budget."""
        with self.lock:
            fp = self.s["first_paid"].get(poster)
            if not fp or fp.get("height") is None:
                return []
            wk = week_of(now)
            done = sum(1 for p in self.s["payouts"] if p["kind"] == "ref" and p["to"] == poster and week_of(p["at"]) == wk)
            room = min(self.cfg["ref_bonus_weekly_cap"] - done,
                       (self.cfg["daily_budget_raw"] - self._spent_today(now)) // max(1, self.cfg["ref_bonus_raw"]))
            out = []
            for r in referred:
                a = r.get("address") if isinstance(r, dict) else None
                if len(out) >= room:
                    break
                if isinstance(a, str) and a not in self.s["ref_paid"] and int(r.get("since_height") or 0) >= int(fp["height"]):
                    out.append(a)
            return out

    def ref_mark(self, referred):
        with self.lock:
            self.s["ref_paid"][referred] = True
            self.save()

    # -- what the wallet shows ----------------------------------------------------------------------------------------------------
    def mine(self, address):
        with self.lock:
            keep = ("platform", "url", "status", "reason", "reward_raw", "at")
            return sorted(({k: r[k] for k in keep} for r in self.s["subs"].values() if r["address"] == address), key=lambda r: -r["at"])

    def paid_today(self, address, now):
        with self.lock:
            return self._paid_today(address, now)

    def totals(self):
        with self.lock:
            paid = [r for r in self.s["subs"].values() if r["status"] == "paid"]
            return {"paid_raw": sum(p["raw"] for p in self.s["payouts"]), "posts_paid": len(paid), "people": len({r["address"] for r in paid})}
