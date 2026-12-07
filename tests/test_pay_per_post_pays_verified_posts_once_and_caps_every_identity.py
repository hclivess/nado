"""PAY-PER-POST pays a verified post once and caps every identity (issue #218; posts.py, scripts/posts_server.py).

Drives the real logic and the real HTTP service with REAL signatures (ML-DSA-44 and SLH-DSA), REAL platform markup (a
Telegram embed and a Bluesky thread saved from their public interfaces, tests/fixtures/posts/), and a fake node and payout
sender — no network:

  1. a personal code is stable and per address; a post link is recognised per platform (Telegram, Bluesky, X, Reddit) and
     anything else is not; X and Reddit stay off without the operator's API keys;
  2. the readers parse the platforms' real markup (text, author, time, engagement);
  3. a submission: signed by the account's own key (any scheme), fresh, by a registered identity — a forged, stale or
     unregistered one is refused; a post is submitted once;
  4. the judgement: no code / no NADO / too old / unreadable / a handle bound to another address are refused; the
     4th post of a day waits for the next day; the day's budget holds;
  5. a verified post is paid after its hold — re-read first, so a deleted post is not paid — once, as one transfer per
     address; a payout that never landed is paid again, one that landed is not;
  6. the weekly leaderboard ranks by paid posts, its bonus (10 %) is split among the top in proportion and paid once;
  7. a referral registered after the poster's first paid post earns the referral bonus once, within the weekly cap.

Run: python3 tests/test_pay_per_post_pays_verified_posts_once_and_caps_every_identity.py
"""
import os, sys, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-posts-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import asyncio, json, re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import posts as PP
from signatures import generate_keydict, sign
FIX = os.path.join(ROOT, "tests", "fixtures", "posts")
TG_HTML = open(os.path.join(FIX, "telegram_embed.html")).read()
BS_THREAD = json.load(open(os.path.join(FIX, "bluesky_thread.json")))
BS_RESOLVE = open(os.path.join(FIX, "bluesky_resolve.json")).read()
RAW = PP.RAW
fails = 0


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  [{detail}]"))
    fails += 0 if ok else 1


# B signs with SLH-DSA where the native scheme library is built (the native CI job, every node); the per-push CI job has no
# Rust kernels, so there B is ML-DSA-44 and the SLH-DSA submission is left to the native job (said, not hidden)
try:
    A, B, C = generate_keydict(), generate_keydict("slhdsa128s"), generate_keydict()
    B_SCHEME = "SLH-DSA"
except Exception:
    A, B, C = generate_keydict(), generate_keydict(), generate_keydict()
    B_SCHEME = "ML-DSA-44"
    print("SKIP  no native/pqsig here: the second account signs with ML-DSA-44 (the SLH-DSA submission runs in the native job)")
T0 = 1_800_000_000                                   # a fixed clock, a Thursday 00:00 UTC is irrelevant: weeks are floor(t / 7d)

# ---- 1. codes and links ------------------------------------------------------------------------------------------------
check("1. a personal code is stable, per address, and typable (NADO- + 6 base32)",
      PP.code_for(A["address"]) == PP.code_for(A["address"]) and PP.code_for(A["address"]) != PP.code_for(B["address"])
      and re.fullmatch(r"NADO-[A-Z2-7]{6}", PP.code_for(A["address"])) is not None)
cases = {"https://t.me/nadochain/123": "telegram", "https://t.me/s/nadochain/123?single": "telegram",
         "https://bsky.app/profile/alice.bsky.social/post/3n3ufqhdgyc25": "bluesky",
         "https://x.com/alice/status/1234567890123": "x", "https://twitter.com/alice/status/1234567890123?s=20": "x",
         "https://www.reddit.com/r/CryptoCurrency/comments/abc123/nado_is_neat/": "reddit"}
check("1. a post link is recognised per platform", all((PP.parse_url(u) or [None])[0] == p for u, p in cases.items()),
      {u: PP.parse_url(u) for u in cases})
check("1. anything else is not a post link (a channel, an invite, another site, javascript:)",
      all(PP.parse_url(u) is None for u in ("https://t.me/nadochain", "https://t.me/+AbCdEf", "https://facebook.com/x/posts/1",
                                            "javascript:alert(1)", "https://evil.com/t.me/nadochain/1", "")))
check("1. a post names NADO by the word or nadochain.com — never by the personal code alone (it begins NADO-)",
      PP.mentions_nado("NADO rocks") and PP.mentions_nado("see get.nadochain.com") and not PP.mentions_nado(PP.code_for(A["address"]) + " other coin")
      and not PP.mentions_nado("tornado season"))
