"""A RENEWER SIGNS AGAINST A TIP ONLY OVER TLS OR WITH A SECOND RELAY AGREEING (2026-12-17 second review of the
attestation apps).

A renewal lands exactly at its max_block (tip + MARGIN), and a chip's or a Ledger's renewal carries no statement, so a lone
plain relay claiming a far-ahead tip could collect renewals for blocks of its choosing, to land after the device is gone.
Pinned, in the phone app (Relays.tipAgreed, Auto.tick) and the desktop renewer (tip_agreed, look):
  1. the tip counts when the look's status came over HTTPS, or when the look's second relay stands within MARGIN of it;
  2. nothing is signed when it does not, and the look counts a failed try (the backoff paces the next one);
  3. each app's own test runs the four cases (LeaseTest under build.sh; `cargo test` in apps/nado-renew).
Run: python3 tests/test_a_renewer_signs_against_a_tip_only_over_tls_or_with_a_second_relay_agreeing.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-renewer-tip-")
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
check("desktop: pick records whether the look is on TLS and its second relay's tip",
      'tls: at.starts_with("https://")' in rs and "also_tip" in rs)
check("desktop: tip_agreed is TLS, or the second relay within MARGIN",
      "d.tls || d.also_tip.is_some_and(|h| (h - tip).abs() <= MARGIN)" in rs)
look = rs[rs.index("fn look(&mut self"):]
check("desktop: look signs only after tip_agreed, and a disagreement counts a failed try",
      look.index("if go && !tip_agreed(tip) {") < look.index("renewal(addr, &chain_id, tip, &self.keys)")
      and "self.fails += 1" in look[look.index("if go && !tip_agreed(tip) {"):look.index("} else if go {")])
check("desktop: the invariant is written at the site, and its cargo test runs the four cases",
      "A TIP IS SIGNED AGAINST ONLY WHEN TLS OR A SECOND RELAY VOUCHES FOR IT" in rs
      and "fn a_tip_is_signed_against_only_over_tls_or_with_a_second_relay_beside_it()" in rs)

L = "apps/nado-android/"
rj, auto = src(L + "src/com/nadochain/lease/Relays.java"), src(L + "src/com/nadochain/lease/Auto.java")
check("phone: pick records whether the look is on TLS and its second relay's tip",
      'tls = at.startsWith("https://");' in rj and "alsoTip = also == null ? null :" in rj)
check("phone: tipAgreed is TLS, or the second relay within MARGIN",
      "return tls || alsoTip != null && Math.abs(alsoTip - tip) <= Renew.MARGIN;" in rj
      and "A TIP IS SIGNED AGAINST ONLY WHEN TLS OR A SECOND RELAY VOUCHES FOR IT" in rj)
gate = "if (!Relays.tipAgreed(tip)) return failed(c, v, force, due,"
check("phone: tick signs only after tipAgreed, through failed (which counts and backs off)",
      gate in auto and auto.index(gate) < auto.index("long mb = tip + Renew.MARGIN;")
      < auto.index("Renew.renewal(a, cid, mb, k, device)"))
lt = src(L + "test/LeaseTest.java")
check("phone: the host test runs the four cases",
      all(s in lt for s in ('"a tip read over HTTPS stands alone"', '"one plain relay\'s word for the tip is not signed against"',
                            '"a second relay within the margin vouches for it"',
                            '"a far-ahead tip beside a second relay that disagrees is not signed against"')))
import re
ver = lambda p: tuple(int(x) for x in re.search(r'^version = "([\d.]+)"', src(p), re.M).group(1).split("."))
check("the renewer that ships this is 1.2.4 or later, inside tray 2.3.7 or later",
      ver("apps/nado-renew/Cargo.toml") >= (1, 2, 4) and ver("apps/nado-tray/Cargo.toml") >= (2, 3, 7))
_report.done()
