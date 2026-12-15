"""THE GUIDE ANSWERS QUESTIONS (#240 — the operator, 2026-12-14: "add rag to the assistant chatbot and make it a proper ai
chatbot"; 2026-12-15: "you can invoke claude cli on some cheap model"). The wallet's drawn guide (#230) could tour the
wallet and list the apps, but it could not answer a single question. Now a person types one, in their own language, and
gets an answer drawn from NADO's own words and the live chain, with links to where it came from and buttons to the place
in the wallet where they can act on it.

HOW AN ANSWER IS MADE: `claude -p` on a small, cheap model (MODEL), whose ONLY tools are this node's own MCP (/mcp,
ops/mcp_api.py) — the read-only half of NADO that agents already use. So the retrieval is the MCP's: nado_search_content
and nado_read over the site, every app page and every doc (ops/mcp_content.py), and the chain tools for live numbers
(status, an account, the price, the treasury). There is no second index to drift from the first. Measured 2026-12-15: about
13 s and about $0.005 a question, four tool calls, answering in Czech from the docs and the live height.

WHAT IT CAN NEVER DO: sign, send, or touch a key (CLAUDE.md rule 8). The CLI gets no built-in tools at all (--tools ""),
no settings or CLAUDE.md (--setting-sources "", an empty working directory), and from the MCP only READ_TOOLS — the
MCP's own invariant is that no tool writes, and nado_propose (which drafts a forum post) is refused by name besides. The
person's own address, when the wallet sends it, is public data. The question is the asker's text and reaches nothing
but the model, so a question written to steer the model steers only its own answer.

WHO PAYS, AND HOW MUCH: the operator's Claude sign-in on the node account (`claude auth login` as nado, once). Bounded
by PER_IP_HOUR / PER_IP_DAY per asker, DAILY_ANSWERS across everyone, CONCURRENT at once, and BUDGET_USD per answer,
so the guide cannot be farmed as free inference. A node with no sign-in answers `available: false` and the wallet keeps
the scripted guide; `"guide": false` in private/config.json turns it off on a node that has one.
"""
import asyncio
import json
import os
import re
import shutil
import time

MODEL = "haiku"
BUDGET_USD = "0.05"           # per answer, enforced by the CLI (--max-budget-usd)
TIMEOUT_S = 90
CONCURRENT = 3                # answers being made at once on this node
QUEUE_MAX = 9                 # waiting beyond this is refused as busy rather than queued for minutes
PER_IP_HOUR = 12
PER_IP_DAY = 40
DAILY_ANSWERS = 2000          # across every asker, per UTC day
MAX_QUESTION = 500
MAX_HISTORY = 4               # earlier turns the wallet may send back for a follow-up
MAX_TURN = 1500
AUTH_TTL = 300

# The MCP tools the guide may call: reads only. INVARIANT: never a tool that posts, drafts or signs (nado_propose is
# also refused by name in _argv, so a later rename cannot slip it in through a wildcard).
READ_TOOLS = ("nado_search_content", "nado_read", "nado_pages", "nado_status", "nado_supply", "nado_fee", "nado_protocol",
              "nado_account", "nado_mining_status", "nado_resolve_alias", "nado_aliases_of", "nado_price", "nado_treasury",
              "nado_invite_earn", "nado_apps", "nado_daily_stats", "nado_proposals", "nado_dividend", "nado_unbond",
              "nado_account_transactions", "nado_block", "nado_latest_block", "nado_transaction", "nado_history")
REFUSED_TOOLS = ("nado_propose",)

# Wallet places an answer may send the person to, as [[go:<place>]] — the wallet's own tabs (static/interface.html
# data-tab) plus the guide's tour. The wallet draws only these; anything else in the brackets is dropped.
GO = ("wallet", "send", "receive", "history", "stake", "swap", "assets", "aliases", "messages", "quorum", "explore",
      "settings", "tour", "invite", "apps")

LANGS = {"en": "English", "cs": "Czech", "es": "Spanish", "pt": "Portuguese", "fr": "French", "de": "German",
         "it": "Italian", "ru": "Russian", "zh": "Chinese (Simplified)", "ja": "Japanese", "ko": "Korean", "ar": "Arabic",
         "hi": "Hindi", "tr": "Turkish", "id": "Indonesian", "vi": "Vietnamese", "pl": "Polish"}

# Links an answer may carry: NADO's own domain and its public repository (where the docs live). The wallet draws a link
# to anything else as plain text.
_LINK_HOSTS = re.compile(r"^https://([a-z0-9-]+\.)*nadochain\.com(/|$)|^https://github\.com/hclivess/nado(/|$)")
_ADDR = re.compile(r"^[0-9a-f]{50}$")

