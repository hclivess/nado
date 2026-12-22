"""A proof or signature that verifies to "false" is refused at every call site (#100, cf. namada-net/masp#114).

There, a verifier returned Ok(false) and its callers only asked whether it had returned Ok. Python has the same trap in
three shapes, and each is refused here over every call in the node's code:
  - a verdict nobody reads: `verify(...)` as a statement of its own, unless the function RAISES on a refusal;
  - a (ok, why) pair used as a truth value: a non-empty tuple is true, so `if verify_span(...)` accepts a refusal;
  - a pair or a verdict dict that is stored, and whose `ok` is never looked at.
The scan is itself tested on planted mistakes, so a green result is not a scan that finds nothing.

Run: python3 tests/test_no_caller_drops_a_verifiers_negative_verdict.py
"""
import ast
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERIFIER = re.compile(r"verif(y|ied)|check_sig|check_block_auth|evidence_ok|cert_verdict")

# A bare call is right only for these: they raise on a refusal, or (the undo shadow) they are a logged diagnostic.
RAISES = {"verify_register_device", "verify_register_device_ek", "verify_register_assertion", "undo_shadow_verify"}
PAIR_MODULES = {"stwo_js_native", "stwo_settle_native", "N"}        # .verify* returns (ok, why)
DICT_MODULES = {"attest_native", "_an"}                             # .verify* returns {"ok": ..., "reason": ...}
# (file, function): the stored verdict's `ok` is not read, and why that is right
JUDGED_ELSEWHERE = {
    ("ops/account_ops.py", "apply_tpm_enrol_tx"):
        "applies a message whose chain validation accepted with this same call; a refusal has no identity and raises",
    ("ops/invariants.py", "check_l1_supply"):
        "stricter than the shared verdict: it answers actual == expected, so a loss is refused as well as a mint",
}


def sources():
    for top in ("ops", "loops", "execnode"):
        for d, dirs, files in os.walk(os.path.join(ROOT, top)):
            dirs[:] = [x for x in dirs if x not in ("__pycache__", "games", "target")]
            yield from (os.path.join(d, f) for f in files if f.endswith(".py"))
    yield from (os.path.join(ROOT, f) for f in os.listdir(ROOT) if f.endswith(".py"))


def callee(call):
    """(receiver, name) of a call: attest_native.verify -> ("attest_native", "verify")."""
    f = call.func
    if isinstance(f, ast.Attribute):
        return (f.value.id if isinstance(f.value, ast.Name) else ""), f.attr
    return "", f.id if isinstance(f, ast.Name) else ""


def own_nodes(fn):
    """Every node of `fn` that is not inside a function nested in it."""
    stack = list(ast.iter_child_nodes(fn))
    while stack:
        n = stack.pop()
        yield n
        if not isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
            stack.extend(ast.iter_child_nodes(n))


def pair_functions(trees):
    """Names whose every definition answers with a tuple that starts with True or False."""
    kinds = {}
    for tree in trees:
        for fn in ast.walk(tree):
            if isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
                heads = [n.value.elts[0] for n in own_nodes(fn)
                         if isinstance(n, ast.Return) and isinstance(n.value, ast.Tuple) and n.value.elts]
                kinds.setdefault(fn.name, []).append(
                    any(isinstance(h, ast.Constant) and h.value is False for h in heads))
    return {name for name, ks in kinds.items() if all(ks)}


