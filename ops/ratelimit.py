"""Lean per-IP sliding-window rate limiter for the HTTP API (anti-spam / anti-DoS).

The open lane is fee-exempt (register/heartbeat cost no coins), so the lane CAP stops spam from
buying extra block share — but a flood could still bloat the mempool/state and take a node down.
This bounds the submission rate per source IP. Called from the single-threaded Tornado IOLoop
(async get/post), so no lock is needed. Memory is bounded by an opportunistic sweep.
"""
import time
from collections import deque, defaultdict

_buckets = defaultdict(deque)
_MAX_KEYS = 100_000
_last_gc = [0.0]      # time-gate for the over-cap sweep (see allow)
# EACH KEY IS SWEPT BY ITS OWN WINDOW (2026-12-19 review). The sweep used the CURRENT call's cutoff for every key, so
# once the map passed _MAX_KEYS (one /48 is 65k /64s) any 60 s call emptied the 3600 s and 86400 s buckets and reset
# those limits. INVARIANT: the sweep never drops a timestamp younger than the longest window that key was asked with.
_windows = {}

# (The progressive per-IP registration budget and the per-IP identity cap that lived here were RETIRED at gen 25:
#  an open-lane identity now costs an attested device — doc/device-attestation.md.)


def _bucket_key(key: str) -> str:
    """The bucket a call counts against: an IPv6 address (bare, or as the last `|` part of a prefixed key such as
    "stwo_relay|<ip>") counts as its /64.

    IPV6 ROTATION (audit 2026-09-24, lower; confirmed 2026-10-18): a host is normally given a whole /64, so keying on the
    full address gave one machine 2^64 fresh buckets — every per-IP limit defeated by changing the interface ID. IPv4
    and anything that is not an address are unchanged."""
    import ipaddress
    head, sep, tail = str(key).rpartition("|")
    cand = tail.strip("[]")
    try:
        a = ipaddress.ip_address(cand)
    except ValueError:
        return key
    if a.version != 6 or a.ipv4_mapped:
        return key if not (a.version == 6 and a.ipv4_mapped) else head + sep + str(a.ipv4_mapped)
    return head + sep + str(ipaddress.ip_network(f"{a}/64", strict=False))


def allow(ip: str, limit: int, window: float = 60.0) -> bool:
    """True if `ip` has made fewer than `limit` calls in the last `window` seconds (and records this
    one). False (caller should return HTTP 429) once over the limit. IPv6 counts per /64 (_bucket_key)."""
    ip = _bucket_key(ip)
    now = time.time()
    cutoff = now - window
    dq = _buckets[ip]
    if window > _windows.get(ip, 0.0):
        _windows[ip] = window
    while dq and dq[0] < cutoff:
        dq.popleft()
    if len(dq) >= limit:
        return False
    dq.append(now)
    # opportunistic GC so the map can't grow unbounded — TIME-GATED (audit): once over the cap, the
    # ungated sweep ran the full O(100k) scan on EVERY request until the map shrank, so the exact
    # condition it defends against (an IP-diverse scan) turned each request into a full-map walk.
    if len(_buckets) > _MAX_KEYS and now - _last_gc[0] >= 60:
        _last_gc[0] = now
        for k in list(_buckets.keys()):
            d = _buckets[k]
            kc = now - _windows.get(k, window)
            while d and d[0] < kc:
                d.popleft()
            if not d:
                del _buckets[k]
                _windows.pop(k, None)
    return True
