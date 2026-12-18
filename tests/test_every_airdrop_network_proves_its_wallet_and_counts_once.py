"""Every airdrop network proves its wallet, and one wallet counts once (ops/foreign_sig.py, ops/airdrop_verifier.py,
static/airdrop.html, the wallet's create form) — #224, the operator: airdrops "for everyone, to every network", then "all
you mentioned" + "plus StarkNet". In a throwaway HOME, with every network read stubbed:
  1. Starknet: the SNIP-12 revision-1 message hash is starknet.js's, byte for byte — its "Order" example and its
     every-base-type example (felt, bool, string, selector, u128, i128, ContractAddress, ClassHash, timestamp,
     shortstring); the claim is judged by the account contract with exactly that hash, and felts given as decimal or
     hex are the same felts; with no chain read it refuses;
  2. TON: a ton_proof whose payload is the claim message verifies against the key the wallet contract holds; another
     payload, another site's domain, another key, a forged signature or no chain read are refused; raw and user-friendly
     spellings are one address;
  3. Cosmos: bech32 is BIP-173's; a Keplr signArbitrary (ADR-036) signature verifies; another message, another address,
     a key that is not the address's are refused;
  4. BNB Chain, Base, Arbitrum: the same personal_sign as Ethereum verifies, one key is ONE wallet on all four chains
     (one wallet_key), and activity is read on the chain the claim names;
  5. the verifier's chain reads: TON's get_public_key and Starknet's is_valid_signature as the endpoints answer them,
     every network's activity read;
  6. one network list everywhere: the contract index, the claim page (an icon, a name and a sign path for each), the
     wallet's create form; the TonConnect manifest names a host the proof is accepted from.
Run: python3 tests/test_every_airdrop_network_proves_its_wallet_and_counts_once.py
"""
import _harness
HOME = _harness.isolate("nado-test-airdrop-nets-")
import base64, hashlib, json, os, re

from coincurve import PrivateKey
from coincurve.ecdsa import der_to_cdata, serialize_compact
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from ops.keccak import keccak256
from ops import foreign_sig as FS
from ops import airdrop_verifier as AV
from execnode import airdrop_index as AI

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_r = _harness.Report(); check = _r.check
NADO = "1" * 42 + "f7883bc4"                    # a real address (validate_address), never the retired ndo form
MSG = FS.claim_message(7, NADO)

# ---- 1 Starknet --------------------------------------------------------------------------------------------------------
DOMAIN_T = [{"name": "name", "type": "shortstring"}, {"name": "version", "type": "shortstring"},
            {"name": "chainId", "type": "shortstring"}, {"name": "revision", "type": "shortstring"}]
order = {"types": {"StarknetDomain": DOMAIN_T, "Order": [{"name": "Sell Amount", "type": "u128"}, {"name": "Buy Amount", "type": "u128"}]},
         "primaryType": "Order", "domain": {"name": "Dex", "version": "v1", "chainId": "SN_MAIN", "revision": "1"},
         "message": {"Sell Amount": 1000, "Buy Amount": 1}}
check("Starknet: starknet.js's rev-1 'Order' example hashes to its published value",
      FS.snip12_hash(order, "0x1234") == 0x7ef50046b232de9702ed5fbb3c51ea366a82cc9c654e1243df06f5d1a506570)
# starknet.js __mocks__/typedData/example_baseTypes.json (revision 1)
base = {"types": {"StarknetDomain": DOMAIN_T, "Example": [
            {"name": "n0", "type": "felt"}, {"name": "n1", "type": "bool"}, {"name": "n2", "type": "string"},
            {"name": "n3", "type": "selector"}, {"name": "n4", "type": "u128"}, {"name": "n5", "type": "i128"},
            {"name": "n6", "type": "ContractAddress"}, {"name": "n7", "type": "ClassHash"}, {"name": "n8", "type": "timestamp"},
            {"name": "n9", "type": "shortstring"}]},
        "primaryType": "Example", "domain": {"name": "StarkNet Mail", "version": "1", "chainId": "1", "revision": "1"},
        "message": {"n0": "0x3e8", "n1": True, "n2": "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
                    "n3": "transfer", "n4": 10, "n5": -10, "n6": "0x3e8", "n7": "0x3e8",
                    "n8": 1000, "n9": "transfer"}}
