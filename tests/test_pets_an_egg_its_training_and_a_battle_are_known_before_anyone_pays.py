"""Pets: an egg, its training and a battle are all KNOWN before anyone pays (execnode/games/pets.py, issue #249:
luck never decides who walks away with NADO).

  * an egg's animal is H(egg id): the page shows the animal and the price of its tier before the mint is signed. mint
    takes exactly EGG_PRICE[tier(H(pid))] — any other value is refused — and burns it; hatch writes that same gene
    whatever the block hashes are.
  * training is a meter: each session adds ref_train_step(stat, tier) to the stat's progress (tp); a point is +1 and
    the remainder carries over. The same sessions give the same stats on any chain, whatever the block hashes are.
  * a battle is open: the duel is ref_battle_open(bid, ...) over the two pets' stats, public once the challenge lands.
    accept() passes the result the accepter saw and settles it in that call; if the result it names is not the one the
    stats give (a pet changed in between), the battle is void and both stakes come back.

Each property is checked twice, on two chains with different block hashes, and must come out identical.

Run: python3 tests/test_pets_an_egg_its_training_and_a_battle_are_known_before_anyone_pays.py
"""
import os
import sys
import tempfile
import shutil

os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-pets-known-before-pay-")   # never the live database (assign, not setdefault)
import atexit; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from execnode.state import ExecState                                   # noqa: E402
from execnode.games import pets as P                                   # noqa: E402

FAILED = []


def check(name, cond, detail=""):
    print(("PASS  " if cond else "FAIL  ") + name + ("" if cond else f"   {detail}"))
    if not cond:
        FAILED.append(name)


A = "ndoA" + "a" * 44
B = "ndoB" + "b" * 44
_n = [0]


def fresh(salt):
    st = ExecState(os.path.join(tempfile.mkdtemp(dir=os.environ["HOME"]), "s.json"))
    st.cursor = 1000
    st.block_hashes = {h: (h * 1_000_003 + salt) % (1 << 255) for h in range(0, 30000)}   # a different chain per salt
    for w in (A, B):
        st.bridge[w] = 10 ** 16
    code = P.build()
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": P.ABI, "nonce": "n"}, A, "d")
    return st, st.contract_id(A, code, "n")


def call(st, cid, who, m, args, value=None):
    _n[0] += 1
    blob = {"op": "call", "contract": cid, "method": m, "args": args}
    if value is not None:
        blob["value"] = value
    return st.apply_blob(blob, who, f"{m}-{_n[0]}")


def rd(st, cid, f, k):
    return int((st.contracts[cid]["storage"].get("slots") or {}).get(str(f * (1 << 32) + k), 0))


def adopt(st, cid, who, pid):
    r = call(st, cid, who, "mint", [pid], P.ref_egg_price(pid))
    assert "ok" in r, r
    st.cursor = max(st.cursor, rd(st, cid, P.BH, pid) + 1)
    r = call(st, cid, who, "hatch", [pid])
    assert "ok" in r, r


