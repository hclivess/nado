"""reimburse.py — NADO 2022 reimbursement claims (issue #215; operator 2026-11-29).

A holder of the previous network (NADO 2022) proves they own one of its addresses and names the NADO address to be repaid
to. The payout itself is MANUAL, from the treasury, after the distribution is voted on and received (operator) — so this
module only collects and verifies claims; it moves no money and touches no consensus state.

THE KEY NEVER LEAVES THE HOLDER'S BROWSER (operator: "it should be available to sign from the browser with the private key
pasted locally into the website"; CLAUDE.md §8). static/reimburse.html derives the 2022 public key and address from the
pasted key and signs the claim message in the page; the server receives the public key, the two addresses and the
signature, never the key.

The 2022 formats, from the 2022 code (git 3a5dd344: Curve25519.py, address.py, hashing.py):
  - a key is a raw Ed25519 seed (32 bytes, hex); a signature is Ed25519 over the message bytes;
  - an address is "ndo" + the public key's first 42 hex chars + a 2-byte BLAKE2b checksum of THAT STRING'S Python repr
    (quotes included: hashing.blake2b_hash hashed repr(data)). All 1,584 addresses of doc/previous-network-snapshot.md
    validate under this rule (tests/test_a_2022_holder_claims_by_a_signature_made_in_the_browser.py).

Ed25519 is verified here in pure Python (RFC 8032 §5.1.7): the node signs with ML-DSA-44 and carries no Ed25519 library,
and a claim is verified once — a few milliseconds each for at most 1,584 claimants.
"""
import hashlib
import json
import os
import re
import threading
import time

SNAPSHOT_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "doc", "previous-network-snapshot.md")
RAW = 10_000_000_000                                   # 1 NADO in raw units, the 2022 ledger's as today's
MESSAGE = "NADO 2022 reimbursement claim\nold: {old}\nnew: {new}\nat: {at}"   # what the holder signs, word for word
# A CLAIM CARRIES THE TIME IT WAS SIGNED (2026-11-29, operator: "make sure that there is no way to abuse the system"). Without
# it a signature was valid forever, and the public list publishes every signature: when a holder changed the address to be
# repaid, anyone could resubmit the OLD signature and switch the payout back. Now a claim is taken only within FRESH_S of its
# own time and only if newer than the claim it replaces, so a published signature cannot be replayed.
FRESH_S = 600


