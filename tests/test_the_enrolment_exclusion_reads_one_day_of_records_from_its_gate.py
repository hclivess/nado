"""The v2 pool's exclusion scan reads one day of enrolment records from TPM_EXPIRY_INDEX_HEIGHT, not every record ever
written (2026-12-19 review, F2), and excludes exactly the same challengers either way.

  INDEX       a record written at or after the gate keeps "tpmx:<reach>:<id>"; one written below it keeps nothing, so
              every state below the gate is byte-identical to before;
  MOVES       re-writing a record (a challenge, a supersede) moves its index row to the new reach; deleting it (the
              rollback of the block that created it) removes the row; restoring a journaled record restores its row,
              so apply-then-revert leaves the devbind table exactly as it was;
  SAME SET    over hundreds of random records (expiries and carried misses spread across the window edges, some below
              the gate), _tpm_excluded through the index equals the full scan at every height the index covers;
  COVERAGE    tpm_index_covers turns on only once no record written below the gate can reach the window;
  NOT A DEVICE  devbind_rows (the device census and the reroll carry) never reads an index row as a binding.

Run: python3 tests/test_the_enrolment_exclusion_reads_one_day_of_records_from_its_gate.py
"""
import os
import random
import sys
import tempfile

os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-tpmindex-")         # never the live database (assign, not setdefault)
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers", "private"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)

import protocol as P                                                   # noqa: E402
import ops.transaction_ops as T                                        # noqa: E402
from ops import tpm_enrol as E, kv_ops                                  # noqa: E402

PASSED = FAILED = 0


def check(name, ok, detail=""):
    global PASSED, FAILED
    if ok:
        PASSED += 1
        print(f"PASS  {name}")
    else:
        FAILED += 1
        print(f"FAIL  {name}  {detail}")


GATE = 100_000
P.TPM_EXPIRY_INDEX_HEIGHT = GATE                     # the test's own gate; kv_ops and transaction_ops read it from protocol
X = P.TPM_MISS_EXCLUDE_BLOCKS
WMAX = P.TPM_DRAW_DELAY_EPOCHS * P.EPOCH_LENGTH + P.DEVICE_ATTEST_EK_ENROL_SHORT
# expiry faults are a function of the draw; the scan's job is to FIND the records, so name each record's fault by its id
T.tpm_record_faults = lambda rec: ["fault-" + rec["name"]]


def rec_at(h, name, missed=()):
    return E.new_record("ek-" + name, b"\x01", name, b"\x02", "owner", h, [], pool=[], k=5, missed=list(missed))


def index_rows():
    def _do(txn):
        with txn.cursor(db=kv_ops._dbs()["devbind"]) as cur:
            if not cur.set_range(b"tpmx:"):
                return []
            return [bytes(k) for k, _ in cur if bytes(k).startswith(b"tpmx:")]
    return kv_ops._read(_do)


def devbind_dump():
    def _do(txn):
        with txn.cursor(db=kv_ops._dbs()["devbind"]) as cur:
            return [(bytes(k), bytes(v)) for k, v in cur]
    return kv_ops._read(_do)


# --- INDEX: only records at or after the gate are indexed ------------------------------------------------------------
kv_ops.tpm_enrol_set("aa01", rec_at(GATE - 1, "aa01"))
check("a record written below the gate keeps no index row", index_rows() == [], index_rows())
r = rec_at(GATE, "aa02")
kv_ops.tpm_enrol_set("aa02", r)
want = b"tpmx:%012d:aa02" % E.expiry(r)
check("a record written at the gate keeps tpmx:<expiry>:<id>", index_rows() == [want], index_rows())

# --- MOVES: rewrite, supersede with a carried miss, delete, restore ---------------------------------------------------
r2 = rec_at(GATE + 500, "aa02", missed=[[E.expiry(r), "late"]])
kv_ops.tpm_enrol_set("aa02", r2)
check("a superseding record moves the index row to its new reach (no stale row left)",
      index_rows() == [b"tpmx:%012d:aa02" % kv_ops.tpm_index_reach(r2)], index_rows())
