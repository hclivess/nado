"""AutoCiv (autociv.nadochain.com) is found where every NADO game is found: the lobby, the wallet's app pictures and the
MCP app list, each in all 17 languages with its own icon. It has no wallet and no stake, so no listing may promise a payout."""
import json
import os
import re

import _harness

HOME = _harness.isolate("nado-autociv-")
T = _harness.Report()
URL = "https://autociv.nadochain.com"


def read(rel):
    with open(os.path.join(_harness.ROOT, rel), encoding="utf-8") as f:
        return f.read()


lobby = read("website/apps.html")
entry = re.search(r'\{ svg:SVG\.autociv,.*?\] \},', lobby, re.S)
T.check("the lobby lists it, live, at its own address", bool(entry) and f'url:"{URL}"' in entry[0] and "live:true" in entry[0])
T.check("the lobby has its icon", "\n  autociv:`<svg " in lobby)
T.check("the lobby offers no airdrop play for it", bool(entry) and "faucet" not in entry[0])

ads = read("static/app-ads.js")
ad = next((json.loads(line.strip().rstrip(",")) for line in ads.splitlines() if '"slug": "autociv"' in line), None)
T.check("the wallet's app pictures show it as a free game", bool(ad) and ad["url"] == URL and ad["game"] and ad["free"])
T.check("the wallet has its icon", '\n  autociv: "<svg ' in ads)

from ops import mcp_api  # noqa: E402  (after the throwaway HOME)

row = next((a for a in mcp_api.APPS if a[1] == URL), None)
T.check("the MCP names it, with no contract behind it", bool(row) and row[0] == "AutoCiv" and row[2] == "")

site, slogans = json.loads(read("static/i18n/site.json")), json.loads(read("static/i18n/ads.json"))
KEYS = [f"games.autociv.{k}" for k in ("name", "blurb", "m0", "m1", "m2", "m3")]
T.check("every language has its card and its slogan",
        len(site) == 17 and all(site[lang].get(k) for lang in site for k in KEYS)
        and all(slogans[lang].get("ads.autociv") for lang in site))
T.check("no language but English shows the English card",
        all(site[lang]["games.autociv.blurb"] != site["en"]["games.autociv.blurb"] for lang in site if lang != "en"))
T.check("the lobby's English is the table's English", bool(entry) and site["en"]["games.autociv.blurb"] in entry[0])
T.done()