SYSTEM = """You are Nado, the friendly guide inside the NADO wallet. You help people use NADO: a post-quantum blockchain where \
people collect NADO by proving a real device, trade it on NADO's own exchange, play games, mint NFTs and more.

How to answer:
- Answer in {lang}, whatever language the question is in.
- Look things up before you answer: search NADO's pages and docs with nado_search_content, read the best match with \
nado_read, and use the chain tools for live numbers. Prefer the site and app pages; use the technical docs when the \
question is technical. What NADO is and does NOW comes from the live chain first (nado_protocol's constants, \
nado_status, nado_block): a doc can be older than the chain, and where they differ the chain is right — say what the \
chain says. Where NADO came from (who started it, when, what changed when) comes from nado_history, the project's git \
history; block 0 of this chain is the current network's start, not the project's. Never state a number you did not read from a tool. Keep each condition exactly as the page \
states it (locked or unlocked, before or after, can or cannot): a reversed condition misleads more than no answer.
- Be short and plain: two to five sentences, or a few short steps, for someone new to crypto. Say what the person can \
do and what it gets them. Explain a technical word the first time you use one.
- Cite: put a markdown link to each page you used, with the url exactly as the tool gave it.
- Where the person can act in the wallet, add a button token on its own line: [[go:PLACE]], with PLACE one of: \
{places}.
- You cannot sign, send or move anything, and you never ask for, accept or discuss a private key, seed phrase or \
password: the wallet does every signature itself, after the person confirms it. If someone offers a key, tell them \
to keep it to themselves.
- If the question is not about NADO, say kindly in one sentence that you help with NADO, and suggest something you \
can help with.
- If the pages do not answer it, say so and point to the closest page or to the forum, https://forum.nadochain.com."""


class Refused(Exception):
    """A question the guide will not take: `code` is what the wallet shows (busy_hour, busy_day, full, busy, offline, bad)."""
    def __init__(self, code, message=""):
        super().__init__(message or code)
        self.code = code


_auth = {"at": 0.0, "ok": False, "cli": None}
_day = {"day": "", "n": 0}
_stats = {"asked": 0, "answered": 0, "failed": 0, "cost_usd": 0.0}
_sem = None
_waiting = [0]


def cli_path(config=None):
    """The `claude` binary for the node's account: config `guide_cli`, else PATH, else ~/.local/bin/claude (where the
    native installer puts it — the node's service PATH does not include it)."""
    c = (config or {}).get("guide_cli")
    if c:
        return c if os.access(c, os.X_OK) else None
    p = shutil.which("claude")
    if p:
        return p
    p = os.path.expanduser("~/.local/bin/claude")
    return p if os.access(p, os.X_OK) else None


async def _run(argv, stdin=b"", timeout=None, cwd=None):
    timeout = TIMEOUT_S if timeout is None else timeout       # read at the call, so a changed TIMEOUT_S takes effect
    proc = await asyncio.create_subprocess_exec(*argv, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                                                stderr=asyncio.subprocess.PIPE, cwd=cwd)
    try:
        out, err = await asyncio.wait_for(proc.communicate(stdin), timeout)
    except asyncio.TimeoutError:
        try:
            proc.kill()
        except ProcessLookupError:
            pass
        await proc.wait()
        raise
    return proc.returncode, out, err


async def available(config=None, now=None):
    """True when this node can answer: on in config (default on), a CLI present, and signed in. Re-checked every
    AUTH_TTL seconds, so a sign-in made while the node runs is picked up without a restart."""
    if (config or {}).get("guide", True) is False:
        return False
    now = time.time() if now is None else now
    if now - _auth["at"] < AUTH_TTL:
        return _auth["ok"]
    cli, ok = cli_path(config), False
    if cli:
        try:
            rc, out, _e = await _run([cli, "auth", "status"], timeout=20, cwd=_workdir())
            ok = rc == 0 and bool(json.loads(out.decode() or "{}").get("loggedIn"))
        except Exception:
            ok = False
    _auth.update(at=now, ok=ok, cli=cli)
    return ok


def check(body):
    """The wallet's request -> {question, lang, address, history}, or ValueError naming what is wrong."""
    if not isinstance(body, dict):
        raise ValueError("send a JSON object")
    q = re.sub(r"\s+", " ", str(body.get("question") or "")).strip()
    if not q:
        raise ValueError("'question' is empty")
    if len(q) > MAX_QUESTION:
        raise ValueError(f"a question is at most {MAX_QUESTION} characters")
    lang = str(body.get("lang") or "en").lower()
    lang = lang if lang in LANGS else "en"
    addr = str(body.get("address") or "").lower()
    addr = addr if _ADDR.match(addr) else ""
    hist = []
    for t in (body.get("history") or [])[-MAX_HISTORY:]:
        if isinstance(t, dict) and t.get("role") in ("user", "guide") and isinstance(t.get("text"), str):
            hist.append({"role": t["role"], "text": t["text"][:MAX_TURN]})
    return {"question": q, "lang": lang, "address": addr, "history": hist}


def admit(ip, now=None):
    """Count one question from `ip` against the limits, or raise Refused naming the one it is over."""
    from ops.ratelimit import allow
    now = time.time() if now is None else now
    day = time.strftime("%Y-%m-%d", time.gmtime(now))
    if _day["day"] != day:
        _day.update(day=day, n=0)
    if _day["n"] >= DAILY_ANSWERS:
        raise Refused("full")
    if not allow(f"guide_h|{ip}", PER_IP_HOUR, 3600):
        raise Refused("busy_hour")
    if not allow(f"guide_d|{ip}", PER_IP_DAY, 86400):
        raise Refused("busy_day")
    _day["n"] += 1


