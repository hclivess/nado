"""ONE MCP SERVER FOR THE WHOLE OF NADO — remote, read-only, at POST /mcp on every node (#229 "Extend API, MCP to the
entire ecosystem"; the operator chose "one MCP for everything", 2026-12-13).

An AI agent adds ONE url (https://get.nadochain.com/mcp) and can read the whole ecosystem: the chain and its blocks,
accounts and aliases, staking and collecting, the treasury, supply and network stats, the execution layer's contracts,
assets and games, the DEX (its own dex_* tools, unchanged, are listed and answered here too), invite & earn — and it can
help anyone PROPOSE AN IMPROVEMENT to NADO (#229 follow-up, operator: "the mcp should make it easy to submit
improvement proposals for the entirety of nado").

HOW IT IS BUILT, AND WHY:
  * every tool is a read of a PUBLIC endpoint the node already serves, made over loopback with the caller's IP in
    X-Forwarded-For — the answer is byte-for-byte what the public API returns, the endpoint's own per-IP limit applies to
    each caller (never one shared 127.0.0.1 bucket), and a forwarded request is never "local" (nado._is_local_request);
  * nothing that writes, nothing private: no messaging pool, no peer IPs, no admin or update routes, no node-attestation
    plumbing; reads that can be unbounded are given a bound here (a required address, a row cap, a size cap);
  * PROPOSALS never post anything: nado_propose returns a link that opens a pre-filled GitHub issue (label "proposal")
    for a PERSON to submit — no token on the server, nothing an agent can spam; nado_proposals lists the open ones;
  * pure apart from the injected `get` (loopback JSON) and `ext` (the one outside read: GitHub's public issue list), so
    the whole catalogue is tested without a network.
JSON-RPC 2.0 over Streamable HTTP with JSON responses, no session (MCP 2025-06-18), the same shape as the DEX's endpoint
(execnode/otc_api.py mcp_handle). doc/mcp.md is the reference; static/api.html is the page every app links to.
"""
import json
import re
import time
import urllib.parse

from ops import mcp_content as _content

MCP_PROTOCOL = "2025-06-18"
REPO = "hclivess/nado"
MAX_TEXT = 60_000                    # a tool's answer is cut to this many characters (a contract's storage can be big)
ADDR = {"type": "string", "description": "a NADO address (or an alias where it says so)"}


def _schema(props=None, req=()):
    return {"type": "object", "properties": props or {}, "required": list(req), "additionalProperties": False}


def _int(v, lo, hi, default):
    try:
        v = int(v)
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, v))


def _need(args, *keys):
    for k in keys:
        if not str(args.get(k) or "").strip():
            raise ValueError(f"'{k}' is required")


# ---- the catalogue -------------------------------------------------------------------------------------------------
# (name, description, schema, run(args, ctx) -> json-able)
def _games(ctx):
    return ctx["games"]()


