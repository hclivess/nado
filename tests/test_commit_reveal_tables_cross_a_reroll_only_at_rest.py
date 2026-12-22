"""Coinflip, hold'em, sixfold and stormhold cross a reroll WITH all their storage once nothing is in flight, and REFUSE
the carry — naming the game and the action that resolves it — while a round is open (tools/carry.py,
tools/alphanet6_carryforward.exec_genesis, doc/stwo/g5-carry.md 2c). Operator rule 2026-10-20: everything is carried,
losslessly; a contract that cannot be carried refuses, it is never reset.

Why an open round must refuse even when both chains run the same VM (generation 29 on): these games' deadlines, deal
pins and dice pins are OLD-CHAIN heights and block hashes, so a carried open round would resolve against the new
chain's blocks — a party could lose to the move, or an outcome be re-rolled. This is the v2 -> v2 carry: live-shaped
exec states (zkvm2, the BLAKE2s exec root), tools/carry.py on a saved copy, the builder's exec_genesis, the real genesis
loader. (Replaces the gen-28 -> gen-29 test G9 slice 3a retired with the field VM; SCHEDULED_CLEANUPS.md 2026-10-27.)
  1. coinflip: a joined, unrevealed game and a lobby game block (naming settle / cancel), and tools/carry.py refuses
     the saved state; settled and cancelled, the contract carries with every slot unchanged — and on the new chain the
     carried contract plays a fresh commit-reveal round while the finished game's record reads as before;
  2. hold'em: an undealt table and a dealt one block; a table voided by reclaim carries, its commitments, ante, street
     price and contributions (raw NADO, >= 2^32) kept verbatim;
  3. sixfold (the sealed duels): a duel awaiting a rival or a reveal blocks; settled or cancelled, it carries;
  4. stormhold: a game in play blocks; a SETTLED hidden-hands game carries even with its secrets unrevealed (a
     post-settle reveal moves no value, and blocking on it would let anyone hold the reroll forever), its move words,
     cfg and commitments kept verbatim.

Run: python3 tests/test_commit_reveal_tables_cross_a_reroll_only_at_rest.py
"""
import os, sys, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-carry-commit-reveal-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
HOME = os.environ["HOME"]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ["NADO_EXEC_GENESIS"] = os.path.join(HOME, "exec_genesis.json")
import json
import subprocess
import time

import protocol as PR
from execnode.state import ExecState
from execnode.games import coinflip as CF, holdem as HD, sixfold as SX, stormhold as SH, _lib
from execnode import exec_genesis as EG
from tools import carry
import tools.alphanet6_carryforward as C

import _harness
T = _harness.Report()
A, B, CC = "ndoAAAA" + "A" * 41, "ndoBBBB" + "B" * 41, "ndoCCCC" + "C" * 41
TIP0 = 150_000
BIG = 10 ** 11                          # 10 NADO raw: every amount slot here is >= 2^32
_n = [0]
vh = lambda x: _lib.vm_hash([x])


