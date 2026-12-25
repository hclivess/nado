"""The Android app wears the same look as the website: its colours are theme.css's default palette, value for value, its
screen names those colours instead of writing its own, its type is Commissioner, and every label can be read.

The app kept an older blue-grey palette after the website, wallet and SDK moved to the shared sheet (#254): nothing tied
the two together. A palette edit in theme.css now fails here until the app follows."""
import os
import re
import _harness

T = _harness.Report()
A = os.path.join(_harness.ROOT, "apps", "nado-android")
read = lambda *p: open(os.path.join(*p), encoding="utf-8").read()
css = read(_harness.ROOT, "static", "theme.css")
root = css[css.index(":root {"):]
root = root[:root.index("\n}")]
NAMES = {"bg": "bg", "panel": "bg-elev", "raised": "bg-elev2", "line": "border", "txt": "txt", "dim": "txt-dim",
         "faint": "txt-faint", "accent": "accent"}
app = dict(re.findall(r'<color name="(\w+)">(#[0-9a-fA-F]{6})</color>', read(A, "res", "values", "colors.xml")))
site = {a: re.search(r"--%s: (#[0-9a-f]{6})" % c, root).group(1) for a, c in NAMES.items()}
T.check("the app's palette is the website's", app == site, {k: (app.get(k), site[k]) for k in site if app.get(k) != site[k]})
layout = read(A, "res", "layout", "main.xml")
T.check("the screen writes no colour of its own", not re.findall(r'"#[0-9A-Fa-f]{6,8}"', layout))
buttons = re.findall(r"<Button .*?/>", layout, re.S)
T.check("every button is one of the shared plates or a row of the list", len(buttons) == 7 and
        all(re.search(r'style="@style/Nado\.Button\.(Main|Quiet|Row)"', b) for b in buttons), len(buttons))
T.check("the app opens in the shared theme", 'android:theme="@style/Nado"' in read(A, "AndroidManifest.xml"))
# The phone paints the top bar and every pop-up in its own grey unless the theme names their colours.
styles = read(A, "res", "values", "styles.xml")
item = lambda style, name: (re.search(r'<item name="android:%s">([^<]+)<' % name, re.search(
    r'<style name="%s".*?</style>' % re.escape(style), styles, re.S).group(0)) or [None, None])[1]
T.check("the top bar is the page's own colour", item("Nado", "colorPrimary") == "@color/bg")
T.check("every pop-up wears the shared look", item("Nado", "alertDialogTheme") == "@style/Nado.Dialog" and
        item("Nado.Dialog", "windowBackground") == "@drawable/dialog" and
        "@color/raised" in read(A, "res", "drawable", "dialog.xml"))
for n in ("commissioner", "commissioner_bold"):
    with open(os.path.join(A, "res", "font", n + ".ttf"), "rb") as f:
        T.check(f"{n} is a font Android can load", f.read(4) == b"\x00\x01\x00\x00")


def lum(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    c = [x / 12.92 if x <= .03928 else ((x + .055) / 1.055) ** 2.4 for x in c]
    return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]


for fg, bg, least in (("txt", "bg", 4.5), ("txt", "panel", 4.5), ("txt", "raised", 4.5), ("dim", "bg", 4.5), ("dim", "raised", 4.5), ("accent", "raised", 4.5), ("bg", "accent", 4.5), ("faint", "bg", 3)):
    a, b = sorted((lum(app[fg]), lum(app[bg])), reverse=True)
    T.check(f"{fg} on {bg} reads", (a + .05) / (b + .05) >= least, round((a + .05) / (b + .05), 2))

# THE ICON (the operator, 2026-12-25: the look and the icon were poor). Until 1.3.16 it was the bare drop, which every
# launcher put on a white plate. An adaptive icon has its own plate, and only the middle 66 of its 108 dp is never cut.
import json, sys
sys.path.insert(0, A)
import icon
out = _harness.own_tmp("nado-icon-")
icon.write(out)
drawn = {f: read(out, "drawable", f) for f in os.listdir(os.path.join(out, "drawable"))}
layers = set(re.findall(r'@drawable/(\w+)', read(A, "res", "mipmap-anydpi-v26", "ic_launcher.xml")))
T.check("the icon has a plate, a drop and a one-colour layer, all drawn", len(layers) == 3 and all(l + ".xml" in drawn for l in layers), layers)
T.check("the app and its launcher entry use it", 'android:icon="@mipmap/ic_launcher"' in read(A, "AndroidManifest.xml"))
T.check("the drop stays inside the circle no launcher cuts",
        max(((x - 16) ** 2 + (y - 16.6) ** 2) ** .5 for x, y in ((16, 2), (5.5, 19.5), (26.5, 19.5), (16, 30))) * icon.SCALE <= 33)
# MainActivity.headline() shows the part before the mark large and the rest under it: a language without the mark would
# put the whole sentence in the big type, and one with a long first part would fill the screen with it.
words = json.load(open(os.path.join(_harness.ROOT, "apps", "nado-tray", "i18n.json"), encoding="utf-8"))
auto = {l: d["auto"] for l, d in words.items() if "auto" in d}
T.check("every language's main line has a short first part", len(auto) == 17 and
        all(" \u00b7 " in s and len(s.split(" \u00b7 ")[0]) <= 24 for s in auto.values()), auto)
T.check("the ring is on the screen and drawn by the app", "com.nadochain.lease.Gauge" in layout and
        os.path.exists(os.path.join(A, "src", "com", "nadochain", "lease", "Gauge.java")))
# Seen on the emulator 2026-12-25: "every 12h 0m", and in Arabic the name NADO pushed away from its drop.
import subprocess
res = _harness.own_tmp("nado-strings-")
subprocess.run([sys.executable, os.path.join(A, "strings.py"), res], check=True)
def string(d, k): return re.search(f'name="{k}"[^>]*>([^<]*)<', read(res, d, "strings.xml")).group(1)
dirs = sorted(os.listdir(res))
T.check("a whole hour or day has its own short form in every language, with one number", len(dirs) == 17 and
        all(re.findall(r"%\d\$d", string(d, k)) == ["%1$d"] and string(d, k).strip() != "%1$d"
            for d in dirs for k in ("hOnly", "dOnly")), dirs)
chain = read(A, "src", "com", "nadochain", "lease", "Chain.java")
T.check("the app uses the short form when the rest is zero", "R.string.hOnly, h)" in chain and "R.string.dOnly, d)" in chain)
T.check("the name stays beside the drop in right-to-left languages", 'android:text="NADO" android:textAlignment="viewStart"' in layout)
T.done()