TOOLS = [
    # chain
    ("nado_status", "The node's view of the chain now: tip height and hash, finalized height, chain id, version, peers.",
     _schema(), lambda a, c: c["get"]("/status")),
    ("nado_latest_block", "The newest block (header and transactions).", _schema(), lambda a, c: c["get"]("/get_latest_block")),
    ("nado_block", "One block, by height (number) or by hash.",
     _schema({"number": {"type": "integer"}, "hash": {"type": "string"}}),
     lambda a, c: c["get"]("/get_block", {"number": a.get("number")} if a.get("number") is not None else {"hash": a.get("hash", "")})),
    ("nado_transaction", "One transaction by its txid.", _schema({"txid": {"type": "string"}}, ["txid"]),
     lambda a, c: (_need(a, "txid"), c["get"]("/get_transaction", {"txid": a["txid"]}))[1]),
    ("nado_supply", "NADO's supply now: produced, fees burned, treasury, total and circulating (readable NADO).",
     _schema(), lambda a, c: c["get"]("/get_supply", {"readable": "true"})),
    ("nado_fee", "The recommended transaction fee now (raw units; 1 NADO = 10^10).", _schema(),
     lambda a, c: c["get"]("/get_recommended_fee")),
    ("nado_protocol", "The protocol's public constants (block time, epoch, lease lengths, fees, gates...).", _schema(),
     lambda a, c: c["get"]("/protocol.json")),
    # accounts and names
    ("nado_account", "An account: balance, bonded stake, registration, fidelity, device binding, messaging key.",
     _schema({"address": ADDR}, ["address"]), lambda a, c: (_need(a, "address"), c["get"]("/get_account", {"address": a["address"], "readable": "true"}))[1]),
    ("nado_account_transactions", "An address's transactions, newest first (at most `limit`, default 50; from the last `blocks` blocks, default 20,000).",
     _schema({"address": ADDR, "limit": {"type": "integer"}, "blocks": {"type": "integer"}}, ["address"]), lambda a, c: _acct_txs(a, c)),
    ("nado_resolve_alias", "Who owns an alias (and its sale price if it is listed).", _schema({"name": {"type": "string"}}, ["name"]),
     lambda a, c: (_need(a, "name"), c["get"]("/resolve_alias", {"name": a["name"].lstrip("@")}))[1]),
    ("nado_aliases_of", "The aliases an address owns.", _schema({"address": ADDR}, ["address"]),
     lambda a, c: (_need(a, "address"), c["get"]("/get_aliases_of", {"address": a["address"]}))[1]),
    ("nado_alias_market", "Aliases for sale, with their prices.", _schema(), lambda a, c: c["get"]("/alias_listings")),
    ("nado_search", "Search aliases and addresses by prefix — the explorer's suggestions.", _schema({"q": {"type": "string"}}, ["q"]),
     lambda a, c: (_need(a, "q"), c["get"]("/suggest", {"q": a["q"]}))[1]),
    ("nado_rich_list", "The richest accounts (top n, at most 100).", _schema({"n": {"type": "integer"}}),
     lambda a, c: c["get"]("/get_rich_list", {"n": _int(a.get("n"), 1, 100, 25)})),
    ("nado_wealth", "How NADO is spread across wallets: count, buckets by holdings, concentration.", _schema(),
     lambda a, c: c["get"]("/wealth_stats")),
    # collecting, staking, identities
    ("nado_mining_status", "An address's collecting status: lane, presence, odds, expected time between wins.",
     _schema({"address": ADDR}, ["address"]), lambda a, c: (_need(a, "address"), c["get"]("/mining_status", {"address": a["address"]}))[1]),
    ("nado_mining_history", "What an address earned per day (open lane, savings, dividend), up to `days`.",
     _schema({"address": ADDR, "days": {"type": "integer"}}, ["address"]),
     lambda a, c: (_need(a, "address"), c["get"]("/mining_history", {"address": a["address"], "days": _int(a.get("days"), 1, 90, 7)}))[1]),
    ("nado_unbond", "An address's pending savings withdrawal, if any.", _schema({"address": ADDR}, ["address"]),
     lambda a, c: (_need(a, "address"), c["get"]("/get_unbond", {"address": a["address"]}))[1]),
    ("nado_devices", "What collectors run on: device bindings by class (live and all-time).", _schema(),
     lambda a, c: c["get"]("/device_stats")),
    ("nado_duty_committee", "The duty committee of an epoch (who attests, commits and reveals).", _schema({"epoch": {"type": "integer"}}),
     lambda a, c: c["get"]("/duty_committee", {"epoch": a.get("epoch")} if a.get("epoch") is not None else {})),
    # treasury and governance
    ("nado_treasury", "The treasury: balance, open spend proposals and their votes.", _schema(),
     lambda a, c: c["get"]("/treasury_status")),
    ("nado_treasury_history", "Treasury payouts that were executed (newest first, at most 100).", _schema({"limit": {"type": "integer"}}),
     lambda a, c: c["get"]("/treasury_history", {"limit": _int(a.get("limit"), 1, 100, 25)})),
    # network stats
    ("nado_daily_stats", "Per-day network telemetry over the last `days` (up to 400): transactions by type, fees, collectors, peers, consensus health, supply, wallets, identities.",
     _schema({"days": {"type": "integer"}}), lambda a, c: c["get"]("/daily_stats", {"days": _int(a.get("days"), 1, 400, 30)})),
    ("nado_invariants", "The chain's conservation checks (supply, escrows) as the node last measured them.", _schema(),
     lambda a, c: c["get"]("/invariants")),
    # invites and referrals
    ("nado_invite", "One funded invite (sticker) by id.", _schema({"id": {"type": "string"}}, ["id"]),
     lambda a, c: (_need(a, "id"), c["get"]("/invite", {"id": a["id"]}))[1]),
    ("nado_invites_of", "The invites an address made.", _schema({"address": ADDR}, ["address"]),
     lambda a, c: (_need(a, "address"), c["get"]("/invites", {"address": a["address"]}))[1]),
    ("nado_referrals", "An address's referral tree: who it brought in and its share.", _schema({"address": ADDR}, ["address"]),
     lambda a, c: (_need(a, "address"), c["get"]("/referrals", {"address": a["address"]}))[1]),
    ("nado_invite_earn", "Invite & earn: the faucet's rewards and this week's (or all-time) leaderboard.",
     _schema({"all_time": {"type": "boolean"}}),
     lambda a, c: {"info": c["get"]("/posts/info", base="posts"),
                   "leaderboard": c["get"]("/posts/leaderboard", {"week": "all"} if a.get("all_time") else {}, base="posts")}),
    # the execution layer: contracts, assets, games
    ("nado_exec_status", "The execution layer now: its cursor (the L1 height it has applied) and contract count.", _schema(),
     lambda a, c: c["get"]("/exec/root", base="exec")),
    ("nado_apps", "NADO's apps and games: name, what it is, its page and its contract id (use the cid with nado_contract / nado_contract_view).",
     _schema(), lambda a, c: _games(c)),
    ("nado_contracts", "Contracts on the execution layer (at most 100), optionally by deployer.",
     _schema({"deployer": ADDR, "limit": {"type": "integer"}}),
     lambda a, c: c["get"]("/exec/contracts", dict({"limit": _int(a.get("limit"), 1, 100, 50)}, **({"deployer": a["deployer"]} if a.get("deployer") else {})), base="exec")),
    ("nado_contract", "A contract's code summary and decoded storage (cut to 60,000 characters). Game state lives here.",
     _schema({"cid": {"type": "string"}}, ["cid"]), lambda a, c: (_need(a, "cid"), c["get"]("/exec/contract", {"cid": a["cid"], "provisional": 1}, base="exec"))[1]),
    ("nado_contract_view", "Call a contract's read-only view method (e.g. bet's claimable_of with an address).",
     _schema({"cid": {"type": "string"}, "method": {"type": "string"}, "args": {"type": "array", "items": {}}}, ["cid", "method"]),
     lambda a, c: (_need(a, "cid", "method"), c["get"]("/exec/view", {"cid": a["cid"], "method": a["method"], "args": json.dumps(a.get("args") or []), "provisional": 1}, base="exec"))[1]),
    ("nado_assets", "Tokens on NADO — the ones an address issued or holds.",
     _schema({"issuer": ADDR, "holder": ADDR}), lambda a, c: _assets(a, c)),
    ("nado_asset", "One token: name, symbol, supply, mintable — and one holder's balance if `holder` is given (else the 50 largest holders).",
     _schema({"id": {"type": "string"}, "holder": ADDR}, ["id"]), lambda a, c: _asset(a, c)),
    ("nado_asset_history", "A token's transfers, newest first (at most 200).", _schema({"id": {"type": "string"}, "limit": {"type": "integer"}}, ["id"]),
     lambda a, c: (_need(a, "id"), c["get"]("/exec/asset_history", {"id": a["id"], "limit": _int(a.get("limit"), 1, 200, 50)}, base="exec"))[1]),
    ("nado_dividend", "An address's presence dividend: accrued and pending claims.", _schema({"address": ADDR}, ["address"]),
     lambda a, c: (_need(a, "address"), c["get"]("/exec/dividend", {"address": a["address"]}, base="exec"))[1]),
    ("nado_withdrawals", "An address's withdrawals from the execution layer to the main chain.", _schema({"address": ADDR}, ["address"]),
     lambda a, c: (_need(a, "address"), c["get"]("/exec/withdrawals", {"address": a["address"]}, base="exec"))[1]),
    # what NADO costs
    ("nado_price", "What 1 NADO costs: in each cross-chain market's coin (NADO is traded against real BTC, ETH and SOL) and in US dollars (that coin's exchange price; a label, not a NADO market).",
     _schema(), lambda a, c: _price(c)),
    # what NADO says about itself: the website, every app's page, the docs (ops/mcp_content.py)
    ("nado_pages", "Every page of the domain an agent can read: the nadochain.com site, each app's page, and the docs (how NADO works, its design, its rules). Filter by kind: site, app, doc.",
     _schema({"kind": {"type": "string", "enum": ["all", "site", "app", "doc"]}}), lambda a, c: _content.pages(c["content"](), a.get("kind"))),
    ("nado_read", "Read one page or doc as text, by its id from nado_pages (or its url). A long one comes in parts: pass next_offset as offset.",
     _schema({"page": {"type": "string"}, "offset": {"type": "integer"}}, ["page"]),
     lambda a, c: (_need(a, "page"), _content.read(c["content"](), a["page"], a.get("offset")))[1]),
    ("nado_search_content", "Search the text of the whole domain — site, app pages and docs — for pages containing every word of the query, best first, with snippets.",
     _schema({"query": {"type": "string"}, "kind": {"type": "string", "enum": ["all", "site", "app", "doc"]}, "limit": {"type": "integer"}}, ["query"]),
     lambda a, c: (_need(a, "query"), _content.search(c["content"](), a["query"], a.get("kind"), _int(a.get("limit"), 1, 50, 20)))[1]),
    # improvement proposals
    ("nado_proposals", "Improvement proposals for NADO (GitHub issues labelled 'proposal'): open by default, or all.",
     _schema({"state": {"type": "string", "enum": ["open", "closed", "all"]}}), lambda a, c: _proposals(a, c)),
    ("nado_proposal_template", "How to write a good improvement proposal for NADO, and the sections it needs.", _schema(),
     lambda a, c: PROPOSAL_GUIDE),
    ("nado_propose", "Draft an improvement proposal for any part of NADO and get a link that opens it, filled in, as a GitHub issue for a person to review and submit. Nothing is posted by this tool.",
     _schema({"title": {"type": "string"}, "area": {"type": "string"}, "summary": {"type": "string"}, "motivation": {"type": "string"},
              "proposal": {"type": "string"}, "alternatives": {"type": "string"}}, ["title", "summary", "proposal"]),
     lambda a, c: propose_link(a)),
]

