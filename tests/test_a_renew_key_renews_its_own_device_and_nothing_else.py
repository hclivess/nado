"""A RENEW KEY RENEWS ITS OWN DEVICE AND NOTHING ELSE (protocol.py "A RENEW-ONLY KEY", RENEW_KEY_HEIGHT; ops/auth_ops
renew_pop_message / renew_only_keys / renew_satisfied; ops/transaction_ops validate_origin + renew_scope).

#228 — the operator, 2026-12-13: "it was supposed to be its only function - motherfucking renewals … ONE DEVICE ONE
IDENTITY is the philosophy, the manual renewal is a hinderance". An app beside the device (apps/nado-tray) holds a key of
its OWN — the wallet key is never read — which the account authorises once, by an auth config whose `renew` policy names
it. That key may sign this account's `register`, renewing the device the account is already bound to, and nothing else.

Real node validation (validate_transaction at mempool and landing height), the real attestation kernel over synthetic
devices under test roots (tests/test_every_identity_class_can_renew.py's fixtures: a Windows Hello TPM PC, a Ledger),
apply and an exact revert. Under BOTH rule sets:
  PRE   below the gate a config carrying `renew` is refused, as any unknown field was — history replays unchanged;
  POST  1. the app's key is installed by the account's reconfig policy, proving possession over the address-bound
           renew message (the config-bound one is refused for it, and the renew message proves nothing for a key
           the signing policy names);
        2. it renews the account's bound TPM (a fresh statement from the same AIK) and its Ledger (statement-free) —
           accepted at mempool and landing height, the lease moves, the revert restores the state exactly;
        3. it is refused: another device, a referrer, a payment, an auth change, a messaging key, an alias, and a
           renewal once the device has moved to another account;
        4. the owner's own key keeps signing everything as before.
Run: NADO_TESTNET=1 NADO_ALLOW_PYTHON_KERNELS=1 python3 tests/test_a_renew_key_renews_its_own_device_and_nothing_else.py
"""
import os as _os, tempfile as _tempfile  # ISOLATION FIRST (CLAUDE.md rule 4): the fixtures module isolates again on import
_os.environ["HOME"] = _tempfile.mkdtemp(prefix="nado-renew-key-")
_os.environ["NADO_EXEC_STATE"] = _os.path.join(_os.environ["HOME"], "exec_state.json")
_os.environ["NADO_EXEC_DA"] = _os.path.join(_os.environ["HOME"], "exec_da")
import atexit, shutil; atexit.register(shutil.rmtree, _os.environ["HOME"], ignore_errors=True)
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_every_identity_class_can_renew as RC        # noqa: E402  fixtures only: its walks run under __main__
P, TO, kv_ops = RC.P, RC.TO, RC.kv_ops
from ops.account_ops import create_account, get_account, reflect_transaction   # noqa: E402
from ops.snapshot_ops import state_fingerprint                                   # noqa: E402
from ops import auth_ops                                                         # noqa: E402
from signatures import generate_keydict                                          # noqa: E402

R = RC.R
check = R.check
L, E0, MARGIN = P.EPOCH_LENGTH, RC.E0, RC.WALLET_MARGIN
GATE = E0 * L                                 # the renew policy exists from the binding epoch on


def verdict(tx, h):
    return RC.verdict(tx, h)


def both(tx):
    mb = int(tx["max_block"])
    return verdict(tx, mb - MARGIN) or verdict(tx, mb)


def renewal(owner, mb, device, signers, data=""):
    """A register for `owner` signed by `signers` (a list of keydicts) — the app's shape: a signature list, no top-level key."""
    body = TO.construct_register_tx(owner, mb, device=device)
    body["data"] = data
    return TO.sign_entries(body, signers)


def install(owner, app, h, pop=None, cfg=None):
    cfg = cfg or {"v": 1, "keys": [owner["public_key"], app["public_key"]], "sign": ["ID", 0], "reconf": ["ID", 0],
                  "renew": ["ID", 1]}
    pop = pop if pop is not None else {app["public_key"]: TO.renew_pop(owner["address"], app)}
    return TO.construct_auth_tx(owner["address"], [owner], {"op": "set", "cfg": cfg, "pop": pop}, P.MIN_TX_FEE, h)


def bind(kd, device_fn):
    h0 = E0 * L + MARGIN
    tx = RC.sealed(kd, h0, device_fn(h0))
    v = both(tx)
    assert v is None, v
    RC.land(tx)
    return tx


