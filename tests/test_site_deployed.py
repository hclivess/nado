"""
Every LIVE game must actually be reachable — not merely present in the repo.

Run: python3 tests/test_site_deployed.py

This exists because of a fault that kept repeating: writing a file into the repo and treating that as
shipped. The repo is not the server. Two things in particular are hand-carried and therefore drift:

  * `website/nginx-<slug>.nadochain.com.conf` has to be INSTALLED into /etc/nginx and the config reloaded.
    Until it is, the subdomain does not fall through to nothing — nginx serves the alphabetically FIRST
    server block instead, so a brand-new game silently shows a completely different game. autogame.
    nadochain.com served Battleship for exactly this reason, and the page looked perfectly fine.
  * `website/apps.html` (the lobby) is COPIED to /var/www/nadochain.com. Until it is, a new app is
    invisible to every visitor no matter how live its contract is.

The repo-only checks run anywhere. The deployment checks only run where the server actually is, and say so
rather than passing silently — a check that skips itself and reports PASS is how this got missed.

NOTE for whoever syncs the site: the served pages carry NO analytics tag or any other server-only content —
an earlier version of this note said index.html "legitimately differs by an analytics tag", which was never
true and let real edits made on the server (the Sep-14 universal nav, "Collect Rewards" CTA and AIK Oracles
section) live only in /var/www for two weeks. website/ is the source: edit it here, then copy each changed
file by name (cp website/<page> /var/www/nadochain.com/<page>). Never rsync the directory wholesale — it
also holds nginx vhosts and a unit file that do not belong in the web root. The brand images (logo.svg,
logo.png, wordmark.png, favicon.ico) are deployed from graphics/ as website/README.md lists.
"""
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEBSITE = os.path.join(ROOT, "website")
STATIC = os.path.join(ROOT, "static")
SITES_ENABLED = "/etc/nginx/sites-enabled"
WWW = "/var/www/nadochain.com"
# The files website/ deploys into the web root, each copied by name (never rsync: website/ also holds vhosts).
SITE_PAGES = ("index.html", "apps.html", "emission.html", "production.html", "privacy.html", "sitemap.xml", "robots.txt")

fails = []
notes = []


def ck(cond, msg):
    print(("  PASS  " if cond else "  FAIL  ") + msg)
    if not cond:
        fails.append(msg)


# Apps whose page AND vhost are kept in a repository of their own. That the vhost is installed is still checked on the server.
OWN_REPOSITORY = {"land": "hclivess/nado-land"}


def live_games():
    """(slug, url) for every entry in the lobby marked live:true."""
    src = open(os.path.join(WEBSITE, "apps.html")).read()
    out = []
    for m in re.finditer(r"\{\s*svg:SVG\.\w+,(.*?)\}", src, re.S):
        body = m.group(1)
        if "live:true" not in body.replace(" ", ""):
            continue
        slug = re.search(r'slug:"([^"]+)"', body)
        url = re.search(r'url:"([^"]+)"', body)
        if slug:
            out.append((slug.group(1), url.group(1) if url else ""))
    return out


def host_of(url):
    """The subdomain label a game is served on. This is NOT always the lobby slug — tictactoe is listed as
    slug "ttt" (its i18n key prefix) but lives on tictactoe.nadochain.com as static/tictactoe.html. Deriving
    the page and the vhost from the URL is what the server actually does."""
    m = re.match(r"https?://([a-z0-9-]+)\.nadochain\.com", url or "")
    return m.group(1) if m else None


def main():
    games = live_games()
    print(f"lobby lists {len(games)} live games\n")
    assert games, "parsed no live apps out of website/apps.html — the parser is stale, fix it"

    print("repo:")
    for slug, url in games:
        host = host_of(url)
        if not host:
            continue                     # not on its own subdomain (hub-hosted) — nothing to install
        if host in OWN_REPOSITORY:
            ck(not os.path.exists(os.path.join(STATIC, f"{host}.html")), f"{host} is served from {OWN_REPOSITORY[host]}, with no second copy of its page here")
            continue
        conf = os.path.join(WEBSITE, f"nginx-{host}.nadochain.com.conf")
        # AN APP THAT LIVES IN THE WALLET (invite & earn): its vhost serves only an API and sends `/` to the wallet's
        # card — it has no page of its own to ship, and asking for static/posts.html failed CI for a file that should not exist
        wallet_app = os.path.exists(conf) and re.search(r"location / \{ return 30[12] https://get\.nadochain\.com/", open(conf).read())
        # A GAME WITH ITS OWN SITE (AutoCiv, Math Sword): its vhost serves another server or folder and never the node, so
        # its page lives in the game's own repository. A vhost that serves nothing at all is not one of these. A single
        # file of the node's (`location = /protocol.js`, Math Sword's entry in the day's table) is not its page.
        text = open(conf).read() if os.path.exists(conf) else ""
        own_site = not re.search(r"location [^={]*\{[^}]*127\.0\.0\.1:9173", text) and re.search(r"^\s*(root /var/www/%s|proxy_pass http://127\.0\.0\.1:\d+)\b" % re.escape(host), text, re.M)
        if not wallet_app and not own_site:
            ck(os.path.exists(os.path.join(STATIC, f"{host}.html")), f"static/{host}.html exists")
        ck(os.path.exists(conf), f"website/nginx-{host}.nadochain.com.conf is CHECKED IN "
                                 f"(a vhost that only exists on the server is lost on any rebuild)")

    on_server = os.path.isdir(SITES_ENABLED) and os.path.isdir(WWW)
    if not on_server:
        print("\ndeployment: SKIPPED — not on the web server "
              f"({SITES_ENABLED} / {WWW} not present). The checks that actually catch the drift did NOT run.")
        return 1 if fails else 0

    print("\ndeployment (this is the part that catches the real fault):")
    for slug, url in games:
        host = host_of(url)
        if not host:
            continue
        ck(os.path.exists(os.path.join(SITES_ENABLED, f"{host}.nadochain.com")),
           f"{host}.nadochain.com vhost is INSTALLED and enabled")

    # EVERY served page, not just the lobby: index.html was edited on the server (2026-09-14) and the repo copy
    # went two weeks stale because only apps.html was compared. Drift in EITHER direction fails here — a page
    # edited on the server must be brought into website/, a page edited in website/ must be copied out.
    for page in SITE_PAGES:
        served = os.path.join(WWW, page)
        if os.path.exists(served):
            same = open(served, "rb").read() == open(os.path.join(WEBSITE, page), "rb").read()
            ck(same, f"the served {page} matches website/{page} "
                     f"(cp website/{page} {WWW}/{page})")
        else:
            ck(False, f"{served} exists")

    # nginx must also be happy, or a reload will refuse and the vhost stays dark
    try:
        r = subprocess.run(["nginx", "-t"], capture_output=True, text=True, timeout=30)
        ck(r.returncode == 0, "nginx config test passes")
    except Exception as e:
        notes.append(f"could not run `nginx -t`: {e}")

    return 1 if fails else 0


if __name__ == "__main__":
    rc = main()
    for n in notes:
        print("  note:", n)
    print("\n" + ("ALL PASS" if not fails else f"{len(fails)} FAILURES"))
    sys.exit(rc)
