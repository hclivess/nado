"""INVITE & EARN PAYS EACH NEWCOMER ONCE FROM THE FAUCET (doc/referrals.md "Invite & earn"; posts.py, scripts/posts_server.py,
kv_ops.referral_links_since behind GET /referral_links).

Operator 2026-12-07: "when a user clicks the link, it should go back to the node and the node knows that someone clicked..
since they have to vouch their real device, this cannot be scammed", "maybe they should be unified" (with the referrals),
"shouldnt they split the faucet reward?" (2.5 / 2.5), "keep it lean, no leftovers".

  1. the node lists the chain's referral rows from a height, in order (the payer's only source);
  2. the payer starts at the tip it first sees — earlier referrals are never paid;
  3. every newcomer pays TWO halves from the faucet, each ONCE by its own key: +2.5 to the referrer, +2.5 to the newcomer;
     a call that never landed is resent with the same key; a crash between the halves pays the missing half only;
  4. the referrer's half is capped at 10 newcomers a week (over it: never), the newcomer's welcome is not; every payout
     fits the day's 30 NADO budget (over it: the next day); an empty faucet pays nothing and loses nothing;
  5. the link is a NUMBER (operator 2026-12-08: "incremental numbers like nadochain.com/r/1"): a device-registered address
     gets the next one when its card asks, keeps it, and no one else ever gets it; an unregistered address gets none;
     /r/<n> forwards to the wallet with ?ref=<address> and counts a visitor once a day — by a salted hash, never the IP;
     the long /r/<address> still works (until the next reroll); an unknown number or a malformed address still forwards
     (to the plain wallet), uncounted;
  6. stats and the leaderboard read what happened; a state from the per-post model loads with only what is still used.

Run: python3 tests/test_invite_and_earn_pays_each_newcomer_once_from_the_faucet.py
"""
import os, sys, tempfile
import _harness
_harness.isolate("nado-test-invite-earn-")   # never the live database (assign)
import asyncio, json, threading, urllib.parse
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "scripts"))
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers                                      # noqa: E402
create_indexers()
from ops import kv_ops                                                   # noqa: E402
from ops.key_ops import generate_keys                                    # noqa: E402
import posts as PP                                                       # noqa: E402
import posts_server as S                                                 # noqa: E402

fails = 0


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  [{detail}]"))
    fails += 0 if ok else 1


RAW, HALF = PP.RAW, PP.RAW * 25 // 10
addr = lambda: generate_keys()["address"]

# ---- 1. the node's list ------------------------------------------------------------------------------------------------
before = {n for n, _r, _h in kv_ops.referral_links_since(0, 10 ** 6)}       # (the carried chain's own rows)
R1, N1, N2, N3 = addr(), addr(), addr(), addr()
with kv_ops.write_txn():
    kv_ops.referral_set(N1, R1, 900_000)
    kv_ops.referral_set(N2, R1, 900_010)
    kv_ops.referral_set(N3, R1, 899_000)
rows = [r for r in kv_ops.referral_links_since(900_000, 1000) if r[0] not in before]
check("1. the node lists the referral rows from a height, by height — and not one below it",
      rows == [(N1, R1, 900_000), (N2, R1, 900_010)], rows)

# ---- a fake node and FAUCET around the real payer ------------------------------------------------------------------------
# the faucet as the contract behaves (execnode/games/faucet.py post_reward / post_paid; its own test pins the real VM)
TIP, LINKS, NODE_DOWN = [1_000_000], [], [False]
FAUCET = {"balance": 500 * RAW, "paid": {}}
SENT, CREDIT, DROP = [], {}, set()


def fake_get(url, headers=None):
    if url.startswith("http://node"):
        if NODE_DOWN[0]:
            return 0, ""
        if "/get_latest_block" in url:
            return 200, json.dumps({"block_number": TIP[0]})
        if "/referral_links" in url:
            since = int(url.split("since=")[1])
            return 200, json.dumps({"since": since, "links": [l for l in LINKS if l["height"] >= since][:S.LINKS_PAGE]})
        if "/get_account" in url:                          # a device-registered identity: every address but UNREG
            return 200, json.dumps({"balance": 7 * RAW, "registered": 0 if url.endswith(UNREG) else 1})
        return 404, ""
    if "/exec/bridge" in url:
        return 200, json.dumps({"balances": {"faucet": FAUCET["balance"]}})
    if "/exec/view" in url:
        key = json.loads(urllib.parse.unquote(url.split("args=", 1)[1]))[0]
        return 200, json.dumps({"result": "1" if key in FAUCET["paid"] else "0"})
    return 404, ""


