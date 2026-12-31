"""A WINDOWS NOTIFICATION FROM THE DESKTOP APP SHOWS NADO'S DROP (2026-12-31).

It came up named NADO with an empty space where the icon belongs: the registered icon was an .ico file.
  1. the app registers a PNG, the form Microsoft documents for IconUri;
  2. the PNG the app writes is a sound one, checksums included, and holds exactly the drop.
Run: python3 tests/test_the_desktop_apps_notifications_carry_the_drop_as_a_png.py
"""
import os
import shutil
import struct
import subprocess
import sys
import zlib

import _harness
HOME = _harness.isolate("nado-test-tray-icon-")
ROOT = _harness.ROOT
T = _harness.Report()

code = open(os.path.join(ROOT, "apps", "nado-tray", "src", "main.rs"), encoding="utf-8").read()
T.check("the registered icon is the PNG the app writes",
        'let icon = nr::dir().join("nado.png");' in code and "fs::write(&icon, png_file(96))" in code
        and 'set_value("IconUri", &icon.display()' in code)

rustc = shutil.which("rustc") or next((c for c in ("/root/.cargo/bin/rustc",) if os.path.exists(c)), None)
if rustc:
    src, exe = os.path.join(HOME, "icon.rs"), os.path.join(HOME, "icon")
    drop = os.path.join(ROOT, "apps", "nado-renew", "res", "drop.rs")
    with open(src, "w", encoding="utf-8") as f:
        f.write(f'include!("{drop}");\nfn main() {{ std::fs::write("icon.png", png_file(96)).unwrap(); '
                'std::fs::write("icon.raw", drop_rgba(96)).unwrap(); }\n')
    env = dict(os.environ, RUSTUP_HOME=os.environ.get("RUSTUP_HOME", "/root/.rustup"))
    r = subprocess.run([rustc, "--edition", "2021", "-O", "-o", exe, src], capture_output=True, text=True, env=env)
    T.check("the drawing builds", r.returncode == 0, r.stderr[-600:])
    subprocess.run([exe], cwd=HOME, check=True)
    png, raw = (open(os.path.join(HOME, n), "rb").read() for n in ("icon.png", "icon.raw"))
    T.check("it starts as a PNG", png[:8] == b"\x89PNG\r\n\x1a\n")
    at, parts, sound = 8, {}, True
    while at < len(png):
        size, = struct.unpack(">I", png[at:at + 4])
        kind, body = png[at + 4:at + 8], png[at + 8:at + 8 + size]
        sound &= struct.unpack(">I", png[at + 8 + size:at + 12 + size])[0] == zlib.crc32(kind + body)
        parts[kind], at = body, at + 12 + size
    T.check("every part's checksum holds", sound and list(parts) == [b"IHDR", b"IDAT", b"IEND"])
    T.check("96 x 96 with transparency", parts[b"IHDR"] == struct.pack(">IIBBBBB", 96, 96, 8, 6, 0, 0, 0))
    rows = zlib.decompress(parts[b"IDAT"])
    T.check("the pixels are the drop's", b"".join(rows[y * 385 + 1:(y + 1) * 385] for y in range(96)) == raw and any(raw))
else:
    print("  skip drawing the icon: no rustc here")
sys.exit(T.done())
