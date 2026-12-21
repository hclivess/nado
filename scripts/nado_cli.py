#!/usr/bin/env python3
"""
NADO CLI — every wallet/interface operation from the terminal, authenticated by your local keys.dat.

Design (lean + secure): each command just builds the SAME signed transaction the web interface builds
(reusing ops.transaction_ops.construct_* / create_transaction), then POSTs it to the node's existing public
`/submit_transaction`. The private key never leaves this process and there is NO new signing endpoint or trust
surface — the node validates a CLI tx exactly like a browser one (signature, PoSW, fees, quorum, …).

    python3 scripts/nado_cli.py <cmd> ...       # HOME=<node data home> selects private/keys.dat
    python3 scripts/nado_cli.py --node http://127.0.0.1:9173 send ndo… 12.5

Commands: info · send · register · bond · unbond · withdraw · alias · propose · vote · execute · collect
          bridge-deposit
          msig-address · msig-propose · msig-sign · msig-submit   (M-of-N multisig co-signing)
"""
import argparse, json, os, sys, urllib.error, urllib.request
from decimal import Decimal

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from ops.key_ops import load_keys, keyfile_found
from ops import transaction_ops as T
from config import get_timestamp_seconds
from hashing import create_nonce
import protocol as P
from protocol import CHAIN_ID, MIN_TX_FEE, TX_TARGET_MARGIN, ALIAS_REGISTRATION_FEE

DEC = 10 ** 10  # NADO has 10 decimals
# max_block headroom. EXACT-landing txs (bond/unbond/alias/governance — must land at exactly max_block) use a
# SMALL margin so the wait is short.
# FLEXIBLY-landing txs (value send, blob/collect, bridge, dividend_withdraw — land anywhere in the window) use
# the GENEROUS TX_TARGET_MARGIN so they don't expire before inclusion and re-gossip-flood "Target block too low".
MARGIN = 6
FLEX_MARGIN = TX_TARGET_MARGIN


def raw(nado):            # "12.5" NADO -> raw int
    """Convert a human NADO amount (str/float, e.g. "12.5") to raw integer units (10^10 per NADO)."""
    return int((Decimal(str(nado)) * DEC).to_integral_value())


def _get(node, path):
    """GET `path` from the node and return the parsed JSON body. An error status carrying a JSON body
    (e.g. /update answering 403 "disabled" on an opted-out node) is returned as that body — the node's
    verdict IS the answer, not a transport failure worth a traceback."""
    try:
        with urllib.request.urlopen(node + path, timeout=20) as r:  # nosec B310 # operator CLI: the operator's own node URL (literal http:// default or their flag), never peer input
            return json.load(r)
    except urllib.error.HTTPError as e:
        return json.load(e)


def _submit(node, tx):
    """POST a fully signed tx to the node's public /submit_transaction, print the node's verdict
    (validated exactly like a browser tx) plus the txid, and return acceptance as bool."""
    data = json.dumps(tx).encode()
    req = urllib.request.Request(node + "/submit_transaction", data=data,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=90) as r:  # nosec B310 # operator CLI: the operator's own node URL (literal http:// default or their flag), never peer input
        out = json.load(r)
    ok = bool(out.get("result")) if isinstance(out, dict) else False
    print(("✓ " if ok else "✗ ") + json.dumps(out)[:300])
    print("txid:", tx.get("txid"))
    return ok


def _tip(node):
    """Current chain-tip block number, used to aim max_block = tip + MARGIN."""
    return int(_get(node, "/get_latest_block")["block_number"])


def _draft(kd, recipient, amount, data, max_block):
    """Assemble the unsigned tx dict (same field set the web interface builds) for T.create_transaction."""
    return {"sender": kd["address"], "recipient": recipient, "amount": int(amount),
            "timestamp": get_timestamp_seconds(), "data": data, "nonce": create_nonce(),
            "public_key": kd["public_key"], "max_block": int(max_block), "chain_id": CHAIN_ID}


# ---- commands ------------------------------------------------------------------------------------
def c_info(kd, node, a):
    """Print address, balance/bonded, and mining status (registration, presence, lane weights). Read-only — no tx."""
    acc = _get(node, "/get_account?address=" + kd["address"])
    ms = _get(node, "/mining_status")
    print("address  ", kd["address"])
    print("balance  ", Decimal(acc.get("balance", 0)) / DEC, "NADO   bonded", Decimal(acc.get("bonded", 0)) / DEC)
    print("registered", acc.get("registered", 0), " present", ms.get("registered_present"),
          " open_weight", ms.get("my_open_weight"), " bonded_shares", ms.get("my_bonded_shares"))


