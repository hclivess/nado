#!/usr/bin/env python3
"""Build Land's leaf atlas (static/vendor/leaves/leaves.png) from PHOTO SCANS, all CC0 1.0 (public domain).

  tile 0  broadleaf  a leafy branch end: ambientCG LeafSet009 (an ovate, serrated, pointed leaf, hazel-like)
  tile 1  birch      the same leaves narrower, hung on finer twigs
  tile 2  conifer    a flat fir branch laid from Poly Haven fir_tree_01's photographed sprays, its base at the tile's top

THE LEAVES MUST READ AS LEAVES (2026-12-23, photographed inside a wood): the first scanned clusters laid every leaf flat on,
upright to the viewer, 14-34 px across and random along the wood; a hazel leaf is nearly as wide as long, so a crown read as
stacks of green coins. A leaf in a crown is seen TILTED, hangs from its twig by its stem, alternates left and right and points
toward the twig's tip. The conifer's spray was still painted strokes, one solid feather with zigzag bands; it is now the
photographed sprays, needles and gaps and all.

WOOD IS PAINTED IN UNWARMED COLOUR: the page multiplies the atlas by LEAF_WARM (land.js; red x 3.8), so a brown twig rendered
bright red. TWIG below is the brown divided by that tint; keep it so if LEAF_WARM changes.

  python3 -I tools/land_leaves.py <dir holding LeafSet009_1K-JPG_{Color,Opacity}.jpg and fir_tree_01_twig_{diff,alpha}_2k.png>

SOURCE.txt records the originals' URLs and MD5s and the output's SHA-256;
tests/test_a_crowns_leaves_are_photo_scans_not_painted_shapes.mjs pins them and the page's use.
"""
import hashlib
import math
import os
import random
import sys

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "static", "vendor", "leaves")
LEAF = "https://ambientcg.com/get?file=LeafSet009_1K-JPG.zip"
FIR = "https://dl.polyhaven.org/file/ph-assets/Models/png/2k/fir_tree_01/"
FILES = ("LeafSet009_1K-JPG_Color.jpg", "LeafSet009_1K-JPG_Opacity.jpg", "fir_tree_01_twig_diff_2k.png", "fir_tree_01_twig_alpha_2k.png")
T, UP = 512, 2                              # one atlas tile (land.js paintLeaves), laid out UP times larger and reduced
N = T * UP
WARM = (3.8, 1.1, 1.5)                      # land.js LEAF_WARM


def linear(v):
    v = np.asarray(v, float) / 255
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def srgb(v):
    v = np.clip(v, 0, 1)
    return np.where(v <= 0.0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - 0.055) * 255


TWIG = tuple(int(round(float(x))) for x in srgb(linear((74, 56, 38)) / np.array(WARM)))


def blobs(colour, opacity, smallest, margin=0):
    """The scan's separate pieces as RGBA crops: the opacity map's connected blobs, those touching the margin left out."""
    col, op = np.asarray(Image.open(colour).convert("RGB")), np.asarray(Image.open(opacity).convert("L"))
    lab, _ = ndimage.label(op >= 100, structure=np.ones((3, 3)))
    out = []
    for i, (ys, xs) in enumerate(ndimage.find_objects(lab), 1):
        mine = lab[ys, xs] == i
        if mine.sum() < smallest or min(xs.start, ys.start) < margin or max(xs.stop, ys.stop) > op.shape[0] - margin:
            continue
        a = np.where(ndimage.binary_dilation(mine, iterations=2), op[ys, xs], 0).astype(np.uint8)
        out.append(Image.fromarray(np.dstack([col[ys, xs], a]), "RGBA"))
    return out


def tinted(pieces, target):
    """The pieces scaled per channel, in linear light, so their mean colour is `target` (sRGB): the page's crown light (LEAF_LIT,
    LEAF_WARM, the far cards' bake) was set against the painted clusters' colour, so the scans take that mean and keep their
    own detail. (The pieces, not the laid tile: scaled with it, the twigs turned teal.)"""
    a = [np.asarray(p, float) for p in pieces]
    total = sum((linear(p[..., :3]) * p[..., 3:]).sum((0, 1)) for p in a) / sum(p[..., 3].sum() for p in a)
    return [Image.fromarray(np.dstack([srgb(linear(p[..., :3]) * linear(target) / total), p[..., 3]]).round().astype(np.uint8), "RGBA") for p in a]


