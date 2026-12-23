"""Which consensus rules this node's code knows, against the rules its next update and its peers know (#97).

A node older than a gate keeps producing past it under rules it does not know, alone, which is where a node mines fastest:
a gate that fired on one stale node forked it. A commit hash cannot say this (most commits change no rule), so nodes compare
their GATES: every `*_HEIGHT` of protocol.py that is set for this generation.

  advertise()  /status `gates`: a digest of the table and its highest gate.
  problems()   jobs.problems: a gate that fires within ALARM_BLOCKS while some peers do not know it, and stale rules.
  stale(tip)   why this node must not produce at `tip`, or None. It reads only the protocol.py of the origin/main commit the
               updater has fetched, never what peers claim: a peer can advertise any gate and must not be able to stop
               production. A stale node keeps syncing and resumes when it runs the update.
"""
import hashlib
import json
import re

import protocol
from ops import self_update

DORMANT = 1 << 62
ALARM_BLOCKS = 600                      # about an hour: gates are set about that far out
# [\d_]: a height may be written 809_000; \d+ alone read past two live gates, and an outdated node would have kept producing
_GATE = re.compile(r"^(\w+_HEIGHT) = ([\d_]+) if CHAIN_GENERATION == (\d+) else \d+", re.M)
_GENERATION = re.compile(r"^CHAIN_GENERATION = (\d+)", re.M)

OURS = {n: v for n, v in vars(protocol).items() if n.endswith("_HEIGHT") and type(v) is int and 1 < v < DORMANT}
HIGHEST = max(OURS.values(), default=0)
_next = {"commit": None, "gates": {}}   # the table of the newest origin/main commit fetched


def parse(source):
    """The gate table of a protocol.py source text, or {} when it is another generation's (a reroll is not a gate)."""
    gen = _GENERATION.search(source)
    if not gen or int(gen.group(1)) != protocol.CHAIN_GENERATION:
        return {}
    return {n: int(h) for n, h, g in _GATE.findall(source)
            if int(g) == protocol.CHAIN_GENERATION and 1 < int(h) < DORMANT}


def advertise():
    digest = hashlib.blake2b(json.dumps(sorted(OURS.items())).encode(), digest_size=8).hexdigest()
    return {"digest": digest, "highest": HIGHEST}


def refresh():
    """Read the fetched commit's gates (blocking: a git call, once per commit; from a worker thread)."""
    commit = self_update.latest_known()
    if commit and commit != _next["commit"]:
        _next.update(gates=parse(self_update._git("show", f"{commit}:protocol.py")), commit=commit)


def stale(tip):
    """The gates on which the next update judges block `tip` + 1 differently from this process. A gate we do not have
    counts only above our highest one: a lower one is an old gate under a new name."""
    if _next["commit"] == self_update.running_head():
        return None
    h = tip + 1
    differ = sorted(n for n, at in _next["gates"].items()
                    if ((OURS[n] <= h) != (at <= h) if n in OURS else HIGHEST < at <= h))
    if differ:
        return f"this node's rules are out of date at block {h} ({', '.join(differ)}): it syncs but does not produce until it updates"
    return None


def problems(tip, statuses):
    """`statuses`: {ip: peer /status}. A peer without `gates` runs code older than this module, so it knows none ahead."""
    out = [p for p in (stale(tip),) if p]
    ahead = sorted((h, n) for n, h in OURS.items() if tip < h <= tip + ALARM_BLOCKS)
    if ahead:
        mine = advertise()["digest"]
        behind = sorted(ip for ip, s in statuses.items()
                        if isinstance(s, dict) and (s.get("gates") or {}).get("digest") != mine)
        if behind:
            out.append(f"{ahead[0][1]} fires in {ahead[0][0] - tip} blocks and {len(behind)} of {len(statuses)} peers "
                       f"run other rules: {', '.join(behind[:5])}")
    return out
