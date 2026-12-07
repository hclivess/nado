"""posts.py — PAY-PER-POST (issue #218; operator 2026-12-06): people post about NADO on the socials and are paid in NADO from a
pool the operator loads, fully automatically, with a weekly leaderboard, bonuses, and a tie-in to the referral program.

    "I want you to start a socials dapp where I can load the treasury and people get paid NADO for posting on socials on it.
     There also must be a leaderboard, extra rewards, maybe interlink it with the referral program somehow. This must be fully
     automated and easy for users to use. We had something similar for Bismuth but it was very complicated."

HOW IT WORKS, for a user (all of it inside the wallet — doc/pay-per-post.md):
  1. the wallet shows a PERSONAL CODE (code_for(address): "NADO-" + six base32 characters of the address's hash) and a
     ready-made post — the code, a line about NADO and the user's own invite link;
  2. they post it, publicly, on a platform the judge can read (Telegram public channels and Bluesky from launch; X and Reddit
     as soon as the operator puts their official API keys in the config);
  3. they paste the post's link into the wallet, which signs {address, url, time} with the account's own key (any scheme);
  4. the judge reads the post through the platform's OFFICIAL public interface and pays when it is public, recent, carries
     their code and names NADO — once per post, at most `daily_cap` posts per identity per day, a handle bound to one
     address. Payment comes FROM THE FAUCET (faucet.post_reward, operator 2026-12-07: "one point of management") into
     the payee's "Playable" balance, seen on chain.
  Extra rewards: a weekly bonus pool (`bonus_share` of the week's post payouts) split among the leaderboard's top
  `bonus_top`, and `ref_bonus` for every identity that registers through the poster's referral after their first paid post
  (on top of the referral tree's own share — protocol.py "THE REFERRAL TREE").

WHAT KEEPS IT HONEST: a payee must be a REGISTERED identity (device-attested — one device, one identity), the code ties a post
to its payee (copying someone's code only pays THEM), a post is paid once and is re-read just before paying (a deleted post
is not paid), a social handle binds to the first address it paid, and the operator's daily budget caps the spend.

Pure logic over a JSON state; the network (platform reads, node reads, sending a payout) is injected, so every rule is tested
without the web (tests/test_pay_per_post_pays_verified_posts_once_and_caps_every_identity.py). No consensus state is
touched: it is a job beside the node, like the reimbursement site.
"""
import base64
import hashlib
import html
import json
import os
import re
import threading

RAW = 10_000_000_000                        # 1 NADO in raw units
DEFAULTS = {
    "reward_raw": 1 * RAW,                  # a verified post (operator 2026-12-06: "1 NADO a post, cap 3 a day")
    "daily_cap": 3,                         # paid posts per identity per UTC day
    "daily_budget_raw": 30 * RAW,           # all post payouts in one UTC day (operator 2026-12-07: "lower the ceiling to 30" — the faucet is shared with game prizes)
    "max_age_s": 7 * 86400,                 # a post older than this when submitted is not paid
    "hold_s": 3600,                         # a verified post is re-read and paid this long after verification
    "bonus_share_bps": 1000,                # the weekly bonus pool: 10 % of the week's post payouts...
    "bonus_top": 10,                        # ...split among the week's top ten by paid posts
    "ref_bonus_raw": 5 * RAW,               # an identity registered through a poster's referral after their first paid post
    "ref_bonus_weekly_cap": 10,             # referral bonuses per poster per week
    "platforms": {"telegram": True, "bluesky": True, "x": False, "reddit": False},
    "x_bearer": "", "reddit_client_id": "", "reddit_client_secret": "",
}
# THE FAUCET PAYS (operator 2026-12-07: "replace it with faucet, one point of management"): every payout is a call
# faucet.post_reward(key, addr, amount) signed by the judge's key — the faucet's balance is the pool. A payout's KEY comes
# from what it pays (payout_key), so a retry after a lost call carries the same key and the contract pays it at most once;
# a sum over POST_MAX_RAW (the contract's per-call cap, execnode/games/faucet.POST_MAX) goes as numbered chunks.
POST_MAX_RAW = 100 * RAW