PROPOSAL_GUIDE = {
    "where": f"https://github.com/{REPO}/issues?q=label%3Aproposal",
    "areas": ["wallet", "chain / consensus", "execution layer & contracts", "DEX & launchpad", "games", "Land", "messaging",
              "API / MCP", "website & docs", "economics & governance", "other"],
    "sections": {
        "summary": "One or two sentences: what changes, for whom.",
        "motivation": "The problem as a user meets it today — what they try, what happens, why it matters. Real cases beat theory.",
        "proposal": "What NADO should do instead, concretely enough to build: the behaviour, the screens or the API, the rules.",
        "alternatives": "Other ways considered, and why this one.",
    },
    "good_to_know": [
        "A change to what blocks or transactions are valid (consensus) takes a scheduled activation height — say if yours does.",
        "Anything that moves funds needs an exit for whoever funded it; nothing may hold coins forever.",
        "The wallet speaks 17 languages; a new user-facing string is written in all of them.",
        "Search the open proposals first (nado_proposals) and comment on one that already covers yours.",
    ],
}


def propose_link(a):
    """A link that opens a GitHub issue pre-filled with the proposal (label 'proposal'), for a person to submit."""
    _need(a, "title", "summary", "proposal")
    title = re.sub(r"\s+", " ", str(a["title"])).strip()[:120]
    area = str(a.get("area") or "").strip()[:60]
    parts = [f"**Area:** {area}" if area else None, "## Summary\n" + str(a["summary"]).strip(),
             ("## Motivation\n" + str(a["motivation"]).strip()) if a.get("motivation") else None,
             "## Proposal\n" + str(a["proposal"]).strip(),
             ("## Alternatives\n" + str(a["alternatives"]).strip()) if a.get("alternatives") else None,
             "_Drafted with the NADO MCP (nado_propose)._"]
    body = "\n\n".join(p for p in parts if p)
    # template=proposal.md: the repo's issue template applies the "proposal" label for ANYONE (a `labels=` in the link is
    # dropped for people who are not maintainers); the "[Proposal]" title prefix finds it even if a label is lost
    q = {"template": "proposal.md", "title": ("[Proposal] " + title) if not title.lower().startswith("[proposal]") else title,
         "labels": "proposal", "body": body}
    url = f"https://github.com/{REPO}/issues/new?" + urllib.parse.urlencode(q, quote_via=urllib.parse.quote)
    trimmed = False
    while len(url) > 7500 and len(q["body"]) > 200:                  # GitHub refuses very long new-issue URLs
        q["body"] = q["body"][: int(len(q["body"]) * 0.85)].rstrip() + "\n\n…(continued — paste the rest)"
        trimmed = True
        url = f"https://github.com/{REPO}/issues/new?" + urllib.parse.urlencode(q, quote_via=urllib.parse.quote)
    return {"submit_url": url, "title": q["title"], "body": body, "trimmed": trimmed,
            "next": "Open submit_url, read it over, and press Submit — nothing is posted until a person does. "
                    "No GitHub account? Post the same text on the forum: https://forum.nadochain.com"}


