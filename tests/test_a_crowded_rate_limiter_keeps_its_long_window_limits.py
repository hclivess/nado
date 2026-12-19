"""A CROWDED RATE LIMITER KEEPS ITS LONG-WINDOW LIMITS.

ops/ratelimit.allow sweeps its map once it holds more than _MAX_KEYS buckets. The sweep used the cutoff of the call
that triggered it for EVERY key, so with the map full (one IPv6 /48 is 65,536 /64 buckets) any 60-second call emptied
the buckets of the hour- and day-long limits and reset them (2026-12-19 review). Pinned here:
  1. after a sweep triggered by a 60 s call, a key at its 3600 s limit is still refused;
  2. a key whose own window has passed is still collected (the sweep still bounds memory).
Run: python3 tests/test_a_crowded_rate_limiter_keeps_its_long_window_limits.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-rl-sweep-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import sys, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from ops import ratelimit as R

fails = []


def check(name, cond):
    print(("PASS  " if cond else "FAIL  ") + name)
    if not cond:
        fails.append(name)


R._MAX_KEYS = 50
real = time.time
t0 = real()
time.time = lambda: t0
for _ in range(3):
    R.allow("198.51.100.7", 3, window=3600)
check("the hourly key is at its limit", not R.allow("198.51.100.7", 3, window=3600))
time.time = lambda: t0 - 300            # a short-window key that will be past its window
R.allow("198.51.100.9", 5, window=60)
time.time = lambda: t0 + 120            # two minutes on: past every 60 s window, inside the hour
for i in range(60):
    R.allow(f"203.0.113.{i}", 5, window=60)
R._last_gc[0] = 0.0
R.allow("192.0.2.1", 5, window=60)       # over the cap: this call sweeps
check("a sweep ran", R._last_gc[0] == t0 + 120)
check("after a 60 s call's sweep the hourly key is still refused", not R.allow("198.51.100.7", 3, window=3600))
check("a key past its own window is collected", "198.51.100.9" not in R._buckets)
time.time = real
print("ALL PASS" if not fails else f"{len(fails)} FAILED: {fails}")
sys.exit(1 if fails else 0)
