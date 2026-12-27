"""Every app served on its own subdomain is listed in the lobby (nadochain.com/apps).

nft.nadochain.com shipped with its page, its vhost and its upload service live, and no lobby entry: the operator
asked three times for it to be on /apps (2026-11-01). An app that is reachable only by someone who knows the URL
does not exist (CLAUDE.md rule 9), so a checked-in vhost with no lobby entry fails here.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "website")

lobby = open(os.path.join(WEB, "apps.html"), encoding="utf8").read()
listed = set(re.findall(r'url:"https://([a-z0-9-]+)\.nadochain\.com"', lobby))
hosted = {m.group(1) for f in os.listdir(WEB)
          for m in [re.fullmatch(r"nginx-([a-z0-9-]+)\.nadochain\.com\.conf", f)] if m}
# A renamed app's old address stays as a vhost that only redirects (farkle -> sixfold, mines -> minelayer, #249): it is no app of its own, but
# where it leads must be listed.
# A game that LEFT the lobby (stormhold, #274) redirects to the apps page; then nothing of ours may still offer it.
moved, retired = {}, set()
for h in hosted:
    conf = open(os.path.join(WEB, f"nginx-{h}.nadochain.com.conf"), encoding="utf8").read()
    to = set(re.findall(r"return 301 https://([a-z0-9-]+)\.nadochain\.com", conf)) - {h}
    if len(to) == 1 and "proxy_pass" not in conf and not re.search(r"^\s*root\s", conf, re.M):
        moved[h] = to.pop()
    if not to and "return 301 https://nadochain.com/apps;" in conf and "proxy_pass" not in conf:
        retired.add(h)
fails = 0
offers = {f: open(os.path.join(ROOT, f), encoding="utf8").read()
          for f in ("website/apps.html", "static/app-ads.js", "static/interface.js", "ops/mcp_api.py")}
for host in sorted(retired):
    left = [f for f, t in offers.items() if f"https://{host}.nadochain.com" in t]
    print(("  FAIL  " if left else "  PASS  ") + f"{host} left the lobby and nothing offers it any more {left or ''}")
    fails += bool(left)
for host in sorted(hosted - retired):
    ok = moved.get(host, host) in listed
    print(("  PASS  " if ok else "  FAIL  ") + f"{host}.nadochain.com is listed in website/apps.html")
    fails += not ok
ok = "nft" in hosted and "nft" in listed
print(("  PASS  " if ok else "  FAIL  ") + "the NFT marketplace is both hosted and listed")
fails += not ok
print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