def _acct_txs(a, c):
    _need(a, "address")
    tip = int((c["get"]("/status") or {}).get("latest_block_height") or 0)
    blocks = _int(a.get("blocks"), 1, 200_000, 20_000)
    out = c["get"]("/get_transactions_of_account", {"address": a["address"], "min_block": max(0, tip - blocks)})
    txs = out.get("transactions") if isinstance(out, dict) else out
    if isinstance(txs, list):
        lim = _int(a.get("limit"), 1, 200, 50)
        txs = sorted(txs, key=lambda t: -int((t or {}).get("block_number") or (t or {}).get("timestamp") or 0))[:lim]
        return {"address": a["address"], "from_block": max(0, tip - blocks), "count": len(txs), "transactions": txs}
    return out


def _assets(a, c):
    if not a.get("issuer") and not a.get("holder"):
        raise ValueError("give 'issuer' or 'holder' (the full list is unbounded)")
    q = {k: a[k] for k in ("issuer", "holder") if a.get(k)}
    q["provisional"] = 1
    return c["get"]("/exec/assets", q, base="exec")


def _asset(a, c):
    _need(a, "id")
    q = {"id": a["id"], "provisional": 1}
    if a.get("holder"):
        q["holder"] = a["holder"]
    out = c["get"]("/exec/asset", q, base="exec")
    if isinstance(out, dict) and not a.get("holder") and isinstance(out.get("holders"), dict):
        hs = sorted(out["holders"].items(), key=lambda kv: -int(kv[1] or 0))
        out = dict(out, holders=dict(hs[:50]), holders_total=len(hs))
    return out