def lay(tile, piece, stem, angle, length, squeeze, light, shade=0):
    """Lay a scanned piece (stem down) on the tile: its stem at `stem`, its tip along `angle` (screen, y down), `length` px
    long, its width squeezed (a leaf seen tilted), its light scaled. `shade`: how much of the light it takes from what lies
    under it, a soft shadow a little below it and wider than it."""
    w, h = max(2, int(piece.width * length / piece.height * squeeze)), max(2, int(length))
    p = piece.convert("RGBa").resize((w, h), Image.LANCZOS)
    r = p.rotate(-math.degrees(angle) - 90, resample=Image.BICUBIC, expand=True).convert("RGBA")
    a = r.getchannel("A")
    r = r.convert("RGB").point(lambda v: min(255, int(v * light)))
    r.putalpha(a)
    x, y = stem[0] + math.cos(angle) * h / 2 - r.width / 2, stem[1] + math.sin(angle) * h / 2 - r.height / 2
    full = Image.new("RGBA", tile.size, (0, 0, 0, 0))
    full.paste(r, (int(x), int(y)))
    if shade:
        m, soft = 12 * UP, 3.5 * UP
        box = (int(x) - m, int(y) - m, int(x) + r.width + m, int(y) + r.height + m)
        cast = full.getchannel("A").crop(box).filter(ImageFilter.GaussianBlur(soft))
        cast = ImageChops.offset(cast, 0, 4 * UP).point(lambda v: 255 - int(v * shade))
        under = tile.crop(box)
        dark = ImageChops.multiply(under.convert("RGB"), Image.merge("RGB", (cast,) * 3))
        dark.putalpha(under.getchannel("A"))
        tile.paste(dark, box[:2])
    tile.alpha_composite(full)


BACK = 0.62                                 # the hindmost layer's light, of the front one's


def cluster(leaves, rng, twigs, size, narrow, step, layers):
    """A branch end seen from outside: twigs of uneven length from the heart, side shoots on them, and leaves hung by their
    stems alternately left and right, pointing toward the twig's tip, each tilted its own way. `layers` of it, back to front.

    A CARD MUST HAVE DEPTH (2026-12-23, photographed inside a wood): two full layers at 0.87 and 1.0 of the light filled the
    card to one even mat, and a crown read as sheets of leaf-print cloth. The back layers are dense and in shade (BACK of the
    light), the front ones have fewer twigs and full light, and a leaf shades those under it, so shoots stand off the dark."""
    tile, c = Image.new("RGBA", (N, N), (0, 0, 0, 0)), N / 2
    for layer in range(layers):
        front = layer / max(1, layers - 1)
        spots, d, count = [], ImageDraw.Draw(tile), round(twigs * (1 - 0.35 * front))
        for k in range(count):
            a, ln = (k + rng.random() * 0.8) / count * math.tau + layer, N * (0.24 + rng.random() * 0.19)
            wood = [(c, c, a, ln, 4)]
            for f in (0.3, 0.5, 0.7, 0.86):
                b = a + (0.5 + rng.random() * 0.5) * (1 if rng.random() < 0.5 else -1)
                wood.append((c + math.cos(a) * ln * f, c + math.sin(a) * ln * f, b, N * (0.08 + rng.random() * 0.1) * (1.15 - f * 0.4), 3))
            for x, y, b, sl, w in wood:
                d.line([(x, y), (x + math.cos(b) * sl, y + math.sin(b) * sl)], fill=TWIG + (255,), width=w)
                s, side = step * rng.random(), 1
                while s < sl:
                    spots.append((x + math.cos(b) * s, y + math.sin(b) * s, b + side * (0.55 + rng.random() * 0.55)))
                    s, side = s + step * (0.7 + rng.random() * 0.6), -side
                spots.append((x + math.cos(b) * sl, y + math.sin(b) * sl, b))
        rng.shuffle(spots)
        for x, y, b in spots:
            ln = size[0] + rng.random() * (size[1] - size[0])
            lay(tile, rng.choice(leaves), (x, y), b, ln, narrow * (0.45 + 0.55 * rng.random()), (BACK + (1 - BACK) * front) * (0.86 + rng.random() * 0.26), 0.32)
    return tile


def held(tile, target):
    """The laid tile's light scaled as one so its mean is the target's again: the shade inside it moves light from the depth
    to the front, and the page's crown light and far bake keep the mean they were set against."""
    a = np.asarray(tile, float)
    lin, al = linear(a[..., :3]), a[..., 3:] / 255
    y = np.array([0.2126, 0.7152, 0.0722])
    gain = (linear(target) @ y) / (((lin * al).sum((0, 1)) / al.sum()) @ y)
    return Image.fromarray(np.dstack([srgb(lin * gain), a[..., 3]]).round().astype(np.uint8), "RGBA")


