"""redeploy.py — bring every game contract back up after a chain reroll, and rewire the whole web app.

WHY THIS EXISTS. A CHAIN_GENERATION reroll wipes the exec state: every deployed contract disappears, and
every hardcoded CID in the frontend then points at nothing. The failure is SILENT — you click "Set out" in
autogame, or anything in any other game, and nothing happens at all, because the call goes to an address
that does not exist. Recovering by hand means deploying 23 contracts, hunting every CID reference across 21
frontends plus the faucet-reward table plus the e2e harnesses. Missing any one of those leaves a game dead. This does all of it in one command, and verifies it.

TWO THINGS THAT MAKE THE NAIVE VERSION FAIL, both learned the hard way:

  * `deploy.py --all` submits all 23 at once, but the producer includes roughly ONE tx per block while each
    blob tx expires 20 blocks after submission. The tail of the batch therefore expires unincluded and
    vanishes from the pool — silently, since submission itself returned "Success". We deploy in small
    batches and WAIT for each to land, resubmitting anything that expired.
  * Browsers cache the game JS by its `?v=` stamp. The stamp is now the file's CONTENT hash, computed by the
    node when it serves the page (ops/static_versions.py), so a repointed CID changes the URL by itself; the
    old step that rewrote md5 stamps into the sources (merge_games.py bust_*) is gone.

A CID is H(deployer, code, nonce), so the target address of every game is computable BEFORE deploying —
that is what lets this be idempotent: anything already live at its target CID is left alone, and a game
whose code changed is redeployed because its target moved.

Run:
    python3 -m execnode.games.redeploy              # deploy what's missing, rewire, rebake i18n, verify
    python3 -m execnode.games.redeploy --check      # report only; touch nothing
    python3 -m execnode.games.redeploy --wire-only  # skip deploying; just repoint + rebake i18n + verify
"""
import argparse
import glob
import importlib
import json
import os
import re
import subprocess
import sys
import time
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from execnode.games import deploy as D
from execnode.state import ExecState

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
STATIC = os.path.join(ROOT, "static")
# THE DISTRIBUTOR'S REAL PATH. wire()/verify() skip it when it does not exist (`if os.path.exists`), so a move that
# forgets this line stops rewiring the prize table SILENTLY and pays every board out of a dead contract after the
# next reroll. It moved from the repo root to scripts/operator/ on 2026-10-10;
# tests/test_redeploy_rewires_every_cid.py fails if this path stops existing.
FAUCET_REWARDS = os.path.join(ROOT, "scripts", "operator", "_faucet_rewards.py")

# game -> the frontend that drives it. Everything else is static/<game>.js; these are the exceptions, and
# the ones with no frontend at all (system contracts reached only from python or another contract).
FRONTEND = {}
NO_FRONTEND = {"reserve", "faucet", "airdrop", "stormhold"}        # airdrop: the wallet's AIRDROP_CID, wired below; stormhold: retired (#274), only the base of pool/scrapline

# scripts/operator/_faucet_rewards.py carries its own CID table, keyed by a stable row index. Resolving the game from the
# row's `kind` works for every "<game>-daily" row; the banked/duel rows need this map. Fail loudly rather
# than guess: a wrong row here pays a board's rewards out of the wrong contract.
FAUCET_ROW_GAME = {0: "eightbox", 1: "scrapline", 3: "sixfold", 4: "twentyfold",
                   6: "reelwork", 7: "minelayer", 9: "trailpaws"}

BATCH = 5                 # deploys per wave — comfortably inside the ~20-block expiry at ~1 tx/block
LAND_TIMEOUT = 300        # seconds to wait for one wave before treating the stragglers as expired
WAVE_RETRIES = 3


def _get(url, timeout=10):
    try:
        return json.load(urllib.request.urlopen(url, timeout=timeout))  # nosec B310 # operator CLI: the operator's own node URL (literal http:// default or their flag), never peer input
    except Exception:
        return None


def live_cids(ex):
    """Every contract id the exec node currently serves. None means the node is unreachable — which must
    NOT be read as 'nothing is deployed', or we would redeploy the world on a transient blip."""
    d = _get(f"{ex}/exec/contracts?limit=500")
    if d is None:
        return None
    return {c["cid"] for c in d.get("contracts", [])}


def target_cids():
    """The address each game WILL have: H(deployer, code, nonce), computed offline. faucet and sovereign
    deploy at their fixed allowlisted names instead (state.FIXED_CIDS)."""
    keys = D.load_keys()
    out = {}
    for name in D.GAMES:
        mod = importlib.import_module(f"execnode.games.{name}")
        if name in ("faucet", "sovereign"):
            out[name] = name
        else:
            out[name] = ExecState.contract_id(ExecState.__new__(ExecState), keys["address"],
                                              mod.build(), "a5")
    return out


