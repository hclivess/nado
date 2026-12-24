"""A DOC NAMES ONLY FILES THAT EXIST, OR SAYS THAT THEY ARE GONE (#252).

2026-12-23: the asset doc sent a reader to two test files deleted with the first prover, the rollup doc to a pool module
that no longer exists. A file named as `path/name.ext` must be in the repo unless the paragraph that names it says it was
deleted, replaced or never here, or the document's first lines mark the whole of it as a record or a design.
Run: python3 tests/test_a_doc_names_only_files_that_exist.py
"""
import _harness
_harness.isolate("nado-test-docs-")
import glob
import os
import re

T = _harness.Report()
ROOT = _harness.ROOT
NAME = re.compile(r"`((?:[\w.-]+/)*[\w-]+\.(?:py|rs|mjs|sh|js|html))`")
GONE = re.compile(r"delet|remov|replac|retire|gone|histor|\bold\b|was |were |used to|until gen|before |predecessor|lost|upstream|noble", re.I)
RECORD = re.compile(r"HISTORICAL|Provenance|REMOVED|record of the plan|G9 deleted|DESIGN|design draft|research goal|kept as the record|EXECUTED|audit|review|archive", re.I)
# names that are not files of this repo: pages the node renders, files of the 2022 node
ELSEWHERE = {"allow.html", "Curve25519.py", "address.py"}

have = set()
for d, subs, files in os.walk(ROOT):
    subs[:] = [s for s in subs if s not in (".git", "target", "node_modules", "__pycache__")]
    have.update(files)

docs = [os.path.join(ROOT, f) for f in ("README.md", "CLAUDE.md")] + sorted(glob.glob(os.path.join(ROOT, "doc", "**", "*.md"), recursive=True))
stale, judged = [], 0
for path in docs:
    text = open(path, encoding="utf-8").read()
    if RECORD.search("\n".join(text.split("\n")[:12])) or RECORD.search(os.path.basename(path)):
        continue
    for para in re.split(r"\n\s*\n|\n(?=\s*(?:[-*|]|\d+\.) ?)", text):
        for name in NAME.findall(para):
            judged += 1
            if os.path.basename(name) not in have | ELSEWHERE and not GONE.search(para):
                stale.append(f"{os.path.relpath(path, ROOT)}: {name}")
T.check("the docs were read", len(docs) > 80 and judged > 300, (len(docs), judged))
T.check("every file a current doc names exists, or the doc says it is gone", not stale, stale)
T.done("ALL PASS — a doc names only files that exist")
