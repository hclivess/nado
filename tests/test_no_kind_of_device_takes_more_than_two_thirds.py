"""NO KIND OF DEVICE TAKES MORE THAN TWO THIRDS (protocol.py, #270).

One device is one identity, so ten thousand phones of one model were ten thousand honest identities and nearly the whole
dividend and open lane. From DEVICE_KIND_CAP_HEIGHT the heaviest kind of device is cut to at most two thirds of an
epoch's weight, by one formula that names no kind. Pinned here:
  1. the farm: ten thousand phones beside sixty other devices are paid under two thirds, and still paid something each;
  2. neutrality: relabelling the kinds relabels the answer and changes nothing else; no kind is named by the rule;
  3. a maximum, never a quota: under the limit every weight is the very same integer;
  4. a third is not handed to a handful: a device of a rare kind gets at most 1/150 through this rule;
  5. liveness: one kind alone is not cut, and a draw in which everybody is seasoning still seats somebody;
  6. chain state, both rule sets: below the gate the committed weights and the draw are the old ones, from it the
     dividend, the live weights, the draw and the wallet's estimate all follow the one function;
  7. a finished epoch without its committed row is refused, never rebuilt from today's devices.
Run: python3 tests/test_no_kind_of_device_takes_more_than_two_thirds.py
"""
import os
import _harness
_harness.isolate("nado-test-kind-cap-")
import hashlib, logging, random, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()
import protocol as P
from ops import account_ops, block_ops, dividend_ops, kv_ops, mining_ops, settle_chain

T = _harness.Report()
check = T.check
LIMIT = P.KIND_SHARE_NUM / P.KIND_SHARE_DEN


def fleet(**n):
    """({address: weight}, {address: kind}) for `kind=(count, weight each)`."""
    w, k = {}, {}
    for kind, (count, each) in n.items():
        for i in range(count):
            w[f"{kind}{i}"], k[f"{kind}{i}"] = each, kind
    return w, k


def part(weights, kinds, kind):
    return sum(v for a, v in weights.items() if kinds[a] == kind) / sum(weights.values())


# 1 the farm
w, k = fleet(phone=(10_000, 15), pc=(50, 12), wallet=(10, 15))
out = mining_ops.share_limited(w, k)
check("1. ten thousand phones held 99.5 % and hold two thirds at most", part(w, k, "phone") > 0.99 and
      LIMIT - 0.01 < part(out, k, "phone") <= LIMIT, (part(w, k, "phone"), part(out, k, "phone")))
check("1b. nobody is refused: every one of them still earns", min(out.values()) >= 1)
check("1c. inside a kind, and between the kinds not cut, the proportions stay",
      out["pc0"] * w["wallet0"] == out["wallet0"] * w["pc0"] and len({out[f"phone{i}"] for i in range(10_000)}) == 1)
w2, k2 = fleet(phone=(20_000, 15), pc=(50, 12), wallet=(10, 15))
o2 = mining_ops.share_limited(w2, k2)
check("1d. ten thousand more phones win the farm no more", abs(part(o2, k2, "phone") - part(out, k, "phone")) < 1e-3)

# 2 neutrality
names = ["phone", "pc", "wallet", "other"]
rnd = random.Random(270)
same = True
for _ in range(400):
    w, k = fleet(**{n: (rnd.choice([0, 1, 3, 40, 300]), rnd.randint(1, 15)) for n in names})
    if not w:
        continue
    perm = dict(zip(names, rnd.sample(names, len(names))))
    a = mining_ops.share_limited(w, k)
    order = list(w)
    rnd.shuffle(order)
    b = mining_ops.share_limited({x: w[x] for x in order}, {x: perm[v] for x, v in k.items()})
    same = same and a == b
    kinds_here = {v for v in k.values()}
    if len(kinds_here) > 1:
        # rounding a member UP to 1 can only happen when a kind is cut to under 1/1000 each; none here is
        same = same and all(part(a, k, n) <= max(LIMIT, 1 - 1 / 150) + 1e-9 for n in kinds_here)
        others = min(sum(1 for v in k.values() if v != n) for n in kinds_here)
        if others >= P.KIND_FULL_OTHERS:
            same = same and all(part(a, k, n) <= LIMIT + 1e-9 for n in kinds_here)
