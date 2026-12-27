"""THE CHIP HELPER SIGNS ONLY WITH ITS OWN IDENTITY FILE, AND ONLY FROM THE USER'S CONFIG FOLDER.

The enrolment signs its own messages with a throwaway identity it makes for itself (CLAUDE.md rule 8: a wallet key is
never read). Until 2026-12-18 a `nado-identity.json` found BESIDE THE PROGRAM was adopted as that signer and moved into
the config folder. Whoever could drop a file into the download folder then chose the signing key, and a wallet key file
that happened to carry the name would have been read and moved. Pinned here (2026-12-18 app review):
  1. the loader reads exactly one path, the config folder's; nothing beside the executable, no legacy fallback;
  2. a file there is used only when it is the helper's own format: its seed derives the address it names;
  3. a file that is not the helper's is left untouched and named, never overwritten with a new identity;
  4. the crate's own test (own_identity over the helper's file, a bare seed, another address, junk) passes when cargo is here.
Run: python3 tests/test_the_chip_helper_signs_only_with_its_own_identity_file_from_the_config_folder.py
"""
import os
import shutil
import _harness
_harness.isolate("nado-test-chip-identity-")
import re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


enrol = open(os.path.join(ROOT, "apps", "nado-tpm-attest", "src", "enrol.rs"), encoding="utf-8").read()
code = enrol[:enrol.find("#[cfg(test)]")] if "#[cfg(test)]" in enrol else enrol
m = re.search(r"\nfn load_or_create_identity\(.*?\n\}\n", code, re.S)
body = m.group(0) if m else ""
ok(bool(body), "the identity loader is found")

# 1
ok("current_exe" not in body and "legacy" not in body, "the loader never looks beside the program")
ok("legacy_identity_path" not in code and "identity_paths" not in code, "no legacy path is left to read from")
ok(body.count("config_identity_path()") >= 2, "the config folder is where it is read from and written to")

# 2
own = re.search(r"\nfn own_identity\(.*?\n\}\n", code, re.S)
ob = own.group(0) if own else ""
ok(bool(ob) and "own_identity(&path)" in body, "a found file goes through own_identity")
ok('v.get("address")' in ob and "keys.address" in ob, "own_identity requires the named address to be the seed's own")

# 3
none_arm = body[body.find("None =>"):] if "None =>" in body else ""
ok(bool(none_arm) and "Err(" in none_arm[:400], "a file that is not the helper's stops the run instead of being replaced")
ok("remove_file" not in body, "nothing the loader finds is ever deleted or moved")

# 4
cargo = shutil.which("cargo") or next((c for c in ("/root/.cargo/bin/cargo",) if os.path.exists(c)), None)
if cargo:
    env = dict(os.environ, CARGO_HOME=os.environ.get("CARGO_HOME", "/root/.cargo"), RUSTUP_HOME=os.environ.get("RUSTUP_HOME", "/root/.rustup"),
               CARGO_TARGET_DIR=os.path.join(os.environ["HOME"], "target"))
    # the second: a drive without hard links (exFAT, redirected AppData) ended every enrolment until 2026-12-27
    for name, says in (("only_the_apps_own_identity_file", "the crate's identity test passes"),
                       ("a_drive_without_hard_links_still_keeps_the_identity", "a drive without hard links keeps the identity too")):
        r = subprocess.run([cargo, "test", "--release", "--quiet", "--lib", name],
                           cwd=os.path.join(ROOT, "apps", "nado-tpm-attest"), capture_output=True, text=True, env=env)
        ok(r.returncode == 0 and "1 passed" in r.stdout, says + ("" if r.returncode == 0 else ": " + (r.stdout + r.stderr)[-600:]))
else:
    print("  skip the crate's tests: no cargo here")
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
