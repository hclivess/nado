"""THE CROSS-NETWORK AIRDROP VERIFIER — what the chain cannot check, checked before the airdrop contract pays (#224:
"airdrop nado to other networks", recipients = "anyone with an active wallet"; execnode/games/airdrop.py OPEN CAMPAIGNS).

Run by the posts server (scripts/posts_server.py POST /posts/airdrop_claim) under the key the campaign named as its
verifier. A claim is granted ONLY when every one of these holds, and each refusal says which:
  1. an open campaign, still claimable, that names THIS verifier and accepts the claimant's network;
  2. a signature from the claimant's wallet over claim_message(campaign, nado_address) (ops/foreign_sig.py) — proof of
     the wallet, bound to this campaign and this payee, so it cannot be replayed elsewhere or redirected;
  3. neither that wallet nor that NADO identity was paid by this campaign (the contract's own once-only cells, read
     back through the exec index) — and none is in flight from here (`pending`, the minutes until finality);
  4. the NADO address is a REGISTERED identity with an attested device — one device, one claim per campaign: what keeps
     "anyone with an active wallet" from being farmed with bought or freshly made wallets;
  5. the wallet is ACTIVE on its own network: at least the campaign's min_tx transactions (Ethereum: sent transactions,
     the account nonce; Solana: signatures; Bitcoin: confirmed transactions), read from a public endpoint.
Then it signs grant(c, nado_address, wallet_key). The contract still enforces everything it can on its own (verifier only,
once per wallet, once per identity, the per-claim amount, the deadline, what is left), so a broken verifier can at worst
spend one campaign's budget in per-claim slices.

Every network read is injected (`get`, `post_json`), so tests run with no network. NOT consensus.
"""
import json
import time
import urllib.parse

from ops import foreign_sig as FS

RPC = {"ethereum": "https://ethereum-rpc.publicnode.com", "solana": "https://api.mainnet-beta.solana.com",
       "bitcoin": "https://mempool.space/api/address/"}
PENDING_S = 1800                      # a granted claim is in flight until finality; refuse a repeat meanwhile


def activity(network, address, need, get, post_json):
    """How many transactions the wallet has on its own network (capped at `need`), or None when the network did not answer."""
    try:
        if network == "ethereum":
            j = post_json(RPC["ethereum"], {"jsonrpc": "2.0", "id": 1, "method": "eth_getTransactionCount", "params": [address, "latest"]})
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
    def __init__(self, key, node, exec_url, get, post_json, submit, validate_address, now=time.time):
        self.key, self.node, self.exec = key, node.rstrip("/"), exec_url.rstrip("/")
        self.get, self.post_json, self.submit, self.valid, self.now = get, post_json, submit, validate_address, now
        self.pending = {}                 # (campaign, "w"|"i", key) -> time granted here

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
        if not FS.verify(network, address, FS.claim_message(c, nado), signature or ""):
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
        if acc.get("registered") != 1 or not acc.get("devbind"):
            return {"result": False, "reason": "not_registered"}
        # 5. an active wallet on its own network
        need = int(rules.get("min_tx") or 1)
        n = activity(network, FS.normalize(network, address) if network == "ethereum" else address.strip(), need, self.get, self.post_json)
        if n is None:
            return {"result": False, "reason": "network_unavailable"}
        if n < need:
            return {"result": False, "reason": "not_active", "have": n, "need": need}
        txid = self.submit({"op": "call", "contract": k["cid"], "method": "grant", "args": [c, nado, wk]})
        if not txid:
            return {"result": False, "reason": "unavailable"}
        self.pending[(c, "w", wk)] = self.pending[(c, "i", nado)] = t
        return {"result": True, "txid": txid, "amount": str(k.get("per")), "asset": str(k.get("asset") or "0")}
