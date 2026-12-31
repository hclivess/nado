"""Cross-network airdrop claims are verified, and paid once per wallet and once per identity (ops/keccak.py,
ops/foreign_sig.py, ops/airdrop_verifier.py, execnode/games/airdrop.py OPEN CAMPAIGNS, execnode/airdrop_index.py,
scripts/posts_server.py POST /posts/airdrop_claim) — #224, the operator: "airdrop nado to other networks", recipients =
"anyone with an active wallet", funded by self-organised campaigns. In a throwaway HOME, with every network read stubbed:
  1. keccak-256 is Ethereum's (not FIPS SHA3): the published digests of "" and "abc";
  2. the three wallet proofs verify what their wallets make and nothing else: the web3.js personal_sign example (and the
     same signature made here, RFC 6979), RFC 8032's Ed25519 vector as a Solana address, Bitcoin signmessage for the
     P2PKH and bech32 addresses of private key 1 (the published BIP-173 address); a changed message, payee or address fails;
  3. the contract: only the campaign's verifier grants; once per foreign wallet AND once per NADO identity; exactly the
     per-claim amount; never past what is left, never after the deadline; a list claim cannot drain an open campaign;
     after the deadline anyone returns the rest to the creator;
  4. the index lists the open campaign with its rules (hash-checked) and reads the once-only cells back;
  5. the verifier grants only when every rule holds, and says which failed: wrong verifier, network not in the
     campaign, bad signature, already claimed (on chain or in flight), unregistered identity, an inactive wallet, a
     network that did not answer; a granted claim signs grant(c, nado, wallet_key) for the contract;
  6. the posts server routes POST /posts/airdrop_claim to it, rate-limited.
Run: python3 tests/test_cross_network_airdrop_claims_are_verified_once_per_wallet_and_identity.py
"""
import _harness
HOME = _harness.isolate("nado-test-xairdrop-")
import base64, hashlib, json, os, tempfile

from ops.keccak import keccak256
from ops import foreign_sig as FS
from ops.airdrop_verifier import Verifier
from execnode.state import ExecState
from execnode.games import airdrop as A
from execnode import airdrop_index as AI
from execnode.asset_history import AssetHistoryStore
from execnode.runtimes import zkvm_addr_digest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_r = _harness.Report(); check = _r.check

# ---- 1 ---------------------------------------------------------------------------------------------------------------
check("keccak-256 of '' is Ethereum's", keccak256(b"").hex() == "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470")
check("keccak-256 of 'abc' is Ethereum's", keccak256(b"abc").hex() == "4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45")
check("...and not FIPS SHA3-256", keccak256(b"abc") != hashlib.sha3_256(b"abc").digest())

# ---- 2 ---------------------------------------------------------------------------------------------------------------
from coincurve import PrivateKey
ETH_KEY = bytes.fromhex("4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318")
ETH_ADDR = "0x2c7536E3605D9C16a7a3D7b1898e529396a65c23"
WEB3_SIG = "0xb91467e570a6466aa9e9876cbcd013baba02900b8979d43fe208a4a4f339f5fd6007e74cd82e037b800186422fc2da167c747ef045e5d18a5f5d4300f8e1a0291c"
check("Ethereum: the web3.js personal_sign example verifies", FS.verify("ethereum", ETH_ADDR, "Some data", WEB3_SIG))
check("...the address is case-insensitive", FS.verify("ethereum", ETH_ADDR.lower(), "Some data", WEB3_SIG))
check("...a changed message does not", not FS.verify("ethereum", ETH_ADDR, "Some datA", WEB3_SIG))


def eth_sign(key, msg):
    m = msg.encode()
    s = PrivateKey(key).sign_recoverable(keccak256(b"\x19Ethereum Signed Message:\n" + str(len(m)).encode() + m), hasher=None)
    return "0x" + (s[:64] + bytes([27 + s[64]])).hex()


check("...the same signature is made here (RFC 6979), so the two agree byte for byte", eth_sign(ETH_KEY, "Some data") == WEB3_SIG)
PK = bytes.fromhex("3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c")
SIG = bytes.fromhex("92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00")
SOL_ADDR = FS.b58encode(PK)
check("Solana: RFC 8032 test 2 verifies as a base58 address (Phantom's signMessage is Ed25519 over the bytes)",
      FS.sol_verify(SOL_ADDR, "\x72", FS.b58encode(SIG)) and FS.sol_verify(SOL_ADDR, "\x72", SIG.hex()))
