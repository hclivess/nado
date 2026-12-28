"""Every official app that signs through the wallet offers a Shadow Account (static/interface.js EXEC_SIGN_ALLOW,
2026-11-01).

The wallet's "Use apps privately" card lists EXACTLY EXEC_SIGN_ALLOW, and the restore scan (shadowCandidateOrigins) reads
the same list — so an official app missing from it has no private account at all. The DEX, lending and five games
(autogame, hamster, hexholm, pool, sovereign) were missing: they signed through the wallet as trusted *.nadochain.com
sites, but nobody could use them privately. Pins:
  1. every static page whose canonical URL is an official https://<app>.nadochain.com and that loads nadodapp.js (the
     SDK that signs through the wallet) — directly or through one of its own scripts — is in EXEC_SIGN_ALLOW;
  2. every origin in EXEC_SIGN_ALLOW is such a page (no stale entry);
  3. the card and the restore scan still read EXEC_SIGN_ALLOW, so the list is what the user is offered;
  4. Land (#190, approved by the operator 2026-11-14) is offered, and its LOGIN signs as signerFor(site) — the shadow
     account when the player uses Land privately — not as the active account: a login signed by state.wallet would build
     as the main address while every contract call from Land went out from the shadow one.

Run: python3 tests/test_every_official_app_offers_a_shadow_account.py
"""
import json
import os
import re
import sys

import _harness
_harness.isolate("nado-test-shadow-apps-")   # NEVER the live node's home (rule 4)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
STATIC = os.path.join(ROOT, "static")

_report = _harness.Report()
check = _report.check

js = open(os.path.join(STATIC, "interface.js"), encoding="utf-8").read()
m = re.search(r"^const EXEC_SIGN_ALLOW = (\[[^\]]*\]);", js, re.M)
allow = set(json.loads(m.group(1))) if m else set()


def loads_sdk(html_path):
    html = open(html_path, encoding="utf-8").read()
    if "nadodapp" in html:
        return True
    for src in re.findall(r'<script[^>]+src="([^"?#]+)', html):
        p = os.path.join(STATIC, os.path.basename(src))
        if os.path.isfile(p) and "nadodapp" in open(p, encoding="utf-8", errors="replace").read():
            return True
    return False


apps = set()
for f in sorted(os.listdir(STATIC)):
    if not f.endswith(".html"):
        continue
    p = os.path.join(STATIC, f)
    c = re.search(r'rel="canonical" href="(https://[a-z0-9-]+\.nadochain\.com)/"', open(p, encoding="utf-8").read())
    # get.nadochain.com is the WALLET itself (interface.html): it is where a shadow account lives, not an app that
    # signs through one
    if c and c.group(1) != "https://get.nadochain.com" and loads_sdk(p):
        apps.add(c.group(1))

# The airdrop claim page wears the shared look but never asks a NADO wallet to sign (the other chain's wallet does, and the
# NADO address comes in the link), so there is no account to offer. The day it opens the NADO signer, it must be listed.
air = "".join(open(os.path.join(STATIC, f), encoding="utf-8").read() for f in ("airdrop.html", "airdrop-chrome.js"))
if not re.search(r"exec_sign|new Dapp|\.connect\(\{|dapp\.(call|login|connect)", air):
    apps.discard("https://airdrop.nadochain.com")

check("0. the list and the official app pages were found", len(allow) >= 17 and len(apps) >= 17, (len(allow), len(apps)))
check("1. every official app that signs through the wallet offers a private account", apps <= allow, sorted(apps - allow))
check("1. the DEX and lending are among them",
      {"https://dex.nadochain.com", "https://lend.nadochain.com"} <= (apps & allow))
ELSEWHERE = {"https://land.nadochain.com"}   # its page is in its own repository, whose tests look it up in this list
check("2. no stale entry: every listed origin is an official app page", allow - ELSEWHERE <= apps,
      sorted(allow - ELSEWHERE - apps))
check("3. the card offers EXEC_SIGN_ALLOW and the restore scan reads it",
      re.search(r'for \(const o of EXEC_SIGN_ALLOW\) \{ const op = document\.createElement\("option"\)', js) is not None
      and "function shadowCandidateOrigins() { return [...new Set([...shadowOrigins(), ...EXEC_SIGN_ALLOW])]; }" in js)
land = js[js.index("async function resumePendingLandLogin()"):js.index("async function resumePendingForumLogin()")]
check("4. Land is offered privately and its login signs with the site's signer",
      "https://land.nadochain.com" in allow and "const who = signerFor(req.site);" in land
      and "schemeSignEntry(who, hexToBytes(msg))" in land and "state.wallet.address" not in land
      and 'blake2bHash([DOMAIN_LAND_LOGIN, req.site, who.address, req.nonce, req.issued], 32)' in land)
_report.done()
