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
  * PROPOSALS never post anything: nado_propose returns a link that opens the forum's Proposals board with a new thread
    filled in, for a PERSON to sign in with their wallet and post — the forum takes posts only from a registered address,
    so nothing an agent can spam, and no key of anyone's is ever asked for; nado_proposals lists that board;
  * pure apart from the injected `get` (loopback JSON) and `ext` (the one outside read: the forum's public thread list), so
    the whole catalogue is tested without a network.
JSON-RPC 2.0 over Streamable HTTP with JSON responses, no session (MCP 2025-06-18), the same shape as the DEX's endpoint
(execnode/otc_api.py mcp_handle). doc/mcp.md is the reference; static/api.html is the page every app links to.
"""
import json
import re
import subprocess  # nosec B404 # nado_history: a fixed git log of this checkout
import time
import urllib.parse

from ops import mcp_content as _content
from forum import proposal_rules as _rules   # the structure the forum's Proposals board requires; checked here first

MCP_PROTOCOL = "2025-06-18"
FORUM = "https://forum.nadochain.com"
PROPOSALS_URL = FORUM + "/#/b/proposals"   # forum/server.py PROPOSALS_BOARD
FORUM_BODY_MAX = 20000                     # forum/server.py BODY_MAX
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
    ("nado_contract_view", "Call a contract's read-only view method (e.g. bet's pick_of with a market and an address).",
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
    # where NADO came from: the project's own git history (who started it, when, what changed when)
    ("nado_history", "NADO's project history from its git repository: when and by whom it was started, how many changes it has, the newest changes, and — with `query` — the changes whose message mentions it (oldest and newest first). This chain's own block 0 is the current network's start, not the project's: NADO has been relaunched since 2022.",
     _schema({"query": {"type": "string"}, "limit": {"type": "integer"}}), lambda a, c: _history(a, c)),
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
    ("nado_proposals", "Improvement proposals for NADO: the threads of the forum's Proposals board, most recently active first.",
     _schema(), lambda a, c: _proposals(a, c)),
    ("nado_proposal_template", "How to write a good improvement proposal for NADO, and the sections it needs.", _schema(),
     lambda a, c: PROPOSAL_GUIDE),
    ("nado_propose", "Draft an improvement proposal for any part of NADO and get a link that opens it, filled in, as a new thread on the NADO forum's Proposals board, for a person to read over, sign in with their NADO wallet and post. Nothing is posted by this tool.",
     _schema({"title": {"type": "string", "description": f"what changes, {_rules.TITLE_MIN}-{_rules.TITLE_MAX} characters"},
              "area": {"type": "string", "enum": list(_rules.AREAS)},
              "reward": {"type": ["string", "number"], "description": "The reward in NADO the person posting asks from the treasury if this is built, e.g. 500; 0 asks nothing. Paid only if the bonded stakers vote that spend to them."},
              **{n.lower(): {"type": "string", "description": h + (f" At least {m} characters." if m else "")} for n, m, h in _rules.SECTIONS}},
             ["title", "area", "reward"] + [n.lower() for n, m, _ in _rules.SECTIONS if m]),
     lambda a, c: propose_link(a)),
]

def _git(c, *args):
    # fixed arguments only; a query is a --fixed-strings grep, never a pattern or a revision (no option can be injected:
    # it is passed after "=" in one argv element)
    # safe.directory: the node's checkout may be owned by another account than the one reading it (a root-run test)
    r = subprocess.run(["git", "-c", f"safe.directory={c['root']}", "-C", c["root"], "log", "--format=%h\t%ad\t%an\t%s", "--date=short", *args],
                       capture_output=True, text=True, timeout=15)
    return [dict(zip(("commit", "date", "author", "subject"), ln.split("\t", 3))) for ln in r.stdout.splitlines() if ln]


def _history(a, c):
    n = _int(a.get("limit"), 1, 50, 15)
    every = _git(c)
    out = {"repository": "https://github.com/hclivess/nado", "started": every[::-1][:2], "changes": len(every),
           "newest": _git(c, f"-{n}")}
    q = str(a.get("query") or "").strip()[:100]
    if q:
        hits = _git(c, "-i", "--fixed-strings", f"--grep={q}")
        out["matching"] = {"query": q, "count": len(hits), "oldest": hits[::-1][:n], "newest": hits[:n]}
    return out


PROPOSAL_GUIDE = {
    "where": PROPOSALS_URL,
    # one definition with the forum, which refuses a proposal without it (forum/proposal_rules.py)
    "areas": list(_rules.AREAS),
    "title": f"{_rules.TITLE_MIN}-{_rules.TITLE_MAX} characters, saying what changes",
    "reward": "Required: the NADO the author asks from the treasury if this is built (0 asks nothing). The forum shows it and "
              "offers the treasury spend to the author; the bonded stakers decide whether it is paid (doc/treasury.md).",
    "sections": {n.lower(): h + (f" Required, at least {m} characters." if m else "") for n, m, h in _rules.SECTIONS},
    "good_to_know": [
        "A change to what blocks or transactions are valid (consensus) takes a scheduled activation height — say if yours does.",
        "Anything that moves funds needs an exit for whoever funded it; nothing may hold coins forever.",
        "The wallet speaks 17 languages; a new user-facing string is written in all of them.",
        "Search the proposals first (nado_proposals) and reply to one that already covers yours.",
        "Posting needs a registered NADO address — the one-time registration in the wallet.",
    ],
}


def propose_link(a):
    """A link that opens the forum's Proposals board with a new thread filled in, for a person to sign in and post."""
    title = re.sub(r"\s+", " ", str(a.get("title") or "")).strip()[:_rules.TITLE_MAX]
    area = next((x for x in _rules.AREAS if x.lower() == str(a.get("area") or "").strip().lower()), str(a.get("area") or "").strip())
    # the reward as the board reads it: a valid amount is written in its canonical form, anything else is passed through
    # as given so problems() names it ("is not an amount of NADO") rather than this tool guessing a number
    rw = a.get("reward")
    raw = _rules.reward_raw(rw) if rw is not None and not isinstance(rw, bool) else None
    reward_line = _rules.reward_text(raw) if raw is not None else (None if rw is None else str(rw))
    body = _rules.compose(area, {n: str(a.get(n.lower()) or "") for n, *_ in _rules.SECTIONS}, reward_line=reward_line)
    # the board refuses what is not a proposal; refuse it HERE, every problem at once, so the agent fixes the draft
    # before a person is handed a link that cannot post. Checked BEFORE the footer: appended after the last section, it
    # would count toward that section's length and pass a proposal of one word.
    bad = _rules.problems(title, body)
    if bad:
        raise ValueError("not yet a proposal the forum accepts — " + " ".join(bad))
    body += "\n\nDrafted with the NADO MCP (nado_propose)."   # plain: the forum renders **bold** and `code` only (app.js fmt), an _italic_ shows its underscores
    # the forum stores a post of up to BODY_MAX (forum/server.py, 20,000 characters); a longer draft is cut there and says so
    trimmed = len(body) > FORUM_BODY_MAX
    if trimmed:
        body = body[: FORUM_BODY_MAX - 40].rstrip() + "\n\n…(continued — add the rest in a reply)"
    # the draft rides in the FRAGMENT (#/b/proposals?…): no server sees it or logs it, and its length meets no URL limit;
    # the forum page keeps it in the browser through the wallet sign-in (forum/static/app.js, "a draft brought by a link")
    url = PROPOSALS_URL + "?" + urllib.parse.urlencode({"title": title, "body": body}, quote_via=urllib.parse.quote)
    return {"submit_url": url, "title": title, "body": body, "trimmed": trimmed,
            "next": "Open submit_url, read the draft over, sign in with your NADO wallet and press Post thread — nothing is "
                    "posted until a person does. Posting needs a registered NADO address (the one-time registration in the wallet)."}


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


_prop_cache = {"at": 0, "data": None}


def _proposals(a, c):
    if _prop_cache["data"] is not None and time.time() - _prop_cache["at"] < 600:
        return _prop_cache["data"]
    d = c["ext"](f"{FORUM}/api/threads?board=proposals") or {}
    rows = [t for t in (d.get("threads") or []) if isinstance(t, dict) and not t.get("deleted")]
    out = {"proposals": [{"title": t.get("title"), "url": f"{FORUM}/#/t/{t.get('id')}", "author": t.get("author"),
                          "posts": t.get("replies"), "pinned": bool(t.get("pinned")), "locked": bool(t.get("locked")),
                          "created": t.get("created_at"), "active": t.get("bumped_at")} for t in rows],
           "browse": PROPOSALS_URL, "write_one": "nado_proposal_template, then nado_propose"}
    _prop_cache.update(at=time.time(), data=out)
    return out


# ---- the apps and games, with the contract ids their own pages use ----------------------------------------------------
# name, page, what it is. The contract id is READ from the page's script (`const CID = "…"`, the constant the page itself
# uses and the redeploy rewires) — never pasted here, so the MCP and the page cannot point at different contracts.
APPS = [
    ("Wallet", "https://get.nadochain.com", "", "collect NADO, send, save, messages and rooms, aliases, tokens"),
    ("DEX", "https://dex.nadochain.com", "dex", "swap NADO for tokens or real BTC/ETH/SOL, pools, limit orders, launchpad"),
    ("NFT", "https://nft.nadochain.com", "nft", "mint, collect and trade NFTs with royalties"),
    ("Lend", "https://lend.nadochain.com", "lend", "lend for interest or borrow against collateral"),
    ("Bet", "https://bet.nadochain.com", "bet", "pick the results of real matches for points, free to play"),
    ("Land", "https://land.nadochain.com", "land", "a shared planet: own plots, gather, craft, build"),
    ("AutoCiv", "https://autociv.nadochain.com", "",
     "a free 3D real-time strategy game, solo or up to 8 online; no wallet needed, no stake, and the day's five best-rated players who signed in share a prize from the faucet"),
    ("Math Sword", "https://mathsword.nadochain.com", "",
     "a free single-player game of counting: how many enemies can you just survive; no stake, and the day's five best registered players share a prize from the faucet"),
    ("Pets", "https://pets.nadochain.com", "pets", "on-chain pets: hatch, feed, train, battle"),
    ("Trailpaws", "https://trailpaws.nadochain.com", "trailpaws", "a relay-planning duel: train six hamsters, pick who runs each leg"),
    ("Flipside", "https://flipside.nadochain.com", "flipside", "a disc-turning duel: eight turns on one open board, the bigger gold groups win"),
    ("Eightbox", "https://eightbox.nadochain.com", "eightbox", "a dice-planning duel: ten open throws, eight scoring boxes"),
    ("Wheelwright", "https://wheelwright.nadochain.com", "wheelwright", "a route-planning duel: twelve steps round an open wheel, the better route wins"),
    ("Reelwork", "https://reelwork.nadochain.com", "reelwork", "a reel-planning duel: ten pulls on five open reels, the longer lines win"),
    ("Twentyfold", "https://twentyfold.nadochain.com", "twentyfold", "a tile-planning duel: five stacks as close to twenty as they get"),
    ("Minelayer", "https://minelayer.nadochain.com", "minelayer", "a minefield duel: each player lays the field the other clears"),
    ("Crossweave", "https://crossweave.nadochain.com", "crossweave", "a tile-laying duel: every row and column of a 4x4 grid scores"),
    ("Sixfold", "https://sixfold.nadochain.com", "sixfold", "a dice-planning duel: the same twelve throws for both"),
    ("Chess", "https://chess.nadochain.com", "chess", "chess for stakes"),
    ("Pool", "https://pool.nadochain.com", "pool", "8-ball, one against one"),
    ("Battleship", "https://battleship.nadochain.com", "battleship", "hidden fleets, provable hits"),
    ("Connect Four", "https://connect4.nadochain.com", "connect4", "drop four in a row"),
    ("Reversi", "https://reversi.nadochain.com", "reversi", "flip the board"),
    ("Tic-Tac-Toe", "https://tictactoe.nadochain.com", "tictactoe", "three in a row"),
    ("Scrapline", "https://scrapline.nadochain.com", "scrapline", "an auto-battler of scrap machines"),
    ("Hexholm", "https://hexholm.nadochain.com", "hexholm", "the island-settlement strategy game"),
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
