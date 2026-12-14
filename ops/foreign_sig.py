"""Who owns a wallet on another network — the cross-network airdrop's proof (#224, operator: "airdrop nado to other
networks", recipients = "anyone with an active wallet"; then "all you mentioned" + "plus StarkNet"). A person proves an
address on one of NETWORKS by signing one message with that wallet; this checks the signature. Pure except where a network
CANNOT be checked offline — a TON or Starknet wallet is a contract, so its key (TON) or its verdict on a signature
(Starknet) is read from the chain through a `lookup` the caller injects (ops/airdrop_verifier.py); with no lookup they
refuse. The verifier (scripts/posts_server.py) and the tests share it.

  ethereum  EIP-191 personal_sign: keccak256("\\x19Ethereum Signed Message:\\n" + len + msg), secp256k1 recovery, the
  bnb/base  address = the last 20 bytes of keccak256(pubkey). Every EVM chain's wallet signs the same way, and ONE key is
  arbitrum  one wallet on all of them: wallet_key counts them as "ethereum" so the same key cannot claim once per chain.
  solana    Ed25519 over the raw message bytes; the address is the base58 public key.
  bitcoin   BIP-137 signmessage: double-SHA256 of "\\x18Bitcoin Signed Message:\\n" + varint + msg, secp256k1 recovery;
            the header byte says the address kind — P2PKH (1…), P2SH-P2WPKH (3…) or P2WPKH (bc1q…).
  ton       TonConnect ton_proof (Tonkeeper, MyTonWallet…): Ed25519 over sha256(0xffff ‖ "ton-connect" ‖ sha256(
            "ton-proof-item-v2/" ‖ address ‖ domain ‖ timestamp ‖ payload)) with payload = the claim message; the key is
            the wallet contract's own (get_public_key, via lookup["ton_pubkey"]), never the one the client names alone.
  cosmos    Keplr / Leap signArbitrary (ADR-036): secp256k1 over sha256 of the amino sign doc of one MsgSignData; the
            address = bech32("cosmos", ripemd160(sha256(pubkey))). Cosmos Hub.
  starknet  SNIP-12 revision 1 typed data (Argent, Braavos): the Poseidon message hash of a "Claim" naming the campaign and
            the payee, which the account contract itself judges (is_valid_signature, via lookup["stark_valid"]).

The message names the campaign and the NADO address to pay (claim_message), so a signature cannot be replayed for
another campaign or redirected to another payee. Private keys never come near this: the wallet signs on the user's own
device and only the signature travels (CLAUDE.md rule 8).
"""
import base64
import hashlib

from ops.keccak import keccak256

NETWORKS = ("ethereum", "bnb", "base", "arbitrum", "solana", "bitcoin", "ton", "cosmos", "starknet")
EVM = ("ethereum", "bnb", "base", "arbitrum")      # one key, one address, one wallet on every one of them
_B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def claim_message(campaign, nado_address):
    """The exact text a wallet signs to claim: one campaign, one NADO payee."""
    return f"NADO airdrop claim\ncampaign: {int(campaign)}\npay to: {nado_address}"