# ---- Ed25519 verification, RFC 8032 §5.1.7 (pure Python; the reference algorithm) -------------------------------------
_p = 2 ** 255 - 19
_L = 2 ** 252 + 27742317777372353535851937790883648493
_d = (-121665 * pow(121666, _p - 2, _p)) % _p
_I = pow(2, (_p - 1) // 4, _p)


def _recover_x(y, sign):
    if y >= _p:
        return None
    x2 = (y * y - 1) * pow(_d * y * y + 1, _p - 2, _p)
    if x2 == 0:
        return None if sign else 0
    x = pow(x2, (_p + 3) // 8, _p)
    if (x * x - x2) % _p != 0:
        x = x * _I % _p
    if (x * x - x2) % _p != 0:
        return None
    if (x & 1) != sign:
        x = _p - x
    return x


def _decompress(b):
    if len(b) != 32:
        return None
    y = int.from_bytes(b, "little")
    sign = y >> 255
    y &= (1 << 255) - 1
    x = _recover_x(y, sign)
    return None if x is None else (x, y, 1, x * y % _p)


def _add(P, Q):
    A = (P[1] - P[0]) * (Q[1] - Q[0]) % _p
    B = (P[1] + P[0]) * (Q[1] + Q[0]) % _p
    C = 2 * P[3] * Q[3] * _d % _p
    D = 2 * P[2] * Q[2] % _p
    E, F, G, H = B - A, D - C, D + C, B + A
    return (E * F % _p, G * H % _p, F * G % _p, E * H % _p)


def _mul(s, P):
    Q = (0, 1, 1, 0)
    while s > 0:
        if s & 1:
            Q = _add(Q, P)
        P = _add(P, P)
        s >>= 1
    return Q


def _equal(P, Q):
    return (P[0] * Q[2] - Q[0] * P[2]) % _p == 0 and (P[1] * Q[2] - Q[1] * P[2]) % _p == 0


_G = _decompress(bytes.fromhex("5866666666666666666666666666666666666666666666666666666666666666"))


def ed25519_verify(public: bytes, message: bytes, signature: bytes) -> bool:
    """RFC 8032 Ed25519 verification: True iff `signature` is `public`'s over `message`."""
    if len(public) != 32 or len(signature) != 64:
        return False
    A = _decompress(public)
    R = _decompress(signature[:32])
    if A is None or R is None:
        return False
    s = int.from_bytes(signature[32:], "little")
    if s >= _L:
        return False
    h = int.from_bytes(hashlib.sha512(signature[:32] + public + message).digest(), "little") % _L
    return _equal(_mul(s, _G), _add(R, _mul(h, A)))


# ---- the 2022 address ------------------------------------------------------------------------------------------------
def address_2022(public_hex: str) -> str:
    """The NADO 2022 address of an Ed25519 public key (hex): "ndo" + its first 42 hex chars + the 2-byte BLAKE2b checksum
    of that string's Python repr — the 2022 code hashed repr(data), so the quotes are part of what was hashed."""
    body = "ndo" + public_hex[:42]
    return body + hashlib.blake2b(repr(body).encode(), digest_size=2).hexdigest()


# ---- the snapshot ----------------------------------------------------------------------------------------------------
_ROW = re.compile(r"^\|\s*\d+\s*\|\s*`(ndo[0-9a-f]{46})`\s*\|\s*([0-9.]+)\s*\|")
_snap = None


def snapshot():
    """{2022 address: balance in raw units} — the accounts of doc/previous-network-snapshot.md (the premine and the burn
    address are not in its table, so they cannot be claimed)."""
    global _snap
    if _snap is None:
        out = {}
        with open(SNAPSHOT_PATH, encoding="utf-8") as f:
            for line in f:
                m = _ROW.match(line)
                if m:
                    whole, _, frac = m.group(2).partition(".")
                    out[m.group(1)] = int(whole) * RAW + int((frac + "0" * 10)[:10])
        _snap = out
    return _snap


def nado(raw: int) -> str:
    """Raw units as a decimal NADO string, exact."""
    return f"{raw // RAW}.{raw % RAW:010d}".rstrip("0").rstrip(".")


# ---- the payout ratio ------------------------------------------------------------------------------------------------
# MAX CLAIMABLE = the 2022 balance x (NADO mined a minute today / NADO mined a minute on the 2022 network) — operator
# 2026-11-29: "decided by nado mined per minute in protocol core", today's ACTUAL rate against 2022's maximum, so the ratio
# moves with how much NADO is bonded. Today: the chain's current block reward (BASE_SUBSIDY x the bond-elastic multiplier,
# ops/block_ops.get_block_reward) x 60 / protocol.BLOCK_TIME. 2022: block_ops.get_block_reward's reward_cap, 5,000,000,000
# raw (0.5 NADO) a block, one block every 60 s (memserver.block_time; git 3a5dd344) — 0.5 NADO a minute.
RATE_2022_RAW_PER_MIN = 5_000_000_000


def rate_today_raw_per_min(block_reward_raw: int, block_time_s: int) -> int:
    """NADO (raw) minted a minute today at the current block reward."""
    return block_reward_raw * 60 // block_time_s


def max_claimable(balance_raw: int, today_raw_per_min: int) -> int:
    """The most a 2022 balance can be repaid (raw), at today's rate against 2022's — exact integers, rounded down."""
    return balance_raw * today_raw_per_min // RATE_2022_RAW_PER_MIN


# ---- the claims ------------------------------------------------------------------------------------------------------
def message(old: str, new: str, at: int) -> bytes:
    return MESSAGE.format(old=old, new=new, at=int(at)).encode()


def check(claim: dict, valid_new, now=None, prev=None):
    """(error or None, the normalised claim): `claim` = {old, new, public_key, signature} (hex); `valid_new(address)` says
    whether `new` is a NADO address the treasury can pay; `prev` the claim this one would replace (or None); `now` the time.
    An error is (code, message): the page shows the code's own translation (static/i18n/reimb.json), the message is for
    everyone else."""
    now = int(time.time()) if now is None else int(now)
    try:
        old, new = str(claim["old"]).strip(), str(claim["new"]).strip()
        pub, sig = str(claim["public_key"]).strip().lower(), str(claim["signature"]).strip().lower()
        at = int(claim["at"])
    except (KeyError, TypeError, ValueError):
        return ("form", "a claim needs old, new, public_key, signature and at"), None
    if not re.fullmatch(r"[0-9a-f]{64}", pub) or not re.fullmatch(r"[0-9a-f]{128}", sig):
        return ("form", "the public key or signature is not hex of the right length"), None
    if old not in snapshot():
        return ("notIn", "that address is not in the 2022 snapshot (or held nothing at its end)"), None
    if address_2022(pub) != old:
        return ("key", "the public key does not belong to that 2022 address"), None
    if not valid_new(new):
        return ("badNew", "the new address is not a valid NADO address"), None
    if not ed25519_verify(bytes.fromhex(pub), message(old, new, at), bytes.fromhex(sig)):
        return ("sig", "the signature does not verify — the claim was not signed by that address's key"), None
    # INVARIANT (replay): checked AFTER the signature, so the time judged is the one the key signed
    if abs(now - at) > FRESH_S:
        return ("stale", "the claim was signed too long ago (or the device clock is wrong) — sign it again"), None
    if prev is not None and at <= int(prev.get("signed_at", 0)):
        return ("stale", "a newer claim for this address is already recorded"), None
    return None, {"old": old, "new": new, "public_key": pub, "signature": sig, "signed_at": at, "balance_raw": snapshot()[old]}


class Claims:
    """The claims, one per 2022 address (a later valid claim replaces an earlier one: a holder may change the address
    they want repaid to until the treasury pays), kept as JSON at `path` and written atomically."""

    def __init__(self, path):
        self.path, self.lock = path, threading.Lock()
        try:
            with open(path) as f:
                self.rows = json.load(f)
        except (OSError, ValueError):
            self.rows = {}

    def put(self, row):
        with self.lock:
            prev = self.rows.get(row["old"])
            row = dict(row, at=int(time.time()), first_at=(prev or {}).get("first_at", int(time.time())))
            self.rows[row["old"]] = row
            tmp = self.path + ".tmp"
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            with open(tmp, "w") as f:
                json.dump(self.rows, f, sort_keys=True)
            os.replace(tmp, self.path)
            return row

    def get(self, old):
        return self.rows.get(old)

    def summary(self, today_raw_per_min=None):
        """The public list: every claim (2022 address, NADO address, balance, and its max claimable when today's rate
        is known), the count and the totals."""
        rows = sorted(self.rows.values(), key=lambda r: -r["balance_raw"])
        claimed = sum(r["balance_raw"] for r in rows)
        total = sum(snapshot().values())
        rate = today_raw_per_min
        out = {"claims": [dict(r, balance=nado(r["balance_raw"]),
                               max_claimable=None if rate is None else nado(max_claimable(r["balance_raw"], rate))) for r in rows],
               "count": len(rows), "accounts": len(snapshot()), "claimed": nado(claimed), "snapshot_total": nado(total),
               "rate_2022_per_min": nado(RATE_2022_RAW_PER_MIN),
               "rate_today_per_min": None if rate is None else nado(rate),
               "ratio": None if rate is None else f"{rate / RATE_2022_RAW_PER_MIN:.4f}",
               "max_claimable_total": None if rate is None else nado(sum(max_claimable(r["balance_raw"], rate) for r in rows))}
        return out
