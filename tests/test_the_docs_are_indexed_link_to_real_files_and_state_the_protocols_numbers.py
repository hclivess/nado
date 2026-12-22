"""THE DOCS ARE INDEXED, LINK TO REAL FILES, AND STATE THE PROTOCOL'S NUMBERS (2026-12-22).

Seventeen documents were missing from doc/README.md, so nobody who did not already know their names could find them, and the
README kept figures the protocol had left behind. Each number checked here is read from protocol.py, never repeated.
"""
import os
import re

import _harness

HOME = _harness.isolate("nado-test-docs-")
T = _harness.Report()
import protocol as P

ROOT = _harness.ROOT


def text(*rel):
    with open(os.path.join(ROOT, *rel), encoding="utf8") as f:
        return f.read()


index = text("doc", "README.md")
docs = sorted(n for n in os.listdir(os.path.join(ROOT, "doc")) if n.endswith(".md") and n != "README.md")
T.check(f"every one of the {len(docs)} documents in doc/ is in doc/README.md",
        [n for n in docs if f"]({n}" not in index] == [], str([n for n in docs if f"]({n}" not in index]))


def anchors(md):
    out = set()
    for h in re.findall(r"^#{1,6} +(.+)$", md, re.M):
        out.add(re.sub(r"[^\w\- ]", "", h.strip().lower()).replace(" ", "-"))
    return out


for rel in ("README.md", "doc/README.md", "doc/become-a-validator.md"):
    md, broken = text(*rel.split("/")), []
    for target in re.findall(r"\]\(([^)\s]+)\)", md):
        if re.match(r"[a-z]+:", target):
            continue
        path, _, frag = target.partition("#")
        full = os.path.normpath(os.path.join(ROOT, os.path.dirname(rel), path)) if path else os.path.join(ROOT, rel)
        if not os.path.exists(full):
            broken.append(target)
        elif frag and full.endswith(".md"):
            with open(full, encoding="utf8") as f:
                if frag not in anchors(f.read()):
                    broken.append(target)
    T.check(f"{rel}: every relative link and heading link resolves", broken == [], str(broken))

readme = " ".join(text("README.md").split())
pct = lambda bps: bps // 100
hours = lambda epochs: epochs * P.EPOCH_LENGTH * 6 // 3600      # a lease is granted as 360 epochs x 60 slots x 6 s = 36 h
says = {
    "slots per epoch": f"EPOCH_LENGTH = {P.EPOCH_LENGTH}",
    "open slots": f"K_OPEN = {P.K_OPEN}",
    "open share": f"{pct(P.OPEN_BPS)} % of blocks are free to win",
    "stake to enter the bonded lane": f"from {P.B_MIN // 10 ** 10} NADO (`B_MIN`)",
    "bond ramp": f"BOND_RAMP_EPOCHS = {P.BOND_RAMP_EPOCHS}",
    "unbond delay": f"BOND_UNLOCK_DELAY = {P.BOND_UNLOCK_DELAY}",
    "open block split": f"{pct(P.OPEN_TIP_BPS)} % winner, {100 - pct(P.OPEN_TIP_BPS) - pct(P.TREASURY_BPS)} % presence dividend, "
                        f"{pct(P.TREASURY_BPS)} % treasury",
    "bonded block split": f"{100 - pct(P.BONDED_DIVIDEND_BPS) - pct(P.TREASURY_BPS)} % winner, "
                          f"{pct(P.BONDED_DIVIDEND_BPS)} % presence dividend, {pct(P.TREASURY_BPS)} % treasury",
    "treasury spend cap": f"at most {pct(P.TREASURY_MAX_SPEND_BPS)} % of the balance per proposal",
    "phone lease": f"{hours(P.LEASE_EPOCHS_BY_CLASS['android-key'])} hours for an Android phone",
    "other leases": f"{hours(P.LEASE_EPOCHS_BY_CLASS['tpm']) // 24} days for every other device",
}
for what, phrase in says.items():
    T.check(f"README states the protocol's {what}", phrase in readme, phrase)
T.check("every class but the phone has one lease length, as the README says",
        len({v for k, v in P.LEASE_EPOCHS_BY_CLASS.items() if k != "android-key"}) == 1)

