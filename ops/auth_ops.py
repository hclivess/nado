"""ACCOUNT AUTHENTICATION AS STATE (doc/key-rotation.md, Roadmap Track H).

An address may carry an auth config — a list of authenticators (ML-DSA-44, or from SIG_SCHEME_KEYS_HEIGHT any
offered scheme as [alg, pubkey]), a SIGNING policy (who may spend / act
for the address) and a RECONFIG policy (who may change the config) — so keys rotate and a stolen hot key can
be recovered while the address and everything keyed by it (bond, ramp, fidelity, aliases, exec balances)
stays. An account WITHOUT a config is exactly today's account: one key, the one the address was derived
from (PUBKEY-ONCE stores it on first use), both policies ID(0). That implicit config is computed, never
stored, so existing accounts change nothing — not their doc, not the root.

    auth = {"v": <int>, "keys": [<pubkey hex>, ...], "sign": <policy>, "reconf": <policy>}
    policy = ["ID", i] | ["THRESHOLD", k, [policy, ...]]        (depth <= AUTH_POLICY_MAX_DEPTH)

Account doc fields (schemaless extras, all consensus state inside the root because `accounts` is):
    auth          the installed config (absent = legacy)
    auth_pending  {"cfg", "eff", "txid"} — one partial-policy change waiting out AUTH_DELAY; EFFECTIVE at
                  heights >= eff WITHOUT a write: every reader asks effective_config(acc, height), so a
                  matured pending config authorizes deterministically on every node with no promotion tx
    auth_freeze   height until which partial-policy changes are refused (set by a recovery-key cancel)

auth_history (DUPSORT, in the root): address -> (from_height, version, keys) for every config that ever
authorized the address, so EVIDENCE about a past height (an equivocation proof for a block signed under a
since-rotated key) verifies against the keys that were valid THEN. auth_revert (node-local): the txid-keyed
exact inverse of every `auth` tx, so rollback restores the doc byte-for-byte (the h4260 lesson).

The wire shape is the multisig one: a configured account signs with `signature` = a LIST of
{"public_key", "signature"} entries (each an ML-DSA signature over the txid); a plain string signature +
top-level public_key is the single-entry case and stays valid for single-key policies. Generation-keyed:
protocol.AUTH_ACTIVE is False on this chain (the `auth` recipient is refused, no account can hold a config)
and True from block 0 of the next generation — nothing to delete later.
"""
import protocol as P
from protocol import (AUTH_MAX_KEYS, AUTH_POLICY_MAX_DEPTH, AUTH_DELAY, AUTH_FREEZE, AUTH_HISTORY_KEEP, MIN_TX_FEE)
from ops import kv_ops
from ops.address_ops import make_address
from signatures import verify, unhex
from hashing import blake2b_hash


def pop_message(sender: str, cfg: dict) -> bytes:
    """What a NEW authenticator signs to prove possession: a domain-tagged digest of (chain, account, config).
    Not the txid — the proof rides INSIDE the tx data, which the txid commits, so it cannot sign the txid.
    Bound to the chain, the account and the exact config, so it cannot be replayed onto another account or
    a different policy; re-signing the same config for the same account is the same statement."""
    return unhex(blake2b_hash(["auth-pop-v1", P.CHAIN_ID, sender, cfg]))


def renew_pop_message(sender: str) -> bytes:
    """What a key named ONLY by the `renew` policy signs to prove possession (protocol.py "A RENEW-ONLY KEY"). Bound to the
    chain and the account, not to the config: the app holding the key signs it knowing only the address, and hands it to
    the wallet, which then builds the config around it. Replaying it onto the same account re-offers the same narrow
    power, and only that account's reconfig policy can install it."""
    return unhex(blake2b_hash(["auth-renew-pop-v1", P.CHAIN_ID, sender]))


def renew_only_keys(cfg: dict) -> set:
    """Indices named by `renew` and by neither the signing nor the reconfig policy."""
    if "renew" not in cfg:
        return set()
    return policy_keys(cfg["renew"]) - policy_keys(cfg["sign"]) - policy_keys(cfg["reconf"])