def _price(c):
    """From the node's price sampler (static/market/prices.json): each cross-chain market's latest quote (NADO per coin,
    as the DEX quotes it) turned NADO-first, and the coins' dollar prices (doc ref) — the same figures the DEX's card shows."""
    doc = c["get"]("/static/market/prices.json", base="node") or {}
    ref = (doc.get("ref") or {}).get("usd") or {}
    out = []
    for key, arr in sorted((doc.get("pools") or {}).items()):
        if not key.startswith("x:") or not arr:
            continue
        net = key[2:]
        if re.search(r"test|sepolia|signet|devnet|holesky", net, re.I):
            continue
        coin = net.split("-")[0].split("|")[0].upper()
        ts, npc = arr[-1][0], float(arr[-1][1])
        if npc <= 0:
            continue
        # the sampler keeps a market's LAST quote after its book empties: say how old it is, and do not price a stale one
        age = max(0, int(time.time()) - int(ts))
        row = {"market": key, "coin": coin, "nado_in_coin": 1 / npc, "nado_per_coin": npc, "quoted_at": ts, "age_seconds": age,
               "stale": age > 3600}
        if ref.get(coin) and not row["stale"]:
            row["nado_usd"] = float(ref[coin]) / npc
        out.append(row)
    return {"markets": out, "usd_reference": doc.get("ref"),
            "note": "The quote is the cross-chain book's (the mid when both sides are quoted, else the one side). The dollar "
                    "figure is the coin's price on public exchanges times NADO's price in that coin — a label, not a NADO market."}


_prop_cache = {"at": 0, "key": "", "data": None}


