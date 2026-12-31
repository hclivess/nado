"""Chess, Pool, Scrapline and Hexholm pay the pot when the loser concedes or every player confirms, and refund the stakes
when somebody stays silent. The page says so before anyone stakes, in every language (#283, 2026-12-31): it used to say
"no one can ever be robbed", which is true of a player's own stake and reads as a promise about the prize.

INVARIANT: this wording goes only when a contract itself decides the winner.
"""
import json
import os
import re

import _harness

T = _harness.Report()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAMES = {"chess": "chess.safe4", "pool": "pool.safe4", "scrapline": "scrap.safe4", "hexholm": "hex.sub"}
TRUST = {"en": "people you trust", "cs": "kterým věří", "de": "denen du vertraust", "es": "gente de confianza",
         "pt": "pessoas de confiança", "fr": "gens de confiance", "it": "persone di cui ti fidi", "ru": "кому доверяете",
         "pl": "którym ufasz", "tr": "Güvendiğin kişilerle", "id": "orang yang kamu percaya", "vi": "người bạn tin tưởng",
         "zh": "你信任的人", "ja": "信頼できる人", "ko": "믿을 수 있는 사람", "ar": "مع من تثق بهم", "hi": "जिन पर आपको भरोसा है"}

for game, key in GAMES.items():
    tables = json.load(open(os.path.join(ROOT, "static", "i18n_games", game + ".json"), encoding="utf-8"))
    page = open(os.path.join(ROOT, "static", game + ".html"), encoding="utf-8").read()
    missing = [lang for lang, words in TRUST.items() if words.lower() not in tables[lang][key].lower()]
    T.check(f"{game}: all 17 languages say whose word the prize rests on", len(tables) == 17 and not missing, missing)
    T.check(f"{game}: the page carries the English text the table does", tables["en"][key] in page)
    T.check(f"{game}: nothing promises that nobody can be robbed", not re.search(r"\b(robbed|rob you)\b", page + json.dumps(tables["en"])))
for name in ("website/apps.html", "static/i18n_games/gameslobby.json"):
    text = open(os.path.join(ROOT, *name.split("/")), encoding="utf-8").read()
    T.check(f"{name}: the games list makes no such promise either", "rob you" not in text)
T.done("the four games say how a stake is paid")
