"""Who owns a wallet on another network — the cross-network airdrop's proof (#224, operator: "airdrop nado to other
networks", recipients = "anyone with an active wallet"). A person proves an Ethereum, Solana or Bitcoin address by signing
one message with that wallet (MetaMask / Phantom / any Bitcoin wallet's "Sign message"); this checks the signature and
NOTHING ELSE — no network read, no state. Pure, so the verifier (scripts/posts_server.py) and the tests share it.

  ethereum  EIP-191 personal_sign: keccak256("\\x19Ethereum Signed Message:\\n" + len + msg), secp256k1 recovery, the
            address = the last 20 bytes of keccak256(pubkey). Any EVM chain's wallet signs the same way.
  solana    Ed25519 over the raw message bytes; the address is the base58 public key.
  bitcoin   BIP-137 signmessage: double-SHA256 of "\\x18Bitcoin Signed Message:\\n" + varint + msg, secp256k1 recovery;
            the header byte says the address kind — P2PKH (1…), P2SH-P2WPKH (3…) or P2WPKH (bc1q…).

The message names the campaign and the NADO address to pay (claim_message), so a signature cannot be replayed for
another campaign or redirected to another payee. Private keys never come near this: the wallet signs on the user's own
device and only the signature travels (CLAUDE.md rule 8).
"""
import base64
import hashlib

from ops.keccak import keccak256

NETWORKS = ("ethereum", "solana", "bitcoin")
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


def verify(network, address, message, signature):
    """True when `signature` over `message` was made by the wallet at `address` on `network`."""
    if not all(isinstance(x, str) and x for x in (address, message, signature)):
        return False
    return {"ethereum": eth_verify, "solana": sol_verify, "bitcoin": btc_verify}.get(network, lambda *a: False)(
        address.strip(), message, signature.strip())


def normalize(network, address):
    """The one spelling of a foreign address (an EVM address is case-insensitive) — the key a claim is counted under."""
    a = (address or "").strip()
    return a.lower() if network == "ethereum" else a


def wallet_key(network, address):
    """The 256-bit word an open campaign counts a foreign wallet under (its once-per-wallet cell): BLAKE2s of
    "network:address" in its one spelling. Never 0."""
    d = hashlib.blake2s(f"{network}:{normalize(network, address)}".encode("utf-8"), digest_size=32).digest()
    return int.from_bytes(d, "big") or 1