check("...and its every-base-type example (a 3-word string, a selector, a negative i128) to its published value",
      FS.snip12_hash(base, "0xCD2a3d9F938E13CD947Ec05AbC7FE734Df8DD826") == 0xdb7829db8909c0c5496f5952bcfc4fc894341ce01842537fc4f448743480b6)
check("is_valid_signature's selector is starknet_keccak's", AV.STARK_IS_VALID == 0x28420862938116cb3bbdbedee07451ccc54d4e9412dbef71142ad1980a30941)
SN = "0x" + "0" * 10 + "5" * 54
want = FS.snip12_hash(FS.stark_claim_typed(7, NADO), FS.normalize("starknet", SN))
seen = []
stark_ok = lambda acct, h, sig: (seen.append((acct, h, sig)), h == want and sig == ["0x1f", "0xabc"])[1]   # noqa: E731
check("a Starknet claim is put to the account as the hash of THIS campaign and payee",
      FS.verify("starknet", SN, MSG, json.dumps(["0x1f", "0xabc"]), {"stark_valid": stark_ok}) and seen[-1][0] == SN.lower())
check("...decimal and hex felts are the same felts", FS.verify("starknet", SN, MSG, json.dumps(["31", "2748"]), {"stark_valid": stark_ok}))
check("...another payee's claim is another hash, which the account refuses",
      not FS.verify("starknet", SN, FS.claim_message(7, "a" * 42 + "c9bcae5c"), json.dumps(["0x1f", "0xabc"]), {"stark_valid": stark_ok}))
check("...with no chain read it refuses", not FS.verify("starknet", SN, MSG, json.dumps(["0x1f", "0xabc"])))
check("an unpadded and a padded Starknet address are one wallet", FS.wallet_key("starknet", "0x" + "5" * 53) == FS.wallet_key("starknet", "0x" + "0" * 11 + "5" * 53))

# ---- 2 TON ---------------------------------------------------------------------------------------------------------------
tk = Ed25519PrivateKey.from_private_bytes(bytes(range(32)))
tpub = tk.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
H = hashlib.sha256(b"ton wallet").digest()
RAW = "0:" + H.hex()
body = bytes([0x11, 0]) + H
FRIENDLY = base64.urlsafe_b64encode(body + FS._crc16(body).to_bytes(2, "big")).decode()
check("TON: the user-friendly spelling parses to the raw address, and both are one wallet",
      FS.normalize("ton", FRIENDLY) == RAW and FS.wallet_key("ton", FRIENDLY) == FS.wallet_key("ton", RAW))
check("...a friendly address with a broken checksum is not an address", FS.ton_parse(FRIENDLY[:-2] + ("AA" if FRIENDLY[-2:] != "AA" else "AB")) is None)


def ton_proof(payload, domain="get.nadochain.com", key=tk, ts=1765700000):
    sig = key.sign(FS.ton_proof_hash(0, H, domain, ts, payload))
    return json.dumps({"proof": {"timestamp": ts, "domain": {"lengthBytes": len(domain), "value": domain},
                                 "signature": base64.b64encode(sig).decode(), "payload": payload}})


ton_key = {"ton_pubkey": lambda raw: tpub if raw == RAW else None}
check("a ton_proof of the claim message verifies against the wallet contract's key", FS.verify("ton", FRIENDLY, MSG, ton_proof(MSG), ton_key))
check("...a proof of another payload is refused", not FS.verify("ton", FRIENDLY, MSG, ton_proof(FS.claim_message(8, NADO)), ton_key))
check("...a proof made for another site is refused", not FS.verify("ton", FRIENDLY, MSG, ton_proof(MSG, "evil.example"), ton_key))
check("...a key the wallet contract does not hold is refused",
      not FS.verify("ton", FRIENDLY, MSG, ton_proof(MSG, key=Ed25519PrivateKey.from_private_bytes(b"\x09" * 32)), ton_key))
bad = json.loads(ton_proof(MSG)); bad["proof"]["timestamp"] += 1
check("...a changed timestamp breaks the signature", not FS.verify("ton", FRIENDLY, MSG, json.dumps(bad), ton_key))
check("...and with no chain read it refuses", not FS.verify("ton", FRIENDLY, MSG, ton_proof(MSG)))

# ---- 3 Cosmos ------------------------------------------------------------------------------------------------------------
check("Cosmos: bech32 is BIP-173's (its valid 'a12uel5l')", FS.bech32_encode("a", b"") == "a12uel5l")
ck = PrivateKey(b"\x05" * 32); cpub = ck.public_key.format(True)
CADDR = FS.bech32_encode("cosmos", FS._hash160(cpub))


