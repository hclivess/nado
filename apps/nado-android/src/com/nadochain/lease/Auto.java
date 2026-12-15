package com.nadochain.lease;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;

/** The phone renews its identity by itself (#228; the operator's decision of 2026-12-14). The wallet's half is a renewer's
 *  Allow, as for the desktop app (apps/nado-renew): the account installs this app's renew-only key, and a register signed
 *  by that key alone renews — for a phone's binding, carrying a fresh statement from the SAME device (renew_scope).
 *  The key is this app's own, made here and kept in its private storage (no backup); it can renew and nothing else. */
public final class Auto {
    public static final int ALLOW = 1, PENDING = 2, AUTO = 3;
    /** What a forced renewal (the "Renew now" button or the notification's action) came to. */
    static final int SENT = 1, ALREADY = 2, IN_FLIGHT = 3, FAILED = 4, NOT_ALLOWED = 5;

    public static final class View {
        public long secs = Lease.UNKNOWN, eff, next = -1, earnsIn = 0, gapSecs = 0, retryAt = 0;
        long[] every = {-1, -1, -1};                       // seconds between renewals under each rhythm (Plan)
        public int kind, fails, manual;
        boolean renewed, inFlight;
        String err;
    }
    static int freq(Context c) { return Chain.prefs(c).getInt("freq", Plan.DEFAULT); }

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

    /** One look at the chain, and a renewal when it is due under the owner's frequency (Plan) — or now, when `force` (the
     *  owner asked). Blocking. */
    static synchronized View tick(Context c, boolean force) {   // one renewal at a time: the job, the screen and the action
        View v = new View();
        String a = Chain.address(c);
        if (a == null) { v.secs = Lease.NO_ADDRESS; return v; }
        JSONObject st = Chain.get("/status"), acc = Chain.get("/get_account?address=" + a), ms = Chain.get("/mining_status?address=" + a);
        if (st == null || acc == null || ms == null) { if (force) v.manual = FAILED; return v; }
        long tip = st.optLong("latest_block_height", -1);
        String cid = st.optString("chain_id", "");
        v.secs = Lease.secondsLeft(acc, ms);
        Sig k = key(c);
        if (!Renew.allowed(Renew.effectiveCfg(acc, tip), k)) {
            JSONObject p = acc.optJSONObject("auth_pending");    // allowed, but the change is still pending: say when
            if (p != null && Renew.allowed(p.optJSONObject("cfg"), k)) { v.kind = PENDING; v.eff = p.optLong("eff"); }
            else v.kind = ALLOW;
            if (force) v.manual = NOT_ALLOWED;
            return v;
        }
        v.kind = AUTO;
        int f = freq(c);
        long reg = acc.optLong("reg_epoch", -1);
        v.next = Plan.nextSecs(f, acc, ms);
        for (int i = 0; i < 3; i++) v.every[i] = Plan.everySecs(i, acc, ms);
        v.gapSecs = Plan.MIN_GAP * Plan.EPOCH_SLOTS * Plan.blockTime(ms);
        v.earnsIn = Plan.earnsInSecs(acc, ms);

        SharedPreferences pr = Chain.prefs(c);
        v.fails = pr.getInt("fails", 0);
        v.err = pr.getString("last_error", null);
        v.retryAt = pr.getLong("retry_at", 0);
        long target = pr.getLong("pending_target", -1), atReg = pr.getLong("pending_reg", -1);
        if (target >= 0) {                                       // landed, or missed its block (then tries again)
            if (reg > atReg) {
                v.renewed = true;
                pr.edit().remove("pending_target").putInt("fails", 0).remove("last_error").remove("retry_at").apply();
                v.fails = 0; v.err = null; v.retryAt = 0;
            } else if (tip > target) pr.edit().remove("pending_target").apply();
            else { v.inFlight = true; if (force) v.manual = IN_FLIGHT; return v; }
        }
        if (force && Plan.renewedThisEpoch(acc, ms)) { v.manual = ALREADY; return v; }   // the node takes one per epoch
        // RETRIES (#248): a refused or unreachable renewal tries again on a one-shot job after Plan.backoffMs — 2, 5, 15,
        // 30 min, then hourly — instead of waiting for the hourly tick; the owner's "Renew now" skips the wait
        boolean due = Plan.due(f, acc, ms);
        if (!force && (!due || System.currentTimeMillis() < v.retryAt)) return v;
        if (tip < 0) return v;
        long mb = tip + Renew.MARGIN;
        JSONObject device = null;
        if (!perm(acc)) {                                        // a phone's binding renews with the phone's own statement
            Object[] s = statement(a, cid, mb);
            if (s == null) return failed(c, v, force, due, c.getString(R.string.errAttest));
            // the attestation certificate rotated (about every two weeks), or the identity is bound elsewhere: the node
            // would refuse the renew key for this device, so the owner allows it once more instead (Allow re-binds it)
            if (!acc.optString("devkey").equals(s[1])) { v.kind = ALLOW; if (force) v.manual = NOT_ALLOWED; return v; }
            device = (JSONObject) s[0];
        }
        JSONObject r;
        try { r = Chain.post("/submit_transaction", Renew.renewal(a, cid, mb, k, device)); }
        catch (org.json.JSONException e) { r = null; }
        if (r != null && r.optBoolean("result", false)) {
            pr.edit().putLong("pending_target", mb).putLong("pending_reg", reg).apply();
            v.inFlight = true;
            if (force) v.manual = SENT;
            return v;
        }
        android.util.Log.w("nado", "renewal refused: " + r);
        return failed(c, v, force, due, r == null ? c.getString(R.string.offline) : r.optString("message", "?"));
    }
    static View tick(Context c) { return tick(c, false); }

    /** A failed try: count it, keep the node's reason for the screen, and try again after the backoff.
     *  ONLY A DUE RENEWAL IS RETRIED: an early "Renew now" that fails is answered with the node's reason and nothing
     *  more — the retry job is an ordinary tick, which would not renew before the rhythm does, so scheduling one (and
     *  showing "trying again at …") would promise a renewal that never comes. */
    static View failed(Context c, View v, boolean force, boolean due, String why) {
        if (!due) { v.err = why; v.manual = FAILED; return v; }
        SharedPreferences pr = Chain.prefs(c);
        int n = pr.getInt("fails", 0) + 1;
        long wait = Plan.backoffMs(n);
        pr.edit().putInt("fails", n).putString("last_error", why).putLong("retry_at", System.currentTimeMillis() + wait).apply();
        LeaseJob.retryIn(c, wait);
        v.fails = n; v.err = why; v.retryAt = System.currentTimeMillis() + wait;
        if (force) v.manual = FAILED;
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
