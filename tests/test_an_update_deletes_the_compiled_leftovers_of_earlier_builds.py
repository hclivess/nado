"""
Cargo keeps every compiled dependency of every earlier build (#259: 12 copies of one library, 1.7 GB on the relay).
After a successful build the updater deletes those the build did not name (ops/self_update._trim_build_output), in both
of cargo's layouts, and nothing else: not the finished library, not the crate's own output, nothing on a failed build
or one whose messages name no dependency.
"""
import json
import os
import stat
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from tests import _harness

os.environ["HOME"] = _harness.isolate("nado-test-trim-")
HOME = os.environ["HOME"]
T = _harness.Report()
from ops import self_update as SU

NOW, OLD = "a" * 16, "b" * 16


def put(root, rel):
    p = os.path.join(root, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, "w").write("x" * 100)
    return p


def tree(name):
    c = os.path.join(HOME, "repo", "native", name)
    R = "target/release/"
    return c, {
        "used": [put(c, R + f"deps/libdep-{NOW}.rlib"), put(c, R + f"build/dep/{NOW}/out/libdep-{NOW}.rmeta")],
        "own": [put(c, R + f"deps/lib{name}-{OLD}.so"), put(c, R + f"lib{name}.so"), put(c, "src/lib.rs"),
                put(c, R + "deps/notes.txt"), put(c, R + f"build/dep/{OLD}/out/generated.rs"),
                put(c, f"target/debug/deps/libdep-{OLD}.rlib")],
        "stale": [put(c, R + f"deps/libdep-{OLD}.rlib"), put(c, R + f"deps/dep-{OLD}.d"),
                  put(c, R + f"build/dep/{OLD}/out/libdep-{OLD}.rlib")],
    }


def messages(c, files):
    return "\n".join([
        json.dumps({"reason": "compiler-artifact", "manifest_path": "/registry/dep/Cargo.toml",
                    "target": {"name": "dep"}, "filenames": files}),
        json.dumps({"reason": "compiler-artifact", "manifest_path": os.path.join(c, "Cargo.toml"),
                    "target": {"name": os.path.basename(c)}, "filenames": [c + "/target/release/libx.so"]}),
        "not json", json.dumps({"reason": "build-finished", "success": True})])


there = lambda paths: [os.path.exists(p) for p in paths]


def cargo(text, code):
    b = os.path.join(HOME, "bin")
    os.makedirs(b, exist_ok=True)
    open(os.path.join(b, "out"), "w").write(text)
    p = os.path.join(b, "cargo")
    open(p, "w").write(f"#!/bin/sh\ncat {b}/out\nexit {code}\n")
    os.chmod(p, os.stat(p).st_mode | stat.S_IXUSR)
    return p


def build(name, code=0, named=True):
    c, f = tree(name)
    open(os.path.join(c, "Cargo.toml"), "w").write("[package]\n")
    exe = cargo(messages(c, f["used"] if named else []), code)
    SU._REPO_DIR = os.path.join(HOME, "repo")
    os.environ["PATH"] = os.path.dirname(exe) + os.pathsep + os.environ["PATH"]
    return SU._build_crates([f"native/{name}"]), f


report, f = build("good")
T.check("the build is reported as before", report == {"native/good": "built"}, report)
T.check("the leftovers of earlier builds are gone, in both layouts", not any(there(f["stale"])), there(f["stale"]))
T.check("everything the build named stays", all(there(f["used"])))
T.check("the finished library, the crate's own output and unrelated files stay", all(there(f["own"])), there(f["own"]))

report, f = build("bad", code=1)
T.check("a failed build deletes nothing", all(there(f["stale"] + f["used"] + f["own"])), report)
report, f = build("mute", named=False)
T.check("a build that names no dependency deletes nothing", all(there(f["stale"] + f["used"] + f["own"])), report)

T.done()
