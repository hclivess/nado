"""A RENEWER SHOWS A NEW ADDRESS AS NOT STARTED, NOT AS OFFLINE (a tester's second PC, 2026-12-18).

NADO Tray 2.3.10 said "The network is out of reach — retrying" on a PC whose network worked: the node answers an address
it has never seen with 404 {"address": "Not found"}, the renewer read every non-200 as no answer, and with no view the
tray never offered the chip enrolment — so a newcomer from a referral link could not start at all (the leaderboard's
20-40 clicks, 0 users). The phone app read accounts the same way. Both also accepted the "ndo" address form retired at
alphanet-14 as valid. Pinned:
  1. the node's reply for an unknown address is still the 404 + {"address": "Not found"} both apps key on (nado.py);
  2. desktop (apps/nado-renew) and phone (Relays/Chain/Auto) read the account through account(), which turns exactly
     that reply into an empty account and any other 404 into "out of reach", with the invariant at both sites;
  3. each app's own test drives a relay that does not know the address (cargo test in apps/nado-renew is RUN here; the
     phone's LeaseTest runs under build.sh before every APK is packed);
  4. both accept only the 50-hex address.
Run: python3 tests/test_a_renewer_shows_a_new_address_as_not_started_not_as_offline.py
"""
import os, pwd, tempfile
# the ACCOUNT's home, not $HOME: scripts/run_tests.sh and the pre-push hook run every test under a throwaway HOME, where
# expanduser("~") finds no rustup toolchain (pre-push refused 2026-12-18 "rustup could not choose a version of cargo")
_REAL_HOME = pwd.getpwuid(os.getuid()).pw_dir
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-renewer-new-address-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
import _harness
_report = _harness.Report()
check = _report.check


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


nado = src("nado.py")
i = nado.index('"""GET /get_account?address=')
h = nado[i:i + 2500]                                        # the handler (its _work closure included)
check("the node's /get_account handler still answers an unknown address 404 'Not found' (measured live: "
      "404 {\"address\": \"Not found\"})", 'data, code = "Not found", 404' in h, h[:200])

rs = src("apps/nado-renew/src/lib.rs")
look = rs[rs.index("fn look(&mut self"):rs.index("\n    }\n", rs.index("fn look(&mut self"))]
check("desktop: look() reads the account through account()", "account(addr)?" in look and "/get_account" not in look)
acc = rs[rs.index("fn account(addr: &str)"):rs.index("\n}\n", rs.index("fn account(addr: &str)"))]
check("desktop: only a 404 whose body is the node's 'Not found' becomes an empty account",
      "ureq::Error::Status(404, r)" in acc and 'v["address"] == "Not found"' in acc and "json!({})" in acc
      and "_ => None" in acc)
check("desktop: the invariant is written at the site", "A NEW ADDRESS IS NOT A NETWORK FAULT" in rs)
check("desktop: its cargo test drives a relay that does not know the address",
      "fn an_address_the_chain_has_not_seen_yet_is_unbound_not_out_of_reach" in rs and '"/get_account?address=gone"' in rs)
check("desktop: only the 50-hex address is valid", re.search(r"pub fn valid\(a: &str\) -> bool \{\s*a\.len\(\) == 50 && a\.chars\(\)\.all\(\|c\| c\.is_ascii_hexdigit\(\)\)\s*\}", rs))

A = "apps/nado-android/"
rj, cj, aj = src(A + "src/com/nadochain/lease/Relays.java"), src(A + "src/com/nadochain/lease/Chain.java"), src(A + "src/com/nadochain/lease/Auto.java")
check("phone: Relays.account turns exactly the node's 'Not found' 404 into an empty account",
      "public static synchronized JSONObject account(String addr)" in rj and "if (h.getResponseCode() != 404) return false;" in rj
      and '"Not found".equals(new JSONObject(body(i, until)).optString("address"))' in rj)
check("phone: the invariant is written at the site", "A NEW ADDRESS IS NOT A\n     *  NETWORK FAULT" in rj or "A NEW ADDRESS IS NOT A NETWORK FAULT" in rj)
check("phone: every account read goes through it", "static JSONObject account(String addr) { return Relays.account(addr); }" in cj
      and "/get_account" not in aj and aj.count("Chain.account(a)") == 2)
lt = src(A + "test/LeaseTest.java")
check("phone: LeaseTest drives a relay that does not know the address, and build.sh runs it before packing",
      '"an address the chain has not seen yet is a fresh account, not an unreachable network"' in lt
      and '"...while any other 404 is still out of reach"' in lt
      and 'java -cp "$W/t:$W/cls:$OJ:$JAR" LeaseTest' in src(A + "build.sh"))
lj = src(A + "src/com/nadochain/lease/Lease.java")
check("phone: only the 50-hex address is valid", 'a.startsWith("ndo")' not in lj and "a.length() != 50" in lj)

# The fix reaches a user only in a build their device takes as an UPDATE: a phone refuses an APK whose versionCode is
# not higher than the installed one, and the download pages name the tray/renewer version. Shipped as phone 1.3.8
# (versionCode 17), renewer 1.2.6, tray 2.3.12 (2026-12-18).
_ver = lambda p: tuple(map(int, re.search(r'^version = "([\d.]+)"', src(p), re.M).group(1).split(".")))
_vc = re.search(r'android:versionCode="(\d+)"', src(A + "AndroidManifest.xml"))
check("the fix ships as phone app versionCode 17 (1.3.8), renewer 1.2.6 and tray 2.3.12 or later",
      _vc and int(_vc.group(1)) >= 17 and _ver("apps/nado-renew/Cargo.toml") >= (1, 2, 6) and _ver("apps/nado-tray/Cargo.toml") >= (2, 3, 12))

r = subprocess.run(["cargo", "test", "--release", "--", "an_address_the_chain_has_not_seen_yet", "addresses"],
                   cwd=os.path.join(ROOT, "apps/nado-renew"), capture_output=True,
                   env=dict(os.environ, RUSTUP_HOME=os.environ.get("RUSTUP_HOME") or os.path.join(_REAL_HOME, ".rustup"),
                            CARGO_HOME=os.environ.get("CARGO_HOME") or os.path.join(_REAL_HOME, ".cargo")), text=True, timeout=1800)
check("desktop: the cargo tests run and pass here", r.returncode == 0 and "2 passed" in r.stdout, r.stdout[-600:] + r.stderr[-600:])
_report.done()
