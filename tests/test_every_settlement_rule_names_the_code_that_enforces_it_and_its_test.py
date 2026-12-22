"""doc/l2-settlement.md 3b says, rule by rule, whether a settlement proof or L1 checks it (#91). A row is only worth reading
while the code and the test it cites exist, so a rename, a deletion or a row with no test fails here.

Run: python3 tests/test_every_settlement_rule_names_the_code_that_enforces_it_and_its_test.py
"""
import _harness
_harness.isolate("nado-test-settle-rules-")
import os
import re

T = _harness.Report()
ROOT = _harness.ROOT


def read(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as f:
        return f.read()


def rows(text, head):
    """the cells of each row of the table whose header starts with `head`"""
    table = text.split(head, 1)[1].split("\n\n", 1)[0].splitlines()[2:]
    return [[c.strip() for c in line.strip().strip("|").split("|")] for line in table]


def fault(cells):
    """what is wrong with one rule's row, or None"""
    if len(cells) != 5:
        return f"{len(cells)} cells instead of 5"
    rule, proven, checked, code, test = cells
    if not (rule and (proven or checked)):
        return "neither proven nor checked: it belongs under Gaps"
    m = re.fullmatch(r"`([\w/]+\.py)::(\w+)`", code)
    if not m or not os.path.exists(os.path.join(ROOT, m[1])):
        return f"no such code: {code}"
    if not re.search(rf"^\s*(def|class) {m[2]}\b", read(m[1]), re.M):
        return f"{m[1]} defines no {m[2]}"
    t = re.fullmatch(r"`(test_\w+\.py)`", test)
    if not t or not os.path.exists(os.path.join(ROOT, "tests", t[1])):
        return f"no such test: {test or '(none)'}"
    return None


section = read("doc/l2-settlement.md").split("## 3b. ", 1)[1].split("\n## 4. ", 1)[0]
rules, gaps = rows(section, "| rule |"), rows(section, "| gap |")
T.check("the table is there", len(rules) >= 15 and gaps, (len(rules), len(gaps)))
for r in rules:
    T.check(f"cited and real: {r[0]}", fault(r) is None, fault(r))
for g in gaps:
    T.check(f"a gap says what stands in for it and what closes it: {g[0][:60]}", len(g) == 3 and all(g), g)
good = rules[0]
T.check("a row without a test is caught", "no such test" in (fault(good[:4] + [""]) or ""))
T.check("a row citing a function that is gone is caught", "defines no" in (fault(good[:3] + ["`execnode/settle_b2.py::gone`", good[4]]) or ""))
T.check("a row nobody checks is caught", "Gaps" in (fault([good[0], "", "", *good[3:]]) or ""))
import protocol
named = set(re.findall(r"`([A-Z][A-Z_]+)`", section)) - {"GAS_LIMIT"}
T.check("every constant it names is in protocol.py", all(hasattr(protocol, n) for n in named), sorted(named))
T.done("ALL PASS — every settlement rule names the code that enforces it and its test")
