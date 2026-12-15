"""The Proposals board takes only a proposal with its sections (the operator, 2026-12-15: "can you add some structural
requirement to the mcp and the forum? so those improvement proposals make sense"). forum/proposal_rules.py is the one
definition; the forum enforces it and the MCP checks against it first. Pinned, by driving the forum's own handlers on a
throwaway database:
  1. an opening post without a title of 10-120 characters, an Area from the list, or a Summary / Motivation / Proposal
     of their minimum length is refused, every problem named at once; Alternatives is optional;
  2. the empty skeleton the page starts from is refused until it is filled in (its placeholder hints are not content);
  3. a complete proposal posts; replies under it are free; other boards are untouched; a moderator is free;
  4. an edit cannot strip an opening proposal post of its structure, while other posts in the thread edit freely;
  5. the forum serves the rules (GET /api/proposal_rules) and a forum seeded before the board gains it on start;
  6. the MCP's nado_propose refuses what the board would refuse, and whatever it hands out the board accepts.
Run: python3 tests/test_the_proposals_board_takes_only_a_proposal_with_its_sections.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-proposal-rules-")
os.environ["FORUM_DB"] = os.path.join(os.environ["HOME"], "forum.db")
os.environ["FORUM_SECRET_FILE"] = os.path.join(os.environ["HOME"], "forum.secret")
import sys, json, asyncio, sqlite3
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "forum"))
import server as F
from forum import proposal_rules as R
from ops import mcp_api as M

fails = 0
def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  {detail}"))
    fails += 0 if ok else 1

# 5b. a forum seeded before the board existed gains it on start, once
con = sqlite3.connect(os.environ["FORUM_DB"]); con.close()
F.init_db()
c = F.db(); c.execute("DELETE FROM boards WHERE slug='proposals'"); c.commit(); c.close()
F.init_db(); F.init_db()
c = F.db(); n = c.execute("SELECT COUNT(*) FROM boards WHERE slug='proposals'").fetchone()[0]; c.close()
check("a forum seeded before the Proposals board gains it on start, exactly once", n == 1)

class Req:
    def __init__(self, data): self._d = data; self.headers = {}; self.remote = "127.0.0.9"
    async def json(self): return self._d
who = {"a": "alice"}
async def gate(_r): return who["a"], None
F._gate_post = gate
F.origin_ok = lambda _r: True
F.current_user = lambda _r: who["a"]
run = lambda h, d: json.loads(asyncio.run(h(Req(d))).text)

GOOD = R.compose("Land", {"Summary": "Add a dark palette to Land at night.",
                          "Motivation": "Players at night find the bright sky tiring; three asked for it in the general board.",
                          "Proposal": "A toggle in Land's settings switches the sky, water and UI to a darker palette, remembered per browser."})
post = lambda title, body, board="proposals": run(F.api_new_thread, {"board": board, "title": title, "body": body})

r = post("Hi", "just an idea")
check("a chat line on the Proposals board is refused, every problem named at once",
      not r["ok"] and len(r["problems"]) == 5 and all(w in r["error"] for w in ("title", "Area", "Summary", "Motivation", "Proposal")), r)
r = post("Dark mode for Land", GOOD.replace("**Area:** Land", "**Area:** Mars"))
check("an area outside the list is refused", not r["ok"] and r["problems"] == [r["problems"][0]] and "Mars" in r["error"], r)
r = post("Dark mode for Land", GOOD.replace("Add a dark palette to Land at night.", "Dark."))
check("a section under its minimum is refused, saying how long it is and needs to be", not r["ok"] and "at least 20" in r["error"] and "(5 now)" in r["error"], r)
r = post("Dark mode for Land", R.skeleton())
check("the empty skeleton is refused until filled in (placeholder hints are not content)",
      not r["ok"] and sum("of your own" in p for p in r["problems"]) == 3, r)
r = post("Dark mode for Land", GOOD)
check("a complete proposal posts; Alternatives is optional", r.get("ok") is True, r)
tid = r["thread_id"]
check("a reply under a proposal is free", run(F.api_reply, {"thread_id": tid, "body": "+1"}).get("ok") is True)
check("other boards are untouched", post("Hi", "just an idea", "general").get("ok") is True)
F.user_role = (lambda orig: lambda con, a: "mod" if a == "mod1" else orig(con, a))(F.user_role)
who["a"] = "mod1"; check("a moderator is free (a pinned how-to is not a proposal)", post("How to propose", "Read the rules.").get("ok") is True); who["a"] = "alice"

c = F.db(); ids = [x[0] for x in c.execute("SELECT id FROM posts WHERE thread_id=? ORDER BY id", (tid,))]; c.close()
r = run(F.api_edit_post, {"post_id": ids[0], "body": "never mind"})
check("an edit cannot strip the opening proposal post of its structure", not r["ok"] and "problems" in r, r)
check("...an edit that keeps it is taken", run(F.api_edit_post, {"post_id": ids[0], "body": GOOD + "\n\n**Alternatives**\nA theme file."}).get("ok") is True)
check("...and a reply in the thread edits freely", run(F.api_edit_post, {"post_id": ids[1], "body": "+1, and soon"}).get("ok") is True)

rules = json.loads(asyncio.run(F.api_proposal_rules(Req({}))).text)
check("the forum serves the rules: title, areas, sections with minimums, a skeleton", rules["ok"] and rules["areas"] == list(R.AREAS)
      and [s["name"] for s in rules["sections"] if s["required"]] == ["Summary", "Motivation", "Proposal"] and rules["skeleton"] == R.skeleton())
check("...on a public route", '"/api/proposal_rules", api_proposal_rules' in open(os.path.join(ROOT, "forum", "server.py")).read())

# 6. the MCP
call = lambda args: M.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "nado_propose", "arguments": args}}, {})["result"]
r = call({"title": "Dark mode for Land", "area": "Land", "summary": "S.", "proposal": "P."})
check("nado_propose refuses what the board would refuse, naming each problem", r.get("isError") and "Summary" in r["content"][0]["text"] and "Motivation" in r["content"][0]["text"], r)
r = call({"title": "Dark mode for Land", "area": "Land", "summary": "s" * 20, "motivation": "m" * 60, "proposal": "One word."})
check("...its own footer never counts toward the last section (a one-word Proposal is refused)", r.get("isError") and "Proposal needs" in r["content"][0]["text"], r)
args = {"title": "Dark mode for land", "area": "land", "summary": "Add a dark palette to Land at night.",
        "motivation": "Players at night find the bright sky tiring; three asked for it in the general board.",
        "proposal": "A toggle in Land's settings switches the sky, water and UI to a darker palette, remembered per browser."}
d = json.loads(call(args)["content"][0]["text"])
check("...and what it hands out, the board accepts", post(d["title"], d["body"]).get("ok") is True and "**Area:** Land" in d["body"], d)
schema = next(t for t in M.TOOLS if t[0] == "nado_propose")[2]
check("the tool's schema states the rules: the areas, and every required section", schema["properties"]["area"]["enum"] == list(R.AREAS)
      and set(schema["required"]) >= {"title", "area", "summary", "motivation", "proposal"}, schema)

print(f"{fails} FAILURES" if fails else "ALL PASS")
sys.exit(1 if fails else 0)
