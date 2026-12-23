"""A FILE THE NODE KEEPS IS REPLACED WHOLE, OR NOT AT ALL (ops/files.py).

Fifteen modules each wrote "temporary file, then rename" by hand; one copy that forgets the rename leaves half a peer
list after a crash. This pins what the shared writer promises and that no module of the node goes back to its own.

Run: python3 tests/test_a_node_file_is_replaced_whole_or_not_at_all.py
"""
import glob
import json
import os

import _harness

HOME = _harness.isolate("nado-test-files-")
T = _harness.Report()

from ops import files

p = os.path.join(HOME, "new", "folder", "x.json")
files.write_json(p, {"b": 1, "a": 2}, sort_keys=True)
T.check("the folder is created and the options reach json", open(p).read() == '{"a": 2, "b": 1}')
files.replace_file(p, b"\x00\xff", durable=True)
T.check("bytes are written as they are", open(p, "rb").read() == b"\x00\xff")
files.replace_file(p, "old")

try:
    files.write_json(p, {"x": object()})
    refused = False
except TypeError:
    refused = True
T.check("content that cannot be written raises and leaves the old file, with no temporary beside it",
        refused and open(p).read() == "old" and os.listdir(os.path.dirname(p)) == ["x.json"])

held = open(p)                                  # a reader that opened the file before the write
seen, real = [], os.replace
def watch(src, dst):
    seen.append((open(dst).read(), open(src).read()))
    real(src, dst)
os.replace = watch
try:
    files.replace_file(p, "new")
finally:
    os.replace = real
T.check("until the rename the old content is in place and the new one is complete beside it", seen == [("old", "new")])
T.check("a reader that already had the file open keeps the old content", held.read() == "old")
held.close()

synced, real_sync = [], os.fsync
os.fsync = lambda fd: synced.append(fd)
try:
    files.replace_file(p, "a")
    plain = len(synced)
    files.replace_file(p, "b", durable=True)
finally:
    os.fsync = real_sync
T.check("only durable=True waits for the disk", (plain, len(synced)) == (0, 1))

# The declared exceptions: names that must stay outside the writer's scheme, and moves of a file that already exists.
OWN = {"ops/files.py", "ops/da_store.py", "execnode/state.py", "ops/self_update.py", "config.py",
       "posts.py", "reimburse.py", "ops/signup_reports.py"}   # signup_reports: a full log becomes its .old
found = {os.path.relpath(f, _harness.ROOT) for pat in ("*.py", "ops/*.py", "loops/*.py", "execnode/*.py")
         for f in glob.glob(os.path.join(_harness.ROOT, pat)) if "os.replace(" in open(f).read()}
T.check("no other module of the node renames files by hand", found <= OWN, sorted(found - OWN))
T.check("the scan still finds the writers it knows", "ops/files.py" in found and len(found) >= 5, sorted(found))
T.done("ALL PASS — a node file is replaced whole or not at all")
