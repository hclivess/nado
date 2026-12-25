import _harness
HOME = _harness.isolate("nado-wording-")   # BEFORE any nado import (CLAUDE.md rule 4)
"""NADO's words match what a device does (the operator, 2026-12-25). A registered phone, PC or hardware wallet computes
no mining work: it proves it is genuine, collects a share and can win block rewards by draw. Google Play bans apps that
mine on the phone, and a reviewer reads "phone-mineable" literally. So no text a person reads calls it mining, in any of
the 17 languages, and the places a reviewer reads first say openly that a registered phone can win block rewards."""
import glob, json, os, re

T = _harness.Report()
ROOT = _harness.ROOT
STEMS = {'en':r"\b(?:phone-)?min(?:er|ers|ing|ed|eable|es)\b|\bmine (?:NADO|from|with|crypto|on)\b|\b(?:you|to|can|cannot|that|and|Start) mine\b|Mine tab",
'cs':r"\bdolov|\bvytěž|\btěž(?!k|iš)|\bminer",
'de':r"\bmin(?:e|en|est|et|er|ern|ing|ings|te|bar)\b|schürf|\bmining",
'es':r"\bmin(?:as|ar|an|ando|ado|ada|ados|adas|ero|eros|era|ería|en|able|amos)\b|\bmina\b",
'pt':r"\bminer", 'fr':r"\bmin(?:ez|er|ent|age|eur|eurs|é|és|ée|ées|able|ables|e)\b",
'it':r"\bmin(?:a|i|are|ano|ato|ati|ata|ate|ing|er|abile|ando)\b",
'ru':r"майн|добыва|добыт|добыч", 'pl':r"wydob|\bkop(?:ie|ać|iesz|ani|aln|ark|ią|iąc|iemy)|górnic|górnik",
'tr':r"maden|\bkazıl", 'vi':r"\bđào\b(?! tạo)", 'id':r"[nt]ambang", 'hi':r"माइन|खनन", 'zh':r"挖|矿",
'ja':r"採掘|掘|マイニング|マイナー", 'ko':r"채굴", 'ar':r"تنقيب|عد[ًٌٍَُِّْ]*[ّ][ًٌٍَُِّْ]*ن|تعدين|معدن|المعدّن"}
# Texts that are about a real mine: a minefield, ore, a card's name; "rollup.mine" is the possessive.
REAL_MINE = re.compile(r"minelayer|prMinesBoom|^pets\.|^sov\.|^land\.|^hex\.|hexholm|trailpaws|"
                       r"autogame\.(tile_14|tiled_|evMined|actd_|fairBody)|games\.(pets|sovereign)\.blurb|^rollup\.mine$")
# Website texts that say NADO does NOT mine, or speak of another chain's miners.
DENIES = {"dev.sub", "badge.fair", "feat.fair.h3", "about.exp", "lin.farm", "lin.pow.f"}


def read(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


def hits(lang, text):
    return re.search(STEMS[lang], re.sub(r"<[^>]*>|\{[^}]*\}", " ", text), re.I)


def wallet_and_games():
    bad, seen = [], 0
    for f in glob.glob(os.path.join(ROOT, "static/i18n/*.json")) + glob.glob(os.path.join(ROOT, "static/i18n_games/*.json")):
        for lang, table in json.load(open(f, encoding="utf-8")).items():
            for k, v in table.items():
                seen += 1
                if not REAL_MINE.search(k) and hits(lang, v): bad.append((lang, k, v[:60]))
    T.check("no wallet or game text calls collecting mining, in 17 languages", not bad and seen > 50000, (seen, bad[:8]))


def website():
    m = re.search(r"__NADO_I18N__\s*=\s*", read("website/index.html"))
    table = json.JSONDecoder().raw_decode(read("website/index.html")[m.end():])[0]
    bad = [(l, k, v[:60]) for l, d in table.items() for k, v in d.items()
           if k not in DENIES and not (l == "ja" and k == "what.p") and hits(l, v)]
    T.check("no translated website text does either", not bad and len(table) == 16, bad[:8])
    # English lives in the pages themselves; only the meta text and the headings are pinned word by word.
    for p in ("website/index.html", "website/apps.html", "website/production.html", "website/emission.html",
              "forum/static/index.html", "README.md", "doc/whitepaper.md"):
        T.check(f"{p}: never 'mineable', never 'mine from a phone'",
                not re.search(r"mineable|minable|mine (NADO|from a phone|from your phone)|phone min(er|ing)", read(p), re.I))


def rewards_are_said():
    for p in ("README.md", "website/index.html", "doc/google-play-listing.md"):
        T.check(f"{p} says a registered phone can win block rewards",
                re.search(r"registered phone[^.]{0,60}can win block\s+rewards", read(p)))
    short = re.search(r"## Short description\n+(.+)\n", read("doc/google-play-listing.md")).group(1)
    T.check("the Play short description fits Google's 80 characters", len(short) <= 80, len(short))


def an_old_forum_is_renamed():
    """The forum's board was seeded as "Mining & Nodes"; a running forum takes the new title at its next start, its links
    (the slug) keep working, and a title the mods chose stays."""
    import sqlite3, subprocess, sys
    dbf = os.path.join(HOME, "forum.db")
    env = {**os.environ, "HOME": HOME, "FORUM_DB": dbf, "PYTHONPATH": ROOT + os.pathsep + os.path.join(ROOT, "forum")}
    start = lambda: subprocess.run([sys.executable, "-c", "import server; server.init_db()"], env=env, cwd=HOME, check=True, capture_output=True)
    def title(new=None):
        con = sqlite3.connect(dbf)
        if new: con.execute("UPDATE boards SET title=? WHERE slug='mining'", (new,)); con.commit()
        return con.execute("SELECT title FROM boards WHERE slug='mining'").fetchone()[0]
    start(); T.check("a new forum has the new board name", title() == "Collecting & Nodes", title())
    title("Mining & Nodes"); start(); T.check("an old forum takes it at its next start", title() == "Collecting & Nodes", title())
    title("Node help"); start(); T.check("a board the mods renamed stays", title() == "Node help", title())


def the_check_can_fail():
    T.check("the scan sees the old words", hits("en", "Start mining") and hits("en", "phone-mineable")
            and hits("cs", "Začít těžit") and hits("zh", "开始挖矿"))


T.run("wallet and games", wallet_and_games); T.run("website", website)
T.run("rewards", rewards_are_said); T.run("forum", an_old_forum_is_renamed); T.run("control", the_check_can_fail)
T.done()
