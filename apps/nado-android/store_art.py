"""Draws the two pictures the Google Play entry needs into <out>: icon.png (512x512) and feature.png (1024x500).

The shapes come from icon.py, so the store shows the icon the phone shows. Run it after a change there:
    python3 apps/nado-android/store_art.py apps/nado-android/store        (needs chromium-browser and ImageMagick)
Google rounds the icon's corners itself and refuses transparency in the feature graphic: both are drawn full-bleed."""
import os, subprocess, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from icon import DROP, EYES, SMILE, dot, rosette
FONT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "res/font/commissioner_bold.ttf")      # the app's own
DEFS = ('<defs><radialGradient id="p" gradientUnits="userSpaceOnUse" cx="54" cy="50" r="60"><stop stop-color="#14463C"/><stop offset="1" stop-color="#07100E"/></radialGradient>'
        '<linearGradient id="d" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#5FF0D0"/><stop offset="1" stop-color="#00AD93"/></linearGradient></defs>')


def drop(cx, cy, k):
    eyes = "".join(f'<path d="{dot(x, y, 1.75)}" fill="#06211C"/><path d="{dot(x + .6, y - .65, .55)}" fill="#fff"/>' for x, y in EYES)
    return (f'<g transform="translate({cx - 16 * k},{cy - 16.6 * k}) scale({k})"><path d="{DROP}" fill="url(#d)"/>'
            '<path d="M14.9,6.8 C11.6,11.2 8.3,16 8,19.4" stroke="#fff" stroke-opacity=".55" stroke-width="1.3" stroke-linecap="round" fill="none"/>'
            f'{eyes}<path d="{SMILE}" stroke="#06211C" stroke-linecap="round" fill="none"/></g>')


def waves(c, bands, w=.4, o=.32):
    return "".join(f'<path d="{p}" fill="none" stroke="#35D6B4" stroke-opacity="{o}" stroke-width="{w}"/>' for p in rosette(c, bands))


def icon():                                                       # the middle 72 of the adaptive icon's 108 units: what a phone shows
    return 512, 512, f'<svg viewBox="18 18 72 72" width="512" height="512">{DEFS}<path d="M0,0H108V108H0Z" fill="url(#p)"/>{waves(54, ((53, 38, 24), (39, 28, 16)))}{drop(54, 54, 1.7)}</svg>'


def feature():
    return 1024, 500, (f'<svg viewBox="0 0 1024 500" width="1024" height="500">{DEFS}<path d="M0,0H1024V500H0Z" fill="#07100E"/>'
        f'<g transform="translate(262,250) scale(9.6) translate(-54,-50)"><circle cx="54" cy="50" r="60" fill="url(#p)"/></g>'
        f'<g transform="translate(262,250) scale(4.4) translate(-54,-54)">{waves(54, ((53, 38, 24), (39, 28, 16)))}</g>{drop(262, 250, 8.6)}'
        '<text x="545" y="292" font-family="Commissioner" font-size="136" letter-spacing="2" fill="#F2FBF8">NADO</text></svg>')


def render(out):
    os.makedirs(out, exist_ok=True)
    for name, (w, h, svg) in (("icon", icon()), ("feature", feature())):
        with tempfile.TemporaryDirectory(dir=os.path.abspath(out)) as t:      # beside the output: a snap browser has its own /tmp
            page, raw = os.path.join(t, "p.html"), os.path.join(t, "r.png")
            with open(page, "w") as f:
                f.write(f'<style>@font-face{{font-family:Commissioner;src:url("file://{FONT}")}}*{{margin:0}}svg{{display:block}}</style>{svg}')
            subprocess.run(["chromium-browser", "--headless=new", "--no-sandbox", "--disable-gpu", "--allow-file-access-from-files", "--hide-scrollbars",
                            "--force-device-scale-factor=1", f"--window-size={w},{h + 200}", "--virtual-time-budget=3000", f"--screenshot={raw}", "file://" + page],
                           check=True, stderr=subprocess.DEVNULL, timeout=90)
            subprocess.run(["convert", raw, "-crop", f"{w}x{h}+0+0", "+repage", "-alpha", "off", "-strip", os.path.join(out, name + ".png")], check=True)


if __name__ == "__main__": render(sys.argv[1])
