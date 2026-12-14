"""NODE-LOCAL AIRDROP INDEX — who can claim what from the airdrop contract (execnode/games/airdrop.py), with the proof.

The contract keeps one Merkle root per campaign; the list of recipients rides the create blob as its `list` field
("addr:amount,addr:amount,…" — never a call arg, so it never enters state), with its BLAKE2s-256 hash as arg 3. This
index reads the list back from the create call, checks its hash and that the tree it builds has the root the contract
stored, and answers GET /exec/airdrops?address= (what an address can claim,
with its DEPTH-sibling proof) and ?creator= (a creator's campaigns). Served by execnode/execnode.py.

NOT CONSENSUS, AND IT MUST STAY THAT WAY — the asset-history rules (execnode/asset_history.py, execnode/dex_trades.py)
apply unchanged: the capture (AirdropCallSink) rides ExecState.call_sink on the exec node's OWN finalized states only, it
READS the contract's slots before and after a `create` call and never writes, every failure is swallowed, and the rows
live in the asset-history sqlite file: one transaction per finalized block, trimmed on a rewind. One difference from
the DEX tables: a GAP in the history does not wipe campaigns (CAMPAIGN_TABLES are left out of the gap reset) — a
campaign's list never changes after its block, so an old row stays true, and wiping it would hide a live claim.

A list whose hash or tree does not match what the contract stored is kept but marked `mismatch` and offered to nobody:
the contract would refuse every proof from it. Claimed / left / end are read from the contract's storage at query time, never cached.
"""
import json
import re

from execnode.games import airdrop as A

_K = 1 << 32
LIST_MAX = 50_000                     # recipients per campaign the index reads (2^DEPTH is the contract's own bound)
_ADDR = re.compile(r"^[A-Za-z0-9]{20,128}$")

SCHEMA = (
    "CREATE TABLE IF NOT EXISTS airdrop_campaigns (ns TEXT NOT NULL, cursor INTEGER NOT NULL, cid TEXT NOT NULL,"
    " c INTEGER NOT NULL, creator TEXT NOT NULL, txid TEXT, n INTEGER NOT NULL, mismatch INTEGER NOT NULL,"
    " UNIQUE (ns, cid, c))",
    "CREATE INDEX IF NOT EXISTS airdrop_campaigns_by_creator ON airdrop_campaigns (ns, creator)",
    "CREATE TABLE IF NOT EXISTS airdrop_recips (ns TEXT NOT NULL, cursor INTEGER NOT NULL, cid TEXT NOT NULL,"
    " c INTEGER NOT NULL, idx INTEGER NOT NULL, addr TEXT NOT NULL, amount TEXT NOT NULL, UNIQUE (ns, cid, c, idx))",
    "CREATE INDEX IF NOT EXISTS airdrop_recips_by_addr ON airdrop_recips (ns, addr)",
    # open campaigns (anyone with an active wallet on another network): their rules, as the create blob carried them. A
    # table of its own, not new columns: CREATE TABLE IF NOT EXISTS never adds a column to a file that already has the table
    "CREATE TABLE IF NOT EXISTS airdrop_open (ns TEXT NOT NULL, cursor INTEGER NOT NULL, cid TEXT NOT NULL,"
    " c INTEGER NOT NULL, creator TEXT NOT NULL, txid TEXT, rules TEXT NOT NULL, mismatch INTEGER NOT NULL,"
    " UNIQUE (ns, cid, c))",
)
TABLES = ("airdrop_campaigns", "airdrop_recips", "airdrop_open")   # trimmed on a rewind, reset with the namespace — NOT on a gap
from ops.foreign_sig import NETWORKS   # ONE list: a network the verifier can check is one a campaign may name (#224)
MIN_TX_MAX = 1000


# ---- the tree: the contract's, exactly (static/airdrop-tree.js is its twin; tests pin all three) ----------------
def _hash(words):
    from execnode.zkvm2 import hash_words
    return hash_words(words)


def leaf(c, addr, amount):
    from execnode.runtimes import zkvm_addr_digest
    return _hash([A.K_LEAF, int(c), zkvm_addr_digest(addr), int(amount)])


