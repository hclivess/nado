"""NO CERTIFICATE GROUP TAKES MORE THAN A THIRD (protocol.py, #270).

The limit per KIND of device let ten thousand phones of one maker hold the phones' whole two thirds. From
DEVICE_GROUP_CAP_HEIGHT the devices one maker's key vouches for (a phone's boot key, a chip's manufacturer, a hardware
wallet's vendor) hold about a third at most. Pinned here:
  1. the farm: ten thousand phones of one maker get a third, and every one of them still earns;
  2. two farmed makers are held to a third EACH, and the formula names no maker;
  3. a maximum, never a quota: the live registrations of 2026-12-26 are paid the very same integers;
  4. an identity whose group is unknown is a group of its own: never cut, and it never sets one aside;
  5. liveness: one group alone is not cut, nobody is cut to nothing;
  6. the group is read from the VERIFIED statement; what cannot be read is no group, never an error;
  7. chain state, both rule sets: below the gate nothing is stamped or cut, from it the dividend, the live weights and the
     open draw follow the one function; a rollback restores the previous group exactly.
Run: python3 tests/test_no_certificate_group_takes_more_than_a_third.py
"""
import os
import _harness
_harness.isolate("nado-test-group-cap-")
import hashlib, json, logging, random, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()
import protocol as P
from ops import account_ops, device_attest, dividend_ops, kv_ops, mining_ops, tpm_enrol
import _attest_fixtures as F

T = _harness.Report()
check = T.check
THIRD = P.GROUP_SHARE_NUM / P.GROUP_SHARE_DEN


def fleet(*rows):
    """({address: weight}, kinds, groups) for rows of (name, kind, group or None, count, weight each)."""
    w, k, g = {}, {}, {}
    for name, kind, group, count, each in rows:
        for i in range(count):
            a = f"{name}{i}"
            w[a], k[a], g[a] = each, kind, group
    return w, k, {a: x for a, x in g.items() if x}


def part(weights, name):
    return sum(v for a, v in weights.items() if a.startswith(name)) / sum(weights.values())


REST = [("pa", "phone", "boot:a", 14, 15), ("pb", "phone", "boot:b", 10, 15), ("ci", "pc", "tpm:1", 20, 15),
        ("cx", "pc", "tpm:2", 15, 15), ("cu", "pc", None, 20, 15), ("hw", "wallet", "ledger", 7, 15)]

# 1 the farm
w, k, g = fleet(("farm", "phone", "boot:farm", 10_000, 15), *REST)
out = mining_ops.share_limited(w, k, g)
check("1. ten thousand phones of one maker held 99 % and hold a third", part(w, "farm") > 0.99 and
      THIRD - 0.01 < part(out, "farm") <= THIRD + 1e-6, part(out, "farm"))
check("1b. under the limit per kind alone they held two thirds", part(mining_ops.share_limited(w, k), "farm") > 0.6)
check("1c. every one of them still earns", min(out.values()) >= 1)
check("1d. the others keep their proportions", len({out[a] for a in out if not a.startswith("farm")}) == 1)

# 2 two farms, and no maker named
w, k, g = fleet(("one", "phone", "boot:x", 5_000, 15), ("two", "pc", "tpm:9", 3_000, 15), *REST)
out = mining_ops.share_limited(w, k, g)
check("2. two farmed makers get a third each", all(THIRD - 0.01 < part(out, n) <= THIRD + 1e-6 for n in ("one", "two")),
      (part(out, "one"), part(out, "two")))
swap = {"boot:x": "tpm:9", "tpm:9": "boot:x"}
check("2b. exchanging the makers' names changes no weight", mining_ops.share_limited(w, k, {a: swap.get(x, x) for a, x in g.items()}) == out)

# 3 the live registrations, by class, group and payout weight, as measured on 2026-12-26 (nothing here names an owner)
LIVE = [("phone", "boot:1", 14, 1645), ("phone", "boot:2", 18, 1225), ("pc", "tpm:INTC", 15, 1760), ("pc", "tpm:IFX", 17, 1100),
        ("pc", "tpm:NTC", 3, 330), ("pc", "tpm:AMD", 3, 365), ("pc", None, 20, 2430), ("wallet", "ledger", 7, 770),
        ("wallet", "trezor", 4, 380)]
