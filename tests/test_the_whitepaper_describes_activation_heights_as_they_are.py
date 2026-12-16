"""THE WHITEPAPER DESCRIBES ACTIVATION HEIGHTS AS THEY ARE (2026-12-16).

doc/whitepaper.md said twice that there are "no fork-height activation gates" while protocol.py carries a GATE LEDGER of
them — every rule change on the running chain takes effect at a height. Pinned:
  1. the whitepaper no longer claims there are none;
  2. it names the generation-keyed form and where the gates are listed (the GATE LEDGER, doc/reroll.md);
  3. the ledger it points at exists.
Run: python3 tests/test_the_whitepaper_describes_activation_heights_as_they_are.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-wp-gates-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
import _harness
_report = _harness.Report()
check = _report.check

wp = open(os.path.join(ROOT, "doc", "whitepaper.md"), encoding="utf-8").read()
flat = re.sub(r"\s+", " ", wp)
check("the whitepaper does not claim there are no activation gates",
      not re.search(r"no (fork-height )?activation gates", flat, re.I))
check("it names the generation-keyed form", "H if CHAIN_GENERATION == <live generation> else 1" in flat)
check("it points at the GATE LEDGER and doc/reroll.md", "GATE LEDGER" in flat and "doc/reroll.md" in flat)
check("the ledger it points at exists", "GATE LEDGER" in open(os.path.join(ROOT, "protocol.py")).read())
_report.done()