def deploy_wave(names, targets, l1, ex, fee):
    """Submit one wave and wait for it to actually land. Returns the names still missing."""
    for n in names:
        try:
            D.deploy_one(n, l1, "a5", fee)
        except Exception as e:
            print(f"    {n}: submit FAILED {e}", flush=True)
    deadline = time.time() + LAND_TIMEOUT
    pending = set(names)
    while pending and time.time() < deadline:
        time.sleep(8)
        have = live_cids(ex)
        if have is None:
            continue                       # node restarting; keep waiting rather than declare failure
        pending = {n for n in pending if targets[n] not in have}
        if pending:
            print(f"    waiting on {sorted(pending)}", flush=True)
    return sorted(pending)


def do_deploy(l1, ex, fee):
    targets = target_cids()
    have = live_cids(ex)
    if have is None:
        sys.exit(f"exec node unreachable at {ex} — refusing to act on an unknown chain state")
    missing = [g for g in D.GAMES if targets[g] not in have]
    print(f"live: {len(have)} contracts · up to date: {len(D.GAMES) - len(missing)}/{len(D.GAMES)}")
    if not missing:
        print("every game is already deployed at its current code — nothing to deploy")
        return targets
    print(f"deploying {len(missing)}: {', '.join(missing)}")
    for attempt in range(1, WAVE_RETRIES + 1):
        still = []
        for i in range(0, len(missing), BATCH):
            wave = missing[i:i + BATCH]
            print(f"  wave {i // BATCH + 1}: {', '.join(wave)}", flush=True)
            still += deploy_wave(wave, targets, l1, ex, fee)
        if not still:
            break
        print(f"  pass {attempt}: {len(still)} expired unincluded, retrying: {', '.join(still)}")
        missing = still
    else:
        print(f"  STILL MISSING after {WAVE_RETRIES} passes: {', '.join(missing)}")
    return targets


def wire(targets):
    """Repoint every hardcoded CID. Returns a list of human-readable changes."""
    changed = []

    for game, cid in targets.items():
        if game in NO_FRONTEND:
            continue
        path = os.path.join(STATIC, FRONTEND.get(game, f"{game}.js"))
        if not os.path.exists(path):
            continue
        src = open(path, encoding="utf-8").read()
        m = re.search(r'^const CID = "([0-9a-z]+)";', src, re.M)
        if not m:
            print(f"  ! {os.path.basename(path)}: no `const CID` line — left alone")
            continue
        if m.group(1) == cid:
            continue
        open(path, "w", encoding="utf-8").write(src[:m.start(1)] + cid + src[m.end(1):])
        changed.append(f"{os.path.basename(path)}: {m.group(1)[:10]}… -> {cid[:10]}…")

    # SECOND CID IN ONE FRONTEND: dex.js also carries `const OTC_CID` (the cross-chain book + limit orders).
    # It was never on this list, so the gen-24 redeploy left it on the pre-reroll id and the book showed
    # "Loading orders…" forever (found 2026-09-02). Same rule as `const CID`: repoint, restamp, verify.
    # interface.js carries RESERVE_CID (the wallet's reserve panel) — missed the same way until the betanet-8 reroll,
    # where the redeploy reported every CID live while the panel pointed at the betanet-7 reserve.
    for path, var, game in ((os.path.join(STATIC, "dex.js"), "OTC_CID", "otc"),
                            (os.path.join(STATIC, "interface.js"), "RESERVE_CID", "reserve"),
                            # the wallet's airdrops card (#224) — the exec node's airdrop index reads this same line
                            (os.path.join(STATIC, "interface.js"), "AIRDROP_CID", "airdrop")):
        if game not in targets or not os.path.exists(path):
            continue
        src = open(path, encoding="utf-8").read()
        m = re.search(r'^const %s = "([0-9a-z]+)";' % var, src, re.M)
        if m and m.group(1) != targets[game]:
            open(path, "w", encoding="utf-8").write(src[:m.start(1)] + targets[game] + src[m.end(1):])
            changed.append(f"{os.path.basename(path)} {var}: {m.group(1)[:10]}… -> {targets[game][:10]}…")

    fr = FAUCET_REWARDS
    if os.path.exists(fr):
        lines = open(fr, encoding="utf-8").read().split("\n")
        for i, line in enumerate(lines):
            m = re.match(r'^(\s*\((\d+),\s*")([0-9a-z]+)(",\s*"([a-z0-9-]+)".*)$', line)
            if not m:
                continue
            idx, old, kind = int(m.group(2)), m.group(3), m.group(5)
            game = kind[:-6] if kind.endswith("-daily") else FAUCET_ROW_GAME.get(idx)
            if game is None:
                sys.exit(f"_faucet_rewards.py row {idx} ({kind!r}): cannot resolve the game — "
                         f"add it to FAUCET_ROW_GAME rather than let it point at a stale contract")
            if game not in targets:
                sys.exit(f"_faucet_rewards.py row {idx}: unknown game {game!r}")
            if old != targets[game]:
                lines[i] = m.group(1) + targets[game] + m.group(4)
                changed.append(f"_faucet_rewards.py[{idx}] {game}: {old[:10]}… -> {targets[game][:10]}…")
        open(fr, "w", encoding="utf-8").write("\n".join(lines))

    # The live e2e scripts (scripts/live/_*_e2e.py) are not rewired here: they derive their cid from target_cids() at run time,
    # so a reroll cannot strand them (13 pointed at dead contracts after betanet-8 while only autogame's were rewired).
    return changed


