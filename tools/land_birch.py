#!/usr/bin/env python3
"""Land's silver birch bark (static/vendor/textures/birch_col.jpg, birch_nor.jpg), from one public-domain photograph.

Neither of the two texture libraries Land uses (Poly Haven, ambientCG) has a birch: until 2026-12-23 the birches wore Poly Haven's
willow, a dark brown (mean 71, 59, 49 of 255), so a "silver birch: a tall, slender white trunk" (land-species.js) stood in
the wood as a near-black pole. This is a real one: its lenticels, its peeling white skin, its black patches.

  python3 tools/land_birch.py <Silver_Birch_Bark.JPG>

The trunk lies on its side in the photograph: the crop is turned upright, the light that falls off round the log is taken
out (each row of the photograph brought to one level), its edges are faded into each other so that it repeats, and the normal
map is read off the brightness (a slit and a patch are cut into the skin). Pins its two outputs in SOURCE.txt.
"""
import hashlib
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "static", "vendor", "textures")
URL = "https://upload.wikimedia.org/wikipedia/commons/f/f0/Silver_Birch_Bark.JPG"
SHA1 = "2f3348ed75534194f16440fc26e5939a4522129f"       # as Wikimedia Commons publishes it
CREDIT = "Silver Birch Bark, by Rosser1954 (Roger Griffith), Wikimedia Commons, public domain"
FILES = ("birch_col.jpg", "birch_nor.jpg")
HEAD = "# birch (tools/land_birch.py; url sha1, sha256  file)"
CROP, PX, QUALITY = (420, 290, 1960, 1130), 512, 82     # the log's lit face, without its dirty underside
SKIN = (186, 181, 171)                                  # the white skin (the upper quarter's level), of 255


def bark(path):
    """(colour, normal) images made of the photograph."""
    import numpy as np
    from PIL import Image, ImageFilter
    im = Image.open(path).convert("RGB").crop(CROP)
    a = np.asarray(im).astype(float)
    # one level for every row round the log: its skin (upper quarter), smoothed over the rows, so no patch counts as shade
    skin = np.percentile(a, 75, axis=1)               # a colour each: the underside's rust is evened out too
    k = np.exp(-0.5 * (np.arange(-240, 241) / 80.0) ** 2)
    skin = np.stack([np.convolve(np.pad(skin[:, c], 240, mode="edge"), k / k.sum(), "valid") for c in range(3)], 1)
    a = np.clip(a * (np.array(SKIN) / skin)[:, None, :], 0, 250)
    a = np.rot90(a)                                     # upright: along the log becomes up the trunk
    for axis in (0, 1):                                 # the last sixth faded into the first: it repeats both ways
        n = a.shape[axis] // 6
        a = np.moveaxis(a, axis, 0)
        w = np.linspace(0, 1, n)[:, None, None]
        w = w * w * (3 - 2 * w)
        a = np.concatenate([a[:n] * w + a[-n:] * (1 - w), a[n:-n]])
        a = np.moveaxis(a, 0, axis)
    col = Image.fromarray(a.astype("uint8")).resize((PX, PX), Image.LANCZOS)
    h = np.asarray(Image.fromarray(np.tile(np.asarray(col.convert("L")), (3, 3))).filter(ImageFilter.GaussianBlur(1.2))).astype(float)[PX:2 * PX, PX:2 * PX] / 255
    dx, dy = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 2.2, (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * 2.2
    n = np.stack([-dx, -dy, np.ones_like(h)], 2)        # OpenGL: green up
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return col, Image.fromarray(((n * 0.5 + 0.5) * 255).round().astype("uint8"))


def main():
    path = sys.argv[1]
    if hashlib.sha1(open(path, "rb").read(), usedforsecurity=False).hexdigest() != SHA1:   # a download check, not security
        raise SystemExit("the photograph does not match the SHA-1 Wikimedia Commons publishes")
    book = os.path.join(OUT, "SOURCE.txt")
    head, _, phone = open(book).read().partition("\n# phone")        # tools/land_textures.py's own section stays last
    lines = [HEAD, CREDIT, f"{URL} sha1:{SHA1}"]
    for name, im in zip(FILES, bark(path)):
        p = os.path.join(OUT, name)
        im.save(p, "JPEG", quality=QUALITY, optimize=True, progressive=True)
        lines.append(hashlib.sha256(open(p, "rb").read()).hexdigest() + "  " + name)
    open(book, "w").write(head.split("\n" + HEAD)[0].rstrip("\n") + "\n\n" + "\n".join(lines) + "\n" + ("\n# phone" + phone if phone else ""))


if __name__ == "__main__":
    main()
