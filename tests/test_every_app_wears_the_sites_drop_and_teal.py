"""The site, the Android app and the tray app wear one teal and one drop.

The tray kept the old brighter teal (#00C9A7) and a straight-sided drop after the site and the Android app had changed
(#254): each file states the colour for itself, so only a comparison notices.
"""
import os
import re

import _harness

T = _harness.Report()


def read(path):
    return open(os.path.join(_harness.ROOT, path), encoding="utf-8").read()


def theme(name):
    return re.search(rf"--{name}:\s*(#[0-9a-fA-F]{{6}})", read("static/theme.css")).group(1).lower()


def rust(name):
    body = re.search(rf"const {name}: \[u8; 3\] = \[([^\]]+)\]", read("apps/nado-renew/res/drop.rs")).group(1)
    return "#" + "".join(f"{int(v, 16):02x}" for v in body.split(","))


android = read("apps/nado-android/res/drawable/ic_drop.xml")
tray = read("apps/nado-tray/src/main.rs")
drop = read("apps/nado-renew/res/drop.rs")
T.check("the tray's drop is the site's accent", rust("DROP_TEAL") == theme("accent"), rust("DROP_TEAL"))
T.check("the resting drop is the site's quiet text colour", rust("DROP_QUIET") == theme("txt-dim"), rust("DROP_QUIET"))
T.check("the Android drop is the site's accent", theme("accent") in android.lower())
T.check("both apps draw the same outline", "C16,2 5.5,14 5.5,19.5" in android and "control points (16, 2) and (5.5, 14)" in drop)
T.check("both apps put the eyes at the same height", "M12,18" in android and drop.count("y - 18.0") == 2)
T.check("the tray takes its colours from the drawing, never from a copy", "DROP_QUIET" in tray and "0xc9" not in tray)
old = "00c9" + "a7"
stale = [f"{folder}/{name}" for folder in ("static", "website") for name in sorted(os.listdir(os.path.join(_harness.ROOT, folder)))
         if name.endswith((".html", ".js", ".css", ".svg")) and name != "pets-genes.js" and old in read(f"{folder}/{name}").lower()]
T.check("no page, icon or drawing keeps the old teal (the bright one is --accent-2)", not stale, stale)
T.done()
