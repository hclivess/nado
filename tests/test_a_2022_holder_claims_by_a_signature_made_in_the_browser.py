"""A 2022 HOLDER CLAIMS BY A SIGNATURE MADE IN THE BROWSER (issue #215; reimburse.py, static/reimburse.html).

Operator 2026-11-29: the 2022 key is pasted into the page and signs there ("it should be available to sign from the browser
with the private key pasted locally into the website"); the payout is manual, from the treasury, after the vote. The server
receives the public key, the two addresses and the signature — never the key. Pinned:
  1. Ed25519 verification is RFC 8032's: its test vectors verify, a changed message or signature does not;
  2. the 2022 formats: vectors made by the 2022 code itself (tests/fixtures/nado2022_vectors.json) give the same address and
     verify — and EVERY address of doc/previous-network-snapshot.md (1,583 accounts and the excluded premine) passes the 2022
     checksum (BLAKE2b-2 of the address body's Python repr), so the rule is the network's, not a guess;
  3. the snapshot reads as published: 1,583 accounts, 125129.4077770121 NADO, the premine and the burn address claimable by
     no one;
  4. a claim is recorded only when every part holds — a key of that address, a signature over the exact message, a valid NADO
     address to repay, an address in the snapshot — and each refusal says why with its own code;
  5. a later valid claim for the same 2022 address replaces the earlier one (a holder may change the address to be repaid),
     kept on disk, and the public list adds up;
  6. what a claim is worth at today's rate;
  7. no replay: a published signature is refused once stale, and never over a newer claim.
Run: python3 tests/test_a_2022_holder_claims_by_a_signature_made_in_the_browser.py
"""
import _harness
HOME = _harness.isolate("nado-test-reimburse-", exec_state=False)
import json, os, re, sys

T = _harness.Report()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import reimburse as R   # noqa: E402

# 1. RFC 8032 §7.1, tests 1 and 2
for pk, m, s in [("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", "",
                  "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"),
                 ("3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c", "72",
                  "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00")]:
    P, M, S = bytes.fromhex(pk), bytes.fromhex(m), bytes.fromhex(s)
    bad = bytearray(S); bad[5] ^= 1
    T.check(f"1. RFC 8032 vector {pk[:8]}… verifies, and not with the message or the signature changed",
            R.ed25519_verify(P, M, S) and not R.ed25519_verify(P, M + b"x", S) and not R.ed25519_verify(P, M, bytes(bad)))

# 2. the 2022 formats
V = json.load(open(os.path.join(ROOT, "tests", "fixtures", "nado2022_vectors.json")))["vectors"]
T.check(f"2. the 2022 code's own vectors: the same address from each public key, and every signature verifies ({len(V)})",
        len(V) == 4 and all(R.address_2022(v["public_key"]) == v["address"]
                            and R.ed25519_verify(bytes.fromhex(v["public_key"]), v["message"].encode(), bytes.fromhex(v["signature"])) for v in V))
T.check("…and the claim message is the one they signed, word for word",
        all(R.message(v["address"], "3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f", v["at"]).decode() == v["message"] for v in V))
snap_text = open(R.SNAPSHOT_PATH, encoding="utf-8").read()
every = re.findall(r"`(ndo[0-9a-f]{46})`", snap_text)
import hashlib   # noqa: E402
cs = lambda a: hashlib.blake2b(repr(a[:-4]).encode(), digest_size=2).hexdigest() == a[-4:]   # noqa: E731
T.check(f"…every address in the snapshot passes the 2022 checksum — the repr rule is the network's ({sum(map(cs, every))} of {len(every)})",
        len(every) >= 1584 and all(cs(a) for a in every))

# 3. the snapshot
S = R.snapshot()
premine = "ndo18c3afa286439e7ebcb284710dbd4ae42bdaf21b80137b"
T.check(f"3. the snapshot reads as published: {len(S)} accounts, {R.nado(sum(S.values()))} NADO",
        len(S) == 1583 and R.nado(sum(S.values())) == "125129.4077770121")
T.check("…the premine and the burn address are claimable by no one", premine not in S and "burn" not in S)

# 4. a claim — the vectors' own addresses stand in the snapshot for this test (their keys hold nothing on the real one)
NEW = "3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f"
NEW2 = "0326002684ce3542c6219e51dfd2566c0154d8e49e734227cb"
ok_new = lambda a: a in (NEW, NEW2)   # noqa: E731
AT = V[0]["at"]
R._snap = dict(S, **{v["address"]: 12345 * R.RAW for v in V})
v0, v1 = V[0], V[1]
good = {"old": v0["address"], "new": NEW, "at": AT, "public_key": v0["public_key"], "signature": v0["signature"]}
err, row = R.check(good, ok_new, now=AT)
T.check("4. a claim with that address's key, a signature over the exact message and a valid new address is accepted",
        err is None and row["old"] == v0["address"] and row["balance_raw"] == 12345 * R.RAW and "private_key" not in row)
