"""A VM STATEMENT ENTERS THE FOLD'S TRANSCRIPT AS ITS DIGEST (#247).

VmStatement::mix_into used to mix every word of the statement into the channel. The folded verifier replays that
transcript in-circuit, so every fold re-hashed the whole statement: 362,314 words for a 390-call span, 22,645 of its
42,603 BLAKE2s rows. That pushed the fold to 2^16 rows and 12.26 GB of memory. Mixing a tagged BLAKE2s-256 digest of the
same words (8 words) measured 19,958 rows (2^15), 6.92 GB, 1:07 instead of 2:12, and a 3.3 MB proof instead of 6.2 MB,
on the same real span.

Pinned here:
  1. mix_into mixes vm_statement_digest(words) and nothing else (one encoding of the statement, both sides);
  2. the digest is domain-tagged and binds the word count;
  3. the crate's own tests: eight words for a statement of any size, and every word and the length bound.
The fold's forgery suite (another statement digest refused, etc.) is
tests/test_a_folded_stwo_settle_verifies_one_shared_stark_and_refuses_every_forgery.py.
Run: python3 tests/test_a_vm_statement_enters_the_fold_transcript_as_its_digest.py
"""
import os, tempfile
REAL_HOME = os.environ.get("HOME", "/root")
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-vm-digest-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
import _stwo_settle_build as sb

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


src = open(os.path.join(ROOT, "native", "stwo_settle", "src", "blake", "vm_air.rs"), encoding="utf-8").read()
mix = re.search(r"pub fn mix_into\(&self, ch: &mut impl Channel\) \{.*?\n    \}\n", src, re.S)
ok(mix is not None, "VmStatement::mix_into is found")
body = mix.group(0) if mix else ""
calls = re.findall(r"ch\.mix_\w+\(([^;]*)\);", body)
ok(calls == ["&vm_statement_digest(&words)"], f"mix_into mixes the statement's digest and nothing else: {calls}")

dig = re.search(r"pub fn vm_statement_digest\(words: &\[u32\]\) -> Vec<u32> \{.*?\n\}", src, re.S)
d = dig.group(0) if dig else ""
ok("VM_STATEMENT_TAG.len()" in d and "h.update(VM_STATEMENT_TAG)" in d, "the digest is domain-tagged, tag length first")
ok("words.len() as u64" in d, "the digest binds the word count")
ok(src.count("vm_statement_digest(") >= 2 and "mix_u32s(&words)" not in src, "no second path mixes the raw words")

nbin = sb.nightly_bin(REAL_HOME)
if nbin:
    env = dict(os.environ, PATH=nbin + os.pathsep + os.environ.get("PATH", ""),
               CARGO_HOME=os.environ.get("CARGO_HOME", os.path.join(REAL_HOME, ".cargo")),
               CARGO_TARGET_DIR=os.environ.get("NADO_STWO_SETTLE_TEST_TARGET")
               or os.path.join(REAL_HOME, ".cache", "nado-stwo-settle-target") + "-unit")
    # built from a copy, so a cargo run never rewrites the tracked Cargo.lock in this checkout (it may be the live node)
    work = os.path.join(os.environ["HOME"], "crate")
    shutil.copytree(os.path.join(ROOT, "native", "stwo_settle"), work, ignore=shutil.ignore_patterns("target"))
    r = subprocess.run(["cargo", "test", "--release", "--locked", "--lib", "statement_digest_tests"],
                       cwd=work, capture_output=True, text=True, env=env)
    out = r.stdout + r.stderr
    ok(r.returncode == 0 and "2 passed" in out, "the crate's digest tests pass" + ("" if r.returncode == 0 else ": " + out[-800:]))
else:
    print("  skip the crate's tests: the pinned nightly is not installed here")
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