def renew_satisfied(cfg: dict, signers) -> bool:
    """Do these signers satisfy the account's renew-only policy? (False when it has none.)"""
    return "renew" in cfg and policy_satisfied(cfg["renew"], signers)

PUBKEY_HEX = 2624          # ML-DSA-44 public key: 1312 bytes


# ---- keys of every offered scheme (protocol.SIG_SCHEME_KEYS_HEIGHT) -------------------------------------------------
# A config key is a bare pubkey string (ML-DSA-44, its only spelling) or [alg, pubkey] for another offered scheme; a
# signature entry names its scheme in `alg` (absent = ML-DSA-44). Every match below is on the PAIR (alg, pubkey), so a
# key never authorizes under a scheme it was not installed with, and key_authorized — which asks about a bare ML-DSA-44
# key (blocks, attestations, messaging) — can never match an [alg, pubkey] key.
def key_pair(k) -> tuple:
    """(alg, pubkey) of a config key."""
    return (P.SIG_DEFAULT, k) if isinstance(k, str) else (k[0], k[1])


def entry_pair(e) -> tuple:
    """(alg, pubkey) a signature entry claims."""
    return (e.get("alg") or P.SIG_DEFAULT, e.get("public_key"))


def valid_key(k, block_height) -> bool:
    """One config key in its one canonical spelling: an ML-DSA-44 pubkey string, or — from SIG_SCHEME_KEYS_HEIGHT —
    [alg, pubkey] with alg offered and not the default, the key exactly that scheme's size in lowercase hex."""
    if isinstance(k, str):
        return _is_hex(k, PUBKEY_HEX)
    if block_height is None or int(block_height) < P.SIG_SCHEME_KEYS_HEIGHT:
        return False
    return (isinstance(k, list) and len(k) == 2 and isinstance(k[0], str) and P.sig_scheme_live(k[0], block_height)
            and k[0] != P.SIG_DEFAULT and _is_hex(k[1], P.SIG_SCHEME_SIZES[k[0]][0]))


# ---- policy language ----------------------------------------------------------------------------------
def _is_hex(s, n=None):
    return isinstance(s, str) and (n is None or len(s) == n) and all(c in "0123456789abcdef" for c in s)


def validate_policy(policy, nkeys: int, depth: int = 0):
    """Shape-check a policy tree against `nkeys` authenticators. Raises AssertionError."""
    assert isinstance(policy, list) and policy, "policy must be a non-empty list"
    if policy[0] == "ID":
        assert len(policy) == 2 and isinstance(policy[1], int) and not isinstance(policy[1], bool), "ID needs one index"
        assert 0 <= policy[1] < nkeys, "ID index out of range"
        return
    if policy[0] == "THRESHOLD":
        assert depth < AUTH_POLICY_MAX_DEPTH, "policy nesting too deep"
        assert len(policy) == 3 and isinstance(policy[1], int) and not isinstance(policy[1], bool), "THRESHOLD needs k and a list"
        subs = policy[2]
        assert isinstance(subs, list) and subs and len(subs) <= AUTH_MAX_KEYS, "THRESHOLD needs 1..AUTH_MAX_KEYS sub-policies"
        assert 1 <= policy[1] <= len(subs), "THRESHOLD k must be within 1..len(subs)"
        for sp in subs:
            validate_policy(sp, nkeys, depth + 1)
        return
    raise AssertionError("unknown policy operator")


def policy_satisfied(policy, signers) -> bool:
    """True iff the set of authenticator indices `signers` satisfies `policy`. Pure."""
    if policy[0] == "ID":
        return policy[1] in signers
    k, subs = policy[1], policy[2]
    return sum(1 for sp in subs if policy_satisfied(sp, signers)) >= k


def policy_keys(policy) -> set:
    """Every authenticator index a policy mentions."""
    if policy[0] == "ID":
        return {policy[1]}
    out = set()
    for sp in policy[2]:
        out |= policy_keys(sp)
    return out