check("...a changed message does not", not FS.sol_verify(SOL_ADDR, "\x73", FS.b58encode(SIG)))
K1 = (1).to_bytes(32, "big")


def btc_sign(key, msg, header_base):
    m = msg.encode()
    h = hashlib.sha256(hashlib.sha256(b"\x18Bitcoin Signed Message:\n" + bytes([len(m)]) + m).digest()).digest()
    s = PrivateKey(key).sign_recoverable(h, hasher=None)
    return base64.b64encode(bytes([header_base + s[64]]) + s[:64]).decode()


P2PKH, BECH = "1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH", "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4"   # private key 1, published
check("Bitcoin: signmessage for key 1's P2PKH address verifies (the published address)", FS.verify("bitcoin", P2PKH, "hello", btc_sign(K1, "hello", 31)))
check("...and for its bech32 address (BIP-173's own example)", FS.verify("bitcoin", BECH, "hello", btc_sign(K1, "hello", 39)))
check("...another address or message does not", not FS.verify("bitcoin", "1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2", "hello", btc_sign(K1, "hello", 31))
      and not FS.verify("bitcoin", P2PKH, "hellO", btc_sign(K1, "hello", 31)))
check("the claim message binds the campaign and the payee", FS.claim_message(5, "ndoX") != FS.claim_message(6, "ndoX") != FS.claim_message(5, "ndoY"))

# ---- 3 ---------------------------------------------------------------------------------------------------------------
from ops.address_ops import make_checksum, validate_address
# REAL ADDRESSES, NOT A RETIRED SHAPE (2026-12-18): these were "ndo" + 45 letters, the format retired at alphanet-14, and
# the verifier below took a stand-in validator that accepted exactly that shape — so the suite stayed green while the
# claim page refused every address a wallet shows. Every address here is one validate_address accepts.
def W(c):
    b = hashlib.sha256(c.encode()).hexdigest()[:42]
    return b + make_checksum(b, checksum_size=4)
CR, VER, R1, R2, X = W("Z"), W("V"), W("A"), W("B"), W("X")
T0, DAY = 2_000_000, 86_400
st = ExecState(os.path.join(tempfile.mkdtemp(prefix="nado_xad_", dir=HOME), "s.json"))
st.cursor, st.block_ts = 100, T0
code = A.build()
st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": A.ABI, "nonce": "n"}, CR, "d")
cid = st.contract_id(CR, code, "n")
st.credit_deposit(CR, 10 ** 15)
store = AssetHistoryStore(os.path.join(tempfile.mkdtemp(prefix="nado_xadh_", dir=HOME), "h.sqlite"))
st.asset_sink = store.sink("default")
st.call_sink = AI.TeeCallSink([AI.AirdropCallSink(store, "default", [cid])])
ok = lambda r: "-> ok" in str(r)                                 # noqa: E731
call = lambda who, m, args, **kw: str(st.apply_blob(dict({"op": "call", "contract": cid, "method": m, "args": args}, **kw), who, f"t{m}{who[3]}{len(args)}"))  # noqa: E731
RULES = json.dumps({"min_tx": 3, "networks": ["ethereum", "solana"]}, separators=(",", ":"), sort_keys=True)
check("a creator funds an open campaign: per-claim amount, rules hash, verifier",
      ok(call(CR, "create_open", [11, 100, T0 + 10 * DAY, AI.list_hash(RULES), VER], value=250, rules=RULES)))
check("...not when one claim exceeds the deposit", not ok(call(CR, "create_open", [12, 300, T0 + 10 * DAY, 1, VER], value=250)))
wk1, wk2 = FS.wallet_key("ethereum", ETH_ADDR), FS.wallet_key("solana", SOL_ADDR)
check("only the campaign's verifier grants", not ok(call(R1, "grant", [11, R1, wk1])))
b0 = st.bridge.get(R1, 0)
check("the verifier grants exactly the per-claim amount", ok(call(VER, "grant", [11, R1, wk1])) and st.bridge.get(R1, 0) - b0 == 100)
check("...once per foreign wallet (even to another identity)", not ok(call(VER, "grant", [11, R2, wk1])))
check("...once per NADO identity (even from another wallet)", not ok(call(VER, "grant", [11, R1, wk2])))
check("a list claim cannot drain an open campaign", not ok(call(R2, "claim", [11, 100] + [0] * A.DEPTH)))
check("a second, different wallet and identity is paid", ok(call(VER, "grant", [11, R2, wk2])))
check("never past what is left (250 - 200 < 100)", not ok(call(VER, "grant", [11, X, FS.wallet_key("bitcoin", P2PKH)])))
st.block_ts = T0 + 10 * DAY
check("no grant after the deadline", not ok(call(VER, "grant", [11, W("Q"), 777])))
c0 = st.bridge.get(CR, 0)
check("after it, anyone returns the rest to the creator", ok(call(X, "sweep", [11])) and st.bridge.get(CR, 0) - c0 == 50)
st.block_ts = T0
call(CR, "create_open", [13, 100, T0 + 10 * DAY, AI.list_hash(RULES), VER], value=1000, rules=RULES)
call(CR, "create_open", [14, 100, T0 + 10 * DAY, 12345, VER], value=1000, rules=RULES)          # its hash does not match
store.flush_block(st.applying_height(), ["default"])