def tree(c, rows):
    """The layers of campaign `c`'s tree over [(addr, amount), …] in list order; layers[-1] = [root]. An odd node rises
    unpaired — the contract's zero-sibling skip."""
    layers = [[leaf(c, a, n) for a, n in rows]]
    while len(layers[-1]) > 1:
        cur = layers[-1]
        layers.append([(_hash([A.K_NODE, min(cur[i], cur[i + 1]), max(cur[i], cur[i + 1])]) if i + 1 < len(cur) else cur[i])
                       for i in range(0, len(cur), 2)])
    return layers


def proof(layers, i):
    """The DEPTH siblings of leaf i (zeros pad a shorter tree, and stand for an unpaired node)."""
    out = []
    for cur in layers[:-1]:
        j = i ^ 1
        out.append(cur[j] if j < len(cur) else 0)
        i //= 2
    return out + [0] * (A.DEPTH - len(out))


def list_hash(text):
    """BLAKE2s-256 of the list text as a 256-bit word — create's arg 3 (static/airdrop-tree.js listHash is its twin)."""
    import hashlib
    return int.from_bytes(hashlib.blake2s(text.encode("utf-8"), digest_size=32).digest(), "big")


def parse_rules(text):
    """An open campaign's rules, '{"min_tx":N,"networks":[…]}' (sorted keys, no spaces — the exact text is hashed), or None."""
    try:
        d = json.loads(text) if isinstance(text, str) and len(text) < 512 else None
        nets = d.get("networks") if isinstance(d, dict) else None
        n = d.get("min_tx") if isinstance(d, dict) else None
        if (not isinstance(nets, list) or not nets or any(x not in NETWORKS for x in nets) or len(set(nets)) != len(nets)
                or not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= MIN_TX_MAX):
            return None
        if text != json.dumps({"min_tx": n, "networks": nets}, separators=(",", ":"), sort_keys=True):
            return None
        return {"min_tx": n, "networks": nets}
    except Exception:
        return None


def parse_list(text):
    """"addr:amount,addr:amount,…" -> [(addr, amount)], or None when it is not a well-formed list."""
    if not isinstance(text, str) or not text or len(text) > 512 * 1024:
        return None
    rows = []
    for part in text.split(","):
        a, _, n = part.strip().partition(":")
        if not _ADDR.match(a) or not n.isdigit():
            return None
        n = int(n)
        if not 0 < n < A.AMT_MAX:
            return None
        rows.append((a, n))
        if len(rows) > LIST_MAX:
            return None
    return rows or None


# ---- capture -----------------------------------------------------------------------------------------------------
def _slot(st, cid, field, c):
    try:
        return int(((st.contracts.get(cid) or {}).get("storage") or {}).get("slots", {}).get(str(field * _K + int(c)), 0))
    except Exception:
        return 0


class AirdropCallSink:
    """ExecState.call_sink half for the airdrop contract: records a campaign the moment its `create` succeeds."""

    def __init__(self, store, ns, cids):
        self.store, self.ns, self.cids = store, ns, set(c for c in cids if c)

    def before(self, st, p):
        cid, method = p.get("contract"), p.get("method")
        if cid not in self.cids or method not in ("create", "create_open"):
            return None
        args = p.get("args") if isinstance(p.get("args"), list) else []
        if len(args) < 4 or not isinstance(args[0], int):
            return None
        text = p.get("list" if method == "create" else "rules")
        return {"cid": cid, "c": args[0], "open": method == "create_open", "list": text if isinstance(text, str) else "",
                "hash": args[3], "was": _slot(st, cid, A.C_MK, args[0])}

    def after(self, st, p, sender, txid, pre):
        cid, c = pre["cid"], pre["c"]
        if pre["was"] != 0 or _slot(st, cid, A.C_MK, c) != 1:
            return                                             # reverted, or not this call's campaign
        if pre.get("open"):
            ok = parse_rules(pre["list"]) is not None and pre["hash"] == list_hash(pre["list"])
            self.store.airdrop_sink(self.ns, [{"cursor": st.applying_height(), "cid": cid, "c": int(c), "creator": str(sender),
                                               "txid": str(txid or ""), "open": True, "rules": pre["list"] if ok else "",
                                               "mismatch": int(not ok)}])
            return
        rows = parse_list(pre["list"]) or []
        root = _slot(st, cid, A.C_ROOT, c)
        mismatch = int(not rows or pre["hash"] != list_hash(pre["list"]) or tree(c, rows)[-1][0] != root)
        self.store.airdrop_sink(self.ns, [{"cursor": st.applying_height(), "cid": cid, "c": int(c), "creator": str(sender),
                                           "txid": str(txid or ""), "rows": rows, "mismatch": mismatch}])