def c_send(kd, node, a):
    """Sign and submit a plain transfer to an ndo… address or an alias, with optional memo and fee override."""
    # lowercase: alias recipients are all-lowercase on-chain, and ndo… addresses are lowercase hex
    # anyway — so `send Alice 1` behaves exactly like `send alice 1`.
    tx = T.create_transaction(_draft(kd, a.to.strip().lower(), raw(a.amount), a.memo or "", _tip(node) + FLEX_MARGIN),
                              kd["private_key"], raw(a.fee) if a.fee else MIN_TX_FEE, alg=kd.get("alg"))
    _submit(node, tx)


def c_bond(kd, node, a):
    """Lock `amount` NADO as bonded producer stake (bonded-lane mining weight)."""
    _submit(node, T.construct_bond_tx(kd, raw(a.amount), MIN_TX_FEE, _tip(node) + MARGIN))


def c_unbond(kd, node, a):
    """REQUEST the release of `amount` NADO of bonded stake. The coins do NOT move yet — they stay
    bonded (and slashable, and selection-weighted) until `withdraw` claims them after the delay."""
    _submit(node, T.construct_unbond_tx(kd, raw(a.amount), _tip(node) + MARGIN))


def c_cancel_unbond(kd, node, a):
    """Take back a pending unbond: the stake stays bonded and earns again from the block the cancel lands in
    (protocol.py "AN UNBOND STOPS EARNING AT ONCE"). Pays the network fee. The pending record is read from the node,
    because the cancel's data must match it exactly."""
    p = _get(node, "/get_unbond?address=" + kd["address"])
    pending = p.get("pending")
    if not pending:
        sys.exit("no pending unbond on " + kd["address"] + " — your stake is fully bonded already.")
    if not p.get("cancellable"):
        sys.exit("this chain does not take an unbond cancel yet (UNBOND_STOPS_EARNING_HEIGHT); try again after it.")
    print(f"keeping {Decimal(pending['amount']) / DEC} NADO bonded (cancelling the unbond due at block "
          f"{pending['release_block']})")
    _submit(node, T.construct_unbond_cancel_tx(kd, int(pending["amount"]), int(pending["release_block"]),
                                               int(p["height"]) + MARGIN))


def c_withdraw(kd, node, a):
    """Claim a MATURED unbond: bonded -> spendable. The second half of leaving savings.

    Nothing headless could build this. `unbond` only records the request, and the only code that ever
    finished the exit was the browser wallet's refreshUnbond() — so a node operator who unbonded had no
    way to get their coins back at all. Consensus validated the recipient the whole time; the CLI just
    had no command for it.

    The pending record (amount + release_block) is read from the node, because validation requires the
    tx data to match it EXACTLY. max_block is the deterministic landing block the maturity check is made
    against, so it must be >= release_block."""
    p = _get(node, "/get_unbond?address=" + kd["address"])
    pending = p.get("pending")
    if not pending:
        sys.exit("no pending unbond on " + kd["address"] + " — run `unbond <amount>` first.")
    tip, release = int(p["height"]), int(pending["release_block"])
    max_block = max(release, tip + MARGIN)
    if max_block - tip > TX_TARGET_MARGIN:
        sys.exit(f"unbond matures at block {release}, tip is {tip} ({release - tip} blocks / "
                 f"~{(release - tip) * 6 // 3600}h away). Re-run this once it is within "
                 f"{TX_TARGET_MARGIN} blocks — a tx targeting further out is refused by the mempool.")
    print(f"claiming {Decimal(pending['amount']) / DEC} NADO (matured at block {release}) "
          f"— landing at block {max_block}")
    _submit(node, T.construct_withdraw_tx(kd, int(pending["amount"]), release, max_block))


def c_alias(kd, node, a):
    """Register/transfer/unregister an alias; name and --to target are lowercased to the on-chain form."""
    # REGISTER carries the anti-squat fee (protocol.ALIAS_REGISTRATION_FEE, 10,000x MIN_TX_FEE); transfer
    # and unregister only need the ordinary minimum. Sending MIN_TX_FEE for a register is rejected outright
    # ("alias registration fee too low"), which made this command unusable for its main purpose.
    fee = ALIAS_REGISTRATION_FEE if a.op == "register" else MIN_TX_FEE
    _submit(node, T.construct_alias_tx(kd, a.op, a.name.strip().lower(), _tip(node) + MARGIN,
                                       fee, to=(a.to.strip().lower() if a.to else a.to)))


def c_collect(kd, node, a):
    """Submit the collect_dividend blob op to settle the sender's accrued presence dividend."""
    # presence-dividend collection: a blob op the exec node accrues + settles (doc/presence-dividend.md)
    _submit(node, T.construct_blob_tx(kd, {"op": "collect_dividend"}, _tip(node) + FLEX_MARGIN, MIN_TX_FEE))


