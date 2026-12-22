"""THE CORE THREAD IS ONE CLASS WHOSE PARTS EACH HAVE ONE FILE (2026-12-22).

loops/core_loop.py had grown to 5,683 lines. CoreClient is now assembled from mixins, one file per job. Three things can go
wrong with that shape, and all three are silent:
  - two parts define the same method, and Python runs whichever stands first in the class line;
  - a part is added and the tests that read the core's source do not know it, so "must not appear" checks pass on nothing;
  - a part imports loops.core_loop back, which works or fails by import order.
"""
import ast
import os

import _harness

HOME = _harness.isolate("nado-test-core-parts-")
T = _harness.Report()

trees = {}
for name in _harness.CORE_FILES:
    with open(os.path.join(_harness.ROOT, "loops", name), encoding="utf8") as f:
        trees[name] = ast.parse(f.read())

owner, twice = {}, []
for name, tree in trees.items():
    for cls in (n for n in tree.body if isinstance(n, ast.ClassDef)):
        if cls.name.startswith("_"):
            continue                                            # a private helper class, not part of CoreClient
        for m in cls.body:
            names = [m.name] if isinstance(m, ast.FunctionDef) else [
                t.id for t in getattr(m, "targets", []) if isinstance(t, ast.Name)]
            for n in names:
                if n in owner:
                    twice.append((n, owner[n], name))
                owner[n] = name
T.check("the core has its methods (the scan found them)", len(owner) > 80, len(owner))
T.check("no method or class attribute is defined in two parts", not twice, twice)

back = [name for name, tree in trees.items() if name != "core_loop.py" for n in ast.walk(tree)
        if (isinstance(n, ast.ImportFrom) and n.module == "loops.core_loop")
        or (isinstance(n, ast.Import) and any(a.name == "loops.core_loop" for a in n.names))]
T.check("no part imports the core back", not back, back)

import inspect                                                  # noqa: E402
import threading                                                # noqa: E402
from loops.core_loop import CoreClient                          # noqa: E402
from loops.pass_loop import PassLoop                            # noqa: E402
files = {os.path.basename(inspect.getsourcefile(c)) for c in CoreClient.__mro__
         if c not in (object, threading.Thread, PassLoop)}
T.check("_harness.CORE_FILES names every file CoreClient is made of", files == set(_harness.CORE_FILES), files)

src = _harness.core_source()
try:
    src[src.index("class TpmDuties"):src.index("class CoreClient")]
    refused = False
except AssertionError:
    refused = True
T.check("a source slice whose end stands before its start is refused, never empty", refused)

T.done("ALL PASS: the core thread is one class in named parts")
