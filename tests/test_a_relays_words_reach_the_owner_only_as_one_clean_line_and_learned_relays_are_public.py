import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-")   # BEFORE anything else (CLAUDE.md rule 4); no node import here
"""Two findings of the 2026-12-19 review of the attestation apps, pinned at their source:

1. Text a relay sent reaches a console, a notification or a log only through `printable` (control characters and
   direction marks dropped, length capped). One error carried a whole relay reply, up to 4 MiB, escape sequences
   included, into the helper's FAILED line, the tray's notification and its log.
2. A relay learned from /relays must resolve only to public addresses, on the desktop and on Android, so no node can
   point an owner's renewer at a host in their own network.

The behaviour itself is tested in Rust (nado-renew: a_relay_learned_from_the_fleet_is_never_a_host_in_the_owners_own_network)
and in the Android LeaseTest; this file keeps the wiring from being undone.
"""
import re, sys
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def src(p): return open(os.path.join(R, p), encoding="utf-8").read()
fails = 0
def check(ok, what):
    global fails
    print(("PASS  " if ok else "FAIL  ") + what)
    fails += 0 if ok else 1

enrol = src("apps/nado-tpm-attest/src/enrol.rs")
check("relay gave no anchor: {ch_text}" not in enrol and "printable(&ch_text" in enrol,
      "the anchor error shows the relay's reply only through printable")
check(not re.search(r'unexpected enrolment state \{other:\?\}', enrol), "an unknown enrolment state is shown capped and clean")
main = src("apps/nado-tpm-attest/src/main.rs")
check(re.search(r'FAILED: \{\}.*printable\(', main) is not None and "FAILED: {e}" not in main,
      "the helper prints every error through printable")
tray = src("apps/nado-tray/src/main.rs")
m = re.search(r"fn chip_fail_line\(e: &str\) -> String \{([^\n]*)\}", tray)
check(m is not None and "printable(e" in m.group(1), "the tray's log line for a chip run goes through printable")
m = re.search(r"fn chip_cause\(e: &str\) -> String \{(.*?)\n\}", tray, re.S)
check(m is not None and "printable(e, 240)" in m.group(1), "the tray's notification for a chip run goes through printable")

lib = src("apps/nado-renew/src/lib.rs")
learn = re.search(r"\nfn learn\(.*?\n\}", lib, re.S).group(0)
check("public_relay(&u)" in learn, "the desktop renewer learns only public relays")
pr = re.search(r"\nfn public_relay\(.*?\n\}", lib, re.S).group(0)
check("is_public" in pr and "'@'" in pr and "#[cfg(not(test))]\n    let loop_ok = false;" in pr,
      "public_relay asks is_public of every address, refuses userinfo, and allows loopback in test builds only")
rel = src("apps/nado-android/src/com/nadochain/lease/Relays.java")
lj = re.search(r"static void learn\(.*?\n    \}", rel, re.S).group(0)
check("publicHost(u)" in lj, "the Android app learns only public relays")
import glob
setters = [f for f in glob.glob(os.path.join(R, "apps/nado-android/src/**/*.java"), recursive=True)
           if re.search(r"testLoopback\s*=", open(f, encoding="utf-8").read())]
check(not setters, "no app source turns on the test-only loopback allowance")
lt = src("apps/nado-android/test/LeaseTest.java")
check("Relays.publicHost(\"http://192.168.1.1:9173\"" in lt or "http://192.168.1.1:9173" in lt, "LeaseTest drives publicHost")
print(f"\n{'all passed' if not fails else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)
