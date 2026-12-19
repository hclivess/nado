"""Every action a dapp page can send is clicked in a browser walk against the real contract, and the actions nobody walks
yet are a list that can only get shorter.

Why (2026-12-19, a player: "raising a farm does nothing in pets"; the operator: "i told you all dapps need e2e
testing.... yet there is a hole like this"): tests/test_every_user_journey_has_an_end_to_end_walk.py asked for a walk
per PAGE, so pets counted as walked on the strength of adopt and buy-tokens while 29 of its 32 actions, building among
them, had never been clicked by any test. Measured that day: 11 of 183 dapp actions were walked. The unit of coverage is
the ACTION now.

An action is a `dapp.call("<method>"` / `dapp.callMany("<method>"` in a page's own script or in a shared module it imports
(pvpgame.js, duelgame.js, bankedgame.js, ...). A walk is a test built on tests/_dapp_walk.mjs that calls
`startWalk({ page: "<page>", ... })` and declares `w.covers("<method>", ...)`; the harness FAILS the walk unless each
declared action was sent from a click and the real contract (tests/_dapp_node.py) accepted it, so a declaration here is
checked at run time, not trusted.

What this pins:
  1. every action of every dapp page is either covered by a walk or listed in GAPS;
  2. a GAPS entry that a walk now covers must be removed (the list stays true);
  3. GAPS only shrinks: MAX_GAPS is the count today. Closing a gap = write the walk, delete the entry, lower MAX_GAPS.
Run: python3 tests/test_every_dapp_action_is_walked_in_a_browser.py
"""
import os
import tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-dapp-actions-")   # assigned, never setdefault (CLAUDE.md rule 4)
import glob                                                                 # noqa: E402
import re                                                                   # noqa: E402
import sys                                                                  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC = os.path.join(ROOT, "static")
CALL_RE = re.compile(r'\bdapp\.call(?:Many)?\(\s*"([A-Za-z_][A-Za-z0-9_]*)"')
IMPORT_RE = re.compile(r'(?:from\s+|import\s*\(\s*)["\'](?:\./|/static/)([A-Za-z0-9_\-]+\.js)')
# the SDK's own generic helpers are not a page's actions (nadodapp.js "bet" is the banked-game helper each page reaches
# through its own module, which is counted there)
NOT_A_PAGE_ACTION = {"nadodapp.js"}


def page_actions():
    """{page: {method}} for every static/<page>.html whose script (and what it imports) sends a contract call."""
    def methods_of(js, seen):
        if js in seen or js in NOT_A_PAGE_ACTION:
            return set()
        seen.add(js)
        path = os.path.join(STATIC, js)
        if not os.path.isfile(path):
            return set()
        src = open(path, encoding="utf-8").read()
        out = set(CALL_RE.findall(src))
        for dep in IMPORT_RE.findall(src):
            out |= methods_of(dep, seen)
        return out
    pages = {}
    for html in sorted(glob.glob(os.path.join(STATIC, "*.html"))):
        page = os.path.basename(html)[:-5]
        if not os.path.isfile(os.path.join(STATIC, page + ".js")):
            continue
        ms = methods_of(page + ".js", set())
        if ms:
            pages[page] = ms
    return pages


def walked_actions():
    """{page: {method}} declared by walks on the shared harness, and the walk files that declare them."""
    out, files = {}, {}
    def covers_in(src):
        got = set()
        for args in re.findall(r'\.covers\(([^)]*)\)', src):
            got |= set(re.findall(r'"([A-Za-z_][A-Za-z0-9_]*)"', args))
        return got

    for f in sorted(glob.glob(os.path.join(ROOT, "tests", "*.mjs"))):
        src = open(f, encoding="utf-8").read()
        if "_dapp_walk.mjs" in src:
            pages = re.findall(r'startWalk\(\s*\{[^}]*\bpage:\s*"([a-z0-9\-]+)"', src)
            covered = covers_in(src)
        else:
            # A walk may drive the harness through a shared journey helper (tests/_pvp_walk.mjs, tests/_duel_walk.mjs):
            # the page is the `page: "x"` the test passes, the covered actions are the helper's own .covers(...) plus
            # the `covers: [...]` extras the test hands it. Only a test_*.mjs counts — a helper names no page itself.
            helpers = [os.path.join(ROOT, "tests", h) for h in re.findall(r'from\s+"\./(_[A-Za-z0-9_]+\.mjs)"', src)]
            helpers = [h for h in helpers if os.path.basename(h) != "_dapp_walk.mjs" and os.path.exists(h)
                       and "_dapp_walk.mjs" in open(h, encoding="utf-8").read()]
            if not helpers or not os.path.basename(f).startswith("test_"):
                continue
            pages = re.findall(r'\bpage:\s*"([a-z0-9\-]+)"', src)
            covered = set()
            for h in helpers:
                covered |= covers_in(open(h, encoding="utf-8").read())
            for args in re.findall(r'\bcovers:\s*\[([^\]]*)\]', src):
                covered |= set(re.findall(r'"([A-Za-z_][A-Za-z0-9_]*)"', args))
        for p in pages:
            out.setdefault(p, set()).update(covered)
            files.setdefault(p, []).append(os.path.basename(f))
    return out, files


