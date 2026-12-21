# _pets_e2e.py — LIVE end-to-end exercise of the deployed NADO Pets contract with real txs on the running
# node: two wallets deposit, mint eggs, hatch (chain-decided species vs the reference), feed, name, train +
# resolve, list + buy on the marketplace, then an open battle whose result is read before it is accepted (#249). Every step is verified against
# /exec/contract storage and the Python reference (tests/pets_ref.py). Run: nado_venv/bin/python scripts/live/_pets_e2e.py
# (runs against the LIVE node and spends real NADO from the operator key)
import json, urllib.request, time, sys
import os
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # scripts/live/<this>.py -> the repo root
sys.path.insert(0, REPO)
from execnode.games.redeploy import target_cids
from ops.key_ops import load_keys
from signatures import generate_keydict, sign, unhex
from ops.transaction_ops import construct_blob_tx, construct_bridge_deposit_tx, create_txid
from hashing import create_nonce
from config import get_timestamp_seconds
from protocol import MIN_TX_FEE, CHAIN_ID
from tests.pets_ref import ref_species, ref_stat, ref_power
from execnode.games import pets as ptz   # #249 refs: ref_gene_open, ref_egg_price, ref_train_step, ref_battle_open

L1 = "http://127.0.0.1:9173"; EX = "http://127.0.0.1:9273"
CID = target_cids()["pets"]   # derived, never pasted: a pasted cid dies at every reroll (13 of these scripts pointed at dead contracts after betanet-8)
NADO = 10**10; TRAIN_FEE = 5 * 10**9

def j(u): return json.load(urllib.request.urlopen(u, timeout=8))  # nosec B310 # operator CLI: the operator's own node URL (literal http:// default or their flag), never peer input
def post(tx):
    r = urllib.request.Request(L1 + "/submit_transaction", data=json.dumps(tx).encode(), headers={"Content-Type": "application/json"})
    try:
        return json.load(urllib.request.urlopen(r, timeout=12))  # nosec B310 # operator CLI: the operator's own node URL (literal http:// default or their flag), never peer input
    except urllib.error.HTTPError as e:
        body = e.read().decode()[:200]
        print(f"  [reject {e.code}] {body}", flush=True)
        return {"result": False, "message": body}
def tip(): return j(L1 + "/get_latest_block")["block_number"]
def exbal(a):
    try: return int(j(EX + "/exec/bridge?ns=default").get("balances", {}).get(a, 0))
    except Exception as e: raise SystemExit(f"exec balance read failed ({e}) — refusing to move funds blind")
def sto():
    try: return j(EX + f"/exec/contract?ns=default&cid={CID}").get("storage", {})
    except Exception: return {}
def M(m, k): return sto().get(m, {}).get(str(k), 0)
def bh(h):
    v = j(EX + f"/exec/blockhash?ns=default&heights={h},{h+1}").get("hashes", {})
    a, b = v.get(str(h)), v.get(str(h + 1))
    return (int(a, 16), int(b, 16)) if a and b else None
def send(kd, recipient, amount):
    for attempt in range(8):                      # transient merge/ratelimit rejects must not kill the run
        if recipient == "bridge":
            r = post(construct_bridge_deposit_tx(kd, amount, tip() + 8, MIN_TX_FEE))
        else:
            t = {"sender": kd["address"], "recipient": recipient, "amount": int(amount), "timestamp": get_timestamp_seconds(),
                 "data": "", "nonce": create_nonce(), "public_key": kd["public_key"], "max_block": tip() + 8, "chain_id": CHAIN_ID, "fee": MIN_TX_FEE}
            t["txid"] = create_txid(t); t["signature"] = sign(private_key=kd["private_key"], message=unhex(t["txid"]))
            r = post(t)
        if r.get("result"): return r
        time.sleep(12)
    print(f"  [GIVEUP] send {recipient} {amount}", flush=True); sys.exit(1)
def call(kd, method, args, value=0):
    p = {"op": "call", "contract": CID, "method": method, "args": args}
    if value: p["value"] = int(value)
    for attempt in range(8):                      # a transient pool/ratelimit reject must not kill a 20-min run
        r = post(construct_blob_tx(kd, p, tip() + 8, MIN_TX_FEE))
        if r.get("result"): return r
        time.sleep(12)
    print(f"  [GIVEUP] call {method}{args}", flush=True); sys.exit(1)
def wait(cond, label, timeout=900):
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            if cond(): print(f"  [ok] {label}", flush=True); return True
        except Exception: pass
        time.sleep(10)
    print(f"  [TIMEOUT] {label}", flush=True); sys.exit(1)

FAILS = []
def ck(n, c): print(("  PASS " if c else "  FAIL ") + n, flush=True); (None if c else FAILS.append(n))

A = load_keys("/root/nado/private/keys.dat")
BK = "/root/nado/private/_pets_e2e_b.json"       # persist the test opponent so reruns don't strand deposits
try: B = json.load(open(BK))
except Exception: B = generate_keydict(); json.dump(B, open(BK, "w"))
T = int(time.time())
PA, PB = T % 10**9, (T + 1) % 10**9
print(f"A={A['address'][:16]} B={B['address'][:16]} pets A#{PA} B#{PB}", flush=True)

wait(lambda: sto() is not None and j(EX + f"/exec/contract?ns=default&cid={CID}").get("cid") == CID, "pets contract is live on the exec node", 300)

# 1) fund B on L1, both deposit to the exec bridge (skipped where a prior run already left balances)
def l1bal(a):
    try: return int(j(L1 + f"/get_account?address={a}").get("balance", 0))
    except Exception: return 0
