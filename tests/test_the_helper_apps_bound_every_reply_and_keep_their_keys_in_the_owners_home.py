"""THE HELPER APPS BOUND EVERY REPLY AND KEEP THEIR KEYS IN THE OWNER'S HOME.

Three findings of the 2026-12-17 audit of the attestation apps, pinned from the source:
  1. nado-tpm-attest's HTTP client reads every reply through take(MAX_REPLY + 1) and refuses a longer one: the
     certificate walk follows URLs from inside certificates, so the far end can be anyone's server;
  2. nado-renew's key directory never falls back to the shared temp directory (on Linux /tmp, writable by every
     account), only to the home directory and then the working directory;
  3. the node's refused endorsement chains (refused_ek/, written into the checkout's home) are ignored by git.
Run: python3 tests/test_the_helper_apps_bound_every_reply_and_keep_their_keys_in_the_owners_home.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-helper-apps-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


http = src("apps/nado-tpm-attest/src/http.rs")
ok(not re.search(r"stream\s*\.\s*read_to_end", http), "no reply is read straight off the socket")
ok(".take(MAX_REPLY + 1).read_to_end(" in http and "raw.len() as u64 > MAX_REPLY" in http,
   "every reply is read through the cap, and one over it is refused")
m = re.search(r"const MAX_REPLY: u64 = (\d+) << (\d+);", http)
ok(m is not None and 1 << 16 <= int(m.group(1)) << int(m.group(2)) <= 16 << 20, "the cap is a few MB, room for any real reply")

for p in ("apps/nado-tpm-attest/src", "apps/nado-renew/src", "apps/nado-tray/src"):
    for f in sorted(os.listdir(os.path.join(ROOT, p))):
        if f.endswith(".rs"):
            body = src(f"{p}/{f}")
            reads = [l for l in body.splitlines() if re.search(r"(stream|resp|reader|body)\w*\s*\.\s*read_to_end", l)
                     and ".take(" not in l]
            ok(not reads, f"{p}/{f}: no unbounded network read")

renew = src("apps/nado-renew/src/lib.rs")
d = re.search(r"pub fn dir\(\) -> PathBuf \{(.*?)\n\}", renew, re.S)
ok(d is not None and "temp_dir" not in d.group(1), "the renewer's key directory never falls back to the temp directory")
ok(d is not None and "home_dir" in d.group(1), "it falls back to the home directory")

# read .gitignore rather than ask git: git refuses a checkout another account owns (the node's), and the suite runs as both
ok(any(l.strip() in ("refused_ek/", "/refused_ek/", "refused_ek") for l in src(".gitignore").splitlines()),
   "refused_ek/ is ignored by git")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
