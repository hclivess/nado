"""Airdrop — claimable token or NADO campaigns (#224 "Airdrops"; the operator chose the token airdrop tool: a claimable
campaign, recipients claim in their wallet, whatever is unclaimed returns after a deadline).

WHAT IT IS, plainly: a creator deposits an amount of NADO or of one token and commits to WHO gets HOW MUCH with a single
Merkle root. Each recipient claims their own share in their wallet, any time before the deadline. After the deadline,
anyone can send what nobody claimed back to the creator.

WHY A ROOT AND NOT A LIST. A campaign can name thousands of recipients; writing each into contract storage would cost the
creator a storage cell per person and make `create` unbounded. One 256-bit root binds the whole list, and each claim
proves its own leaf with at most DEPTH sibling hashes — O(1) storage per campaign, O(DEPTH) work per claim, NOTHING LOOPS
(the fold is unrolled at build time, DEPTH steps, a zero sibling skipping its step so a smaller tree pads with zeros).

THE TREE (static/airdrop-tree.js builds the identical one; tests pin both):
    leaf  = hash(K_LEAF, campaign, recipient_digest, amount)          the recipient is the CALLER, as the VM sees it
    node  = hash(K_NODE, min(a, b), max(a, b))                        sorted pair: no left/right bits to pass
Leaf and node hashes carry different tags, so an inner node can never be passed off as a leaf (the second-preimage
trick against untagged Merkle trees). The campaign id is inside every leaf, so a proof for one campaign is worthless in
another with the same list.

OPEN CAMPAIGNS — NADO FOR PEOPLE ON OTHER NETWORKS (operator 2026-12-13: "airdrop nado to other networks", recipients =
"anyone with an active wallet", funded by "the system you made where people organize airdrop themselves"). A list cannot
name people who have no NADO address yet, so an open campaign has no root: the creator funds it with an amount PER CLAIM
and names a VERIFIER — the network's claim service (scripts/posts_server.py), which checks what the chain cannot: a
signature from the claimant's Ethereum / Solana / Bitcoin wallet (ops/foreign_sig.py), that wallet's activity on its
own network, and that the NADO address to pay is a registered, device-attested identity. The verifier then calls
grant(c, to, walletKey). The contract holds the line it CAN hold: only that verifier may grant, at most once per foreign
wallet AND at most once per NADO identity, only the fixed amount, never past what is left, never after the deadline —
so a compromised verifier can at worst pay out THIS campaign's budget in per-claim slices, and the creator's sweep of
the rest stays open as before. The rules the verifier applies (networks, minimum activity) ride the create blob as a
`rules` field with their hash stored, like a list.

FUND SAFETY — every unit has an exit for whoever is entitled to it, by their own transaction:
  * a recipient: claim() before `end` — once per leaf (a hash-keyed claimed cell), never more than what is left;
  * the creator: whatever is unclaimed, sent back by sweep() once TIME passes `end` — callable by ANYONE, paying the
    creator, so nothing waits on the creator being around;
  * there is no other exit and no privileged method: the creator cannot take back a recipient's share early, and no
    one can move a campaign's deposit except through these two.
The campaign can never pay out more than it holds: every claim checks and debits `left`, and sweep pays `left`.

TIME. The deadline is the chain's agreed clock (CTX TIME = protocol.chain_clock). A reroll can jump that clock (see
lend.py's carry note), which moves a deadline earlier or later — it can never strand funds, because both exits stay
open forever after their condition holds. So campaigns carry across a reroll as they are (CARRY_STORAGE).

zkVM data model: campaign ids are frontend-chosen ints in (0, 2^32); amounts raw (NADO raw or token units), each below
2^62; addresses are caller DIGESTS. THE LIST NEVER ENTERS STATE: it rides the signed blob as a `list` field beside the
call ("addr:amount,…", which the exec node ignores — a call reads only contract/method/args/value/asset), and `create`'s
arg 3 is its BLAKE2s-256 hash, stored, so anyone can check a published list against the chain. (As a STRING arg it would
have been registered in the digest->address registry, which is persisted state: a 5,000-recipient list kept by every
node forever.) The exec node's non-consensus index (execnode/airdrop_index.py) reads the field back to tell each address
what it can claim and to hand it its proof.

Storage (field * 2^32 + id; count at slot 0 key 1):
  campaign c: 1 mk 2 owner 3 asset 4 root 5 end 6 total 7 left 8 claims 9 LIST(index) 10 list/rules hash 11 created
              (cursor) 12 kind 13 per-claim 14 verifier
  claimed:    hash(K_CLAIM, c, leaf) -> 1 (a list) · hash(K_GFOREIGN, c, walletKey) and hash(K_GID, c, to) -> 1 (open)
  scratch:    slot(0, 16..18) — the running fold and its sorted pair, 0 between calls
Methods: create(c, root, end, listHash)[value, NADO or one token; the blob carries `list`] · claim(c, amount,
  s1..s{DEPTH}) · create_open(c, per, end, rulesHash, verifier)[value; the blob carries `rules`] · grant(c, to, walletKey)
  by the verifier · sweep(c).
"""
from execnode import zkpy