if exbal(B["address"]) < 12 * NADO and l1bal(B["address"]) < 25 * NADO:
    send(A, B["address"], 30 * NADO)
    wait(lambda: l1bal(B["address"]) >= 25 * NADO, "B funded on L1")
if exbal(A["address"]) < 12 * NADO:
    send(A, "bridge", 20 * NADO)
    wait(lambda: exbal(A["address"]) >= 12 * NADO, "A bridge deposit landed")
if exbal(B["address"]) < 12 * NADO:
    send(B, "bridge", 20 * NADO)
    wait(lambda: exbal(B["address"]) >= 12 * NADO, "B bridge deposit landed")

# 2) mint both eggs
call(A, "mint", [PA], ptz.ref_egg_price(PA)); call(B, "mint", [PB], ptz.ref_egg_price(PB))   # #249: the price of the tier H(pid) hatches into
wait(lambda: M("ow", PA) == A["address"] and M("ow", PB) == B["address"], "both eggs minted (NFT records on-chain)")
ck("mint set gene block + 30-day belly", M("bh", PA) > 0 and M("fu", PA) == M("bh", PA) + 432000)

# 3) hatch once the gene blocks are finalized
for P, K in ((PA, A), (PB, B)):
    gb = M("bh", P)
    wait(lambda: bh(gb) is not None, f"gene blocks {gb},{gb+1} of pet #{P} finalized")
    call(K, "hatch", [P])
wait(lambda: M("gs", PA) != 0 and M("gs", PB) != 0, "both hatched")
for P in (PA, PB):
    g = ptz.ref_gene_open(P); s = ref_species(g)             # #249: the gene is H(egg id), no block hash involved
    ck(f"pet #{P} gene == H(egg id)", int(M("gs", P)) == g)
    ck(f"pet #{P} species={s} appetite/power == reference", M("sp", P) == s and M("ap", P) == ref_stat(g, s, 9) and M("pw", P) == ref_power(g, s))

# 4) feed + name
apA, fu0 = M("ap", PA), M("fu", PA)
meal = apA * 1400 * 1000
call(A, "feed", [PA], meal)
wait(lambda: M("fu", PA) == fu0 + 1000, "feeding extended life by exactly value/(appetite*1400) blocks")
call(A, "name", [PA, "Zappy"])
wait(lambda: M("nm", PA) == "Zappy", "named the pet on-chain")

# 5) train stat 3 + resolve, differentially
pw0 = M("pw", PA)
call(A, "train", [PA, 3], TRAIN_FEE)
wait(lambda: M("th", PA) > 0, "training session booked")
th = M("th", PA)
wait(lambda: tip() > th, f"training block {th} passed")
g = int(M("gs", PA)); s = M("sp", PA)
step = ptz.ref_train_step(ref_stat(g, s, 3), s)            # #249: a known amount of progress, no roll
ok = step >= ptz.TRAIN_STEP
call(B, "train_resolve", [PA])   # permissionless
wait(lambda: M("th", PA) == 0, "training resolved")
ck(f"training progress matches the meter (step={step})", M("pw", PA) == pw0 + (1 if ok else 0)
   and M("tb", f"{PA}|3") == (1 if ok else 0) and M("tp", f"{PA}|3") == step - (ptz.TRAIN_STEP if ok else 0))

# 6) marketplace: A lists a second egg, B buys it
PM = (T + 2) % 10**9
call(A, "mint", [PM], ptz.ref_egg_price(PM))
wait(lambda: M("ow", PM) == A["address"], "market egg minted")
call(A, "list", [PM, 3 * NADO])
wait(lambda: M("mp", PM) == 3 * NADO, "egg listed at 3 NADO")
ea = exbal(A["address"])
call(B, "buy", [PM], 3 * NADO)
wait(lambda: M("ow", PM) == B["address"], "B bought the egg")
ck("sale paid A exactly the ask", exbal(A["address"]) == ea + 3 * NADO and M("mp", PM) == 0)

# 7) battle (#249, open): B challenges Zappy with pet B; the result is a function of the two pets' stats, so A reads it
# BEFORE staking and passes it with accept, which settles in the same call
BID = (T + 3) % 10**9
call(B, "challenge", [BID, PB, PA, 0], 2 * NADO)
wait(lambda: M("wn", BID) == 1, "challenge open (consent required)")
def eff(pid):
    g = int(M("gs", pid)); sp = ref_species(g)
    return [ref_stat(g, sp, i) + M("tb", f"{pid}|{i}") for i in range(10)]
# ref A-side = challenger = PB (challenge was B's pet PB vs A's pet PA)
b_wins, dies, _fh0, _fh1, _log = ptz.ref_battle_open(BID, eff(PB), eff(PA))
winner, loser = (PB, PA) if b_wins else (PA, PB)
w_addr = M("ow", winner); ew = exbal(w_addr) + (2 * NADO if w_addr == A["address"] else 0)   # A's own stake leaves first
call(A, "accept", [BID, ptz.ref_battle_expect(b_wins, dies)], 2 * NADO)
wait(lambda: M("wn", BID) == 3, "battle settled on-chain at accept")
ck(f"turn-based winner matches reference (pet #{winner}{', loser DIED' if dies else ', loser CLAIMED'})",
   M("ww", BID) == winner and M("wd", BID) == (loser if dies else 0) and exbal(w_addr) == ew + 4 * NADO)
ck("loser fate: dead (fu=1) or claimed by winner", (M("fu", loser) == 1) if dies else (M("ow", loser) == M("ow", winner)))
ck("on-chain win/loss records updated", M("wins", winner) == 1 and M("loss", loser) == 1)

print(("\nE2E ALL PASS" if not FAILS else f"\nE2E {len(FAILS)} FAILED: {FAILS}"), flush=True)
sys.exit(1 if FAILS else 0)
