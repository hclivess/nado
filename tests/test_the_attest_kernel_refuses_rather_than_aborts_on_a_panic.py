"""THE ATTEST KERNEL REFUSES RATHER THAN ABORTS ON A PANIC — one malformed statement is never a remote kill.

native/attest parses bytes that arrive from the network (x509-parser, der-parser, ciborium on a submitted attestation,
assertion or endorsement chain). A panic that crosses the C ABI aborts the whole node process, so a parser panic on one
crafted statement would take down every node that validated it (2026-12-18 audit, F1). Pinned:
  1. every JSON entry point (nado_attest_verify, nado_attest_assert, nado_ek_verify) runs its parse under guarded(),
     and nado_ek_public under catch_unwind;
  2. a panic is a REFUSAL verdict ({"ok": false}), never -1: -1 raises AttestKernelUnavailable in ops/attest_native.py,
     which means "this machine has no kernel", not "these bytes are refused";
  3. the release profile does not set panic = "abort" (that would make catch_unwind a no-op);
  4. the crate's own unit test proves a panic under guarded() comes back as {"ok": false} (cargo, when present);
  5. the built kernel answers malformed bytes on every entry point with a refusal, not a crash.
Run: python3 tests/test_the_attest_kernel_refuses_rather_than_aborts_on_a_panic.py
"""
import os, tempfile
import pwd
# the toolchains live under the ACCOUNT's home: the suite runner (scripts/run_tests.sh, the pre-push hook) has already
# given this process a throwaway HOME, so ~ would name a home with no rustup in it
_REAL_HOME = pwd.getpwuid(os.getuid()).pw_dir
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-attest-panic-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
CRATE = os.path.join(ROOT, "native", "attest")

passed = failed = 0


def ok(c, m, detail=""):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m + (f"\n       {detail}" if detail and not c else ""))


src = open(os.path.join(CRATE, "src", "lib.rs"), encoding="utf-8").read()


def body(name):
    m = re.search(r'pub extern "C" fn ' + name + r'\b.*?\n}\n', src, re.S)
    b = m.group(0) if m else ""
    # an export may hand its whole body to one shared function (the plain and the strict chain rule, 2026-12-19,
    # protocol ATTEST_CHAIN_STRICT_HEIGHT): follow it, so the guard is checked where the parse actually happens
    for shared in ("attest_verify_c", "ek_verify_c"):
        if shared + "(" in b and "guarded(" not in b:
            m2 = re.search(r'\nfn ' + shared + r'\(.*?\n}\n', src, re.S)
            b += m2.group(0) if m2 else ""
    return b


for fn in ("nado_attest_verify", "nado_attest_verify_strict", "nado_attest_assert", "nado_ek_verify",
           "nado_ek_verify_strict"):
    b = body(fn)
    ok("guarded(" in b, f"1. {fn} parses under guarded()")
ok("catch_unwind" in body("nado_ek_public"), "1. nado_ek_public parses under catch_unwind")
g = re.search(r"fn guarded\(.*?\n}\n", src, re.S)
ok(g is not None and "catch_unwind" in g.group(0) and '\\"ok\\":false' in g.group(0),
   "2. guarded() turns a panic into an {\"ok\": false} verdict, not -1")

cargo = open(os.path.join(CRATE, "Cargo.toml"), encoding="utf-8").read()
ok(not re.search(r'^\s*panic\s*=\s*"abort"', cargo, re.M), '3. the release profile does not set panic = "abort"')

env = dict(os.environ, RUSTUP_HOME=os.environ.get("RUSTUP_HOME", os.path.join(_REAL_HOME, ".rustup")),
           CARGO_HOME=os.environ.get("CARGO_HOME", os.path.join(_REAL_HOME, ".cargo")))
cargo_bin = shutil.which("cargo") or os.path.join(env["CARGO_HOME"], "bin", "cargo")
if os.path.exists(cargo_bin):
    r = subprocess.run([cargo_bin, "test", "--release", "--lib", "guarded"], cwd=CRATE, capture_output=True, text=True,
                       timeout=1800, env=env)
    ok(r.returncode == 0 and "a_panic_under_an_entry_point_is_a_refusal_not_an_abort ... ok" in r.stdout,
       "4. cargo: a panic under guarded() is a refusal", (r.stdout + r.stderr)[-600:])
    # re-audit F7 (2026-12-18): nado_ek_verify used to verify a truncated roots/chain blob as its prefix
    ok("a_truncated_roots_or_chain_blob_is_refused_not_read_as_its_prefix ... ok" in r.stdout,
       "4b. cargo: a (len || DER) blob that does not parse exactly is refused whole, not read as its prefix",
       (r.stdout + r.stderr)[-600:])
else:
    print("  SKIP 4. no cargo on this machine")

try:
    from ops import attest_native as A
    A._load()
    have = True
except Exception as e:  # noqa: BLE001 — a machine without the built kernel
    print(f"  SKIP 5. the kernel is not built here: {e}")
    have = False
if have:
    junk = [b"", b"\x00", b"\xa1" * 64, b"\x30\x82\xff\xff" + b"\x00" * 32, os.urandom(512)]
    for j in junk:
        v = A.verify(j, b"{}", b"c" * 32, 1_700_000_000, roots=[], rp_ids=["nadochain.com"])
        ok(isinstance(v, dict) and v.get("ok") is False, f"5. verify refuses {len(j)} malformed bytes", repr(v)[:200])
        v = A.verify_ek([j], 1_700_000_000, roots=[j])
        ok(isinstance(v, dict) and v.get("ok") is False, f"5. verify_ek refuses {len(j)} malformed bytes", repr(v)[:200])
    v = A.verify_assertion(b"\xa1\x01", b"\x00" * 37, b"{}", b"c" * 32, b"\x30\x00") \
        if hasattr(A, "verify_assertion") else None
    if v is not None:
        ok(isinstance(v, dict) and v.get("ok") is False, "5. the assertion check refuses malformed bytes", repr(v)[:200])

print(f"\n{passed} passed, {failed} failed")
print("ALL PASS" if failed == 0 else "FAILURES")
sys.exit(1 if failed else 0)