def validate_config(cfg, block_height=None):
    """Canonical-shape check of an auth config. Raises AssertionError. Returns (version, keys)."""
    base = {"v", "keys", "sign", "reconf"}
    # the optional fields, each from its own gate: a TRANSFER HOLD (protocol.py "DELAYED, CANCELLABLE TRANSFERS") and a
    # RENEW-ONLY policy (protocol.py "A RENEW-ONLY KEY"). Below a gate its field is refused like any unknown one.
    optional = ({"hold"} if P.transfer_hold_live(block_height) else set()) | ({"renew"} if P.renew_key_live(block_height) else set())
    assert isinstance(cfg, dict) and base <= set(cfg.keys()) <= base | optional, \
        "auth config must have exactly v, keys, sign, reconf" + (" (and optionally " + ", ".join(sorted(optional)) + ")" if optional else "")
    v = cfg["v"]
    assert isinstance(v, int) and not isinstance(v, bool) and v >= 1, "auth config version must be an int >= 1"
    keys = cfg["keys"]
    assert isinstance(keys, list) and 1 <= len(keys) <= AUTH_MAX_KEYS, f"auth config needs 1..{AUTH_MAX_KEYS} keys"
    assert all(valid_key(k, block_height) for k in keys), \
        "every authenticator must be a 2624-hex ML-DSA-44 public key" + (
            "" if block_height is None or int(block_height) < P.SIG_SCHEME_KEYS_HEIGHT else " or [alg, public key] of another offered scheme")
    # no two by one key: every scheme's key has its own length, so the hex alone decides
    assert len({key_pair(k)[1] for k in keys}) == len(keys), "duplicate authenticator"
    validate_policy(cfg["sign"], len(keys))
    validate_policy(cfg["reconf"], len(keys))
    if "renew" in cfg:
        validate_policy(cfg["renew"], len(keys))
    # every key must be reachable by SOME policy, else it is dead weight nobody can ever use to prove possession of
    assert policy_keys(cfg["sign"]) | policy_keys(cfg["reconf"]) | (policy_keys(cfg["renew"]) if "renew" in cfg else set()) \
        == set(range(len(keys))), "every authenticator must appear in the signing, reconfig or renew policy"
    if "hold" in cfg:
        h = cfg["hold"]
        assert isinstance(h, int) and not isinstance(h, bool) and 1 <= h <= P.HOLD_MAX, f"hold must be 1..{P.HOLD_MAX} blocks"
        # the signing keys alone must NOT satisfy the reconfig policy: a key that does both sends at once (below), so on a
        # one-key account the hold would bind nobody — refused rather than installed as a promise it cannot keep
        assert not policy_satisfied(cfg["reconf"], policy_keys(cfg["sign"])), \
            "a hold needs a reconfig policy the signing keys alone cannot satisfy (add a recovery key)"
    return v, keys


# ---- effective config ---------------------------------------------------------------------------------
def implicit_config(address: str, acc) -> dict:
    """The config a legacy account behaves as: its one derived key (known once PUBKEY-ONCE stored it),
    both policies ID(0). `keys` is [] before the first transaction — the key then rides in that tx and is
    checked by derivation (make_address) instead of membership."""
    pk = (acc or {}).get("public_key")
    key = pk
    if pk and make_address(pk) != address:
        # an account of another scheme: its stored key derives the address only under the scheme it was made with
        alg = next((a for a in P.SIG_SCHEMES_OFFERED if a != P.SIG_DEFAULT and make_address(pk, alg=a) == address), None)
        key = [alg, pk] if alg else pk
    return {"v": 0, "keys": [key] if pk else [], "sign": ["ID", 0], "reconf": ["ID", 0], "implicit": True}


def effective_config(address: str, acc, height) -> dict:
    """The config that authorizes `address` at `height`: a matured pending change (eff <= height), else the
    installed one, else the implicit legacy config. Pure function of (doc, height) — no write, so every
    node answers identically for the same committed state."""
    acc = acc or {}
    cfg = acc.get("auth")
    pend = acc.get("auth_pending")
    if pend and height is not None and int(pend["eff"]) <= int(height):
        return pend["cfg"]
    if cfg:
        return cfg
    return implicit_config(address, acc)


def is_configured(acc) -> bool:
    return bool(acc) and (acc.get("auth") is not None or acc.get("auth_pending") is not None)


