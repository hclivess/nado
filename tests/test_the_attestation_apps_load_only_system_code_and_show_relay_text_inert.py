"""THE ATTESTATION APPS LOAD ONLY SYSTEM CODE AND SHOW RELAY TEXT INERT (2026-12-17 third review).

The TPM helper is run from wherever it was downloaded to, and Windows looks for a bare-named DLL or program in that
folder before System32, so a tbs.dll or certreq.exe planted beside the download would run inside the enrolment. And a
relay's reason text reaches a console or a notification: a control or a direction mark in it can rewrite what is shown.
Pinned:
  1. every tbs.dll load is LoadLibraryExA with LOAD_LIBRARY_SEARCH_SYSTEM32; no bare LoadLibraryA remains;
  2. certreq runs by the absolute path GetSystemDirectoryW names;
  3. every relay reply the helper prints goes through printable(), which drops controls AND direction marks;
  4. the desktop renewer's reason_of and the phone's Auto.reason drop direction marks too, each with its own test.
Run: python3 tests/test_the_attestation_apps_load_only_system_code_and_show_relay_text_inert.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-apps-inert-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
import _harness
_report = _harness.Report()
check = _report.check


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


T = "apps/nado-tpm-attest/src/"
win, imp, enrol, http = src(T + "win.rs"), src(T + "imp.rs"), src(T + "enrol.rs"), src(T + "http.rs")
check("tbs.dll comes from System32 only",
      "LoadLibraryExA(b\"tbs.dll\\0\".as_ptr(), std::ptr::null_mut(), LOAD_LIBRARY_SEARCH_SYSTEM32)" in win
      and "LOAD_LIBRARY_SEARCH_SYSTEM32: u32 = 0x0000_0800" in win
      and not re.search(r"\bLoadLibraryA\b", win) and win.count("load_tbs()") >= 3)
check("certreq runs by its System32 path, never by bare name",
      'system32("certreq.exe")' in imp and 'Command::new("certreq")' not in imp and "GetSystemDirectoryW" in win)
check("no relay reply is printed unfiltered",
      not re.search(r"\{\}[^\n]*\", reply\.trim\(\)\)", enrol) and enrol.count("printable(reply.trim(), 300)") >= 5)
bidi = "'\\u{202a}'..='\\u{202e}' | '\\u{2066}'..='\\u{2069}'"
check("the helper's printable drops direction marks, and its test says so",
      bidi in http[http.index("pub fn printable"):][:600] and "no direction mark survives" in http)
rs = src("apps/nado-renew/src/lib.rs")
check("the desktop renewer's reason_of drops direction marks, and its test says so",
      "!c.is_control() && !bidi(c)" in rs and bidi in rs and 'reason_of("refused\\u{202e}' in rs)
auto = src("apps/nado-android/src/com/nadochain/lease/Auto.java")
check("the phone's Auto.reason drops direction marks, and LeaseTest says so",
      "!Character.isISOControl(m.charAt(i)) && !bidi(m.charAt(i))" in auto and "c >= '\\u202a' && c <= '\\u202e'" in auto
      and "a relay's reason keeps no direction mark" in src("apps/nado-android/test/LeaseTest.java"))
_report.done()
