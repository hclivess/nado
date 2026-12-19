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
    for f in sorted(glob.glob(os.path.join(ROOT, "tests", "*.mjs"))):
        src = open(f, encoding="utf-8").read()
        if "_dapp_walk.mjs" not in src:
            continue
        pages = re.findall(r'startWalk\(\s*\{[^}]*\bpage:\s*"([a-z0-9\-]+)"', src)
        covered = set()
        for args in re.findall(r'\.covers\(([^)]*)\)', src):
            covered |= set(re.findall(r'"([A-Za-z_][A-Za-z0-9_]*)"', args))
        for p in pages:
            out.setdefault(p, set()).update(covered)
            files.setdefault(p, []).append(os.path.basename(f))
    return out, files


# page -> actions no walk clicks yet. ONLY SHRINKS (see the docstring).
GAPS = {
    "autogame": {"advance", "anchor", "begin", "march", "plan", "post", "retire"},
    "battleship": {"anchor", "answer", "cancel", "claim", "fire", "forfeit", "join", "open", "post", "resign", "timeout"},
    "bet": {"back", "bclaim", "bet", "book", "bsweep", "claim", "create_market", "quote", "resolve", "void"},
    "chess": {"abort", "agree", "cancel", "join", "move", "open", "resign"},
    # reclaim voids only a game opened by the pre-commit-reveal code (open now refuses a zero commitment): no game
    # that reclaim accepts can be created any more, so no click can reach it.
    "coinflip": {"reclaim"},
    "connect4": {"abort", "anchor", "cancel", "join", "move", "open", "post", "resign"},
    "dex": {"arm", "bind", "boost", "buy", "cancel", "claim", "exit", "expire", "fill", "fill_intra", "fill_part", "fundn", "fundt", "join", "launch", "obuy", "open", "osell", "post", "post_intra", "prelaunch", "refund", "release", "sell", "settle"},
    # fund / close: farkle.js imports bankedgame.js as a READER only; the farkle contract has neither method.
    # hold / settle: farkle's _view does not expose grn (a seat's roll count), which the contract seeds the dice
    # with (execnode/games/farkle.py), so the page shows dice the contract never rolled and an honest keep is refused;
    # settle needs a seat banked to the target, so it falls with hold. Contract/view fix owed, then walk them.
    "farkle": {"close", "fund", "hold", "settle"},
    "hamster": {"anchor", "back", "bclaim", "bet", "book", "bsweep", "claim", "open", "post", "quote", "settle"},
    "hexholm": {"abort", "agree", "anchor", "cancel", "join", "leave", "move", "open", "post", "resign", "reveal"},
    "land": {"allow", "anchor", "list", "reprice", "unlist"},
    "lend": {"cancel", "claim", "default", "offer", "repay", "take"},
    "nft": {"accept", "auction", "bid", "buy", "create_collection", "dbuy", "dutch", "list", "offer", "register", "set_profile"},
    "pets": {"accept", "accept_offer", "buy", "cancel_battle", "cancel_offer", "challenge", "collect", "combine", "equip", "feed", "fuse", "list", "name", "offer", "provision", "rebirth", "refund_battle", "release", "reroll", "resolve_battle", "reveal_battle", "scrap", "staff", "train", "train_resolve", "transfer", "unequip", "unlist", "upgrade"},
    # fund / close: poker.js imports bankedgame.js as a READER only; the holdem contract has neither method.
    "poker": {"close", "fund"},
    "pool": {"abort", "agree", "cancel", "join", "move", "open", "resign"},
    "reversi": {"abort", "anchor", "cancel", "join", "move", "open", "post", "resign"},
    "scrapline": {"abort", "agree", "anchor", "cancel", "join", "move", "open", "post", "resign"},
    "sovereign": {"act"},
    "stormhold": {"abort", "agree", "cancel", "join", "move", "open", "resign", "reveal"},
    "tictactoe": {"abort", "anchor", "cancel", "join", "move", "open", "post", "resign"},
}
MAX_GAPS = 189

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
