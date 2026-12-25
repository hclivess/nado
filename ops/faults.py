"""Errors the node survives, on record.

Many best-effort steps (pruning, telemetry, putting a rolled-back transaction back in the pool, clearing a cache) must not
stop the work around them, so they catch every exception. Until 2026-12-25 most did it silently: a prune that failed on
every block, or a cache listener that raised on every commit, looked exactly like a healthy node.

`note()` inside such a handler keeps, per place in the code: how often, since when, the last time, and the exception's TYPE
and line. /status shows that (never the message: it can hold an address or a path). The message goes to the node's own log,
on the first occurrence and then at most once an hour per place. It never raises, never blocks and changes no result, so it
is safe in consensus code. `expected` names the types that are normal at that place (a malformed request is a ValueError);
they are not recorded.
"""
import logging
import os
import sys
import threading
import time

MAX_PLACES = 200                    # a bound: places are lines of our own code, but never let a table grow without one
LOG_EVERY_S = 3600
_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_lock = threading.Lock()
_places = {}                        # "file:function:Type" -> {n, first, last, line, logged}
_logger = logging.getLogger("faults")


def use_logger(logger):
    global _logger
    _logger = logger


def note(expected=()):
    """Record the exception being handled. Call it from an `except` block; anywhere else it does nothing."""
    try:
        kind, exc, tb = sys.exc_info()
        if kind is None or (expected and issubclass(kind, expected)):
            return
        frame = sys._getframe(1)
        where = os.path.relpath(frame.f_code.co_filename, _ROOT)
        while tb.tb_next is not None:            # the line that raised, not the one that caught
            tb = tb.tb_next
        line = f"{os.path.basename(tb.tb_frame.f_code.co_filename)}:{tb.tb_lineno}"
        key, now = f"{where}:{frame.f_code.co_name}:{kind.__name__}", int(time.time())
        with _lock:
            p = _places.get(key)
            if p is None:
                if len(_places) >= MAX_PLACES:
                    del _places[min(_places, key=lambda k: _places[k]["last"])]
                p = _places[key] = {"n": 0, "first": now, "last": now, "line": line, "logged": 0}
            p["n"] += 1
            p["last"], p["line"] = now, line
            say = now - p["logged"] >= LOG_EVERY_S
            if say:
                p["logged"] = now
            n = p["n"]
        if say:
            _logger.warning(f"survived {kind.__name__} in {where} {frame.f_code.co_name}() at {line} ({n}x since start): {str(exc)[:300]}")
    except Exception:
        pass                                     # the recorder itself must never be the fault


def report(top=20):
    """The places with the most recent faults, newest first; [] on a healthy node."""
    with _lock:
        rows = [{"where": k, **{f: v[f] for f in ("n", "first", "last", "line")}} for k, v in _places.items()]
    return sorted(rows, key=lambda r: (-r["last"], r["where"]))[:top]


def reset():
    with _lock:
        _places.clear()
