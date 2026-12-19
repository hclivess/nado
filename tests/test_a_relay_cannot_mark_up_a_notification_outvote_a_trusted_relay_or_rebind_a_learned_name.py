import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-")   # BEFORE anything else (CLAUDE.md rule 4); no node import here
"""Three findings of the 2026-12-19 review of the attestation apps, pinned at their source:

1. A desktop notification carries no markup: a body can hold a relay's words, and a freedesktop server may render
   <a href>, <img> and the like. notify() passes both lines through plain_text().
2. A plain-HTTP relay's "result: true" never outvotes a trusted (HTTPS seed) relay's refusal, on the desktop
   (post_answer) and on Android (Relays.answer), so no one on the path can make a refused renewal look sent.
3. A learned relay is judged public at every connect (desktop: the agent's own resolver) or every read of the
   remembered list (Android: found()), not only when /relays listed it — a rebound name cannot reach the owner's network.

The behaviour is tested in Rust (nado-renew: a_plain_relays_yes_never_outvotes_a_trusted_relays_no,
a_learned_relays_name_is_judged_again_at_every_connect; nado-tray: a_notification_carries_no_markup_a_server_could_render)
and in the Android LeaseTest; this file keeps the wiring from being undone.
"""
import re, sys
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def src(p): return open(os.path.join(R, p), encoding="utf-8").read()
fails = 0
def check(ok, what):
    global fails
    print(("PASS  " if ok else "FAIL  ") + what)
    fails += 0 if ok else 1

tray = src("apps/nado-tray/src/main.rs")
m = re.search(r"\nfn notify\(.*?\n\}", tray, re.S)
check(m is not None and "plain_text(title)" in m.group(0) and "plain_text(body)" in m.group(0)
      and ".summary(&title).body(&body)" in m.group(0), "every notification's title and body go through plain_text")
check(len(re.findall(r"notify_rust::Notification::new\(\)", tray)) == 1, "notify() is the only place a notification is built")
check("fn a_notification_carries_no_markup_a_server_could_render" in tray, "the tray's markup test is present")

lib = src("apps/nado-renew/src/lib.rs")
post = re.search(r"\nfn post\(.*?\n\}", lib, re.S).group(0)
check("post_answer(&doors, both)" in post, "the desktop renewer's post reports through post_answer")
pa = re.search(r"\nfn post_answer\(.*?\n\}", lib, re.S).group(0)
check("trusted(d) && *h" in pa and "!tls_heard || trusted(d)" in pa,
      "post_answer counts only trusted answers once a trusted relay answered at all")
ph = re.search(r"\nfn post_heard\(.*?\n\}", lib, re.S).group(0)
check("Err(ureq::Error::Status(_, r)) => (true," in ph and "Err(e) => (false," in ph,
      "a refusal is an answer, a dropped connection is not")
agent = re.search(r"\nfn agent\(\) -> ureq::Agent \{.*?\n\}", lib, re.S).group(0)
check(agent.count(".resolver(resolve_public)") == 2, "both agent() arms resolve through resolve_public")
rp = re.search(r"\nfn resolve_public\(.*?\n\}", lib, re.S).group(0)
check("is_public(a.ip())" in rp and "#[cfg(not(test))]\n    let loop_ok = false;" in rp and "p == port" in rp,
      "resolve_public keeps only public addresses for a non-seed (host AND port), loopback in test builds only")
for t in ("a_plain_relays_yes_never_outvotes_a_trusted_relays_no", "a_learned_relays_name_is_judged_again_at_every_connect"):
    check(f"fn {t}" in lib, f"the renewer test {t} is present")

rel = src("apps/nado-android/src/com/nadochain/lease/Relays.java")
p = re.search(r"public static synchronized JSONObject post\(.*?\n    \}", rel, re.S).group(0)
check("return answer(doors, got);" in p, "the Android post reports through Relays.answer")
a = re.search(r"public static JSONObject answer\(.*?\n    \}", rel, re.S).group(0)
check("if (tFirst != null) return tTook != null ? tTook : tFirst;" in a, "Relays.answer prefers a trusted relay's answer")
f = re.search(r"public static List<String> found\(\).*?\n    \}", rel, re.S).group(0)
ph = re.search(r"public static boolean publicHost\(.*?\n    \}", rel, re.S).group(0)
check('"http".equalsIgnoreCase(x.getScheme()) && !literal(x.getHost())' in ph,
      "Android takes a plain-http relay only as an address literal, so no lookup is left to rebind")
check("publicHost(u)" in f, "Android re-checks every remembered relay when it reads the list")
lt = src("apps/nado-android/test/LeaseTest.java")
check("Relays.answer(" in lt and "resolves into the owner's network" in lt, "LeaseTest drives both")
print(f"\n{'all passed' if not fails else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)