class TeeCallSink:
    """Several call sinks on the one ExecState.call_sink slot (the DEX index and this one). Each half is isolated: a
    sink that raises is skipped, the others still run (state._call_capture already swallows the whole)."""

    def __init__(self, sinks):
        self.sinks = list(sinks)

    def before(self, st, p):
        pres = []
        for s in self.sinks:
            try:
                pres.append(s.before(st, p))
            except Exception:
                pres.append(None)
        return pres if any(x is not None for x in pres) else None

    def after(self, st, p, sender, txid, pres):
        for s, pre in zip(self.sinks, pres):
            if pre is None:
                continue
            try:
                s.after(st, p, sender, txid, pre)
            except Exception as e:
                try:
                    print(f"[execnode] call index: {type(s).__name__} failed ({type(e).__name__}: {e})", flush=True)
                except Exception:
                    pass


def write_block(db, ns, h, recs):
    for r in recs:
        if r.get("open"):
            db.execute("INSERT OR REPLACE INTO airdrop_open (ns, cursor, cid, c, creator, txid, rules, mismatch)"
                       " VALUES (?,?,?,?,?,?,?,?)", (ns, h, r["cid"], r["c"], r["creator"], r["txid"], r["rules"], r["mismatch"]))
            continue
        db.execute("INSERT OR REPLACE INTO airdrop_campaigns (ns, cursor, cid, c, creator, txid, n, mismatch)"
                   " VALUES (?,?,?,?,?,?,?,?)", (ns, h, r["cid"], r["c"], r["creator"], r["txid"], len(r["rows"]), r["mismatch"]))
        db.execute("DELETE FROM airdrop_recips WHERE ns=? AND cid=? AND c=?", (ns, r["cid"], r["c"]))
        db.executemany("INSERT INTO airdrop_recips (ns, cursor, cid, c, idx, addr, amount) VALUES (?,?,?,?,?,?,?)",
                       [(ns, h, r["cid"], r["c"], i, a, str(n)) for i, (a, n) in enumerate(r["rows"])])


# ---- reads ---------------------------------------------------------------------------------------------------------
def campaigns_for(db, ns, address):
    """[(cid, c, idx, amount)] an address is listed in, newest campaigns first (mismatched lists left out)."""
    return db.execute("SELECT r.cid, r.c, r.idx, r.amount FROM airdrop_recips r JOIN airdrop_campaigns k"
                      " ON k.ns=r.ns AND k.cid=r.cid AND k.c=r.c WHERE r.ns=? AND r.addr=? AND k.mismatch=0"
                      " ORDER BY r.cursor DESC LIMIT 200", (ns, address)).fetchall()


def rows_of(db, ns, cid, c):
    return [(a, int(n)) for a, n in db.execute("SELECT addr, amount FROM airdrop_recips WHERE ns=? AND cid=? AND c=?"
                                               " ORDER BY idx", (ns, cid, int(c))).fetchall()]


def campaigns_by(db, ns, creator):
    return db.execute("SELECT cid, c, cursor, txid, n, mismatch FROM airdrop_campaigns WHERE ns=? AND creator=?"
                      " ORDER BY cursor DESC LIMIT 200", (ns, creator)).fetchall()


def campaign_state(st, cid, c):
    """The contract's live view of a campaign (never cached)."""
    g = lambda f: _slot(st, cid, f, c)                    # noqa: E731
    return {"asset": str(g(A.C_ASSET)), "end": g(A.C_END), "total": str(g(A.C_TOTAL)), "left": str(g(A.C_LEFT)),
            "claims": g(A.C_N), "root": str(g(A.C_ROOT)), "kind": g(A.C_KIND), "per": str(g(A.C_PER)),
            "verifier": str(g(A.C_VER))}