def b58decode(s):
    n = 0
    for ch in s:
        i = _B58.find(ch)
        if i < 0:
            raise ValueError("not base58")
        n = n * 58 + i
    raw = n.to_bytes((n.bit_length() + 7) // 8, "big") if n else b""
    return b"\x00" * (len(s) - len(s.lstrip("1"))) + raw


def b58encode(b):
    n = int.from_bytes(b, "big")
    out = ""
    while n:
        n, r = divmod(n, 58)
        out = _B58[r] + out
    return "1" * (len(b) - len(b.lstrip(b"\x00"))) + out


def _b58check(payload):
    return b58encode(payload + hashlib.sha256(hashlib.sha256(payload).digest()).digest()[:4])


# ---- bech32 (BIP-173), segwit v0 only ----------------------------------------------------------------------------
_BECH = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"


def _polymod(values):
    gen = [0x3B6A57B2, 0x26508E6D, 0x1EA119FA, 0x3D4233DD, 0x2A1462B3]
    chk = 1
    for v in values:
        b = chk >> 25
        chk = (chk & 0x1FFFFFF) << 5 ^ v
        for i in range(5):
            chk ^= gen[i] if ((b >> i) & 1) else 0
    return chk


def _convertbits(data, frm, to):
    acc, bits, out, maxv = 0, 0, [], (1 << to) - 1
    for v in data:
        acc = (acc << frm) | v
        bits += frm
        while bits >= to:
            bits -= to
            out.append((acc >> bits) & maxv)
    if bits:
        out.append((acc << (to - bits)) & maxv)
    return out


def segwit_v0(hrp, prog):
    data = [0] + _convertbits(prog, 8, 5)
    hv = [ord(x) >> 5 for x in hrp] + [0] + [ord(x) & 31 for x in hrp]
    pm = _polymod(hv + data + [0] * 6) ^ 1
    return hrp + "1" + "".join(_BECH[d] for d in data + [(pm >> 5 * (5 - i)) & 31 for i in range(6)])


def _hash160(b):
    return hashlib.new("ripemd160", hashlib.sha256(b).digest()).digest()


# ---- the three checks ------------------------------------------------------------------------------------------------
def _recover(msg_hash, sig64, recid, compressed=True):
    from coincurve import PublicKey
    return PublicKey.from_signature_and_message(sig64 + bytes([recid]), msg_hash, hasher=None).format(compressed=compressed)


def eth_verify(address, message, signature):
    try:
        sig = bytes.fromhex(signature[2:] if signature.startswith("0x") else signature)
        if len(sig) != 65:
            return False
        v = sig[64]
        recid = v - 27 if v >= 27 else v
        if recid not in (0, 1):
            return False
        m = message.encode("utf-8")
        h = keccak256(b"\x19Ethereum Signed Message:\n" + str(len(m)).encode() + m)
        pub = _recover(h, sig[:64], recid, compressed=False)
        return "0x" + keccak256(pub[1:])[-20:].hex() == address.lower()
    except Exception:
        return False


def sol_verify(address, message, signature):
    try:
        from reimburse import ed25519_verify
        pub = b58decode(address)
        sig = b58decode(signature) if not all(c in "0123456789abcdef" for c in signature.lower()) else bytes.fromhex(signature)
        if len(pub) != 32 or len(sig) != 64:
            return False
        return bool(ed25519_verify(pub, message.encode("utf-8"), sig))
    except Exception:
        return False


def _varint(n):
    return bytes([n]) if n < 0xFD else b"\xfd" + n.to_bytes(2, "little") if n <= 0xFFFF else b"\xfe" + n.to_bytes(4, "little")


def btc_verify(address, message, signature):
    try:
        sig = base64.b64decode(signature, validate=True)
        if len(sig) != 65:
            return False
        hdr = sig[0]
        if not 27 <= hdr <= 42:
            return False
        m = message.encode("utf-8")
        h = hashlib.sha256(hashlib.sha256(b"\x18Bitcoin Signed Message:\n" + _varint(len(m)) + m).digest()).digest()
        recid = (hdr - 27) % 4
        compressed = hdr >= 31
        pub = _recover(h, sig[1:], recid, compressed=compressed)
        h160 = _hash160(pub)
        cands = {_b58check(b"\x00" + h160)}                                 # P2PKH (also what Electrum signs as)
        if compressed:
            cands.add(_b58check(b"\x05" + _hash160(b"\x00\x14" + h160)))    # P2SH-P2WPKH
            cands.add(segwit_v0("bc", h160))                                # P2WPKH
        return address in cands
    except Exception:
        return False


def verify(network, address, message, signature, lookup=None):
    """True when `signature` over `message` was made by the wallet at `address` on `network`. `lookup` carries the chain
    reads a contract wallet needs (TON: "ton_pubkey"(address) -> 32 bytes | None; Starknet: "stark_valid"(address, hash,
    [felts]) -> bool | None); without it those two refuse."""
    if not all(isinstance(x, str) and x for x in (address, message, signature)):
        return False
    lookup = lookup or {}
    if network in EVM:
        return eth_verify(address.strip(), message, signature.strip())
    if network == "ton":
        return ton_verify(address, message, signature, lookup.get("ton_pubkey"))
    if network == "starknet":
        return stark_verify(address, message, signature, lookup.get("stark_valid"))
    return {"solana": sol_verify, "bitcoin": btc_verify, "cosmos": cosmos_verify}.get(network, lambda *a: False)(
        address.strip(), message, signature.strip())


def normalize(network, address):
    """The one spelling of a foreign address — the key a claim is counted under: an EVM address is case-insensitive, a
    TON address has a raw and several user-friendly spellings, a Starknet address is a felt with optional zero padding."""
    a = (address or "").strip()
    if network in EVM:
        return a.lower()
    if network == "ton":
        p = ton_parse(a)
        return f"{p[0]}:{p[1].hex()}" if p else a
    if network == "starknet":
        try:
            return "0x%064x" % int(a, 16)
        except ValueError:
            return a
    return a


def wallet_key(network, address):
    """The 256-bit word an open campaign counts a foreign wallet under (its once-per-wallet cell): BLAKE2s of
    "network:address" in its one spelling. Never 0. Every EVM chain counts as "ethereum": the same key is the same
    wallet on BNB, Base and Arbitrum, and would otherwise claim once per chain."""
    net = "ethereum" if network in EVM else network
    d = hashlib.blake2s(f"{net}:{normalize(network, address)}".encode("utf-8"), digest_size=32).digest()
    return int.from_bytes(d, "big") or 1


# ---- TON: TonConnect ton_proof -------------------------------------------------------------------------------------
TON_DOMAINS = ("airdrop.nadochain.com", "get.nadochain.com", "nadochain.com")   # the claim page's hosts (airdrop. is the one
#   links carry; get./static/airdrop.html still serves it): a proof made for another site is refused


def _crc16(data):
    crc = 0
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) if crc & 0x8000 else crc << 1
            crc &= 0xFFFF
    return crc