cases = [
    ("another address's public key", dict(good, public_key=v1["public_key"]), "key"),
    ("a signature by another key", dict(good, signature=v1["signature"]), "sig"),
    ("the same signature naming a different new address", dict(good, new="0326002684ce3542c6219e51dfd2566c0154d8e49e734227cb"), "sig"),
    ("the same signature with another signing time", dict(good, at=AT + 1), "sig"),
    ("a new address that is not a NADO address", dict(good, new="burn"), "badNew"),
    ("an address not in the snapshot", dict(good, old="ndo18c3afa286439e7ebcb284710dbd4ae42bdaf21b80137b"), "notIn"),
    ("a missing field", {k: x for k, x in good.items() if k != "signature"}, "form"),
    ("a public key that is not hex", dict(good, public_key="zz" * 32), "form"),
]
for name, claim, code in cases:
    e, _ = R.check(claim, ok_new, now=AT)
    T.check(f"…refused, code {code}: {name}", e is not None and e[0] == code, e)
e, _ = R.check(dict(good, new="0326002684ce3542c6219e51dfd2566c0154d8e49e734227cb"), lambda a: True, now=AT)
T.check("…a signature does not carry over to another new address (the message names it)", e is not None and e[0] == "sig", e)

# 5. the store
path = os.path.join(HOME, "private", "reimburse_claims.json")
C = R.Claims(path)
C.put(row)
claim2 = dict(good, new=NEW)
e2, row2 = R.check(claim2, ok_new, now=AT)
C.put(row2)
C2 = R.Claims(path)
T.check("5. claims are kept on disk, one per 2022 address — a later valid claim replaces the earlier", len(C2.rows) == 1 and C2.get(v0["address"])["new"] == NEW)
s = C2.summary()
T.check(f"…and the public list adds up: {s['count']} claim, {s['claimed']} NADO of {s['snapshot_total']}",
        s["count"] == 1 and s["claimed"] == "12345" and s["claims"][0]["balance"] == "12345")
T.check("…written atomically (no half file left beside it)", not os.path.exists(path + ".tmp"))
# 6. THE PAYOUT RATIO (operator 2026-11-29: "decided by nado mined per minute in protocol core" — today's actual rate against
# the 2022 network's maximum): today's block reward 0.0194 NADO (BASE_SUBSIDY x the bond-elastic multiplier, measured on the
# chain that day) every 6 s is 0.194 a minute; 2022's cap was 0.5 NADO a 60 s block — a ratio of 0.388
rate = R.rate_today_raw_per_min(194_000_000, 6)
T.check("6. today's rate is the block reward x 60 / BLOCK_TIME, 2022's the 0.5 NADO cap a minute",
        rate == 1_940_000_000 and R.RATE_2022_RAW_PER_MIN == 5_000_000_000 and R.nado(rate) == "0.194")
T.check(f"…and the most a balance can be repaid is its 2022 balance x 0.388, rounded down (777 NADO -> {R.nado(R.max_claimable(777 * R.RAW, rate))})",
        R.max_claimable(777 * R.RAW, rate) == 3_014_760_000_000 and R.max_claimable(1, rate) == 0)
s2 = C2.summary(rate)
T.check(f"…shown in the public list beside each claim, with the ratio and the total ({s2['ratio']}, {s2['max_claimable_total']} NADO)",
        s2["ratio"] == "0.3880" and s2["claims"][0]["max_claimable"] == "4789.86" and s2["max_claimable_total"] == "4789.86"
        and C2.summary()["ratio"] is None and C2.summary()["claims"][0]["max_claimable"] is None)
# 7. NO REPLAY (operator 2026-11-29: "make sure that there is no way to abuse the system"): the public list publishes every
# signature, and a later valid claim replaces an earlier one — without a signing time, anyone could resubmit a holder's OLD
# claim and switch the payout back. A claim carries the time it was signed; it is taken only near that time and only if newer
e, _ = R.check(good, ok_new, now=AT + R.FRESH_S + 1)
T.check(f"7. a claim is taken only within {R.FRESH_S} s of its own signing time: an old signature is refused", e is not None and e[0] == "stale", e)
later = {"old": v0["address"], "new": NEW2, "at": v0["later"]["at"], "public_key": v0["public_key"], "signature": v0["later"]["signature"]}
e, newer = R.check(later, ok_new, now=v0["later"]["at"], prev=row)
T.check("…a holder re-signing later replaces their claim (the new address to repay)", e is None and newer["new"] == NEW2 and newer["signed_at"] == AT + 100, e)
e, _ = R.check(good, ok_new, now=AT + 150, prev=newer)
T.check("…and their earlier, published signature cannot be replayed to switch it back — even while still fresh", e is not None and e[0] == "stale", e)
e, _ = R.check(later, ok_new, now=v0["later"]["at"], prev=newer)
T.check("…nor the same claim be resubmitted over itself", e is not None and e[0] == "stale", e)
T.done("ALL PASS — a 2022 holder claims by a signature made in the browser")