check("2. which kind is which changes nothing, nor does the order they come in", same)
check("2b. both routes of a computer are one kind, both phone makers are one kind, a class nobody knows is a kind too",
      P.device_kind("ek:1") == P.device_kind("tpm:2") and P.device_kind("apple:1") == P.device_kind("android-key:2")
      and P.device_kind("") == P.device_kind(None) == P.device_kind("newthing:9") == "other")

# 3 a maximum, never a quota
w, k = fleet(phone=(29, 12), pc=(58, 13), wallet=(10, 14))
check("3. under the limit the weights are the same integers, not merely the same shares",
      mining_ops.share_limited(w, k) is w and mining_ops.kind_limit(w, k) is None)

# 4 a handful
w, k = fleet(phone=(5_000, 15), wallet=(1, 15))
out = mining_ops.share_limited(w, k)
check("4. a lone device of a rare kind is given 1/150, not a third", 0.006 < part(out, k, "wallet") <= 1 / 150 + 1e-6,
      part(out, k, "wallet"))
w, k = fleet(phone=(100, 15), wallet=(1, 15))
check("4b. and nothing at all when it already holds more than that", mining_ops.share_limited(w, k) is w)

# 5 liveness
w, k = fleet(phone=(500, 15))
check("5. one kind alone is not cut", mining_ops.share_limited(w, k) is w and mining_ops.share_limited({}, {}) == {})
G = P.DEVICE_KIND_CAP_HEIGHT // P.EPOCH_LENGTH
all_new = {f"a{i}": {"fidelity": 0, "bonded": 0, "seasoning": True, "kind": "phone"} for i in range(30)}
slot = next(s for s in range(P.DEVICE_KIND_CAP_HEIGHT, P.DEVICE_KIND_CAP_HEIGHT + 500) if mining_ops.lane_of(s, "bb") == "open")
check("5b. everybody seasoning: somebody still makes the block",
      mining_ops.select_producer_two_lane(all_new, {}, "bb", slot) in all_new)

# 6 on chain state, both rule sets
log = logging.getLogger("kind-cap")
E = 200
FARM, REST = [f"farm{i}" for i in range(300)], [f"rest{i}" for i in range(60)]
for epoch in (E - 1, E):
    if epoch == E - 1:
        with kv_ops.write_txn():
            for i, a in enumerate(FARM + REST):
                account_ops.create_account(a)
                cls = "android-key" if a in FARM else ("ek" if i % 2 else "ledger")
                account_ops.apply_register(address=a, epoch=epoch, logger=log, height=epoch * P.EPOCH_LENGTH,
                                           device_key=f"{cls}:" + hashlib.sha256(a.encode()).hexdigest(), permanent=cls != "android-key")
P.PHONE_KEY_SEASON_HEIGHT = 10 ** 12          # its own test covers seasoning; here every phone may earn
LIVE = P.DEVICE_KIND_CAP_HEIGHT
kinds = {a: "farm" if a in FARM else "rest" for a in FARM + REST}


def under(gate_epoch):
    P.DEVICE_KIND_CAP_HEIGHT = gate_epoch * P.EPOCH_LENGTH
    with kv_ops.write_txn():                  # a new write generation: the registry cache is per generation
        kv_ops.put_account("nobody", {"balance": 0})
    reg = account_ops.get_open_registry(E)
    return reg, dividend_ops.weights_at_epoch(E), dividend_ops.live_weights(reg, E)


reg_old, paid_old, live_old = under(E + 1)
reg_new, paid_new, live_new = under(E)
check("6. below the gate nothing is cut and a registry entry has its old shape",
      set(paid_old) == set(kinds) and part(paid_old, kinds, "farm") > 0.8 and all("kind" not in i for i in reg_old.values()),
      (len(paid_old), part(paid_old, kinds, "farm") if paid_old else None))
check("6b. from it the committed dividend weights hold the farm to two thirds",
      LIMIT - 0.01 < part(paid_new, kinds, "farm") <= LIMIT + 1e-9, part(paid_new, kinds, "farm"))
check("6c. what a wallet is shown live is cut the same way", dividend_ops.referral_split(live_new, E) == paid_new
      and dividend_ops.referral_split(live_old, E) == paid_old)
