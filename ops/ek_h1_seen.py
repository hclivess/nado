"""How many real TPMs carry a high-range (H-1) RSA-2048 endorsement certificate, and is it the same key? (a count)

The TCG EK Credential Profile defines a low-range RSA-2048 EK certificate (NV 0x01C00002, the one every NADO client
enrols) and a high-range one, H-1 (NV 0x01C00012), which newer chips are moving to. The app reads H-1 beside the
enrolment (never into it) and the relay counts, per chip, whether it is absent, uncertified, the same key, or another
key a vendor root vouches for. That count decides what an H-1-only chip's enrolment rule should be.

KEEPS COUNTS, NEVER A CERTIFICATE. One row per chip, keyed by a hash of its already-verified low-range identity, so a
chip run a hundred times is one chip. Bounded: the low-range chain must verify to a pinned root before a row is
written, and the file holds at most MAX_CHIPS rows.
COUNTED ONLY ONCE THE CHIP PROVED IT IS THERE (2026-12-18 re-review). /tpm_enrol_id checks a certificate chain, not
possession, and EK certificates are public: anyone could post two real chips' certificates as each other's H-1 and
make both read second_certified_key, or re-post a chip's chain to overwrite its row, steering the very count this
exists to decide on. So a measurement is kept PENDING under the enrolment id it was asked for, and becomes the chip's
counted verdict only when that enrolment is proven on chain (challengers answered: the chip was present); a counted
verdict is never overwritten. INVARIANT: summary() counts confirmed rows only.
FIRST WORD PER ENROLMENT, AND NO EVICTION WHILE IT CAN STILL PROVE (2026-12-18, second pass). The enrolment id is a hash
of public inputs (the EK chain and the AIK, both in the on-chain tpm_enrol), so once the enrolment was posted anyone could
re-post it with another H-1 and REPLACE the owner's pending verdict, or post eight made-up AIKs for the same chip and
push the owner's entry out. The owner's app asks for the id BEFORE it can post the enrolment, with an AIK nobody else
has seen, so the owner's request is always first: a later request for the same id changes nothing. A full list refuses
new entries until its oldest is older than PENDING_KEEP_S (far past any enrolment's life), and a proven entry is
promoted before anything is evicted.
A BORROWED CERTIFICATE IS NOT A SECOND KEY. A chip's verdict is "second_certified_key" whenever its H-1 chains to a
pinned root under another identity; another chip's public low-range certificate does that too. When that identity is
another measured chip's low-range key, the totals count it as another_chips_key instead.
INVARIANT: tests/test_a_second_endorsement_key_is_counted_never_enrolled.py
"""
import hashlib
import json
import os
import threading
import time

from ops.files import write_json

MAX_CHIPS = 5000
MAX_CERT_HEX = 8192          # an EK certificate is ~1-2 KB; anything larger is not one
MAX_PENDING = 8              # pending measurements kept per chip, until one's enrolment is proven
PENDING_KEEP_S = 6 * 3600    # a pending entry is never evicted younger than this; an enrolment lives ~300 blocks (~35 min)
_lock = threading.Lock()


def _path(home):
    return os.path.join(home, "ek_h1_seen.json")


def _load(home):
    try:
        with open(_path(home)) as f:
            rows = json.load(f)
        return rows if isinstance(rows, dict) else {}
    except (OSError, ValueError):
        return {}


def _chip_key(identity):
    return hashlib.blake2b(str(identity).encode(), digest_size=12, person=b"nado-ek-h1").hexdigest()


def _promote(rows, key, proven):
    """Make the newest proven pending entry of `key` its counted verdict. True when it did."""
    r = rows.get(key)
    if proven is None or not isinstance(r, dict) or "h1" in r:
        return False
    for p in reversed(r.get("pending") or []):
        if not (isinstance(p, list) and len(p) >= 2):
            continue
        try:
            ok = bool(proven(p[0]))
        except Exception:
            ok = False
        if ok:
            rows[key] = {"mfr": r.get("mfr", ""), "h1": p[1]}
            if len(p) >= 4 and p[3]:
                rows[key]["hk"] = p[3]
            return True
    return False