def run(salt):
    """One chain's whole story; returns what must be identical across chains."""
    st, cid = fresh(salt)
    out = {}
    # ---- the egg -----------------------------------------------------------------------------------------------
    pid = 4242
    gene = P.ref_gene_open(pid); tier = P.ref_tier(gene); price = P.EGG_PRICE[tier]
    burn0, bal0 = rd(st, cid, 0, P.BURN_SLOT), st.bridge[A]
    for wrong in (0, price - 1, price + 1, P.MINT_FEE if P.MINT_FEE != price else price * 2):
        r = call(st, cid, A, "mint", [pid], wrong)
        check(f"[chain {salt}] mint refuses {wrong} for a tier-{tier} egg (price {price})", "revert" in r, r)
    check(f"[chain {salt}] the refused mints charged nothing", st.bridge[A] == bal0 and rd(st, cid, 0, P.BURN_SLOT) == burn0)
    adopt(st, cid, A, pid)
    check(f"[chain {salt}] the exact price is burned", rd(st, cid, 0, P.BURN_SLOT) == burn0 + price
          and st.bridge[A] == bal0 - price, (rd(st, cid, 0, P.BURN_SLOT) - burn0, bal0 - st.bridge[A]))
    check(f"[chain {salt}] hatch writes H(egg id), the gene the shop showed",
          rd(st, cid, P.GL, pid) == gene & 0xFFFFFFFF and rd(st, cid, P.GH, pid) == (gene >> 32) & 0xFFFFFFFF
          and rd(st, cid, P.SP, pid) == tier)
    out["egg"] = [rd(st, cid, f, pid) for f in (P.GL, P.GH, P.SP, P.AP, P.PW, P.SI)]
    # ---- training --------------------------------------------------------------------------------------------
    stat = 4
    sessions, steps = 0, []
    tb0 = rd(st, cid, P.TB_BASE + stat, pid)
    while rd(st, cid, P.TB_BASE + stat, pid) == tb0 and sessions < 400:
        cur = P.ref_stat(gene, tier, stat) + rd(st, cid, P.TB_BASE + stat, pid)
        tp0 = rd(st, cid, P.TP_BASE + stat, pid)
        call(st, cid, A, "feed", [pid], 10 ** 9) if rd(st, cid, P.FU, pid) < st.cursor + 50000 else None
        r = call(st, cid, A, "train", [pid, stat], P.TRAIN_FEE)
        assert "ok" in r, r
        th = rd(st, cid, P.TH, pid)
        if sessions == 0:
            r = call(st, cid, B, "train_resolve", [pid])
            check(f"[chain {salt}] a session records nothing in its own block", rd(st, cid, P.TP_BASE + stat, pid) == tp0, r)
        st.cursor = max(st.cursor, th + 1)
        r = call(st, cid, B, "train_resolve", [pid])          # permissionless
        assert "ok" in r, r
        step = P.ref_train_step(cur, tier); steps.append(step)
        total = tp0 + step
        gained = rd(st, cid, P.TB_BASE + stat, pid) - tb0
        if not (gained == (1 if total >= P.TRAIN_STEP else 0)
                and rd(st, cid, P.TP_BASE + stat, pid) == total - gained * P.TRAIN_STEP):
            check(f"[chain {salt}] session {sessions + 1} adds exactly ref_train_step", False,
                  (tp0, step, rd(st, cid, P.TP_BASE + stat, pid), gained))
            break
        sessions += 1
    want = -(-P.TRAIN_STEP // P.ref_train_step(P.ref_stat(gene, tier, stat) + tb0, tier))
    check(f"[chain {salt}] the point lands on the session the meter predicts ({want})", sessions == want, (sessions, steps[:3]))
    out["train"] = (sessions, rd(st, cid, P.TB_BASE + stat, pid), rd(st, cid, P.TP_BASE + stat, pid))
    # ---- an open battle --------------------------------------------------------------------------------------
    rival = 5151
    adopt(st, cid, B, rival)
    for p_, who in ((pid, A), (rival, B)):
        call(st, cid, who, "feed", [p_], 10 ** 9)
    eff = lambda p_: [P.ref_stat(P.ref_gene_open(p_), P.ref_tier(P.ref_gene_open(p_)), i)
                      + rd(st, cid, P.TB_BASE + i, p_) + rd(st, cid, P.GB_BASE + i, p_) for i in range(10)]
    stake = 10 ** 9

    def challenge(bid):
        r = call(st, cid, B, "challenge", [bid, rival, pid, 0], stake)
        assert "ok" in r, r
        return P.ref_battle_open(bid, eff(rival), eff(pid))

    # (a) the accepter names the WRONG result -> void, both stakes back
    bid = 900
    a_wins, dies, *_ = challenge(bid)
    ba, bb = st.bridge[A], st.bridge[B]
    wrong = P.ref_battle_expect(not a_wins, dies)
    r = call(st, cid, A, "accept", [bid, wrong], stake)
    check(f"[chain {salt}] an accept naming another result settles nothing: both stakes come back",
          st.bridge[A] == ba and st.bridge[B] == bb + stake and rd(st, cid, P.WW, bid) == 0
          and rd(st, cid, P.OW, rival) != rd(st, cid, P.OW, pid), (r, st.bridge[A] - ba, st.bridge[B] - bb))
    # (b) the accepter names the result the page showed -> settled in the same call, exactly as shown
    st.cursor += P.EXHAUST + 10
    for p_, who in ((pid, A), (rival, B)):
        call(st, cid, who, "feed", [p_], 10 ** 9)
    bid = 901
    a_wins, dies, *_ = challenge(bid)
    winner, loser = (rival, pid) if a_wins else (pid, rival)
    w_addr = B if a_wins else A
    bw = st.bridge[w_addr]
    gain = stake if w_addr == A else 2 * stake      # A pays its stake in the accept itself; B paid at challenge
    r = call(st, cid, A, "accept", [bid, P.ref_battle_expect(a_wins, dies)], stake)
    check(f"[chain {salt}] the accept settles the battle in the same call, to the winner the page showed",
          "ok" in r and rd(st, cid, P.WW, bid) == winner and rd(st, cid, P.WD, bid) == (loser if dies else 0), r)
    check(f"[chain {salt}] the winner takes both stakes", st.bridge[w_addr] == bw + gain, (st.bridge[w_addr] - bw, gain))
    out["battle"] = (rd(st, cid, P.WW, bid), rd(st, cid, P.WD, bid))
    return out


one, two = run(7), run(99991)
check("the egg is the same on two chains with different block hashes", one["egg"] == two["egg"], (one["egg"], two["egg"]))
check("training ends the same on both chains", one["train"] == two["train"], (one["train"], two["train"]))
check("the battle ends the same on both chains", one["battle"] == two["battle"], (one["battle"], two["battle"]))

# The words around the game must match it. After #249 shipped, the pets page and the apps lobby still told every player
# "a future block hash decides what hatches" and "battles are decided by both owners' committed secrets" — in 17
# languages. INVARIANT: the explainers a player reads (the page's English defaults and every translation) name no
# block hash and no secret, and say the result is known before anyone pays.
import json as _json
_R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_pets = _json.load(open(os.path.join(_R, "static/i18n_games/pets.json"), encoding="utf-8"))
_lobby = _json.load(open(os.path.join(_R, "static/i18n_games/gameslobby.json"), encoding="utf-8"))
_html = open(os.path.join(_R, "static/pets.html"), encoding="utf-8").read()
_apps = open(os.path.join(_R, "website/apps.html"), encoding="utf-8").read()
_texts = [("pets.html", _html), ("apps.html pets blurb", _apps[_apps.index('blurb:"On-chain tamagotchi'):][:900])]
for _lang, _t in _pets.items():
    for _k in ("pets.sub", "pets.fairNote", "pets.challengeHint"):
        _texts.append((f"{_lang} {_k}", _t[_k]))
for _lang, _t in _lobby.items():
    _texts.append((f"{_lang} games.pets.blurb", _t["games.pets.blurb"]))
_bad = [n for n, t in _texts if any(w in t for w in ("future block hash", "blockhash(b)", "committed secrets",
                                                        "sealed secrets", "budoucí hash bloku", "secret"))
        and not n.startswith("pets.html")]
_bad += ["pets.html"] if any(w in _html for w in ("future block hash", "blockhash(b)", "committed secrets", "sealed secrets</b>")) else []
check("no pets explainer, in any language, says a block hash or a secret decides the game", not _bad, _bad)
check("the English explainer says the battle result is shown before anyone stakes",
      "shown to both owners before anyone stakes" in _pets["en"]["pets.challengeHint"]
      and "shown before anyone stakes" in _lobby["en"]["games.pets.blurb"])

print(f"\n{'ALL PASS' if not FAILED else str(len(FAILED)) + ' FAILED'}")
sys.exit(1 if FAILED else 0)
