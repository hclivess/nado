"""THE NETWORK MAP PLACES EVERY LIVE DEVICE, AND NAMES NO ONE (2026-12-16).

The operator: "maybe put everything on the geo map, but make nodes look different than phones and phones different from
pcs" — and "everyone is connecting to the node from some IP - so you KNOW". The relay's identity log holds the IP of
every registration submitted through it (106 of the 107 live identities, measured 2026-12-16); /geo_peers now adds a
device layer drawn from it. What must hold:
  1. the map counts exactly the devices the Devices donut counts (one liveness rule, node_attest._binding_live);
  2. each live device lands in a whole-degree cell under its kind (phone / pc / wallet / other); one that cannot be
     located is counted as unlocated, never guessed;
  3. NOTHING identifying leaves: no address, no IP, no city in the device layer — and a device's IP, located in the
     same cache as the peers, never becomes a peer point (a peer point carries its IP). Checked on the REAL
     geo_peers, lifted out of nado.py and run against stubs;
  4. identity_log.latest_ips reads the 30 MB log once, then only new lines; it keeps accepted registers only, holds a
     torn last line back until it is whole, and starts over when the file is replaced;
  5. the page draws ONE plain dot per place (kinds merged, breakdown on hover) and rings the nodes — the first cut drew a
     shape per kind, three stacked markers per cell, and the operator: "those icons look terrible and the chart is now
     very convoluted". Checked on the real renderGeoMap, run under node against a stub DOM.
Run: python3 tests/test_a_device_map_places_every_live_device_and_names_no_one.py
"""
import os, sys, tempfile

os.environ["HOME"] = tempfile.mkdtemp(prefix="nado_devmap_")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

import ast, asyncio, json                                           # noqa: E402
from ops import identity_log                                        # noqa: E402
from ops.node_attest import device_histogram, live_device_classes, device_map   # noqa: E402

fails = []


def check(cond, label):
    print(("PASS  " if cond else "FAIL  ") + label)
    if not cond:
        fails.append(label)


# ---- 1. one liveness rule ----
EP = 11778
present = {"aPhone", "aPhone2", "aPC", "aEK", "aLedger", "aOld"}
rows = [
    ("android-key:p1", "aPhone", EP - 10, "lease"),
    ("android-key:p2", "aPhone2", EP - 10, "lease"),
    ("tpm:t1", "aPC", EP - 5000, "lease"),          # an assert class stays live while present, however old its statement
    ("ek:e1", "aEK", EP - 3, "lease"),
    ("ledger:l1", "aLedger", 0, "perm"),
    ("android-key:old", "aOld", EP - 100000, "lease"),  # lease long run out -> not live
    ("android-key:gone", "aGone", EP - 1, "lease"),     # not in the registry -> not live
    ("tpmek:aPC", "aPC", EP, "lease"),                  # bookkeeping row, not a device
]
live = live_device_classes(rows, EP, present)
check(len(live) == device_histogram(rows, EP, present)["live_total"],
      f"the map counts exactly the devices the Devices donut counts ({len(live)})")
check(set(live) == {"aPhone", "aPhone2", "aPC", "aEK", "aLedger"}, f"live = present AND current ({sorted(live)})")

# ---- 2. cells, kinds, unlocated ----
ips = {"aPhone": "1.1.1.1", "aPhone2": "1.1.1.2", "aPC": "2.2.2.2", "aEK": "3.3.3.3"}   # aLedger: no IP logged
geo = {"1.1.1.1": {"lat": 52.23, "lon": 21.01, "cc": "PL", "country": "Poland", "city": "Warsaw"},
       "1.1.1.2": {"lat": 51.77, "lon": 20.6, "cc": "PL", "country": "Poland", "city": "Radom"},
       "2.2.2.2": {"lat": -6.2, "lon": 106.8, "cc": "ID", "country": "Indonesia", "city": "Jakarta"}}  # 3.3.3.3 unlocated
