"""EVERY PAGE ACCEPTS THE ADDRESS THE WALLET SHOWS (a tester, 2026-12-18).

airdrop.nadochain.com tested the address field against /^ndo[a-z0-9]{45}$/ — the "ndo" format retired at alphanet-14 —
so it refused every real address before asking anyone, with "Enter your NADO address (it starts with ndo)". The tester
tried with and without "ndo" and could do neither. The wallet's own recipient tooltip said the same ("49 characters
starting with 'ndo'", "the last 4 characters are a checksum" — it is 8). Pinned, against protocol.py, not a copy of it:
  1. the airdrop page's address test, run in node exactly as the page runs it, accepts real addresses made the node's
     way (and the node's validate_address agrees) and refuses a mangled one;
  2. no page, script, website copy or translation (all 17 languages) tells anyone an address starts with "ndo", is 49
     characters long, or tests for that shape;
  3. the airdrop message and the recipient tooltip name the real length in every language.
Run: python3 tests/test_every_page_accepts_the_address_the_wallet_shows.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-page-address-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import glob, json, re, secrets, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT); sys.path.insert(0, os.path.join(ROOT, "tests"))
import _harness
_report = _harness.Report()
check = _report.check

from protocol import ADDRESS_LENGTH, ADDRESS_BODY, ADDRESS_CHECKSUM, ADDRESS_PREFIX
from ops.address_ops import make_checksum, validate_address


def real_address():
    body = ADDRESS_PREFIX + secrets.token_hex(ADDRESS_BODY // 2)
    return body + make_checksum(body, checksum_size=ADDRESS_CHECKSUM)


addrs = [real_address() for _ in range(32)]
check("the node's own addresses are what the page must take", all(validate_address(a) for a in addrs)
      and {len(a) for a in addrs} == {ADDRESS_LENGTH})

page = open(os.path.join(ROOT, "static/airdrop.html"), encoding="utf-8").read()
m = re.search(r"if \(!(/\^[^/]+\$/)\.test\(toAddr\(\)\)\)", page)
check("the airdrop page tests the address field with one regex literal", m is not None)
probe = addrs + [addrs[0].upper(), "ndo" + addrs[0][3:], addrs[0][:-1], addrs[0] + "0", "ndo" + secrets.token_hex(23)[:45]]
js = "const re=%s;const toAddr=(v)=>(v||'').trim().toLowerCase();" \
     "console.log(JSON.stringify(%s.map(a=>re.test(toAddr(a)))))" % (m.group(1), json.dumps(probe))
out = json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout)
check("the page, run as it runs, accepts every real address (and one typed in capitals)", all(out[:33]))
check("...and refuses the retired ndo form and a truncated or overlong one", not any(out[33:]))
check("the invariant is written at the site", "A NADO ADDRESS IS 50 HEX CHARACTERS" in page)

STALE = [re.compile(p, re.I) for p in (
    r"/\^ndo", r"starts? with ['\"‘“„«]?ndo\b", r"starting (with )?['\"‘“„«]?ndo\b", r"\b49[- ]?(char|znak|car|Zeich|сим)",
    r"placeholder=\"ndo")]
files = [f for pat in ("static/*.html", "static/*.js", "static/i18n/*.json", "static/i18n_games/*.json", "website/*.html")
         for f in glob.glob(os.path.join(ROOT, pat)) if not f.endswith("static/i18n.js")]
hits = []
for f in files:
    s = open(f, encoding="utf-8", errors="replace").read()
    for p in STALE:
        for mm in p.finditer(s):
            hits.append(f"{os.path.relpath(f, ROOT)}: {s[max(0, mm.start() - 30):mm.end() + 30]!r}")
check("no page, script, website copy or translation describes the retired ndo address", not hits, "\n".join(hits[:12]))

LANGS = {"en", "cs", "es", "pt", "fr", "de", "it", "ru", "zh", "ja", "ko", "ar", "hi", "tr", "id", "vi", "pl"}
for src, key in (("static/i18n/adc.json", "adc.rNado"), ("static/i18n/tip.json", "tip.recipient")):
    d = json.load(open(os.path.join(ROOT, src), encoding="utf-8"))
    check(f"{key}: in all 17 languages, each naming the real length and no prefix",
          set(d) == LANGS and all(str(ADDRESS_LENGTH) in d[L][key] and not re.search(r"\bndo\b", d[L][key], re.I) for L in d),
          [L for L in d if str(ADDRESS_LENGTH) not in d[L].get(key, "")])
_report.done()