# page -> actions no walk clicks yet. ONLY SHRINKS (see the docstring).
GAPS = {
    "autogame": {"advance", "anchor", "begin", "march", "plan", "post", "retire"},
    "bet": {"back", "bclaim", "bet", "book", "bsweep", "claim", "create_market", "quote", "resolve", "void"},
    "blackjack": {"close", "deal", "fund", "hit", "open", "reap", "stand"},
    "coinflip": {"cancel", "reclaim", "reveal", "settle"},
    "dex": {"arm", "bind", "boost", "buy", "cancel", "claim", "exit", "expire", "fill", "fill_intra", "fill_part", "fundn", "fundt", "join", "launch", "obuy", "open", "osell", "post", "post_intra", "prelaunch", "refund", "release", "sell", "settle"},
    "dice": {"bet", "close", "fund", "open", "reclaim", "settle"},
    "farkle": {"cancel", "close", "fund", "hold", "join", "open", "reclaim", "roll", "settle"},
    "hamster": {"anchor", "back", "bclaim", "bet", "book", "bsweep", "claim", "open", "post", "quote", "settle"},
    # agree/reveal: the page offers Settle (agree) and the reveal only once its engine has a 10-point winner —
    # a whole game of hexholm, which the table walk does not play out.
    "hexholm": {"agree", "reveal"},
    "land": {"allow", "anchor", "list", "reprice", "unlist"},
    "lend": {"cancel", "claim", "default", "offer", "repay", "take"},
    "mines": {"bet", "cashout", "close", "fund", "open", "pick", "reap", "resolve"},
    "nft": {"accept", "auction", "bid", "buy", "create_collection", "dbuy", "dutch", "list", "offer", "register", "set_profile"},
    "pets": {"accept", "accept_offer", "buy", "cancel_battle", "cancel_offer", "challenge", "collect", "combine", "equip", "feed", "fuse", "list", "name", "offer", "provision", "rebirth", "refund_battle", "release", "reroll", "resolve_battle", "reveal_battle", "scrap", "staff", "train", "train_resolve", "transfer", "unequip", "unlist", "upgrade"},
    "poker": {"bet", "cancel", "close", "close_street", "fund", "leave", "open", "reclaim", "reveal", "settle", "start"},
    "roulette": {"bet", "close", "fund", "open", "reclaim", "settle"},
    "slots": {"claim", "close", "fund", "open", "settle", "spin"},
    "sovereign": {"act"},
    # reveal: sent only by a hidden-deck game whose engine reached "over" — a full deck-building game.
    "stormhold": {"reveal"},
}
MAX_GAPS = 165

fails = 0


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else "\n      " + str(detail)))
    if not ok:
        fails += 1


pages = page_actions()
walked, walk_files = walked_actions()
total = sum(len(v) for v in pages.values())
covered = sum(len(v & walked.get(p, set())) for p, v in pages.items())
print(f"dapp actions: {total} on {len(pages)} pages; walked against the real contract: {covered}")

unaccounted = {p: sorted(ms - walked.get(p, set()) - GAPS.get(p, set())) for p, ms in pages.items()}
unaccounted = {p: v for p, v in unaccounted.items() if v}
check("every action of every dapp page is walked or listed in GAPS", not unaccounted,
      "\n      ".join(f"{p}: {', '.join(v)}" for p, v in sorted(unaccounted.items())))

stale = {p: sorted(GAPS[p] & walked.get(p, set())) for p in GAPS}
stale = {p: v for p, v in stale.items() if v}
check("no GAPS entry names an action a walk already covers (delete it)", not stale, stale)

gone = {p: sorted(GAPS[p] - pages.get(p, set())) for p in GAPS}
gone = {p: v for p, v in gone.items() if v}
check("no GAPS entry names an action the page no longer has", not gone, gone)

n_gaps = sum(len(v) for v in GAPS.values())
check(f"GAPS only shrinks ({n_gaps} <= MAX_GAPS {MAX_GAPS}); lower MAX_GAPS when you close one", n_gaps <= MAX_GAPS, n_gaps)
check("MAX_GAPS is today's count, not a ceiling with room in it", n_gaps == MAX_GAPS, f"set MAX_GAPS = {n_gaps}")

claimed_pages = set(walked) - set(pages)
check("every walk names a page that has actions", not claimed_pages, sorted(claimed_pages))
extra = {p: sorted(walked[p] - pages.get(p, set())) for p in walked if p in pages}
extra = {p: v for p, v in extra.items() if v}
check("every declared action exists on its page (a typo covers nothing)", not extra, extra)

print("\nALL PASS" if not fails else f"\n{fails} FAILED")
sys.exit(1 if fails else 0)