def signer_index(pubkey: str, address: str, cfg: dict, alg=None):
    """Which authenticator `pubkey` under scheme `alg` (None = ML-DSA-44) is under `cfg`, or None. An implicit config
    with no stored key yet accepts the key that DERIVES the address under that scheme (the first-transaction case)."""
    keys = cfg.get("keys") or []
    want = (alg or P.SIG_DEFAULT, pubkey)
    for i, k in enumerate(keys):
        if key_pair(k) == want:
            return i
    if cfg.get("implicit") and not keys and isinstance(pubkey, str) and make_address(pubkey, alg=alg) == address:
        return 0
    return None


def entries_of(transaction) -> list:
    """Normalise a tx's authentication material to [{"public_key", "signature"}, ...]. A string signature
    with a top-level public_key is one entry; `None` public_key is left for the caller to resolve."""
    sig = transaction.get("signature")
    if isinstance(sig, list):
        return sig
    e = {"public_key": transaction.get("public_key"), "signature": sig}
    if transaction.get("alg"):                       # a single-key tx names its scheme at the top level
        e["alg"] = transaction["alg"]
    return [e]


def resolve_entries(transaction, cfg: dict) -> list:
    """entries_of, with a missing public_key filled in PUBKEY-ONCE style: when the config has exactly ONE
    authenticator that alone satisfies the signing policy, an entry that omits its key means that one. Any
    other omission stays None and fails verification (an ambiguous omission must never guess)."""
    entries = [dict(e) if isinstance(e, dict) else e for e in entries_of(transaction)]
    keys = cfg.get("keys") or []
    sole = [k for i, k in enumerate(keys) if policy_satisfied(cfg["sign"], {i})]
    for e in entries:
        # the sole key fills an omitted one only under its own scheme: an entry naming another scheme stays None and fails
        if isinstance(e, dict) and e.get("public_key") is None and len(sole) == 1 and \
                key_pair(sole[0])[0] == (e.get("alg") or P.SIG_DEFAULT):
            e["public_key"] = key_pair(sole[0])[1]
    return entries


def verify_entries(transaction, address: str, cfg: dict) -> set:
    """Verify every signature entry of `transaction` under `cfg` and return the set of authenticator indices
    that signed. Every entry must be valid (deterministic accept/reject; verification work bounded by
    AUTH_MAX_KEYS). Raises AssertionError."""
    entries = resolve_entries(transaction, cfg)
    assert entries and len(entries) <= AUTH_MAX_KEYS, "signature entries must be 1..AUTH_MAX_KEYS"
    message = unhex(transaction["txid"])
    signers = set()
    for e in entries:
        assert isinstance(e, dict), "signature entry must be an object"
        # the entry list is outside the txid: its keys and hex spelling are pinned by
        # transaction_ops.excluded_witness_check (audit 2026-09-25) — a new entry field must be added THERE too
        alg, pk = entry_pair(e)
        sig = e.get("signature")
        assert alg in P.SIG_SCHEME_SIZES and _is_hex(pk, P.SIG_SCHEME_SIZES[alg][0]) and isinstance(sig, str), \
            "signature entry needs public_key + signature hex"
        i = signer_index(pk, address, cfg, alg)
        assert i is not None, "signature by a key that does not authorize this account"
        assert i not in signers, "duplicate signature by the same authenticator"
        assert verify(signed=sig, public_key=pk, message=message, alg=None if alg == P.SIG_DEFAULT else alg), "invalid signature"
        signers.add(i)
    return signers


def signer_indices(transaction, address: str, cfg: dict) -> set:
    """The authenticator indices a tx's entries name — NO crypto (reflect trusts validate). Same mapping
    as verify_entries, so apply and validate agree on which policy the tx satisfied."""
    out = set()
    for e in resolve_entries(transaction, cfg):
        i = signer_index(e.get("public_key"), address, cfg, e.get("alg"))
        if i is not None:
            out.add(i)
    return out


# ---- transfer hold (protocol.py "DELAYED, CANCELLABLE TRANSFERS") ----------------------------------------------------
def hold_of(cfg: dict, height) -> int:
    """The transfer hold, in blocks, a config puts on its account at `height` (0 = none, and always 0 below the gate)."""
    return int(cfg.get("hold") or 0) if P.transfer_hold_live(height) else 0


