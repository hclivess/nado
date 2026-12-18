"""THE CHIP ENROLMENT REACHES THE SEED OVER HTTPS, AND AN HTTPS ADDRESS NEVER BECOMES A PLAIN ONE.

nado-tpm-attest has no TLS stack, so until 2026-12-18 a chip enrolment spoke plain HTTP to every relay and anyone on the
path could block or rewrite its replies. Pinned here (2026-12-18 app review):
  1. the compiled-in seed list starts with https://get.nadochain.com, in the enrolment and in the renewer alike;
  2. an https relay is sent through the registered TLS transport only; with none it fails loudly, never a plain dial;
  3. the tray registers the renewer's agent (redirects off) before anything can start a chip run;
  4. the run's relay is the https seed whenever it is current (choose_relay);
  5. a host someone else named is never reached over https (its public-address check cannot be held there);
  6. the crates' own tests for all of this pass when cargo is here (the transport test feeds a fake TLS layer).
Run: python3 tests/test_the_chip_enrolment_reaches_the_seed_over_https_and_never_downgrades.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-chip-tls-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


read = lambda *p: open(os.path.join(ROOT, "apps", *p), encoding="utf-8").read()
enrol, http, renew, tray = (read("nado-tpm-attest", "src", "enrol.rs"), read("nado-tpm-attest", "src", "http.rs"),
                            read("nado-renew", "src", "lib.rs"), read("nado-tray", "src", "main.rs"))

# 1
m = re.search(r"pub const DEFAULT_RELAYS: \[&str; \d+\] = \[\s*\"([^\"]+)\"", enrol)
ok(m and m.group(1) == "https://get.nadochain.com", "the enrolment's first seed is the https one")
s = re.search(r"pub const SEEDS: \[&str; \d+\] = \[\s*\"([^\"]+)\"", renew)
ok(s and m and s.group(1) == m.group(1), "and it is the renewer's first seed too")

# 2
req = http[http.index("fn request_raw("):]
req = req[:req.index("\n    }\n")]
tls_at, tcp_at = req.find("if self.tls {"), req.find("TcpStream::connect_timeout")
ok(0 < tls_at < tcp_at and "return Ok(raw);" in req[tls_at:tcp_at], "a TLS relay returns before any plain TCP dial")
ok("TLS.get().ok_or_else(" in req[tls_at:tcp_at], "and with no transport it is an error, not a fallback")

# 3
main = tray[tray.index("fn main() {"):]
ok("nr::install_tls();" in main and main.index("nr::install_tls();") < main.index("enrol::run") if "enrol::run" in main
   else "nr::install_tls();" in main[:600], "the tray installs the TLS transport at the top of main")
ok("redirects(0)" in renew and "fn tls_request(" in renew and "agent().request(method, url)" in renew,
   "the transport is the renewals' agent, redirects off")

# 4 + 5
# an https seed that answered is used whatever the plain seeds claim (2026-12-19 review: plain claims of "tip + 3" used to
# walk the run off it); the crate's an_https_seed_at_the_current_height_is_the_relay_used drives the lies
ok('filter(|(c, _)| c.starts_with("https://")).max_by_key' in enrol and "tls.or(best)" in enrol,
   "choose_relay keeps an https seed that answered, and no plain claim outranks it")
ok("seeds_kept_ok(tls_said, seeds_kept)" in enrol, "while the https seed answers, only its word says the proof was kept")
outside = http[http.index("pub fn outside("):][:600]
ok("if r.tls {" in outside and "return Err(" in outside, "a named https host is refused")

# 6
cargo = shutil.which("cargo") or next((c for c in ("/root/.cargo/bin/cargo",) if os.path.exists(c)), None)
if cargo:
    env = dict(os.environ, CARGO_HOME=os.environ.get("CARGO_HOME", "/root/.cargo"), RUSTUP_HOME=os.environ.get("RUSTUP_HOME", "/root/.rustup"),
               CARGO_TARGET_DIR=os.path.join(os.environ["HOME"], "target"))
    for crate, name in [("nado-tpm-attest", "an_https_relay_goes_only_through_the_registered_tls_transport"),
                        ("nado-tpm-attest", "an_https_seed_at_the_current_height_is_the_relay_used"),
                        ("nado-renew", "the_chip_enrolment_gets_https_from_this_agent")]:
        r = subprocess.run([cargo, "test", "--release", "--quiet", "--lib", name], cwd=os.path.join(ROOT, "apps", crate),
                           capture_output=True, text=True, env=env)
        ok(r.returncode == 0 and "1 passed" in r.stdout, f"{crate}: {name}" + ("" if r.returncode == 0 else ": " + (r.stdout + r.stderr)[-600:]))
else:
    print("  skip the crates' tests: no cargo here")
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
