"""The games that run apart from the chain (AutoCiv, Math Sword) are found where every NADO game is found: the lobby, the
wallet's app pictures and the MCP app list, each in all 17 languages with its own icon. They have no stake;
the faucet pays each one's daily prize (#285), so the lobby says so."""
import json
import os
import re

import _harness

HOME = _harness.isolate("nado-freegames-")
from ops import mcp_api  # noqa: E402  (after the throwaway HOME)

T = _harness.Report()


def read(rel):
    with open(os.path.join(_harness.ROOT, rel), encoding="utf-8") as f:
        return f.read()


lobby, ads = read("website/apps.html"), read("static/app-ads.js")
site, slogans = json.loads(read("static/i18n/site.json")), json.loads(read("static/i18n/ads.json"))
for slug, name in (("autociv", "AutoCiv"), ("mathsword", "Math Sword")):
    url = f"https://{slug}.nadochain.com"
    entry = re.search(r'\{ svg:SVG\.' + slug + r',.*?\] \},', lobby, re.S)
    T.check(f"{name}: the lobby lists it, live, at its own address",
            bool(entry) and f'url:"{url}"' in entry[0] and "live:true" in entry[0])
    T.check(f"{name}: the lobby has its icon", f"\n  {slug}:`<svg " in lobby)
    T.check(f"{name}: the lobby says it has a daily prize", bool(entry) and "faucet:true" in entry[0])
    ad = next((json.loads(line.strip().rstrip(",")) for line in ads.splitlines() if f'"slug": "{slug}"' in line), None)
    T.check(f"{name}: the wallet's app pictures show it as a free game", bool(ad) and ad["url"] == url and ad["game"] and ad["free"])
    T.check(f"{name}: the wallet has its icon", f'\n  {slug}: "<svg ' in ads)
    row = next((a for a in mcp_api.APPS if a[1] == url), None)
    T.check(f"{name}: the MCP names it, with no contract behind it", bool(row) and row[0] == name and row[2] == "")
    keys = [f"games.{slug}.{k}" for k in ("name", "blurb", "m0", "m1", "m2", "m3")]
    T.check(f"{name}: every language has its card and its slogan",
            len(site) == 17 and all(site[lang].get(k) for lang in site for k in keys)
            and all(slogans[lang].get(f"ads.{slug}") for lang in site))
    T.check(f"{name}: no language but English shows the English card",
            all(site[lang][f"games.{slug}.blurb"] != site["en"][f"games.{slug}.blurb"] for lang in site if lang != "en"))
    T.check(f"{name}: the lobby's English is the table's English", bool(entry) and site["en"][f"games.{slug}.blurb"] in entry[0])
T.done()
