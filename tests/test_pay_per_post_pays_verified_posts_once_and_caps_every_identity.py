"""PAY-PER-POST pays a verified post once and caps every identity (issue #218; posts.py, scripts/posts_server.py).

Drives the real logic and the real HTTP service with REAL signatures (ML-DSA-44 and SLH-DSA), REAL platform markup (a
Telegram embed and a Bluesky thread saved from their public interfaces, tests/fixtures/posts/), and a fake node and payout
sender — no network:

  1. a personal code is stable and per address; a post link is recognised per platform (Telegram, Bluesky) and anything
     else is not;
  2. the readers parse the platforms' real markup; an answer that is not one (a 5xx, a 429, a body that is not JSON) is
     UNKNOWN — never a refusal;
  3. a submission: signed by the account's own key (any scheme), fresh, by a registered identity — a forged, stale or
     unregistered one is refused; a post is submitted once;
  4. the judgement: no code / no NADO / too old / unreadable / a handle bound to another address are refused; the
     4th post of a day is refused (cap), not banked; a refused submission frees its post (a stranger cannot lock its owner
     out); one Bluesky post by two link forms pays once; a node that did not answer leaves a post pending, not refused; one
     malformed platform reply does not stop the round for anyone else;
  5. a verified post is paid FROM THE FAUCET after its hold — re-read first, so a deleted post is not paid — once, ONE CALL
     PER POST keyed by the post; with the faucet empty, payouts wait; a call that never landed goes again with the same
     key until the faucet's post_paid says so; a crash between the send and the record does not pay twice;
  6. the weekly leaderboard ranks by paid posts, its bonus (10 %) is split among the top in proportion and paid once;
  7. a referral registered after the poster's first paid post earns the referral bonus once, within the weekly cap AND the
     day's budget, which counts every payout;
  8. the state file stays valid JSON under concurrent writers, and a state from before one-call-per-payout loads.
Review 2026-12-07 (operator: "make sure the implementation is not overcomplicated and is secure") found 4-8 and 5's crash case.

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
         "https://bsky.app/profile/did:plc:abcdefgh/post/3n3ufqhdgyc25": "bluesky"}
check("1. a post link is recognised per platform", all((PP.parse_url(u) or [None])[0] == p for u, p in cases.items()),
      {u: PP.parse_url(u) for u in cases})
check("1. anything else is not a post link (a channel, an invite, another site, javascript:)",
      all(PP.parse_url(u) is None for u in ("https://t.me/nadochain", "https://t.me/+AbCdEf", "https://facebook.com/x/posts/1",
                                            "javascript:alert(1)", "https://evil.com/t.me/nadochain/1", "")))
check("1. a post names NADO by the word or nadochain.com — never by the personal code alone (it begins NADO-)",
      PP.mentions_nado("NADO rocks") and PP.mentions_nado("see get.nadochain.com") and not PP.mentions_nado(PP.code_for(A["address"]) + " other coin")
      and not PP.mentions_nado("tornado season"))
check("1. only the platforms the judge reads are links at all (X and Reddit come with their API keys, not before)",
      PP.DEFAULTS["platforms"] == {"telegram": True, "bluesky": True} and PP.parse_url("https://x.com/alice/status/1234567890123") is None)

# ---- 2. the readers on the platforms' real markup ---------------------------------------------------------------------
tg = PP.read_telegram("durov/400", lambda u, h=None: (200, TG_HTML))
check("2. a real Telegram embed parses: text, channel, time", tg and tg["author"] == "durov" and tg["created"] == 1739496356
      and "rings are gone" in tg["text"] and tg["canon"] == "telegram:durov/400", tg)
check("2. a Telegram error page reads as unreadable", PP.read_telegram("x/1", lambda u, h=None: (200, '<div class="tgme_widget_message_error">')) is None)
rkey = BS_THREAD["thread"]["post"]["uri"].rsplit("/", 1)[1]
bs = PP.read_bluesky("bsky.app/" + rkey, lambda u, h=None: (200, BS_RESOLVE if "resolveHandle" in u else json.dumps(BS_THREAD)))
check("2. a real Bluesky thread parses: text, author DID, time — and names the post by DID + record, whatever link reached it",
      bs and bs["author"].startswith("did:plc:") and bs["text"] and bs["created"] > 1_700_000_000 and bs["canon"] == f"bluesky:{bs['author']}/{rkey}", bs)


def unknown(f):
    try:
        f()
    except PP.Unknown:
        return True
    except Exception as e:
        return repr(e)
    return False


check("2. no answer, a 5xx or a 429 from a platform is UNKNOWN, not a refusal",
      all(unknown(lambda st=st: PP.read_telegram("x/1", lambda u: (st, ""))) is True for st in (0, 429, 502)))
check("2. a Bluesky 200 that is not JSON is UNKNOWN (it used to raise out of the round and stop every payout)",
      unknown(lambda: PP.read_bluesky("did:plc:abc/" + rkey, lambda u: (200, "<html>"))) is True)
bad_rec = json.loads(json.dumps(BS_THREAD)); bad_rec["thread"]["post"]["record"]["createdAt"] = 12345
check("2. a Bluesky record with a malformed time reads as unreadable, not as a crash",
      PP.read_bluesky("did:plc:abc/" + rkey, lambda u: (200, json.dumps(bad_rec))) is None)

# ---- a fake node, platforms and FAUCET, around the real service ------------------------------------------------------
# The faucet is modelled as the contract behaves (execnode/games/faucet.py post_reward / post_paid; its own test pins the
# real VM): a payout KEY pays at most once, an underfunded call reverts, post_paid(key) is 1 once it landed.
import posts_server as S
POSTS = {}                                           # platform post id -> text (Telegram), served as a real embed with that text
REG = {A["address"]: 1, B["address"]: 1, C["address"]: 0}
NODE_DOWN = [False]                                  # the node restarting (every push): it answers nothing
BSKY = {}                                            # did/rkey -> (status, body) for the Bluesky AppView
TIP = [600000]
REFS = {}
SENT = []                                            # every post_reward call the judge made: (to, amount, key)
FAUCET = {"balance": 500 * RAW, "paid": {}}          # key -> (to, amount)
CREDIT = {}                                          # what each address received from the faucet
DROP = set()                                         # keys whose next call is lost before it lands (never reaches the chain)


def tg_page(text, created_iso="2027-01-15T08:00:00+00:00"):
    h = re.sub(r'(<div class="tgme_widget_message_text[^"]*"[^>]*>).*?(</div>)', lambda m: m.group(1) + text + m.group(2), TG_HTML, count=1, flags=re.S)
    return re.sub(r'<time datetime="[^"]+"', f'<time datetime="{created_iso}"', h, count=1)


def fake_get(url, headers=None):
    if url.startswith("http://node"):
        if NODE_DOWN[0]:
            return 0, ""
        q = url.split("?", 1)[1] if "?" in url else ""
        if "/get_account" in url:
            a = q.split("=", 1)[1]
            return 200, json.dumps({"address": a, "registered": REG.get(a, 0), "balance": 7 * RAW})
        if "/get_latest_block" in url:
            return 200, json.dumps({"block_number": TIP[0]})
        if "/referrals" in url:
            return 200, json.dumps({"referred": REFS.get(q.split("=", 1)[1], [])})
        return 404, ""
    if url.startswith("http://exec"):
        if "/exec/bridge" in url:
            return 200, json.dumps({"balances": {"faucet": FAUCET["balance"]}})
        if "/exec/view" in url and "method=post_paid" in url:
            key = json.loads(urllib.parse.unquote(url.split("args=", 1)[1]))[0]
            return 200, json.dumps({"result": "1" if key in FAUCET["paid"] else "0"})
        return 404, ""
    if "resolveHandle" in url:
        return 200, json.dumps({"did": "did:plc:" + url.rsplit("=", 1)[1].split(".")[0]})
    m = re.search(r"uri=at://([^/]+)/app\.bsky\.feed\.post/([a-z0-9]+)", url)
    if m:
        return BSKY.get(f"{m.group(1)}/{m.group(2)}", (400, ""))
    m = re.match(r"https://t\.me/([^/]+)/(\d+)\?embed", url)
    if m:
        k = f"{m.group(1).lower()}/{m.group(2)}"
        return (200, POSTS[k]) if k in POSTS else (200, '<div class="tgme_widget_message_error">gone</div>')
    return 404, ""


def fake_send(key, to, amount, tip):
    SENT.append((to, amount, key))
    if key in DROP:                                   # lost on the way: never lands
        DROP.discard(key)
        return f"tx{len(SENT)}"
    if key in FAUCET["paid"] or amount > FAUCET["balance"] or amount > PP.POST_MAX_RAW:
        return f"tx{len(SENT)}"                       # accepted by the relay, REVERTED by the contract: nothing moves
    FAUCET["paid"][key] = (to, amount)
    FAUCET["balance"] -= amount
    CREDIT[to] = CREDIT.get(to, 0) + amount
    return f"tx{len(SENT)}"


import urllib.parse
clock = [T0]
S.NOW = lambda: clock[0]
S.LIMITS["/posts/submit"] = 10_000          # every request here comes from one test client (the limit is checked below)
DATA = tempfile.mkdtemp(prefix="posts-data-", dir=os.environ["HOME"])
J = S.Judge(DATA, "http://node", get=fake_get, send=fake_send, exec_url="http://exec")
J.book.cfg["hold_s"] = 600
app = S.make_app(J)
check("with no key file (a testnet) the judge makes its own key beside its state, private to it (mode 600) — it holds no pool",
      os.path.exists(os.path.join(DATA, "posts_key.json")) and oct(os.stat(os.path.join(DATA, "posts_key.json")).st_mode & 0o777) == "0o600"
      and J.key["address"] not in (A["address"], B["address"]))
import execnode.games.faucet as FC
check("the judge's per-call cap is the faucet contract's", PP.POST_MAX_RAW == FC.POST_MAX)
# ON THE OPERATOR'S NODE the judge signs with the operator key it is given (--key: private/keys.dat) — the faucet's operator
kd_file = os.path.join(os.environ["HOME"], "operator_keys.json"); OPK = generate_keydict()
json.dump(OPK, open(kd_file, "w"))
J2 = S.Judge(tempfile.mkdtemp(dir=os.environ["HOME"]), "http://node", get=fake_get, send=fake_send, exec_url="http://exec", key_file=kd_file)
check("given the operator's key file, the judge signs with that key and makes none of its own",
      J2.key["address"] == OPK["address"] and not os.path.exists(os.path.join(J2.data, "posts_key.json")))
check("a payout key is fixed by what it pays: the same thing, the same key; another thing, another key",
      PP.payout_key("post|telegram:a/1") == PP.payout_key("post|telegram:a/1") != PP.payout_key("post|telegram:a/2"))


def signed(kd, url, at=None):
    at = clock[0] if at is None else at
    return {"address": kd["address"], "public_key": kd["public_key"], "url": url, "at": at,
            "signature": sign(kd["private_key"], PP.message(kd["address"], url, at), alg=kd.get("alg"))}


def kinds(kind):
    return [p for p in J.book.s["payouts"] if p["kind"] == kind]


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
        check("3. a link the judge does not read is refused", j["code"] == "url", j)
        NODE_DOWN[0] = True
        r = await post(signed(A, "https://t.me/nadofan/6")); j = await r.json()
        NODE_DOWN[0] = False
        check("3. while the node is restarting a submission is told to try again — not called unregistered or forged",
              r.status == 503 and j["code"] == "busy", j)

        # ---- 4. the judgement --------------------------------------------------------------------------------------------
        for n, text in ((2, "NADO is cool"), (3, f"{codeA} some other coin"), (4, f"{codeA} nado")):
            POSTS[f"nadofan/{n}"] = tg_page(text, "2026-11-01T00:00:00+00:00" if n == 4 else "2027-01-15T08:00:00+00:00")
            await post(signed(A, f"https://t.me/nadofan/{n}"))
        await post(signed(A, "https://t.me/nadofan/5"))               # never existed: unreadable
        # A STRANGER submits A's post first (its code is A's, so it is refused nocode) — A must still be able to submit it
        POSTS["nadofan/8"] = tg_page(f"NADO {codeA} again")
        await post(signed(B, "https://t.me/nadofan/8"))
        # a Bluesky reply that is not JSON, submitted before an honest post: the round goes on for the honest one
        BSKY["did:plc:broken/3n3ufqhdgyc25"] = (200, "<html>rate limited</html>")
        await post(signed(B, "https://bsky.app/profile/did:plc:broken/post/3n3ufqhdgyc25"))
        J.round()
        check("4. one malformed platform reply leaves that post pending — and the round went on for everyone else",
              J.book.s["subs"]["bluesky:did:plc:broken/3n3ufqhdgyc25"]["status"] == "pending"
              and J.book.s["subs"]["telegram:nadofan/1"]["status"] == "verified", J.book.s["subs"]["bluesky:did:plc:broken/3n3ufqhdgyc25"])
        check("4. the stranger's submission of A's post is refused (nocode)...", J.book.s["subs"]["telegram:nadofan/8"]["reason"] == "nocode")
        r = await post(signed(A, "https://t.me/nadofan/8")); j = await r.json()
        check("4. ...and does not lock A out: A's own submission of it is taken", r.status == 200 and j["result"], j)
        J.round()
        check("4. ...and verified", J.book.s["subs"]["telegram:nadofan/8"]["status"] == "verified" and J.book.s["subs"]["telegram:nadofan/8"]["address"] == A["address"])
        J.book.cfg["unknown_give_up_s"] = 0                            # (as if a day had passed with nobody able to read it)
        J.round(); J.book.cfg["unknown_give_up_s"] = PP.DEFAULTS["unknown_give_up_s"]
        check("4. a post nobody could read for a day is refused unreadable (it can be submitted again)",
              J.book.s["subs"]["bluesky:did:plc:broken/3n3ufqhdgyc25"]["reason"] == "unreadable")
        st = {k.split(":", 1)[1]: (r["status"], r["reason"]) for k, r in J.book.s["subs"].items()}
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
        check("4. a 4th post in one day is refused (cap 3) — not banked for tomorrow, where a backlog took a whole day's budget",
              s12["status"] == "refused" and s12["reason"] == "cap" and J.book.paid_today(B["address"], clock[0]) == 3, s12)
        # ONE BLUESKY POST, TWO LINK FORMS (the handle and the DID): paid once
        BSKY["did:plc:alice/3n43bvqatek2b"] = (200, json.dumps({"thread": {"post": {"record": {"text": f"NADO {codeA}", "createdAt": "2027-01-15T08:00:00Z"}}}}))
        await post(signed(A, "https://bsky.app/profile/alice.bsky.social/post/3n43bvqatek2b"))
        J.round()
        await post(signed(A, "https://bsky.app/profile/did:plc:alice/post/3n43bvqatek2b"))
        J.round()
        check("4. one Bluesky post reached by its handle link and its DID link is paid once (dup by the post, not the link)",
              J.book.s["subs"]["bluesky:alice.bsky.social/3n43bvqatek2b"]["status"] == "verified"
              and J.book.s["subs"]["bluesky:did:plc:alice/3n43bvqatek2b"]["reason"] == "dup")
        # the node restarting while a post is judged: pending, not "unregistered" for good
        POSTS["slhfan/20"] = tg_page(f"{codeB} NADO")
        await post(signed(B, "https://t.me/slhfan/20"))
        NODE_DOWN[0] = True; J.round(); NODE_DOWN[0] = False
        check("4. a node that did not answer leaves the post pending, not refused unregistered",
              J.book.s["subs"]["telegram:slhfan/20"]["status"] == "pending")
        J.round()
        check("4. ...and it is judged once the node answers (here: B's cap for the day)", J.book.s["subs"]["telegram:slhfan/20"]["reason"] == "cap")

        # ---- 5. payouts — from the faucet -------------------------------------------------------------------------------------
        J.round()
        check("5. nothing is paid before the hold", not SENT, SENT)
        del POSTS["slhfan/11"]                                       # deleted before payday
        clock[0] += 700
        bal = FAUCET["balance"]; FAUCET["balance"] = 0             # an empty faucet: payouts wait, nothing is marked paid
        J.round()
        check("5. with the faucet empty, payouts wait (no call, nothing marked paid)",
              not SENT and all(r["status"] != "paid" for r in J.book.s["subs"].values()), SENT)
        FAUCET["balance"] = bal
        J.round()
        check("5. funded, every post is paid from the faucet once, ONE CALL PER POST keyed by the post (A: 3, B: 2 — its deleted post not)",
              CREDIT == {A["address"]: 3 * RAW, B["address"]: 2 * RAW} and FAUCET["balance"] == bal - 5 * RAW
              and len(SENT) == 5 and {s[2] for s in SENT} == {PP.payout_key("post|" + k) for k, r in J.book.s["subs"].items() if r["status"] == "paid"}, (CREDIT, SENT))
        check("5. the deleted post is refused, not paid", J.book.s["subs"]["telegram:slhfan/11"]["reason"] == "deleted")
        n_sent = len(SENT); J.round()
        check("5. a paid post is never paid again", len(SENT) == n_sent, SENT[n_sent:])
        # a call lost before it landed: confirmed by the faucet's own post_paid, it goes again WITH THE SAME KEY
        pa = next(p for p in kinds("post") if p["to"] == A["address"])
        key = pa["key"]
        del FAUCET["paid"][key]; CREDIT[A["address"]] -= RAW; FAUCET["balance"] += RAW   # as if A's call had never landed
        DROP.add(key)                                                # ...and the first resend is lost too
        TIP[0] += 100; J.round()                                     # reconcile: unpaid -> resend (lost again)
        TIP[0] += 100; J.round()                                     # reconcile: still unpaid -> resend (lands)
        TIP[0] += 100; J.round()                                     # reconcile: paid -> confirmed
        resends = [s for s in SENT[n_sent:] if s[2] == key]
        check("5. a call that never landed is sent again with the SAME key until the faucet says paid — and pays once",
              len(resends) == 2 and CREDIT[A["address"]] == 3 * RAW and next(p for p in kinds("post") if p["key"] == key)["confirmed"] is True, (resends, CREDIT))
        late = len(SENT); fake_send(key, A["address"], RAW, TIP[0])
        check("5. ...a late duplicate of that key moves nothing (the contract pays a key once)", CREDIT[A["address"]] == 3 * RAW and len(SENT) == late + 1)
        # A CRASH BETWEEN THE SEND AND THE RECORD: the call went out, the book never heard. A fresh judge on the same state
        # sends again — the SAME key, whatever else is payable with it — and the contract pays once.
        clock[0] += 86400
        POSTS["crashfan/1"] = tg_page(f"{codeA} NADO before a crash")
        await post(signed(A, "https://t.me/crashfan/1"))
        J.round(); clock[0] += 700
        real_paid = J.book.paid
        J.book.paid = lambda *a, **k: (_ for _ in ()).throw(SystemExit("killed"))
        try:
            J.round()
        except SystemExit:
            pass
        J.book.paid = real_paid
        POSTS["crashfan/2"] = tg_page(f"{codeA} NADO after the restart")
        J2r = S.Judge(DATA, "http://node", get=fake_get, send=fake_send, exec_url="http://exec")
        J2r.book.cfg["hold_s"] = 600
        a1 = CREDIT[A["address"]]
        J2r.round()
        ck = PP.payout_key("post|telegram:crashfan/1")
        check("5. a crash between the send and the record does not pay twice: the restart resends the SAME key and the contract pays it once",
              [s[2] for s in SENT].count(ck) == 2 and CREDIT[A["address"]] - a1 == 0 and FAUCET["paid"][ck] == (A["address"], RAW)
              and J2r.book.s["subs"]["telegram:crashfan/1"]["status"] == "paid", ([s for s in SENT if s[2] == ck], CREDIT[A["address"]] - a1))
        J.book = J2r.book

        # ---- 6. the leaderboard and the weekly bonus --------------------------------------------------------------------------
        wk = PP.week_of(clock[0])
        r = await c.get(f"/posts/leaderboard?week={wk}"); j = await r.json()
        check("6. the leaderboard ranks by paid posts (A with 4 before B with 2)",
              [x["address"] for x in j["rows"]][:2] == [A["address"], B["address"]] and j["rows"][0]["posts"] == 4, j["rows"])
        before = dict(CREDIT)
        clock[0] = (wk + 1) * PP.WEEK_S + 10
        J.round()
        got = {a: CREDIT.get(a, 0) - before.get(a, 0) for a in CREDIT}
        pool = 6 * RAW * 1000 // 10000
        check("6. the closed week's bonus (10 % of its POST payouts only) is paid from the faucet in proportion to paid posts",
              sum(got.values()) == pool and got[A["address"]] == 2 * got[B["address"]] and len(kinds("bonus")) == 2, (got, pool))
        n = len(SENT); J.round()
        check("6. ...and never paid twice", len(kinds("bonus")) == 2 and not [s for s in SENT[n:] if s[2] in {p["key"] for p in kinds("bonus")}])

        # ---- 7. the referral tie-in ----------------------------------------------------------------------------------------
        fh = J.book.s["first_paid"][A["address"]]["height"]
        REFS[A["address"]] = [{"address": "old" * 16, "since_height": fh - 5}] + [{"address": f"n{i:02d}" * 16, "since_height": fh + i} for i in range(12)]
        a0 = CREDIT[A["address"]]
        J.round()
        refp = kinds("ref")
        check("7. referrals registered after the poster's first paid post earn the bonus from the faucet, one call each — "
              "and the DAY'S BUDGET (30 NADO, the bonus counted) holds them to 5 today",
              CREDIT[A["address"]] - a0 == 5 * 5 * RAW and len(refp) == 5 and "old" * 16 not in J.book.s["ref_paid"], (CREDIT[A["address"]] - a0, len(refp)))
        clock[0] += 86400; J.round()
        clock[0] += 86400; J.round()
        check("7. ...each referral once, and the weekly cap of 10 holds over the following days", len(kinds("ref")) == 10 and CREDIT[A["address"]] - a0 == 50 * RAW,
              (len(kinds("ref")), CREDIT[A["address"]] - a0))

        # ---- what the wallet reads ----------------------------------------------------------------------------------------------
        r = await c.get("/posts/info"); j = await r.json()
        check("the wallet reads the pool — THE FAUCET and its balance — the judge's fee address, the rewards and the platforms",
              j["pool_address"] == "faucet" and j["pool_balance_raw"] == FAUCET["balance"] and j["daily_budget_raw"] == 30 * RAW
              and j["judge_fee_raw"] == 7 * RAW and j["reward_raw"] == RAW and j["platforms"] == ["bluesky", "telegram"] and j["totals"]["posts_paid"] >= 3, j)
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

# ---- 8. the state file --------------------------------------------------------------------------------------------------
import threading
SP = os.path.join(os.environ["HOME"], "race", "posts_state.json"); os.makedirs(os.path.dirname(SP))
bk = PP.Book(SP)


def writer(n):
    for i in range(60):
        bk.submit(f"{n:02d}" * 25, f"https://t.me/race{n}/{i + 1}", T0)
        bk.save()


ts = [threading.Thread(target=writer, args=(n,)) for n in range(6)]
[t.start() for t in ts]; [t.join() for t in ts]
check("8. six threads writing at once leave a valid state with every submission (one lock, a unique temp file each)",
      len(json.load(open(SP))["subs"]) == 360 and not [f for f in os.listdir(os.path.dirname(SP)) if f != "posts_state.json"])
LP = os.path.join(os.environ["HOME"], "legacy_state.json")
json.dump({"subs": {}, "payouts": [{"kind": "post", "to": "x" * 50, "raw": 3 * RAW, "at": T0, "height": 5, "keys": ["a", "b"],
                                    "chunks": [{"key": 11, "amount": RAW, "txid": "t1"}, {"key": 12, "amount": 2 * RAW, "txid": "t2"}]}]}, open(LP, "w"))
lb = PP.Book(LP)
check("8. a state from before one-call-per-payout loads: each chunk its own payout under its own contract key, to be confirmed",
      [(p["key"], p["raw"], p["confirmed"]) for p in lb.s["payouts"]] == [(11, RAW, False), (12, 2 * RAW, False)] and lb.unconfirmed(100))
print(f"\n{'ALL PASS — pay-per-post pays verified posts once and caps every identity' if not fails else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)