def keplr(key, addr, msg):
    der = key.sign(hashlib.sha256(FS.adr36_doc(addr, msg)).digest(), hasher=None)
    return json.dumps({"pub_key": {"type": "tendermint/PubKeySecp256k1", "value": base64.b64encode(key.public_key.format(True)).decode()},
                       "signature": base64.b64encode(serialize_compact(der_to_cdata(der))).decode()})


check("the ADR-036 sign doc is Keplr's: sorted keys, no spaces, the message base64 under MsgSignData",
      FS.adr36_doc("cosmos1x", "hi") == b'{"account_number":"0","chain_id":"","fee":{"amount":[],"gas":"0"},"memo":"","msgs":[{"type":"sign/MsgSignData","value":{"data":"aGk=","signer":"cosmos1x"}}],"sequence":"0"}')
check("a signArbitrary signature of the claim verifies", FS.verify("cosmos", CADDR, MSG, keplr(ck, CADDR, MSG)))
check("...another message does not", not FS.verify("cosmos", CADDR, FS.claim_message(8, NADO), keplr(ck, CADDR, MSG)))
other = PrivateKey(b"\x06" * 32)
OADDR = FS.bech32_encode("cosmos", FS._hash160(other.public_key.format(True)))
check("...nor a key that is not the address's (signed as itself, claimed for another address)",
      not FS.verify("cosmos", CADDR, MSG, keplr(other, CADDR, MSG)) and not FS.verify("cosmos", OADDR, MSG, keplr(ck, CADDR, MSG)))

# ---- 4 EVM chains --------------------------------------------------------------------------------------------------------
EK = PrivateKey(b"\x03" * 32)
EADDR = "0x" + keccak256(EK.public_key.format(compressed=False)[1:])[-20:].hex()
m = MSG.encode()
s = EK.sign_recoverable(keccak256(b"\x19Ethereum Signed Message:\n" + str(len(m)).encode() + m), hasher=None)
ESIG = "0x" + (s[:64] + bytes([27 + s[64]])).hex()
check("BNB Chain, Base and Arbitrum take the same personal_sign as Ethereum", all(FS.verify(n, EADDR.upper().replace("0X", "0x"), MSG, ESIG) for n in FS.EVM))
check("...and one key is ONE wallet on all four: one wallet_key, so it cannot claim once per chain",
      len({FS.wallet_key(n, EADDR) for n in FS.EVM}) == 1 and FS.wallet_key("bnb", EADDR) != FS.wallet_key("solana", EADDR))
calls = []


def post_json(url, body):
    calls.append((url, body))
    meth = body.get("method")
    if meth == "eth_getTransactionCount":
        return {"result": "0x9"}
    if meth == "starknet_getNonce":
        return {"result": "0x4"}
    if meth == "starknet_call":
        return {"result": ["0x56414c4944"]}
    if body.get("method") == "get_public_key":
        return {"result": {"exit_code": 0, "stack": [["num", "0x" + tpub.hex()]]}}
    raise OSError("unexpected " + url)


def get(url):
    if "getWalletInformation" in url:
        return 200, json.dumps({"ok": True, "result": {"wallet": True, "seqno": 12}})
    if "/cosmos/auth/v1beta1/accounts/" in url:
        return 200, json.dumps({"account": {"@type": "/cosmos.auth.v1beta1.BaseAccount", "sequence": "31"}})
    return 404, ""


for n in ("bnb", "base", "arbitrum"):
    calls.clear()
    AV.activity(n, EADDR, 5, get, post_json)
    check(f"{n}'s activity is read on {n}'s own RPC", calls and calls[0][0] == AV.RPC[n] and AV.RPC[n] != AV.RPC["ethereum"])

# ---- 5 the verifier's chain reads ----------------------------------------------------------------------------------------
L = AV.lookups(get, post_json)
check("TON: get_public_key's stack number is the wallet's 32-byte key", L["ton_pubkey"](RAW) == tpub)
calls.clear()
ok = L["stark_valid"](SN, 123, ["0x1", "0x2"])
c = calls[-1][1]["params"][0]
check("Starknet: is_valid_signature is called with [hash, len, *sig] and 'VALID' is valid",
      ok and c["entry_point_selector"] == hex(AV.STARK_IS_VALID) and c["calldata"] == ["0x7b", "0x2", "0x1", "0x2"])
