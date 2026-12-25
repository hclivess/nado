"""A machine that starts its own web server at boot keeps port 80 for it, even while that server is down, and the node says
so when the server failed. On 2026-12-25 the node took the port first after a system upgrade and every public page went down.

Run: python3 tests/test_the_node_leaves_port_80_to_the_machines_own_web_server.py
"""
import os
import sys

import _harness
os.environ["HOME"] = _harness.isolate("nado-test-port80-")
sys.path.insert(0, _harness.ROOT)

from ops import jobs       # noqa: E402

T = _harness.Report()
wants = os.path.join(os.environ["HOME"], "wants")

T.check("no unit folder: the node may take port 80", jobs.host_web_server(wants) is None)
os.makedirs(wants)
os.symlink("/nowhere/nado.service", os.path.join(wants, "nado.service"))
T.check("no web server enabled: the node may take port 80", jobs.host_web_server(wants) is None)
os.symlink("/nowhere/nginx.service", os.path.join(wants, "nginx.service"))
T.check("an enabled web server owns the port", jobs.host_web_server(wants) == "nginx.service")

T.check("a failed web server is reported by name", "nginx.service" in (jobs.web_server_problem("nginx.service", {"state": "failed"}) or ""))
for state in ("active", "activating", "inactive"):
    T.check(f"{state} is no fault", jobs.web_server_problem("nginx.service", {"state": state}) is None)
T.check("an unreadable state is no fault", jobs.web_server_problem("nginx.service", None) is None)

src = open(os.path.join(_harness.ROOT, "nado.py")).read()
ask, bind = src.find("jobs.host_web_server()"), src.find("port=_relay_port).start()")
T.check("the node asks before it binds the relay port, in one if/elif", 0 < ask < bind and "elif _relay_port" in src[ask:bind])

jobs._show = lambda unit: {"load": "loaded", "state": "failed", "enabled": "enabled", "result": "exit-code"}
jobs.host_web_server = lambda: "nginx.service"
jobs.refresh({})
T.check("/status lists it among the problems", any("nginx.service failed" in p for p in jobs.report()["problems"]))
T.done()
