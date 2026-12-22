"""Rollback restores what a block overwrote from a JOURNAL, never by re-deriving it (CLAUDE.md, "Rollback must be the exact
inverse"). Each journal answers three things: the prior value exactly, "there was no prior value", and "no record"."""
import _harness
HOME = _harness.isolate("nado-test-journals-")
from genesis import create_indexers, make_folders
make_folders(); create_indexers()
from ops import kv_ops as K

T = _harness.Report()
REC = dict(zip(K._TPM_ENROL_FIELDS, ("open", "ek", "pub", "name", "pub2", "owner", 5, [], [], None, 0, [], 0)))
REC2 = {**REC, "pool": [["a", 1]], "k": 3, "missed": []}
A = "ndo" + "1" * 46

# (name, put(value), pop(), values that must come back, the answer for "no record"); None among the values = "was unset"
CASES = (
    ("bond_since", lambda v: K.bond_since_revert_put("t", v), lambda: K.bond_since_revert_pop("t"), [(41, 41), (None, None)], None),
    ("alias listing", lambda v: K.alias_list_revert_put("t", v), lambda: K.alias_list_revert_pop("t"),
     [([5, "x"], (True, [5, "x"])), (None, (True, None))], (False, None)),
    ("message key", lambda v: K.msgkey_revert_put("t", v), lambda: K.msgkey_revert_pop("t"),
     [("ab", (True, "ab")), (None, (True, None))], (False, None)),
    ("public key", lambda v: K.pubkey_revert_put("t"), lambda: K.pubkey_revert_pop("t"), [(1, True)], False),
    ("heartbeat", lambda v: K.hb_revert_put(7, A, *v), lambda: K.hb_revert_pop(7, A),
     [((6, -2, ["dk", None]), (6, -2, ["dk", None])), ((6, 1), (6, 1, None))], None),
    ("execution summary", lambda v: K.execsum_revert_put(90, 40, v), lambda: K.execsum_revert_pop(90),
     [({"dc": 3}, (40, {"dc": 3})), (None, None)], None),
    ("account keys", lambda v: K.auth_revert_put("t", *v), lambda: K.auth_revert_pop("t"),
     [(([1], None, 9, None), (True, [1], None, 9, None))], (False, None, None, None, None)),
    ("idle sweep", lambda v: K.gc_revert_put(9, v), lambda: K.gc_revert_pop(9), [({"rows": [1, 2]}, {"rows": [1, 2]})], None),
    ("released holds", lambda v: K.hold_release_journal(9, v), lambda: K.hold_release_journal(9, pop=True),
     [([(3, "t", [A, 5])], [(3, "t", [A, 5])])], []),
    ("chip enrolment", lambda v: K.tpm_enrol_revert_put(9, "e", v), lambda: K.tpm_enrol_revert_pop(9, "e"),
     [(REC, (True, REC)), (REC2, (True, REC2)), (None, (True, None))], (False, None)),
    ("chip's open enrolment", lambda v: K.tpm_enrol_open_revert_put(9, "ek", v), lambda: K.tpm_enrol_open_revert_pop(9, "ek"),
     [("e1", (True, "e1")), (None, (True, None))], (False, None)),
    ("chip retries", lambda v: K.tpm_retry_revert_put(9, "ek", *v), lambda: K.tpm_retry_revert_pop(9, "ek"),
     [((2,), (True, 2, "ek")), ((2, "ek:me"), (True, 2, "ek:me"))], (False, 0, "ek")),
    ("device binding", lambda v: K.devbind_revert_put(7, A, "key", *v), lambda: K.devbind_revert_pop(7, A),
     [((None,), ("key", None, -1, "lease", None, False, None, None)),
      ((("b", 3), "dk", True), ("key", "b", 3, "lease", "dk", True, None, None)),
      ((("b", 3, "perm"), "dk", True, "b", [(1, 2)]), ("key", "b", 3, "perm", "dk", True, "b", [(1, 2)]))], None),
)
norm = lambda v: [norm(x) for x in v] if isinstance(v, (list, tuple)) else v
for name, put, pop, values, none in CASES:
    bad = [] if norm(pop()) == norm(none) else [("before any record", none)]
    for v, want in values:
        put(v)
        got, again = pop(), pop()
        if norm(got) != norm(want) or norm(again) != norm(none):
            bad.append((v, got, want, again))
    T.check(f"{name}: the prior value comes back exactly, once, and no record is told apart from no value", not bad, bad)

# Two messages about one chip in one block: the journal holds the state BEFORE THE BLOCK.
K.tpm_enrol_revert_put(9, "e", None); K.tpm_enrol_revert_put(9, "e", REC)
K.tpm_enrol_open_revert_put(9, "ek", "e0"); K.tpm_enrol_open_revert_put(9, "ek", "e1")
K.tpm_retry_revert_put(9, "ek", 1); K.tpm_retry_revert_put(9, "ek", 2)
got = (K.tpm_enrol_revert_pop(9, "e"), K.tpm_enrol_open_revert_pop(9, "ek"), K.tpm_retry_revert_pop(9, "ek"))
T.check("the first write in a block wins", got == ((True, None), (True, "e0"), (True, 1, "ek")), got)

import re
names = {n[:-len("_revert_pop")] for n in dir(K) if n.endswith("_revert_pop")}
tested = set(re.findall(r"K\.(\w+)_revert_pop", open(__file__, encoding="utf8").read()))
T.check("every *_revert_pop of the store is covered here", names <= tested, names - tested)

T.done("ALL PASS — every journal is the exact inverse")