def below_reconf_hold(transaction, cfg: dict, signers: set, height) -> int:
    """The hold this tx is under: the config's hold when its signers do NOT satisfy the reconfig policy, else 0 (the
    reconfig policy — hot AND recovery — acts at once, as it reconfigures at once)."""
    h = hold_of(cfg, height)
    return h if h and not policy_satisfied(cfg["reconf"], signers) else 0


def held_release(transaction, height):
    """The release height of a plain transfer `transaction` landing at `height`, or None when it is paid at once. A pure
    read of committed state and the tx's own entries — NO crypto (apply trusts validate, as signer_indices does) — so
    validation, apply and revert all ask the same question of the same state."""
    if transaction.get("multisig") is not None or int(transaction.get("amount") or 0) <= 0:
        return None
    acc = kv_ops.get_account(transaction["sender"])
    if not is_configured(acc):
        return None
    cfg = effective_config(transaction["sender"], acc, height)
    h = below_reconf_hold(transaction, cfg, signer_indices(transaction, transaction["sender"], cfg), height)
    return int(height) + h if h else None


# what a below-reconfig tx of a held account may not do: give a name away (a name is an asset, and the alias market sells it)
_HOLD_ALIAS_OPS_REFUSED = ("transfer", "unregister", "list")


def check_hold_limits(transaction, cfg: dict, signers: set, height):
    """Validation of a tx from a HELD account signed below its reconfig policy. Raises AssertionError. Value leaves such an
    account only as a held plain transfer: no other value-moving recipient, no name given away, a capped fee."""
    if not below_reconf_hold(transaction, cfg, signers, height):
        return
    assert int(transaction.get("fee") or 0) <= P.HOLD_FEE_CAP, \
        f"this account holds its transfers: a fee above {P.HOLD_FEE_CAP} needs the recovery key too"
    r = transaction.get("recipient")
    if int(transaction.get("amount") or 0) > 0:
        assert r not in P.RESERVED_RECIPIENTS, \
            "this account holds its transfers: only a plain payment leaves it without the recovery key"
    if r == "alias":
        assert (transaction.get("data") or {}).get("op") not in _HOLD_ALIAS_OPS_REFUSED, \
            "this account holds its transfers: giving a name away needs the recovery key too"


def key_authorized(pubkey: str, address: str, height=None, acc=None) -> bool:
    """May `pubkey`, signing ALONE, act for `address` (block signatures, status attestations, messaging,
    forum login — every single-key check that used to be proof_sender)? Legacy: the key derives the
    address. Configured: it is an authenticator that alone satisfies the SIGNING policy."""
    if acc is None:
        acc = kv_ops.get_account(address) if P.AUTH_ACTIVE else None
    # EVERY SCHEME FOR EVERY SURFACE (protocol.SIG_EVERYWHERE_HEIGHT): from the height the key is bound under the scheme
    # IT names (signatures.alg_of_key) — the address it derives with its own alg, or a config's [alg, pubkey]. Below it
    # an ML-DSA-44 key only, as before (a key of another scheme derived no such address and matched no bare key string).
    # INVARIANT: every caller verifies the signature under the same scheme (signatures.verify_with_key).
    # (an SLH-DSA key may be of either set from SLHDSA128F_HEIGHT — _key_algs — and the address commits to one of them,
    # so at most one set derives it; a config names its key as [alg, pubkey], so at most one set matches there too)
    algs = _key_algs(pubkey, height)
    if not P.AUTH_ACTIVE or not is_configured(acc):
        # ADDRESS_KEY_BIND_HEIGHT: deriving the address is not enough (its prefix is choosable) — the key must be
        # the one the account published. This is every block signature, status attestation and message login.
        from ops.address_ops import key_bound
        return any(make_address(pubkey, alg=a) == address for a in algs) \
            and key_bound(address, pubkey, height, account=acc if P.AUTH_ACTIVE else None)
    cfg = effective_config(address, acc, height)
    for a in algs:
        i = signer_index(pubkey, address, cfg, alg=a)
        if i is not None and policy_satisfied(cfg["sign"], {i}):
            return True
    return False