m = device_map(live, ips, geo)
cells = {(d["lat"], d["lon"], d["kind"]): d["n"] for d in m["devices"]}
check(cells == {(52, 21, "phone"): 2, (-6, 107, "pc"): 1},
      f"each device lands in its whole-degree cell under its kind; two phones near Warsaw share one ({cells})")
check(m["device_counts"] == {"phone": 2, "pc": 2, "wallet": 1, "unlocated": 2},
      f"every live device is counted by kind, and the two without a location as unlocated ({m['device_counts']})")
check(m["device_countries"][0] == {"cc": "PL", "country": "Poland", "count": 2}, "devices by country, largest first")

# ---- 3. nothing identifying leaves ----
blob = json.dumps(m)
leaked = [s for s in list(live) + list(ips.values()) + ["Warsaw", "Radom", "Jakarta"] if s in blob]
check(not leaked, f"the device layer carries no address, no IP and no city ({leaked})")

src = open(os.path.join(ROOT, "nado.py")).read()
fn = next(n for n in ast.parse(src).body if isinstance(n, ast.AsyncFunctionDef) and n.name == "geo_peers")
ns = {
    "asyncio": asyncio, "GEO_TTL": 6 * 3600, "GEO_MIN_REFRESH": 300, "_resp": lambda x: x,
    "_geo_state": {"cache": {"ts": 10**12, "peer_ips": ["9.9.9.9"],
                             "geo": dict(geo, **{"9.9.9.9": {"lat": 50.1, "lon": 14.4, "cc": "CZ", "country": "Czechia",
                                                             "city": "Prague"}})}, "computing": False},
    "_geo_peer_status": lambda: {"9.9.9.9": "connected"},
    "_live_device_ips": lambda: (live, ips),
    "_geo_compute": lambda: None, "_geo_cache_path": lambda: "/nonexistent",
}
exec(compile(ast.Module(body=[fn], type_ignores=[]), "nado.py", "exec"), ns)
out = asyncio.run(ns["geo_peers"](None))
check([p["ip"] for p in out["points"]] == ["9.9.9.9"],
      f"the real geo_peers draws only peers as points — a device's IP in the same cache is never one ({out['points']})")
dev_blob = json.dumps({k: out[k] for k in ("devices", "device_counts", "device_countries")})
check(not [s for s in ips.values() if s in json.dumps(out)] and "Warsaw" not in dev_blob,
      "...and no device IP appears anywhere in the response")
check(out["device_counts"] == m["device_counts"], "the response carries the device layer as device_map built it")

# ---- 4. the incremental reader ----
log = os.path.join(os.environ["HOME"], "identity_log.jsonl")


def line(sender, ip, accepted=True):
    return json.dumps({"sender": sender, "ip": ip, "accepted": accepted}) + "\n"


with open(log, "w") as f:
    f.write(line("A", "1.1.1.1") + line("B", "self") + line("C", "3.3.3.3", accepted=False) + line("A", "4.4.4.4"))
check(identity_log.latest_ips(log) == {"A": "4.4.4.4"},
      "an address maps to the IP of its LAST accepted register; refused registers and the node's own ('self') are not places")
with open(log, "a") as f:
    f.write(line("D", "5.5.5.5") + line("E", "6.6.6.6")[:-9])        # E is torn mid-write
check(identity_log.latest_ips(log) == {"A": "4.4.4.4", "D": "5.5.5.5"}, "new lines are read; a torn last line is held back")
with open(log, "a") as f:
    f.write(line("E", "6.6.6.6")[-9:])
check(identity_log.latest_ips(log).get("E") == "6.6.6.6", "...and read once it is whole")
check(identity_log._LATEST["offset"] == os.path.getsize(log), "only the bytes appended since are read (offset at the end)")
with open(log, "w") as f:
    f.write(line("Z", "7.7.7.7"))