check("...and an answer of 0 is not", not AV.lookups(get, lambda u, b: {"result": ["0x0"]})["stark_valid"](SN, 1, ["0x1"]))
check("activity: TON seqno, Cosmos sequence, Starknet nonce",
      AV.activity("ton", RAW, 5, get, post_json) == 12 and AV.activity("cosmos", CADDR, 5, get, post_json) == 31
      and AV.activity("starknet", SN, 5, get, post_json) == 4)
check("...a Cosmos address the chain has never seen has made 0 transactions", AV.activity("cosmos", CADDR, 5, lambda u: (404, ""), post_json) == 0)

# ---- 6 one list everywhere ------------------------------------------------------------------------------------------------
check("the contract index takes exactly the networks the verifier can check", AI.NETWORKS is FS.NETWORKS)
check("every network asked for is there", set(FS.NETWORKS) >= {"ethereum", "bnb", "base", "arbitrum", "solana", "bitcoin", "ton", "cosmos", "starknet"})
page = open(os.path.join(ROOT, "static", "airdrop.html"), encoding="utf-8").read()
names = page[page.index("const NAME = {"):].split("};", 1)[0]
check("the claim page has an icon, a name and a sign path for every network",
      all((f"ICON.{n} =" in page or f"  {n}: '<svg" in page) and f"{n}:" in names for n in FS.NETWORKS)
      and all(f'net === "{n}"' in page for n in ("ton", "cosmos", "starknet")) and "EVM.includes(net)" in page)
check("...its Starknet typed data is foreign_sig's, field for field",
      all(x in page for x in ('name: "NADO airdrop"', 'chainId: "SN_MAIN"', 'revision: "1"', 'name: "pay to", type: "string"', 'name: "campaign", type: "u128"')))
form = open(os.path.join(ROOT, "static", "interface.html"), encoding="utf-8").read()
form = form[form.index('id="adNets"'):].split("</div>", 1)[0]
check("the wallet's create form offers every network", set(re.findall(r'value="(\w+)"', form)) == set(FS.NETWORKS))
man = json.load(open(os.path.join(ROOT, "static", "tonconnect-manifest.json")))
check("the TonConnect manifest names a host a ton_proof is accepted from, and an icon that exists",
      man["url"].split("//", 1)[1].rstrip("/") in FS.TON_DOMAINS
      and os.path.exists(os.path.join(ROOT, "static", man["iconUrl"].rsplit("/static/", 1)[1])))
js = open(os.path.join(ROOT, "static", "interface.js"), encoding="utf-8").read()
link = re.search(r'const AD_CLAIM_PAGE = "([^"]+)"', js).group(1)
host = link.split("//", 1)[1].split("/", 1)[0]
check("the link the wallet shares is the claim page's own host, with no /static/ path, and a ton_proof made there is accepted",
      link == "https://airdrop.nadochain.com/" and host in FS.TON_DOMAINS
      and man["url"] == "https://" + host and f'href="{link}"' in page)
# operator 2026-12-14: "why do the buttons there look different and the style from elsewhere" — the page was a
# hand-rolled stylesheet. It now carries the dApp chrome every other app has (lend., dex.): the shared kit, the All-apps
# pill, the wallet in the Connect-wallet slot, lend's card titles and gradient primary button.
lend = open(os.path.join(ROOT, "static", "lend.html"), encoding="utf-8").read()
same_rule = lambda sel: (re.search(re.escape(sel) + r"\{[^}]*\}", page) or [None])[0] == (re.search(re.escape(sel) + r"\{[^}]*\}", lend) or [0])[0]
check("the claim page wears the shared dApp look: the kit, the All-apps pill, the wallet in the header, lend's cards and buttons",
      'src="/static/airdrop-chrome.js"' in page and "polishPage();" in open(os.path.join(ROOT, "static", "airdrop-chrome.js")).read() and 'class="hub" href="https://nadochain.com/apps"' in page
      and 'class="hdrw" href="https://get.nadochain.com/"' in page.split("</header>")[0]
      and all(same_rule(r) for r in (".card h2", ".card", "button.primary")))
print("ALL PASS" if not _r.fails else f"{_r.fails} FAILURES")
raise SystemExit(1 if _r.fails else 0)
