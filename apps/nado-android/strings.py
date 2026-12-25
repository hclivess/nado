"""Writes res/values*/strings.xml from apps/nado-tray/i18n.json — ONE table of the 17 languages for the desktop tray and
the Android app, so the two never say different things. {t}/{a} -> %1$s and a second text ({u} or {e}, never both) -> %2$s;
{d}/{h}/{m} -> positional integers."""
import json, os, sys
from xml.sax.saxutils import escape
here = os.path.dirname(os.path.abspath(__file__))
T = json.load(open(os.path.join(here, "..", "nado-tray", "i18n.json")))
DIR = {"en": "values", "id": "values-in"}          # Android's resource name for Indonesian is still "in"
ARGS = {"dh": ("{d}", "{h}"), "hm": ("{h}", "{m}"), "m": ("{m}",), "hOnly": ("{h}",), "dOnly": ("{d}",), "allowPending": ("{b}",)}
def fmt(k, s):
    for i, a in enumerate(ARGS.get(k, ())): s = s.replace(a, f"%{i+1}$d")
    s = s.replace("{t}", "%1$s").replace("{v}", "%1$s").replace("{u}", "%2$s").replace("{e}", "%2$s").replace("{a}", "%1$s")
    return escape(s).replace("'", "\\'").replace('"', '\\"').replace("\n", "\\n")   # aapt2 folds a raw newline to a space
out = sys.argv[1]
for lang, words in T.items():
    # a whole hour or day drops its zero ("12h", not "12h 0m"): the first half of the same phrase, so no 18th wording
    words = {**words, "hOnly": words["hm"].split("{m}")[0].strip(), "dOnly": words["dh"].split("{h}")[0].strip()}
    d = os.path.join(out, DIR.get(lang, "values-" + lang)); os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "strings.xml"), "w") as f:
        f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n')
        for k, v in sorted(words.items()): f.write(f'  <string name="{k}" formatted="true">{fmt(k, v)}</string>\n')
        f.write("</resources>\n")