def payout_key(ident: str, chunk: int) -> int:
    """The faucet's payout key for chunk `chunk` of the payout named `ident` (e.g. "post|<addr>|<post keys>"): 62 bits of
    blake2b — the same ident always gives the same key, so it can only ever be paid once."""
    h = hashlib.blake2b(f"nado-pay-per-post|{ident}|{int(chunk)}".encode(), digest_size=8).digest()
    return int.from_bytes(h, "big") >> 2


def chunks_of(raw: int):
    """`raw` as amounts of at most POST_MAX_RAW, in order."""
    out, left = [], int(raw)
    while left > 0:
        out.append(min(left, POST_MAX_RAW))
        left -= out[-1]
    return out


WEEK_S = 7 * 86400
DAY_S = 86400
# THE SIGNED SUBMISSION, word for word: the wallet signs the bytes of this text with the account's key. `at` keeps a
# published signature from being replayed later (it is taken within FRESH_S of its own time).
MESSAGE = "NADO pay-per-post\naddress: {address}\nurl: {url}\nat: {at}"
FRESH_S = 600


def code_for(address: str) -> str:
    """The personal code a post must carry to pay `address`: "NADO-" + 6 base32 characters of blake2b(address). Stable,
    public, typable; a post with someone else's code pays them, never the poster."""
    h = hashlib.blake2b(("nado-post-code|" + str(address)).encode(), digest_size=8).digest()
    return "NADO-" + base64.b32encode(h).decode().rstrip("=")[:6]


def message(address: str, url: str, at: int) -> bytes:
    return MESSAGE.format(address=address, url=url, at=int(at)).encode()


def nado(raw: int) -> str:
    s = f"{int(raw) // RAW}.{int(raw) % RAW:010d}".rstrip("0").rstrip(".")
    return s


# ---- which post a link names ---------------------------------------------------------------------------------------
_TG = re.compile(r"^https?://(?:www\.)?t\.me/(?:s/)?([A-Za-z][A-Za-z0-9_]{3,31})/(\d{1,10})/?(?:\?.*)?$")
_BSKY = re.compile(r"^https?://bsky\.app/profile/([A-Za-z0-9._:-]{3,253})/post/([a-z0-9]{8,20})/?(?:\?.*)?$")
_X = re.compile(r"^https?://(?:www\.|mobile\.)?(?:x|twitter)\.com/([A-Za-z0-9_]{1,15})/status/(\d{5,25})/?(?:\?.*)?$")
_RD = re.compile(r"^https?://(?:www\.|old\.)?reddit\.com/r/([A-Za-z0-9_]{2,21})/comments/([a-z0-9]{4,10})(?:/[^?#]*)?/?(?:\?.*)?$")


def parse_url(url: str):
    """(platform, post id, canonical url) for a post link, or None. The id is the platform's own — the dedup key."""
    url = (url or "").strip()
    m = _TG.match(url)
    if m:
        return "telegram", f"{m.group(1).lower()}/{m.group(2)}", f"https://t.me/{m.group(1)}/{m.group(2)}"
    m = _BSKY.match(url)
    if m:
        return "bluesky", f"{m.group(1).lower()}/{m.group(2)}", f"https://bsky.app/profile/{m.group(1)}/post/{m.group(2)}"
    m = _X.match(url)
    if m:
        return "x", m.group(2), f"https://x.com/{m.group(1)}/status/{m.group(2)}"
    m = _RD.match(url)
    if m:
        return "reddit", m.group(2), f"https://www.reddit.com/r/{m.group(1)}/comments/{m.group(2)}/"
    return None