def _key_algs(pubkey, height):
    """The schemes a bare key is judged under at `height`, spelt as make_address and signer_index spell them (None =
    ML-DSA-44): from SIG_EVERYWHERE_HEIGHT every scheme live at the height that the key's length allows
    (signatures.algs_of_key) — ONE, except an SLH-DSA key from SLHDSA128F_HEIGHT, which may be of either set (both have
    32-byte keys) — and ML-DSA-44 below it."""
    if not P.sig_everywhere(height):
        return (None,)
    from signatures import algs_of_key
    out = tuple(None if a == P.SIG_DEFAULT else a for a in algs_of_key(pubkey) if P.sig_scheme_live(a, height))
    return out or (None,)


def key_alg_signed(pubkey, signed, height):
    """The ONE scheme a bare key signed `signed` (hex) under at `height`: of _key_algs, the one whose signature length
    `signed` has (protocol SIG_SCHEME_SIZES; every scheme's signature has its own size). For slashing evidence, whose
    offender is the address the key derives under the scheme it signed with."""
    algs = _key_algs(pubkey, height)
    if len(algs) > 1:
        algs = tuple(a for a in algs if isinstance(signed, str) and P.SIG_SCHEME_SIZES[a or P.SIG_DEFAULT][1] == len(signed))
    return algs[0] if algs else None


def key_valid_at(pubkey: str, address: str, height: int, judge_height=None) -> bool:
    """EVIDENCE check: was `pubkey` an authenticator of `address` at `height`? Answered from auth_history
    (the config with the greatest from_height <= height); before any history row the derived key is the
    only valid one. A rotated-away key's past double-signs therefore stay slashable."""
    # ADDRESS_KEY_BIND_HEIGHT: evidence keys too (forged slashing). The rule follows the JUDGING block (`judge_height`),
    # never the offence's own height — forged evidence could simply name an offence from before the gate. None (an
    # off-chain caller such as the watchtower) = judged under the rule.
    from ops.address_ops import key_bound
    algs = _key_algs(pubkey, judge_height)              # EVERY SCHEME FOR EVERY SURFACE: follows the JUDGING block too
    derives = any(make_address(pubkey, alg=a) == address for a in algs)
    if not P.AUTH_ACTIVE:
        return derives and key_bound(address, pubkey, judge_height)
    rows = [r for r in kv_ops.auth_history(address) if r[0] <= int(height)]
    if not rows:
        return derives and key_bound(address, pubkey, judge_height)
    # a config key is stored as the bare string (ML-DSA-44) or [alg, pubkey] (key_digests hashes it as written)
    return any(blake2b_hash(pubkey if a is None else [a, pubkey]) in rows[-1][2] for a in algs)


