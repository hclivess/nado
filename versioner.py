import json
import os
import subprocess

# repo root (this file lives there) — used instead of getcwd() so the stamp resolves regardless of the
# process's working directory (systemd may launch us from /).
_REPO_DIR = os.path.dirname(os.path.abspath(__file__))


def _network():
    """The chain this checkout runs, read from protocol.py's CHAIN_ID (as text: importing protocol here would pull in the
    whole node). A reroll changes it, so the version follows the network without anyone editing a label."""
    import re
    try:
        m = re.search(r'^CHAIN_ID = "([A-Za-z0-9._-]+)"', open(os.path.join(_REPO_DIR, "protocol.py")).read(), re.M)
        return m.group(1) if m else "nado"
    except Exception:
        return "nado"


def update_version():
    """The build stamp for /status, logs and the wallet: NETWORK + COMMIT DATE + COMMIT, e.g.
    'betanet-10+2026-12-13+91465497' ('+dirty' when tracked files are edited).

    NOT A RELEASE TAG ANY MORE (operator 2026-12-13: "the github release system no longer suits us and is confusing").
    Every node updates itself from main, continuously; the last tag (v1.0.0-beta.4, August) made every build since read
    'v1.0.0-beta.4-1655-g…' on a betanet-10 network — a stale label on every node (CLAUDE.md: never hard-code a label
    that changes). The network name comes from the chain, the date and hash from the commit.
    INVARIANT: only the characters peers accept for a status `version` (ops/peer_ops._STATUS_SHAPES: [A-Za-z0-9._+-],
    up to 64) — a node not yet updated refuses any other shape, so '+' separates the parts and the wallet shows ' · '.
    Falls back to the raw main ref (a .git dir but no git binary), then False (no git at all — read_version() maps that
    to 'na')."""
    net = _network()
    try:
        out = subprocess.check_output(["git", "log", "-1", "--format=%cs+%h", "--abbrev=8"],
                                      cwd=_REPO_DIR, stderr=subprocess.DEVNULL, text=True, timeout=5).strip()
        if out:
            dirty = subprocess.call(["git", "diff", "--quiet", "HEAD"], cwd=_REPO_DIR,
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5) == 1
            return f"{net}+{out}" + ("+dirty" if dirty else "")
    except Exception:
        pass
    try:
        with open(f"{_REPO_DIR}/.git/refs/heads/main") as version_file:
            return f"{net}+{version_file.read().strip()[:8]}"
    except Exception:
        return False


def set_version(version):
    """Persist the derived stamp into the untracked `version` file (JSON), relative to the process
    CWD — written at node startup so read_version() works even after the .git dir goes away."""
    with open("version", "w") as version_file:
        json.dump(version, version_file)


def read_version():
    """The version string surfaced in /status and logs: the cached `version` file if present, else
    a live git describe via update_version(), else 'na'. Never raises."""
    # `version` is a runtime-derived build artifact (git HEAD), NOT tracked in git — see .gitignore. Fall
    # back to reading HEAD directly (fresh clone before the first boot writes the file), then "na" (a tarball
    # deploy with neither the file nor a .git dir), so a missing file never crashes startup.
    try:
        with open("version", "r") as version_file:
            return json.load(version_file)
    except Exception:
        return update_version() or "na"


if __name__ == "__main__":
    new_version = update_version()
    if new_version:
        set_version(new_version)
    print(read_version())