def _proposals(a, c):
    state = a.get("state") if a.get("state") in ("open", "closed", "all") else "open"
    if _prop_cache["data"] is not None and _prop_cache["key"] == state and time.time() - _prop_cache["at"] < 600:
        return _prop_cache["data"]
    # by label AND by the "[Proposal]" title prefix (a label can be lost on a link; the prefix travels with the title)
    rows = list(c["ext"](f"https://api.github.com/repos/{REPO}/issues?labels=proposal&state={state}&per_page=50") or [])
    try:
        st = "" if state == "all" else f"+state:{state}"
        found = c["ext"](f"https://api.github.com/search/issues?q=repo:{REPO}+is:issue+in:title+%22%5BProposal%5D%22{st}&per_page=50")
        rows += (found or {}).get("items", []) if isinstance(found, dict) else []
    except Exception:
        pass
    seen, uniq = set(), []
    for r in rows:
        if isinstance(r, dict) and "pull_request" not in r and r.get("number") not in seen:
            seen.add(r.get("number")); uniq.append(r)
    uniq.sort(key=lambda r: str(r.get("updated_at") or ""), reverse=True)
    out = {"proposals": [{"number": r.get("number"), "title": r.get("title"), "state": r.get("state"), "url": r.get("html_url"),
                          "comments": r.get("comments"), "created": r.get("created_at"), "updated": r.get("updated_at")}
                         for r in uniq],
           "browse": f"https://github.com/{REPO}/issues?q=label%3Aproposal", "write_one": "nado_proposal_template, then nado_propose"}
    _prop_cache.update(at=time.time(), key=state, data=out)
    return out


# ---- the apps and games, with the contract ids their own pages use ----------------------------------------------------
# name, page, what it is. The contract id is READ from the page's script (`const CID = "…"`, the constant the page itself
# uses and the redeploy rewires) — never pasted here, so the MCP and the page cannot point at different contracts.
APPS = [
    ("Wallet", "https://get.nadochain.com", "", "collect NADO, send, save, messages and rooms, aliases, tokens"),
    ("DEX", "https://dex.nadochain.com", "dex", "swap NADO for tokens or real BTC/ETH/SOL, pools, limit orders, launchpad"),
    ("NFT", "https://nft.nadochain.com", "nft", "mint, collect and trade NFTs with royalties"),
    ("Lend", "https://lend.nadochain.com", "lend", "lend for interest or borrow against collateral"),
    ("Bet", "https://bet.nadochain.com", "bet", "bet on events: a pool or fixed odds from a player bank"),
    ("Land", "https://land.nadochain.com", "land", "a shared planet: own plots, gather, craft, build"),
    ("Pets", "https://pets.nadochain.com", "pets", "on-chain pets: hatch, feed, train, battle"),
    ("Hamster Racing", "https://hamster.nadochain.com", "hamster", "bet on hamster races decided by future blocks"),
    ("Coin Flip", "https://coinflip.nadochain.com", "coinflip", "two players, one pot"),
    ("Dice", "https://dice.nadochain.com", "dice", "adjustable-odds dice, player-banked"),
    ("Roulette", "https://roulette.nadochain.com", "roulette", "European roulette that spins itself"),
    ("Slots", "https://slots.nadochain.com", "slots", "player-owned slot machines"),
    ("Blackjack", "https://blackjack.nadochain.com", "blackjack", "blackjack with an algorithmic dealer"),
    ("Mines", "https://mines.nadochain.com", "mines", "reveal safe tiles, cash out before a mine"),
    ("Texas Hold'em", "https://poker.nadochain.com", "poker", "multiplayer poker with no house"),
    ("Farkle", "https://farkle.nadochain.com", "farkle", "push-your-luck dice"),
    ("Chess", "https://chess.nadochain.com", "chess", "chess for stakes"),
    ("Pool", "https://pool.nadochain.com", "pool", "8-ball, one against one"),
    ("Battleship", "https://battleship.nadochain.com", "battleship", "hidden fleets, provable hits"),
    ("Connect Four", "https://connect4.nadochain.com", "connect4", "drop four in a row"),
    ("Reversi", "https://reversi.nadochain.com", "reversi", "flip the board"),
    ("Tic-Tac-Toe", "https://tictactoe.nadochain.com", "tictactoe", "three in a row"),
    ("Autogame", "https://autogame.nadochain.com", "autogame", "a warrior's march, one step per block"),
    ("Scrapline", "https://scrapline.nadochain.com", "scrapline", "an auto-battler of scrap machines"),
    ("Hexholm", "https://hexholm.nadochain.com", "hexholm", "the island-settlement strategy game"),
    ("Stormhold", "https://stormhold.nadochain.com", "stormhold", "a deck-building duel"),
    ("Sovereign", "https://sovereign.nadochain.com", "sovereign", "build a nation, raid rivals"),
    ("Invite & earn", "https://posts.nadochain.com", "", "share your link; you and each newcomer get NADO"),
    ("Forum", "https://forum.nadochain.com", "", "discussion, proposals, help"),
]