# ---- 4 ---------------------------------------------------------------------------------------------------------------
opn = store.airdrops_open("default", st, T0)
o13 = next((o for o in opn if o["campaign"] == 13), None)
check("the index lists an open campaign with its rules and its live state",
      o13 and o13["rules"] == {"min_tx": 3, "networks": ["ethereum", "solana"]} and o13["per"] == "100" and o13["left"] == "1000"
      and o13["verifier"] == str(zkvm_addr_digest(VER)), o13)
check("...and leaves out an ended or exhausted one, and one whose rules do not match their hash",
      [o["campaign"] for o in opn] == [13], [o["campaign"] for o in opn])
check("the once-only cells read back", AI.grant_used(st, cid, 11, wk1, R1) == {"wallet": True, "identity": True}
      and AI.grant_used(st, cid, 13, wk1, R1) == {"wallet": False, "identity": False})
mine = store.airdrops_by("default", st, CR, T0)
check("a creator sees their open campaigns beside their lists", {11, 13, 14} <= {k["campaign"] for k in mine})

# ---- 5 ---------------------------------------------------------------------------------------------------------------
NADO_OK, NADO_NEW = W("A").lower(), W("N").lower()
ACC = {NADO_OK: {"registered": 1, "devbind": {"handle": "android:one"}}, NADO_NEW: {"registered": 0}}
NET = {"eth": 9, "sol": 1}
answers = {"exec": True}


def get(url):
    if "/exec/airdrops?open=1" in url:
        return (200, json.dumps({"open": store.airdrops_open("default", st, T0)})) if answers["exec"] else (0, "")
    if "/exec/airdrops?used=" in url:
        from urllib.parse import urlparse, parse_qs
        q = parse_qs(urlparse(url).query)
        return 200, json.dumps({"used": AI.grant_used(st, cid, int(q["used"][0]), int(q["wallet_key"][0]), q["to"][0])})
    if "/get_account?address=" in url:
        a = url.split("=", 1)[1]
        return 200, json.dumps(ACC.get(a, {}))
    if "mempool.space" in url:
        return 200, json.dumps({"chain_stats": {"tx_count": 50}})
    return 404, ""


def post_json(url, body):
    if NET.get("down"):
        raise OSError("down")
    if "ethereum" in url:
        return {"result": hex(NET["eth"])}
    return {"result": [{}] * NET["sol"]}


sent = []
V = Verifier({"address": VER}, "http://node", "http://exec", get, post_json,
             lambda p: (sent.append(p), "tx%d" % len(sent))[1], validate_address)
sig = lambda nado, c=13: eth_sign(ETH_KEY, FS.claim_message(c, nado))      # noqa: E731
check("the verifier refuses the retired ndo address shape before anything else",
      V.claim(13, "ethereum", ETH_ADDR, "ndo" + "q" * 45, "0x").get("reason") == "nado_address" and not sent)
r = V.claim(13, "ethereum", ETH_ADDR, NADO_OK, sig(NADO_OK))
check("an active Ethereum wallet + a registered identity is granted, signing grant(c, nado, wallet_key)",
      r.get("result") and sent and sent[-1] == {"op": "call", "contract": cid, "method": "grant", "args": [13, NADO_OK, wk1]} and r["amount"] == "100", (r, sent[-1:]))