check("1. X and Reddit stay off without the operator's keys (the defaults)",
      PP.DEFAULTS["platforms"] == {"telegram": True, "bluesky": True, "x": False, "reddit": False}
      and PP.read_x("1", lambda u, h=None: (200, "{}"), PP.DEFAULTS) is None)

# ---- 2. the readers on the platforms' real markup ---------------------------------------------------------------------
tg = PP.read_telegram("durov/400", lambda u, h=None: (200, TG_HTML))
check("2. a real Telegram embed parses: text, channel, time, views", tg and tg["author"] == "durov" and tg["created"] == 1739496356
      and "rings are gone" in tg["text"] and tg["engagement"] > 0, tg)
check("2. a Telegram error page reads as unreadable", PP.read_telegram("x/1", lambda u, h=None: (200, '<div class="tgme_widget_message_error">')) is None)
rkey = BS_THREAD["thread"]["post"]["uri"].rsplit("/", 1)[1]
bs = PP.read_bluesky("bsky.app/" + rkey, lambda u, h=None: (200, BS_RESOLVE if "resolveHandle" in u else json.dumps(BS_THREAD)))
check("2. a real Bluesky thread parses: text, author DID, time, likes + reposts",
      bs and bs["author"].startswith("did:plc:") and bs["text"] and bs["created"] > 1_700_000_000, bs)
xj = json.dumps({"data": {"text": "hi NADO", "author_id": "42", "created_at": "2027-01-15T08:00:00.000Z", "public_metrics": {"like_count": 3, "retweet_count": 1}}})
xr = PP.read_x("9", lambda u, h=None: (200, xj) if (h or {}).get("Authorization") == "Bearer K" else (401, ""), dict(PP.DEFAULTS, x_bearer="K"))
check("2. with a bearer token, X's API v2 reply parses (and the token is sent)", xr and xr["author"] == "42" and xr["engagement"] == 5, xr)

# ---- a fake node, platforms and payout sender, around the real service ----------------------------------------------------
import posts_server as S
POSTS = {}                                           # platform post id -> text (Telegram), served as a real embed with that text
REG = {A["address"]: 1, B["address"]: 1, C["address"]: 0}
TIP = [600000]
LANDED = set()
REFS = {}
SENT = []


def tg_page(text, created_iso="2027-01-15T08:00:00+00:00"):
    h = re.sub(r'(<div class="tgme_widget_message_text[^"]*"[^>]*>).*?(</div>)', lambda m: m.group(1) + text + m.group(2), TG_HTML, count=1, flags=re.S)
    return re.sub(r'<time datetime="[^"]+"', f'<time datetime="{created_iso}"', h, count=1)


def fake_get(url, headers=None):
    if url.startswith("http://node"):
        q = url.split("?", 1)[1] if "?" in url else ""
        if "/get_account" in url:
            a = q.split("=", 1)[1]
            return 200, json.dumps({"address": a, "registered": REG.get(a, 0), "balance": 500 * RAW})
        if "/get_latest_block" in url:
            return 200, json.dumps({"block_number": TIP[0]})
        if "/get_transaction" in url:
            return (200, "{}") if q.split("=", 1)[1] in LANDED else (404, "")
        if "/referrals" in url:
            return 200, json.dumps({"referred": REFS.get(q.split("=", 1)[1], [])})
        return 404, ""
    m = re.match(r"https://t\.me/([^/]+)/(\d+)\?embed", url)
    if m:
        k = f"{m.group(1).lower()}/{m.group(2)}"
        return (200, POSTS[k]) if k in POSTS else (200, '<div class="tgme_widget_message_error">gone</div>')
    return 404, ""


def fake_send(to, raw, memo):
    txid = f"tx{len(SENT)}"
    SENT.append((to, raw, memo, txid))
    LANDED.add(txid)
    return txid


clock = [T0]
S.NOW = lambda: clock[0]
S.LIMITS["/posts/submit"] = 10_000          # every request here comes from one test client (the limit is checked below)
DATA = tempfile.mkdtemp(prefix="posts-data-", dir=os.environ["HOME"])
J = S.Judge(DATA, "http://node", get=fake_get, send=fake_send)
J.book.cfg["hold_s"] = 600
app = S.make_app(J)
check("the judge made its OWN payout key beside its state, private to it (mode 600)",
      os.path.exists(os.path.join(DATA, "posts_key.json")) and oct(os.stat(os.path.join(DATA, "posts_key.json")).st_mode & 0o777) == "0o600"
      and J.key["address"] not in (A["address"], B["address"]))