def fake_send(key, to, amount, tip):
    SENT.append((key, to, amount))
    if key in DROP:
        DROP.discard(key)
        return "lost"
    if key not in FAUCET["paid"] and amount <= FAUCET["balance"]:
        FAUCET["paid"][key] = (to, amount); FAUCET["balance"] -= amount
        CREDIT[to] = CREDIT.get(to, 0) + amount
    return f"tx{len(SENT)}"


clock = [1_800_000_000]
S.NOW = lambda: clock[0]
DATA = tempfile.mkdtemp(dir=os.environ["HOME"])
J = S.Judge(DATA, "http://node", get=fake_get, send=fake_send, exec_url="http://exec")
check("the payout is split 2.5 / 2.5 by default", J.book.cfg["ref_bonus_raw"] == HALF == J.book.cfg["welcome_raw"])

# ---- 2. where it starts ---------------------------------------------------------------------------------------------------
OLD_N, REF = addr(), addr()
LINKS.append({"newcomer": OLD_N, "referrer": REF, "height": TIP[0] - 5})       # before the program
J.round()
check("2. the start is the tip the payer first saw — a referral before it is never paid",
      J.book.s["start_height"] == TIP[0] and not SENT, (J.book.s["start_height"], SENT))

# ---- 3. two halves, each once -------------------------------------------------------------------------------------------
A = addr()
LINKS.append({"newcomer": A, "referrer": REF, "height": TIP[0] + 3})
TIP[0] += 10; J.round()
check("3. a newcomer pays +2.5 to its referrer and +2.5 to itself, from the faucet, one call each",
      CREDIT.get(REF) == HALF and CREDIT.get(A) == HALF and len(SENT) == 2
      and {k for k, _t, _a in SENT} == {PP.payout_key("ref|" + A), PP.payout_key("welcome|" + A)}, (CREDIT, SENT))
page, S.LINKS_PAGE = S.LINKS_PAGE, 2
extra = [{"newcomer": addr(), "referrer": REF, "height": TIP[0] + i} for i in range(5)]
LINKS.extend(extra)
check("3. newcomers past the node's page limit are read too", {x["newcomer"] for x in extra} <= {x["newcomer"] for x in J.links(J.book.s["start_height"])})
del LINKS[-5:]
S.LINKS_PAGE = page
n = len(SENT); TIP[0] += 10; J.round()
check("3. ...and is never paid again", len(SENT) == n, SENT[n:])
# a call lost before it landed: confirmed by post_paid, resent with the SAME key, pays once
B = addr()
LINKS.append({"newcomer": B, "referrer": REF, "height": TIP[0]})
DROP.add(PP.payout_key("welcome|" + B))
TIP[0] += 5; J.round()
check("3. (a lost call is not yet credited)", CREDIT.get(B, 0) == 0)
TIP[0] += 100; J.round()
check("3. a call that never landed is resent with the same key until the faucet says paid — and pays once",
      CREDIT.get(B) == HALF and [k for k, _t, _a in SENT].count(PP.payout_key("welcome|" + B)) == 2, CREDIT.get(B))
# a crash between the halves: the referrer's half went out, the process died before the newcomer's
C = addr()
LINKS.append({"newcomer": C, "referrer": REF, "height": TIP[0]})
real = J.pay
calls = [0]


def dying(kind, newcomer, to, raw):
    calls[0] += 1
    if calls[0] == 2:
        raise SystemExit("killed")
    return real(kind, newcomer, to, raw)


J.pay = dying
try:
    J.round()
except SystemExit:
    pass
J2 = S.Judge(DATA, "http://node", get=fake_get, send=fake_send, exec_url="http://exec")
n_ref = [k for k, _t, _a in SENT].count(PP.payout_key("ref|" + C))
J2.round()
check("3. a crash between the halves: the restart pays the missing half only, the sent one is not resent",
      CREDIT.get(C) == HALF and [k for k, _t, _a in SENT].count(PP.payout_key("ref|" + C)) == n_ref == 1, (CREDIT.get(C), n_ref))
J = J2

# ---- 4. caps, budget, funds -------------------------------------------------------------------------------------------------
clock[0] += 7 * 86400                                          # a new week and day
R2 = addr()
UNREG = addr()                                            # a valid address with no registered device
many = [addr() for _ in range(12)]
for i, n_ in enumerate(many):
    LINKS.append({"newcomer": n_, "referrer": R2, "height": TIP[0] + i})
TIP[0] += 20
J.round()
day1 = sum(1 for n_ in many if CREDIT.get(n_))
check("4. the day's 30 NADO budget holds: 6 newcomers × 5 NADO today, the rest wait",
      day1 == 6 and CREDIT.get(R2) == 6 * HALF, (day1, CREDIT.get(R2)))