def ton_parse(address):
    """(workchain, 32-byte hash) of a TON address in raw ("0:ab…") or user-friendly (EQ…/UQ…, base64 or base64url) form,
    or None."""
    a = (address or "").strip()
    try:
        if ":" in a:
            wc, h = a.split(":", 1)
            raw = bytes.fromhex(h)
            return (int(wc), raw) if len(raw) == 32 and int(wc) in (0, -1) else None
        b = base64.urlsafe_b64decode(a.replace("+", "-").replace("/", "_") + "=" * (-len(a) % 4))
        if len(b) != 36 or _crc16(b[:34]) != int.from_bytes(b[34:], "big"):
            return None
        wc = b[1] - 256 if b[1] >= 128 else b[1]
        return (wc, b[2:34]) if wc in (0, -1) else None
    except (ValueError, TypeError):
        return None


def ton_proof_hash(wc, addr_hash, domain, timestamp, payload):
    """What a TON wallet signs for ton_proof (TonConnect spec/connect.md "Byte layout" and "Signature")."""
    d = domain.encode("utf-8")
    msg = (b"ton-proof-item-v2/" + int(wc).to_bytes(4, "big", signed=True) + addr_hash + len(d).to_bytes(4, "little") + d
           + int(timestamp).to_bytes(8, "little") + payload.encode("utf-8"))
    return hashlib.sha256(b"\xff\xff" + b"ton-connect" + hashlib.sha256(msg).digest()).digest()


def ton_verify(address, message, signature, ton_pubkey):
    """`signature`: the JSON the claim page sends — {"proof": TonConnect's ton_proof reply}. The payload must be the claim
    message itself, the domain the claim page's, and the key the one the wallet contract holds on chain."""
    import json
    try:
        from reimburse import ed25519_verify
        p = ton_parse(address)
        pr = json.loads(signature)["proof"]
        dom = pr["domain"]["value"]
        if not p or ton_pubkey is None or pr.get("payload") != message or dom not in TON_DOMAINS:
            return False
        sig = base64.b64decode(pr["signature"], validate=True)
        pub = ton_pubkey(f"{p[0]}:{p[1].hex()}")
        if not pub or len(pub) != 32 or len(sig) != 64:
            return False
        return bool(ed25519_verify(pub, ton_proof_hash(p[0], p[1], dom, int(pr["timestamp"]), message), sig))
    except Exception:
        return False