def apps_from(read_js):
    """The app list with each game's contract id read from its page script; `read_js(name)` -> the script's text or None."""
    out = []
    for name, url, js, what in APPS:
        cid = None
        if js:
            src = read_js(js) or ""
            m = re.search(r'^const CID = "([0-9a-z]+)";', src, re.M)
            cid = m.group(1) if m else None
        out.append({"name": name, "url": url, "what": what, **({"cid": cid} if cid else {})})
    return {"apps": out, "api": "https://get.nadochain.com/static/api.html"}


# ---- the DEX's own tools, answered here too --------------------------------------------------------------------------
def dex_tools(ctx):
    try:
        r = ctx["post"]("/exec/otc/mcp", {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}, base="exec")
        return [t for t in (r or {}).get("result", {}).get("tools", []) if str(t.get("name", "")).startswith("dex_")]
    except Exception:
        return []


def tools_list(ctx):
    own = [{"name": n, "description": d, "inputSchema": s} for n, d, s, _ in TOOLS]
    return own + dex_tools(ctx)


def call_tool(name, args, ctx):
    for n, _d, _s, run in TOOLS:
        if n == name:
            out = run(args or {}, ctx)
            text = json.dumps(out, indent=1, ensure_ascii=False)
            if len(text) > MAX_TEXT:
                text = text[:MAX_TEXT] + "\n…(cut at 60,000 characters — narrow the question)"
            return {"content": [{"type": "text", "text": text}]}
    if str(name).startswith("dex_"):
        r = ctx["post"]("/exec/otc/mcp", {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": args or {}}}, base="exec")
        if isinstance(r, dict) and "result" in r:
            return r["result"]
        raise KeyError(name)
    raise KeyError(name)


INSTRUCTIONS = ("NADO is a post-quantum blockchain with an execution layer (contracts, tokens, games), a DEX that trades NADO "
                "against real BTC, ETH and SOL, and a wallet where people collect NADO by proving a real device. These tools "
                "READ everything public — the chain, and every page and doc of the domain (nado_pages, nado_read, nado_search_content); "
                "nothing here signs or moves funds. Amounts named raw are in units of 10^-10 NADO. "
                "To change NADO itself, draft an improvement proposal with nado_proposal_template and nado_propose.")


def handle(msg, ctx):
    """One JSON-RPC message -> a response dict, or None for a notification."""
    if not isinstance(msg, dict):
        return {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "invalid request"}}
    mid, method = msg.get("id"), msg.get("method")
    if mid is None:
        return None
    ok = lambda res: {"jsonrpc": "2.0", "id": mid, "result": res}
    if method == "initialize":
        return ok({"protocolVersion": MCP_PROTOCOL, "capabilities": {"tools": {}},
                   "serverInfo": {"name": "nado", "version": "1"}, "instructions": INSTRUCTIONS})
    if method == "ping":
        return ok({})
    if method == "tools/list":
        return ok({"tools": tools_list(ctx)})
    if method == "tools/call":
        p = msg.get("params") or {}
        try:
            return ok(call_tool(p.get("name"), p.get("arguments") or {}, ctx))
        except KeyError:
            return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32602, "message": f"unknown tool: {p.get('name')}"}}
        except (ValueError, TypeError) as e:
            return ok({"content": [{"type": "text", "text": str(e)}], "isError": True})
        except Exception as e:                                    # a read that failed (a service down, a 4xx/5xx)
            return ok({"content": [{"type": "text", "text": f"not available right now: {type(e).__name__}: {e}"}], "isError": True})
    return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"method not found: {method}"}}
