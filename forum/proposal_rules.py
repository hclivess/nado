"""What an improvement proposal must contain — one definition, read by the forum and the MCP.

The operator, 2026-12-15: "can you add some structural requirement to the mcp and the forum? so those improvement
proposals make sense". The forum's Proposals board refuses an opening post that lacks it (forum/server.py
api_new_thread / api_edit_post), the forum page shows it and starts the form from it (GET /api/proposal_rules), and the
MCP's nado_propose checks a draft against it BEFORE handing out a link (ops/mcp_api.py) — so an agent's draft is never
one the board then refuses. Pure: no I/O, importable by the node without the forum's server.

A proposal also names the reward its author asks for, in NADO, on a "**Reward:** <amount> NADO" line (0 asks nothing) —
the operator, 2026-12-15: "there should also be like a reward a user asks for it in NADO". The reward is paid, if at
all, by the treasury: the bonded stakers vote a treasury spend to the author (doc/treasury.md), and the forum's thread
links the wallet's Quorum form filled in with exactly that spend. Nothing here moves coins.

A proposal is plain forum markdown: an "**Area:** <area>" line, a "**Reward:**" line, then sections, each a line "**<Name>**" followed by its
text. Replies are free; only a thread's opening post carries the structure.
"""
import re

BOARD = "proposals"
TITLE_MIN, TITLE_MAX = 10, 120
AREAS = ("wallet", "chain / consensus", "execution layer & contracts", "DEX & launchpad", "games", "Land", "messaging",
         "API / MCP", "website & docs", "economics & governance", "other")
# name, minimum characters (0 = optional), what it holds
SECTIONS = (
    ("Summary", 20, "One or two sentences: what changes, for whom."),
    ("Motivation", 60, "The problem as a user meets it today — what they try, what happens, why it matters. Real cases beat theory."),
    ("Proposal", 100, "What NADO should do instead, concretely enough to build: the behaviour, the screens or the API, the rules."),
    ("Alternatives", 0, "Other ways considered, and why this one (optional)."),
)

REWARD_DECIMALS = 10                      # 1 NADO = 10**10 raw (protocol), so a reward is exact in raw units
REWARD_HINT = "the NADO you ask from the treasury if this is built, e.g. 500 — 0 asks nothing"
_REWARD = re.compile(r"^\*\*Reward:\*\*[ \t]*(.*?)[ \t]*$", re.M)
_AMOUNT = re.compile(r"^(\d{1,12})(?:\.(\d{1,%d}))?[ \t]*NADO$" % REWARD_DECIMALS, re.I)
_AREA = re.compile(r"^\*\*Area:\*\*[ \t]*(.*?)[ \t]*$", re.M)
_HEAD = re.compile(r"^\*\*(" + "|".join(n for n, *_ in SECTIONS) + r")\*\*[ \t]*$", re.M)


def reward_text(raw):
    """Raw units -> "500 NADO" / "0.25 NADO": the form a Reward line is written in."""
    w, f = divmod(int(raw), 10 ** REWARD_DECIMALS)
    return (str(w) + ("." + str(f).rjust(REWARD_DECIMALS, "0").rstrip("0") if f else "")) + " NADO"


def reward_raw(text):
    """A reward as written ("500", "500 NADO", "0.25 nado") -> raw units, or None when it is not an amount of NADO.
    Integer arithmetic only: a reward becomes a treasury spend, and a float would round it."""
    t = re.sub(r"\s+", " ", str(text if text is not None else "")).strip()
    m = _AMOUNT.match(t if t.upper().endswith("NADO") else t + " NADO")
    return None if not m else int(m.group(1)) * 10 ** REWARD_DECIMALS + int((m.group(2) or "").ljust(REWARD_DECIMALS, "0"))


def reward(body):
    """The reward a proposal asks for, in raw units; None when its Reward line is missing or not an amount."""
    m = _REWARD.search(body or "")
    return reward_raw(m.group(1)) if m else None


def compose(area, sections, footer=None, reward_line=None):
    """The body of a proposal: the Area line, the Reward line, then each section given (name -> text) in SECTIONS order."""
    parts = ["**Area:** " + area] + (["**Reward:** " + reward_line] if reward_line is not None else []) + [f"**{n}**\n{sections[n].strip()}" for n, *_ in SECTIONS if (sections.get(n) or "").strip()]
    return "\n\n".join(parts + ([footer] if footer else []))


def skeleton():
    """An empty proposal for a person to fill in: every heading, the area choices, and what each section holds."""
    return compose("(one of: " + ", ".join(AREAS) + ")", {n: "(" + hint + ")" for n, _, hint in SECTIONS},
                   reward_line="(" + REWARD_HINT + ")")


def parse(body):
    """(area or None, {section name: text}) — a section's text runs to the next heading; a repeated heading counts once."""
    m = _AREA.search(body or "")
    out, heads = {}, list(_HEAD.finditer(body or ""))
    for i, h in enumerate(heads):
        end = heads[i + 1].start() if i + 1 < len(heads) else len(body)
        out.setdefault(h.group(1), body[h.end():end].strip())
    return (m.group(1) if m else None), out


def problems(title, body):
    """What keeps this from being a proposal, in plain words for the person posting it; [] when it is one."""
    p, t = [], re.sub(r"\s+", " ", title or "").strip()
    if not TITLE_MIN <= len(t) <= TITLE_MAX:
        p.append(f"The title should say what changes in {TITLE_MIN}–{TITLE_MAX} characters (it has {len(t)}).")
    area, secs = parse(body or "")
    if area is None:
        p.append("Start with a line \"**Area:** \" naming the part of NADO: " + ", ".join(AREAS) + ".")
    elif area.lower() not in {a.lower() for a in AREAS}:
        p.append(f"\"{area}\" is not an area; choose one of: " + ", ".join(AREAS) + ".")
    m = _REWARD.search(body or "")
    if m is None:
        p.append("Add a line \"**Reward:** <amount> NADO\" under the Area: " + REWARD_HINT + ".")
    elif reward_raw(m.group(1)) is None:
        p.append(f"\"{m.group(1)}\" is not an amount of NADO; write the Reward as a number, e.g. \"**Reward:** 500 NADO\" (0 asks nothing).")
    for name, least, hint in SECTIONS:
        if not least:
            continue
        text = secs.get(name)
        if text is None:
            p.append(f"Add a section \"**{name}**\" on a line of its own: {hint}")
        elif len(text) < least or text.startswith("(") and text.endswith(")") and text[1:-1] == hint:
            p.append(f"The {name} needs at least {least} characters of your own ({len(text)} now): {hint}")
    return p


def rules():
    """The rules as data, for the forum page and the MCP's guide."""
    return {"board": BOARD, "title": {"min": TITLE_MIN, "max": TITLE_MAX}, "areas": list(AREAS),
            "reward": {"line": "**Reward:** <amount> NADO", "hint": REWARD_HINT, "decimals": REWARD_DECIMALS},
            "sections": [{"name": n, "min": m, "required": bool(m), "hint": h} for n, m, h in SECTIONS],
            "skeleton": skeleton()}
