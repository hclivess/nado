package com.nadochain.lease;

import java.security.SecureRandom;
import java.util.Base64;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The phone's automatic renewal: apps/nado-renew's rules (the desktop renewer), with the phone's own statement in the
 *  register. Pure — no Android types — so test/RenewTool.java drives it on the build host.
 *
 *  THE ONE-TIME HAND-OFF. A renewal signed by the renew-only key may renew only the device the identity is ALREADY bound
 *  to (transaction_ops.renew_scope: the statement's binding key must equal the account's `devkey`). This app's Keystore
 *  chain may name a different device attestation certificate than the browser's did, so when it does not match, the
 *  wallet — the only thing that signs as the account — submits ONE register carrying this app's statement, which binds
 *  the identity to it; from then on this app renews alone. The same link also allows the renew key, so it is one tap. */
public final class Renew {
    /** Blocks ahead of the tip the app's own renewal lands at (the desktop renewer's MARGIN; the node allows 90). */
    public static final int MARGIN = 30;
    /** Blocks ahead for a statement the WALLET will submit, so the owner has minutes to open the link (~11 at 6.8 s).
     *  The bound is the anchor: it is the block ANCHOR_OFFSET (150) below the landing block and must already exist when
     *  the phone signs, and at 100 it sits 50 blocks deep — past finality_depth (45), so a reorg cannot void the link. */
    public static final int HANDOFF_MARGIN = 100;
    /** The anchor block is POSW_ANCHOR_OFFSET below the landing block. */
    public static final int ANCHOR_OFFSET = 150;
    /** The wallet the hand-off opens (Chain.WALLET is this one: the pure classes here run on the build host, Chain cannot). */
    public static final String WALLET = "https://get.nadochain.com/";
    static final String APK = WALLET + "static/nado-lease.apk";   // this app's own download (Auto.old)
    static final SecureRandom RNG = new SecureRandom();

    /** How an auth config names this key (ops/auth_ops.key_pair): bare pubkey for ML-DSA-44, [alg, pubkey] otherwise. */
    public static Object cfgKey(Sig k) { return k.alg.equals("mldsa44") ? k.publicKey() : new JSONArray().put(k.alg).put(k.publicKey()); }

    /** A matured pending config, else the installed one (ops/auth_ops.effective_config). */
    public static JSONObject effectiveCfg(JSONObject acc, long tip) {
        JSONObject p = acc.optJSONObject("auth_pending");
        if (p != null && p.has("eff") && p.optLong("eff") <= tip && p.optJSONObject("cfg") != null) return p.optJSONObject("cfg");
        return acc.optJSONObject("auth");
    }
    static void policyKeys(JSONArray p, java.util.List<Long> out) {
        if (p == null) return;
        String op = p.optString(0, "");
        if (op.equals("ID")) out.add(p.optLong(1, -1));
        else if (op.equals("THRESHOLD")) { JSONArray s = p.optJSONArray(2); if (s != null) for (int i = 0; i < s.length(); i++) policyKeys(s.optJSONArray(i), out); }
    }
    /** Has the account installed THIS key in its renew policy? Keys compare structurally (CLAUDE.md rule 12). */
    public static boolean allowed(JSONObject cfg, Sig k) {
        if (cfg == null) return false;
        JSONArray ks = cfg.optJSONArray("keys");
        if (ks == null) return false;
        String mine = new String(Tx.canonical(cfgKey(k)), java.nio.charset.StandardCharsets.US_ASCII);
        java.util.List<Long> ids = new java.util.ArrayList<>();
        policyKeys(cfg.optJSONArray("renew"), ids);
        for (int i = 0; i < ks.length(); i++)
            if (new String(Tx.canonical(ks.opt(i)), java.nio.charset.StandardCharsets.US_ASCII).equals(mine) && ids.contains((long) i)) return true;
        return false;
    }
    /** Past 80 % of the lease (the wallet's own trigger, maybeRenewLease), or already lapsed. */
    public static boolean due(JSONObject acc, JSONObject ms) {
        long reg = acc.optLong("reg_epoch", -1);
        if (reg < 0 || !ms.has("epoch")) return false;
        JSONObject db = acc.optJSONObject("devbind");
        long lease = db != null && db.optLong("lease_epochs", 0) > 0 ? db.optLong("lease_epochs") : 360;
        return !ms.optBoolean("registered_present", false) || (ms.optLong("epoch") - reg) >= lease * 8 / 10;
    }