def findings(tree, rel, pairs):
    parent = {c: p for p in ast.walk(tree) for c in ast.iter_child_nodes(p)}
    for call in (n for n in ast.walk(tree) if isinstance(n, ast.Call)):
        recv, name = callee(call)
        is_pair = name in pairs or (recv in PAIR_MODULES and name.startswith("verify"))
        is_dict = name == "cert_verdict" or (recv in DICT_MODULES and name.startswith("verify"))
        if not (is_pair or is_dict or VERIFIER.search(name)):
            continue
        up, where = parent[call], f"{rel}:{call.lineno} {name}"
        if isinstance(up, ast.Await):
            up = parent[up]
        if isinstance(up, ast.Expr):
            if name not in RAISES and VERIFIER.search(name):
                yield f"{where}: the verdict is thrown away"
            continue
        if not (is_pair or is_dict):
            continue
        if isinstance(up, (ast.BoolOp, ast.UnaryOp, ast.Assert)) or (isinstance(up, (ast.If, ast.While, ast.IfExp))
                                                                     and up.test is call):
            yield f"{where}: a {'pair' if is_pair else 'dict'} used as a truth value is always true"
            continue
        if isinstance(up, ast.Assign):
            target = up.targets[0]
            if is_pair and isinstance(target, ast.Tuple):
                target = target.elts[0]
            fn = up
            while fn in parent and not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
                fn = parent[fn]
            if not isinstance(target, ast.Name) or (rel, getattr(fn, "name", "")) in JUDGED_ELSEWHERE:
                continue
            later = [n for n in ast.walk(fn) if isinstance(n, ast.Name) and n.id == target.id
                     and isinstance(n.ctx, ast.Load) and n.lineno >= up.lineno]
            if is_pair:
                read = bool(later)
            else:
                def asks_ok(n):
                    p = parent[n]
                    if isinstance(p, ast.Subscript):
                        return isinstance(p.slice, ast.Constant) and p.slice.value == "ok"
                    if isinstance(p, ast.Attribute) and p.attr == "get" and isinstance(parent[p], ast.Call):
                        a = parent[p].args
                        return bool(a) and isinstance(a[0], ast.Constant) and a[0].value == "ok"
                    return isinstance(p, ast.Return)        # handed to the caller, whose own call site is scanned
                read = any(asks_ok(n) for n in later)
            if not read:
                yield f"{where}: the verdict is stored and its `ok` is never read"


FAILS = []


def check(name, ok, detail=""):
    print(("PASS  " if ok else "FAIL  ") + name + (f" — {detail}" if detail and not ok else ""))
    if not ok:
        FAILS.append(name)


PLANTED = {
    "a signature check whose answer is thrown away": "def f():\n    verify(s, k, m)\n",
    "a pair in an if": "def f():\n    if settle_b2.verify_span(a):\n        return 1\n",
    "a negated pair": "def f():\n    if not stwo_js_native.verify(a):\n        return 1\n",
    "a pair in an assert": "def f():\n    assert N.verify(a)\n",
    "a verdict dict in an assert": "def f():\n    assert attest_native.verify_ek(c, t)\n",
    "a stored pair whose ok is never read": "def f():\n    ok, why = N.verify(a)\n    return 5\n",
    "a stored verdict whose ok is never read": "def f():\n    v = attest_native.verify_ek(c, t)\n    return v['identity']\n",
}
HONEST = ("def f():\n    ok, why, post = settle_b2.verify_span(a)\n    if not ok:\n        return why\n"
          "    v = cert_verdict(g, t)\n    assert v.get('ok')\n    if not verify(s, k, m):\n        raise ValueError\n"
          "    verify_register_device(tx, h)\n    return attest_native.verify_ek(c, t)\n")

trees = {os.path.relpath(p, ROOT): ast.parse(open(p, encoding="utf-8").read()) for p in sources()}
pairs = pair_functions(trees.values())
check("the scan knows the settlement verifier answers with a pair", "verify_span" in pairs, sorted(pairs)[:20])
for what, code in PLANTED.items():
    check(f"the scan finds {what}", len(list(findings(ast.parse(code), "planted.py", pairs))) == 1)
check("the scan accepts the honest forms", not list(findings(ast.parse(HONEST), "honest.py", pairs)))
found = [f for rel, tree in sorted(trees.items()) for f in findings(tree, rel, pairs)]
check("no call in the node drops a verifier's refusal", not found, "\n      " + "\n      ".join(found))

print("ALL PASS" if not FAILS else f"{len(FAILS)} FAILED: {FAILS}")
sys.exit(1 if FAILS else 0)
