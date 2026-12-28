import os
import _harness
_harness.isolate("nado-forum-topics-")   # BEFORE any nado import (CLAUDE.md rule 4)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec-state")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec-da")
os.environ["FORUM_DB"] = os.path.join(os.environ["HOME"], "forum.db")
"""The forum's front page is its conversations (the operator, 2026-12-28: "can you improve the forum? it looks very
simple"): every board's topics, the latest first, each with who wrote last and its opening words. Before that it was six
identical boxes, and an unanswered topic said "1 replies" because the opening post was counted as an answer.
The second half runs the page's own text formatter: a post can carry quotes, lists and code, never markup of its own."""
import asyncio, json, subprocess, sys
from unittest import mock
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "forum"))
import server as F

T = _harness.Report()
F.init_db()
con = F.db()
board = {r["slug"]: r["id"] for r in con.execute("SELECT id, slug FROM boards")}


def topic(slug, author, title, bumped, posts, deleted=0):
    tid = con.execute("INSERT INTO threads(board_id,author,title,created_at,bumped_at,deleted) VALUES(?,?,?,?,?,?)",
                      (board[slug], author, title, bumped - 10, bumped, deleted)).lastrowid
    for who, body, gone in posts:
        con.execute("INSERT INTO posts(thread_id,author,body_md,created_at,deleted) VALUES(?,?,?,?,?)", (tid, who, body, bumped, gone))
    return tid


alone = topic("general", "ann", "Nobody answered yet", 100, [("ann", "Opening words", 0)])
busy = topic("mining", "bob", "A busy one", 300, [("bob", "First 50% done", 0), ("cat", "an answer", 0), ("dan", "taken back", 1)])
gone = topic("general", "ann", "Removed by a moderator", 400, [("ann", "hidden words", 0)], deleted=1)
con.commit()
con.close()


class Req:
    def __init__(self, **q):
        self.query, self.cookies, self.headers, self.remote, self.transport = q, {}, {}, "127.0.0.9", None


async def names(con, addrs):
    return {a: {} for a in addrs}


def ask(handler, **q):
    with mock.patch.object(F, "authors_meta", names), mock.patch.object(F, "current_user", lambda r: None):
        return json.loads(asyncio.run(handler(Req(**q))).text)


def ids(**q):
    return [t["id"] for t in ask(F.api_latest, **q)["threads"]]


rows = {t["id"]: t for t in ask(F.api_latest)["threads"]}
T.check("every board's topics come together, the latest activity first", ids() == [busy, alone], ids())
T.check("a topic nobody answered has no replies", rows[alone]["replies"] == 0, rows[alone])
T.check("the replies are the answers that still stand", rows[busy]["replies"] == 1, rows[busy])
T.check("the last writer is whoever wrote the last standing post", rows[busy]["last_author"] == "cat", rows[busy])
T.check("a topic shows its opening words and names its board",
        rows[busy]["excerpt"] == "First 50% done" and rows[busy]["board"] == "mining" and rows[busy]["board_title"], rows[busy])
T.check("a removed topic is on no list", gone not in ids() and gone not in ids(q="hidden") and gone not in ids(author="ann"))
T.check("a search reads titles and answers", ids(q="busy") == [busy] and ids(q="an answer") == [busy])
T.check("a search never matches words that were taken back", ids(q="taken back") == [], ids(q="taken back"))
T.check("% and _ are looked for as typed", ids(q="50%") == [busy] and ids(q="%") == [busy] and ids(q="_") == [], ids(q="%"))
T.check("one author's topics are theirs alone", ids(author="ann") == [alone], ids(author="ann"))
b = ask(F.api_threads, board="general")
T.check("a board counts its replies the same way", [(t["id"], t["replies"]) for t in b["threads"]] == [(alone, 0)], b["threads"])

app = open(os.path.join(ROOT, "forum", "static", "app.js")).read()
cut = app[app.index("function inline(t)"):app.index("async function getJSON")]
at = app.index("const esc =")
esc = app[at:app.index(";\n", at) + 2]
CASES = {
    "raw": "> <img src=x onerror=a()>\n- <b>x</b>\n```\n<script>y</script>\n```",
    "quote": "before\n\n> said\n\nafter",
    "list": "- one\n- **two**",
    "code": "```js\na **b** `c`\n```",
    "plain": "**bold** `x`\n> quoted\nrest <i>",
}
js = esc + cut + "\nconst C=" + json.dumps(CASES) + ";const o={};for(const k in C)o[k]=k==='plain'?plain(C[k]):fmt(C[k]);console.log(JSON.stringify(o));"
out = json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, timeout=60, check=True).stdout)
T.check("what a person typed is never markup, in a quote, a list or code",
        not any(tag in out["raw"] for tag in ("<img", "<b>", "<script")) and "<blockquote>" in out["raw"] and "<li>" in out["raw"], out["raw"])
T.check("a quote stands between its neighbours without doubled gaps", out["quote"] == "before<blockquote>said</blockquote>after", out["quote"])
T.check("a list is a list", out["list"] == "<ul><li>one</li><li><b>two</b></li></ul>", out["list"])
T.check("code keeps its own characters", "a **b** `c`" in out["code"] and "<pre>" in out["code"], out["code"])
T.check("the words under a title carry no marks and no markup", out["plain"] == "bold x rest &lt;i&gt;", out["plain"])
T.done()
