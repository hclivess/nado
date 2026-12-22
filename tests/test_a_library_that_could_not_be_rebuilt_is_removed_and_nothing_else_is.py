"""An update that changes a crate's sources and cannot rebuild it leaves NO library behind, and touches nothing else.

A stale kernel loads and answers with old rules, so it is worse than none (ops/self_update._rebuild_native_if_changed).
The purge must therefore reach BOTH places a loader looks (target/release and the crate root), and only shared libraries:
the sources, the manifest and cargo's own files stay for the next build."""
import os

import _harness
HOME = _harness.isolate("nado-test-purge-")
from ops import self_update as SU  # noqa: E402

T = _harness.Report()
REPO = os.path.join(HOME, "repo")
KEEP = ("Cargo.toml", "src/lib.rs", "target/release/libnado_x.d", "target/release/deps/libdep.so")
LIBS = ("target/release/libnado_x.so", "libnado_x.so", "target/release/nado_x.dll", "target/release/libnado_x.dylib")


def crate(name, libs=LIBS):
    for rel in KEEP + tuple(libs):
        p = os.path.join(REPO, name, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, "w").close()
    return os.path.join(REPO, name)


def left(path, rels):
    return [r for r in rels if os.path.exists(os.path.join(path, r))]


c = crate("native/x")
T.check("both places a loader looks are listed", len(SU._shared_libs(c)) == len(LIBS), SU._shared_libs(c))
T.check("a purge says it removed something", SU._purge_shared_libs(c) is True)
T.check("no library is left", left(c, LIBS) == [], left(c, LIBS))
T.check("sources, manifest and cargo's own files stay", left(c, KEEP) == list(KEEP), left(c, KEEP))
T.check("a second purge has nothing to do", SU._purge_shared_libs(c) is False)
T.check("a crate that is not there is no error", SU._shared_libs(REPO + "/none") == [] and not SU._purge_shared_libs(REPO + "/none"))

# the update path itself: sources of `x` changed, `y` did not, and the build of `x` fails
crate("native/x"), crate("native/y")
SU._REPO_DIR, SU._CRATES, SU._OPTIONAL_CRATES = REPO, ("native/x", "native/y"), ()
SU._git = lambda *a, **k: "native/x/src/lib.rs"
SU._build_crates = lambda crates: {k: "build-failed" for k in crates}
os.makedirs(HOME + "/bin"), open(HOME + "/bin/cargo", "w").close(), os.chmod(HOME + "/bin/cargo", 0o755)
os.environ["PATH"] = HOME + "/bin:" + os.environ["PATH"]
rep = SU._rebuild_native_if_changed("a", "b")
T.check("the failed build is reported by name", rep == {"native/x": "build-failed-purged"}, rep)
T.check("the changed crate keeps no old library", left(REPO + "/native/x", LIBS) == [])
T.check("the unchanged crate keeps its library", left(REPO + "/native/y", LIBS) == list(LIBS))
rep = SU._rebuild_native_if_changed("a", "b")
T.check("with no library to purge the crate is reported as never built", rep == {"native/x": "pure-python"}, rep)
T.done("ALL PASS — a library that could not be rebuilt is removed, and nothing else is")