# ---- Cosmos: ADR-036 signArbitrary ----------------------------------------------------------------------------------
def bech32_encode(hrp, data8):
    data = _convertbits(data8, 8, 5)
    hv = [ord(x) >> 5 for x in hrp] + [0] + [ord(x) & 31 for x in hrp]
    pm = _polymod(hv + data + [0] * 6) ^ 1
    return hrp + "1" + "".join(_BECH[d] for d in data + [(pm >> 5 * (5 - i)) & 31 for i in range(6)])


def adr36_doc(signer, message):
    """The amino sign doc Keplr/Leap sign for signArbitrary (ADR-036): sorted keys, no spaces."""
    import json
    doc = {"account_number": "0", "chain_id": "", "fee": {"amount": [], "gas": "0"}, "memo": "",
           "msgs": [{"type": "sign/MsgSignData", "value": {"data": base64.b64encode(message.encode("utf-8")).decode(),
                                                            "signer": signer}}], "sequence": "0"}
    return json.dumps(doc, sort_keys=True, separators=(",", ":")).encode("utf-8")


def cosmos_verify(address, message, signature):
    """`signature`: {"pub_key": {"value": base64 33-byte key}, "signature": base64 r‖s} as signArbitrary returns it."""
    import json
    try:
        from coincurve import PublicKey
        from coincurve.ecdsa import cdata_to_der, deserialize_compact
        j = json.loads(signature)
        pub = base64.b64decode(j["pub_key"]["value"], validate=True)
        sig = base64.b64decode(j["signature"], validate=True)
        if len(pub) != 33 or len(sig) != 64 or not address.startswith("cosmos1"):
            return False
        if bech32_encode("cosmos", _hash160(pub)) != address:
            return False
        return PublicKey(pub).verify(cdata_to_der(deserialize_compact(sig)), hashlib.sha256(adr36_doc(address, message)).digest(),
                                     hasher=None)
    except Exception:
        return False


# ---- Starknet: SNIP-12 revision 1 typed data, Poseidon ----------------------------------------------------------------
STARK_P = 2 ** 251 + 17 * 2 ** 192 + 1
_POSEIDON_ARK = None


def _ark():
    """Starknet Poseidon's round keys: sha256("Hades" + i) mod p, 3 per round, 8 full + 83 partial rounds (cairo-lang
    starkware/cairo/common/poseidon_utils.py)."""
    global _POSEIDON_ARK
    if _POSEIDON_ARK is None:
        k = [int(hashlib.sha256(f"Hades{i}".encode()).hexdigest(), 16) % STARK_P for i in range(3 * 91)]
        _POSEIDON_ARK = [k[3 * r:3 * r + 3] for r in range(91)]
    return _POSEIDON_ARK


def poseidon_perm(a, b, c):
    p, v = STARK_P, [a % STARK_P, b % STARK_P, c % STARK_P]
    for r, ark in enumerate(_ark()):
        v = [(x + k) % p for x, k in zip(v, ark)]
        if r < 4 or r >= 87:
            v = [pow(x, 3, p) for x in v]
        else:
            v[2] = pow(v[2], 3, p)
        v = [(3 * v[0] + v[1] + v[2]) % p, (v[0] - v[1] + v[2]) % p, (v[0] + v[1] - 2 * v[2]) % p]
    return v


def poseidon_many(values):
    vals = list(values) + [1]
    vals += [0] * (len(vals) % 2)
    s = [0, 0, 0]
    for i in range(0, len(vals), 2):
        s = poseidon_perm(s[0] + vals[i], s[1] + vals[i + 1], s[2])
    return s[0]


def starknet_keccak(data):
    return int.from_bytes(keccak256(data), "big") & (2 ** 250 - 1)


def _shortstring(v):
    """starknet.js getHex: a number (decimal or 0x) is that number, anything else is its ASCII bytes as one felt."""
    s = str(v)
    if s.isdigit():
        return int(s)
    if s.lower().startswith("0x"):
        return int(s, 16)
    b = s.encode("ascii")
    if len(b) > 31:
        raise ValueError("shortstring over 31 bytes")
    return int.from_bytes(b, "big")


