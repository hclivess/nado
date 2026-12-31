"""THE CROSS-NETWORK AIRDROP VERIFIER — what the chain cannot check, checked before the airdrop contract pays (#224:
"airdrop nado to other networks", recipients = "anyone with an active wallet"; execnode/games/airdrop.py OPEN CAMPAIGNS).

Run by the posts server (scripts/posts_server.py POST /posts/airdrop_claim) under the key the campaign named as its
verifier. A claim is granted ONLY when every one of these holds, and each refusal says which:
  1. an open campaign, still claimable, that names THIS verifier and accepts the claimant's network;
  2. a signature from the claimant's wallet over claim_message(campaign, nado_address) (ops/foreign_sig.py) — proof of
     the wallet, bound to this campaign and this payee, so it cannot be replayed elsewhere or redirected;
  3. neither that wallet nor that NADO identity was paid by this campaign (the contract's own once-only cells, read
     back through the exec index) — and none is in flight from here (`pending`, the minutes until finality);
  4. the NADO address is a REGISTERED identity with an attested device, and that DEVICE (devbind.handle, the key consensus
     binds on) has claimed for no other address in this campaign: what keeps "anyone with an active wallet" from being
     farmed with bought or freshly made wallets. A device may move to a new address, so counting addresses is not enough;
  5. the wallet is ACTIVE on its own network: at least the campaign's min_tx transactions (an EVM chain: sent transactions,
     the account nonce ON THAT CHAIN; Solana: signatures; Bitcoin: confirmed transactions; TON: the wallet's seqno;
     Cosmos Hub: the account sequence; Starknet: the account nonce), read from a public endpoint.
Then it signs grant(c, nado_address, wallet_key). The contract still enforces everything it can on its own (verifier only,
once per wallet, once per identity, the per-claim amount, the deadline, what is left), so a broken verifier can at worst
spend one campaign's budget in per-claim slices.

Every network read is injected (`get`, `post_json`), so tests run with no network. NOT consensus.
"""
import hashlib
import json
import os
import threading
import time
import urllib.parse

from ops import foreign_sig as FS

RPC = {"ethereum": "https://ethereum-rpc.publicnode.com", "bnb": "https://bsc-rpc.publicnode.com",
       "base": "https://base-rpc.publicnode.com", "arbitrum": "https://arbitrum-one-rpc.publicnode.com",
       "solana": "https://api.mainnet-beta.solana.com", "bitcoin": "https://mempool.space/api/address/",
       "ton": "https://toncenter.com/api/v2/", "cosmos": "https://cosmos-rest.publicnode.com/cosmos/auth/v1beta1/accounts/",
       "starknet": "https://starknet-rpc.publicnode.com"}
PENDING_S = 1800                      # a granted claim is in flight until finality; refuse a repeat meanwhile


STARK_IS_VALID = FS.starknet_keccak(b"is_valid_signature")
_STARK_VALID = (0x56414C4944, 1)                       # SNIP-6 'VALID'; older Argent accounts answer 1


def lookups(get, post_json):
    """The chain reads foreign_sig needs for a contract wallet: a TON wallet's own key, a Starknet account's verdict."""
    def ton_pubkey(raw_address):
        try:
            j = post_json(RPC["ton"] + "runGetMethod", {"address": raw_address, "method": "get_public_key", "stack": []})
            r = j["result"]
            if r.get("exit_code") != 0:
                return None
            return int(r["stack"][0][1], 16).to_bytes(32, "big")
        except Exception:
            return None

    def stark_valid(account, msg_hash, sig):
        try:
            j = post_json(RPC["starknet"], {"jsonrpc": "2.0", "id": 1, "method": "starknet_call", "params": [
                {"contract_address": account, "entry_point_selector": hex(STARK_IS_VALID),
                 "calldata": [hex(msg_hash), hex(len(sig)), *sig]}, "latest"]})
            return bool(j.get("result")) and int(j["result"][0], 16) in _STARK_VALID
        except Exception:
            return None
    return {"ton_pubkey": ton_pubkey, "stark_valid": stark_valid}


def activity(network, address, need, get, post_json):
    """How many transactions the wallet has on its own network (capped at `need`), or None when the network did not answer."""
    try:
        if network in FS.EVM:                                  # activity is counted on the chain the claim names
            j = post_json(RPC[network], {"jsonrpc": "2.0", "id": 1, "method": "eth_getTransactionCount", "params": [address, "latest"]})
            return int(j["result"], 16)
        if network == "ton":
            st, body = get(RPC["ton"] + "getWalletInformation?address=" + urllib.parse.quote(address))
            if st != 200:
                return None
            r = json.loads(body)["result"]
            return int(r.get("seqno") or 0) if r.get("wallet") else 0
        if network == "cosmos":
            st, body = get(RPC["cosmos"] + urllib.parse.quote(address))
            if st == 404:
                return 0                                       # never used: the chain has no account for it yet
            if st != 200:
                return None
            a = json.loads(body)["account"]
            return int((a.get("base_account") or a).get("sequence") or 0)
        if network == "starknet":
            j = post_json(RPC["starknet"], {"jsonrpc": "2.0", "id": 1, "method": "starknet_getNonce", "params": ["latest", address]})
            if "error" in j:
                return 0                                       # an undeployed account has no nonce
            return int(j["result"], 16)
        if network == "solana":
            j = post_json(RPC["solana"], {"jsonrpc": "2.0", "id": 1, "method": "getSignaturesForAddress",
                                          "params": [address, {"limit": max(1, min(int(need), 1000))}]})
            return len(j["result"])
        if network == "bitcoin":
            st, body = get(RPC["bitcoin"] + urllib.parse.quote(address))
            if st != 200:
                return None
            return int(json.loads(body)["chain_stats"]["tx_count"])
    except Exception:
        return None
    return None


