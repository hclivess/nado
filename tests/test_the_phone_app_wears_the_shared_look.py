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
T.check("every button is one of the two shared plates", len(buttons) == 7 and
        all(re.search(r'style="@style/Nado\.Button\.(Main|Quiet)"', b) for b in buttons), len(buttons))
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
T.done()
