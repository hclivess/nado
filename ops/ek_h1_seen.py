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
INVARIANT: tests/test_a_second_endorsement_key_is_counted_never_enrolled.py
"""
import hashlib
import json
import os
import threading

MAX_CHIPS = 5000
MAX_CERT_HEX = 8192          # an EK certificate is ~1-2 KB; anything larger is not one
MAX_PENDING = 8              # pending measurements kept per chip (newest), until one's enrolment is proven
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


def note(home, l1_identity, manufacturer, h1_hex, l1_path, verify, enrol_id=""):
    """Record one measured chip. `h1_hex` is the client's "ek_h1" (None = the chip has none). `l1_path` is the verified
    low-range chain; its issuers are offered to the H-1 check, since one vendor CA issues both. `verify(chain)` is the
    node's offline kernel (attest_native.verify_ek with the block time bound). `enrol_id` is the enrolment this request
    is for: the verdict stays pending under it until summary() sees that enrolment proven. Returns the verdict
    recorded, or None."""
    if not l1_identity or not (isinstance(enrol_id, str) and 0 < len(enrol_id) <= 64):
        return None
    row = {"mfr": str(manufacturer or "")[:40], "h1": "none"}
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
    key = hashlib.blake2b(str(l1_identity).encode(), digest_size=12, person=b"nado-ek-h1").hexdigest()
    with _lock:
        rows = _load(home)
        if key not in rows and len(rows) >= MAX_CHIPS:
            return None
        cur = rows.get(key) if isinstance(rows.get(key), dict) else {}
        if "h1" in cur:                                  # already counted from a proven enrolment: never overwritten
            return None
        pend = [p for p in (cur.get("pending") or []) if isinstance(p, list) and len(p) == 2 and p[0] != enrol_id]
        pend = (pend + [[enrol_id, row["h1"]]])[-MAX_PENDING:]
        rows[key] = {"mfr": row["mfr"], "pending": pend}
        _save(home, rows)
    return row


def _save(home, rows):
    tmp = _path(home) + ".tmp"
    with open(tmp, "w") as f:
        json.dump(rows, f, sort_keys=True)
    os.replace(tmp, _path(home))


def summary(home, proven=None):
    """Counts only: chips measured, and how many hold no H-1, an uncertified one, the same key, or a second key.
    `proven(enrol_id) -> bool` says whether that enrolment is proven on chain; a pending measurement whose enrolment
    is proven becomes the chip's counted verdict (written back), and only counted verdicts enter the totals."""
    with _lock:
        rows = _load(home)
        changed = False
        if proven is not None:
            for k, r in rows.items():
                if not isinstance(r, dict) or "h1" in r:
                    continue
                for eid, verdict in reversed(r.get("pending") or []):
                    try:
                        ok = bool(proven(eid))
                    except Exception:
                        ok = False
                    if ok:
                        rows[k] = {"mfr": r.get("mfr", ""), "h1": verdict}
                        changed = True
                        break
        if changed:
            _save(home, rows)
    counted = [r for r in rows.values() if isinstance(r, dict) and "h1" in r]
    out = {"chips_measured": len(counted), "pending": len(rows) - len(counted), "none": 0, "unreadable": 0,
           "not_certified": 0, "same_key": 0, "second_certified_key": 0, "second_key_by_manufacturer": {}}
    for r in counted:
        k = r.get("h1")
        if k in out:
            out[k] += 1
        if k == "second_certified_key":
            m = r.get("mfr") or "?"
            out["second_key_by_manufacturer"][m] = out["second_key_by_manufacturer"].get(m, 0) + 1
    return out
