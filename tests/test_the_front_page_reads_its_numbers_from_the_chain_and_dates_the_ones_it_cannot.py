"""
The front page's numbers come from the chain when they move, and carry their date when they cannot.

Run: python3 tests/test_the_front_page_reads_its_numbers_from_the_chain_and_dates_the_ones_it_cannot.py

Pure file reads (protocol.py as TEXT, never imported); nothing touches a node, a database or the network.

The 2026-12-08 site review found the site stating things the chain had moved past: "every signature the chain checks
is ML-DSA-44" two days after SIG_EVERYWHERE_HEIGHT opened every offered scheme; "0.02 NADO right now" and "bonding
self-limits near ~40%" on /emission while the live block paid 0.0194 at ~74 % bonded; a lobby that called every
entry an on-chain contract after Land, Invite & earn and the 2022 claims joined it. The same review added a live strip,
the PoSEA lineage and the Bitcoin payout comparison; this pins what keeps each of them true:

  * the live strip reads /device_stats, /wealth_stats and /status from get.nadochain.com and is hidden until the
    device count arrives (a strip of dashes reads as "the network is down");
  * the comparison's prose ("a median of 35") is the median of the series the chart draws, and NADO's dated figure
    is shown with its date in every language ({d} kept);
  * the lineage runs oldest to newest and ends at PoSEA, and every stop has its panel;
  * the signature claim names every scheme family protocol.SIG_SCHEMES_OFFERED offers;
  * /emission reads today's reward from the chain and no longer types a bonded share;
  * the lobby says which entries are not contracts.
"""
import json
import os
import re
import statistics

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "website")
fails = []


def ck(cond, msg):
    print(("  PASS  " if cond else "  FAIL  ") + msg)
    if not cond:
        fails.append(msg)


def read(*p):
    return open(os.path.join(*p), encoding="utf8").read()


index = read(WEB, "index.html")
emission = read(WEB, "emission.html")
apps = read(WEB, "apps.html")
proto = read(ROOT, "protocol.py")
site = json.loads(read(ROOT, "static", "i18n", "site.json"))
T = json.loads(re.search(r"<script>window.__NADO_I18N__=(\{.*?\});?</script>", index).group(1))

print("live strip:")
ck(re.search(r'<div class="live" id="live" hidden>', index) is not None, "the strip starts hidden")
for ep in ("/device_stats", "/wealth_stats", "/status"):
    ck(f'get("{ep}")' in index, f"it reads {ep}")
ck('var API="https://get.nadochain.com"' in index, "from get.nadochain.com (nadochain.com proxies only /static/ to the node)")
ck("if(!r[0]||r[0].live_total==null) return;" in index, "no device count, no strip")

print("\nwho gets paid:")
btc = json.loads(re.search(r"var BTC=(\[[0-9, ]+\])", index).group(1))
ck(len(btc) == 60, f"the Bitcoin series is the 60 months of 2019-2023 (found {len(btc)})")
med = statistics.median(btc)
ck(f"a median of {med:g} addresses" in index and f"num({med:g})" in index, f"the prose's median is the series' median ({med:g})")
nado = re.search(r"NADO=(\d+), ASOF=\"(\d{4}-\d\d-\d\d)\"", index)
ck(nado is not None, "the chart's NADO figure carries its measurement date")
if nado:
    ck(f"<b>{nado.group(1)}</b>" in index, "the fact tile shows the same NADO figure the chart draws")
    ck(f'data-asof="{nado.group(2)}"' in index, "the visible date is the chart's date")
for lang, tab in T.items():
    ck("{d}" in tab.get("paid.asof", ""), f"{lang}: the dated figure says its date")

print("\nlineage:")
stops = re.findall(r'<button type="button" class="(\w+)" data-stop="\w+"[^>]*><span class="y">(\d{4})</span>', index)
ck(len(stops) == 7, f"seven proofs (found {len(stops)})")
years = [int(y) for _, y in stops]
ck(years == sorted(years), "oldest to newest")
ck(stops and stops[-1][0] == "posea", "ending at PoSEA")
for k, _ in stops:
    ck(f'<div class="lin-detail" data-for="{k}"' in index, f"{k} has its panel")
ck(".lin-detail[hidden]{display:none}" in index, "only the chosen panel shows (display:grid would override [hidden])")

print("\nclaims the chain moved past:")
offered = re.search(r"^SIG_SCHEMES_OFFERED\s*=\s*\((.*?)\)", proto, re.M).group(1)
pq = re.search(r'<p data-i18n="feat.pq.p">(.*?)</p>', index, re.S).group(1)
if "mldsa" in offered:
    ck("ML-DSA" in pq, "the signature claim names ML-DSA")
if "slhdsa" in offered:
    ck("SLH-DSA" in pq, "the signature claim names SLH-DSA")
ck("Every signature the chain checks is ML-DSA-44" not in index, "no 'every signature is ML-DSA-44' left")
ck('id="liveReward"' in emission and "get_latest_block" in emission, "/emission reads today's reward from the chain")
ck("self-limits near ~40%" not in emission, "/emission no longer types a bonded share")
fair = site["en"]["apps.fairBody"]
ck(not fair.startswith("Every app here is an ordinary"), "the lobby no longer calls every entry a contract")
for name in ("Land", "Invite & earn", "2022"):
    ck(name in fair, f"the lobby names {name} as working differently")
ck("no order book" not in site["en"]["games.dex.blurb"], "the DEX blurb no longer denies the order book it has")

print()
if fails:
    print(f"{len(fails)} FAILURES")
    raise SystemExit(1)
print("ALL PASS")