w, k, g = fleet(*[(f"r{i}_", kind, group, n, bps * 1000 // n) for i, (kind, group, n, bps) in enumerate(LIVE)])
check("3. today's registrations are paid exactly what they were", mining_ops.share_limited(w, k, g) is w)

# 4 unknown groups
w, k, g = fleet(("u", "pc", None, 200, 15), ("v", "phone", None, 200, 15), ("w", "wallet", "ledger", 40, 15))
check("4. identities of unknown groups are not taken for one group", mining_ops.share_limited(w, k, g) is w)

# 5 liveness, and the invariants over random fleets
w, k, g = fleet(("a", "phone", "boot:x", 500, 15))
check("5. one group alone is not cut", mining_ops.share_limited(w, k, g) is w and mining_ops.share_limited({}, {}, {}) == {})
rng, bad = random.Random(270), []
for run in range(1500):
    names = [f"g{i}" for i in range(rng.randint(1, 6))] + [None]
    odds = [rng.random() ** 3 for _ in names]
    w = {f"i{i}": rng.choice([0, rng.randint(1, 15), rng.randint(1000, 10 ** 6)]) for i in range(rng.randint(1, 200))}
    g = {a: x for a in w for x in rng.choices(names, odds) if x}
    out = mining_ops.share_limited(w, {a: "pc" for a in w}, g)
    held, heads = {}, {}
    for a, x in out.items():
        if x:
            key = g.get(a) or (a,)
            held[key], heads[key] = held.get(key, 0) + x, heads.get(key, 0) + 1
    if any((w[a] > 0) != (out[a] > 0) for a in w):
        bad.append((run, "someone gained or lost everything"))
    big = sorted((x for x in held if isinstance(x, str)), key=lambda x: -held[x])[:2]
    if sum(heads.values()) - sum(heads[b] for b in big) >= P.KIND_FULL_OTHERS and big \
            and held[big[0]] > THIRD * 1.001 * sum(held.values()):
        bad.append((run, held[big[0]] / sum(held.values())))
check("5b. over 1,500 random fleets nobody is cut to nothing, and with fifty others no group passes a third", not bad, bad[:3])

# 6 the group a statement proves
tlv = lambda tag, body: bytes([tag]) + (bytes([len(body)]) if len(body) < 128 else b"\x82" + len(body).to_bytes(2, "big")) + body
ctx = lambda n, body: b"\xbf" + bytes([0x80 | (n >> 7), n & 0x7F]) + tlv(0, body)[1:]


def phone(boot_key):
    app = tlv(0x30, tlv(0x31, tlv(0x30, tlv(4, b"com.x") + tlv(2, b"\x01"))) + tlv(0x31, tlv(4, b"\x01" * 32)))
    hw = ctx(704, tlv(0x30, tlv(4, boot_key) + tlv(1, b"\xff") + tlv(10, b"\x00") + tlv(4, b"\x22" * 32)))
    kd = tlv(0x30, tlv(2, b"\x04") + tlv(10, b"\x01") + tlv(2, b"\x04") + tlv(10, b"\x01") + tlv(4, b"\x33" * 32) + tlv(4, b"")
             + tlv(0x30, ctx(709, tlv(4, app))) + tlv(0x30, hw))
    F.self_signed("leaf", "/CN=k") if not os.path.exists(F.D + "/leaf.der") else None
    F.signed("ph", "/CN=ph", "leaf", ext_conf=f"1.3.6.1.4.1.11129.2.1.17=DER:{kd.hex()}\n")
    return wrap("android-key", F.der("ph"))


def wrap(fmt, cert):
    import base64
    return {"att": base64.urlsafe_b64encode(F.cbor({"fmt": fmt, "attStmt": {"x5c": [cert]}, "authData": b"\x00" * 37})).decode().rstrip("=")}


group_of = device_attest.device_group
check("6. a phone's group is the hash of its maker's boot key", group_of(phone(b"\x11" * 32)) == "boot:" + hashlib.sha256(b"\x11" * 32).hexdigest()
      and group_of(phone(b"\x12" * 32)) != group_of(phone(b"\x11" * 32)))
F.self_signed("tca", "/CN=tca")
# openssl drops a name field's text up to its first dot, so each OID carries a throwaway number in front
F.signed("aik", "/CN=aik", "tca", ext_conf="subjectAltName=critical,dirName:tpm\n[tpm]\n1.2.23.133.2.1=id:494E5443\n2.2.23.133.2.2=INTC\n")
check("6b. a PC chip's is its manufacturer, the same from either of its two routes",
      group_of(wrap("tpm", F.der("aik"))) == "tpm:494E5443" == group_of({"id": "e", "sig": "", "certinfo": ""}, "494e5443")
      == group_of({"id": "e"}, "id:494E5443"), group_of(wrap("tpm", F.der("aik"))))
check("6c. what cannot be read is no group, never an error", [group_of(x) for x in (
    {}, {"id": "e"}, {"att": "%%"}, {"att": 5}, wrap("tpm", b"\x30\x00"), wrap("tpm", F.der("tca")), wrap("android-key", F.der("tca")),
    wrap("packed", F.der("tca")))] == [None] * 8 and group_of({"id": "e"}, "INTEL") is None)
check("6d. a hardware wallet's group is its vendor, and needs no stamp", P.device_group_of("ledger:ab", None) == "ledger"
      and P.device_group_of("trezor:ab", None) == "trezor" and P.device_group_of("ek:ab", None) is None
      and P.device_group_of("ek:ab", "tpm:X") == "tpm:X" and P.device_group_of(None, None) is None)
row = tpm_enrol.new_record.__code__.co_varnames
check("6e. an enrolment row keeps the manufacturer only when it is given", "mfr" in row and len(kv_ops._TPM_ENROL_FIELDS_V3) == 17
      and kv_ops._TPM_ENROL_FIELDS_V3[:-1] == kv_ops._TPM_ENROL_FIELDS_V2)

# 7 chain state, both rule sets
log = logging.getLogger("group-cap")
E, L = 14_100, P.EPOCH_LENGTH
GATE = P.DEVICE_GROUP_CAP_HEIGHT
check("7. the gate opens an epoch and is on from block 1 of a fresh chain", GATE == 1 or GATE % L == 0, GATE)
P.PHONE_KEY_SEASON_HEIGHT = 10 ** 12           # its own test covers seasoning; here every phone may earn
kinds, stamp = {}, {}
with kv_ops.write_txn():
    for i in range(360):
        a = f"farm{i}" if i < 300 else f"rest{i}"
        cls = "android-key" if i < 300 else ("ek" if i % 2 else "ledger")
        account_ops.create_account(a)
        stamp[a] = "boot:farm" if i < 300 else (f"tpm:{i % 5}" if i % 2 else None)
        account_ops.apply_register(address=a, epoch=E, logger=log, height=E * L, group=stamp[a],
                                   device_key=f"{cls}:" + hashlib.sha256(a.encode()).hexdigest(), permanent=cls != "android-key")


def under(gate_epoch):
    for m in (P, account_ops):
        m.DEVICE_GROUP_CAP_HEIGHT = gate_epoch * L
    with kv_ops.write_txn():                   # a new write generation: the registry cache is per generation
        kv_ops.put_account("nobody", {"balance": 0})
    reg = account_ops.get_open_registry(E)
    return reg, dividend_ops.weights_at_epoch(E), dividend_ops.live_weights(reg, E)


check("7b. a register from the gate stamps its group", (kv_ops.get_account("farm0") or {}).get("devgrp") == "boot:farm"
      and "devgrp" not in kv_ops.get_account("rest300"))
reg_old, paid_old, live_old = under(E + 1)
check("7c. below the gate the kind limit alone holds and an entry has its old shape",
      0.6 < part(paid_old, "farm") <= 2 / 3 + 1e-9 and all("group" not in i for i in reg_old.values()), part(paid_old, "farm"))
check("7d. and /device_stats has no groups to name", dividend_ops.group_shares(reg_old, E) == {})
reg, paid, live = under(E)
check("7e. from it the committed dividend holds the maker to a third", THIRD - 0.01 < part(paid, "farm") <= THIRD + 1e-6, part(paid, "farm"))
check("7f. what a wallet is shown live is cut the same way", dividend_ops.referral_split(live, E) == paid
      and dividend_ops.referral_split(live_old, E) == paid_old)
lane = mining_ops.open_lane_weights(reg, E)
check("7g. and so is the open lane", THIRD - 0.01 < part(lane, "farm") <= THIRD + 1e-6, part(lane, "farm"))
shares = dividend_ops.group_shares(reg, E)
check("7h. /device_stats names each known group's part, the largest first", next(iter(shares)) == "boot:farm"
      and shares["boot:farm"]["earning"] == 300 and 3_250 <= shares["boot:farm"]["share_bps"] <= 3_333
      and "ledger" in shares, shares)


def reg_at(a, epoch, height, **kw):
    with kv_ops.write_txn():
        account_ops.apply_register(address=a, epoch=epoch, logger=log, height=height, **kw)


# rollback, over every way a register can touch the field
key = lambda s: "android-key:" + hashlib.sha256(s.encode()).hexdigest()
steps = [("first stamp", dict(device_key=key("d1"), group="boot:1")), ("a new device of another maker", dict(device_key=key("d2"), group="boot:2")),
         ("a renewal without a statement", {}), ("a device that proves no group", dict(device_key=key("d3"), group=None)),
         ("and back", dict(device_key=key("d1"), group="boot:1"))]
want = ["boot:1", "boot:2", "boot:2", None, "boot:1"]
for season in (10 ** 12, 1):                   # with and without the `keystarts` element before the group in the journal
    P.PHONE_KEY_SEASON_HEIGHT = season
    who = f"mover{season}"
    account_ops.create_account(who)
    seen, got = [], []
    for i, (_name, kw) in enumerate(steps):
        seen.append(kv_ops.get_account(who))
        reg_at(who, E + 1 + i * 30, (E + 1 + i * 30) * L, **kw)
        got.append(kv_ops.get_account(who).get("devgrp"))
    check(f"7i. each step leaves the group its statement proves (seasoning {'off' if season > 9 else 'on'})", got == want, got)
    wrong = []
    for i in reversed(range(len(steps))):
        reg_at(who, E + 1 + i * 30, (E + 1 + i * 30) * L, revert=True)
        if kv_ops.get_account(who) != seen[i]:
            wrong.append((steps[i][0], kv_ops.get_account(who), seen[i]))
    check("7j. and a rollback gives every step back exactly", not wrong, wrong[:1])
under(E + 1)
account_ops.create_account("early")
reg_at("early", E, E * L, device_key=key("e"), group="boot:1")
check("7k. below the gate nothing is stamped", "devgrp" not in kv_ops.get_account("early"))

# 8 what the owner reads
nado = open(os.path.join(ROOT, "nado.py")).read()
js = open(os.path.join(ROOT, "static", "interface.js")).read()
check("8. the node serves the groups and the block the limit holds from", '"groups": group_shares(reg, epoch), "group_limit_height": DEVICE_GROUP_CAP_HEIGHT' in nado)
check("8b. the wallet names the limit only once it holds and a group is known", "if (top && dv.height >= dv.group_limit_height)" in js)
stats = json.load(open(os.path.join(ROOT, "static", "i18n", "stats.json")))
ABOUT = {"en": "about", "cs": "asi", "es": "aproximadamente", "pt": "cerca de", "fr": "environ", "de": "etwa", "it": "circa",
         "ru": "примерно", "zh": "约", "ja": "約", "ko": "약", "ar": "تقريب", "hi": "लगभग", "tr": "yaklaşık", "id": "sekitar",
         "vi": "khoảng", "pl": "około"}
check("8c. and says ABOUT a third in every language: with fewer than fifty others the ceiling is higher",
      set(ABOUT) == set(stats) and all(x in stats[l]["stats.groupShare"] for l, x in ABOUT.items()))
T.done()
