"""What this node is supposed to be running, and whether it is (deploy/units/manifest.json, doc/jobs.md).

WHY (2026-09-26): a job that stops must be SEEN. The DEX price sampler died at a reboot and the chart froze for two
days with nothing anywhere saying so. /status now carries `jobs` — every declared unit this machine should run, its
systemd state, and the in-node samplers' last success — and peers pass /status around (status_pool), so a dead job on
any node is visible from any other. Read-only: `systemctl show` works for the unprivileged node user; writing units is
scripts/reconcile_units.py's job, as root, never this module's.
"""
import json
import os
import subprocess
import time

from protocol import CHAIN_CLOCK_PACE, CHAIN_CLOCK_TOLERANCE_S, EPOCH_LENGTH, chain_clock

_HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(_HERE, "deploy", "units", "manifest.json")
RECONCILE_RESULT = "/run/nado-jobs-reconcile.json"   # outside nado.service's RuntimeDirectory, wiped on its restart

# In-node jobs report here: {name: {"role": which machines should run it, "since": loop start, "last_ok": unix of the
# last success, ...}} — set by the loops in nado.py. A job past STALE_S without a success is listed under `problems`.
# `stale_s` is that limit for jobs whose honest pace is slower.
inner = {}
supervisor = None          # the exec supervisor's last decision (ops/exec_supervisor.py), set by nado.py's job loop
RECONCILER = "/usr/local/sbin/nado-reconcile-units"   # install.sh's root-owned copy; absent on machines installed before it
STALE_S = 300
FINALITY_WAIT_ALARM = 10 * EPOCH_LENGTH
_cache = {"at": 0.0, "value": None}


def watch(name, role="node", stale_s=STALE_S):
    """Start judging the in-node job `name` on machines of `role`: `problems` names it after stale_s without a success."""
    inner[name] = {"role": role, "since": time.time(), "last_ok": None, "stale_s": stale_s}


def succeeded(name, **info):
    """The job did its work just now. `info` is shown beside it in /status. A name nobody watches (a loop's method
    called outside its thread) is ignored."""
    if name in inner:
        inner[name].update(last_ok=int(time.time()), **info)


def exec_tail_seen(cursor, finalized):
    """The exec node was read at `cursor`. Following is a success: at L1's finalized block, or further than last time.
    A tail that hangs keeps answering with the same cursor, so an answer alone proves nothing."""
    if cursor >= finalized or cursor != inner["exec tail"].get("cursor"):
        succeeded("exec tail", cursor=cursor)


def roles(config):
    r = {"node"}
    if os.path.exists("/etc/systemd/system/nado-exec.service"):
        r.add("exec")
    if (config or {}).get("operator_jobs", False) is True:       # default in the CODE: get_config merges nothing
        r.add("operator")
    return r


def _show(unit):
    props = ["LoadState", "ActiveState", "SubState", "Result", "UnitFileState"]
    if unit.endswith(".timer"):
        props.append("LastTriggerUSec")
    try:
        out = subprocess.run(["systemctl", "show", "--timestamp=unix", unit, *[f"-p{p}" for p in props]],
                             capture_output=True, text=True, timeout=10).stdout
    except Exception:
        return None
    d = dict(line.split("=", 1) for line in out.splitlines() if "=" in line)
    last = d.get("LastTriggerUSec", "")
    return {"load": d.get("LoadState"), "state": d.get("ActiveState"), "sub": d.get("SubState"),
            "result": d.get("Result"), "enabled": d.get("UnitFileState"),
            "last": int(last.lstrip("@")) if last.startswith("@") and last.lstrip("@").isdigit() else None}


def finality_waiting(tip, hard):
    """The alarm for finality that has stopped advancing (#95), or None. The un-crossable floor normally trails the
    tip by 2-3 epochs and, with real votes, by up to ~7. Past FINALITY_WAIT_ALARM too few of the recent voters are
    being seen: a network split, or many voters off at once. Blocks go on; what waits is only the final floor."""
    if tip and hard and tip - hard > FINALITY_WAIT_ALARM:
        return (f"finality has waited {tip - hard} blocks: under two thirds of the recent voters are seen here "
                f"(a network split, or many voters offline)")
    return None


