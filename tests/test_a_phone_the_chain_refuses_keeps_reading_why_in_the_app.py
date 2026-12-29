"""A PHONE THE CHAIN REFUSES KEEPS READING WHY IN THE APP (#268, 2026-12-26).

A phone with a factory certificate tapped "Join with this phone" seven times in three minutes: the reason was a toast gone
in seconds and the screen went back to "Tap Join". Pinned: the verdict is remembered for this system build, forgotten once
a statement works, replaces the "Tap Join" line, and hides the button on a phone that can never be given a certificate.
Run: python3 tests/test_a_phone_the_chain_refuses_keeps_reading_why_in_the_app.py
"""
import json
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
T.check("a newcomer reads the reason in place of the Join line", "refused ? Auto.why(this, true) : R.string.joinLine" in show)
T.check("an identity already joined reads it under its lease", "refused && !v.fresh ? getString(Auto.why(this, false))" in show)
T.check("the button goes away, except on a phone that may still get its certificate",
        "(!refused || Auto.mayGetCertificate(this))" in show and "R.id.allow).setVisibility(offer ?" in show)
wallet = open(os.path.join(A, "../../../../../../static/interface.js"), encoding="utf-8").read()
T.check("...judged by the same keystore version the wallet calls waiting",
        'hasSystemFeature("android.hardware.hardware_keystore", 100)' in auto and 'keyver >= 100 ? "refill" : "batch"' in wallet)
job = open(A + "LeaseJob.java", encoding="utf-8").read()
T.check("no reminder calls a refused phone back to a tap that cannot work", "if (refused && v.fresh) l.clear();" in job
        and job.count("refused ? R.string.noAttest : ") == 2)
T.check("...and one already posted is taken down", 0 < job.find("if (refused && v.fresh) l.clear();") < job.index("String key = String.join("))
T.check("a phone that may only be waiting for its certificate is told to wait, never that it cannot join",
        "return mayGetCertificate(c) ? R.string.waitCert : fresh ? R.string.noAttestJoin : R.string.noAttest;" in auto)
T.check("a tap that failed for another reason, such as no network, is no verdict on the phone",
        "Auto.refusedHere(this) ? Auto.why(" in main and ": R.string.errAttest)" in main)
T.check("the requirement is read before Join is tapped", "v.fresh && !refused ? getString(R.string.joinNeeds)" in show)
words = json.load(open(os.path.join(A, "../../../../../nado-tray/i18n.json"), encoding="utf-8"))
T.check("in every language the refusal and the requirement name the Android a phone shipped with, and the refusal names the way in",
        len(words) == 17 and all("Android" in w[k] and "13" in w[k] and "12" in w[k] for w in words.values() for k in ("noAttestJoin", "joinNeeds"))
        and all("TPM" in w["noAttestJoin"] and "TPM" in w["waitCert"] and "Google" in w["waitCert"] for w in words.values()))
T.check("each opens with one short line: the app splits it from the explanation at the dash",
        all(w[k].count(" — ") == 1 and w[k].index(" — ") <= 90 for w in words.values() for k in ("noAttestJoin", "waitCert")))
T.done()
