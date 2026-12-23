"""WHY A SIGN-UP OR A RENEWAL FAILED, SENT BY THE WALLET ITSELF (operator 2026-12-23: "we need to send data on its own, no
manual intervention"). The kept statements (device_attest.store_sample) say what a phone answered but not whose it was,
so a report from a user ("it happens sometimes") could only be matched by asking them for a time and a screenshot.

One JSON line per event under <home>/index/signup_reports/reports.jsonl. Node-local, never consensus, never a verdict:
the text is the sender's own claim, so nothing may act on it. INVARIANTS, each pinned by
tests/test_the_wallet_reports_a_failed_sign_up_by_itself.py:
  - only the FIELDS below are kept, each cut to its length — the endpoint is public;
  - two files of MAX_BYTES at most: the newest reports push out the oldest, so it cannot fill the disk (Errno 28 once
    stopped a block from being saved) and an old report does not stay for ever;
  - no IP address is written beside the wallet address.

Read them:  python3 -m ops.signup_reports /srv/nado-home/nado/index/signup_reports [address or any text]
"""
import json
import os
import re
import sys
import threading
import time

FIELDS = {"address": 64, "stage": 24, "reason": 400, "fmt": 24, "aaguid": 40, "keyver": 8, "sample": 80,
          "model": 60, "os": 40, "browser": 200, "wallet": 40, "at": 20, "ago": 12}
STAGES = ("device", "submit", "renew", "expired", "accepted")
MAX_BYTES = 4_000_000
_LOCK = threading.Lock()


def clean(body) -> dict:
    """The kept fields of one report, or ValueError when it is not one."""
    if not isinstance(body, dict) or body.get("stage") not in STAGES:
        raise ValueError("not a sign-up report")
    if not re.fullmatch(r"[0-9A-Za-z_]{8,64}", str(body.get("address") or "")):
        raise ValueError("address missing")
    return {k: str(body[k])[:n] for k, n in FIELDS.items() if body.get(k) not in (None, "")}


def store(body, directory=None) -> dict:
    """Append one report; the full file becomes the .old one, replacing the last."""
    rec = {"received": int(time.time()), **clean(body)}
    if directory is None:
        from ops.data_ops import get_home
        directory = os.path.join(get_home(), "index", "signup_reports")
    os.makedirs(directory, exist_ok=True)
    path = os.path.join(directory, "reports.jsonl")
    with _LOCK:
        if os.path.exists(path) and os.path.getsize(path) >= MAX_BYTES:
            os.replace(path, path + ".old")
        with open(path, "a") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    return rec


def read(directory, text="") -> list:
    """Reports holding `text`, oldest first."""
    out = []
    for name in ("reports.jsonl.old", "reports.jsonl"):
        try:
            with open(os.path.join(directory, name)) as f:
                out += [json.loads(line) for line in f if text in line]
        except FileNotFoundError:
            pass
    return out


if __name__ == "__main__":
    for r in read(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else ""):
        print(time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(r["received"])), json.dumps(r, ensure_ascii=False))
