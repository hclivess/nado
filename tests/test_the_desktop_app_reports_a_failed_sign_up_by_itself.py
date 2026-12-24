"""THE DESKTOP APP REPORTS A FAILED CHIP RUN OR RENEWAL BY ITSELF (#256), as the wallet does.

The order, the wait while offline, the off switch, the bound and the owner's home folder are pinned by the crate's own tests
(apps/nado-renew/src/report.rs). Pinned here, across the parts:
  1. every field the app sends is one the node's store keeps, and every stage is one it takes;
  2. every outcome of a renewal and of a chip run reaches the reporter, a declined Windows prompt excepted;
  3. it goes over HTTPS to the home site only, and carries no key;
  4. it is on by default, with a switch in the menu (every language) and one for a server.
Run: python3 tests/test_the_desktop_app_reports_a_failed_sign_up_by_itself.py
"""
import _harness
HOME = _harness.isolate("nado-test-desktop-reports-")
import json
import os
import re
from ops import signup_reports as R

T = _harness.Report()
read = lambda p: open(os.path.join(_harness.ROOT, p)).read()
rep, lib, tray = read("apps/nado-renew/src/report.rs"), read("apps/nado-renew/src/lib.rs"), read("apps/nado-tray/src/main.rs")
code = rep[:rep.index("#[cfg(test)]")]

push = code[code.index("q.push(json!("):code.index("let cut")]
fields = set(re.findall(r'"(\w+)": ', push)) | set(re.findall(r'body\["(\w+)"\]', code))
T.check("the node keeps every field the app sends", {"address", "stage", "reason", "ago"} <= fields <= set(R.FIELDS), fields)
note = lib[lib.index("fn note(&mut self"):lib.index("pub fn tick(")]
stages = set(re.findall(r'=> \("(\w+)"', note)) | set(re.findall(r'push\(&d, addr, "(\w+)"', code))
T.check("the node takes every stage the app sends", stages == {"renew", "expired", "accepted", "device"} and stages <= set(R.STAGES), stages)
rec = R.store({"address": "3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f", "stage": "device", "reason": "x", "fmt": "tpm",
               "at": 1798000000000, "ago": 3, "os": "windows x86_64", "browser": "NADO desktop app", "wallet": "b"}, os.path.join(HOME, "r"))
T.check("a report of the app's shape is stored whole", rec["ago"] == "3" and rec["fmt"] == "tpm" and rec["os"] == "windows x86_64", rec)

T.check("refused, missed and landed renewals all reach the reporter", "report::push(" in note and all(f"Happened::{h} =>" in note for h in ("Refused", "Missed", "Landed")))
T.check("every way to look sends what waits", lib.count("self.looked(addr, ") == 2 and "report::flush(" in lib)
run = tray[tray.index("let start_chip = move"):tray.index("let mut tray = None;")]
T.check("the chip run's result reaches the reporter, after the menu has it", 0 < run.find("Msg::Chip(r.clone())") < run.find("nr::report::chip(&addr, &r)"))
T.check("a declined Windows prompt is the owner's answer, not a failure", "elevate::DECLINED) => return" in code)

T.check("over HTTPS, to the home site only", code.count(".post(") == 1 and 'crate::WALLET)).send_json' in code
        and re.search(r'pub const WALLET: &str = "https://', lib) is not None)
T.check("no key is near a report", not re.search(r"RenewKey|\bseed\b|public_key|stored\(\)", code))

T.check("on unless the owner's switch file exists", "!d.join(OFF).exists()" in code)
T.check("the menu carries the switch and a server has one", "&reports, &ver" in tray and "nr::report::set(reports.is_checked())" in tray
        and '"--reports"' in lib and '"--reports"' in tray)
words = json.loads(read("apps/nado-tray/i18n.json"))
wallet = json.loads(read("static/i18n/settings.json"))
T.check("the switch reads as the wallet's does, in all 17 languages", len(words) == 17 and all(words[l]["reports"] == wallet[l]["settings.reports"] for l in words))
T.done()
