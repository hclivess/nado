"""THE RENEWERS REACH THE CHAIN THROUGH MORE THAN ONE RELAY (2026-12-16).

The operator: "the apps are bound to the website or are they sending data to nodes globally? something to think about in
terms of resilience". Measured: up to tray 2.1.2 / Android 1.1.2 every read and every renewal went to get.nadochain.com
alone, so that one name out of reach stopped every renewer at once while the leases kept running out. What must hold:
  1. the desktop renewer (apps/nado-renew) and the Android app (Relays.java) carry the SAME seed list, in the same order,
     home first and the node behind home last (so the second opinion comes from another node);
  2. each look reads /status from two seeds and goes by the further along; a quiet relay hands the call on; a renewal is
     posted to both; nodes learned from /relays are asked only when NO seed answers (never outvote the fleet's own);
  3. no app talks to the chain anywhere else: every HTTP call goes through that one layer;
  4. Android may use the fleet's plain-HTTP port, and nadochain.com itself stays HTTPS-only;
  5. the behaviour itself, with home shut and stand-in relays on loopback: the Rust test runs here (cargo), the same
     checks in Java run in apps/nado-android/build.sh before every APK is packed.
Run: python3 tests/test_the_renewers_reach_the_chain_through_more_than_one_relay.py
"""
import os, tempfile
REAL_HOME = os.path.expanduser("~")   # only to find the Rust toolchain: rustup under the throwaway HOME has none
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-relays-")
import atexit, re, shutil, subprocess, sys
atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FAILS = []


def check(ok, what):
    print(("PASS  " if ok else "FAIL  ") + what)
    if not ok:
        FAILS.append(what)


def read(*p):
    return open(os.path.join(ROOT, *p), encoding="utf-8").read()


rs = read("apps", "nado-renew", "src", "lib.rs")
AND = os.path.join("apps", "nado-android")
java = read(AND, "src", "com", "nadochain", "lease", "Relays.java")
chain = read(AND, "src", "com", "nadochain", "lease", "Chain.java")
auto = read(AND, "src", "com", "nadochain", "lease", "Auto.java")
manifest = read(AND, "AndroidManifest.xml")
nsc = read(AND, "res", "xml", "network_security_config.xml")

# ---- 1. one seed list ----
rs_seeds = re.findall(r'"(https?://[^"]+)"', rs[rs.index("pub const SEEDS"):rs.index("];", rs.index("pub const SEEDS"))])
java_seeds = re.findall(r'"(https?://[^"]+)"', java[java.index("String[] SEEDS"):java.index("};", java.index("String[] SEEDS"))])
check(len(rs_seeds) >= 3 and rs_seeds == java_seeds, f"both apps carry the same seeds in the same order ({len(rs_seeds)})")
check(rs_seeds[:1] == ["https://get.nadochain.com"], "home is asked first, over HTTPS")
check(rs_seeds[-1] == "http://38.242.201.206:9173", "the node behind home is last, so the second opinion is another node")

# ---- 2. the rule, in both ----
look = rs[rs.index("fn look(&mut self"):]
check("let st = pick()?;" in look[:400], "every look of the desktop renewer starts by picking its relay")
check(auto.count("Chain.pick(c)") == 2, "the phone's tick and its Allow link both pick their relay")
check("if !seen.is_empty() { break; }" in rs and "if (!sts.isEmpty()) break;" in java,
      "remembered nodes are asked only when no seed answered")
check("max_by_key" in rs and 'optLong("latest_block_height") > ' in java, "the look goes by the seed further along")
check("for r in seeds().into_iter().chain(found())" in rs and "all.addAll(found())" in java,
      "a relay that goes quiet hands the call to the next that answers")
post_rs = rs[rs.index("fn post(path"):rs.index("\n}\n", rs.index("fn post(path"))]
check("d.at.iter().chain(d.also.iter())" in post_rs and "{at, also}" in java, "a renewal is posted to both relays")

# ---- 3. one door into the network per app ----
# the third is account()'s read of a new address's 404, from the look's own relay only (DOORS.at), never a stranger
check(len(re.findall(r"agent\(\)\.(get|post)\(", rs)) == 3 and "RELAY}" not in rs
      and 'agent().get(&format!("{at}/get_account?address={addr}"))' in rs,
      "the desktop renewer's only HTTP calls are get_at / post_at, and account()'s 404 read on the look's own relay")
