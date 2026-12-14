package com.nadochain.lease;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;

/** The phone renews its identity by itself (#228; the operator's decision of 2026-12-14). The wallet's half is a renewer's
 *  Allow, as for the desktop app (apps/nado-renew): the account installs this app's renew-only key, and a register signed
 *  by that key alone renews — for a phone's binding, carrying a fresh statement from the SAME device (renew_scope).
 *  The key is this app's own, made here and kept in its private storage (no backup); it can renew and nothing else. */
final class Auto {
    static final int ALLOW = 1, PENDING = 2, AUTO = 3;
    static final long RETRY_MS = 15 * 60 * 1000L;

    static final class View {
        long secs = Lease.UNKNOWN, eff, next = -1;
        int kind;
        boolean renewed;
    }

    /** This app's renew key: the stored one in its own scheme, else a new one (Sig.NEW, the scheme new wallets use). */
    static synchronized Sig key(Context c) {
        SharedPreferences p = Chain.prefs(c);
        String s = p.getString("renew_key", null);
        if (s != null) try { return Sig.parse(s); } catch (RuntimeException e) { /* unreadable: make a new one below */ }
        Sig k = Sig.create();
        p.edit().putString("renew_key", k.stored()).commit();
        return k;
    }

    /** {device, bindingKey} for a register of `addr` landing at `mb`, or null when the anchor is out of reach or this phone
     *  cannot attest. Blocking. */
    static Object[] statement(String addr, String chainId, long mb) {
        String anchor = Chain.blockHash(mb - Renew.ANCHOR_OFFSET);
        if (anchor == null) return null;
        try { return Device.statement(Phone.clientData(Phone.challenge(chainId, addr, anchor, mb))); }
        catch (Exception e) { android.util.Log.w("nado", "no statement", e); return null; }
    }
    static boolean perm(JSONObject acc) {
        JSONObject db = acc.optJSONObject("devbind");
        return db != null && "perm".equals(db.optString("mode"));
    }

    /** One look at the chain, and a renewal when it is due and this app may sign it. Blocking. */
    static synchronized View tick(Context c) {       // one renewal at a time: the job and the screen both call it
        View v = new View();
        String a = Chain.address(c);
        if (a == null) { v.secs = Lease.NO_ADDRESS; return v; }
        JSONObject st = Chain.get("/status"), acc = Chain.get("/get_account?address=" + a), ms = Chain.get("/mining_status?address=" + a);
        if (st == null || acc == null || ms == null) return v;
        long tip = st.optLong("latest_block_height", -1);
        String cid = st.optString("chain_id", "");
        v.secs = Lease.secondsLeft(acc, ms);
        Sig k = key(c);
        if (!Renew.allowed(Renew.effectiveCfg(acc, tip), k)) {
            JSONObject p = acc.optJSONObject("auth_pending");    // allowed, but the change is still pending: say when
            if (p != null && Renew.allowed(p.optJSONObject("cfg"), k)) { v.kind = PENDING; v.eff = p.optLong("eff"); }
            else v.kind = ALLOW;
            return v;
        }
        v.kind = AUTO;
        long reg = acc.optLong("reg_epoch", -1), bt = ms.optLong("block_time", 0) > 0 ? ms.optLong("block_time") : 6;
        JSONObject db = acc.optJSONObject("devbind");
        long lease = db != null && db.optLong("lease_epochs", 0) > 0 ? db.optLong("lease_epochs") : 360;
        if (reg >= 0 && ms.has("epoch")) v.next = Math.max(0, (reg + lease * 8 / 10 - ms.optLong("epoch")) * 60 * bt);

        SharedPreferences pr = Chain.prefs(c);
        long target = pr.getLong("pending_target", -1), atReg = pr.getLong("pending_reg", -1);
        if (target >= 0) {                                       // landed, or missed its block (then tries again)
            if (reg > atReg) { v.renewed = true; pr.edit().remove("pending_target").apply(); }
            else if (tip > target) pr.edit().remove("pending_target").apply();
            else return v;
        }
        if (!Renew.due(acc, ms) || System.currentTimeMillis() < pr.getLong("retry_at", 0) || tip < 0) return v;
        long mb = tip + Renew.MARGIN;
        JSONObject device = null;
        if (!perm(acc)) {                                        // a phone's binding renews with the phone's own statement
            Object[] s = statement(a, cid, mb);
            if (s == null) { pr.edit().putLong("retry_at", System.currentTimeMillis() + RETRY_MS).apply(); return v; }
            // the attestation certificate rotated (about every two weeks), or the identity is bound elsewhere: the node
            // would refuse the renew key for this device, so the owner allows it once more instead (Allow re-binds it)
            if (!acc.optString("devkey").equals(s[1])) { v.kind = ALLOW; return v; }
            device = (JSONObject) s[0];
        }
        JSONObject r;
        try { r = Chain.post("/submit_transaction", Renew.renewal(a, cid, mb, k, device)); }
        catch (org.json.JSONException e) { r = null; }
        if (r != null && r.optBoolean("result", false))
            pr.edit().putLong("pending_target", mb).putLong("pending_reg", reg).remove("retry_at").apply();
        else {
            android.util.Log.w("nado", "renewal refused: " + r);
            pr.edit().putLong("retry_at", System.currentTimeMillis() + RETRY_MS).apply();
        }
        return v;
    }

    /** The wallet link that allows this app — and, unless the identity is bound for life or already to this phone's
     *  attestation certificate, binds it to this phone in the same tap (Renew.offerUrl). null when this phone cannot vouch
     *  for itself. Made on the tap: the statement in it lands HANDOFF_MARGIN blocks out. Blocking. */
    static String offer(Context c) {
        String a = Chain.address(c);
        JSONObject st = Chain.get("/status"), acc = a == null ? null : Chain.get("/get_account?address=" + a);
        if (st == null || acc == null) return null;
        String cid = st.optString("chain_id", "");
        Sig k = key(c);
        try {
            if (perm(acc)) return Renew.offerUrl(a, cid, k, 0, null);
            long mb = st.optLong("latest_block_height") + Renew.HANDOFF_MARGIN;
            Object[] s = statement(a, cid, mb);
            if (s == null || s[1] == null) return null;
            return Renew.offerUrl(a, cid, k, mb, s[1].equals(acc.optString("devkey")) ? null : (JSONObject) s[0]);
        } catch (org.json.JSONException e) { return null; }
    }
    private Auto() {}
}
