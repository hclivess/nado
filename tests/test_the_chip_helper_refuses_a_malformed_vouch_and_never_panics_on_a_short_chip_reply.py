"""THE CHIP HELPER REFUSES A --vouch THAT IS NOT AN ADDRESS, NEVER PANICS ON A SHORT CHIP REPLY, AND THE RENEWER'S
ALLOW LINK READS ITS CHAIN ID THE WAY A RENEWAL DOES.

Three findings of the 2026-12-18 app review, pinned:
  1. `--vouch` on the helper's direct command line took any string and only failed once the chip had been driven and a
     relay asked; the address a certify names is the one it names for life, so it is checked first: 42 hex of body, a
     blake2b checksum of the chain's format (tx::address_ok), lowercase, before any relay, identity file or chip;
  2. the diagnostics read a chip's attest (`info[0..6]`) and a Windows claim container (`b[o..o+4]`) by bare index, so a
     short reply panicked; both are read with get() now;
  3. `nado-tray --offer` read the chain id for the Allow link through get(), which took the first seed that answered,
     plain HTTP included; it reads through pick(), where an HTTPS answer outranks every plain one;
  4. the crates' own tests (a live address passes; a flipped digit, uppercase, an `ndo` prefix, a short or
     escape-laden string do not; run_auto refuses before dialling) pass when cargo is here.
Run: python3 tests/test_the_chip_helper_refuses_a_malformed_vouch_and_never_panics_on_a_short_chip_reply.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-chip-vouch-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


def src(*p):
    t = open(os.path.join(ROOT, *p), encoding="utf-8").read()
    return t[:t.find("#[cfg(test)]")] if "#[cfg(test)]" in t else t


enrol, tx, chip, imp = (src("apps", "nado-tpm-attest", "src", f) for f in ("enrol.rs", "tx.rs", "chip.rs", "imp.rs"))
renew = open(os.path.join(ROOT, "apps", "nado-renew", "src", "lib.rs"), encoding="utf-8").read()   # its first cfg(test) sits above run()

# 1
m = re.search(r"\npub fn run_auto\(.*?\n\}\n", enrol, re.S)
body = m.group(0) if m else ""
check = body.find("tx::address_ok")
ok(m and 0 < check < body.find("Relay::parse") < body.find("load_or_create_identity") < body.find("enrol_with"),
   "run_auto checks --vouch before the relay, the identity file and the chip")
ok("to_ascii_lowercase" in body[:check], "the address is taken in the chain's lowercase form before it is checked")
a = re.search(r"\npub fn address_ok\(.*?\n\}\n", tx, re.S)
ok(a and "blake2b_hex" in a.group(0) and "50 => 4" in a.group(0) and "46 => 2" in a.group(0),
   "address_ok verifies the checksum, in either format's length")

# 2
ok("info[0]" not in chip and "info[4]" not in chip, "chip.rs reads no attest byte by bare index")
c = re.search(r"\nfn claim_certify\(.*?\n\}\n", imp, re.S)
ok(c and "b[o]" not in c.group(0) and "b.get(o..o + 4)" in c.group(0) and "checked_add" in c.group(0),
   "claim_certify reads the container with get() and checked sums")

# 3
o = renew[renew.find('Some("--offer")'):]
o = o[:o.find("Some(\"--once\")")]
ok(o and 'pick()' in o and 'get("/status")' not in o, "--offer reads the chain id through pick(), never get()")

# 4
cargo = shutil.which("cargo") or next((c for c in ("/root/.cargo/bin/cargo",) if os.path.exists(c)), None)
if cargo:
    env = dict(os.environ, CARGO_HOME=os.environ.get("CARGO_HOME", "/root/.cargo"), RUSTUP_HOME=os.environ.get("RUSTUP_HOME", "/root/.rustup"),
               CARGO_TARGET_DIR=os.path.join(os.environ["HOME"], "target"))
    r = subprocess.run([cargo, "test", "--release", "--quiet", "--lib", "a_vouch_address_must_be_a_checksummed_address"],
                       cwd=os.path.join(ROOT, "apps", "nado-tpm-attest"), capture_output=True, text=True, env=env)
    ok(r.returncode == 0 and "1 passed" in r.stdout, "the crate's --vouch test passes" + ("" if r.returncode == 0 else ": " + (r.stdout + r.stderr)[-600:]))
else:
    print("  skip the crate's tests: no cargo here")
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