android_http = [f for f in os.listdir(os.path.join(ROOT, AND, "src", "com", "nadochain", "lease"))
                if "openConnection" in read(AND, "src", "com", "nadochain", "lease", f)]
check(android_http == ["Relays.java"], f"the Android app opens connections only in Relays.java ({android_http})")
check("RELAY" not in chain, "Chain.java holds no relay of its own")

# ---- 4. Android may reach the fleet's plain port, nadochain.com stays HTTPS ----
check('android:networkSecurityConfig="@xml/network_security_config"' in manifest, "the manifest applies the network config")
check('base-config cleartextTrafficPermitted="true"' in nsc
      and re.search(r'domain-config cleartextTrafficPermitted="false">\s*<domain includeSubdomains="true">nadochain.com<', nsc),
      "plain HTTP reaches the fleet's nodes; nadochain.com itself is HTTPS-only")

# ---- 4b. TLS is trusted only from a seed, and a chain id is a name (2026-12-18) ----
# /relays lists any node, so a learned https:// relay proves only who answered; every TLS decision asks trusted()
check("fn trusted(u: &str) -> bool { u.starts_with(\"https://\") && seeds().iter().any(|s| s == u) }" in rs
      and 'startsWith("https://") && Arrays.asList(seeds).contains(u)' in java, "both apps trust TLS only from a seed")
# the fourth in the renewer is tls_request's guard (the chip enrolment's TLS, 2026-12-18): it REFUSES a plain URL and
# trusts nothing, so it is counted by name rather than let a fourth unnamed scheme check slip in
guard = 'if !url.starts_with("https://") {\n        return Err("only an https address goes through TLS".into());'
check(guard in rs and rs.count('starts_with("https://")') == 4 and java.count('startsWith("https://")') == 3,
      "no TLS decision reads the scheme alone (in each app the three are trusted(), usable() and 'is any seed HTTPS'; the renewer's fourth only refuses)")
check("!st[\"chain_id\"].as_str().is_some_and(chain_id_ok)" in rs and 'chainOk(st.optString("chain_id", null))' in java,
      "both apps skip a relay whose chain id is not a name")
check("a_learned_https_relay_is_held_like_a_plain_one" in rs and '"only an HTTPS seed is trusted"' in read(AND, "test", "LeaseTest.java"),
      "the behaviour tests for both exist")

offer = auto[auto.index("static synchronized String offer("):]
offer = offer[:offer.index("private Auto()")]
check(offer.index("Relays.tipAgreed(") < offer.index("statement(c, a, cid, mb)")
      and auto.count("Relays.tipAgreed(") == 2, "the phone's Allow signs its device statement only on an agreed tip, like its tick")

# ---- 5. the behaviour (Rust; Java runs in build.sh) ----
check("the_renewer_reaches_the_chain_with_its_home_relay_out_of_reach" in rs, "the Rust behaviour test exists")
check('"home out of reach: the look reads by the seed further along"' in read(AND, "test", "LeaseTest.java"),
      "the Java behaviour test exists (build.sh runs it before packing)")
cargo_home = os.environ.get("CARGO_HOME") or os.path.join(REAL_HOME, ".cargo")
cargo = os.path.join(cargo_home, "bin", "cargo")
if os.access(cargo, os.X_OK):
    env = dict(os.environ, CARGO_HOME=cargo_home, RUSTUP_HOME=os.environ.get("RUSTUP_HOME") or os.path.join(REAL_HOME, ".rustup"))
    # --locked: this checkout may be the live node, and a cargo run that rewrote the tracked Cargo.lock would dirty it
    r = subprocess.run([cargo, "test", "--release", "--locked", "--quiet", "the_renewer_reaches_the_chain"],
                       cwd=os.path.join(ROOT, "apps", "nado-renew"), env=env, capture_output=True, text=True, timeout=1800)
    check(r.returncode == 0 and "1 passed" in r.stdout,
          "with home shut, the renewer reads, renews and fails over through the other relays (cargo test)"
          + ("" if r.returncode == 0 else ": " + (r.stdout + r.stderr)[-600:]))
else:
    print("SKIP  cargo is not installed here: the Rust behaviour test runs with the app build")

print(("\nFAILED: " + "; ".join(FAILS)) if FAILS else "\nall checks passed")
sys.exit(1 if FAILS else 0)