def clock_drifting(tip, stamp):
    """The alarm for a contract clock far from real time (#267), or None. TIME assumes a pace per block, so it drifts when
    blocks speed up or slow down: it once reached 82 h unnoticed. `stamp` is the tip's own timestamp, not this machine's
    clock, so a node still catching up raises nothing. Silent while the slew is still closing the known gap."""
    if not tip or not stamp or tip < CHAIN_CLOCK_PACE[-1][0]:
        return None
    off = chain_clock(tip) - stamp
    if abs(off) <= CHAIN_CLOCK_TOLERANCE_S:
        return None
    return (f"contract time is {abs(off) // 3600} h {'ahead of' if off > 0 else 'behind'} real time: the last pace in "
            f"protocol.CHAIN_CLOCK_PACE needs a new measurement")


WEB_SERVERS = ("nginx", "apache2", "httpd", "caddy", "lighttpd", "haproxy", "traefik")
ENABLED_UNITS = "/etc/systemd/system/multi-user.target.wants"


def host_web_server(wants=ENABLED_UNITS):
    """The web server this machine starts at boot (its systemd unit), or None. Port 80 is its port even while it is
    down. INVARIANT: the node never takes it then. On 2026-12-25 a system upgrade restarted both, the node came up
    first and took port 80, and nginx, with every public page behind it, could not start for over an hour."""
    for name in WEB_SERVERS:
        if os.path.lexists(os.path.join(wants, f"{name}.service")):
            return f"{name}.service"
    return None


def web_server_problem(unit, shown):
    """The alarm for an enabled web server that failed to start, or None. One the owner stopped is not a fault."""
    if unit and (shown or {}).get("state") == "failed":
        return f"{unit} failed: the pages it serves are down"
    return None


def refresh(config, tip=0, hard=0, more=()):
    """Recompute the report (blocking: call from a worker thread). Cheap: a handful of `systemctl show`.
    `more`: problems found by others (ops/ruleset.py)."""
    try:
        with open(MANIFEST) as f:
            jobs = json.load(f)["jobs"]
    except Exception as e:
        _cache.update(at=time.time(), value={"error": f"manifest unreadable: {e}"})
        return
    mine = roles(config)
    units, unreadable = {}, []
    problems = [p for p in (finality_waiting(tip, hard),) if p] + list(more)
    web = host_web_server()
    down = web_server_problem(web, _show(web)) if web else None
    if down:
        problems.append(down)
    for job in jobs:
        if job.get("role") not in mine:
            continue
        s = _show(job["unit"])
        if s is None:
            continue
        runs = _show(job["runs"]) if job.get("runs") else None
        if not s["load"]:
            # NOTHING READABLE is not "not installed" (2026-09-27): on two fleet nodes `systemctl show` returns no
            # properties at all from the node's own process — while the same units demonstrably restart on update —
            # and the report named three working units as missing. Unknown is reported as unknown, never as a fault.
            unreadable.append(job["unit"])
            continue
        if s["load"] != "loaded":
            # A REPO JOB ON A MACHINE WITHOUT THE RECONCILER IS NOT MISSING (2026-09-27): only install.sh's root-owned
            # reconciler installs repo units, and machines installed before it (the whole community fleet at the time)
            # have none — every one reported "nado-exec-keeper.timer not installed" for a unit nothing there could
            # install. Report what the operator can act on, not what the machine cannot have.
            if not (job.get("source") == "repo" and not os.path.exists(RECONCILER)):
                problems.append(f"{job['unit']} not installed")
        elif s["state"] != "active":
            if job["unit"] == "nado-exec.service" and supervisor and str(supervisor).startswith(("running it", "started it")):
                pass                              # the node runs the exec node itself meanwhile (ops/exec_supervisor.py)
            else:
                problems.append(f"{job['unit']} {s['state']}")
        elif runs and runs.get("result") not in (None, "", "success"):
            problems.append(f"{job['runs']} last run {runs['result']}")
        units[job["unit"]] = {k: v for k, v in s.items() if v not in (None, "")}
        if runs and runs.get("result"):
            units[job["unit"]]["last_result"] = runs["result"]
    # in-node jobs: one that should succeed here and has not for STALE_S is as dead as a failed unit
    for name, v in list(inner.items()):                    # a list: a thread that starts now adds itself meanwhile
        waited = time.time() - float(v.get("last_ok") or v["since"])
        if v["role"] in mine and waited > v.get("stale_s", STALE_S):
            problems.append(f"{name} has not succeeded for {int(waited)} s")
    try:
        with open(RECONCILE_RESULT) as f:
            rec = json.load(f)
    except Exception:
        rec = None
    _cache.update(at=time.time(), value={"roles": sorted(mine), "units": units, "inner": dict(inner),
                                          "problems": problems, "unreadable": unreadable, "reconcile": rec,
                                          "exec_supervisor": supervisor})


def report():
    """The last computed report (never blocks the /status handler)."""
    return _cache["value"]