check("...and a second claim of either is refused while the first is in flight", V.claim(13, "ethereum", ETH_ADDR, NADO_OK, sig(NADO_OK)).get("reason") == "already_claimed")
call(VER, "grant", [13, NADO_OK, wk1]); V.pending.clear()
check("...and refused from the chain once it landed", V.claim(13, "ethereum", ETH_ADDR, NADO_OK, sig(NADO_OK)).get("reason") == "already_claimed")
reason = lambda *a: V.claim(*a).get("reason")                     # noqa: E731
check("a signature for another payee is refused", reason(13, "ethereum", ETH_ADDR, NADO_NEW, sig(NADO_OK)) == "signature")
check("a signature for another campaign is refused", reason(13, "ethereum", ETH_ADDR, NADO_NEW, sig(NADO_NEW, c=99)) == "signature")
check("a malformed signature is refused before anything is read", reason(13, "ethereum", ETH_ADDR.lower().replace("5", "6"), NADO_NEW, "0x00") == "signature")
other = (7).to_bytes(32, "big")
addr7 = "0x" + keccak256(PrivateKey(other).public_key.format(compressed=False)[1:])[-20:].hex()
check("...and checked after the signature: a valid wallet with an unregistered identity",
      reason(13, "ethereum", addr7, NADO_NEW, eth_sign(other, FS.claim_message(13, NADO_NEW))) == "not_registered")
def claim7():
    return V.claim(13, "ethereum", addr7, NADO_NEW, eth_sign(other, FS.claim_message(13, NADO_NEW))).get("reason")


ACC[NADO_NEW] = {"registered": 1, "devbind": {"mode": "lease", "handle": None}}        # what the node sends for no device
check("a registered identity with NO device is refused", claim7() == "not_registered")
n_sent = len(sent)
ACC[NADO_NEW] = {"registered": 1, "devbind": {"handle": "android:one"}}                # the first claimer's device, moved
check("a device that claimed for one address is refused for its next address", claim7() == "already_claimed" and len(sent) == n_sent)
dev_file = os.path.join(os.environ["HOME"], "devices.json")
V1 = Verifier({"address": VER}, "http://node", "http://exec", get, post_json, lambda p: None, validate_address, devices=dev_file)
V1._remember(13, *next(iter(V.devices["13"].items())))
V2 = Verifier({"address": VER}, "http://node", "http://exec", get, post_json, lambda p: "tx", validate_address, devices=dev_file)
check("...also after the service restarts", V2.claim(13, "ethereum", addr7, NADO_NEW, eth_sign(other, FS.claim_message(13, NADO_NEW))).get("reason") == "already_claimed")
ACC[NADO_NEW] = {"registered": 1, "devbind": {"handle": "android:two"}}
NET["eth"] = 1
r_in = V.claim(13, "ethereum", addr7, NADO_NEW, eth_sign(other, FS.claim_message(13, NADO_NEW)))
check("an inactive wallet (fewer transactions than the campaign asks) is refused, with how many", r_in.get("reason") == "not_active" and r_in.get("have") == 1 and r_in.get("need") == 3, r_in)
NET["down"] = True
check("a network that does not answer is said so (never granted blind)", reason(13, "ethereum", addr7, NADO_NEW, eth_sign(other, FS.claim_message(13, NADO_NEW))) == "network_unavailable")
NET.pop("down")
check("a network the campaign does not accept is refused", reason(13, "bitcoin", P2PKH, NADO_NEW, btc_sign(K1, FS.claim_message(13, NADO_NEW), 31)) == "network_not_in_campaign")
check("a campaign that names another verifier is refused", Verifier({"address": W("O")}, "n", "e", get, post_json, lambda p: "t", validate_address)
      .claim(13, "ethereum", addr7, NADO_NEW, eth_sign(other, FS.claim_message(13, NADO_NEW))).get("reason") == "not_this_verifier")
check("an unknown or ended campaign is refused", reason(11, "ethereum", addr7, NADO_NEW, "x") == "no_campaign")
answers["exec"] = False
check("an exec node that does not answer is said so", reason(13, "ethereum", addr7, NADO_NEW, "x") == "unavailable")

# ---- 6 ---------------------------------------------------------------------------------------------------------------
srv = open(os.path.join(ROOT, "scripts", "posts_server.py")).read()
check("the posts server routes POST /posts/airdrop_claim to the verifier, rate-limited",
      'web.post("/posts/airdrop_claim", airdrop_claim)' in srv and '"/posts/airdrop_claim": 10' in srv and "judge.airdrop.claim" in srv)
print("ALL PASS" if not _r.fails else f"{_r.fails} FAILURES")
raise SystemExit(1 if _r.fails else 0)
