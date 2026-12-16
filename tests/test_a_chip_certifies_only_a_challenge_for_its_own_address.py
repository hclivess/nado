"""A CHIP CERTIFIES ONLY A CHALLENGE FOR ITS OWN ADDRESS.

The register challenge is the only thing in a chip enrolment that names which address the chip vouches for, and an
`ek` binding lasts for life. The helper used to certify whatever /register_challenge returned, from a relay chosen by
the height it claims, over plain HTTP. Pinned here (2026-12-16 review):
  1. the helper computes the challenge itself from the address it vouches for (tx::register_challenge);
  2. its formula is the node's: the same bytes as ops.transaction_ops.register_device_challenge for one vector;
  3. a relay whose challenge differs is refused before the chip is touched, and the relay's bytes are never certified;
  4. the crate's own tests pass (the live vector among them) when cargo is here.
Run: python3 tests/test_a_chip_certifies_only_a_challenge_for_its_own_address.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-chip-challenge-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


read = lambda *p: open(os.path.join(ROOT, *p), encoding="utf-8").read()
enrol, txrs = read("apps", "nado-tpm-attest", "src", "enrol.rs"), read("apps", "nado-tpm-attest", "src", "tx.rs")
reg = re.search(r"\nfn register\(.*?\n\}\n", enrol, re.S) or re.search(r"\n(?:pub )?fn register\b.*?\n\}\n", enrol, re.S)
body = reg.group(0) if reg else ""
ok(bool(body), "the enrolment's register step is found")

# 1 + 3
ok("tx::register_challenge(&chain_id(relay)?, vouch_for, anchor, max_block)" in body,
   "the challenge is computed here from vouch_for")
cert = body.find("chip.certify_for(")
check = body.find('ch.get("challenge")')
ok(0 < check < cert and "return Err(" in body[check:cert], "a relay whose challenge differs is refused before the chip certifies")
ok("tx::unhex(ch.get(\"challenge\")" not in body, "the relay's challenge bytes are never what the chip certifies")

# 2: the node's formula on the vector the crate test pins
from ops.transaction_ops import register_device_challenge
vec = dict(sender="45fe74bcf9c7a0e40edae45e2f3f083ee43716c9f74e3d1170",
           anchor="48613ca4778c8759a51fadec0ee18c66e44c7d2a4f8ce54cdad1f4337ecafca1", max_block=711690)
want = re.search(r'assert_eq!\(hex\(&c\), "([0-9a-f]{64})"\)', txrs)
ok(bool(want), "the crate pins a vector")
from hashing import blake2b_hash
mine = bytes.fromhex(blake2b_hash(["betanet-10", vec["sender"], vec["anchor"], vec["max_block"]]))
ok(want and mine.hex() == want.group(1), "the crate's vector is the chain's hash of [chain id, sender, anchor, height]")
import protocol
if getattr(protocol, "CHAIN_ID", None) == "betanet-10":
    ok(register_device_challenge(vec["sender"], vec["anchor"], vec["max_block"]).hex() == want.group(1),
       "and the node's own register_device_challenge gives the same bytes")

# 4
cargo = shutil.which("cargo") or next((c for c in ("/root/.cargo/bin/cargo",) if os.path.exists(c)), None)
if cargo:
    env = dict(os.environ, CARGO_HOME=os.environ.get("CARGO_HOME", "/root/.cargo"), RUSTUP_HOME=os.environ.get("RUSTUP_HOME", "/root/.rustup"),
               CARGO_TARGET_DIR=os.path.join(os.environ["HOME"], "target"))
    r = subprocess.run([cargo, "test", "--release", "--quiet", "--lib", "register_challenge"], cwd=os.path.join(ROOT, "apps", "nado-tpm-attest"),
                       capture_output=True, text=True, env=env)
    ok(r.returncode == 0 and "1 passed" in r.stdout, "the crate's challenge test passes" + ("" if r.returncode == 0 else ": " + (r.stdout + r.stderr)[-600:]))
else:
    print("  skip the crate's tests: no cargo here")
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