def main():
    RC.kv_ops.close_all(); RC.kv_ops.init_env()
    live_gate = P.RENEW_KEY_HEIGHT
    check("the gate is keyed on the live generation, live from block 1 after a reroll",
          "RENEW_KEY_HEIGHT = " in open(os.path.join(RC.ROOT, "protocol.py")).read() and live_gate > 1)

    pc, ledger = RC.TpmPC("rk_pc"), RC.Ledger()
    owner, app, stranger = generate_keydict(), generate_keydict(), generate_keydict()
    create_account(owner["address"], balance=100 * P.MIN_TX_FEE)
    bind(owner, lambda mb: pc.statement("c0", RC.challenge(owner["address"], mb)))
    check("the owner's PC is bound (tpm, leased)", str(get_account(owner["address"])["devkey"]).startswith("tpm:"))

    h_auth = E0 * L + 120
    # ---- PRE: below the gate `renew` does not exist ----------------------------------------------------------------
    P.RENEW_KEY_HEIGHT = h_auth + 1000
    v = verdict(install(owner, app, h_auth), h_auth)
    check("PRE: below the gate a config carrying renew is refused like any unknown field", v and "exactly v, keys, sign, reconf" in v, v)
    P.RENEW_KEY_HEIGHT = GATE

    # ---- POST 1: installing the app's key ----------------------------------------------------------------------------
    cfg = {"v": 1, "keys": [owner["public_key"], app["public_key"]], "sign": ["ID", 0], "reconf": ["ID", 0], "renew": ["ID", 1]}
    v = verdict(install(owner, app, h_auth, pop={app["public_key"]: TO.auth_pop(owner["address"], cfg, app)}), h_auth)
    check("the config-bound proof does not install a renew-only key (it proves over the address-bound message)",
          v and "proof of possession" in v, v)
    cfg_sign = {"v": 1, "keys": [owner["public_key"], app["public_key"]], "sign": ["THRESHOLD", 1, [["ID", 0], ["ID", 1]]],
                "reconf": ["ID", 0]}
    v = verdict(install(owner, app, h_auth, cfg=cfg_sign), h_auth)
    check("...and the renew message proves nothing for a key the signing policy names", v and "proof of possession" in v, v)
    v = verdict(install(owner, app, h_auth, pop={app["public_key"]: TO.renew_pop(stranger["address"], app)}), h_auth)
    check("a proof made for another account is refused", v and "proof of possession" in v, v)
    v = verdict(TO.construct_auth_tx(owner["address"], [app], {"op": "set", "cfg": cfg,
                "pop": {app["public_key"]: TO.renew_pop(owner["address"], app)}}, P.MIN_TX_FEE, h_auth), h_auth)
    check("the app cannot install itself — only the account's own key can", v is not None, v)
    tx_auth = install(owner, app, h_auth)
    v = verdict(tx_auth, h_auth)
    check("the account's key installs the app's renew key with its address-bound proof", v is None, v)
    reflect_transaction(tx_auth, RC.logger, block_height=h_auth)
    check("the config is on chain with its renew policy", (get_account(owner["address"]).get("auth") or {}).get("renew") == ["ID", 1])

    # ---- POST 2: it renews the bound device --------------------------------------------------------------------------
    e1 = E0 + 1200
    mb = e1 * L + MARGIN
    lease_before = kv_ops.lease_of(owner["address"], e1)
    tx = renewal(owner, mb, pc.statement("c1", RC.challenge(owner["address"], mb)), [app])
    v = both(tx)
    check("the app's key renews the account's bound PC (fresh statement, same AIK) — mempool and landing height", v is None, v)
    fp0 = state_fingerprint()
    RC.land(tx)
    check("the renewal moves the lease: present past the old expiry", RC.present(owner["address"], E0 + 1680 + 5), lease_before)
    RC.land(tx, revert=True)
    check("the revert restores the state exactly", state_fingerprint() == fp0)
    RC.land(tx)

    # ---- POST 3: and nothing else ------------------------------------------------------------------------------------
    e2 = e1 + 2
    mb2 = e2 * L + MARGIN
    other = RC.TpmPC("rk_other")
    v = both(renewal(owner, mb2, other.statement("x", RC.challenge(owner["address"], mb2)), [app]))
    check("refused: binding ANOTHER device", v and "only the device this identity is bound to" in v, v)
    v = both(renewal(owner, mb2, pc.statement("c2", RC.challenge(owner["address"], mb2)), [app],
                     data={"referrer": stranger["address"]}))
    check("refused: naming a referrer", v and "names no referrer" in v, v)
    pay = TO.sign_entries(TO.draft_transaction(owner["address"], stranger["address"], P.MIN_TX_FEE, None, RC.NOW, "", mb2)
                          | {"fee": P.MIN_TX_FEE}, [app])
    v = verdict(pay, mb2)
    check("refused: a payment", v and "signing policy" in v, v)
    cfg2 = {**cfg, "v": 2, "sign": ["THRESHOLD", 1, [["ID", 0], ["ID", 1]]]}       # the app granting itself spending
    v = verdict(TO.construct_auth_tx(owner["address"], [app], {"op": "set", "cfg": cfg2, "pop": {}}, P.MIN_TX_FEE, mb2), mb2)
    check("refused: changing the account's keys (granting itself the signing policy)", v and "auth set needs" in v, v)
    v = verdict(TO.construct_auth_tx(owner["address"], [app], {"op": "cancel"}, P.MIN_TX_FEE, mb2), mb2)
    check("refused: cancelling a pending change", v is not None, v)
    for rcp, data in (("msgkey", ""), ("alias", {"op": "register", "name": "renewkey"})):
        t = TO.draft_transaction(owner["address"], rcp, 0, None, RC.NOW, data, mb2) | {"fee": P.MIN_TX_FEE}
        if rcp == "msgkey":
            t["kem_pub"] = "00" * 1184
        v = verdict(TO.sign_entries(t, [app]), mb2)
        check(f"refused: {rcp}", v and "signing policy" in v, v)

    # ---- POST 4: the owner's own key keeps working --------------------------------------------------------------------
    e3 = e1 + 3
    mb3 = e3 * L + MARGIN
    v = both(renewal(owner, mb3, pc.statement("c3", RC.challenge(owner["address"], mb3)), [owner]))
    check("the owner's key still renews (its signing policy)", v is None, v)

    # ---- a hardware wallet: statement-free renewal by the app ---------------------------------------------------------
    hw, hw_app = generate_keydict(), generate_keydict()
    create_account(hw["address"], balance=100 * P.MIN_TX_FEE)
    bind(hw, lambda mb: ledger.statement(RC.challenge(hw["address"], mb)))
    t = install(hw, hw_app, h_auth)
    check("a Ledger-bound account installs an app key", verdict(t, h_auth) is None, verdict(t, h_auth))
    reflect_transaction(t, RC.logger, block_height=h_auth)
    v = both(renewal(hw, mb, None, [hw_app]))
    check("the app renews a hardware-wallet identity statement-free", v is None, v)

    # ---- the device moves away: the app can no longer renew this account ----------------------------------------------
    taker = generate_keydict()
    create_account(taker["address"], balance=0)
    e4 = e1 + 5
    mb4 = e4 * L + MARGIN
    move = RC.sealed(taker, mb4, pc.statement("t", RC.challenge(taker["address"], mb4)))
    check("the PC binds another account (a device may move once an epoch)", both(move) is None, both(move))
    RC.land(move)
    e5 = e4 + 2
    mb5 = e5 * L + MARGIN
    v = both(renewal(owner, mb5, pc.statement("c5", RC.challenge(owner["address"], mb5)), [app]))
    check("refused: renewing once the device has moved to another account", v and "has moved" in v, v)

    # ---- the renewer apps' own output (apps/nado-renew, tests/vectors/renew_key_vectors.json) -----------------------
    import json
    from hashing import blake2b_hash
    from signatures import verify, unhex
    vec = json.load(open(os.path.join(RC.ROOT, "tests", "vectors", "renew_key_vectors.json")))
    msg = unhex(blake2b_hash(["auth-renew-pop-v1", vec["chain_id"], vec["address"]]))
    check("the renewer's proof of possession verifies under the node's renew message",
          verify(signed=vec["pop"], public_key=vec["public_key"], message=msg))
    rt = vec["renewal"]
    body = {k: v for k, v in rt.items() if k not in ("txid", "signature")}
    check("the renewer's txid is the node's create_txid of its body", TO.create_txid(body) == rt["txid"])
    e = rt["signature"]
    check("...signed by the renewer's key as the one signature entry",
          isinstance(e, list) and len(e) == 1 and e[0]["public_key"] == vec["public_key"]
          and verify(signed=e[0]["signature"], public_key=vec["public_key"], message=unhex(rt["txid"])))
    node_shape = TO.sign_entries(TO.construct_register_tx(hw, 1000), [hw_app])
    check("...and carries exactly the fields the node's own renewal carries (no device, no referrer, no public_key)",
          set(rt) == set(node_shape) and rt["data"] == "" and rt["fee"] == 0 and rt["amount"] == 0, sorted(set(rt) ^ set(node_shape)))
    # the renewer's key of every offered scheme (apps/nado-renew RenewKey: a new key is SLH-DSA-128f, a stored one keeps
    # its scheme): the same seed is the same key as the node derives, and the node verifies its proof and its renewal
    from signatures import _keydict_from_seed
    got = {s["alg"]: s for s in vec["schemes"]}
    check("the renewer app makes a key of every offered scheme", set(got) == set(P.SIG_SCHEMES_OFFERED), sorted(got))
    for alg, s in sorted(got.items()):
        a = None if alg == P.SIG_DEFAULT else alg
        check(f"{alg}: the app's key from its seed is the node's key from that seed",
              _keydict_from_seed(unhex(s["seed"]), a)["public_key"] == s["public_key"])
        check(f"{alg}: the app's proof of possession verifies under the node's renew message",
              verify(signed=s["pop"], public_key=s["public_key"], message=msg, alg=a))
        e = s["renewal"]["signature"]
        check(f"{alg}: its renewal is one entry the node verifies, naming the scheme only when it is not ML-DSA-44",
              len(e) == 1 and e[0].get("alg") == a and TO.create_txid({k: v for k, v in s["renewal"].items() if k not in ("txid", "signature")}) == s["renewal"]["txid"]
              and verify(signed=e[0]["signature"], public_key=s["public_key"], message=unhex(s["renewal"]["txid"]), alg=a))

    # ---- A RENEWER OF EVERY OFFERED SCHEME (the operator, 2026-12-14: "we need to support all schemes, and will be
    # probably stepping away from ML-DSA-44") — the app's key is [alg, pubkey] in the config, its proof and its renewal
    # verified under that scheme, the renewal still fee-exempt (the scheme floor binds only a paying tx) ---------------
    # the scheme gates are live on the chain (SIG_SCHEME_KEYS_HEIGHT 123000, SIG_EVERYWHERE_HEIGHT 570420, SLHDSA128F_HEIGHT
    # 609480); the fixture's heights sit below them, so they are moved to its gate as RENEW_KEY_HEIGHT is, and put back
    live_sk, live_se, live_f = P.SIG_SCHEME_KEYS_HEIGHT, P.SIG_EVERYWHERE_HEIGHT, P.SLHDSA128F_HEIGHT
    P.SIG_SCHEME_KEYS_HEIGHT = P.SIG_EVERYWHERE_HEIGHT = P.SLHDSA128F_HEIGHT = GATE
    for alg in [a for a in P.SIG_SCHEMES_OFFERED if a != P.SIG_DEFAULT]:
        o2, app2 = generate_keydict(), generate_keydict(alg)
        create_account(o2["address"], balance=100 * P.MIN_TX_FEE)
        dev2 = RC.TpmPC("rk_" + alg)
        bind(o2, lambda mb, d=dev2, a=o2: d.statement("c0", RC.challenge(a["address"], mb)))
        cfg_a = {"v": 1, "keys": [o2["public_key"], [alg, app2["public_key"]]], "sign": ["ID", 0], "reconf": ["ID", 0],
                 "renew": ["ID", 1]}
        t = install(o2, app2, h_auth, cfg=cfg_a)
        v = verdict(t, h_auth)
        check(f"{alg}: the account installs a renewer of this scheme ([alg, pubkey], address-bound proof)", v is None, v)
        reflect_transaction(t, RC.logger, block_height=h_auth)
        rt = renewal(o2, mb, dev2.statement("c1", RC.challenge(o2["address"], mb)), [app2])
        v = both(rt)
        check(f"{alg}: ...and it renews the bound PC, fee 0", v is None and rt["fee"] == 0, v)
        v = both(renewal(o2, mb, RC.TpmPC("rk_x_" + alg).statement("x", RC.challenge(o2["address"], mb)), [app2]))
        check(f"{alg}: ...and only that device", v and "only the device this identity is bound to" in v, v)
    P.SIG_SCHEME_KEYS_HEIGHT, P.SIG_EVERYWHERE_HEIGHT, P.SLHDSA128F_HEIGHT = live_sk, live_se, live_f

    P.RENEW_KEY_HEIGHT = live_gate
    R.done("ALL PASS — a renew key renews its own device and nothing else")


if __name__ == "__main__":
    main()
