"""A secret that opens one side of a swap opens the other: exactly 32 bytes on NADO (from HTLC_EXACT_FORM_HEIGHT) and in the
Bitcoin script (deadlines from SIZED_FROM), and a hashlock is lowercase. Below the gate the old forms replay as they were
judged, and a Bitcoin swap agreed under the first script keeps its address."""
import _harness
_harness.isolate("nado-test-secret32-")
import os, sys, json, hashlib, logging, subprocess
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT); sys.path.insert(0, os.path.join(ROOT, "scripts"))
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
logger = logging.getLogger("s32"); logger.addHandler(logging.NullHandler())
from genesis import create_indexers
create_indexers()
from protocol import HTLC_EXACT_FORM_HEIGHT as GATE, CHAIN_ID, MIN_TX_FEE
from ops import kv_ops
from ops.account_ops import create_account
from ops.transaction_ops import validate_transaction, create_txid
from signatures import generate_keydict, sign, unhex
import otc_btc_leg as B

T = _harness.Report()
A, C = generate_keydict(), generate_keydict()
for k in (A, C):
    create_account(k["address"], balance=10**12)
    kv_ops.account_set_field(k["address"], "public_key", k["public_key"])


def verdict(kd, recipient, data, h, amount=0, fee=0):
    tx = {"sender": kd["address"], "recipient": recipient, "amount": amount, "fee": fee, "data": data, "timestamp": 1,
          "nonce": f"{recipient}{h}", "public_key": kd["public_key"], "max_block": h, "chain_id": CHAIN_ID}
    tx["txid"] = create_txid(tx)
    tx["signature"] = sign(kd["private_key"], unhex(tx["txid"]))
    try:
        validate_transaction(tx, logger, block_height=h)
        return "ok"
    except AssertionError as e:
        return str(e)


def claim(pre, h):
    hid = hashlib.sha256(f"{pre}{h}".encode()).hexdigest()
    kv_ops.htlc_put(hid, {"sender": A["address"], "claimant": C["address"], "amount": 5, "expiry": GATE + 5000,
                          "hashlock": hashlib.sha256(bytes.fromhex(pre)).hexdigest(), "status": "open"})
    return verdict(C, "htlc_claim", {"htlc_id": hid, "preimage": pre}, h)


def lock(H, h):
    return verdict(A, "htlc_lock", {"claimant": C["address"], "hashlock": H, "expiry": h + 1000}, h, 5, MIN_TX_FEE)


if __name__ == "__main__":
    at = GATE
    below = GATE - 1
    good = "ab" * 32
    H = hashlib.sha256(bytes.fromhex(good)).hexdigest()
    for h in (below, at):
        T.check(f"a 32-byte secret claims at gate{h - GATE:+d}", claim(good, h) == "ok", claim(good, h))
        T.check(f"a lowercase hashlock locks at gate{h - GATE:+d}", lock(H, h) == "ok", lock(H, h))
    for name, pre in (("33 bytes", "ab" * 33), ("31 bytes", "ab" * 31), ("64 bytes", "ab" * 64), ("uppercase", "AB" * 32)):
        T.check(f"{name}: judged by the old rule below the gate", claim(pre, below) == "ok", claim(pre, below))
        T.check(f"{name}: refused at the gate", "exactly 32 bytes" in claim(pre, at), claim(pre, at))
    T.check("an uppercase hashlock replays below the gate", lock(H.upper(), below) == "ok", lock(H.upper(), below))
    T.check("an uppercase hashlock is refused at the gate", "lowercase" in lock(H.upper(), at), lock(H.upper(), at))

    # the Bitcoin script: one byte string on both sides, sized from SIZED_FROM on, the first form before it
    cp, rp = b"\x02" + b"\x11" * 32, b"\x03" + b"\x22" * 32
    js = ("import {htlcScript,SIZED_FROM} from '%s/static/btcleg.js';const x=(t)=>{const s=htlcScript('%s','%s','%s',t);"
          "return typeof s==='string'?s:Buffer.from(s).toString('hex')};"
          "console.log(JSON.stringify([SIZED_FROM,x(SIZED_FROM-1),x(SIZED_FROM)]))" % (ROOT, H, cp.hex(), rp.hex()))
    r = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, timeout=60)
    T.check("the page's script builder runs", r.returncode == 0, r.stderr[-300:])
    n, old, new = json.loads(r.stdout)
    T.check("both builders switch at the same deadline", n == B.SIZED_FROM, (n, B.SIZED_FROM))
    pyold, pynew = (B.htlc_script(bytes.fromhex(H), cp, rp, t).hex() for t in (n - 1, n))
    T.check("both builders give the same script before and after", (old, new) == (pyold, pynew), (old, pyold, new, pynew))
    T.check("the first form is unchanged", old.startswith("63a820" + H), old[:20])
    T.check("the new form checks the size first", new.startswith("6382012088a820" + H), new[:20])
    T.done("a swap secret is 32 bytes on every chain")
