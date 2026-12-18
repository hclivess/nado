"""A RENEWER WAITS AFTER A RENEWAL THAT DID NOT LAND, AND READS ONLY BOUNDED REPLIES (2026-12-17 review of the
attestation apps; the operator's phone, 2026-12-17).

The desktop renewer (apps/nado-renew, in the tray) and the phone app (apps/nado-android) sign renewals unattended, so a
node that answers them is not trusted to pace them or to size their replies. Pinned from the source, in both apps:
  1. a renewal that missed its block counts as a failed try and backs off — it used to be forgotten, so a node saying
     "taken" with a far-ahead tip had a fresh renewal signed every look;
  2. a reply is read up to 1 MiB and no further, and a node's reason reaches the owner as one line of at most 160
     characters (it is shown under the NADO name);
  3. on the phone, a lapsed lease with the renew key held points at Renew now — never at the wallet — and says it is
     resuming while that renewal is on its way, in all 17 languages, naming the button exactly as it reads.
The Rust half is also pinned by `cargo test` in apps/nado-renew (a_reply_is_read_only_up_to_its_bound...), and the
Java half builds under apps/nado-android/build.sh.
Run: python3 tests/test_a_renewer_waits_after_a_renewal_that_did_not_land_and_reads_bounded_replies.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-renewer-pace-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import json, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
import _harness
_report = _harness.Report()
check = _report.check


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


rs = src("apps/nado-renew/src/lib.rs")
miss = rs[rs.index("else if tip > target {"):]
miss = miss[:miss.index("}\n")]
check("desktop: a renewal that missed its block counts a failure and sets the backoff",
      "self.fails += 1" in miss and "backoff_secs(self.fails)" in miss and "self.pending = None" in miss)
check("desktop: every reply is parsed through the bounded reader",
      ".into_json()" not in rs and rs.count("json_of(") >= 3 and "pub const REPLY_MAX: u64 = 1 << 20;" in rs
      and "r.take(REPLY_MAX + 1)" in rs)
check("desktop: a node's reason is one line of at most 160 characters wherever it is kept",
      # the filter also drops direction marks (fde9633e): a reason cannot turn the line it is shown in around
      "filter(|c| !c.is_control() && !bidi(c)).take(160)" in rs and rs.count("reason_of(") >= 4)

LEASE = "apps/nado-android/src/com/nadochain/lease/"
auto, relays = src(LEASE + "Auto.java"), src(LEASE + "Relays.java")
m = auto[auto.index("} else if (tip > target) {"):]
m = m[:m.index("\n            }")]
check("phone: a renewal that missed its block counts a failure and sets the backoff",
      'pr.getInt("fails", 0) + 1' in m and "Plan.backoffMs(n)" in m and '"retry_at"' in m)
b = relays[relays.index("static String body(InputStream in, long until)"):]
b = b[:b.index("\n    }")]
check("phone: a reply is read up to 1 MiB and no further",
      "REPLY_MAX = 1 << 20" in relays and "b.size() > REPLY_MAX" in b)
# the 2026-12-17 fourth review: a per-read timeout let a relay drip a reply for days while the look held both locks
check("phone: a whole request has a deadline, enforced by a watchdog and by the body reader",
      relays.count("cut = cutAt(h, ") == 3 and relays.count("finally { if (cut != null) cut.cancel(); }") == 3   # getAt, postAt, the 404 probe
      and "h.disconnect()" in relays and "System.currentTimeMillis() > until" in b
      and "body(in, until)" in relays and "body(i, until)" in relays)
check("phone: the host test drips a reply in the body and in the headers and sees it cut off",
      "a relay dripping its reply" in src("apps/nado-android/test/LeaseTest.java"))
check("phone: a node's reason is one line of at most 160 characters before it is shown",
      "why = reason(why);" in auto and "b.length() < 160" in auto and "isISOControl" in auto)

ui, job = src(LEASE + "MainActivity.java"), src(LEASE + "LeaseJob.java")
check("phone: with the renew key held, a lapsed lease points at Renew now (resuming while it is on its way)",
      "else if (auto && (v.secs == Lease.PAUSED || v.secs == 0)) st.setText(v.inFlight ? R.string.resuming : R.string.pausedAuto);" in ui)
check("phone: ...and so does its notification", "auto ? R.string.pausedAutoB : R.string.pausedB" in job)
tables = json.loads(src("apps/nado-tray/i18n.json"))
for key in ("pausedAuto", "pausedAutoB", "resuming"):
    check(f"{key} is in all 17 languages", len(tables) == 17 and all(tables[l].get(key) for l in tables))
check("...and names the Renew now button exactly as each language shows it",
      all(tables[l]["renewNow"] in tables[l]["pausedAuto"] and tables[l]["renewNow"] in tables[l]["pausedAutoB"] for l in tables))
man = src("apps/nado-android/AndroidManifest.xml")
vc = re.search(r'android:versionCode="(\d+)"', man)
check("the phone app is 1.3.2 or later (versionCode 11 on)", vc is not None and int(vc.group(1)) >= 11)
# the whole-reply deadline (02240749) was committed after 1.3.5 / 2.3.8 were built and served; a fix that is not in the
# served build does not exist for its users, so the builds that carry it have their own version
check("the whole-reply deadline ships as phone app 1.3.6 (versionCode 15) and tray 2.3.9 or later",
      int(vc.group(1)) >= 15 and tuple(map(int, re.search(r'^version = "([\d.]+)"', src("apps/nado-tray/Cargo.toml"),
                                                           re.M).group(1).split("."))) >= (2, 3, 9))
_report.done()