check(identity_log.latest_ips(log) == {"Z": "7.7.7.7"}, "a replaced (shorter) log is read from the start")

# ---- 5. the page: one dot per place, nodes ringed ----
import subprocess                                                    # noqa: E402
js = open(os.path.join(ROOT, "static", "interface.js")).read()
a = js.index("async function renderGeoMap()")
render = js[a:js.index("\n// NETWORK NODES", a)]
feed = {"points": [{"ip": "9.9.9.9", "lat": 50.1, "lon": 14.4, "status": "connected", "country": "Czechia"}],
        "status_counts": {"connected": 1},
        "devices": [{"lat": 52, "lon": 21, "kind": "phone", "n": 3, "country": "Poland"},
                    {"lat": 52, "lon": 21, "kind": "pc", "n": 1, "country": "Poland"},
                    {"lat": 52, "lon": 21, "kind": "wallet", "n": 1, "country": "Poland"},
                    {"lat": -6, "lon": 107, "kind": "pc", "n": 2, "country": "Indonesia"}],
        "device_counts": {"phone": 3, "pc": 3, "wallet": 1}}
harness = """
const made = [];
function el(tag) { const e = { tag, attrs: {}, kids: [], style: {}, textContent: "",
  setAttribute(k, v) { this.attrs[k] = v; }, setAttributeNS(n, k, v) { this.attrs[k] = v; },
  appendChild(c) { this.kids.push(c); return c; }, set innerHTML(v) { this.kids = []; } }; made.push(e); return e; }
const nodes = { chartGeo: el("svg"), geoLegend: el("div"), geoCountries: el("div") };
const document = { createElement: el, createElementNS: (n, t) => el(t), createTextNode: (t) => ({ t }) };
const $ = (id) => nodes[id], i18 = (k, d) => d, state = {}, relayBase = () => "";
const _CACC = "#3aa0ff", _CGRID = "#1", _CMUT = "#2", _CGOLD = "#gold", _CGRN = "#grn", _CPUR = "#pur", _CRED = "#red";
function _mk(tag, attrs, text) { const e = el(tag); for (const k in attrs) e.attrs[k] = attrs[k]; if (text != null) e.textContent = text; return e; }
function _svgClear(id) { const s = $(id); s.kids = []; return s; }
const fetch = async () => ({ json: async () => FEED });
""" + render + """
renderGeoMap().then(() => {
  const k = nodes.chartGeo.kids;
  const dev = k.filter((e) => e.tag === "circle" && e.attrs.fill !== _CACC && (e.kids[0] || {}).tag === "title");
  const node = k.filter((e) => e.tag === "circle" && e.attrs.fill === _CACC && e.attrs.r === 4);
  console.log(JSON.stringify({ dev: dev.map((e) => [e.attrs.fill, e.kids[0].textContent]),
    shapes: k.filter((e) => e.tag === "rect" || e.tag === "polygon").length, nodeStroke: node.map((e) => e.attrs.stroke) }));
});
"""
out = subprocess.run(["node", "-e", "const FEED = " + json.dumps(feed) + ";" + harness], capture_output=True, text=True)
try:
    r = json.loads(out.stdout.strip().splitlines()[-1])
except Exception:
    r = {"dev": [], "shapes": -1, "nodeStroke": [], "err": out.stderr[-400:]}
check(len(r["dev"]) == 2, f"one device dot per place — three kinds in one cell make one dot, not three ({r})")
check(r["dev"] and r["dev"][0][0] == "#gold" and "Phones 3" in r["dev"][0][1] and "PCs 1" in r["dev"][0][1],
      "the dot takes the colour of the kind the place has most of, and names every kind on hover")
check(r["shapes"] == 0, "no per-kind shapes are drawn")
check(r["nodeStroke"] == ["#e8eef5"], "a node carries a light ring, so it never reads as a device dot")

print(("\nFAILED: " + "; ".join(fails)) if fails else "\nall checks passed")
sys.exit(1 if fails else 0)
