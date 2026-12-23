"""THE WALLET REPORTS A FAILED SIGN-UP OR RENEWAL BY ITSELF, AND THE NODE KEEPS IT WITHIN BOUNDS.

A user wrote "this device cannot register … only sometimes" (2026-12-23) and the record could not be matched to them: the
kept statement names no wallet. The operator: "we need to send data on its own, no manual intervention". Pinned here, by
running the wallet's own functions under node against the node's own store:
  1. a refusal is sent with the address, step, reason and device model; a repeat within a minute is sent once;
  2. a success is sent only after a failure, so an ordinary renewal sends nothing;
  3. offline, the report waits and goes later, in order; switched off, nothing is sent and the waiting ones are dropped;
  4. the store keeps only its own fields, cut to length, no key material, no IP, and never more than two bounded files;
  5. every "rejected / error / expired" line of the sign-up and renewal paths calls the reporter.
Run: python3 tests/test_the_wallet_reports_a_failed_sign_up_by_itself.py
"""
import _harness
HOME = _harness.isolate("nado-test-signup-reports-")
import json
import os
import re
import subprocess
from ops import signup_reports as R

T = _harness.Report()
ok = lambda good, name, detail="": T.check(name, good, detail)
ROOT = _harness.ROOT
src = open(os.path.join(ROOT, "static/interface.js")).read()
start = src.index("const LS_REPORTS = ")
block = src[start:src.index('window.addEventListener("online", flushSignupReports)')]

out = subprocess.run(["node", "-e", """
const store = {}, sent = []; let up = true;
const document = { querySelector: () => ({ src: "https://wallet.example/static/interface.js?v=abc123" }) };
const localStorage = { getItem: (k) => k in store ? store[k] : null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
const state = { wallet: { address: "ndoreportaddress00000001", private_key: "SECRETKEY" } };
const location = { protocol: "https:", origin: "https://wallet.example" }, relayBase = () => "http://relay";
const navigator = { userAgent: "UA", userAgentData: { getHighEntropyValues: async () => ({ model: "Pixel 9", platform: "Android", platformVersion: "16" }) } };
const fetch = async (u, o) => { if (!up) throw new Error("offline"); sent.push([u, JSON.parse(o.body)]); return { ok: true, status: 200 }; };
""" .replace("const navigator", "const _nav") + "(async (navigator) => {" + block + """
const rest = () => new Promise((r) => setTimeout(r, 20));
reportSignup("accepted", ""); await rest(); const quiet = sent.length;
reportSignup("device", "batch", { fmt: "android-key", aaguid: "b93f", keyver: 4, sample: "1_x.json", att: "STATEMENT" });
reportSignup("device", "batch", { fmt: "android-key" }); await rest(); const once = sent.length;
reportSignup("accepted", ""); reportSignup("accepted", ""); await rest(); const healed = sent.length;
up = false; reportSignup("renew", "first"); await rest(); reportSignup("submit", "second"); await rest(); const offline = sent.length;
up = true; await flushSignupReports(); const later = sent.slice(offline).map((x) => x[1].reason);
up = false; reportSignup("submit", "third"); await rest(); localStorage.setItem(LS_REPORTS_OFF, "1"); up = true;
await flushSignupReports(); reportSignup("submit", "fourth"); await rest();
console.log(JSON.stringify({ quiet, once, healed, offline, later, off: sent.length, waiting: store[LS_REPORTS] || null, sent }));
})(_nav);"""], capture_output=True, text=True)
ok(out.returncode == 0, "the wallet's reporter runs", out.stderr[-600:])
w = json.loads(out.stdout or "{}")
first = w["sent"][0]
ok(w["quiet"] == 0, "a success with no failure before it sends nothing")
ok(w["once"] == 1 and first[0] == "https://wallet.example/signup_report", "a refusal is sent once, to the site serving the wallet", w)
ok(first[1]["address"] == "ndoreportaddress00000001" and first[1]["reason"] == "batch" and first[1]["model"] == "Pixel 9"
     and first[1]["sample"] == "1_x.json" and first[1]["wallet"] == "abc123", "it names the address, reason, model, wallet build and kept statement", first)
ok(w["healed"] == 2 and w["sent"][1][1]["stage"] == "accepted", "the success after it is sent, once")
ok(w["offline"] == 2 and w["later"] == ["first", "second"], "offline, reports wait and go later in order", w["later"])
ok(w["off"] == 4 and w["waiting"] is None, "switched off: nothing is sent and the waiting report is dropped", w)
ok("SECRETKEY" not in out.stdout and "STATEMENT" not in out.stdout, "no key and no statement is in any report")

d = os.path.join(HOME, "reports")
rec = R.store({**first[1], "private_key": "SECRETKEY", "ip": "192.0.2.1", "browser": "B" * 9999}, d)
ok(set(rec) <= set(R.FIELDS) | {"received"} and len(rec["browser"]) == R.FIELDS["browser"], "only the known fields are kept, cut to length", rec)
ok(R.read(d, "ndoreportaddress00000001")[0]["model"] == "Pixel 9" and R.read(d, "nobody") == [], "one address's history reads back")
for bad in ([], {"stage": "device"}, {"stage": "x", "address": "a" * 20}, {"stage": "device", "address": "../../etc/x\n"}):
    try:
        R.store(bad, d); ok(False, f"refused: {bad}")
    except ValueError:
        ok(True, f"refused: {bad!r}")
R.MAX_BYTES = 2000
for i in range(100):
    R.store({"stage": "renew", "address": "a" * 20, "reason": f"n{i}\nforged line"}, d)
ok(sorted(os.listdir(d)) == ["reports.jsonl", "reports.jsonl.old"] and all(os.path.getsize(os.path.join(d, f)) < 2300 for f in os.listdir(d)),
     "two bounded files at most", os.listdir(d))
got = R.read(d)
ok(got[-1]["reason"].startswith("n99") and len({g["reason"] for g in got}) == len(got), "the newest stay, and no text can forge a second line")

for key in ("log.regRejected", "log.leaseRejected", "log.leaseError", "log.regExpired"):
    for m in re.finditer(r'log\("err", i18\("' + re.escape(key), src):
        ok("reportSignup(" in src[m.start() - 160:m.start()], f"{key} at line {src[:m.start()].count(chr(10)) + 1} reports itself")
node = open(os.path.join(ROOT, "nado.py")).read()
ok('web.post("/signup_report", signup_report)' in node and re.search(r"async def signup_report.*?_rate_limited\(request, 20\)", node, re.S), "the route exists and is rate-limited")
T.done()
