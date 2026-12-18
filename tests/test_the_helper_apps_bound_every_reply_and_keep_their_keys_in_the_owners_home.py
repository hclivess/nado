"""THE HELPER APPS BOUND EVERY REPLY AND KEEP THEIR KEYS IN THE OWNER'S HOME.

Three findings of the 2026-12-17 audit of the attestation apps, pinned from the source:
  1. nado-tpm-attest's HTTP client reads every reply through read_reply, capped in size and in time: the
     certificate walk follows URLs from inside certificates, so the far end can be anyone's server;
  2. nado-renew's key directory never falls back to the shared temp directory (on Linux /tmp, writable by every
     account), only to the home directory and then the working directory;
  3. the node's refused endorsement chains (refused_ek/, written into the checkout's home) are ignored by git;
  4. the Android app's renew-only key never leaves the phone: no backup AND no device-to-device transfer (from Android
     12 allowBackup="false" alone still lets a transfer copy it);
  5. a renewer never lets a plain-HTTP answer outrank the HTTPS relay, and learns its fallback nodes over TLS only;
  6. the APK build stops when its Java tests fail to compile OR fail: no test step hides behind && under set -e;
  7. every app's Cargo.lock names the version its own Cargo.toml and its app crates carry: a bump in one file only
     fails every `cargo test --locked` (8c52ef68 shipped nado-renew 1.2.1 with a 1.2.0 lock).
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
# the fourth review (2026-12-17): a per-read timeout alone let a server drip a reply for most of a day, so the cap is in
# bytes AND in time, and the reader is the one place both are applied
ok("read_reply(&mut stream, MAX_REPLY, REPLY_DEADLINE)" in http and "if raw.len() as u64 > cap" in http,
   "every reply is read through the cap, and one over it is refused")
ok("let left = until.saturating_duration_since(" in http and "left.min(per_read)" in http
   and "fn a_reply_dripped_a_byte_at_a_time_is_refused_at_its_deadline" in http,
   "every reply has a deadline: each read waits only what is left of it, and a test drips a reply past it")
m = re.search(r"const REPLY_DEADLINE: Duration = Duration::from_secs\((\d+)\);", http)
ok(m is not None and 20 <= int(m.group(1)) <= 120, "the deadline is a minute or two, not a day")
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

man = src("apps/nado-android/AndroidManifest.xml")
ok('android:allowBackup="false"' in man and 'android:dataExtractionRules="@xml/data_extraction_rules"' in man,
   "the Android app opts out of backup and names its extraction rules")
rules = src("apps/nado-android/res/xml/data_extraction_rules.xml")
for part in ("cloud-backup", "device-transfer"):
    body = re.search(rf"<{part}>(.*?)</{part}>", rules, re.S)
    ok(body is not None and all(f'<exclude domain="{d}"/>' in body.group(1) for d in ("root", "file", "database", "sharedpref", "external"))
       and "<include" not in body.group(1), f"{part}: every domain is excluded")

relays = src("apps/nado-android/src/com/nadochain/lease/Relays.java")
ok("fn a_plain_http_answer_never_outranks_the_https_relay" in renew and "let best = best_of(&seen)?;" in renew,
   "the desktop renewer ranks by best_of, and its test pins HTTPS first")
# trusted() (2026-12-18): TLS means an HTTPS SEED, so a learned https:// stranger does not outrank a plain seed either
ok(re.search(r'max_by_key\(\|&i\| \(trusted\(&seen\[i\]\.0\), seen\[i\]\.1\["latest_block_height"\]', renew) is not None,
   "best_of compares TLS before height")
ok("int best = best(urls, sts);" in relays and "ti != tb ? ti :" in relays, "the phone ranks HTTPS before height")
ok('if !trusted(at) && seeds().iter().any(|s| s.starts_with("https://")) { return; }' in renew
   and 'if (tls && !trusted(from)) return;' in relays, "both learn fallback nodes over TLS only")
ok("never takes the look from HTTPS" in src("apps/nado-android/test/LeaseTest.java"), "the Java test pins it (build.sh runs it)")

build = src("apps/nado-android/build.sh")
ok("set -euo pipefail" in build, "build.sh stops on the first failure")
ok(not [l for l in build.splitlines() if not l.lstrip().startswith("#") and re.search(r"javac .*&&|LeaseTest.*\|\||&& java ", l)],
   "no Java test step sits in an && or || list, where set -e ignores its failure")
ok(re.search(r'^javac [^\n]*LeaseTest\.java"\n(?:#.*\n)*java [^\n]* LeaseTest$', build, re.M) is not None,
   "the test compiles and runs on lines of their own")

APPS = ("nado-renew", "nado-tpm-attest", "nado-tray")
ver = {a: re.search(r'^version = "([^"]+)"', src(f"apps/{a}/Cargo.toml"), re.M).group(1) for a in APPS}
for a in APPS:
    lock = src(f"apps/{a}/Cargo.lock")
    for b in APPS:
        m = re.search(rf'name = "{b}"\nversion = "([^"]+)"', lock)
        if m:
            ok(m.group(1) == ver[b], f"apps/{a}/Cargo.lock names {b} {ver[b]} ({m.group(1)})")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