for _ in range(2):
    clock[0] += 86400; J.round()
check("4. over the next days the referrer's half stops at 10 a week — never paid for the 11th and 12th…",
      CREDIT.get(R2) == 10 * HALF and "ref|" + many[11] in J.book.s["capped"], CREDIT.get(R2))
check("4. ...while every newcomer still gets its welcome", all(CREDIT.get(n_) == HALF for n_ in many))
FAUCET["balance"] = 0
D = addr()
LINKS.append({"newcomer": D, "referrer": REF, "height": TIP[0]})
TIP[0] += 5; n = len(SENT); J.round()
check("4. an empty faucet: nothing is sent and nothing is lost", len(SENT) == n and CREDIT.get(D, 0) == 0)
FAUCET["balance"] = 100 * RAW; J.round()
check("4. ...funded again, it is paid", CREDIT.get(D) == HALF)
NODE_DOWN[0] = True
try:
    J.round(); ok = True
except Exception as e:
    ok = repr(e)
NODE_DOWN[0] = False
check("4. a node that does not answer stops nothing and breaks nothing", ok is True, ok)

# ---- 5. the link ------------------------------------------------------------------------------------------------------------
app = S.make_app(J)


async def links():
    from aiohttp.test_utils import TestClient, TestServer
    c = TestClient(TestServer(app)); await c.start_server()
    try:
        codes = []
        for a in (REF, R2, REF, UNREG):
            codes.append((await (await c.get(f"/posts/stats?address={a}")).json()).get("code"))
        out = []
        for ip, a in (("203.0.113.7", codes[0]), ("203.0.113.7", codes[0]), ("198.51.100.9", REF), ("198.51.100.9", "not-an-address"),
                      ("198.51.100.9", 999)):
            r = await c.get(f"/r/{a}", headers={"X-Real-IP": ip}, allow_redirects=False)
            out.append((r.status, r.headers.get("Location")))
        # a chat app's crawler: the card's tags (the image, the offer), never a click
        bot = await c.get(f"/r/{REF}", headers={"X-Real-IP": "192.0.2.50", "User-Agent": "TelegramBot (like TwitterBot)"}, allow_redirects=False)
        out.append((bot.status, await bot.text()))
        st = await (await c.get(f"/posts/stats?address={REF}")).json()
        bd = await (await c.get("/posts/leaderboard")).json()
        bd_all = await (await c.get("/posts/leaderboard?week=all")).json()
        info = await (await c.get("/posts/info")).json()
        return out, st, bd, info, codes, bd_all
    finally:
        await c.close()

out, st, bd, info, codes, bd_all = asyncio.run(links())
check("5. registered addresses get numbers in order and keep theirs; an unregistered one gets none",
      codes == [1, 2, 1, None] and st["code"] == 1, codes)
check("5. the number forwards to the wallet naming the referrer", out[0] == (302, S.WALLET_URL + "?ref=" + REF), out[0])
check("5. the long /r/<address> still forwards (until the next reroll)", out[2] == (302, S.WALLET_URL + "?ref=" + REF), out[2])
check("5. a malformed address or an unknown number still forwards — to the plain wallet", out[3] == out[4] == (302, S.WALLET_URL), out[3:5])
check("5. a visitor counts once a day, by either form (two visitors, three clicks, two bad links, one crawler: 2)", st["clicks_week"] == 2, st)
page = out[5][1]
check("5. a link-preview crawler gets the card — the sticker image, the offer, the forward — not a redirect",
      out[5][0] == 200 and 'property="og:image" content="https://get.nadochain.com/static/og-invite.png"' in page
      and "Get 2.5 NADO" in page and "While stock lasts" in page and f"?ref={REF}" in page and 'twitter:card" content="summary_large_image"' in page, page[:300])