def restamp():
    """Rebake static/i18n.js from its JSON sources. (Cache-busting needs no step: the node versions every served
    reference by content, so the repointed files get new URLs on their own.)"""
    mg = os.path.join(STATIC, "i18n_games", "merge_games.py")
    if not os.path.exists(mg):
        print("  ! merge_games.py not found — i18n.js NOT rebuilt")
        return
    r = subprocess.run([sys.executable, mg], capture_output=True, text=True,
                       cwd=os.path.join(STATIC, "i18n_games"))
    print("  " + (r.stdout.strip().splitlines() or ["(no output)"])[-1])
    if r.returncode != 0:
        sys.exit(f"merge_games.py failed:\n{r.stderr[:800]}")


def verify(targets, ex):
    """Every CID the app can reach must resolve to a contract that is actually live."""
    have = live_cids(ex)
    if have is None:
        print("  ! exec node unreachable — cannot verify")
        return False
    bad = []
    for path in sorted(glob.glob(os.path.join(STATIC, "*.js"))):
        _src = open(path, encoding="utf-8").read()
        # EVERY `const CID` / `const <NAME>_CID`, not a list of names: a list is how RESERVE_CID went unchecked
        for var, cid in re.findall(r'^const ((?:[A-Z]+_)?CID) = "([0-9a-z]+)";', _src, re.M):
            if cid not in have:
                bad.append(f"{os.path.basename(path)} {var} -> {cid}")
    fr = FAUCET_REWARDS
    if os.path.exists(fr):
        for cid in re.findall(r'\(\d+,\s*"([0-9a-z]+)"', open(fr, encoding="utf-8").read()):
            if cid not in have:
                bad.append(f"_faucet_rewards.py -> {cid}")
    undeployed = [g for g, c in targets.items() if c not in have]
    if bad or undeployed:
        for b in bad:
            print(f"  DEAD REFERENCE: {b}")
        if undeployed:
            print(f"  NOT DEPLOYED: {', '.join(undeployed)}")
        return False
    print(f"  every frontend + reward-table CID resolves to a live contract ({len(have)} deployed)")
    return True


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--l1", default=os.environ.get("NADO_L1_URL", "http://127.0.0.1:9173").rstrip("/"))
    ap.add_argument("--ex", default=os.environ.get("NADO_EX_URL", "http://127.0.0.1:9273").rstrip("/"))
    ap.add_argument("--fee", type=int, default=D.MIN_TX_FEE)
    ap.add_argument("--check", action="store_true", help="report only; change nothing")
    ap.add_argument("--wire-only", action="store_true", help="skip deploying; repoint + rebake i18n + verify")
    a = ap.parse_args()

    # CARRIED CONTRACTS (execnode/exec_genesis.py): when this generation started from a carried exec genesis every contract
    # already lives at its old id. target_cids() derives ids from the CURRENT code, and a contract upgraded in place keeps
    # the id of its first code — so a deploy here would create duplicates and rewire the frontends AWAY from the carried
    # contracts (their state and pots). INVARIANT: with a carried genesis this tool only verifies references.
    from execnode import exec_genesis as _EG
    if _EG.load():
        print("contracts were CARRIED (genesis_data/exec_genesis.json): verifying references only, deploying nothing")
        ok = verify({}, a.ex)
        sys.exit(0 if ok else 1)

    if a.check:
        targets, have = target_cids(), live_cids(a.ex)
        if have is None:
            sys.exit(f"exec node unreachable at {a.ex}")
        missing = [g for g, c in targets.items() if c not in have]
        print(f"live contracts: {len(have)}")
        print(f"up to date:     {len(D.GAMES) - len(missing)}/{len(D.GAMES)}")
        print(f"needs deploy:   {', '.join(missing) if missing else 'none'}")
        verify(targets, a.ex)
        return

    print("== deploy ==")
    targets = target_cids() if a.wire_only else do_deploy(a.l1, a.ex, a.fee)
    print("\n== wire ==")
    changes = wire(targets)
    for c in changes:
        print(f"  {c}")
    if not changes:
        print("  every reference was already current")
    print("\n== i18n ==")
    restamp()
    print("\n== verify ==")
    ok = verify(targets, a.ex)
    print("\nDONE" if ok else "\nDONE WITH PROBLEMS (see above)")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