def c_register(kd, node, a):
    """Open-lane mining registration — RETIRED at gen 25: an open-lane identity is a hardware-attested device
    now, and a node earns in the bonded lane."""
    # REFUSE FIRST. This command used to fetch the anchor, ask the node for its required T and run the full
    # sequential PoSW proof (minutes of CPU) — and only THEN raise "retired", so the user waited out a proof
    # that nothing would ever submit (found by pyflakes as an unused `proof`, 2026-09-30). Nothing may run
    # before this raise; tests/test_posw_prove_window.py pins that the CLI computes no proof.
    raise SystemExit("register: retired at gen 25 — open-lane registration needs a hardware-attested device; use the wallet on a phone, a TPM PC or a security key. Nodes earn in the bonded lane.")


def c_update(kd, node, a):
    """Trigger the node's integrated self-updater (GET /update): fast-forward onto origin/main of the
    official repo and restart on new code. The node forwards the ping to its linked peers (update wave),
    so pointing this at one node updates the whole reachable fleet."""
    print(json.dumps(_get(node, "/update?wave=1"), indent=1))


def _spend(a):   # shared treasury spend fields
    """Extract the treasury-spend identity tuple (recipient/amount/memo/nonce/expiry) shared by
    propose/vote/execute — votes only aggregate when every voter signs the exact same tuple."""
    return dict(recipient=a.to, amount=raw(a.amount), memo=a.memo or "", nonce=a.nonce, expiry=int(a.expiry))


def c_propose(kd, node, a):   # propose == cast a 'yes' vote that also opens the proposal (matches the web UI)
    """Open a treasury spend proposal by casting the first 'yes' vote on its spend tuple."""
    s = _spend(a)
    _submit(node, T.construct_treasury_vote_tx(kd, s["recipient"], s["amount"], s["memo"], s["nonce"],
                                               _tip(node) + MARGIN, s["expiry"], choice="yes"))


def c_vote(kd, node, a):
    """Cast a yes/no vote on an open treasury spend proposal (identified by its exact spend tuple)."""
    s = _spend(a)
    _submit(node, T.construct_treasury_vote_tx(kd, s["recipient"], s["amount"], s["memo"], s["nonce"],
                                               _tip(node) + MARGIN, s["expiry"], choice=a.choice))


def c_execute(kd, node, a):
    """Execute a treasury spend whose proposal reached quorum, paying the recipient from the treasury."""
    s = _spend(a)
    _submit(node, T.construct_treasury_execute_tx(kd, s["recipient"], s["amount"], s["memo"], s["nonce"],
                                                  _tip(node) + MARGIN, s["expiry"]))


def c_bridge_deposit(kd, node, a):
    """Deposit `amount` NADO into the bridge escrow."""
    _submit(node, T.construct_bridge_deposit_tx(kd, raw(a.amount), _tip(node) + MARGIN, MIN_TX_FEE))


# ---- multisig (opt-in M-of-N accounts, ops/multisig_ops.py) ---------------------------------------
# Flow: `msig-address` derives the shared account (fund it like any address); `msig-propose` drafts a
# spend + adds YOUR signature and writes a proposal JSON file; pass that file to each co-signer for
# `msig-sign`; whoever holds the threshold-th signature runs `msig-submit`. The proposal expires when
# the chain passes its max_block (~50 min of co-signing headroom) — re-propose if it goes stale.

def _msig_members(a):
    """Parse + canonicalize the --members list (comma-separated, any order -> sorted lowercase)."""
    return sorted(m.strip().lower() for m in a.members.split(",") if m.strip())


def c_msig_address(kd, node, a):
    """Derive the multisig address for --threshold/--members, locally (no node round-trip needed)."""
    from ops import multisig_ops as M
    members = _msig_members(a)
    M.validate_descriptor({"threshold": int(a.threshold), "members": members})
    print("address ", M.multisig_address(int(a.threshold), members))
    print("members ", "\n         ".join(members))
    print("threshold", a.threshold, "of", len(members))


def c_msig_propose(kd, node, a):
    """Draft a multisig spend, sign it with the local key (must be a member), and write the proposal
    JSON to --out for the co-signers. Fee defaults to the per-signature floor for the full member set."""
    from ops import multisig_ops as M
    members = _msig_members(a)
    # an entry pays its scheme's multiple (SIG_SCHEME_KEYS_HEIGHT): cover a member of the costliest scheme in every seat
    fee = raw(a.fee) if a.fee else MIN_TX_FEE * len(members) * max(P.SIG_SCHEME_SIZES[x][2] for x in P.SIG_SCHEMES_OFFERED)
    # generous target: co-signing takes real time; the mempool accepts up to tip+360
    tx = M.draft_multisig_spend(int(a.threshold), members, a.to.strip().lower(), raw(a.amount),
                                fee, _tip(node) + 300, a.memo or "")
    # a member of another scheme signs in it; --member: the member a PROTECTED account's rotated key signs for
    _, n = M.add_member_signature(tx, kd["private_key"], alg=kd.get("alg"), member=getattr(a, "member", None))
    with open(a.out, "w") as f:
        json.dump(tx, f)
    print("proposal written:", a.out)
    print("txid:", tx["txid"], " signatures:", n, "/", a.threshold, " expires at block", tx["max_block"])


