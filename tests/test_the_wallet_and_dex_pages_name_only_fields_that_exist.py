"""The wallet and the DEX look up only page fields that exist, and every text naming the savings lock says the chain's number.

2026-12-25: the wallet still carried a device check for a button and a line removed long ago, the DEX an entry field in a row
nothing could show, and the page's own text said withdrawn savings unlock after 1,440 blocks (the chain: 14,400).
"""
import _harness; HOME = _harness.isolate("nado-test-pagefields-")
import json, os, re
import protocol

T = _harness.Report()
ROOT = _harness.ROOT


def read(p):
    with open(os.path.join(ROOT, p), encoding="utf-8") as f:
        return f.read()


def missing(js, *sources):
    """Ids looked up as $("x") that no source writes as an id."""
    made = set()
    for s in sources:
        made |= set(re.findall(r"""\bid=\\?["']([\w-]+)""", s)) | set(re.findall(r"""\.id\s*=\s*["']([\w-]+)""", s))
        made |= set(re.findall(r"""\bid:\s*["']([\w-]+)""", s))
    return sorted(set(re.findall(r"""\$\(["']([\w-]+)["']\)""", js)) - made)


for page in ("interface", "dex"):
    js, html = read(f"static/{page}.js"), read(f"static/{page}.html")
    gone = missing(js, html, js, read("static/nadodapp.js"))
    T.check(f"{page}.js looks up only fields that exist", not gone, str(gone))
T.check("the check itself sees a field that does not exist", missing('$("nope"); $("yes")', '<b id="yes">') == ["nope"])

# INVARIANT: a text that says how long savings stay locked says BOND_UNLOCK_DELAY's value, never the constant's name.
n = protocol.BOND_UNLOCK_DELAY
warn = json.loads(read("static/i18n/misc.json"))
bad = [l for l, t in warn.items() if re.findall(r"\d{3,}", t["stake.warn"]) != [str(n)]]
T.check("all 17 languages name the chain's lock", len(warn) == 17 and not bad, str(bad))
html = read("static/interface.html")
T.check("the page's own text is the English one", f'data-i18n-html="stake.warn">{warn["en"]["stake.warn"]}<' in html)
T.check("no visible text shows the constant's name", "BOND_UNLOCK_DELAY" not in html and not any(
    "BOND_UNLOCK_DELAY" in v for f in os.listdir(os.path.join(ROOT, "static/i18n")) if f.endswith(".json")
    for t in json.loads(read("static/i18n/" + f)).values() for v in t.values()))
T.done()
