"""
No public page and no wallet text sells a casino, a house edge or a slot machine, in any of the 17 languages.

Run: python3 tests/test_no_page_sells_a_casino_in_any_language.py

Every game became a skill duel on 2026-12 (#249: no NADO decided by luck, no house), and the front page went on offering
"Run a casino — just bankroll it" in 17 languages while the wallet called quick signing "Fast casino play". Another
session noticed, no test did. INVARIANT: text about the games describes the duels that exist: one deal for everyone,
stakes held by the contract, no house.
The chance games themselves (coinflip, roulette, slots, hamster) were deleted on 2026-12-25 (#260): no contract source, page,
string table or wallet signing permission of theirs may come back; their old addresses only redirect to the duels.
Pure file reads.
"""
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RETIRED = ("coinflip", "roulette", "slots", "hamster")
# whole words: Turkish "arkasında" and Indonesian "aplikasinya" contain "kasin" and are not casinos
SELLS = r"bankroll|slot machine|house edge|you're the house|jste banka|du bist die bank|spielautomat|🎰"
CASINO = r"\bcasin[oò]|\bcassino|\bkasino|\bkasyn|казино|カジノ|카지노|赌场|कैसीनो|كازينو|kumarhane|sòng bạc"
STRICT = re.compile(SELLS + "|" + CASINO, re.I)   # the site and the wallet: not even the word
GAMES = re.compile(SELLS, re.I)                   # a game page and the app list may say "no casino"; it may not sell one
fails = []


def check(where, text, words=STRICT):
    m = words.search(text)
    if m:
        fails.append(f"{where}: …{text[max(0, m.start() - 40):m.end() + 40]!r}")


def strings(o, path=""):
    if isinstance(o, dict):
        for k, v in o.items():
            yield from strings(v, f"{path}/{k}")
    elif isinstance(o, str):
        yield path, o


n = 0
for f in sorted(glob.glob(os.path.join(ROOT, "website", "*.html"))) + [os.path.join(ROOT, "static", "interface.html")]:
    s = open(f, encoding="utf-8").read()
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S)
    s = re.sub(r"^\s*//.*$", "", s, flags=re.M)              # a code comment is not page text
    check(os.path.relpath(f, ROOT), s)
    n += 1
for f in sorted(glob.glob(os.path.join(ROOT, "static", "i18n", "*.json")) + glob.glob(os.path.join(ROOT, "static", "i18n_games", "*.json"))):
    for path, v in strings(json.load(open(f, encoding="utf-8"))):
        check(os.path.basename(f) + path, v, GAMES if "i18n_games" in f or f.endswith("site.json") else STRICT)
    n += 1
allow = re.search(r"const EXEC_SIGN_ALLOW = \[.*?\]", open(os.path.join(ROOT, "static", "interface.js"), encoding="utf-8").read(), re.S).group(0)
if "https://trailpaws.nadochain.com" not in allow:
    fails.append("the wallet's EXEC_SIGN_ALLOW was not read: a live duel is missing from it")
for g in RETIRED:
    left = [p for p in (f"execnode/games/{g}.py", f"static/{g}.html", f"static/{g}.js", f"static/i18n_games/{g}.json")
            if os.path.exists(os.path.join(ROOT, p))]
    if left:
        fails.append(f"{g}: a retired chance game is back in the tree: {left}")
    # INVARIANT: an address the wallet signs game moves for hosts a live game
    if f"https://{g}.nadochain.com" in allow:
        fails.append(f"{g}: the wallet still signs for the retired page")
if n < 20:
    fails.append(f"only {n} files read: the scan is looking in the wrong place")
print("\n".join("FAIL " + x for x in fails[:20]) if fails else f"ALL PASS ({n} files)")
sys.exit(1 if fails else 0)