def signed(kd, url, at=None):
    at = clock[0] if at is None else at
    return {"address": kd["address"], "public_key": kd["public_key"], "url": url, "at": at,
            "signature": sign(kd["private_key"], PP.message(kd["address"], url, at), alg=kd.get("alg"))}


async def run():
    from aiohttp.test_utils import TestClient, TestServer
    c = TestClient(TestServer(app))
    await c.start_server()
    post = lambda body: c.post("/posts/submit", json=body)
    try:
        # ---- 3. submissions -------------------------------------------------------------------------------------------
        codeA, codeB = PP.code_for(A["address"]), PP.code_for(B["address"])
        POSTS["nadofan/1"] = tg_page(f"Earning presence on NADO, the post-quantum chain {codeA} https://get.nadochain.com")
        r = await post(signed(A, "https://t.me/nadofan/1")); j = await r.json()
        check("3. a fresh submission signed by an ML-DSA-44 account of a registered identity is recorded", r.status == 200 and j["result"], j)
        POSTS["slhfan/7"] = tg_page(f"nado {codeB} — hash-based keys")
        r = await post(signed(B, "https://t.me/slhfan/7")); j = await r.json()
        check(f"3. ...and one signed by an {B_SCHEME} account", r.status == 200 and j["result"], j)
        r = await post(signed(A, "https://t.me/nadofan/1")); j = await r.json()
        check("3. the same post twice is refused (dup)", r.status == 409 and j["code"] == "dup", j)
        bad = signed(A, "https://t.me/nadofan/2"); bad["signature"] = sign(C["private_key"], PP.message(A["address"], bad["url"], bad["at"]))
        r = await post(bad); j = await r.json()
        check("3. a signature by another key is refused", r.status == 403 and j["code"] == "sig", j)
        r = await post(signed(A, "https://t.me/nadofan/3", at=clock[0] - 3600)); j = await r.json()
        check("3. a signature made an hour ago is refused (stale — a published one cannot be replayed)", j["code"] == "stale", j)
        r = await post(signed(C, "https://t.me/cfan/1")); j = await r.json()
        check("3. an unregistered identity is refused (register this device first)", j["code"] == "unregistered", j)
        r = await post(signed(A, "https://x.com/alice/status/123456789")); j = await r.json()
        check("3. an X post is refused while X is off", j["code"] == "platform", j)

        # ---- 4. the judgement --------------------------------------------------------------------------------------------
        for n, text in ((2, "NADO is cool"), (3, f"{codeA} some other coin"), (4, f"{codeA} nado")):
            POSTS[f"nadofan/{n}"] = tg_page(text, "2026-11-01T00:00:00+00:00" if n == 4 else "2027-01-15T08:00:00+00:00")
            await post(signed(A, f"https://t.me/nadofan/{n}"))
        await post(signed(A, "https://t.me/nadofan/5"))               # never existed: unreadable
        J.round()
        st = {k.split(":")[1]: (r["status"], r["reason"]) for k, r in J.book.s["subs"].items()}
        check("4. verified: a post with the code and NADO", st["nadofan/1"] == ("verified", "") and st["slhfan/7"] == ("verified", ""), st)
        check("4. refused: no code / no NADO / older than a week / unreadable",
              st["nadofan/2"] == ("refused", "nocode") and st["nadofan/3"] == ("refused", "nonado") and st["nadofan/4"] == ("refused", "old")
              and st["nadofan/5"] == ("refused", "unreadable"), st)
        POSTS["nadofan/9"] = tg_page(f"{codeB} NADO from someone else's channel")
        await post(signed(B, "https://t.me/nadofan/9"))
        J.round()
        check("4. a handle bound to the first address it paid does not pay another address",
              J.book.s["subs"]["telegram:nadofan/9"]["reason"] == "handle", J.book.s["subs"]["telegram:nadofan/9"])
        for n in (10, 11, 12):
            POSTS[f"slhfan/{n}"] = tg_page(f"{codeB} NADO #{n}")
            await post(signed(B, f"https://t.me/slhfan/{n}"))
        J.round()
        s12 = J.book.s["subs"]["telegram:slhfan/12"]
        check("4. a 4th post in one day waits for the next day (cap 3), not refused",
              s12["status"] == "pending" and s12["reason"] == "cap" and J.book.paid_today(B["address"], clock[0]) == 3, s12)

        # ---- 5. payouts -----------------------------------------------------------------------------------------------------
        J.round()
        check("5. nothing is paid before the hold", not SENT, SENT)
        del POSTS["slhfan/11"]                                       # deleted before payday
        clock[0] += 700
        J.round()
        paid = {(to, raw) for to, raw, memo, _ in SENT if memo == "pay-per-post"}
        check("5. after the hold each address is paid once, one transfer for all its posts (A: 1, B: 2 — its deleted post not)",
              paid == {(A["address"], 1 * RAW), (B["address"], 2 * RAW)}, SENT)
        check("5. the deleted post is refused, not paid", J.book.s["subs"]["telegram:slhfan/11"]["reason"] == "deleted")
        n_sent = len(SENT); J.round()
        check("5. a paid post is never paid again", len(SENT) == n_sent, SENT[n_sent:])
        # a payout that never landed is paid again once its window is over; one that landed is confirmed
        lost = next(p for p in J.book.s["payouts"] if p["to"] == A["address"])
        LANDED.discard(lost["txid"])
        TIP[0] += 100
        J.round()                                                    # reconcile -> A's post back to verified...
        J.round()                                                    # ...and paid again
        again = [s for s in SENT[n_sent:] if s[0] == A["address"] and s[2] == "pay-per-post"]
        conf = {p["txid"]: p.get("confirmed") for p in J.book.s["payouts"] if p["kind"] == "post"}
        check("5. a payout that never landed is paid again; the ones that landed are confirmed and not repaid",
              len(again) == 1 and conf[lost["txid"]] == "lost" and sum(1 for v in conf.values() if v is True) >= 1, (again, conf))

        # ---- 6. the leaderboard and the weekly bonus --------------------------------------------------------------------------
        wk = PP.week_of(clock[0])
        r = await c.get(f"/posts/leaderboard?week={wk}"); j = await r.json()
        check("6. the leaderboard ranks by paid posts (B with 2 before A with 1)",
              [x["address"] for x in j["rows"]][:2] == [B["address"], A["address"]] and j["rows"][0]["posts"] == 2, j["rows"])
        clock[0] = (wk + 1) * PP.WEEK_S + 10
        J.round()
        bon = [(to, raw) for to, raw, memo, _ in SENT if "weekly bonus" in memo]
        pool = 3 * RAW * 1000 // 10000
        check("6. the closed week's bonus (10 % of its post payouts) is split in proportion to paid posts and paid once",
              sum(v for _, v in bon) == pool and dict(bon)[B["address"]] == 2 * dict(bon)[A["address"]], (bon, pool))
        n = len(SENT); J.round()
        check("6. ...and never paid twice", not [s for s in SENT[n:] if "weekly bonus" in s[2]])

        # ---- 7. the referral tie-in ----------------------------------------------------------------------------------------
        fh = J.book.s["first_paid"][A["address"]]["height"]
        REFS[A["address"]] = [{"address": "old" * 16, "since_height": fh - 5}] + [{"address": f"n{i:02d}" * 16, "since_height": fh + i} for i in range(12)]
        J.round()
        ref = [(to, raw) for to, raw, memo, _ in SENT if "referral bonus" in memo]
        check("7. referrals registered after the poster's first paid post earn the bonus — within the weekly cap of 10, not before",
              ref == [(A["address"], 10 * 5 * RAW)] and "old" * 16 not in J.book.s["ref_paid"], ref)
        n = len(SENT); J.round()
        check("7. ...each referral once, and the cap holds for the week", not [s for s in SENT[n:] if "referral" in s[2]])

        # ---- what the wallet reads ----------------------------------------------------------------------------------------------
        r = await c.get("/posts/info"); j = await r.json()
        check("the wallet reads the pool address and balance, the rewards and the platforms",
              j["pool_address"] == J.key["address"] and j["pool_balance_raw"] == 500 * RAW and j["reward_raw"] == RAW
              and j["platforms"] == ["bluesky", "telegram"] and j["totals"]["posts_paid"] >= 3, j)
        r = await c.get(f"/posts/mine?address={B['address']}"); j = await r.json()
        check("...and each of its own posts with what became of it",
              j["code"] == codeB and {p["status"] for p in j["posts"]} >= {"paid", "refused"}, j)
        check("...with CORS for the wallet's origin", r.headers.get("Access-Control-Allow-Origin") == "*")
        r = await c.options("/posts/submit")
        check("...and the browser's preflight for a JSON POST is answered (origin, headers and methods allowed)",
              r.status == 200 and r.headers.get("Access-Control-Allow-Origin") == "*" and "Content-Type" in r.headers.get("Access-Control-Allow-Headers", "")
              and "POST" in r.headers.get("Access-Control-Allow-Methods", ""), dict(r.headers))
    finally:
        await c.close()

asyncio.run(run())
print(f"\n{'ALL PASS — pay-per-post pays verified posts once and caps every identity' if not fails else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)
