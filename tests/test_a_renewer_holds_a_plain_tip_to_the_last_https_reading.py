"""A RENEWER HOLDS A PLAIN TIP TO THE LAST HTTPS READING (2026-12-17 third review of the attestation apps).

With TLS to the one HTTPS seed blocked, whoever sits on the path can answer as every plain seed at once, so "a second relay
agrees" proved nothing and a far-ahead tip could be signed against again. Pinned, in the phone app and the desktop renewer:
  1. without TLS a tip counts only up to the last height read over HTTPS plus what the chain can have made since at its
     fastest, for six hours after that read, timed on a MONOTONIC clock (elapsedRealtime / Instant); none yet = refused;
  2. the phone keeps that reading across restarts and drops it after a reboot (its clock went back);
  3. one look at a time on the phone: offer, read and tick all hold Auto.class around Chain.pick;
  4. a keystore that throws while busy keeps the allowed key; only Gone or an unparseable seed replaces it;
  5. neither renewer follows a relay's redirect;
  6. each app's own test runs the anchor cases (LeaseTest under build.sh; `cargo test` in apps/nado-renew).
Run: python3 tests/test_a_renewer_holds_a_plain_tip_to_the_last_https_reading.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-renewer-anchor-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
import _harness
_report = _harness.Report()
check = _report.check


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


rs = src("apps/nado-renew/src/lib.rs")
check("desktop: a plain tip also stands under the HTTPS ceiling",
      "&& ceiling().is_some_and(|c| tip <= c)" in rs and "THE PLAIN RELAYS ARE HELD TO THE LAST TIP SEEN OVER HTTPS" in rs)
ceil = rs[rs.index("fn ceiling() -> Option<i64> {"):][:400]
check("desktop: the ceiling is the HTTPS height plus the fastest chain since, on an Instant, for six hours",
      "at.elapsed()" in ceil and "age <= ANCHOR_MAX" in ceil and "FAST_BLOCK" in ceil
      and "const ANCHOR_MAX: Duration = Duration::from_secs(6 * 3600);" in rs and "SystemTime" not in ceil)
pick = rs[rs.index("pub fn pick() -> Option<Value> {"):rs.index("pub fn tip_agreed")]
check("desktop: only a status read over HTTPS sets the reading",
      # trusted() (2026-12-18): an HTTPS SEED, not any https:// a stranger was learned under
      'if trusted(&at) {' in pick and "*ANCHOR.lock().unwrap() = Some((h, std::time::Instant::now()));" in pick)
agent = rs[rs.index("fn agent() -> ureq::Agent {"):][:900]
check("desktop: the agent follows no redirect, on Windows and elsewhere", agent.count(".redirects(0)") == 2)
check("desktop: its cargo test runs the anchor cases",
      "fn without_tls_a_tip_is_held_to_the_last_one_read_over_https()" in rs)

L = "apps/nado-android/src/com/nadochain/lease/"
rj, auto, chain = src(L + "Relays.java"), src(L + "Auto.java"), src(L + "Chain.java")
check("phone: a plain tip also stands under the HTTPS ceiling",
      "Math.abs(alsoTip - tip) <= Renew.MARGIN && tip <= ceiling();" in rj and "if (tls) anchor(" in rj)
ceil = rj[rj.index("static synchronized long ceiling() {"):][:900]
check("phone: the reading is dropped when old, when missing, or when the clock went back (a reboot)",
      "age < 0 || age > ANCHOR_MAX_MS" in ceil and "anchorTip < 0" in ceil and "return Long.MIN_VALUE;" in ceil)
check("phone: the clock is elapsedRealtime and the reading is kept beside the remembered relays",
      "Relays.clock = android.os.SystemClock::elapsedRealtime;" in chain and 'Relays.anchorFile = new java.io.File(c.getFilesDir(), "tls_tip");' in chain)
check("phone: one look at a time (offer and tick synchronized on Auto, read inside Auto.class)",
      "static synchronized String offer(Context c) {" in auto and "static synchronized" in auto[auto.index("tick("):][:0] + auto
      and "synchronized (Auto.class) {" in chain[chain.index("static long read(Context c) {"):])
key = auto[auto.index("Vault.open(sealed)") - 200:auto.index("Vault.open(sealed)") + 700]
check("phone: only Gone or an unparseable seed replaces the key; any other keystore failure keeps it",
      "catch (Vault.Gone e)" in key and "Vault.Gone | RuntimeException" not in auto
      and 'catch (Exception e) { android.util.Log.w("nado", "keystore busy: " + e); return null; }' in key)
check("phone: no redirect is followed", rj.count("h.setInstanceFollowRedirects(false);") == 3)   # getAt, postAt, the 404 probe
lt = src("apps/nado-android/test/LeaseTest.java")
check("phone: the host test runs the anchor cases",
      all(s in lt for s in ('"no HTTPS read yet: two plain relays agreeing are not enough"', '"...and not one block past it"',
                            '"the HTTPS reading survives the app being restarted"',
                            '"after a reboot the old reading\'s age is unknown, so it holds nothing up"',
                            '"an HTTPS reading older than six hours holds nothing up"')))
import re
ver = lambda p, rx: tuple(int(x) for x in re.search(rx, src(p), re.M).group(1).split("."))
check("the builds that ship this: renewer 1.2.5, tray 2.3.8, phone app 1.3.5 or later",
      ver("apps/nado-renew/Cargo.toml", r'^version = "([\d.]+)"') >= (1, 2, 5)
      and ver("apps/nado-tray/Cargo.toml", r'^version = "([\d.]+)"') >= (2, 3, 8)
      and ver("apps/nado-android/AndroidManifest.xml", r'android:versionName="([\d.]+)"') >= (1, 3, 5))
_report.done()
