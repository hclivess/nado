"""A seed that stopped answering is not compiled into the attestation apps.

The TPM helper takes its run relay and its registration check ONLY from DEFAULT_RELAYS (the seeds), and the tray and the
desktop renewer carry the same code, so a dead seed is one that can never vouch and only narrows the set a person's
enrolment depends on. 208.87.242.141 refused connections and 173.242.56.148 stopped answering; both were removed on
the operator's word (2026-12-17); this keeps them from coming back with a copy-paste. Reads source only: no node import, no network.
"""
import os
import re
import sys
import tempfile

os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-dead-seed-")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEAD = ["208.87.242.141", "173.242.56.148"]   # the second stopped answering; removed the same day
fails = []


def check(name, ok):
    print(("PASS  " if ok else "FAIL  ") + name)
    if not ok:
        fails.append(name)


enrol = open(os.path.join(ROOT, "apps/nado-tpm-attest/src/enrol.rs")).read()
m = re.search(r"pub const DEFAULT_RELAYS: \[&str; (\d+)\] = \[(.*?)\];", enrol, re.S)
check("the TPM helper's seed list is where the apps read it", m is not None)
entries = re.findall(r'"([^"]+)"', m.group(2)) if m else []
check("its declared length matches its entries", m is not None and int(m.group(1)) == len(entries))
# the https seed leads (the enrolment speaks TLS when the program carries it, 2026-12-18); port 80 stays the plain fallback
check("it starts with the public name over https, then on port 80", entries[:2] == ["https://get.nadochain.com", "get.nadochain.com:80"])
check("it keeps more than one relay to fall back on", len(entries) >= 3)
for app, path in [("TPM helper", "apps/nado-tpm-attest/src/enrol.rs"), ("renewer", "apps/nado-renew/src/lib.rs"),
                  ("phone app", "apps/nado-android/src/com/nadochain/lease/Relays.java")]:
    src = open(os.path.join(ROOT, path)).read()
    seeds = src.split("DEFAULT_RELAYS", 1)[-1] if app == "TPM helper" else src
    for ip in DEAD:
        check(f"the {app} compiles in no seed at {ip}", f'"{ip}' not in seeds and f"//{ip}" not in seeds)

if fails:
    print(f"{len(fails)} FAILED")
    sys.exit(1)
print("ALL PASS")
