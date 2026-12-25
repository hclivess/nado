"""Draws the launcher icon's three layers into <out>/drawable, at build time (build.sh), as strings.py writes the strings.

An adaptive icon is 108x108 dp of which a phone shows the middle 72 in a shape of ITS choosing, and only a circle of 66
is never cut: the drop stays inside that circle, the engraving fills the rest. The plain drop on nothing that stood here
until 1.3.16 was put on a white plate by every launcher. The third layer is Android 13's themed icon, one colour."""
import math, os, sys
DROP = "M16,2 C16,2 5.5,14 5.5,19.5 A10.5,10.5 0 0 0 26.5,19.5 C26.5,14 16,2 16,2 Z"      # the site's drop (ic_drop.xml)
EYES = [(12.4, 19.6), (19.6, 19.6)]
SMILE = "M14.3,22.6 Q16,24.2 17.7,22.6"
HEAD = '<?xml version="1.0" encoding="utf-8"?>\n<!-- written by icon.py: edit that -->\n'
NS = 'xmlns:android="http://schemas.android.com/apk/res/android" xmlns:aapt="http://schemas.android.com/aapt"'


def dot(x, y, r): return f"M{x - r:.2f},{y} a{r},{r} 0 1 0 {2 * r},0 a{r},{r} 0 1 0 {-2 * r},0 Z"


def ring(c, r, a, k, phase, n=240):
    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n; q = r + a * math.cos(k * t + phase)
        pts.append(f"{c + q * math.cos(t):.2f},{c + q * math.sin(t):.2f}")
    return "M" + " L".join(pts) + " Z"


def rosette(c, bands, lines=6):
    """The banknote engraving of theme.css: bands of the same wave, each line a sixth of a period behind the last."""
    return [ring(c, (o + i) / 2, (o - i) / 2, k, 2 * math.pi * j / lines) for o, i, k in bands for j in range(lines)]


def linear(x1, y1, x2, y2, a, b):
    return (f'<aapt:attr name="android:fillColor"><gradient android:type="linear" android:startX="{x1}" android:startY="{y1}" '
            f'android:endX="{x2}" android:endY="{y2}" android:startColor="{a}" android:endColor="{b}"/></aapt:attr>')


def vector(size, view, body):
    return (f'{HEAD}<vector {NS} android:width="{size}dp" android:height="{size}dp" android:viewportWidth="{view}" '
            f'android:viewportHeight="{view}">\n{body}\n</vector>\n')


def drop():
    dark, ink = "#06211C", []
    ink.append(f'<path android:pathData="{DROP}">{linear(16, 2, 16, 30, "#5FF0D0", "#00AD93")}</path>')
    ink.append('<path android:pathData="M14.9,6.8 C11.6,11.2 8.3,16 8,19.4" android:strokeColor="#8CFFFFFF" android:strokeWidth="1.3" android:strokeLineCap="round"/>')
    for x, y in EYES:
        ink.append(f'<path android:pathData="{dot(x, y, 1.75)}" android:fillColor="{dark}"/>')
        ink.append(f'<path android:pathData="{dot(x + .6, y - .65, .55)}" android:fillColor="#FFFFFF"/>')
    ink.append(f'<path android:pathData="{SMILE}" android:strokeColor="{dark}" android:strokeWidth="1" android:strokeLineCap="round"/>')
    return "\n".join(ink)


SCALE = 1.7                                                       # 28 units tall -> 47.6 dp, inside the 66 dp circle
def placed(body): return f'<group android:translateX="{54 - 16 * SCALE:.2f}" android:translateY="{54 - 16.6 * SCALE:.2f}" android:scaleX="{SCALE}" android:scaleY="{SCALE}">\n{body}\n</group>'


def write(out):
    d = os.path.join(out, "drawable"); os.makedirs(d, exist_ok=True)
    save = lambda n, s: open(os.path.join(d, n + ".xml"), "w").write(s)
    plate = ('<path android:pathData="M0,0 H108 V108 H0 Z"><aapt:attr name="android:fillColor"><gradient android:type="radial" '
             'android:centerX="54" android:centerY="50" android:gradientRadius="60" android:startColor="#14463C" android:endColor="#07100E"/></aapt:attr></path>')
    lines = "\n".join(f'<path android:pathData="{p}" android:strokeColor="#5235D6B4" android:strokeWidth="0.4"/>'
                      for p in rosette(54, ((53, 38, 24), (39, 28, 16))))
    save("ic_launcher_bg", vector(108, 108, plate + "\n" + lines))
    save("ic_launcher_fg", vector(108, 108, placed(drop())))
    holes = DROP + "".join(" " + dot(x, y, 1.75) for x, y in EYES)
    save("ic_launcher_mono", vector(108, 108, placed(f'<path android:pathData="{holes}" android:fillType="evenOdd" android:fillColor="#FFFFFF"/>')))
    save("ic_face", vector(32, 32, drop()))                        # the same drop on the app's own screen


if __name__ == "__main__": write(sys.argv[1])