def fresh(path, cursor=TIP0, lo=0, hi=TIP0 + 30_000, fund=True):
    st = ExecState(os.path.join(HOME, path))
    st.cursor, st.block_ts = cursor, int(time.time())
    st.block_hashes = {h: h * 1_000_003 + 7 for h in range(lo, hi)}
    st.beacons = {e: e * 7_919_993 + 11 for e in range(lo // 60, hi // 60 + 10)}
    for w in (A, B, CC) if fund else ():
        st.credit_deposit(w, 10 ** 15)
    return st


def deploy(st, mod):
    code = mod.build()
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": mod.ABI, "nonce": "n"}, A, "d" + mod.__name__)
    return st.contract_id(A, code, "n")


def call(st, cid, who, m, args, value=None):
    _n[0] += 1
    p = {"op": "call", "contract": cid, "method": m, "args": args}
    if value:
        p["value"] = value
    return st.apply_blob(p, who, f"{m}-{_n[0]}")


def rd(st, cid, f, k):
    return int((st.contracts[cid]["storage"].get("slots") or {}).get(str((f << 32) + k), 0))


def try_carry(st, cid):
    """(record, None) or (None, the refusal) — the reroll builder's carry of this contract at the old chain's tip."""
    try:
        recs, _kept, _reg = C.exec_genesis({cid: st.contracts[cid]}, {cid: int(st.bridge.get(cid, 0))}, st.zk_addrs,
                                           st.cursor)
        return recs[cid], None
    except carry.Refused as e:
        return None, str(e)


def carry_cli(st):
    """tools/carry.py exactly as the operator runs it: on a saved COPY of the exec node's state file. (exit, output)"""
    st.save()
    cp = os.path.join(HOME, "copy-" + os.path.basename(st.path))
    shutil.copyfile(st.path, cp)
    p = subprocess.run([sys.executable, os.path.join(ROOT, "tools", "carry.py"), cp], capture_output=True, text=True,
                       timeout=900)
    return p.returncode, p.stdout + p.stderr


def unchanged_but(st, cid, rec, moved=()):
    """every old slot crossed, under its own key, with its own value — except the (field, id) heights in `moved`"""
    old = {k: int(v) for k, v in (st.contracts[cid]["storage"].get("slots") or {}).items()}
    new = rec["storage"]["slots"]
    skip = {str((f << 32) + k) for f, k in moved}
    return (set(old) == set(new) and all(new[k] == v for k, v in old.items() if k not in skip)
            and rec["code"] == json.loads(json.dumps(st.contracts[cid]["code"])))


# ---- 1. coinflip ------------------------------------------------------------------------------------------------------
st = st_cf = fresh("cf.json")
cf = deploy(st, CF)
s1, s2 = 0xABCDEF1234567, 0x7654321FEDCBA
call(st, cf, A, "open", [11, vh(s1)], BIG)
call(st, cf, B, "join", [11, vh(s2)], BIG)
call(st, cf, A, "open", [12, vh(5)], BIG)
why = CF.carry_in_flight(st.contracts[cf]["storage"])
T.check("coinflip: a joined unrevealed game and a lobby game block, naming settle and the opener's cancel",
        len(why) == 2 and "game 11" in why[0] and "settle(11)" in why[0] and "cancel(12)" in why[1], why)
_r, msg = try_carry(st, cf)
T.check("coinflip: the carry refuses while they are open", msg is not None and "in flight" in msg and "game 11" in msg, msg)
code, out = carry_cli(st)
T.check("coinflip: tools/carry.py on the saved state refuses too, naming the game", code != 0 and "game 11" in out,
        (code, out[-600:]))
call(st, cf, A, "reveal", [11, s1])
call(st, cf, B, "reveal", [11, s2])
r = call(st, cf, CC, "settle", [11])
call(st, cf, A, "cancel", [12])
ws = rd(st, cf, CF.WS, 11)
T.check("coinflip: settled and cancelled, nothing is in flight", ws in (1, 2) and CF.carry_in_flight(st.contracts[cf]["storage"]) == [], r)
cf_rec, msg = try_carry(st, cf)
T.check("coinflip: at rest the contract carries, every slot unchanged (stakes, commitments, secrets kept)",
        msg is None and unchanged_but(st, cf, cf_rec) and cf_rec["storage"]["slots"][str((CF.S1 << 32) + 11)] == s1, msg)
code, out = carry_cli(st)
T.check("coinflip: ...and tools/carry.py carries the saved state", code == 0 and "contracts carried: 1" in out, out[-600:])

# ---- 2. hold'em -------------------------------------------------------------------------------------------------------
st = fresh("hd.json")
hd = deploy(st, HD)
TB_, G1, G2 = 500, 501, 502
call(st, hd, A, "open", [TB_, G1, vh(111), BIG], 3 * BIG)
call(st, hd, B, "join", [TB_, G2, vh(222)], 3 * BIG)
why = HD.carry_in_flight(st.contracts[hd]["storage"])
T.check("hold'em: an undealt table blocks, naming start / leave + cancel", why and "start(500)" in why[0], why)
call(st, hd, A, "start", [TB_])
tg = rd(st, hd, HD.TG, TB_)
st.cursor = tg * HD.EPOCH_LENGTH + 1
call(st, hd, A, "bet", [G1, BIG])
r = call(st, hd, B, "bet", [G2, BIG])
why = HD.carry_in_flight(st.contracts[hd]["storage"])
_r, msg = try_carry(st, hd)
T.check("hold'em: a dealt table blocks, naming settle / reclaim, and the carry refuses",
        why and "settle(500)" in why[0] and "reclaim(500)" in why[0] and msg is not None and "table 500" in msg, (why, msg, r))
_b0, cs, _o, _p = HD.timeline_ref(rd(st, hd, HD.TD, TB_), tg)
st.cursor = cs[3] + HD.R + 1
r = call(st, hd, CC, "reclaim", [TB_])
T.check("hold'em: voided by reclaim (nobody revealed), the table is closed and at rest",
        rd(st, hd, HD.TZ, TB_) == 1 and HD.carry_in_flight(st.contracts[hd]["storage"]) == [], r)
hd_rec, msg = try_carry(st, hd)
hs = (hd_rec or {}).get("storage", {}).get("slots", {})
T.check("hold'em: at rest the contract carries, every slot unchanged; commitments, ante, street price and "
        "contributions kept verbatim",
        msg is None and unchanged_but(st, hd, hd_rec)
        and hs.get(str((HD.GC << 32) + G2)) == vh(222) and hs.get(str((HD.TS << 32) + TB_)) == BIG
        and hs.get(str(((HD.MS_BASE + 1) << 32) + TB_)) == BIG and hs.get(str(((HD.CS_BASE + 1) << 32) + G1)) == BIG, msg)

# ---- 3. sixfold: every sealed duel (execnode/games/_sealed.py) carries by the same rule -------------------------------
st = st_sx = fresh("sx.json")
sx = deploy(st, SX)
SEAL = lambda g, run, salt: SX._sealed.commit(SX.TAG, g, run + (salt << SX.RUN_BITS))
call(st, sx, A, "open", [5, SEAL(5, 0, 9)], BIG)
call(st, sx, B, "join", [5, 0], BIG)
call(st, sx, A, "open", [6, SEAL(6, 0, 9)], BIG)
why = SX.carry_in_flight(st.contracts[sx]["storage"])
_r, msg = try_carry(st, sx)
T.check("sixfold: a duel awaiting its reveal and one awaiting a rival both block, and the carry refuses",
        len(why) == 2 and msg is not None and "in flight" in msg, (why, msg))
call(st, sx, A, "cancel", [6])
r = call(st, sx, A, "reveal", [5, 9 << SX.RUN_BITS])
sx_rec, msg = try_carry(st, sx)
T.check("sixfold: revealed and cancelled, nothing is in flight; the contract carries with every slot unchanged",
        SX.carry_in_flight(st.contracts[sx]["storage"]) == [] and msg is None and unchanged_but(st, sx, sx_rec), (msg, r))

# ---- 3b. minelayer: a duel asks for a move, not only a reveal; it too crosses only when finished -------------------------
from execnode.games import minelayer as ML
st = fresh("ml.json")
ml = deploy(st, ML)
call(st, ml, A, "open", [5, SX._sealed.commit(ML.TAG, 5, 12345)], BIG)
call(st, ml, B, "join", [5, SX._sealed.commit(ML.TAG, 5, 54321), 1], BIG)
call(st, ml, A, "open", [6, SX._sealed.commit(ML.TAG, 6, 777)], BIG)
why = ML.carry_in_flight(st.contracts[ml]["storage"])
_r, msg = try_carry(st, ml)
T.check("minelayer: a duel in play and one awaiting a rival both block, and the carry refuses",
        len(why) == 2 and msg is not None and "in flight" in msg, (why, msg))
call(st, ml, A, "cancel", [6])
r = call(st, ml, B, "resign", [5])
ml_rec, msg = try_carry(st, ml)
T.check("minelayer: resigned and cancelled, nothing is in flight; the contract carries with every slot unchanged",
        ML.carry_in_flight(st.contracts[ml]["storage"]) == [] and msg is None and unchanged_but(st, ml, ml_rec), (msg, r))

# ---- 4. stormhold -----------------------------------------------------------------------------------------------------
st = fresh("sh.json")
shc = deploy(st, SH)
G, x1, x2 = 77, 0x1234567890ABC, 0xCBA0987654321
CFGW, ENC = (1 << 40) + 5, (1 << 50) + 3
call(st, shc, A, "open", [G, CFGW, vh(x1)], BIG)
call(st, shc, B, "join", [G, vh(x2)], BIG)
call(st, shc, A, "move", [G, ENC, 0])
call(st, shc, B, "move", [G, 17, 1])
why = SH.carry_in_flight(st.contracts[shc]["storage"])
_r, msg = try_carry(st, shc)
T.check("stormhold: a game in play blocks, naming agree/resign/abort, and the carry refuses",
        why and "abort(77)" in why[0] and msg is not None and "game 77" in msg, (why, msg))
call(st, shc, A, "agree", [G, 3])
r = call(st, shc, B, "agree", [G, 3])
why = SH.carry_in_flight(st.contracts[shc]["storage"])
sh_rec, msg = try_carry(st, shc)
T.check("stormhold: SETTLED with both hidden-hands commitments unrevealed, nothing is in flight (no reroll hostage)",
        rd(st, shc, SH.SD, G) == 1 and why == [] and msg is None, (why, msg, r))
ss = (sh_rec or {}).get("storage", {}).get("slots", {})
T.check("stormhold: at rest the contract carries; the cfg word, move words and commitments kept verbatim",
        msg is None and unchanged_but(st, shc, sh_rec) and ss.get(str((SH.CFG << 32) + G)) == CFGW
        and ss.get(str((SH.MV_BASE << 32) + G)) == ENC and ss.get(str((SH.C1 << 32) + G)) == vh(x1), msg)

# ---- the new chain: the carried coinflip and sixfold play on, through the real genesis loader --------------------------
reg_all = {**st_cf.zk_addrs, **st_sx.zk_addrs}           # one registry over every caller both carried contracts saw
_dmap, reg = carry.digest_map(reg_all)
recs = {cf: cf_rec, sx: sx_rec}
pots = {c: int(s.bridge.get(c, 0)) for c, s in ((cf, st_cf), (sx, st_sx)) if int(s.bridge.get(c, 0))}
json.dump({"generation": PR.CHAIN_GENERATION, "contracts": recs, "bridge": {c: str(v) for c, v in pots.items()},
           "zk_addrs": reg}, open(os.environ["NADO_EXEC_GENESIS"], "w"))
EG._CACHE.clear()
new = fresh("new.json", cursor=-1, lo=0, hi=5000, fund=False)          # funded after the genesis loads
T.check("new chain: the carried genesis loads and its root is genesis_root()",
        EG.apply(new) and sorted(new.contracts) == sorted(recs) and new.state_root() == EG.genesis_root())
new.cursor = 10
for w in (A, B, CC):
    new.credit_deposit(w, 10 ** 15)
view = new.decode_view(new.contracts[cf])
T.check("new chain: coinflip's finished game reads as before — the same players, the same winner",
        view["p1"][str(11)] == A and view["p2"][str(11)] == B and int(view["ws"][str(11)]) == ws, view.get("p1"))
t1, t2 = 0x5151, 0x6262
call(new, cf, A, "open", [21, vh(t1)], BIG)
call(new, cf, B, "join", [21, vh(t2)], BIG)
call(new, cf, A, "reveal", [21, t1])
call(new, cf, B, "reveal", [21, t2])
pa, pb = new.bridge.get(A, 0), new.bridge.get(B, 0)
r = call(new, cf, CC, "settle", [21])
w = rd(new, cf, CF.WS, 21)
expect = (vh(t1 + t2 + 21) & 0xFFFFFFFF) % 2 + 1
paid = (new.bridge.get(A, 0) - pa, new.bridge.get(B, 0) - pb)
T.check("new chain: the carried coinflip plays a fresh commit-reveal round and pays the winner the pot",
        w == expect and paid == ((2 * BIG, 0) if w == 1 else (0, 2 * BIG)), (r, w, expect, paid))
a0 = new.bridge.get(A, 0) + new.bridge.get(B, 0)
call(new, sx, A, "open", [7, SEAL(7, 0, 4)], BIG)
call(new, sx, B, "join", [7, 0], BIG)
r = call(new, sx, A, "reveal", [7, 4 << SX.RUN_BITS])
T.check("new chain: the carried sixfold plays a fresh sealed duel and every stake is paid back out",
        rd(new, sx, SX._sealed.SD, 7) == 1 and new.bridge.get(A, 0) + new.bridge.get(B, 0) == a0, r)
T.done("ALL PASS — commit-reveal tables cross a reroll only at rest")
