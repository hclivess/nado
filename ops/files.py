"""Replacing a file on disk, in one place.

Every record the node keeps beside its database (peers.dat, the statistics, the mempool, the settle stash) is rewritten
whole. A plain truncate-and-write shows a reader half a file and leaves half a file after a crash, so the new content
goes to a temporary sibling that is then renamed over the old one: a reader sees the old file or the new one.

`durable=True` also waits until the data is on the disk before the rename. Use it for what the node cannot rebuild; a
statistic or a cache does not need the wait.

INVARIANT: write a node file through here. Three writers keep their own on purpose: ops/da_store.py and
execnode/state.py (their temporary name must stay outside their own naming scheme) and the stand-alone root scripts.
"""
import json
import os


def replace_file(path: str, data, *, durable: bool = False) -> None:
    """Make `path` hold exactly `data` (str or bytes), creating its directory when that is missing."""
    folder = os.path.dirname(path)
    if folder:
        os.makedirs(folder, exist_ok=True)
    tmp = f"{path}.tmp"
    with open(tmp, "wb" if isinstance(data, (bytes, bytearray)) else "w") as f:
        f.write(data)
        if durable:
            f.flush()
            os.fsync(f.fileno())
    os.replace(tmp, path)


def write_json(path: str, obj, *, durable: bool = False, **dumps) -> None:
    """replace_file with `obj` as JSON; `dumps` goes to json.dumps. The text is built first, so an object that cannot
    be written leaves the old file and no temporary behind."""
    replace_file(path, json.dumps(obj, **dumps), durable=durable)