def branch(sprays, rng):
    """A flat fir branch, base at the tile's top (v = 0), tip at its foot: side sprays in pairs off the middle twig, longest a
    third of the way out, a darker layer under a lighter one."""
    tile, c = Image.new("RGBA", (N, N), (0, 0, 0, 0)), N / 2
    full = [s for s in sprays if s.height > 500]
    for light, shift in ((0.66, 0.0), (1.0, 0.5)):
        d = ImageDraw.Draw(tile)
        d.line([(c, 0), (c, N * 0.7)], fill=TWIG + (255,), width=9)
        for i in range(11):
            f = (i + shift) / 11
            reach = N * 0.5 * math.sin(math.pi * min(1, f * 0.86 + 0.2)) ** 0.7
            for sg in (-1, 1):
                a = math.pi / 2 + sg * (0.8 + rng.random() * 0.4)
                lay(tile, rng.choice(full), (c, N * (f * 0.84 + rng.random() * 0.03)), a, reach * (0.85 + rng.random() * 0.3), 0.78 + rng.random() * 0.2, light * (0.88 + rng.random() * 0.24))
        for i in range(7):                  # and short ones along the twig itself, which otherwise stood bare
            lay(tile, rng.choice(full), (c, N * (i + shift) / 10), math.pi / 2 + (rng.random() - 0.5) * 0.7, N * 0.24, 0.8, light * (0.9 + rng.random() * 0.2))
        lay(tile, full[0], (c, N * 0.66), math.pi / 2, N * 0.33, 0.9, light)
    # (inside its own tile, clear of the palm's)
    a = np.asarray(tile).copy()
    a[:, :6 * UP, 3] = a[:, -6 * UP:, 3] = a[-6 * UP:, :, 3] = 0
    return Image.fromarray(a, "RGBA")


def finish(tile):
    """Reduce the tile to T in linear light, the colour weighted by its coverage. (Colour to 5 bits, coverage to 4: a third off
    the file, unseen under a leaf's own grain.)"""
    a = np.asarray(tile, float)
    al = a[..., 3:] / 255
    box = lambda v: v.reshape(T, UP, T, UP, -1).mean((1, 3))
    A = box(al)
    rgb = np.where(A > 0.02, srgb(box(linear(a[..., :3]) * al) / np.maximum(A, 1e-6)), 0)
    return Image.fromarray(np.dstack([np.minimum(255, (rgb / 8).round() * 8), (A * 15).round() * 17]).astype(np.uint8), "RGBA")


# The mean colour of each tile's leaves, sRGB, BEFORE the page's warm tint: broadleaf the painted clusters' (what LEAF_WARM was
# measured against). Birch and conifer are chosen by what the tint makes of them (2026-12-23): the painted birch (87, 136, 37)
# came out orange, red over green, and the painted needles (32, 62, 42) grey; these come out a light green, red 0.9 of green,
# and the dark green of a spruce, red 0.64 of green as the reference forest's (44, 56, 30).
TARGET = {"broadleaf": (50, 103, 40), "birch": (66, 130, 42), "conifer": (24, 63, 32)}


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    src = [os.path.join(sys.argv[1], f) for f in FILES]
    leaves, sprays = blobs(src[0], src[1], 2000), blobs(src[2], src[3], 6000, margin=60)
    if len(leaves) != 6 or len(sprays) != 7:
        sys.exit(f"found {len(leaves)} leaves and {len(sprays)} fir sprays in the scans, expected 6 and 7")
    rng = random.Random(20261223)
    # AT THEIR TRUE SIZE: a broadleaf card is ~1.6 m across (land-species card x CARD_SCALE), 3 mm a texel, a birch's ~0.8 m,
    # 1.6 mm: a 9-14 cm hazel or oak leaf is 30-46 texels, a birch's 4-7 cm 26-42 (sizes below are x UP)
    tiles = [finish(held(cluster(tinted(leaves, TARGET["broadleaf"]), rng, 9, (64, 96), 0.8, 21, 3), TARGET["broadleaf"])),
             finish(held(cluster(tinted(leaves, TARGET["birch"]), rng, 9, (52, 80), 0.72, 18, 3), TARGET["birch"])),
             finish(branch(tinted(sprays, TARGET["conifer"]), rng))]
    atlas = Image.new("RGBA", (len(tiles) * T, T))
    for i, t in enumerate(tiles):
        atlas.paste(t, (i * T, 0))
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, "leaves.png")
    atlas.save(path, optimize=True)
    with open(os.path.join(OUT, "SOURCE.txt"), "w") as f:
        f.write("Land's leaf atlas: photo scans, CC0 1.0 Universal (public domain), from ambientCG (https://ambientcg.com) and\n")
        f.write("Poly Haven (https://polyhaven.com). Built by tools/land_leaves.py: the leaves and sprays cut out by their opacity.\n")
        f.write(f"LeafSet009 ({LEAF}): the broadleaf and birch tiles.\n")
        f.write(f"fir_tree_01 twig ({FIR}): the conifer tile.\n\n# originals (file md5)\n")
        for p in src:                       # (as both sites publish them, to identify the download: not security)
            f.write(f"{os.path.basename(p)} {hashlib.md5(open(p, 'rb').read(), usedforsecurity=False).hexdigest()}\n")
        f.write(f"\n# outputs (file sha256)\nleaves.png {hashlib.sha256(open(path, 'rb').read()).hexdigest()}\n")
    print(f"{path}: {os.path.getsize(path)} bytes, covered " + " ".join(f"{(np.asarray(t)[..., 3] > 107).mean():.2f}" for t in tiles))


if __name__ == "__main__":
    main()