def open_campaigns(db, ns, st, now, creator=None):
    """Open campaigns (anyone with an active wallet on another network): rules + the contract's live state, newest first.
    Without `creator`: only those still claimable (before the deadline, at least one claim's worth left)."""
    q = "SELECT cid, c, cursor, txid, creator, rules, mismatch FROM airdrop_open WHERE ns=?"
    a = [ns]
    if creator:
        q += " AND creator=?"
        a.append(creator)
    out = []
    for cid, c, cur, txid, who, rules, mm in db.execute(q + " ORDER BY cursor DESC LIMIT 200", a).fetchall():
        s = campaign_state(st, cid, c)
        live = not mm and int(now) < s["end"] and int(s["left"]) >= int(s["per"] or 0) > 0
        if not creator and not live:
            continue
        out.append(dict(s, cid=cid, campaign=int(c), cursor=cur, txid=txid, creator=who, open=live, mismatch=bool(mm),
                        rules=parse_rules(rules) if rules else None))
    return out


def grant_used(st, cid, c, wallet_key, to):
    """Whether an open campaign already paid this foreign wallet / this NADO identity (its two once-only cells)."""
    from execnode.runtimes import zkvm_addr_digest
    slots = ((st.contracts.get(cid) or {}).get("storage") or {}).get("slots", {})
    gf = _hash([A.K_GFOREIGN, int(c), int(wallet_key)])
    gi = _hash([A.K_GID, int(c), zkvm_addr_digest(to)])
    return {"wallet": int(slots.get(str(gf), 0)) == 1, "identity": int(slots.get(str(gi), 0)) == 1}


def claimed(st, cid, c, addr, amount):
    """Whether this leaf was claimed: its hash-keyed cell in the contract's storage."""
    key = _hash([A.K_CLAIM, int(c), leaf(c, addr, amount)])
    try:
        return int(((st.contracts.get(cid) or {}).get("storage") or {}).get("slots", {}).get(str(key), 0)) == 1
    except Exception:
        return False


def for_address(db, ns, st, address, now, cache):
    """What `address` can claim, with proofs. `cache`: {(cid, c): layers} — a list never changes, so its tree is kept."""
    out = []
    for cid, c, idx, amount in campaigns_for(db, ns, address):
        key = (cid, int(c))
        if key not in cache:
            cache[key] = tree(c, rows_of(db, ns, cid, c))
        layers = cache[key]
        s = campaign_state(st, cid, c)
        amt = int(amount)
        done = claimed(st, cid, c, address, amt)
        out.append(dict(s, cid=cid, campaign=int(c), amount=str(amt), claimed=done,
                        open=(not done and int(now) < s["end"] and int(s["left"]) >= amt),
                        proof=[str(x) for x in proof(layers, int(idx))]))
    return out


def by_creator(db, ns, st, creator, now=0):
    lists = [dict(campaign_state(st, cid, c), cid=cid, campaign=int(c), cursor=cur, txid=txid, recipients=n,
                  mismatch=bool(mm)) for cid, c, cur, txid, n, mm in campaigns_by(db, ns, creator)]
    opens = [dict(o, recipients=None) for o in open_campaigns(db, ns, st, now, creator=creator)]
    return sorted(lists + opens, key=lambda k: -int(k["cursor"]))


def wallet_cids(repo=None):
    """The airdrop contract id the wallet uses — read from static/interface.js `const AIRDROP_CID = "…"`, exactly as the
    page itself has it (the DEX index reads static/dex.js the same way). [] until one is deployed. Never raises."""
    import os
    try:
        root = repo or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        src = open(os.path.join(root, "static", "interface.js"), encoding="utf-8").read()
        m = re.search(r'^const AIRDROP_CID = "([0-9a-f]{32})";', src, re.M)
        return [m.group(1)] if m else []
    except Exception:
        return []


def dumps(o):
    return json.dumps(o, separators=(",", ":"))