class Verifier:
    def __init__(self, key, node, exec_url, get, post_json, submit, validate_address, now=time.time, devices=None):
        self.key, self.node, self.exec = key, node.rstrip("/"), exec_url.rstrip("/")
        self.get, self.post_json, self.submit, self.valid, self.now = get, post_json, submit, validate_address, now
        self.pending = {}                 # (campaign, "w"|"i", key) -> time granted here
        self.lock = threading.Lock()      # claims run in worker threads: the last look and the grant are one step
        self.devices_file = devices       # {campaign: {device digest: the address it claimed for}}, kept across restarts
        self.devices = {}
        if devices and os.path.exists(devices):
            with open(devices) as f:      # an unreadable file stops the service: forgetting who claimed would pay twice
                self.devices = json.load(f)

    def _remember(self, c, device, nado):
        self.devices.setdefault(str(c), {})[device] = nado
        if self.devices_file:
            tmp = self.devices_file + ".tmp"
            with open(tmp, "w") as f:
                json.dump(self.devices, f)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, self.devices_file)

    def _json(self, url):
        st, body = self.get(url)
        if st != 200:
            return None
        try:
            return json.loads(body)
        except ValueError:
            return None

    def claim(self, campaign, network, address, nado, signature):
        """-> {"result": True, "txid", "amount", "asset"} or {"result": False, "reason": <code>, …}."""
        from execnode.runtimes import zkvm_addr_digest
        t = self.now()
        for k in [k for k, v in self.pending.items() if t - v > PENDING_S]:
            del self.pending[k]
        try:
            c = int(campaign)
        except (TypeError, ValueError):
            return {"result": False, "reason": "campaign"}
        nado = (nado or "").strip().lower()
        if network not in FS.NETWORKS:
            return {"result": False, "reason": "network"}
        if not self.valid(nado):
            return {"result": False, "reason": "nado_address"}
        if not isinstance(address, str) or not address.strip():
            return {"result": False, "reason": "wallet"}
        idx = self._json(self.exec + "/exec/airdrops?open=1")
        if idx is None:
            return {"result": False, "reason": "unavailable"}
        k = next((x for x in idx.get("open") or [] if int(x.get("campaign", -1)) == c), None)
        if not k:
            return {"result": False, "reason": "no_campaign"}                  # unknown, ended or empty
        if str(k.get("verifier")) != str(zkvm_addr_digest(self.key["address"])):
            return {"result": False, "reason": "not_this_verifier"}
        rules = k.get("rules") or {}
        if network not in (rules.get("networks") or []):
            return {"result": False, "reason": "network_not_in_campaign"}
        # 2. the wallet's own signature, over this campaign and this payee
        if not FS.verify(network, address, FS.claim_message(c, nado), signature or "", lookups(self.get, self.post_json)):
            return {"result": False, "reason": "signature"}
        wk = FS.wallet_key(network, address)
        # 3. once per wallet and once per identity — on chain, and in flight from here
        if (c, "w", wk) in self.pending or (c, "i", nado) in self.pending:
            return {"result": False, "reason": "already_claimed"}
        used = self._json(self.exec + f"/exec/airdrops?used={c}&wallet_key={wk}&to={urllib.parse.quote(nado)}")
        if used is None or "used" not in used:
            return {"result": False, "reason": "unavailable"}
        if used["used"].get("wallet") or used["used"].get("identity"):
            return {"result": False, "reason": "already_claimed"}
        # 4. a registered NADO identity with an attested device
        acc = self._json(self.node + "/get_account?address=" + urllib.parse.quote(nado))
        if acc is None:
            return {"result": False, "reason": "unavailable"}
        # THE HANDLE, never the mere presence of `devbind`: the node sends that object for every address, device or not
        handle = (acc.get("devbind") or {}).get("handle")
        if acc.get("registered") != 1 or not isinstance(handle, str) or not handle:
            return {"result": False, "reason": "not_registered"}
        device = hashlib.blake2b(handle.encode(), digest_size=16).hexdigest()
        # 5. an active wallet on its own network
        need = int(rules.get("min_tx") or 1)
        n = activity(network, FS.normalize(network, address), need, self.get, self.post_json)
        if n is None:
            return {"result": False, "reason": "network_unavailable"}
        if n < need:
            return {"result": False, "reason": "not_active", "have": n, "need": need}
        with self.lock:
            if (c, "w", wk) in self.pending or (c, "i", nado) in self.pending or \
                    self.devices.get(str(c), {}).get(device, nado) != nado:
                return {"result": False, "reason": "already_claimed"}
            # written BEFORE the grant is sent: a crash in between costs a retry by the same address, never a second payout
            self._remember(c, device, nado)
            txid = self.submit({"op": "call", "contract": k["cid"], "method": "grant", "args": [c, nado, wk]})
            if not txid:
                return {"result": False, "reason": "unavailable"}
            self.pending[(c, "w", wk)] = self.pending[(c, "i", nado)] = t
        return {"result": True, "txid": txid, "amount": str(k.get("per")), "asset": str(k.get("asset") or "0")}
