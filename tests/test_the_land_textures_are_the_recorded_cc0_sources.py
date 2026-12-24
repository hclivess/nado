"""
Land's material textures (static/vendor/textures/) are exactly what tools/land_textures.py built from the recorded Poly
Haven originals, all CC0 1.0 (public domain): the pictures every player downloads are pinned, not just named.

  * SOURCE.txt states the licence and lists an original (Poly Haven URL + its published MD5) for every material's colour
    and normal map, and an output SHA-256 for every file in the folder — nothing unlisted, nothing missing;
  * every output's bytes hash to its line (an edit, a re-encode or a swapped file fails here);
  * the birches' bark is a silver birch's, from a public-domain photograph (tools/land_birch.py), pale near and far;
  * the tool's material table and the folder agree, and the page loads the ground's six from it.

Run: python3 tests/test_the_land_textures_are_the_recorded_cc0_sources.py
"""
import os  # ISOLATION FIRST (CLAUDE.md rule 4)
import _harness
_harness.isolate("nado-test-land-textures-")
import hashlib, importlib.util, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
_report = _harness.Report()
check = _report.check

D = os.path.join(ROOT, "static", "vendor", "textures")
src = open(os.path.join(D, "SOURCE.txt")).read()
spec = importlib.util.spec_from_file_location("land_textures", os.path.join(ROOT, "tools", "land_textures.py"))
TL = importlib.util.module_from_spec(spec)
# Pillow blocked while the table is read: the pre-push runner has none, and an import of it at module level refused a push
_pil = sys.modules.get("PIL", False); sys.modules["PIL"] = None
try:
    spec.loader.exec_module(TL); readable = True
except ImportError:
    readable = False
finally:
    sys.modules.pop("PIL") if _pil is False else sys.modules.__setitem__("PIL", _pil)
check("the tool's material table reads where Pillow is not installed", readable)
if not readable:
    _report.done()

land = open(os.path.join(ROOT, "static", "land.js")).read()
check("the licence is stated: Poly Haven, CC0 1.0", "CC0 1.0" in src and "polyhaven.com" in src)
originals = re.findall(r"^(https://dl\.polyhaven\.org/\S+) ([0-9a-f]{32})$", src, re.M)
check("an original (url + MD5) for every material's colour and normal map", len(originals) == 2 * len(TL.MATERIALS), len(originals))
pins = dict((f, h) for h, f in re.findall(r"^([0-9a-f]{64})  (\S+)$", src, re.M))
files = sorted(f for f in os.listdir(D) if f.endswith(".jpg"))
check("every file in the folder is pinned, and every pin is a file", sorted(pins) == files, (sorted(set(files) ^ set(pins))))
bad = [f for f in files if hashlib.sha256(open(os.path.join(D, f), "rb").read()).hexdigest() != pins.get(f)]
check("every texture's bytes are the recorded ones", not bad, bad)
# THE BIRCHES' BARK IS A BIRCH'S (2026-12-23): neither texture library has one, so it is made from a public-domain photograph
# by its own tool; until then the birches wore a dark willow, black poles in the wood
BIRCH = ["birch_col.jpg", "birch_nor.jpg"]
check("the birch bark's photograph is recorded: its address, its SHA-1, its author, public domain",
      re.search(r"^https://upload\.wikimedia\.org/\S+/Silver_Birch_Bark\.JPG sha1:[0-9a-f]{40}$", src, re.M) and "Rosser1954" in src and "Wikimedia Commons, public domain" in src)
far = re.search(r"birch_col ([0-9.]+) ([0-9.]+) ([0-9.]+)\)", land)
check("…and the far birches are baked in that pale skin's colour, not a dark one", far and min(map(float, far.groups())) > 0.2
      and f"TSL.vec3({', '.join(far.groups())})" in land, far and far.groups())
check("the tool's materials are exactly the folder's (and the birch, and the phone set)", sorted(BIRCH + [f"{k}_{t}.jpg" for k in TL.MATERIALS for t in ("col", "nor")] + TL.phone_files()) == files,
      sorted(set(files) ^ set(BIRCH + [f"{k}_{t}.jpg" for k in TL.MATERIALS for t in ("col", "nor")] + TL.phone_files())))
# THE PHONE SET (#139/#150): the ground at 512 px for a phone, made from the 1024 px outputs; a quarter of the bytes
ground = [k for k, (_, px) in TL.MATERIALS.items() if px > TL.PHONE_PX]
# (seven since 2026-11-25: "forest", a wood's floor of leaf litter, under the canopy — the trees were "2002 garbage" over a
# floor of the meadow's grass tinted green)
check("a 512 px copy of every map of the ground's seven, for phones", sorted(ground) == sorted(["grass", "dirt", "rock", "sand", "snow", "gravel", "forest"])
      and TL.phone_files() == sorted(f"{k}_{t}_512.jpg" for k in ground for t in ("col", "nor")))
def _px(f):  # a baseline/progressive JPEG's size from its SOF marker, without Pillow
    b = open(os.path.join(D, f), "rb").read(); i = 2
    while i < len(b):
        m, n = b[i + 1], int.from_bytes(b[i + 2:i + 4], "big")
        if m in (0xC0, 0xC1, 0xC2): return int.from_bytes(b[i + 7:i + 9], "big"), int.from_bytes(b[i + 5:i + 7], "big")
        i += 2 + n
    return None
check("…each 512 × 512, its 1024 px original beside it", all(_px(f) == (512, 512) and _px(f.replace("_512", "")) == (1024, 1024) for f in TL.phone_files()),
      [(f, _px(f)) for f in TL.phone_files()][:3])
big = sum(os.path.getsize(os.path.join(D, f.replace("_512", ""))) for f in TL.phone_files())
small = sum(os.path.getsize(os.path.join(D, f)) for f in TL.phone_files())
check(f"…a third of the bytes or less ({small / 1e6:.2f} MB against {big / 1e6:.2f})", small * 3 <= big)
check("the page loads the 512 px ground on a phone only, and every other material at its own size",
      'const file = PHONE && GROUND.includes(name.replace(/_(col|nor)$/, "")) ? name + "_512" : name;' in land
      and "/static/vendor/textures/${file}.jpg" in land)
check("the page loads the ground's six from here", all(f'"{k}"' in land for k in ("grass", "dirt", "rock", "sand", "snow", "gravel"))
      and "/static/vendor/textures/" in land)
_report.done()