def _bytearray_hash(s):
    """SNIP-12 rev 1 "string": Poseidon over Cairo's ByteArray serialisation — the count of full 31-byte words, the words,
    the pending word and its length."""
    b = s.encode("utf-8")
    full = [int.from_bytes(b[i:i + 31], "big") for i in range(0, len(b) - len(b) % 31, 31)]
    rest = b[len(full) * 31:]
    return poseidon_many([len(full), *full, int.from_bytes(rest, "big") if rest else 0, len(rest)])


def _encode_type(types, primary):
    deps, todo = [], [primary]
    while todo:
        t = todo.pop()
        for f in types[t]:
            ft = f["type"].rstrip("*")
            if ft in types and ft != primary and ft not in deps:
                deps.append(ft)
                todo.append(ft)
    enc = lambda t: f'"{t}"(' + ",".join(f'"{f["name"]}":"{f["type"]}"' for f in types[t]) + ")"
    return enc(primary) + "".join(enc(t) for t in sorted(deps))


def _enc_value(types, typ, v):
    if typ in types:
        return _struct_hash(types, typ, v)
    if typ == "bool":
        return 1 if v in (True, "true", 1) else 0
    if typ == "string":
        return _bytearray_hash(str(v))
    if typ == "selector":
        return starknet_keccak(str(v).encode()) if not str(v).startswith("0x") else int(v, 16)
    if typ in ("felt", "shortstring", "u128", "i128", "ContractAddress", "ClassHash", "timestamp"):
        if isinstance(v, int):
            return v % STARK_P
        if typ == "i128" and str(v).lstrip("-").isdigit():
            return int(v) % STARK_P
        return _shortstring(v) % STARK_P
    raise ValueError("unsupported SNIP-12 type " + typ)


def _struct_hash(types, typ, data):
    return poseidon_many([starknet_keccak(_encode_type(types, typ).encode())] + [_enc_value(types, f["type"], data[f["name"]]) for f in types[typ]])


def snip12_hash(typed, account):
    """getMessageHash of a revision-1 SNIP-12 typed-data object for `account` (pinned against starknet.js's vectors)."""
    types = typed["types"]
    return poseidon_many([_shortstring("StarkNet Message"), _struct_hash(types, "StarknetDomain", typed["domain"]),
                          int(account, 16), _struct_hash(types, typed["primaryType"], typed["message"])])


def stark_claim_typed(campaign, nado_address):
    """The typed data a Starknet wallet signs to claim — the same campaign and payee as claim_message, shown as fields.
    static/airdrop.html builds the identical object."""
    return {"types": {"StarknetDomain": [{"name": "name", "type": "shortstring"}, {"name": "version", "type": "shortstring"},
                                         {"name": "chainId", "type": "shortstring"}, {"name": "revision", "type": "shortstring"}],
                      "Claim": [{"name": "campaign", "type": "u128"}, {"name": "pay to", "type": "string"}]},
            "primaryType": "Claim",
            "domain": {"name": "NADO airdrop", "version": "1", "chainId": "SN_MAIN", "revision": "1"},
            "message": {"campaign": str(int(campaign)), "pay to": nado_address}}


def _claim_parts(message):
    lines = message.split("\n")
    if len(lines) != 3 or lines[0] != "NADO airdrop claim" or not lines[1].startswith("campaign: ") or not lines[2].startswith("pay to: "):
        raise ValueError("not a claim message")
    return int(lines[1][10:]), lines[2][8:]


def stark_verify(address, message, signature, stark_valid):
    """`signature`: the JSON list of felts the wallet returned. The account contract judges it (SNIP-6
    is_valid_signature) — there is no one Starknet signature scheme to check offline."""
    import json
    try:
        if stark_valid is None:
            return False
        sig = json.loads(signature)
        if not isinstance(sig, list) or not 1 <= len(sig) <= 32:
            return False
        # a wallet hands felts back as hex ("0x…") or as decimal strings (starknet.js num.toBigInt both): read each as
        # what it is — a decimal felt read as hex is a different felt, and the account would answer "invalid"
        sig = ["0x%x" % (int(x, 16) if isinstance(x, str) and x.lower().startswith("0x") else int(x)) for x in sig]
        acct = normalize("starknet", address)
        c, nado = _claim_parts(message)
        return bool(stark_valid(acct, snip12_hash(stark_claim_typed(c, nado), acct), sig))
    except Exception:
        return False
