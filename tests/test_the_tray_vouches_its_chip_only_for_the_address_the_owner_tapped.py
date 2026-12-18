"""THE TRAY VOUCHES ITS CHIP ONLY FOR THE ADDRESS THE OWNER TAPPED.

The tray adopts an address from the clipboard while it has none saved, and anything can write a clipboard: a web page on a
click, or an address the owner copied to pay someone. A chip run that started by itself on that address certified this
PC's TPM for it, and the ek guard (a chip stays with its live identity) then kept the owner from moving the chip back.
Before a binding there is no allowed renew key to prove the address is the owner's, so the owner's tap is the proof.
Pinned here:
  1. start_chip runs from exactly two places: the chip menu item's tap, and the Retry of a run that tap started;
  2. the chip button names the address it vouches for, in all 17 languages, with the {a} placeholder;
  3. no "chip-tried" one-shot flag remains (it existed only to start the run by itself);
  4. a clipboard address is only a suggestion: it is saved (and so wins every later start) only on the owner's tap of the
     chip button or Allow, never when it is merely seen, and the chip button names the WHOLE address, not a head and tail
     a ground address could match (audit 2026-12-17);
  5. the owner SAYS it is their wallet (audit 2026-12-18): the first tap only turns the line into "is {a} your own
     wallet? tap again" (chipSure, all 17 languages, with {a}); the run starts on a second tap for the same address within
     CHIP_SURE_SECS (chip_sure_tap, pinned by the tray's own unit test the_chip_starts_on_the_second_tap_for_the_same_address).
Run: python3 tests/test_the_tray_vouches_its_chip_only_for_the_address_the_owner_tapped.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-tray-tap-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import json, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


tray = open(os.path.join(ROOT, "apps/nado-tray/src/main.rs"), encoding="utf-8").read()
calls = [m.start() for m in re.finditer(r"\bstart_chip\(", tray)]
lines = [tray[tray.rfind("\n", 0, i) + 1:tray.find("\n", i)] for i in calls]
ok(len(lines) == 2, f"start_chip is called from exactly two places (found {len(lines)})")
ok(any("Chip::Retry" in tray[tray.rfind("\n", 0, tray.rfind("\n", 0, i)):i] or "Instant::now() >= at" in l
       for i, l in zip(calls, lines)), "one is the Retry of a run already started")
tap = tray.find("ev.id == chip_item.id()")
ok(tap != -1 and any(0 < i - tap < 900 for i in calls), "the other is the chip menu item's tap")
ok("chip_tried" not in tray and "chip-tried" not in tray, "no one-shot flag that started a run by itself")
ok('w.t("chipBtn", &[("a", a.clone())])' in tray and "short_addr" not in tray,
   "the chip button is labelled with the whole address it vouches for")
cb = tray[tray.index("fn clipboard_addr()"):]
cb = cb[:cb.index("\n}")]
ok("save_addr" not in cb, "reading the clipboard saves nothing")
saves = [m.start() for m in re.finditer(r"nr::save_addr\(", tray)]
taps = [tray.find("ev.id == chip_item.id()"), tray.find("ev.id == allow.id()")]
ok(len(saves) == 2 and all(any(0 < s - t < 700 for t in taps) for s in saves),
   f"the address is saved only inside the chip and Allow taps ({len(saves)} saves)")

# (5) the first tap asks; the start sits behind chip_sure_tap
body = tray[tap:tray.find("} else if ev.id ==", tap)]
gate = body.find("if chip_sure_tap(")
ok(gate != -1 and gate < body.find("start_chip(") and body.find("start_chip(") < body.find("} else {", gate),
   "(5) the tap starts a run only inside the chip_sure_tap branch")
ok('w.t("chipSure"' in body[body.find("} else {", gate):], "(5) otherwise the tap turns the line into the question")
ok("fn the_chip_starts_on_the_second_tap_for_the_same_address" in tray, "(5) the tray's unit test pins chip_sure_tap")

# the served 2.3.10 was built before (4); a fix that is not in the served build does not exist for its users
ver = re.search(r'^version = "([\d.]+)"', open(os.path.join(ROOT, "apps/nado-tray/Cargo.toml")).read(), re.M).group(1)
ok(tuple(map(int, ver.split("."))) >= (2, 3, 19), f"(5) ships as tray 2.3.19 or later ({ver})")

words = json.load(open(os.path.join(ROOT, "apps/nado-tray/i18n.json"), encoding="utf-8"))
ok(len(words) == 17, f"17 languages ({len(words)})")
missing = [l for l, t in words.items() if "{a}" not in t.get("chipBtn", "") or "{a}" not in t.get("chipSure", "")]
ok(not missing, f"every language's chip button and its question carry the address placeholder (missing: {missing})")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
