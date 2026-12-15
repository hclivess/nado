import os, tempfile; os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-chainsize-")   # never the live node's home
"""
/status reports the chain's size on this node's drive, and the explorer shows it (operator 2026-12-15: "one important
statistic is missing: Chain size on the local drive"). Pinned, on nado.py's own _chain_size (sliced, no node import):
  - the parts are block bodies (blocks/), state + indexes (index/), snapshots/ and the exec layer (exec_state.json*, exec_da),
    and the total is their sum; build output beside them (native/*/target, logs) is not the chain;
  - a sparse file counts what it occupies, not its apparent size (LMDB's data.mdb is sparse);
  - the live call is cached for five minutes (every peer polls /status);
  - /status carries it as chain_size, and the stats tab shows it as a tile with the parts in its tooltip;
  - the daily sampler records it as each day's last chain_bytes, and the stats tab charts it over the chosen range.
Run: python3 tests/test_status_reports_the_chain_size_on_the_local_drive.py
"""
import ast, sys, time
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
src = open(os.path.join(ROOT, "nado.py")).read()
fn = next(n for n in ast.parse(src).body if isinstance(n, ast.FunctionDef) and n.name == "_chain_size")
home = tempfile.mkdtemp(prefix="nado-chainsize-home-")
g = {"os": os, "time": time, "_CHAIN_SIZE": {"at": 0.0, "v": None}, "get_home": lambda: home}
exec(compile(ast.Module(body=[fn], type_ignores=[]), "nado.py", "exec"), g)
cs = g["_chain_size"]
passed = failed = 0

def ok(c, m):
    global passed, failed
    print(("ok   " if c else "FAIL ") + m)
    if c: passed += 1
    else: failed += 1

def put(rel, n):
    p = os.path.join(home, rel); os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "wb") as f: f.write(os.urandom(n))

KB = 1 << 16
put("blocks/seg-00000000.dat", 4 * KB); put("blocks/seg-00000001.dat", 2 * KB)
put("index/state/lock.mdb", KB); put("snapshots/s1/m.json", KB)
put("exec_state.json", KB); put("exec_state.json~ckpt~default~600000.json", KB); put("exec_da/b1", KB)
put("native/attest/target/x.rlib", 32 * KB); put("logs/log.log", 8 * KB)
with open(os.path.join(home, "index/state/data.mdb"), "wb") as f:   # 1 GiB apparent, ~one block written
    f.seek((1 << 30) - 1); f.write(b"\0")

v = cs()
ok(v["blocks"] >= 6 * KB and v["blocks"] < 7 * KB, f"block bodies are blocks/ ({v['blocks']})")
ok(KB <= v["state"] < 4 * KB, f"a sparse 1 GiB data.mdb counts what it occupies, not 1 GiB (state {v['state']})")
ok(KB <= v["snapshots"] < 2 * KB and 3 * KB <= v["exec"] < 4 * KB, f"snapshots and the exec layer's state, checkpoints and DA ({v['snapshots']}, {v['exec']})")
ok(v["total"] == v["blocks"] + v["state"] + v["snapshots"] + v["exec"] and v["total"] < 20 * KB,
   f"the total is the parts' sum; build output and logs are not the chain ({v['total']})")
put("blocks/seg-00000002.dat", 8 * KB)
ok(cs() == v, "the live reading is cached: a new segment inside five minutes does not cost a walk")
ok(cs(now=time.time() + 301)["blocks"] >= 14 * KB, "after five minutes the next call measures again")
ok(cs(home=home)["blocks"] >= 14 * KB, "an explicit home is measured, never served from the cache")

ok('"chain_size": _chain_size(),' in src, "/status carries chain_size")
js = open(os.path.join(ROOT, "static", "interface.js")).read()
ok('i18("stats.chainSize", "Chain size on disk"), _sizeFmt(cs.total)' in js and "b: _sizeFmt(cs.blocks), s: _sizeFmt(cs.state)" in js,
   "the stats tab shows the total as a tile and the parts in its tooltip")
ok('unit: gb ? "gigabyte" : "megabyte"' in js, "the size is written in the reader's language's own unit (Intl), never a hand-translated GB")
sys.path.insert(0, ROOT)
from ops import daily_stats as D
D.record_levels({"chain_bytes": 3_508_000_000}); D.record_levels({"chain_bytes": 3_510_000_000, "accounts": 2})
today = D.daily_counts(1)[-1]
ok(today["chain_bytes"] == 3_510_000_000 and isinstance(today["chain_bytes"], int), f"a day's chain size is its last reading ({today['chain_bytes']})")
ok(D.daily_counts(3)[0]["chain_bytes"] is None, "a day before it was measured is null (no bar), never a fake zero")
lt = src[src.index("def _long_term_levels"):src.index("def _daily_stats_loop")]
ok('out["chain_bytes"] = int(_chain_size()["total"])' in lt, "the long-term pass reads the chain size beside supply, wallets and identities")
html = open(os.path.join(ROOT, "static", "interface.html")).read()
ok('id="chartDiskLT"' in html and 'data-i18n="stats.diskLT"' in html, "the stats tab has the chain-size chart")
ok('dailyTrendChart("chartDiskLT", dates, [{ values: disk, color: _CPUR }], { fmt: (v) => _sizeFmt(v * 1e9), trend: false, floor: 0 });' in js,
   "it charts chain_bytes in GB, labelled in the reader's unit, scaled to the data")

print(f"{passed} passed, {failed} failed"); sys.exit(1 if failed else 0)