# The dividend cap was 30 in four documents after the protocol moved to 15, and the "nobody without stake takes over 30 %
# of emission" claim outlived the dividend that pays 49 % of it: both are computed here.
doc = lambda n: open(os.path.join(ROOT, "doc", n)).read()
cap = f"min(fidelity, {P.dividend_weight(10 ** 6, 10 ** 6)})"
for n in ("mining.md", "presence-dividend.md", "reward-capture-theorem.md"):
    T.check(f"{n} states the live dividend cap", cap in doc(n), cap)
R = 10_000
o, b = P.split_open_block_reward(R), P.split_bonded_block_reward(R)
share = lambda i: (o[i] * P.OPEN_BPS + b[i] * (P.BPS_DENOM - P.OPEN_BPS)) / R / P.BPS_DENOM
bound = (f"E_A = {o[0] * P.OPEN_BPS / R / P.BPS_DENOM:.2f}·w + {b[0] * (P.BPS_DENOM - P.OPEN_BPS) / R / P.BPS_DENOM:.2f}·s"
         f" + {share(1):.2f}·d")
T.check("the reward-capture bound is the one the two splits give", bound in doc("reward-capture-theorem.md"), bound)

# THE CONSTANTS PAGE, ROW BY ROW (2026-12-22): it named the previous network and its genesis time two months after the reroll.
# A value it quotes is the constant's; what a reroll changes (the network's name, its genesis time) it does not quote at all.
stale, quoted = [], 0
for line in doc("protocol-constants.md").splitlines():
    cells = [c.strip() for c in line.strip("| ").split("|")]
    if not line.startswith("| `") or len(cells) < 3:
        continue
    values = re.findall(r"`([^`]+)`", cells[1])
    for i, name in enumerate(re.findall(r"`([A-Z][A-Z0-9_]+)`", cells[0])):
        if not hasattr(P, name):
            stale.append(f"{name} is gone")
        elif i < len(values) and re.fullmatch(r"[\d_]+", values[i]):
            quoted += 1
            if int(values[i]) != getattr(P, name):
                stale.append(f"{name}: the page says {values[i]}, the protocol {getattr(P, name)}")
T.check("every number on the constants page is the protocol's", stale == [] and quoted >= 10, f"{quoted} quoted; {stale}")
T.check("the constants page names no network", re.findall(r"(?:alpha|beta)net-\d+", doc("protocol-constants.md")) == [])
T.check("the constants page counts the reserved names as they are", f"{len(P.RESERVED_RECIPIENTS)} names" in doc("protocol-constants.md"))
T.check("the constants page gives each class its lease",
        f"{P.LEASE_EPOCHS_BY_CLASS['android-key']} epochs ({hours(P.LEASE_EPOCHS_BY_CLASS['android-key'])} h) for `android-key`, "
        f"{P.LEASE_EPOCHS_BY_CLASS['tpm']} ({hours(P.LEASE_EPOCHS_BY_CLASS['tpm']) // 24} days)" in doc("protocol-constants.md"))

# STORAGE.MD NAMES EVERY TABLE THE STORE OPENS (2026-12-22): its list stopped at the SQLite cut-over and still said msgpack.
from ops import kv_ops
rows = re.findall(r"^\| (`[^|]+) \|", doc("storage.md"), re.M)
named = {n for row in rows for n in re.findall(r"`(\w+)`", row)}
opened = set(kv_ops._PLAIN_DBS + kv_ops._DUP_DBS)
T.check(f"storage.md names the {len(opened)} tables the store opens and no other", named == opened, str(named ^ opened))
T.check("storage.md marks each multi-value table",
        {n for row in rows if "(dup)" in row for n in re.findall(r"`(\w+)`", row)} >= kv_ops.DUP_DBS)
local = {n for line in doc("storage.md").splitlines() if "node-local:" in line for n in re.findall(r"`(\w+)`", line.split(" | ")[0])}
T.check("storage.md marks exactly the node-local tables", local == set(kv_ops._LOCAL_DBS), str(local ^ set(kv_ops._LOCAL_DBS)))

T.done()