    /** The renewal: a `register` for the account carrying this phone's statement, signed by the renew key as its one
     *  signature entry (transaction_ops.sign_entries' shape; no top-level public_key). Lands exactly at maxBlock. */
    public static JSONObject renewal(String addr, String chainId, long maxBlock, Sig k, JSONObject device) throws JSONException {
        JSONObject t = new JSONObject();
        t.put("sender", addr).put("recipient", "register").put("amount", 0).put("timestamp", System.currentTimeMillis() / 1000)
         .put("data", "").put("nonce", (RNG.nextLong() >>> 1) % 1_000_000_000L).put("max_block", maxBlock)
         .put("chain_id", chainId).put("fee", 0);
        if (device != null) t.put("device", device);
        String txid = Tx.createTxid(t);
        JSONObject e = new JSONObject().put("public_key", k.publicKey()).put("signature", Tx.hex(k.sign(Tx.unhex(txid))));
        if (!k.alg.equals("mldsa44")) e.put("alg", k.alg);
        return t.put("txid", txid).put("signature", new JSONArray().put(e));
    }
    /** Proof of possession (ops/auth_ops.renew_pop_message = blake2b(["auth-renew-pop-v1", CHAIN_ID, account])). */
    public static String pop(String addr, String chainId, Sig k) {
        return Tx.hex(k.sign(Tx.blake2b(Tx.canonical(new JSONArray().put("auth-renew-pop-v1").put(chainId).put(addr)), 32)));
    }
    /** THE PAIRING CODE (2026-12-17 review of the attestation apps): anyone can make a `#renew` link for any address, so the
     *  wallet's Allow card shows this code for the key in the link and this app shows it for its own; the owner allows when
     *  they match. blake2b(["renew-pair-v1", key hex]) as XXXX-XXXX-XXXX-XXXX — apps/nado-renew pair_code, byte for byte. */
    public static String pairCode(String publicKeyHex) {
        // 64 bits as XXXX-XXXX-XXXX-XXXX: 32 could be ground to a match (interface.js renewPairCode says why). Never shorten.
        String h = Tx.hex(Tx.blake2b(Tx.canonical(new JSONArray().put("renew-pair-v1").put(publicKeyHex)), 32)).substring(0, 16)
                .toUpperCase(java.util.Locale.ROOT);
        return h.substring(0, 4) + "-" + h.substring(4, 8) + "-" + h.substring(8, 12) + "-" + h.substring(12);
    }
    /** The wallet link: `#renew=<account>[.<scheme>].<key>.<proof>` (apps/nado-renew offer_url), plus, when this phone is not
     *  yet the bound device, `&phone=<landing block>.<att>.<cdj>` (base64url) — the statement the wallet submits to bind it. */
    public static String offerUrl(String addr, String chainId, Sig k, long phoneBlock, JSONObject device) throws JSONException {
        String p = pop(addr, chainId, k);
        String u = WALLET + "#renew=" + addr + "." + (k.alg.equals("mldsa44") ? "" : k.alg + ".") + k.publicKey() + "." + p;
        if (device == null) return u;
        Base64.Decoder d = Base64.getDecoder(); Base64.Encoder e = Base64.getUrlEncoder().withoutPadding();
        return u + "&phone=" + phoneBlock + "." + e.encodeToString(d.decode(device.getString("att"))) + "."
                + e.encodeToString(d.decode(device.getString("cdj")));
    }
    private Renew() {}
}