# ---- the `auth` transaction ---------------------------------------------------------------------------
def validate_auth_tx(transaction, block_height: int, signers: set):
    """Consensus validation of an `auth` tx (data = {"op": "set", "cfg", "pop"} | {"op": "cancel"} | {"op": "unhold", "at",
    "txid"}), given
    the verified signer set. Raises AssertionError. Pure read of committed state."""
    assert P.AUTH_ACTIVE, "account authentication is not active on this chain generation"
    assert transaction["amount"] == 0, "auth tx must have zero amount"
    assert transaction["fee"] >= MIN_TX_FEE, "auth tx fee below minimum"
    assert transaction.get("multisig") is None, "a multisig account has no auth config"
    d = transaction.get("data")
    assert isinstance(d, dict), "auth tx needs a data object"
    address = transaction["sender"]
    acc = kv_ops.get_account(address) or {}
    cur = effective_config(address, acc, block_height)
    pend = acc.get("auth_pending")
    pend_live = bool(pend) and int(pend["eff"]) <= int(block_height)
    op = d.get("op")
    if op == "unhold":
        # CANCEL A HELD TRANSFER: its coins go back to the sender. Before it is paid (the release block pays it first);
        # by whoever may cancel a pending config change — the signing policy, or a key only the reconfig policy names.
        assert P.transfer_hold_live(block_height), "held transfers do not exist below their gate"
        assert set(d.keys()) == {"op", "at", "txid"}, "unhold carries exactly at and txid"
        at, txid = d["at"], d["txid"]
        assert isinstance(at, int) and not isinstance(at, bool) and isinstance(txid, str) and _is_hex(txid, 64), \
            "unhold names a release height and a txid"
        row = kv_ops.hold_get(at, txid)
        # INVARIANT: row[0] must be the SIGNING account. An enrolment bond's row names the reserved "tpm_enrol"
        # (account_ops.TPM_BOND_HOLDER), which no account signs as, so no unhold can return a bond before its expiry.
        assert row is not None and row[0] == address, "no transfer of this account is held there"
        assert int(block_height) < at, "that transfer has been paid"
        allowed = policy_satisfied(cur["sign"], signers) or (signers & (policy_keys(cur["reconf"]) - policy_keys(cur["sign"])))
        assert allowed, "unhold needs the signing policy or a reconfig-only authenticator"
        return
    if op == "cancel":
        assert set(d.keys()) == {"op"}, "cancel carries no other fields"
        assert pend and not pend_live, "nothing pending to cancel"
        allowed = policy_satisfied(cur["sign"], signers) or (signers & (policy_keys(cur["reconf"]) - policy_keys(cur["sign"])))
        assert allowed, "cancel needs the signing policy or a reconfig-only authenticator"
        return
    assert op == "set", "auth op must be set or cancel"
    assert set(d.keys()) == {"op", "cfg", "pop"}, "set carries exactly cfg and pop"
    v, keys = validate_config(d["cfg"], block_height)
    assert v == int(cur.get("v", 0)) + 1, "auth config version must be current + 1"
    full = policy_satisfied(cur["reconf"], signers)
    partial = (not full) and policy_satisfied(cur["sign"], signers)
    assert full or partial, "auth set needs the reconfig policy (immediate) or the signing policy (pending)"
    if partial:
        assert not (pend and not pend_live), "a change is already pending"
        assert int(block_height) >= int(acc.get("auth_freeze", 0) or 0), "partial-policy changes are frozen"
    # proof of possession for every NEW key: its own signature over the txid. An unsatisfiable or
    # mistyped config can never be installed.
    pop = d["pop"]
    assert isinstance(pop, dict), "pop must map new public keys to signatures"
    # a key that SIGNED this tx has already proven possession (its signature over the txid verified); a
    # first-ever transaction from a legacy account therefore installs its own derived key without a pop
    # (alg, pubkey) pairs throughout: a key already installed under one scheme proves nothing about another
    have = {key_pair(k) for k in cur.get("keys") or []} | {
        entry_pair(e) for e in resolve_entries(transaction, cur)
        if signer_index(e.get("public_key"), address, cur, e.get("alg")) is not None}
    message = pop_message(address, d["cfg"])
    # a key named ONLY by `renew` proves possession over the address-bound renew message instead (renew_pop_message): the
    # app that holds it cannot know the config the wallet will build around it. Empty below RENEW_KEY_HEIGHT (no `renew`).
    renew_only = {key_pair(keys[i]) for i in renew_only_keys(d["cfg"])}
    new = [key_pair(k) for k in keys if key_pair(k) not in have]
    # pop is keyed by the pubkey hex alone: every scheme's key has its own length, so it names one key
    assert set(pop.keys()) == {pk for _, pk in new}, "pop must cover exactly the new authenticators"
    for alg, pk in new:
        msg = renew_pop_message(address) if (alg, pk) in renew_only else message
        assert isinstance(pop[pk], str) and verify(signed=pop[pk], public_key=pk, message=msg,
                                                   alg=None if alg == P.SIG_DEFAULT else alg), \
            "proof of possession failed"


def key_digests(keys) -> list:
    """auth_history stores blake2b digests of the authenticators, not the 1312-byte keys: LMDB caps a
    DUPSORT value at 511 bytes, and evidence only needs MEMBERSHIP (was this key valid then?), which a
    digest answers exactly as well."""
    return [blake2b_hash(k) for k in keys]


def _hist_row(from_height, cfg):
    return [int(from_height), int(cfg["v"]), key_digests(cfg["keys"])]


def _move(frm: str, to: str, amount: int, logger):
    from ops.account_ops import change_balance          # lazy: account_ops imports this module
    change_balance(address=frm, amount=-amount, logger=logger)
    change_balance(address=to, amount=amount, logger=logger)


