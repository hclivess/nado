"""AN APP DOWNLOAD IS A BADGE PER SYSTEM, WITH ITS LOGO, AT READING SIZE (operator 2026-12-17: "is the app download well
presented in the wallet? no more supertiny text?" — "why not add like a real icon with the os on it? like every normal
sowftware" — "one for each applicable os, shiny badgy app icon to download").

Measured on the live wallet at 412 px: every word around a download was 12 px in --txt-faint (#5d6b7a, about 3:1 on the
card), and the "Renew by itself" offer was a line of inline links with no badge or button at all. Pinned from the source:
  1. every download is appBadges: one store-style badge per system that applies there, the system's own logo in its own
     colours (osLogo), "Download for" + the system's name, this device's first and ringed; no inline link list remains;
  2. each offer gets the systems that apply: a phone signs up with Android, a PC proves its chip with Windows or Linux,
     a renewer runs on all three;
  3. no app offer uses .small or .faint: its text is .dl-text (15 px, --txt-dim), a badge's name 19 px; a badge takes
     its own row on a phone's card (190 px basis) and never wraps its words;
  4. "Download for" is in all 17 languages.
The rendered result was walked on the live page at 412 px (Android and Windows user agents), no page error.
Run: python3 tests/test_an_app_download_is_a_badge_per_system_with_its_logo.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-dl-badge-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import json, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
import _harness
_report = _harness.Report()
check = _report.check


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


js, css, html, icons = src("static/interface.js"), src("static/interface.css"), src("static/interface.html"), src("static/icons.js")


def fn(name):
    s = js[js.index(f"function {name}("):]
    return s[:s.index("\n}\n")]


def rule(sel):
    m = re.search(re.escape(sel) + r"\s*\{([^}]*)\}", css)
    return m.group(1) if m else ""


# 1. the badge
b = fn("appBadges")
check("a badge per system: its own logo, 'Download for' and the name, this device's first and ringed",
      "osLogo(k, 30)" in b and 'i18("tray.dlFor", "Download for")' in b and "escapeHtml(name)" in b
      and '(k === mine ? " mine" : "")' in b and "(b[0] === mine) - (a[0] === mine)" in b)
check("every badge links its build and copies the address like any app link",
      "appHref(f)" in b and 'data-tray="\' + k' in b and "nado-apps.sha256" in b)
for k in ("windows", "android", "linux"):
    m = re.search(k + r": '(.*?)',\n", icons[icons.index("const OS_LOGO = {"):], re.S)
    check(f"the {k} logo is drawn in its own colours", m is not None and "#" in m.group(1) and "currentColor" not in m.group(1))
# 2026-12-19: the Windows badge was blank in settings: its gradient was found by id, the badges are drawn several times
# on one page, and url(#id) resolved to a copy in a hidden card. A logo must paint with plain fills only.
_logos = icons[icons.index("const OS_LOGO = {"):icons.index("export function osLogo(")]
check("no OS logo paints through an id (a repeated badge would resolve it to a hidden copy and draw nothing)",
      "url(#" not in _logos and " id=" not in _logos and "<defs" not in _logos)
check("no inline list of download links is left", "appLinks(" not in js)

# 2. the systems that apply
check("a phone signs up with the Android badge", 'appBadges(["android"])' in fn("renderMineFix"))
check("a PC proves its chip with the Windows and Linux badges",
      fn("renderMineFix").count('appBadges(["windows", "linux"])') == 1 and js.count('appBadges(["windows", "linux"])') == 2)
for f in ("renderTrayApps", "trayAgain", "renderSettingsApp"):
    check(f"{f}: a renewer, so every system", "appBadges()" in fn(f))
check("the renewers panel offers every system for another device", '"Add another device:")) + "</div>" + appBadges()' in js)

# 3. sizes
check(".dl-text is reading size in the dim colour", "font-size: 15px" in rule(".dl-text") and "var(--txt-dim)" in rule(".dl-text"))
check("a badge's name is 19 px, its first line 13 px, neither wraps",
      "font-size: 19px" in rule(".dl-badge b") and "nowrap" in rule(".dl-badge b")
      and "font-size: 13px" in rule(".dl-badge small") and "nowrap" in rule(".dl-badge small"))
check("a badge takes its own row on a phone's card", "flex: 1 1 190px" in rule(".dl-badge") and "flex-wrap: wrap" in rule(".dl-badges"))
for name in ("renderMineFix", "renderTrayApps", "trayAgain"):
    classes = " ".join(re.findall(r'class="([^"]*)"', fn(name)))
    check(f"{name}: no small or faint text", "small" not in classes.split() and "faint" not in classes.split())
check("the renewer card's heading is 16 px in the full text colour",
      "font-size: 16px" in rule(".dl-card > b") and "var(--txt)" in rule(".dl-card > b"))
check("the containers carry no small print of their own",
      '<div id="trayApps" style="margin-top:6px"></div>' in html and '<div class="dl-text" id="settingsApp"' in html)

# 4. languages
t = json.loads(src("static/i18n/tray.json"))
check("'Download for' is in all 17 languages", len(t) == 17 and all(t[l].get("tray.dlFor") for l in t))
_report.done()