_png = open(os.path.join(ROOT, "static", "og-invite.png"), "rb").read(32)    # the PNG signature, then IHDR: width, height
_wh = (int.from_bytes(_png[16:20], "big"), int.from_bytes(_png[20:24], "big"))
check("5. the preview image is a 1200 x 630 PNG (what chat apps draw large)", _png[:8] == b"\x89PNG\r\n\x1a\n" and _wh == (1200, 630), _wh)
check("5. raw units read as NADO without floats", PP.nado(25 * RAW // 10) == "2.5" and PP.nado(5 * RAW) == "5" and PP.nado(1) == "0.0000000001")
state_text = open(os.path.join(DATA, "posts_state.json")).read()
check("5. the visitor's IP is never stored, only a salted hash", "203.0.113.7" not in state_text and "198.51.100.9" not in state_text)

# ---- 6. what the wallet reads, and lean state ------------------------------------------------------------------------------
check("6. stats: the referrer's newcomers and what its link earned (the referrer's halves only)",
      st["newcomers"] == 4 and st["earned_raw"] == 4 * HALF, st)
check("6. the leaderboard ranks by newcomers, then clicks", bd["rows"] and bd["rows"][0]["address"] == R2 and bd["rows"][0]["newcomers"] == 10, bd["rows"][:2])
check("6. /posts/leaderboard?week=all serves the all-time board (nothing ends)",
      bd_all["week"] == "all" and bd_all["ends"] == 0 and bd_all["rows"] and bd_all["rows"][0]["address"] == R2, bd_all)
check("6. stats give the referrer's place on this week's board (R2 leads it, so the 1st referrer is not first)",
      st["rank"] is not None and st["rank"] >= 2, st)
check("6. info carries the social proof: people who joined through links, referrers, every NADO the program paid",
      info["totals"]["newcomers"] == len({p.get("referred") for p in J.book.s["payouts"] if p["kind"] == "ref"})
      and info["totals"]["paid_raw"] == sum(p["raw"] for p in J.book.s["payouts"]) and info["totals"]["referrers"] == 2, info["totals"])
check("6. info shows both halves and where the link points",
      info["ref_bonus_raw"] == HALF == info["welcome_raw"] and info["link_base"] == "https://nadochain.com/r/" and info["pool_address"] == "faucet", info)
# OVERALL BESIDE THE WEEK (operator 2026-12-10: "did you reset the referral leaderboard? also weekly stats are not enough
# there should be overall stats too"): the board starts over each week, so a referrer's earlier weeks must still be seen
AP = os.path.join(os.environ["HOME"], "alltime.json"); ab = PP.Book(AP); ab.start_at(1)
W0 = 2960 * PP.WEEK_S + 3600                      # a past week, then this one
ab.s["payouts"] += [{"kind": "ref", "to": "old", "referred": f"n{i}", "raw": HALF, "at": W0, "key": i} for i in range(3)]
ab.s["payouts"] += [{"kind": "ref", "to": "new", "referred": "m0", "raw": HALF, "at": W0 + 7 * PP.WEEK_S, "key": 9}]
ab.click("old", "v1", W0); ab.click("old", "v2", W0); ab.click("new", "v3", W0 + 7 * PP.WEEK_S)
wk_now = PP.week_of(W0 + 7 * PP.WEEK_S)
st_old = ab.stats("old", W0 + 7 * PP.WEEK_S)
check("6. a new week starts its board over — last week's referrer is not on it — and the all-time board keeps everyone",
      [r["address"] for r in ab.leaderboard(wk_now)] == ["new"]
      and [(r["address"], r["newcomers"], r["clicks"]) for r in ab.leaderboard(None)] == [("old", 3, 2), ("new", 1, 1)],
      (ab.leaderboard(wk_now), ab.leaderboard(None)))
check("6. stats carry the overall numbers beside the week's: clicks, newcomers and the all-time place",
      st_old["clicks_week"] == 0 and st_old["newcomers_week"] == 0 and st_old["clicks"] == 2 and st_old["newcomers"] == 3
      and st_old["rank"] is None and st_old["rank_all"] == 1, st_old)
OLDP = os.path.join(os.environ["HOME"], "old_state.json")
json.dump({"subs": {"telegram:x/1": {"status": "paid"}}, "handles": {"a": "b"}, "first_paid": {}, "weeks_paid": [],
           "payouts": [{"kind": "post", "ident": "post|telegram:x/1", "key": 5, "to": "x", "raw": RAW, "at": 1, "height": 1, "confirmed": True}]},
          open(OLDP, "w"))
ob = PP.Book(OLDP); ob.save()
check("6. a per-post state loads with only what is still used (its payouts kept, the rest dropped on save)",
      set(json.load(open(OLDP))) == set(PP.STATE_KEYS) and len(ob.s["payouts"]) == 1)
SP = os.path.join(os.environ["HOME"], "race.json"); bk = PP.Book(SP); bk.start_at(1)
ts = [threading.Thread(target=lambda n=n: [bk.click(f"r{n}", f"v{i}", clock[0]) for i in range(80)]) for n in range(6)]
[t.start() for t in ts]; [t.join() for t in ts]
check("6. six threads clicking at once leave a valid state with every click (one lock, a unique temp file each)",
      sum(json.load(open(SP))["clicks"][str(PP.day_of(clock[0]))].values()) == 480)

print(f"\n{'ALL PASS — invite & earn pays each newcomer once from the faucet' if not fails else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)
