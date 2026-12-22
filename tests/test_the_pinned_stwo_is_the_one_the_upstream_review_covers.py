"""Stwo's fixes land in a repository we do not pin, and nothing announces them (#99). doc/stwo/upstream-review.md holds the
verdict on each verifier change since OUR pin, so it is true of one pin only: a crate on another one, or two crates on
different ones, fails here until the review is repeated.

Run: python3 tests/test_the_pinned_stwo_is_the_one_the_upstream_review_covers.py
"""
import _harness
_harness.isolate("nado-test-stwo-pin-")
import glob
import os
import re

T = _harness.Report()
ROOT = _harness.ROOT


def read(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as f:
        return f.read()


review = read("doc/stwo/upstream-review.md")
covered = re.search(r"pins `starkware-libs/stwo` at \*\*([0-9a-f]{40})\*\*", review)
T.check("the review names the full commit it covers", bool(covered))
covered = covered and covered.group(1)

pins = {}
for manifest in sorted(glob.glob(os.path.join(ROOT, "native", "*", "Cargo.toml"))):
    name = os.path.relpath(manifest, ROOT)
    for line in read(name).splitlines():
        if re.match(r"\s*stwo[\w-]*\s*=", line) and "git" in line:
            rev = re.search(r'rev\s*=\s*"([0-9a-f]+)"', line)
            pins.setdefault(name, set()).add(rev.group(1) if rev else f"no rev: {line.strip()}")
T.check("both verifier crates pin Stwo by commit", {"native/stwo_js/Cargo.toml", "native/stwo_settle/Cargo.toml"} <= set(pins), pins)
T.check("every crate's pin is the one the review covers", all(revs == {covered} for revs in pins.values()), pins)
T.check("the review says how far upstream was read", bool(re.search(r"\*\*Reviewed up to:\*\* `starkware-libs/proving` [0-9a-f]{40}", review)))
cited = re.findall(r"`(native/[\w./]+\.rs)`", review)
T.check("the code it calls ours exists", cited and all(os.path.exists(os.path.join(ROOT, p)) for p in cited), cited)
T.check("both verifiers ask whether the lookup counts fit the field",
        read("native/stwo_settle/src/blake/vm_air.rs").count("if !comps.uses_fit()") == 2)

T.done("ALL PASS — the Stwo review covers the commit every crate pins")
