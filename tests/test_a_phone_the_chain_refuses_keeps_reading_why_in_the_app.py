"""A PHONE THE CHAIN REFUSES KEEPS READING WHY IN THE APP (#268, 2026-12-26).

A phone with a factory certificate tapped "Join with this phone" seven times in three minutes: the reason was a toast gone
in seconds and the screen went back to "Tap Join". Pinned: the verdict is remembered for this system build, forgotten once
a statement works, replaces the "Tap Join" line, and hides the button on a phone that can never be given a certificate.
Run: python3 tests/test_a_phone_the_chain_refuses_keeps_reading_why_in_the_app.py
"""
import os
import _harness
_harness.isolate("nado-test-phone-refused-")
T = _harness.Report()
A = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "apps/nado-android/src/com/nadochain/lease/")
auto, main = (open(A + f, encoding="utf-8").read() for f in ("Auto.java", "MainActivity.java"))
offer = auto[auto.index("static synchronized String offer("):]
T.check("the verdict is kept when the chain is refused and cleared when one is taken",
        'if (s != null) Chain.prefs(c).edit().putString(REFUSED_BUILD, s[1] == null ? android.os.Build.FINGERPRINT : "").apply();' in offer)
T.check("...and holds only for the system build it was given on", "Build.FINGERPRINT.equals(Chain.prefs(c).getString(REFUSED_BUILD" in auto)
T.check("the screen is drawn again after a refused tap", "if (last != null) show(last);" in main)
show = main[main.index("void show(Auto.View v)"):]
T.check("a newcomer reads the reason in place of the Join line", "refused ? R.string.noAttestJoin : R.string.joinLine" in show)
T.check("an identity already joined reads it under its lease", "refused && !v.fresh ? getString(R.string.noAttest)" in show)
T.check("the button goes away, except on a phone that may still get its certificate",
        "(!refused || Auto.mayGetCertificate(this))" in show and "R.id.allow).setVisibility(offer ?" in show)
wallet = open(os.path.join(A, "../../../../../../static/interface.js"), encoding="utf-8").read()
T.check("...judged by the same keystore version the wallet calls waiting",
        'hasSystemFeature("android.hardware.hardware_keystore", 100)' in auto and 'keyver >= 100 ? "refill" : "batch"' in wallet)
job = open(A + "LeaseJob.java", encoding="utf-8").read()
T.check("no reminder calls a refused phone back to a tap that cannot work", "if (refused && v.fresh) l.clear();" in job
        and job.count("refused ? R.string.noAttest : ") == 2)
T.check("...and one already posted is taken down", 0 < job.find("if (refused && v.fresh) l.clear();") < job.index("String key = String.join("))
T.done()
