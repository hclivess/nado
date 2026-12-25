"""A page that offers the shared "Play for stakes / Practice" switch has the practice card that switch opens.

The lending page carried the games' switch from the day it was built: its Practice tab showed nothing at all, and the
switch forced the signed-in offer form on every visitor. Every id a page hands to playModes must exist on that page."""
import os
import re
import _harness

T = _harness.Report()
S = os.path.join(_harness.ROOT, "static")
read = lambda n: open(os.path.join(S, n), encoding="utf-8").read()
n = 0
for js in sorted(f for f in os.listdir(S) if f.endswith(".js") and f != "nadodapp.js"):
    src = read(js)
    page = js[:-3] + ".html"
    for m in re.finditer(r"\bplayModes\(\{(.*?)\}\)", src, re.S):
        if not os.path.exists(os.path.join(S, page)):
            continue
        n += 1
        args = m.group(1)
        ids = ["practice"] if not re.search(r"\bpractice:", args) else []
        for key in ("play", "practice"):
            hit = re.search(r"\b%s:\s*\[(.*?)\]" % key, args, re.S)
            ids += re.findall(r'"([^"]+)"', hit.group(1)) if hit else []
        html = read(page) + src
        missing = [i for i in ids if not re.search(r'id=\\?["\']%s\\?["\']' % re.escape(i), html)]
        T.check(f"{page}: every card its mode switch opens is on the page", not missing, missing)
T.check("the scan still finds pages with a switch", n >= 1, n)
T.check("lending shows no game switch", "playModes" not in read("lend.js") and "installModes" not in read("lend.js"))
T.done()