C_MK, C_OWNER, C_ASSET, C_ROOT, C_END, C_TOTAL, C_LEFT, C_N, C_LIST, C_LD, C_H = 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11
C_KIND, C_PER, C_VER = 12, 13, 14     # open campaigns: kind 1, the amount per claim, the verifier's digest
KIND_LIST, KIND_OPEN = 0, 1
CNT = 1                               # slot(0, 1): campaigns created
SCR_H, SCR_LO, SCR_HI = 16, 17, 18   # slot(0, 16..18): the fold's running hash and sorted pair (0 between calls)
K_LEAF, K_NODE, K_CLAIM = 0x4144524C, 0x4144524E, 0x41445243     # "ADRL" "ADRN" "ADRC"
K_GFOREIGN, K_GID = 0x41444746, 0x41444749                         # "ADGF" "ADGI": an open campaign's two once-only cells

DEPTH = 20                            # up to 2^20 (~1M) recipients; a proof is always DEPTH siblings, zeros padding
ID_MAX = 1 << 32
AMT_MAX = 1 << 62
MIN_WINDOW = 86_400                   # a campaign stays claimable at least a day...
MAX_WINDOW = 366 * 86_400             # ...and at most a year, so the deposit cannot be parked indefinitely

CARRY_STORAGE = True                  # see TIME above: a carried deadline can move, never strand


def _id(m):
    m.require(m.arg(0) > 0)
    m.require(m.arg(0) < ID_MAX)


def _pay(m, asset, to, amount, tag):
    """Pay `amount` of `asset` (0 = NADO) to `to`. Explicit branches: apay is an ASEL+PAY pair and NADO is a bare PAY."""
    m.jnz(asset == 0, f"{tag}_nado")
    m.apay(asset, to, amount)
    m.jmp(f"{tag}_done")
    m.label(f"{tag}_nado")
    m.pay(to, amount)
    m.label(f"{tag}_done")