def c_msig_sign(kd, node, a):
    """Add the local key's signature to a proposal file (verifies the txid matches the body first)."""
    from ops import multisig_ops as M
    with open(a.file) as f:
        tx = json.load(f)
    # a member of another scheme signs in it; --member: the member a PROTECTED account's rotated key signs for
    _, n = M.add_member_signature(tx, kd["private_key"], alg=kd.get("alg"), member=getattr(a, "member", None))
    with open(a.file, "w") as f:
        json.dump(tx, f)
    need = tx["multisig"]["threshold"]
    print("signed. signatures:", n, "/", need, ("— ready to msig-submit" if n >= need else "— pass the file on"))


def c_msig_submit(kd, node, a):
    """Submit a fully co-signed proposal file to the node."""
    with open(a.file) as f:
        tx = json.load(f)
    _submit(node, tx)


def main():
    """Parse args, load the local keys.dat (never sent anywhere), and dispatch to the command handler."""
    p = argparse.ArgumentParser(prog="nado_cli", description="NADO wallet ops from the terminal (signs with keys.dat).")
    p.add_argument("--node", default=os.environ.get("NADO_NODE", "http://127.0.0.1:9173"), help="node base URL")
    p.add_argument("--keys", default=None, help="path to keys.dat (default: $HOME/nado/private/keys.dat)")
    sub = p.add_subparsers(dest="cmd", required=True)

    sub.add_parser("info")
    s = sub.add_parser("send"); s.add_argument("to"); s.add_argument("amount"); s.add_argument("--memo"); s.add_argument("--fee")
    s = sub.add_parser("bond"); s.add_argument("amount")
    s = sub.add_parser("unbond"); s.add_argument("amount")
    sub.add_parser("withdraw")
    sub.add_parser("cancel-unbond")   # take back a pending unbond: the stake stays bonded and earns again
    s = sub.add_parser("alias"); s.add_argument("op", choices=["register", "transfer", "unregister"]); s.add_argument("name"); s.add_argument("--to")
    sub.add_parser("register")
    sub.add_parser("collect")
    sub.add_parser("update")   # ask the node to self-update from origin/main; it wave-forwards to its peers
    for name in ("propose", "vote", "execute"):
        s = sub.add_parser(name); s.add_argument("--to", required=True); s.add_argument("--amount", required=True)
        s.add_argument("--memo", default=""); s.add_argument("--nonce", required=True); s.add_argument("--expiry", required=True)
        if name == "vote": s.add_argument("--choice", choices=["yes", "no"], default="yes")
    s = sub.add_parser("bridge-deposit"); s.add_argument("amount")
    s = sub.add_parser("msig-address"); s.add_argument("--threshold", required=True); s.add_argument("--members", required=True)
    s = sub.add_parser("msig-propose"); s.add_argument("to"); s.add_argument("amount")
    s.add_argument("--threshold", required=True); s.add_argument("--members", required=True)
    s.add_argument("--memo", default=""); s.add_argument("--fee"); s.add_argument("--out", default="msig_proposal.json")
    s.add_argument("--member", help="the member address this key signs for, when it is a protected account's rotated key")
    s = sub.add_parser("msig-sign"); s.add_argument("file")
    s.add_argument("--member", help="the member address this key signs for, when it is a protected account's rotated key")
    s = sub.add_parser("msig-submit"); s.add_argument("file")

    a = p.parse_args()
    kf = a.keys or None
    if kf and not os.path.exists(kf):
        sys.exit("keys.dat not found: " + kf)
    if not kf and not keyfile_found():
        sys.exit("no keys.dat — start a node once (or pass --keys) to generate one.")
    kd = load_keys(kf) if kf else load_keys()

    cmds = {"info": c_info, "send": c_send, "bond": c_bond, "unbond": c_unbond, "withdraw": c_withdraw,
            "cancel-unbond": c_cancel_unbond,
            "alias": c_alias,
            "register": c_register, "collect": c_collect, "update": c_update, "propose": c_propose, "vote": c_vote,
            "execute": c_execute, "bridge-deposit": c_bridge_deposit,
            "msig-address": c_msig_address, "msig-propose": c_msig_propose,
            "msig-sign": c_msig_sign, "msig-submit": c_msig_submit}
    cmds[a.cmd](kd, a.node.rstrip("/"), a)


if __name__ == "__main__":
    main()