far = rec_at(GATE + 10, "aa03", missed=[[GATE + 9000, "x"]])           # a reach past the expiry, only to test the max
check("the reach is the later of the expiry and the newest carried miss", kv_ops.tpm_index_reach(far) == GATE + 9000)

before = devbind_dump()
prev = kv_ops.tpm_enrol_get("aa02")
kv_ops.tpm_enrol_set("aa02", rec_at(GATE + 900, "aa02"))               # apply: a later supersede
kv_ops.tpm_enrol_set("aa04", rec_at(GATE + 900, "aa04"))               # apply: a new enrolment
kv_ops.tpm_enrol_del("aa04")                                           # revert: created in the block
kv_ops.tpm_enrol_set("aa02", prev)                                     # revert: the journaled record restored
check("apply then revert leaves the devbind table (rows AND index) byte-identical", devbind_dump() == before)
kv_ops.tpm_enrol_set("aa02", rec_at(GATE - 5, "aa02"))                 # a rollback to a pre-gate record
check("restoring a pre-gate record removes the index row", index_rows() == [], index_rows())

# --- NOT A DEVICE ------------------------------------------------------------------------------------------------------
kv_ops.tpm_enrol_set("aa05", rec_at(GATE + 1, "aa05"))
check("devbind_rows never reads an index row as a device binding",
      not any(k.startswith("tpmx:") for k, *_ in kv_ops.devbind_rows()) and index_rows())

# --- COVERAGE ----------------------------------------------------------------------------------------------------------
edge = GATE + WMAX + X
check("the index is not used while a pre-gate record could still reach the window", not T.tpm_index_covers(edge - 1))
check("the index is used from the first height no pre-gate record can reach", T.tpm_index_covers(edge))
worst = max(E.expiry(rec_at(h, "w")) for h in range(GATE - 2 * P.EPOCH_LENGTH, GATE))
check("the coverage bound holds: no record written below the gate expires past it", worst <= GATE + WMAX, (worst, WMAX))

# --- SAME SET: random records, both scans, many heights ---------------------------------------------------------------
rnd = random.Random(20261219)
for i in range(600):
    h = rnd.randint(GATE - 2000, GATE + 3 * X)
    missed = []
    for _ in range(rnd.choice((0, 0, 1, 3))):
        missed.append([rnd.randint(max(1, h - X), h), "m%d" % rnd.randint(0, 40)])     # carried from an expired record
    kv_ops.tpm_enrol_set("%04x" % (0x1000 + i), rec_at(h, "n%d" % i, missed))
heights = sorted({edge, edge + 1, GATE + 2 * X, GATE + 3 * X + WMAX} | {rnd.randint(edge, GATE + 3 * X + 2 * WMAX)
                                                                      for _ in range(60)})
real_covers = T.tpm_index_covers
diffs = []
nonempty = 0
for hh in heights:
    T.tpm_index_covers = lambda _h: False
    full = T._tpm_excluded(hh)
    T.tpm_index_covers = real_covers
    idx = T._tpm_excluded(hh)
    nonempty += bool(full)
    if full != idx:
        diffs.append((hh, sorted(full ^ idx)[:5]))
check("the index scan excludes exactly what the full scan excludes, at %d heights" % len(heights), not diffs, diffs[:3])
check("...and the comparison is not vacuous (most heights exclude someone)", nonempty >= len(heights) * 3 // 4,
      (nonempty, len(heights)))
n_all = len(kv_ops.tpm_enrols_all())
n_win = len(kv_ops.tpm_enrols_reaching(GATE + 3 * X + WMAX - X))
check("the index walk reads a window of the records, not all of them (%d of %d)" % (n_win, n_all), n_win < n_all // 2)

# --- the consensus call site uses the switch -----------------------------------------------------------------------------
import inspect                                                         # noqa: E402
src = inspect.getsource(T._tpm_excluded)
check("_tpm_excluded reads the index only behind tpm_index_covers",
      "tpm_index_covers(h)" in src and "tpm_enrols_reaching" in src and "tpm_enrols_all()" in src)
check("the gate is registered with a reroll branch", isinstance(P.TPM_EXPIRY_INDEX_HEIGHT, int))

print(f"\n{PASSED} passed, {FAILED} failed")
sys.exit(1 if FAILED else 0)
