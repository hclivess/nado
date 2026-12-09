"""Runs research/sigproof's Rust tests for the tests/test_*sigproof* / signature-proof tests, OUTSIDE the checkout.

The crate is copied (src/, Cargo.toml, and Cargo.lock.pinned as Cargo.lock) into a temp dir and its tests run there
`--locked`, so a test never writes into native/ (this checkout may be the live node) and always builds the PINNED
dependency set. Target dirs live under $NADO_SIGPROOF_TEST_TARGET (default: a cache dir under the real HOME, which
the caller captures BEFORE it assigns a throwaway HOME), so reruns are incremental.

Toolchains, as tests/_stwo_js_build.py: the verifier half and the native tests on `cargo +stable`, the prover on
nightly-2026-01-15 (the toolchain Stwo's prover is pinned to). A missing toolchain returns None and the caller prints
SKIP; a toolchain that exists but fails is a failure.
"""
import glob
import os
import shutil
import subprocess
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CRATE = os.path.join(ROOT, "research", "sigproof")
NIGHTLY = "nightly-2026-01-15"


def _source():
    d = tempfile.mkdtemp(prefix="nado-sigproof-src-")
    shutil.copytree(os.path.join(CRATE, "src"), os.path.join(d, "src"))
    shutil.copy(os.path.join(CRATE, "Cargo.toml"), d)
    shutil.copy(os.path.join(CRATE, "Cargo.lock.pinned"), os.path.join(d, "Cargo.lock"))
    return d


def cargo_test(real_home, prover, args=(), timeout=3600):
    """`cargo test --release --locked [--features prover] <args>` -> (ok, output) or None when the toolchain is
    missing. `prover` selects nightly + the prover feature; otherwise stable and the native tests only."""
    rustup_home = os.environ.get("RUSTUP_HOME") or os.path.join(real_home, ".rustup")
    cargo_home = os.environ.get("CARGO_HOME") or os.path.join(real_home, ".cargo")
    target = os.environ.get("NADO_SIGPROOF_TEST_TARGET") or os.path.join(real_home, ".cache", "nado-sigproof-target")
    env = dict(os.environ, RUSTUP_HOME=rustup_home, CARGO_HOME=cargo_home, CARGO_BUILD_JOBS="4",
               CARGO_TARGET_DIR=os.path.join(target, "prover" if prover else "stable"))
    if prover:
        bins = sorted(glob.glob(os.path.join(rustup_home, "toolchains", NIGHTLY + "-*", "bin")))
        if not bins or not os.access(os.path.join(bins[0], "cargo"), os.X_OK):
            return None
        cmd = [os.path.join(bins[0], "cargo"), "test", "--release", "--locked", "--features", "prover"]
        env["PATH"] = bins[0] + os.pathsep + env.get("PATH", "")
        env["RUSTC"] = os.path.join(bins[0], "rustc")
    else:
        cargo = shutil.which("cargo") or os.path.join(cargo_home, "bin", "cargo")
        if not os.access(cargo, os.X_OK):
            return None
        if subprocess.run([cargo, "+stable", "--version"], capture_output=True, env=env).returncode != 0:
            return None
        cmd = [cargo, "+stable", "test", "--release", "--locked"]
    src = _source()
    try:
        r = subprocess.run(cmd + list(args), cwd=src, capture_output=True, text=True, timeout=timeout, env=env)
        return r.returncode == 0, r.stdout + r.stderr
    finally:
        shutil.rmtree(src, ignore_errors=True)


def passed(log, name):
    """True when the cargo output reports test `name` (a substring of its path) as ok."""
    return any(line.startswith("test ") and name in line and line.rstrip().endswith("... ok") for line in log.splitlines())
