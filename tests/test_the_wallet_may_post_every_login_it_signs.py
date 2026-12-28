"""
The wallet may POST every login it signs: each site the wallet signs a login challenge for (static/interface.js
FORUM_ORIGIN_ALLOW, LAND_ORIGIN_ALLOW) is also allowed by the wallet page's own Content-Security-Policy form-action
(static/interface.html). The signed login goes back as a top-level form POST; an origin missing from form-action is
blocked by the browser AFTER the user approved — Land sign-in reached the wallet, was approved, and silently went
nowhere until 2026-11-06 ("signing in doesnt really work").

Run: python3 tests/test_the_wallet_may_post_every_login_it_signs.py
"""
import os  # ISOLATION FIRST (CLAUDE.md rule 4)
import _harness
_harness.isolate("nado-test-wallet-form-action-")
import re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
_report = _harness.Report()
check = _report.check

js = open(os.path.join(ROOT, "static", "interface.js")).read()
html = open(os.path.join(ROOT, "static", "interface.html")).read()
signs = set()
for name in re.findall(r"^const ([A-Z]+_ORIGIN_ALLOW) = ", js, re.M):
    signs |= set(re.findall(r'"(https://[^"]+)"', re.search(rf"^const {name} = \[(.*?)\];", js, re.M).group(1)))
csp = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', html).group(1)
fa = re.search(r"form-action ([^;]+)", csp).group(1).split()
check("the wallet signs logins for the forum, Land and AutoCiv",
      {"https://forum.nadochain.com", "https://land.nadochain.com", "https://autociv.nadochain.com"} <= signs, signs)
# One text per site: an answer given to one app must be worthless at another, so the site is inside what is signed.
check("an app login signs the site that asked", "[DOMAIN_APP_LOGIN, req.site, who.address, req.nonce, req.issued]" in js)
check("its form-action allows every one of them", signs <= set(fa), (sorted(signs - set(fa)), fa))
# The helper's greeting once lay over the Sign in button of a person the app had just sent here.
greet = re.search(r"^function guideGreet\(\) \{(.*?)^\}", js, re.M | re.S).group(1)
check("the greeting waits while a dialog is open, and is the only one that greets",
      greet.index("_modalEl.classList") < greet.index("guideMenu(true)") and js.count("guideMenu(true)") == 1)
_report.done()
