"""ONLY THE CHIP STEP RUNS AS ADMINISTRATOR, AND IT WRITES ONLY TO ITS PIPE.

Windows refuses TPM2_ActivateCredential to a user who is not an administrator (TBS answers 0x80280400 on a default
install). A tester's PC finished its chip enrolment on 2026-12-18 only once the whole tray was started "as
administrator", which nobody would find by themselves and which runs far more than the one command as admin. From tray
2.3.21 the enrolment asks Windows once and opens the challenges in an elevated copy of the same exe. What that copy may
do is the whole security argument, so it is pinned here:
  1. the child is dispatched on the FIRST line of both mains, before any words, config, TLS agent, key or log;
  2. the child's code reaches no network, no file, no config and no key: its only output is `ok <hex>` / `err <reason>`
     written to a pipe the parent created (one instance, first-instance only, local clients only), opened at
     identification level so the parent can never act with the elevated token;
  3. only the blocked-command code asks for elevation, the rows cross in the consensus (sorted) order, and a declined
     prompt is the owner's answer: the tray never retries it into another prompt;
  4. the step has a menu line in all 17 languages; the crate's own unit tests pass.
Run: python3 tests/test_only_the_chip_step_runs_as_administrator_and_it_writes_only_to_its_pipe.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-chip-elevate-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import json, re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


read = lambda *p: open(os.path.join(ROOT, *p), encoding="utf-8").read()
el = read("apps", "nado-tpm-attest", "src", "elevate.rs")
enrol = read("apps", "nado-tpm-attest", "src", "enrol.rs")
tray = read("apps", "nado-tray", "src", "main.rs")
helper = read("apps", "nado-tpm-attest", "src", "main.rs")


def body(src, sig):
    a = src.index(sig)
    i, d = src.index("{", a), 0
    for j in range(i, len(src)):
        d += {"{": 1, "}": -1}.get(src[j], 0)
        if d == 0:
            return src[i:j + 1]
    raise ValueError(sig)


def code(s):
    return "\n".join(l for l in s.splitlines() if not l.strip().startswith("//"))


# 1. first line of both mains
for name, src, call in (("the tray", tray, "nr::attest::elevate::child_main("), ("the helper", helper, "nado_tpm_attest::elevate::child_main(")):
    first = code(body(src, "fn main()")).strip("{} \n").splitlines()[0]
    ok(call in first and "std::process::exit" in first, f"{name}'s main dispatches the elevated child before anything else")

# 2. what the child can reach
child = code(body(el, "pub fn child_main("))
forbidden = ["std::fs", "std::net", "File::", "ureq", "Relay", "config", "Keys", "load_or_create", "keys.dat",
             "println!", "eprintln!", "log_to_file", "env::var", "Command::"]
hit = [f for f in forbidden if f in child]
ok(not hit, f"the child touches no file, network, config, key or console{': ' + repr(hit) if hit else ''}")
calls = set(re.findall(r"(?<![\w:])([A-Za-z_][\w]*(?:::[A-Za-z_][\w]*)*)\s*\(", child))
allowed = {"get", "map", "parse_child_args", "crate::chip::open", "Vec::new", "extend_from_slice", "activate_credential_for",
           "Ok", "Some", "Err", "sys::write_pipe", "sys::system32_only", "reply", "as_bytes", "cfg", "not", "if", "for", "match", "Result", "let"}
extra = sorted(c for c in calls if c not in allowed)
ok(not extra, f"the child calls only argument parsing, the chip, and the pipe write{': ' + repr(extra) if extra else ''}")
ok(not re.search(r"std::(fs|net|process::Command)|reqwest|ureq|TcpStream", code(el)),
   "the whole elevate module reaches no file, socket or subprocess other than the one prompt")
ok(el.count("ShellExecuteExW(") == 2 and '"runas"' in el and "current_exe()" in el,
   "the only process it starts is this same exe, through Windows' own prompt")
ok("FILE_FLAG_FIRST_PIPE_INSTANCE" in code(body(el, "pub fn run_elevated(")) and "PIPE_REJECT_REMOTE_CLIENTS" in code(body(el, "pub fn run_elevated(")),
   "the pipe is first-instance only and refuses remote clients")
ok(re.search(r"PIPE_REJECT_REMOTE_CLIENTS,\s*1,", el) is not None, "the pipe has exactly one instance")
wp = code(body(el, "pub fn write_pipe("))
ok("SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION" in wp, "the child opens the pipe at identification level (no impersonation)")
ok("1 << 20" in code(body(el, "pub fn run_elevated(")), "the parent reads at most 1 MB from the pipe")
# the arguments: bounded, hex only, and a malformed one ends the child before the chip is opened
pa = code(body(el, "pub fn parse_child_args("))
ok("MAX_ROWS" in pa and "MAX_FIELD" in pa and "pipe_name_ok" in pa and "1000" in pa,
   "the child's arguments are bounded (rows, field size, pipe name, attempt)")
ok(child.index("parse_child_args") < child.index("crate::chip::open"), "arguments are checked before the chip is opened")

# 3. when it asks, and what it sends
aa = code(body(enrol, "fn activate_all("))
ok("rows.sort_by(" in aa and aa.index("rows.sort_by(") < aa.index("activate_elevated"),
   "the rows go to the child in the consensus (sorted) order")
ok("crate::elevate::blocked_for_user(&e)" in aa and "#[cfg(windows)]" in aa, "only the blocked-command error, on Windows, asks for elevation")
ok('fn blocked_for_user(e: &str) -> bool { e.contains("0x80280400") }' in el, "the blocked-command error is TBS's 0x80280400 and nothing else")
retry = re.search(r"Err\(e\) if chip_read && chip_retries < CHIP_RETRY\.len\(\)([^=]*)=>", tray)
ok(retry is not None and "!e.contains(nr::attest::elevate::DECLINED)" in retry.group(1),
   "a declined prompt is never retried into another prompt")
ok("DECLINED" in code(body(el, "pub fn run_elevated(")), "a prompt that did not run ends with the DECLINED words")

# 4. the menu line, in every language
ok("step(Step::Elevating)" in aa, "the enrolment says it is asking")
ok("Step::Elevating => w.t(\"chipStepElevate\"" in tray, "the tray has a line for it")
T = json.loads(read("apps", "nado-tray", "i18n.json"))
miss = [l for l in T if not T[l].get("chipStepElevate")]
ok(len(T) == 17 and not miss, f"chipStepElevate is in all 17 languages{': ' + repr(miss) if miss else ''}")

# 5. the elevated copy loads no DLL from the download folder (2026-12-19 review of 2.3.21: the served exe's
#    DependentLoadFlags was 0, so a crypt32/secur32/bcryptprimitives.dll planted in Downloads loaded before main —
#    and, once the owner said Yes, as administrator)
for crate in ("nado-tray", "nado-tpm-attest"):
    b = read("apps", crate, "build.rs")
    ok('Ok("msvc")' in b and "cargo:rustc-link-arg-bins=/DEPENDENTLOADFLAG:0x800" in b,
       f"{crate}'s static imports are linked to load from System32 only")
cm = code(body(el, "pub fn child_main("))
ok("sys::system32_only();" in cm and cm.index("sys::system32_only();") < cm.index("CHILD_ARG"),
   "every start of either exe pins later DLL loads to System32 before it does anything else")
ok("SetDefaultDllDirectories(crate::win::LOAD_LIBRARY_SEARCH_SYSTEM32)" in el, "the pin is System32 and nothing wider")

cargo = shutil.which("cargo") or next((c for c in ("/root/.cargo/bin/cargo",) if os.path.exists(c)), None)
if cargo:
    env = dict(os.environ, CARGO_HOME=os.environ.get("CARGO_HOME", "/root/.cargo"), RUSTUP_HOME=os.environ.get("RUSTUP_HOME", "/root/.rustup"),
               CARGO_TARGET_DIR=os.path.join(os.environ["HOME"], "target"))
    r = subprocess.run([cargo, "test", "--release", "--quiet", "--lib", "elevate"], cwd=os.path.join(ROOT, "apps", "nado-tpm-attest"),
                       capture_output=True, text=True, env=env)
    ok(r.returncode == 0 and "4 passed" in r.stdout, "the elevate module's own tests pass" + ("" if r.returncode == 0 else ": " + (r.stdout + r.stderr)[-600:]))
else:
    print("  skip the crate's tests: no cargo here")
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