def note(home, l1_identity, manufacturer, h1_hex, l1_path, verify, enrol_id="", proven=None, now=None):
    """Record one measured chip. `h1_hex` is the client's "ek_h1" (None = the chip has none). `l1_path` is the verified
    low-range chain; its issuers are offered to the H-1 check, since one vendor CA issues both. `verify(chain)` is the
    node's offline kernel (attest_native.verify_ek with the block time bound). `enrol_id` is the enrolment this request
    is for: the verdict stays pending under it until summary() sees that enrolment proven. Returns the verdict
    recorded, or None."""
    if not l1_identity or not (isinstance(enrol_id, str) and 0 < len(enrol_id) <= 64):
        return None
    row = {"mfr": str(manufacturer or "")[:40], "h1": "none"}
    hk = ""
    if h1_hex is not None:
        try:
            if not isinstance(h1_hex, str) or len(h1_hex) > MAX_CERT_HEX:
                raise ValueError
            der = bytes.fromhex(h1_hex)
        except ValueError:
            row["h1"] = "unreadable"
        else:
            v = verify([der] + [bytes(c) for c in l1_path[1:]]) or {}
            ident = v.get("identity") or v.get("ek_identity")
            if not v.get("ok"):
                row["h1"] = "not_certified"
            elif str(ident) == str(l1_identity):
                row["h1"] = "same_key"                 # the chip stores its one key's certificate twice
            else:
                row["h1"] = "second_certified_key"     # another key a pinned vendor root vouches for
                hk = _chip_key(ident)                  # to tell a borrowed low-range certificate apart (docstring)
    key = _chip_key(l1_identity)
    now = time.time() if now is None else float(now)
    with _lock:
        rows = _load(home)
        if key not in rows and len(rows) >= MAX_CHIPS:
            return None
        if _promote(rows, key, proven):                 # proven first, so nothing below can evict it
            _save(home, rows)
            return None
        cur = rows.get(key) if isinstance(rows.get(key), dict) else {}
        if "h1" in cur:                                  # already counted from a proven enrolment: never overwritten
            return None
        pend = [p for p in (cur.get("pending") or []) if isinstance(p, list) and len(p) >= 2]
        if any(p[0] == enrol_id for p in pend):          # the first request for an enrolment is the owner's (docstring)
            return None
        if len(pend) >= MAX_PENDING:
            if now - float(pend[0][2] if len(pend[0]) >= 3 else 0) < PENDING_KEEP_S:
                return None                              # the oldest may still prove: refuse the newcomer, keep it
            pend = pend[1:]
        pend.append([enrol_id, row["h1"], int(now), hk])
        rows[key] = {"mfr": row["mfr"], "pending": pend}
        _save(home, rows)
    return row


def _save(home, rows):
    write_json(_path(home), rows, sort_keys=True)


def summary(home, proven=None):
    """Counts only: chips measured, and how many hold no H-1, an uncertified one, the same key, or a second key.
    `proven(enrol_id) -> bool` says whether that enrolment is proven on chain; a pending measurement whose enrolment
    is proven becomes the chip's counted verdict (written back), and only counted verdicts enter the totals."""
    with _lock:
        rows = _load(home)
        changed = False
        for k in list(rows):
            changed = _promote(rows, k, proven) or changed
        if changed:
            _save(home, rows)
    counted = [r for r in rows.values() if isinstance(r, dict) and "h1" in r]
    out = {"chips_measured": len(counted), "pending": len(rows) - len(counted), "none": 0, "unreadable": 0,
           "not_certified": 0, "same_key": 0, "second_certified_key": 0, "another_chips_key": 0,
           "second_key_by_manufacturer": {}, "by_manufacturer": {}}
    for r in counted:
        m = r.get("mfr") or "?"
        out["by_manufacturer"][m] = out["by_manufacturer"].get(m, 0) + 1    # whose chips the PCs here carry (#270)
        k = r.get("h1")
        if k == "second_certified_key" and r.get("hk") and r.get("hk") in rows:
            k = "another_chips_key"                    # a borrowed low-range certificate (docstring)
        if k in out:
            out[k] += 1
        if k == "second_certified_key":
            out["second_key_by_manufacturer"][m] = out["second_key_by_manufacturer"].get(m, 0) + 1
    return out
