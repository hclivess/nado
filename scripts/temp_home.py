"""ONE WAY TO MAKE A THROWAWAY DIRECTORY THAT IS GONE AFTERWARDS: tests (tests/_harness.py), testnets, the operator jobs.

/tmp held 25 GB on 2026-12-23, most of it ours. A program that exits normally can remove its directory; one that is killed
(a test timeout, `systemctl stop`, which sends SIGTERM and skips atexit) cannot. So the directory's name carries the pid
of its owner, and every later call removes the directories of owners that no longer run. INVARIANT: nothing in this
repo that runs repeatedly calls tempfile.mkdtemp for its home; it calls temp_home (tests/test_no_run_leaves_files_behind.py).

Imports nothing from the node: it is what makes importing the node safe (CLAUDE.md rule 4)."""
import atexit
import os
import re
import shutil
import tempfile

_NAME = re.compile(r"pid(\d+)\.nado-[a-z0-9_]{8}$")
_REAL_HOME = os.path.expanduser("~")      # read before anything assigns HOME
KEEP_FAILED = 5          # failed testnet runs whose logs stay readable


def sweep(base=None):
    """Remove the directories temp_home made for processes that are gone. Own directories only; a reused pid keeps one."""
    base = base or tempfile.gettempdir()
    for e in os.scandir(base):
        m = _NAME.search(e.name)
        try:
            if m and e.is_dir(follow_symlinks=False) and e.stat(follow_symlinks=False).st_uid == os.getuid() \
                    and not os.path.exists(f"/proc/{m.group(1)}"):
                shutil.rmtree(e.path, ignore_errors=True)
        except FileNotFoundError:      # another run swept it first
            pass


def _remove(path, owner):
    if os.getpid() == owner:           # a forked child exiting must not take its parent's home with it
        shutil.rmtree(path, ignore_errors=True)


def temp_dir(prefix):
    """A directory removed when this process exits, or by the next caller if it was killed."""
    if os.path.isdir("/proc/self"):    # without /proc every owner would look dead
        sweep()
    path = tempfile.mkdtemp(prefix=f"{prefix}pid{os.getpid()}.nado-")
    atexit.register(_remove, path, os.getpid())
    return path


def own_tmp(prefix):
    """temp_dir as this process's temp directory, so whatever it or its children create there goes with it."""
    path = temp_dir(prefix)
    os.environ["TMPDIR"] = tempfile.tempdir = path
    return path


def temp_home(prefix):
    """own_tmp that is this process's HOME too. ASSIGNED, never setdefault: a shell always has HOME, and /root/nado is
    the live node's."""
    home = os.environ["HOME"] = own_tmp(prefix)
    return home


def finish(workdir, ok, keep=None):
    """End a testnet run: the chains go, and a failed run's *.log files move to `keep` (the newest KEEP_FAILED runs).
    Returns the log directory, or None."""
    kept = None
    if not ok:
        keep = keep or os.path.join(_REAL_HOME, ".cache", "nado-tests", "failed")
        kept = os.path.join(keep, os.path.basename(workdir))
        for d, _, files in os.walk(workdir):
            for f in files:
                if f.endswith(".log"):
                    to = os.path.join(kept, os.path.relpath(d, workdir))
                    os.makedirs(to, exist_ok=True)
                    shutil.copy2(os.path.join(d, f), to)
        runs = sorted(os.scandir(keep), key=lambda e: e.stat().st_mtime) if os.path.isdir(keep) else []
        for e in runs[:-KEEP_FAILED]:
            shutil.rmtree(e.path, ignore_errors=True)
    shutil.rmtree(workdir, ignore_errors=True)
    return kept
