"""The job reconciler installs every declared operator job as the node's own account, and nothing else
(scripts/reconcile_units.py, deploy/units/manifest.json, doc/jobs.md).

Root runs the reconciler (a root-owned copy), while the manifest and unit files come from the account-owned checkout —
so they are untrusted data. Pins: every repo unit renders and validates; without "operator_jobs" nothing is written;
with it, every operator job is written with the tokens filled and enabled; a unit that would run as root, escalate an
Exec line, carry a non-nado name, or a timer that triggers someone else's service is refused; units install.sh owns
are never written. A temporary directory stands in for /etc/systemd/system and systemctl is recorded, not run.

Run: python3 tests/test_reconcile_units.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-reconcile-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import sys, json, importlib.util, subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("reconcile_units", os.path.join(ROOT, "scripts", "reconcile_units.py"))
R = importlib.util.module_from_spec(spec); spec.loader.exec_module(R)

import _harness
_report = _harness.Report()
check = _report.check


def machine(operator):
    """A fake /etc/systemd/system with a service-account nado.service, and a repo copy whose config says `operator`."""
    etc = tempfile.mkdtemp(dir=os.environ["HOME"])
    repo = tempfile.mkdtemp(dir=os.environ["HOME"])
    shutil.copytree(os.path.join(ROOT, "deploy"), os.path.join(repo, "deploy"))
    os.makedirs(os.path.join(repo, "private"))
    json.dump({"operator_jobs": operator}, open(os.path.join(repo, "private", "config.json"), "w"))
    open(os.path.join(etc, "nado.service"), "w").write(
        f"[Service]\nUser=nado\nGroup=nado\nWorkingDirectory={repo}\nEnvironment=HOME=/srv/nado-home\n")
    return etc, repo


calls = []


class _Done:
    def __init__(self, out=""): self.stdout, self.stderr, self.returncode = out, "", 0


def fake_run(args, **kw):
    calls.append(args[1:])
    return _Done("disabled" if args[1] == "is-enabled" else "inactive" if args[1] == "is-active" else "")


R.subprocess.run = fake_run
R.RESULT = os.path.join(os.environ["HOME"], "result.json")

# 1. without the operator flag: nothing
etc, repo = machine(False)
R.DEST = etc
calls.clear()
check("a node that is not the operator gets no operator jobs", R.main() == 0 and sorted(os.listdir(etc)) == ["nado.service"])

# 2. the operator: every job written, filled in, enabled
etc, repo = machine(True)
R.DEST = etc
calls.clear()
rc = R.main()
manifest = json.load(open(os.path.join(ROOT, "deploy", "units", "manifest.json")))
want = sorted(f for j in manifest["jobs"] if j.get("source") == "repo" and j["role"] == "operator" for f in j["files"])
got = sorted(f for f in os.listdir(etc) if f != "nado.service")
check("the operator gets every declared operator unit", rc == 0 and got == want, (rc, got, want))
texts = {f: open(os.path.join(etc, f)).read() for f in got}
check("every template token is filled", not any("@" + t + "@" in s for s in texts.values() for t in ("USER", "GROUP", "HOME", "REPO")))
check("every service runs as the node's account", all("User=nado" in s for f, s in texts.items() if f.endswith(".service")))
check("no written unit points at /root", not any("/root" in s.split("#")[0] for s in texts.values()))
enabled = sorted(c[2] for c in calls if c[:2] == ["enable", "--now"])
check("every operator job is enabled", enabled == sorted(j["unit"] for j in manifest["jobs"]
                                                         if j.get("source") == "repo" and j["role"] == "operator"), enabled)
check("units install.sh owns are never written", not {"nado-exec.service", "forum.service", "nado-restart.path"} & set(got))

# 3. what the account could put in the checkout is refused
V = lambda n, t, svc=frozenset(): R.validate(n, t, "nado", "nado", set(svc))
check("a unit running as root is refused", V("nado-x.service", "[Service]\nUser=root\nExecStart=/bin/true\n"))
check("a unit with no User= (= root) is refused", V("nado-x.service", "[Service]\nExecStart=/bin/true\n"))
check("an escalating Exec prefix is refused", V("nado-x.service", "[Service]\nUser=nado\nExecStartPre=+/bin/sh\n"))
check("a double User= is refused", V("nado-x.service", "[Service]\nUser=nado\nUser=root\n"))
check("a system unit name is refused", V("ssh.service", "[Service]\nUser=nado\n"))
check("a timer triggering another service is refused", V("nado-x.timer", "[Timer]\nUnit=ssh.service\n", {"nado-x.service"}))
check("a timer triggering its own validated service is accepted", not V("nado-x.timer", "[Timer]\nUnit=nado-x.service\n", {"nado-x.service"}))
check("a plain account service is accepted", not V("nado-x.service", "[Service]\nUser=nado\nExecStart=/bin/true\n"))

# THE EXEC KEEPER (2026-09-27: nado-exec left "inactive (dead)" by an update on 185.100.232.5 and 185.238.249.208, and the
# fleet's root bridge only try-restarts). It reaches every exec machine through this reconciler, and its mechanism is a
# dependency — so dependencies are now checked: only the node's own units.
check("a dependency on the node's own unit is accepted (the keeper's Wants=nado-exec.service)",
      not V("nado-k.service", "[Unit]\nWants=nado-exec.service\n[Service]\nUser=nado\nExecStart=/bin/true\n"))
check("a dependency on a system unit is refused (Wants=ssh.service would let the account start anything)",
      V("nado-k.service", "[Unit]\nWants=ssh.service\n[Service]\nUser=nado\nExecStart=/bin/true\n"))
check("...in every dependency form (Requires, BindsTo, OnFailure, Upholds)",
      all(V("nado-k.service", f"[Unit]\n{k}=cron.service\n[Service]\nUser=nado\nExecStart=/bin/true\n")
          for k in ("Requires", "BindsTo", "OnFailure", "Upholds")))
etc, repo = machine(False)
R.DEST = etc
open(os.path.join(etc, "nado-exec.service"), "w").write("[Service]\nUser=nado\n")      # install.sh's: an exec machine
calls.clear()
rc = R.main()
kept = sorted(f for f in os.listdir(etc) if f.startswith("nado-exec-keeper"))
check("an exec machine gets the keeper, rendered and valid", rc == 0 and kept == ["nado-exec-keeper.service",
      "nado-exec-keeper.timer"], (rc, kept, json.load(open(R.RESULT)).get("errors")))
ktext = open(os.path.join(etc, "nado-exec-keeper.service")).read()
check("...which runs as the node's account and wants nado-exec", "User=nado" in ktext and "Wants=nado-exec.service" in ktext)
check("...and its timer is enabled and started", ["enable", "--now", "nado-exec-keeper.timer"] in calls, calls)
check("...while the machine's install.sh unit nado-exec.service is never rewritten",
      open(os.path.join(etc, "nado-exec.service")).read() == "[Service]\nUser=nado\n")
# 4. after an update, a RUNNING long-running job is restarted onto the new code (#245: watchtower, posts, nft-upload,
#    land and reimburse kept the morning's code through a day of updates); a timer's service is not (each run is fresh);
#    a job just enabled is not restarted again; a job may opt out
etc, repo = machine(True)
R.DEST = etc
R.main()                                                 # installed on a first pass
calls.clear()
R.subprocess.run = lambda args, **kw: (calls.append(args[1:]), _Done("enabled" if args[1] == "is-enabled" else "active" if args[1] == "is-active" else ""))[1]
rc = R.main()
long_running = sorted(j["unit"] for j in manifest["jobs"] if j.get("source") == "repo" and j["role"] == "operator"
                      and j["unit"].endswith(".service") and j.get("restart_on_update") is not False)
restarted = sorted(c[1] for c in calls if c[0] == "try-restart")
check("every running long-running operator job is restarted after an update (try-restart: never starts a stopped one)",
      rc == 0 and restarted == long_running and "nado-watchtower.service" in restarted and "nado-land.service" in restarted, (restarted, long_running))
check("...a timer, or a timer's service, is not (each run starts fresh)", not any(u.endswith(".timer") or u in ("nado-faucet-rewards.service", "nado-bet-oracle.service") for u in restarted), restarted)
check("...and the result names what was restarted, for /status", sorted(json.load(open(R.RESULT))["restarted"]) == restarted)
mf = os.path.join(repo, "deploy", "units", "manifest.json")
m = json.load(open(mf)); next(j for j in m["jobs"] if j["unit"] == "nado-land.service")["restart_on_update"] = False; json.dump(m, open(mf, "w"))
calls.clear(); R.main()
check("a job marked restart_on_update: false is left running", ["try-restart", "nado-land.service"] not in calls and ["try-restart", "nado-watchtower.service"] in calls)
R.subprocess.run = fake_run                              # all stopped: a job enabled in this pass is not restarted too
calls.clear(); R.main()
check("a job that was not running is enabled and started once, not also restarted", not any(c[0] == "try-restart" for c in calls), calls)

etc, repo = machine(False)
R.DEST = etc
calls.clear()
R.main()
check("a machine without an exec node gets no keeper", not any(f.startswith("nado-exec-keeper") for f in os.listdir(etc)))

# the report outlives the node's restart: the bridge restarts nado right after the reconciler, and systemd deletes
# nado.service's RuntimeDirectory on stop — a report inside it never reached /status (2026-12-15)
import re as _re
_rt = _re.findall(r"^RuntimeDirectory=(\S+)", open(os.path.join(ROOT, "scripts", "install.sh")).read(), _re.M)
_jobs = open(os.path.join(ROOT, "ops", "jobs.py")).read()
_result = _re.search(r'^RESULT = "([^"]+)"', open(os.path.join(ROOT, "scripts", "reconcile_units.py")).read(), _re.M).group(1)   # R.RESULT is a temp path here
check("the reconciler's report is outside nado.service's RuntimeDirectory, which a restart of nado deletes",
      _rt and not any(_result.startswith(f"/run/{d}/") for d in _rt))
check("/status reads the report where the reconciler writes it", f'RECONCILE_RESULT = "{_result}"' in _jobs)

print("ALL PASS" if not _report.fails else f"{_report.fails} FAILURES")
sys.exit(1 if _report.fails else 0)
