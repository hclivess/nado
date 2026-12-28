"""
A Land title on the NFT market reads like a realtor's ad (#125): the market shows a plot's photo and facts ONLY when the
Land world server names THAT asset as that plot's title. A copy minted with the same uri borrows neither and is called
out — in 17 languages. (What the card states and how the photo is taken is tested in Land's own repository, #278.)

Run: python3 tests/test_the_market_shows_a_land_titles_photo_only_when_land_names_that_asset.py
"""
import _harness  # ISOLATION FIRST (CLAUDE.md rule 4)
_harness.isolate("nado-test-land-market-")
import json, os, subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_report = _harness.Report()
check = _report.check

nft = open(os.path.join(ROOT, "static", "nft.js"), encoding="utf-8").read()
js = """
const src = (await import("node:fs")).readFileSync(%s, "utf8");
const pick = (name) => src.match(new RegExp("const " + name + " = [\\\\s\\\\S]*?\\\\n};"))[0];
const body = pick("landPlotOf") + "\\nreturn landPlotOf;";
const landPlotOf = new Function(body)();
console.log(JSON.stringify([
  landPlotOf({ sym: "PLOT", uri: "https://land.nadochain.com/?plot=40938864" }),
  landPlotOf({ sym: "PLOT", uri: "https://land.nadochain.com.evil.example/?plot=40938864" }),
  landPlotOf({ sym: "NFT", uri: "https://land.nadochain.com/?plot=40938864" }),
  landPlotOf({ sym: "PLOT", uri: "https://land.nadochain.com/?plot=40938864&x=1" }),
]));
""" % json.dumps(os.path.join(ROOT, "static", "nft.js"))
r = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, timeout=60)
out = json.loads(r.stdout.strip().splitlines()[-1]) if r.stdout.strip() else None
check("the market knows a Land title by its symbol and its exact Land uri, nothing looser", out == [40938864, None, None, None], (out, r.stderr[-300:]))
check("…shows its photo and facts only when the world server names THIS asset as that plot's title",
      'landCards[aid] = c && c.plot === p && String(c.aid) === String(aid) ? c : false;' in nft
      and 'return c && c.shot ? `<img class="${cls}" loading="lazy" src="${esc(LAND + c.shot)}" alt="">`' in nft)
check("…and calls out a copy instead", 'if (c === false) return `<p class="small warnline">${T("landFake"' in nft)
check("…on the grid and on the title's own page", nft.count("media(aid, k.uri, ") == 2 and "${landFacts(aid)}" in nft)
tr = json.load(open(os.path.join(ROOT, "static", "i18n_games", "nft.json"), encoding="utf-8"))
keys = sorted(set(__import__("re").findall(r'T\("((?:land|b)[A-Z]\w*)"', nft)))
check(f"its {len(keys)} strings are in 17 languages, every placeholder kept",
      len(keys) >= 25 and len(tr) == 17 and all(all(l.get("nft." + k) for k in keys) for l in tr.values())
      and all(set(__import__("re").findall(r"\{(\w+)[}|]", l["nft." + k])) == set(__import__("re").findall(r"\{(\w+)[}|]", tr["en"]["nft." + k]))
              for l in tr.values() for k in keys), [k for k in keys if any(not l.get("nft." + k) for l in tr.values())])
_report.done()