P.DEVICE_KIND_CAP_HEIGHT = E * P.EPOCH_LENGTH
lane = mining_ops.open_lane_weights(reg_new, E)
check("6d. and so is the open lane", LIMIT - 0.01 < part(lane, kinds, "farm") <= LIMIT + 1e-9, part(lane, kinds, "farm"))
wins = {"farm": 0, "rest": 0}
for s in range(E * P.EPOCH_LENGTH, E * P.EPOCH_LENGTH + 6000):
    if mining_ops.lane_of(s, "beacon") == "open":
        winner = mining_ops._weighted_draw(lane, int, "beacon", s)
        wins[kinds[winner]] += 1
got = wins["farm"] / sum(wins.values())
check("6e. drawn slots follow the weights", abs(got - LIMIT) < 0.05, wins)
one = [mining_ops.select_producer_two_lane(reg_new, {}, "beacon", s) for s in range(E * P.EPOCH_LENGTH, (E + 1) * P.EPOCH_LENGTH)]
want = [mining_ops._weighted_draw(lane, int, "beacon", s) for s in range(E * P.EPOCH_LENGTH, (E + 1) * P.EPOCH_LENGTH)]
check("6f. the chain's own draw is that one, open slot and bootstrap slot alike", one == want)
shares = dividend_ops.kind_shares(reg_new, E)
check("6g. /device_stats names each kind's part as paid", shares["phone"]["earning"] == 300 and
      6_550 <= shares["phone"]["share_bps"] <= 6_667 and set(shares) == {"phone", "pc", "wallet"}, shares)

# 7 a finished epoch is read, never rebuilt
P.DEVICE_KIND_CAP_HEIGHT = E * P.EPOCH_LENGTH
try:
    settle_chain.l1_weights_at(E)
    refused = False
except settle_chain.SpanRefused:
    refused = True
check("7. L1 refuses to rebuild an uncommitted epoch's weights from the gate", refused)
P.DEVICE_KIND_CAP_HEIGHT = (E + 1) * P.EPOCH_LENGTH
try:
    rebuilt = settle_chain.l1_weights_at(E)
except settle_chain.SpanRefused as e:
    rebuilt = e
check("7b. below it the old reading stands", rebuilt == paid_old, str(rebuilt)[:120])
P.DEVICE_KIND_CAP_HEIGHT = LIVE
check("8. the gate opens an epoch", LIVE == 1 or LIVE % P.EPOCH_LENGTH == 0, LIVE)
nado = open(os.path.join(ROOT, "nado.py")).read()
body = nado[nado.index("async def get_open_weights"):nado.index("async def duty_committee")]
check("7c. the node answers 410 for such an epoch", "if kind_cap_live(e) and e < epoch_of(" in body and '"epoch too old: its weights' in body)

# 9 the numbers an owner can read: a daily count per kind, the maker of the PC chips, and a line in the wallet that says
# what the chain does only once the chain does it
from ops import daily_stats, ek_h1_seen
check("9. each day keeps the live devices of every kind", all(k in daily_stats._LEVELS for k in
      ("live_phone", "live_pc", "live_wallet", "live_other")) and set(P.DEVICE_KINDS.values()) | {"other"} == set(names))
home = os.environ["HOME"]
import json
json.dump({str(i): {"mfr": m, "h1": "none"} for i, m in enumerate(["Intel", "Intel", "AMD"])}, open(home + "/ek_h1_seen.json", "w"))
check("9b. and the PC chips are counted by maker, never by owner", ek_h1_seen.summary(home)["by_manufacturer"] == {"Intel": 2, "AMD": 1})
js = open(os.path.join(ROOT, "static", "interface.js")).read()
check("9c. the wallet names the limit only from the block it holds from",
      "line.hidden = !paid.length || !(dv.kind_limit_height > 0 && dv.height >= dv.kind_limit_height)" in js)
stats = json.load(open(os.path.join(ROOT, "static", "i18n", "stats.json")))
ABOUT = {"en": "about", "cs": "asi", "es": "unos", "pt": "cerca de", "fr": "environ", "de": "etwa", "it": "circa", "ru": "примерно",
         "zh": "约", "ja": "約", "ko": "약", "ar": "نحو", "hi": "लगभग", "tr": "yaklaşık", "id": "sekitar", "vi": "khoảng", "pl": "około"}
check("9d. and says ABOUT two thirds in every language: with fewer than fifty others the ceiling is higher",
      set(ABOUT) == set(stats) and all(w in stats[l]["stats.kindShare"] for l, w in ABOUT.items()))
T.done()