# ---- reading a post through the platform's official public interface ------------------------------------------------
# Each reader returns {"text", "author", "created" (unix s), "engagement"} or None (gone, private, unreadable). `get` is
# injected: get(url, headers=None) -> (status, body str).
def _strip_tags(s: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", " ", s or "")).strip()


def read_telegram(post_id: str, get):
    """A PUBLIC channel's post through Telegram's own embed (the widget Telegram publishes for embedding posts)."""
    chan, num = post_id.split("/")
    st, body = get(f"https://t.me/{chan}/{num}?embed=1&mode=tme")
    if st != 200 or "tgme_widget_message_error" in body:
        return None
    m = re.search(r'<div class="tgme_widget_message_text[^"]*"[^>]*>(.*?)</div>', body, re.S)
    t = re.search(r'<time[^>]*datetime="([^"]+)"', body)
    if not m or not t:
        return None
    from datetime import datetime
    try:
        created = int(datetime.fromisoformat(t.group(1).replace("Z", "+00:00")).timestamp())
    except ValueError:
        return None
    v = re.search(r'tgme_widget_message_views">([\d.,KkMm]+)<', body)
    views = 0
    if v:
        s = v.group(1).replace(",", "")
        mult = 1000 if s[-1] in "Kk" else 1_000_000 if s[-1] in "Mm" else 1
        try:
            views = int(float(s.rstrip("KkMm")) * mult)
        except ValueError:
            views = 0
    return {"text": _strip_tags(m.group(1)), "author": chan.lower(), "created": created, "engagement": views // 100}


def read_bluesky(post_id: str, get):
    """Through Bluesky's public AppView API (no account): resolve the handle, read the post thread."""
    handle, rkey = post_id.split("/")
    did = handle
    if not handle.startswith("did:"):
        st, body = get(f"https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle={handle}")
        if st != 200:
            return None
        did = (json.loads(body) or {}).get("did")
        if not did:
            return None
    st, body = get(f"https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=at://{did}/app.bsky.feed.post/{rkey}&depth=0")
    if st != 200:
        return None
    post = ((json.loads(body) or {}).get("thread") or {}).get("post") or {}
    rec = post.get("record") or {}
    if not rec.get("text") or not rec.get("createdAt"):
        return None
    from datetime import datetime
    try:
        created = int(datetime.fromisoformat(rec["createdAt"].replace("Z", "+00:00")).timestamp())
    except ValueError:
        return None
    return {"text": rec["text"], "author": ((post.get("author") or {}).get("did") or did), "created": created,
            "engagement": int(post.get("likeCount", 0)) + 2 * int(post.get("repostCount", 0))}


def read_x(post_id: str, get, cfg):
    """X's official API v2 (needs the operator's bearer token in the config; off without it)."""
    if not cfg.get("x_bearer"):
        return None
    st, body = get(f"https://api.x.com/2/tweets/{post_id}?expansions=author_id&tweet.fields=created_at,public_metrics",
                   {"Authorization": "Bearer " + cfg["x_bearer"]})
    if st != 200:
        return None
    j = json.loads(body) or {}
    d = j.get("data") or {}
    if not d.get("text"):
        return None
    from datetime import datetime
    created = int(datetime.fromisoformat(d["created_at"].replace("Z", "+00:00")).timestamp())
    pm = d.get("public_metrics") or {}
    return {"text": d["text"], "author": str(d.get("author_id")), "created": created,
            "engagement": int(pm.get("like_count", 0)) + 2 * int(pm.get("retweet_count", 0))}


def read_reddit(post_id: str, get, cfg, token=None):
    """Reddit's official API (needs the operator's app credentials; off without them). `token`: a bearer token."""
    if not (cfg.get("reddit_client_id") and cfg.get("reddit_client_secret")) or not token:
        return None
    st, body = get(f"https://oauth.reddit.com/api/info?id=t3_{post_id}", {"Authorization": "Bearer " + token, "User-Agent": "nado-pay-per-post/1"})
    if st != 200:
        return None
    kids = (((json.loads(body) or {}).get("data") or {}).get("children") or [])
    if not kids:
        return None
    d = kids[0].get("data") or {}
    if d.get("removed_by_category") or d.get("author") in (None, "[deleted]"):
        return None
    return {"text": (d.get("title") or "") + "\n" + (d.get("selftext") or ""), "author": d["author"].lower(),
            "created": int(d.get("created_utc", 0)), "engagement": int(d.get("score", 0))}


def read_post(platform, post_id, get, cfg, reddit_token=None):
    if not (cfg.get("platforms") or {}).get(platform):
        return None
    if platform == "telegram":
        return read_telegram(post_id, get)
    if platform == "bluesky":
        return read_bluesky(post_id, get)
    if platform == "x":
        return read_x(post_id, get, cfg)
    if platform == "reddit":
        return read_reddit(post_id, get, cfg, reddit_token)
    return None


_CODE = re.compile(r"NADO-[A-Z2-7]{6}", re.I)


def mentions_nado(text: str) -> bool:
    """The post names NADO — the personal code itself does not count (it begins "NADO-": a post saying only "<code> some other
    coin" was paid until the test caught it)."""
    return bool(re.search(r"\bnado\b|nadochain\.com", _CODE.sub(" ", text or ""), re.I))


# ---- the judgement ---------------------------------------------------------------------------------------------------
def day_of(t) -> int:
    return int(t) // DAY_S


def week_of(t) -> int:
    return int(t) // WEEK_S


class Book:
    """The judge's state, kept as JSON at `path` and written atomically: every submission (keyed platform:post id), the
    handle bindings, the payouts, the bonuses paid. One instance per process; methods hold the lock."""

    def __init__(self, path, cfg=None):
        self.path, self.lock = path, threading.RLock()
        self.cfg = dict(DEFAULTS, **(cfg or {}))
        self.cfg["platforms"] = dict(DEFAULTS["platforms"], **((cfg or {}).get("platforms") or {}))
        self.s = {"subs": {}, "handles": {}, "payouts": [], "weeks_paid": [], "ref_paid": {}, "first_paid": {}}
        if path and os.path.exists(path):
            with open(path) as f:
                self.s.update(json.load(f))

    def save(self):
        if not self.path:
            return
        tmp = self.path + ".tmp"
        with open(tmp, "w") as f:
            json.dump(self.s, f, sort_keys=True)
        os.replace(tmp, self.path)

    # -- submitting -----------------------------------------------------------------------------------------------------
    def submit(self, address, url, now):
        """Record a signed submission (the caller verified the signature and that `address` is registered). Returns
        (code, record): code "" when recorded, else why not — "url" (not a post link the judge reads), "platform" (that
        platform is off), "dup" (this post was submitted already)."""
        p = parse_url(url)
        if not p:
            return "url", None
        platform, pid, canon = p
        if not self.cfg["platforms"].get(platform):
            return "platform", None
        key = f"{platform}:{pid}"
        with self.lock:
            if key in self.s["subs"]:
                return "dup", self.s["subs"][key]
            rec = {"key": key, "platform": platform, "url": canon, "address": address, "status": "pending", "at": int(now),
                   "reason": "", "reward_raw": 0, "author": "", "engagement": 0, "verified_at": 0, "txid": ""}
            self.s["subs"][key] = rec
            self.save()
            return "", rec

    def paid_today(self, address, now) -> int:
        d = day_of(now)
        return sum(1 for r in self.s["subs"].values() if r["address"] == address and r["status"] in ("verified", "paid")
                   and day_of(r["verified_at"]) == d)

    def spent_today(self, now) -> int:
        d = day_of(now)
        return sum(r["reward_raw"] for r in self.s["subs"].values() if r["status"] in ("verified", "paid") and day_of(r["verified_at"]) == d)

    def judge(self, rec, post, now, registered):
        """Decide one pending submission from the post as read (`post` None = unreadable) and whether its address is a
        registered identity. Sets status verified (reward set, paid after hold_s) or refused with a reason code."""
        code = code_for(rec["address"])
        why = ""
        if not registered:
            why = "unregistered"
        elif post is None:
            why = "unreadable"
        elif code.lower() not in (post["text"] or "").lower():
            why = "nocode"
        elif not mentions_nado(post["text"]):
            why = "nonado"
        elif post["created"] < rec["at"] - self.cfg["max_age_s"] or post["created"] > now + 300:
            why = "old"
        else:
            hk = f"{rec['platform']}:{post['author']}"
            owner = self.s["handles"].get(hk)
            if owner and owner != rec["address"]:
                why = "handle"
            elif self.paid_today(rec["address"], now) >= self.cfg["daily_cap"]:
                why = "cap"
            elif self.spent_today(now) + self.cfg["reward_raw"] > self.cfg["daily_budget_raw"]:
                why = "budget"
        with self.lock:
            rec["author"] = (post or {}).get("author", "") or ""
            rec["engagement"] = int((post or {}).get("engagement", 0))
            if why:
                # a CAP or BUDGET refusal is retried another day; everything else is final
                rec["status"], rec["reason"] = ("pending" if why in ("cap", "budget") else "refused"), why
                if why in ("cap", "budget"):
                    rec["retry_day"] = day_of(now) + 1
            else:
                rec["status"], rec["reason"], rec["reward_raw"], rec["verified_at"] = "verified", "", self.cfg["reward_raw"], int(now)
                self.s["handles"].setdefault(f"{rec['platform']}:{rec['author']}", rec["address"])
            self.save()
        return why

    def due(self, now):
        """Pending submissions to judge now (a cap/budget refusal waits for its retry day)."""
        return [r for r in self.s["subs"].values() if r["status"] == "pending" and r.get("retry_day", 0) <= day_of(now)]

    def payable(self, now):
        """Verified posts past their hold, unpaid — to be re-read and paid."""
        return [r for r in self.s["subs"].values() if r["status"] == "verified" and now - r["verified_at"] >= self.cfg["hold_s"]]

    def _payout(self, kind, to, raw, chunks, now, height, **extra):
        p = dict({"kind": kind, "at": int(now), "to": to, "raw": int(raw), "height": height, "chunks": chunks}, **extra)
        self.s["payouts"].append(p)
        return p

    def mark_paid(self, recs, chunks, now, height=None):
        """The posts in `recs` were sent as faucet calls `chunks` ([{key, amount, txid}]) at `height`."""
        with self.lock:
            for r in recs:
                r["status"], r["txid"] = "paid", (chunks[0]["txid"] if chunks else "")
                self.s["first_paid"].setdefault(r["address"], {"at": int(now), "height": height})
            self._payout("post", recs[0]["address"], sum(r["reward_raw"] for r in recs), chunks, now, height, keys=[r["key"] for r in recs])
            self.save()

    def unconfirmed(self, tip, settle=60):
        """Payouts not yet confirmed whose calls' landing window is over (sent at `height`, a call lands by height + 25) —
        each chunk is then looked up with faucet.post_paid (reconcile)."""
        return [p for p in self.s["payouts"] if not p.get("confirmed") and p.get("height") is not None and tip >= int(p["height"]) + settle]

    def reconcile(self, payout, paid, tip):
        """`paid`: {chunk key: faucet.post_paid(key) == 1}. All paid -> confirmed. Otherwise returns the unpaid chunks,
        to be sent again WITH THE SAME KEYS (the contract pays a key once, so a late original and its resend cannot both
        pay); the payout's height moves to `tip` so it is looked up again after the new window."""
        with self.lock:
            unpaid = [c for c in payout["chunks"] if not paid.get(c["key"])]
            if not unpaid:
                payout["confirmed"] = True
            else:
                payout["height"] = int(tip)
                payout["resends"] = int(payout.get("resends", 0)) + 1
            self.save()
            return unpaid

    def mark_gone(self, rec):
        with self.lock:
            rec["status"], rec["reason"] = "refused", "deleted"
            self.save()

    # -- the leaderboard and the weekly bonus ---------------------------------------------------------------------------
    def leaderboard(self, week):
        """[{address, posts, engagement, earned_raw}] for `week`, ranked by paid posts, then engagement, then who got there
        first. A post counts in the week it was verified."""
        rows = {}
        for r in self.s["subs"].values():
            if r["status"] in ("verified", "paid") and week_of(r["verified_at"]) == week:
                x = rows.setdefault(r["address"], {"address": r["address"], "posts": 0, "engagement": 0, "earned_raw": 0, "first": r["verified_at"]})
                x["posts"] += 1
                x["engagement"] += r["engagement"]
                x["earned_raw"] += r["reward_raw"]
                x["first"] = min(x["first"], r["verified_at"])
        for p in self.s["payouts"]:
            if p["kind"] in ("bonus", "ref") and week_of(p["at"]) == week and p["to"] in rows:
                rows[p["to"]]["earned_raw"] += p["raw"]
        out = sorted(rows.values(), key=lambda x: (-x["posts"], -x["engagement"], x["first"]))
        for x in out:
            x.pop("first", None)
        return out

    def week_bonus(self, week):
        """The bonus split for a CLOSED week: [(address, raw)] — bonus_share of its post payouts, split among the top
        bonus_top in proportion to their paid posts (integer raw, the remainder to the first)."""
        board = self.leaderboard(week)
        pool = sum(x["earned_raw"] for x in board) * self.cfg["bonus_share_bps"] // 10000
        top = board[: self.cfg["bonus_top"]]
        n = sum(x["posts"] for x in top)
        if not pool or not n:
            return []
        parts = [(x["address"], pool * x["posts"] // n) for x in top]
        rem = pool - sum(v for _, v in parts)
        if parts:
            parts[0] = (parts[0][0], parts[0][1] + rem)
        return [(a, v) for a, v in parts if v > 0]

    def weeks_to_bonus(self, now):
        """Closed weeks with paid posts whose bonus has not been paid."""
        cur = week_of(now)
        weeks = {week_of(r["verified_at"]) for r in self.s["subs"].values() if r["status"] == "paid"}
        return sorted(w for w in weeks if w < cur and w not in self.s["weeks_paid"])

    def mark_week(self, week, payouts, now, height=None):
        """`payouts`: [(addr, raw, chunks)] sent for closed `week`'s bonus."""
        with self.lock:
            self.s["weeks_paid"].append(week)
            for addr, raw, chunks in payouts:
                self._payout("bonus", addr, raw, chunks, now, height, week=week)
            self.save()

    # -- the referral tie-in ----------------------------------------------------------------------------------------------
    def ref_bonuses(self, poster, referred, now):
        """[(referred address)] that earn `poster` a referral bonus now: referred identities (from the node's /referrals —
        [{address, since_height}]) that registered at or after the poster's first paid post, not paid before, within the
        weekly cap."""
        fp = self.s["first_paid"].get(poster)
        if not fp or fp.get("height") is None:
            return []
        wk = week_of(now)
        # (referrals, not payout records: one payout covers several — counting records let the cap pay past itself)
        done_this_week = sum(len(p.get("referred") or []) for p in self.s["payouts"]
                             if p["kind"] == "ref" and p["to"] == poster and week_of(p["at"]) == wk)
        room = max(0, self.cfg["ref_bonus_weekly_cap"] - done_this_week)
        out = []
        for r in referred:
            a = r.get("address")
            if not a or a in self.s["ref_paid"] or int(r.get("since_height") or 0) < int(fp["height"]):
                continue
            if len(out) >= room:
                break
            out.append(a)
        return out

    def mark_ref(self, poster, referred_addrs, chunks, now, height=None):
        with self.lock:
            for a in referred_addrs:
                self.s["ref_paid"][a] = poster
            self._payout("ref", poster, self.cfg["ref_bonus_raw"] * len(referred_addrs), chunks, now, height, referred=list(referred_addrs))
            self.save()

    # -- what the wallet shows ----------------------------------------------------------------------------------------------
    def mine(self, address):
        return sorted((dict(r) for r in self.s["subs"].values() if r["address"] == address), key=lambda r: -r["at"])

    def totals(self):
        paid = sum(p["raw"] for p in self.s["payouts"])
        return {"paid_raw": paid, "posts_paid": sum(1 for r in self.s["subs"].values() if r["status"] == "paid"),
                "people": len({r["address"] for r in self.s["subs"].values() if r["status"] == "paid"})}
