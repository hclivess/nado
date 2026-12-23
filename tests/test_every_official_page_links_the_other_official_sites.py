import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-sitebar-")   # BEFORE anything else (CLAUDE.md rule 4)
"""Every official page links the other official sites, at the top, in the reader's language.

A tester, 2026-12-18: "make links between nadochain.com, get., airdrop. and the other official sites more
prominent — today they are only at the bottom". The fix is one strip built by the shared i18n runtime
(static/i18n/runtime.js.tmpl buildSiteBar), so every page that loads /static/i18n.js gets it, and the
website's own header (website/*.html) names the same sites. Pinned here:

  1. the runtime's SITES and the website header name the same sites (DEX and Airdrop included);
  2. every static page that loads i18n.js shows the strip with every site, marks the page it is on, and
     translates it (Polish);
  3. the strip never sits under a fixed or sticky element of the page (Land's full-screen header opts out
     with <meta name="nado-sitebar" content="off">);
  4. an iframe never gets a second strip.
"""
import glob, http.server, re, shutil, sys, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from _harness import Report

T = Report()
SITES = ["nadochain.com", "get.nadochain.com", "dex.nadochain.com", "airdrop.nadochain.com", "nadochain.com/apps",
         "forum.nadochain.com"]

rt = open(os.path.join(ROOT, "static/i18n/runtime.js.tmpl")).read()
T.check("1. the runtime strip names every official site",
        all(("https://" + s) in rt for s in SITES), [s for s in SITES if ("https://" + s) not in rt])
for f in ["website/index", "website/apps", "website/emission", "website/production", "forum/static/index"]:
    s = open(os.path.join(ROOT, f"{f}.html")).read()
    nav = s[s.index("<nav"):s.index("</nav>")]
    T.check(f"1. {f}.html opens with the same strip, naming every site", all(("https://" + x) in nav for x in SITES),
            [x for x in SITES if ("https://" + x) not in nav])
idx = open(os.path.join(ROOT, "website/index.html")).read()
T.check("1. the website's own dictionary translates the two new header links in every language",
        idx.count('"nav.dex":') == idx.count('"nav.apps":') and idx.count('"nav.airdrop":') == idx.count('"nav.apps":')
        and idx.count('"nav.apps":') >= 16)
T.check("3. a page can opt out, and Land does", 'nado-sitebar' in rt and
        '<meta name="nado-sitebar" content="off"' in open(os.path.join(ROOT, "static/land.html")).read())

chrome = shutil.which("chromium-browser") or shutil.which("google-chrome") or shutil.which("chromium")
try:
    from selenium import webdriver
    from selenium.webdriver.chrome.options import Options
except Exception:
    webdriver = None
if not chrome or webdriver is None:
    print("SKIP  2-4. no headless Chromium/selenium here: the pages were not rendered")
    T.done()


class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def log_message(s, *a): pass


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{srv.server_address[1]}"
o = Options(); o.binary_location = chrome
for a in ["--headless=new", "--no-sandbox", "--disable-gpu", "--window-size=412,900"]:
    o.add_argument(a)
d = webdriver.Chrome(options=o)
STRIP = """var n=document.getElementById('nadoSiteBar'); if(!n) return null;
var b=n.getBoundingClientRect().bottom, hits=[];
document.querySelectorAll('body *').forEach(function(e){ if(n.contains(e)) return; var cs=getComputedStyle(e);
 if((cs.position=='fixed'||cs.position=='sticky')&&cs.display!='none'&&cs.visibility!='hidden'){var r=e.getBoundingClientRect();
 if(r.height>0&&r.width>0&&r.top<b&&r.bottom>0) hits.push(e.id||e.tagName);}});
return {links:[...n.querySelectorAll('a')].map(a=>[a.href,a.textContent,a.hasAttribute('aria-current')]),
        under:hits, count:document.querySelectorAll('#nadoSiteBar').length};"""
try:
    pages = sorted(p for p in glob.glob(os.path.join(ROOT, "static/*.html")) if "/static/i18n.js" in open(p).read())
    T.check("2. there are pages to walk", len(pages) >= 20, len(pages))
    for p in pages:
        name = os.path.basename(p)
        off = '<meta name="nado-sitebar" content="off"' in open(p).read()
        d.get(f"{base}/static/{name}"); time.sleep(2)
        r = d.execute_script(STRIP)
        if off:
            T.check(f"3. {name} opted out and shows no strip", r is None, r)
            continue
        if not T.check(f"2. {name} shows the sites strip", r is not None and r["count"] == 1, r):
            continue
        hrefs = [h for h, _, _ in r["links"]]
        T.check(f"2. {name}'s strip links every official site",
                all(any(h.rstrip("/") == "https://" + s for h in hrefs) for s in SITES), hrefs)
        here = [h for h, _, c in r["links"] if c]
        want = {"dex.html": "https://dex.nadochain.com", "airdrop.html": "https://airdrop.nadochain.com"}.get(name)
        if want:
            T.check(f"2. {name}'s strip marks the page it is on", [h.rstrip("/") for h in here] == [want], here)
        T.check(f"3. nothing fixed or sticky on {name} sits over the strip", r["under"] == [], r["under"])
    d.get(f"{base}/static/dex.html"); time.sleep(2)
    d.execute_script("try{NADO_i18n.setLang('pl')}catch(e){}"); time.sleep(0.5)
    txt = d.execute_script("return [...document.querySelectorAll('#nadoSiteBar a')].map(a=>a.textContent)")
    T.check("2. the strip speaks the reader's language (Polish)", "Portfel" in txt and "Aplikacje" in txt, txt)
    d.get("about:blank")
    d.execute_script(f"var f=document.createElement('iframe');f.src='{base}/static/dex.html';document.body.appendChild(f)")
    time.sleep(3)
    d.switch_to.frame(0)
    T.check("4. a page inside an iframe gets no strip",
            d.execute_script("return !document.getElementById('nadoSiteBar')"))
finally:
    d.quit(); srv.shutdown()
T.done()
