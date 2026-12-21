import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-forum-legacy-")          # BEFORE any nado import (CLAUDE.md rule 4)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec-state")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec-da")
os.environ["FORUM_DB"] = os.path.join(os.environ["HOME"], "forum.db")
"""Clicking the author of an old forum post answered "bad address" (2026-12-21): 13 of the forum's first 20 authors
signed in under an earlier address format (46- and 49-char addresses), and /api/profile ran today's checksum on them.
An address the forum already holds a row for keeps its card and can be moderated; a stranger's malformed address is
still refused; a current-format address needs no row."""
import asyncio, json, sys
from unittest import mock
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "forum"))
import server as F
from signatures import generate_keydict

F.init_db()
OLD49 = "ndo715b244d7195cf922b0248e41fbdfc52713e91b3179660"          # shapes taken from the live forum's authors
OLD46 = "6f070fbb9278778c946a99da4fcca24237ba768d38a304"
con = F.db()
con.execute("INSERT INTO users(address, created_at, last_seen) VALUES (?,?,?)", (OLD49, 1783128249, 1783128249))
con.commit()
fails = []
def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  " + str(detail)))
    ok or fails.append(name)

class Req:
    def __init__(self, addr): self.query = {"address": addr}; self.cookies = {}; self.headers = {}; self.remote = "127.0.0.9"; self.transport = None

async def prof(addr):
    with mock.patch.object(F, "get_account", mock.AsyncMock(return_value=None)), \
         mock.patch.object(F, "aliases_of", mock.AsyncMock(return_value=[])), \
         mock.patch.object(F, "current_user", lambda r: None), mock.patch.object(F, "rate_ok", lambda *a: True):
        return json.loads((await F.api_profile(Req(addr))).text)

r = asyncio.run(prof(OLD49))
check("an earlier-format author with a forum row gets a profile card", r.get("ok") and r["profile"]["address"] == OLD49, r)
check("...with empty chain fields rather than an error", r.get("ok") and r["profile"]["balance"] == "0", r)
r = asyncio.run(prof(OLD46))
check("an earlier-format address the forum never saw is still refused", r.get("error") == "bad address", r)
new = generate_keydict()["address"]                      # a throwaway, generated here
r = asyncio.run(prof(new))
check("a current-format address needs no forum row", r.get("ok"), r)
r = asyncio.run(prof("x" * 200))
check("an oversized string is refused", r.get("error") == "bad address", r)
c = F.db()
check("moderation accepts the earlier-format author (same predicate)", F.forum_address_ok(c, OLD49) and not F.forum_address_ok(c, OLD46))
print("ALL PASS" if not fails else f"{len(fails)} FAILED"); sys.exit(1 if fails else 0)