def apply_auth_tx(transaction, block_height: int, logger, revert=False):
    """Apply / exactly revert an `auth` tx. Validation already ran; this only mutates. Journals the prior
    (auth, auth_pending, auth_freeze) triple and every auth_history row it adds or removes."""
    address, txid = transaction["sender"], transaction["txid"]
    if revert:
        found, prev_auth, prev_pend, prev_freeze, hist = kv_ops.auth_revert_pop(txid)
        if not found:
            return
        for op, row in reversed(hist or []):
            if op == "unhold":                       # an unhold's held transfer goes back into escrow, its row restored
                at, htx, held = row
                _move(held[0], P.HOLD_ESCROW, int(held[2]), logger)
                kv_ops.hold_put(at, htx, held[0], held[1], int(held[2]))
            elif op == "add":
                kv_ops.auth_history_del(address, *row)
            else:
                kv_ops.auth_history_put(address, *row)
        for field, val in (("auth", prev_auth), ("auth_pending", prev_pend), ("auth_freeze", prev_freeze)):
            if val is None:
                kv_ops.account_del_field(address, field)
            else:
                kv_ops.account_set_field(address, field, val)
        return
    acc = kv_ops.get_account(address) or {}
    prev = (acc.get("auth"), acc.get("auth_pending"), acc.get("auth_freeze"))
    cur = effective_config(address, acc, block_height)
    pend = acc.get("auth_pending")
    hist = []
    new_auth, new_pend, new_freeze = acc.get("auth"), pend, acc.get("auth_freeze")
    # a matured pending config IS the live one: materialise it (no history change — its row exists)
    if pend and int(pend["eff"]) <= int(block_height):
        new_auth, new_pend = pend["cfg"], None
    d = transaction["data"]
    signers = signer_indices(transaction, address, cur)
    by_recovery_only = bool(signers & (policy_keys(cur["reconf"]) - policy_keys(cur["sign"]))) \
        and not policy_satisfied(cur["sign"], signers)
    if d["op"] == "unhold":
        # the held coins go back: escrow -> sender, row deleted and journaled (in hist, so revert restores it exactly)
        at, htx = int(d["at"]), d["txid"]
        row = kv_ops.hold_get(at, htx)
        kv_ops.hold_del(at, htx); hist.append(["unhold", [at, htx, row]])
        _move(P.HOLD_ESCROW, row[0], int(row[2]), logger)
        if by_recovery_only:          # the recovery key stepped in: freeze partial changes, as its config cancel does
            new_freeze = int(block_height) + AUTH_FREEZE
    elif d["op"] == "cancel":
        row = _hist_row(new_pend["eff"], new_pend["cfg"])
        kv_ops.auth_history_del(address, *row); hist.append(["del", row])
        new_pend = None
        if by_recovery_only:
            new_freeze = int(block_height) + AUTH_FREEZE
    else:
        cfg = d["cfg"]
        if policy_satisfied(cur["reconf"], signers):
            if new_pend:                                   # an un-matured pending change is superseded
                row = _hist_row(new_pend["eff"], new_pend["cfg"])
                kv_ops.auth_history_del(address, *row); hist.append(["del", row])
                new_pend = None
            new_auth = cfg
            row = _hist_row(block_height, cfg)
            kv_ops.auth_history_put(address, *row); hist.append(["add", row])
        else:
            eff = int(block_height) + AUTH_DELAY
            new_pend = {"cfg": cfg, "eff": eff, "txid": txid}
            row = _hist_row(eff, cfg)
            kv_ops.auth_history_put(address, *row); hist.append(["add", row])
    # bounded history: prune the oldest rows beyond AUTH_HISTORY_KEEP (journaled, so revert restores them)
    rows = kv_ops.auth_history(address)
    for r in rows[:max(0, len(rows) - AUTH_HISTORY_KEEP)]:
        row = [r[0], r[1], list(r[2])]
        kv_ops.auth_history_del(address, *row); hist.append(["del", row])
    kv_ops.auth_revert_put(txid, prev[0], prev[1], prev[2], hist)
    for field, val in (("auth", new_auth), ("auth_pending", new_pend), ("auth_freeze", new_freeze)):
        if val is None:
            kv_ops.account_del_field(address, field)
        else:
            kv_ops.account_set_field(address, field, val)
    return True