def build():
    c = zkpy.Contract()
    S = lambda f: m.slot(f, m.arg(0))                      # noqa: E731 — this campaign's field (m bound below)

    # create(c, root, end, list) [value] — the deposit is the whole campaign: NADO, or one token (in_asset).
    with c.method("create") as m:
        _id(m)
        m.require(S(C_MK).get() == 0)
        m.require(m.value() > 0)
        m.require(m.value() < m.const(AMT_MAX))
        m.require(m.arg(1) != 0)                           # a root
        m.require(m.arg(2) > m.time() + m.const(MIN_WINDOW))
        m.require(m.arg(2) < m.time() + m.const(MAX_WINDOW))
        S(C_MK).set(m.const(1))
        S(C_OWNER).set(m.caller())
        S(C_ASSET).set(m.in_asset())
        S(C_ROOT).set(m.arg(1))
        S(C_END).set(m.arg(2))
        S(C_TOTAL).set(m.value())
        S(C_LEFT).set(m.value())
        S(C_LD).set(m.arg(3))                              # the list's hash: anyone can check a published list
        S(C_H).set(m.cursor())
        m.slot(C_LIST, m.slot(0, m.const(CNT)).get()).set(m.arg(0))
        m.slot(0, m.const(CNT)).set(m.slot(0, m.const(CNT)).get() + 1)
        m.ret(m.arg(0))

    # claim(c, amount, s1..sDEPTH) — the CALLER claims their own leaf.
    with c.method("claim") as m:
        _id(m)
        m.require(m.in_asset() == 0)
        m.require(m.value() == 0)
        m.require(S(C_MK).get() == 1)
        m.require(S(C_KIND).get() == KIND_LIST)            # an open campaign pays only through its verifier's grant
        m.require(m.time() < S(C_END).get())
        m.require(m.arg(1) > 0)
        m.require(m.arg(1) < m.const(AMT_MAX))
        h = lambda: m.slot(0, m.const(SCR_H))             # noqa: E731
        h().set(zkpy.hash(K_LEAF, m.arg(0), m.caller(), m.arg(1)))
        lo = lambda: m.slot(0, m.const(SCR_LO))            # noqa: E731 — the pair, sorted, in two more scratch cells:
        hi = lambda: m.slot(0, m.const(SCR_HI))            # noqa: E731 — one nested expression needs more than six registers
        for i in range(DEPTH):                             # unrolled: DEPTH sorted-pair steps, a zero sibling skips
            s = m.arg(2 + i)
            lo().set(zkpy.select(h().get() < s, h().get(), s))
            hi().set(zkpy.select(h().get() < s, s, h().get()))
            h().set(zkpy.select(s == 0, h().get(), zkpy.hash(K_NODE, lo().get(), hi().get())))
        m.require(h().get() == S(C_ROOT).get())
        for cell in (h, lo, hi):                           # scratch is 0 between calls
            cell().set(m.const(0))
        cl = lambda: m.at(zkpy.hash(K_CLAIM, m.arg(0), zkpy.hash(K_LEAF, m.arg(0), m.caller(), m.arg(1))))  # noqa: E731
        m.require(cl().get() == 0)                         # once per leaf
        m.require(m.arg(1) <= S(C_LEFT).get())             # never more than the campaign holds
        cl().set(m.const(1))
        S(C_LEFT).set(S(C_LEFT).get() - m.arg(1))
        S(C_N).set(S(C_N).get() + 1)
        _pay(m, S(C_ASSET).get(), m.caller(), m.arg(1), "cl")
        m.ret(m.arg(1))

    # create_open(c, per, end, rulesHash, verifier) [value] — the deposit; each verified claim takes `per` of it.
    with c.method("create_open") as m:
        _id(m)
        m.require(S(C_MK).get() == 0)
        m.require(m.value() > 0)
        m.require(m.value() < m.const(AMT_MAX))
        m.require(m.arg(1) > 0)
        m.require(m.arg(1) <= m.value())                   # at least one claim's worth
        m.require(m.arg(2) > m.time() + m.const(MIN_WINDOW))
        m.require(m.arg(2) < m.time() + m.const(MAX_WINDOW))
        m.require(m.arg(4) != 0)                           # a verifier (its address, digested at the call boundary)
        S(C_MK).set(m.const(1))
        S(C_KIND).set(m.const(KIND_OPEN))
        S(C_OWNER).set(m.caller())
        S(C_ASSET).set(m.in_asset())
        S(C_PER).set(m.arg(1))
        S(C_END).set(m.arg(2))
        S(C_LD).set(m.arg(3))                              # the rules' hash: anyone can check the published rules
        S(C_VER).set(m.arg(4))
        S(C_TOTAL).set(m.value())
        S(C_LEFT).set(m.value())
        S(C_H).set(m.cursor())
        m.slot(C_LIST, m.slot(0, m.const(CNT)).get()).set(m.arg(0))
        m.slot(0, m.const(CNT)).set(m.slot(0, m.const(CNT)).get() + 1)
        m.ret(m.arg(0))

    # grant(c, to, walletKey) — the campaign's verifier only: pay `per` to `to`, once per wallet and once per identity.
    with c.method("grant") as m:
        _id(m)
        m.require(m.in_asset() == 0)
        m.require(m.value() == 0)
        m.require(S(C_MK).get() == 1)
        m.require(S(C_KIND).get() == KIND_OPEN)
        m.require(m.caller() == S(C_VER).get())
        m.require(m.time() < S(C_END).get())
        m.require(m.arg(2) != 0)
        gf = lambda: m.at(zkpy.hash(K_GFOREIGN, m.arg(0), m.arg(2)))   # noqa: E731 — this foreign wallet, this campaign
        gi = lambda: m.at(zkpy.hash(K_GID, m.arg(0), m.arg(1)))        # noqa: E731 — this NADO identity, this campaign
        m.require(gf().get() == 0)
        m.require(gi().get() == 0)
        m.require(S(C_PER).get() <= S(C_LEFT).get())
        gf().set(m.const(1))
        gi().set(m.const(1))
        S(C_LEFT).set(S(C_LEFT).get() - S(C_PER).get())
        S(C_N).set(S(C_N).get() + 1)
        _pay(m, S(C_ASSET).get(), m.arg(1), S(C_PER).get(), "gr")
        m.ret(m.arg(0))

    # sweep(c) — anyone, once TIME passes the deadline: what nobody claimed goes back to the creator.
    with c.method("sweep") as m:
        _id(m)
        m.require(m.in_asset() == 0)
        m.require(m.value() == 0)
        m.require(S(C_MK).get() == 1)
        m.require(m.time() >= S(C_END).get())
        m.require(S(C_LEFT).get() > 0)
        m.slot(0, m.const(SCR_H)).set(S(C_LEFT).get())     # the amount, held across the zeroing below
        S(C_LEFT).set(m.const(0))
        _pay(m, S(C_ASSET).get(), S(C_OWNER).get(), m.slot(0, m.const(SCR_H)).get(), "sw")
        m.slot(0, m.const(SCR_H)).set(m.const(0))
        m.ret(m.arg(0))

    return c.build()


def _maps(index, **fields):
    return {name: {"field": f, "index": index} for name, f in fields.items()}


ABI = {
    "create": {"args": ["campaignId", "root", "end", "listHash"], "value": True},
    "claim": {"args": ["campaignId", "amount"] + [f"s{i + 1}" for i in range(DEPTH)]},
    "create_open": {"args": ["campaignId", "perClaim", "end", "rulesHash", "verifier"], "value": True},
    "grant": {"args": ["campaignId", "to", "walletKey"]},
    "sweep": {"args": ["campaignId"]},
    "_view": {
        "maps": _maps("campaigns", mk=C_MK, owner=C_OWNER, asset=C_ASSET, root=C_ROOT, end=C_END, total=C_TOTAL,
                      left=C_LEFT, claims=C_N, h=C_H, kind=C_KIND, per=C_PER, ver=C_VER),
        "indexes": {"campaigns": {"cnt": CNT, "list": C_LIST}},
        "addr": ["owner", "ver"],
    },
}


def carry_in_flight(storage):
    """Nothing blocks the carry ([]): see TIME in the module note — both exits survive a clock jump."""
    return []
