"""Every script the node serves parses. On 2026-12-31 a comment swallowed the rest of a line in static/interface.js: the
whole wallet would have stopped loading, and 176 tests that cut functions out of the file or look for words in it stayed
green. INVARIANT: this reads the files as the browser does, whole."""
import _harness
_harness.isolate("nado-test-parses-")
import os, subprocess
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
T = _harness.Report()


def parses(source, kind):
    r = subprocess.run(["node", f"--input-type={kind}", "--check"], input=source, capture_output=True, text=True, timeout=120)
    return "" if r.returncode == 0 else r.stderr[-300:]


def verdict(path):
    """A page may load a file as a module or as a classic script: it has to parse as one of them."""
    with open(path, encoding="utf-8") as f:
        source = f.read()
    as_module = parses(source, "module")
    return as_module and parses(source, "commonjs") and as_module


if __name__ == "__main__":
    files = []
    for base, dirs, names in os.walk(os.path.join(ROOT, "static")):
        dirs[:] = [d for d in dirs if d != "node_modules"]
        files += [os.path.join(base, n) for n in names if n.endswith((".js", ".mjs"))]
    T.check("the scripts were found", len(files) > 50, len(files))
    T.check("a swallowed brace is noticed", parses("function a() { if (1) { // return; }\n}\n", "module") != "")
    with ThreadPoolExecutor(4) as pool:
        broken = [(os.path.relpath(p, ROOT), bad) for p, bad in zip(files, pool.map(verdict, files)) if bad]
    T.check(f"all {len(files)} scripts parse", not broken, broken)
    T.done("every script a page loads parses")