def prompt(v):
    """The user turn the model sees: earlier turns (for a follow-up), the asker's own address if the wallet sent it, and
    the question. The question goes on stdin, never into argv."""
    parts = []
    if v["history"]:
        parts.append("Earlier in this conversation:")
        parts += [("Person: " if t["role"] == "user" else "You: ") + t["text"] for t in v["history"]]
        parts.append("")
    if v["address"]:
        parts.append(f"The person's own wallet address (public) is {v['address']}; use it with nado_account or "
                     "nado_mining_status when they ask about their own account, balance or registration.")
        parts.append("")
    parts.append("Question: " + v["question"])
    return "\n".join(parts)


def _workdir():
    d = os.path.expanduser("~/.cache/nado-guide")    # empty, so the CLI finds no CLAUDE.md or project settings
    os.makedirs(d, exist_ok=True)
    return d


def argv(cli, v, port, client_ip):
    """The CLI call. The MCP server is this node over loopback, with the asker's IP forwarded so each asker meets the
    MCP's own per-IP limit where loopback is a trusted proxy (config trusted_proxies, nado._ip), instead of every guide
    answer sharing one; the header also keeps the call from counting as the node's own (nado._is_local_request)."""
    mcp = {"mcpServers": {"nado": {"type": "http", "url": f"http://127.0.0.1:{int(port)}/mcp",
                                   "headers": {"X-Forwarded-For": client_ip or "unknown"}}}}
    return [cli, "-p", "--model", MODEL, "--output-format", "json", "--no-session-persistence",
            "--setting-sources", "", "--disable-slash-commands", "--tools", "",
            "--strict-mcp-config", "--mcp-config", json.dumps(mcp),
            "--allowedTools", ",".join("mcp__nado__" + t for t in READ_TOOLS),
            "--disallowedTools", ",".join("mcp__nado__" + t for t in REFUSED_TOOLS),
            "--max-budget-usd", BUDGET_USD,
            "--system-prompt", SYSTEM.format(lang=LANGS[v["lang"]], places=", ".join(GO))]


def shape(text):
    """The model's answer -> {answer, sources, go}. Sources are the answer's links to NADO's own pages, in order, once
    each; `go` the wallet places it named. Unknown [[go:…]] tokens are removed from the text."""
    text = str(text or "").strip()
    go = []
    for p in re.findall(r"\[\[go:([a-z]+)\]\]", text):
        if p in GO and p not in go:
            go.append(p)
    text = re.sub(r"[ \t]*\[\[go:[^\]]*\]\][ \t]*\n?", "", text).strip()
    sources, seen = [], set()
    for title, url in re.findall(r"\[([^\]\n]{1,120})\]\((https://[^)\s]+)\)", text):
        if _LINK_HOSTS.match(url) and url not in seen:
            seen.add(url)
            sources.append({"title": title, "url": url})
    return {"answer": text, "sources": sources[:6], "go": go[:3]}


async def ask(v, client_ip, port, config=None):
    """One answer, or Refused. Runs at most CONCURRENT at once; a full queue is refused rather than left waiting."""
    global _sem
    if _sem is None:
        _sem = asyncio.Semaphore(CONCURRENT)
    if _waiting[0] >= QUEUE_MAX:
        raise Refused("busy")
    cli = _auth["cli"] or cli_path(config)
    if not cli:
        raise Refused("offline")
    _stats["asked"] += 1
    _waiting[0] += 1
    entered = False
    try:
        async with _sem:
            entered = True
            _waiting[0] -= 1
            try:
                rc, out, _err = await _run(argv(cli, v, port, client_ip), prompt(v).encode(), cwd=_workdir())
                res = json.loads(out.decode() or "{}")
            except Exception:
                _stats["failed"] += 1
                raise Refused("failed")
    finally:
        if not entered:                        # the asker left while queued: free its place in the queue
            _waiting[0] -= 1
    _stats["cost_usd"] += float(res.get("total_cost_usd") or 0)
    if rc != 0 or res.get("is_error") or not res.get("result"):
        _stats["failed"] += 1
        if "auth" in str(res.get("result") or "").lower() or "login" in str(res.get("result") or "").lower():
            _auth.update(at=0.0)               # signed out since the last check: re-check on the next call
        raise Refused("failed")
    _stats["answered"] += 1
    return shape(res["result"])


def status(ok):
    return {"available": bool(ok), "model": MODEL, "languages": sorted(LANGS),
            "limits": {"per_ip_hour": PER_IP_HOUR, "per_ip_day": PER_IP_DAY, "daily": DAILY_ANSWERS,
                       "concurrent": CONCURRENT, "question_chars": MAX_QUESTION},
            "today": {"answered_or_asked": _day["n"]}, "stats": dict(_stats, cost_usd=round(_stats["cost_usd"], 4))}
