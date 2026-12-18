"""A RENEWER'S LOOK THAT BEGAN OVER HTTPS STAYS ON HTTPS (2026-12-17 second review of the attestation apps).

Both renewers (the phone app's Relays, the desktop renewer in the tray) read a look — the account, the lease, the anchor —
from the relay pick() chose, and an HTTPS relay always outranks a plain one there. Their get() fell back, when that relay
went quiet for one read, to the first seed that answered, plain HTTP included, and kept it for the rest of the look: one
dropped TLS read handed the look to anyone on the path to a plain seed. Pinned:
  1. in both, the fallback skips every non-HTTPS relay once the look is on HTTPS, with the invariant at both sites;
  2. each app's own test runs it: a look on HTTPS whose relay goes quiet returns nothing and never asks the plain seed
     that is up, and a look on a plain relay still hands on (LeaseTest under build.sh; `cargo test` in apps/nado-renew,
     which fails on the old fallback).
Run: python3 tests/test_a_renewer_look_that_began_over_https_stays_on_https.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-renewer-tls-look-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
import _harness
_report = _harness.Report()
check = _report.check


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


def body(text, head, end):
    i = text.index(head)
    return text[i:text.index(end, i)]


rs = src("apps/nado-renew/src/lib.rs")
g = body(rs, "pub fn get(path: &str)", "\n}\n")
check("desktop: once the look is on HTTPS the fallback skips plain relays",
      # trusted() (2026-12-18): only an HTTPS SEED counts as TLS, so a learned https:// stranger neither starts nor continues one
      'let tls = at.as_deref().is_some_and(trusted);' in g
      and '|| tls && !trusted(&r) { continue; }' in g)
check("desktop: the invariant is written at the site", "A LOOK THAT BEGAN OVER HTTPS STAYS ON HTTPS" in rs)
check("desktop: its cargo test runs a quiet HTTPS relay beside a live plain seed",
      '"a look on HTTPS whose relay goes quiet never reads from a plain seed"' in rs and '"...and never even asks one"' in rs)

L = "apps/nado-android/"
rj = src(L + "src/com/nadochain/lease/Relays.java")
gj = body(rj, "public static synchronized JSONObject get(String path)", "\n    }\n")
check("phone: once the look is on HTTPS the fallback skips plain relays",
      'boolean tls = trusted(at);' in gj
      and 'if (r.equals(at) || tls && !trusted(r)) continue;' in gj)
check("phone: the invariant is written at the site", "A LOOK THAT BEGAN OVER HTTPS STAYS ON HTTPS" in rj)
lt = src(L + "test/LeaseTest.java")
check("phone: the host test runs a quiet HTTPS relay beside a live plain seed",
      '"a look on HTTPS whose relay goes quiet never reads from a plain seed"' in lt and "ah.equals(aBefore)" in lt
      and '"...while a plain look still hands on"' in lt)
check("phone: build.sh runs the host test before packing", 'java -cp "$W/t:$W/cls:$OJ:$JAR" LeaseTest' in src(L + "build.sh"))
_report.done()
