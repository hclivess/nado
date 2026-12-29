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
        public long secs = Lease.UNKNOWN, eff, next = -1, earnsIn = 0, gapSecs = 0, retryAt = 0, full = 0;   // full: a whole lease in seconds (Gauge)
        long[] every = {-1, -1, -1};                       // seconds between renewals under each rhythm (Plan)
        public int kind, fails, manual;
        boolean renewed;
        public boolean inFlight;
        /** never registered and bound to no device: this phone's Allow is the identity's JOIN (A PHONE SIGNS UP WITH THE
         *  NADO APP, protocol.py ANDROID_APP_SIGNUP_HEIGHT — from it the passkey service makes no identity) */
        public boolean fresh;
        String err;
    }
    static int freq(Context c) { return Chain.prefs(c).getInt("freq", Plan.DEFAULT); }

    /** This app's renew key: the stored one in its own scheme, else a new one (Sig.NEW, the scheme new wallets use).
     *  Kept sealed (Vault): a plain one from an earlier version is sealed on its first read and the plain copy removed.
     *  null while the keystore cannot answer — a busy keystore never costs the key (a new one would need a new Allow). */
    static synchronized Sig key(Context c) {
        SharedPreferences p = Chain.prefs(c);
        String sealed = p.getString("renew_key_sealed", null);
        if (sealed != null) {
            // ONLY A SEED THAT CAN NEVER BE READ AGAIN IS REPLACED (2026-12-17 third review): a keystore that throws a
            // runtime error while busy (ProviderException, just after unlock) once counted as gone, and a new key silently
            // took the place of the allowed one, so renewals stopped until the owner allowed again. INVARIANT: Gone, or an
            // opened seed that does not parse, is loss; ANY other failure of open() is "busy" and keeps the key.
            String open;
            try { open = Vault.open(sealed); }
            catch (Vault.Gone e) { open = null; /* never readable again: make a new one below */ }
            catch (Exception e) { android.util.Log.w("nado", "keystore busy: " + e); return null; }
            if (open != null) try { return Sig.parse(open); } catch (RuntimeException e) { /* unreadable: a new one below */ }
        }
        String s = p.getString("renew_key", null);
        Sig k = null;
        if (s != null) try { k = Sig.parse(s); } catch (RuntimeException e) { /* unreadable: make a new one below */ }
        if (k == null) k = unsealed;
        if (k == null) k = Sig.create();
        try {
            String w = Vault.seal(k.stored());
            // the plain copy goes only once the sealed one reads back: a keystore that seals but cannot open never costs it
            if (!k.stored().equals(Vault.open(w))) throw new IllegalStateException("the sealed key does not read back");
            p.edit().putString("renew_key_sealed", w).remove("renew_key").commit();
        } catch (Exception e) {
            // A KEY THAT COULD NOT BE SEALED IS NEVER WRITTEN IN THE CLEAR (audit 2026-12-18): this branch used to store
            // the seed as plain hex in prefs, readable from any backup or root shell. It is kept in memory instead and
            // sealed on a later read (the keystore is usually only busy). A plain copy an older version already wrote
            // is left where it is until the seal works, so an allowed key is never lost. INVARIANT: no code path
            // putString()s "renew_key"; only the sealed copy is written. A phone whose keystore never seals also cannot
            // attest, so it never reaches an Allow with a key that lives only in memory.
            android.util.Log.w("nado", "renew key not sealed yet: " + e);
            unsealed = k;
        }
        return k;
    }
    /** A key made while the keystore could not seal it: memory only, until a later read seals it. */
    private static Sig unsealed;

    /** {device, certificate binding key, phone id} for a register of `addr` landing at `mb`, or null when the anchor is out
     *  of reach, this phone cannot attest, or the app runs outside the main user. Blocking. */
    static Object[] statement(Context c, String addr, String chainId, long mb) {
        // ONE PHONE, ONE IDENTITY, IN EVERY PROFILE (protocol.py): a work profile or a second space is the same phone,
        // so it vouches for nothing. INVARIANT: no statement leaves the app outside the main user.
        if (!Device.mainUser(c)) return null;
        attestErr = null;
        String anchor = Chain.blockHash(mb - Renew.ANCHOR_OFFSET);
        if (anchor == null) return null;
        try {
            String dev = Device.dev(c);
            Object[] s = Device.statement(Phone.clientData(Phone.challenge(chainId, addr, anchor, mb), Device.user(), dev));
            return new Object[]{s[0], s[1], dev};
        }
        catch (Exception e) { attestErr = e + (e.getCause() != null ? " / " + e.getCause() : ""); android.util.Log.w("nado", "no statement", e); return null; }
    }
    /** Why the last statement() was not made, when it was this phone's Keystore that would not; for Report only. */
    private static String attestErr;
    /** THE VERDICT STAYS ON THE SCREEN (2026-12-26: a phone with a factory certificate was refused seven times in three
     *  minutes; the reason was a toast gone in seconds, and the screen went back to "Tap Join"). INVARIANT: a chain the node
     *  would refuse is remembered for this system build, and shown until a try succeeds or the system is updated. */
    private static final String REFUSED_BUILD = "refused_build";
    static boolean refusedHere(Context c) { return android.os.Build.FINGERPRINT.equals(Chain.prefs(c).getString(REFUSED_BUILD, "")); }
    /** Can this phone still be given a certificate of its own? One with a KeyMint chip (keystore version 100 on, the wallet's
     *  own line for "waiting") fetches it online and may only be waiting, so it keeps the button; an older one keeps the
     *  certificate it left the factory with. */
    static boolean mayGetCertificate(Context c) {
        return c.getPackageManager().hasSystemFeature("android.hardware.hardware_keystore", 100);
    }
    /** What a refused phone reads. INVARIANT (#263, a tester took the refusal for a broken app): one that can never join
     *  hears that the app works and what does join; one that may only be waiting is never told that it cannot. */
    static int why(Context c, boolean fresh) {
        return mayGetCertificate(c) ? R.string.waitCert : fresh ? R.string.noAttestJoin : R.string.noAttest;
    }
    /** Is the account's device this phone? Its certificate key, or the phone-id key the node binds from its height. */
    static boolean bound(JSONObject acc, Object[] s) { return Phone.isBound(acc.optString("devkey"), (String) s[1], (String) s[2]); }
    public static boolean fresh(JSONObject acc) { return acc.optLong("reg_epoch", -1) < 0 && acc.optString("devkey", "").isEmpty(); }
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
        JSONObject st = Chain.pick(c), acc = Chain.account(a), ms = Chain.get("/mining_status?address=" + a);
        if (st == null || acc == null || ms == null) { if (force) v.manual = FAILED; return v; }
        long tip = st.optLong("latest_block_height", -1);
        String cid = st.optString("chain_id", "");
        v.secs = Lease.secondsLeft(acc, ms);
        v.full = Lease.wholeSecs(acc, ms);
        v.fresh = fresh(acc);
        Sig k = key(c);
        if (k == null) { if (force) v.manual = FAILED; return v; }   // the keystore is busy: the next look reads it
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
                History.add(c, History.LANDED, 0, null, pr.getBoolean("pending_manual", false), 0, v.secs);
            } else if (tip > target) {
                // A RENEWAL THAT DID NOT LAND COUNTS AS A FAILED TRY (the 2026-12-17 review): forgotten with no backoff, a
                // node that said "taken" every time and reported a far-ahead tip had this app sign a fresh renewal on every
                // look, each valid at a block of the node's choosing. INVARIANT: signed again only after the backoff.
                int n = pr.getInt("fails", 0) + 1;
                long wait = Plan.backoffMs(n);
                pr.edit().remove("pending_target").putInt("fails", n).putLong("retry_at", System.currentTimeMillis() + wait).apply();
                v.fails = n; v.retryAt = System.currentTimeMillis() + wait;
                History.add(c, History.MISSED, n, null, pr.getBoolean("pending_manual", false), v.retryAt, 0);
            }
            else { v.inFlight = true; if (force) v.manual = IN_FLIGHT; return v; }
        }
        if (force && Plan.renewedThisEpoch(acc, ms)) { v.manual = ALREADY; return v; }   // the node takes one per epoch
        // RETRIES (#248): a refused or unreachable renewal tries again on a one-shot job after Plan.backoffMs — 2, 5, 15,
        // 30 min, then hourly — instead of waiting for the hourly tick; the owner's "Renew now" skips the wait
        boolean due = Plan.due(f, acc, ms);
        if (!force && (!due || System.currentTimeMillis() < v.retryAt)) return v;
        if (tip < 0) return v;
        // one plain relay's word for the tip is not signed against: counted, and tried again after the backoff (tipAgreed)
        if (!Relays.tipAgreed(tip)) return failed(c, v, force, due, c.getString(R.string.offline));
        long mb = tip + Renew.MARGIN;
        JSONObject device = null;
        if (!perm(acc)) {                                        // a phone's binding renews with the phone's own statement
            Object[] s = statement(c, a, cid, mb);
            if (s == null) return failed(c, v, force, due, c.getString(Device.mainUser(c) ? R.string.errAttest : R.string.mainProfile));
            // the attestation certificate rotated (about every two weeks), or the identity is bound elsewhere: the node
            // would refuse the renew key for this device, so the owner allows it once more instead (Allow re-binds it)
            if (!bound(acc, s)) { v.kind = ALLOW; if (force) v.manual = NOT_ALLOWED; return v; }
            device = (JSONObject) s[0];
        }
        JSONObject r;
        try { r = Chain.post("/submit_transaction", Renew.renewal(a, cid, mb, k, device)); }
        catch (org.json.JSONException e) { r = null; }
        if (r != null && r.optBoolean("result", false)) {
            pr.edit().putLong("pending_target", mb).putLong("pending_reg", reg).putBoolean("pending_manual", force).apply();
            History.add(c, History.SENT, 0, null, force, 0, 0);
            v.inFlight = true;
            if (force) v.manual = SENT;
            return v;
        }
        android.util.Log.w("nado", "renewal refused: " + r);
        return failed(c, v, force, due, r == null ? c.getString(R.string.offline) : r.optString("message", "?"));
    }
    static View tick(Context c) { return tick(c, false); }
    /** A node's reason as the owner sees it: one line, at most 160 characters — a relay writes this text and it is shown
     *  under the NADO name (the desktop renewer's reason_of is the twin). */
    /** A direction mark (LRM, RLM, ALM, the embeddings/overrides and the isolates): an RLO in a relay's reason reverses
     *  the rest of the line, so the words shown are not the words sent (2026-12-17 third review; lib.rs bidi too). */
    static boolean bidi(char c) {
        return c == '\u200e' || c == '\u200f' || c == '\u061c' || c >= '\u202a' && c <= '\u202e' || c >= '\u2066' && c <= '\u2069';
    }
    public static String reason(String m) {
        if (m == null) return null;
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < m.length() && b.length() < 160; i++) if (!Character.isISOControl(m.charAt(i)) && !bidi(m.charAt(i))) b.append(m.charAt(i));
        return b.toString();
    }

    /** THE CHAIN ASKS FOR A NEWER APP (#268, 2026-12-26: an owner on an old app tapped Allow three times and read a generic
     *  line): the node's own words for it (ops/device_attest.android_app_device), the same the wallet matches as APP_OLD_RE.
     *  INVARIANT: such a refusal is answered with the download, never with "Renew now" alone — trying again cannot help. */
    public static boolean old(String err) { return err != null && err.contains("NADO app is older than the chain"); }
    /** A failed try's reason in the owner's language where the app knows it; the node's own words otherwise. */
    static String say(Context c, String err) {
        return old(err) ? c.getString(R.string.errOld) : moved(err) ? c.getString(R.string.errMoved) : err;
    }
    /** THE FIRST SIGNING KEY ONLY RENEWS (protocol.ANDROID_STORE_KEY_HEIGHT, 2026-12-29): this phone's registration ran out, and
     *  only the build with the store's key signs one up again. Android installs that build beside nothing but its own key,
     *  so the owner downloads it and removes this app first. The words are ops/transaction_ops's own (pinned by
     *  tests/test_an_outdated_phone_app_offers_its_own_update.py). */
    public static final String NEW_APP = "https://get.nadochain.com/static/nado-app.apk";
    public static boolean moved(String err) { return err != null && err.contains("renews phones that are already registered"); }

    /** A failed try: count it, keep the node's reason for the screen, and try again after the backoff.
     *  ONLY A DUE RENEWAL IS RETRIED: an early "Renew now" that fails is answered with the node's reason and nothing
     *  more — the retry job is an ordinary tick, which would not renew before the rhythm does, so scheduling one (and
     *  showing "trying again at …") would promise a renewal that never comes. */
    static View failed(Context c, View v, boolean force, boolean due, String why) {
        why = reason(why);
        // EVERY TRY IS IN THE HISTORY (History): an early "Renew now" the node did not take is listed with its reason and
        // no try number (it is not counted); a due one with its try number and when it tries again
        if (!due) History.add(c, History.REFUSED, 0, why, true, 0, 0);
        if (!due) { v.err = why; v.manual = FAILED; return v; }
        SharedPreferences pr = Chain.prefs(c);
        int n = pr.getInt("fails", 0) + 1;
        long wait = Plan.backoffMs(n);
        pr.edit().putInt("fails", n).putString("last_error", why).putLong("retry_at", System.currentTimeMillis() + wait).apply();
        LeaseJob.retryIn(c, wait);
        v.fails = n; v.err = why; v.retryAt = System.currentTimeMillis() + wait;
        History.add(c, History.REFUSED, n, why, force, v.retryAt, 0);
        if (force) v.manual = FAILED;
        return v;
    }

    /** The wallet link that allows this app — and, unless the identity is bound for life or already to this phone's
     *  attestation certificate, binds it to this phone in the same tap (Renew.offerUrl). null when this phone cannot vouch
     *  for itself. Made on the tap: the statement in it lands HANDOFF_MARGIN blocks out. Blocking. */
    // ONE LOOK AT A TIME (2026-12-17 third review): pick() sets the look's relays and whether it came over TLS, so an
    // offer (or Chain.read) running beside a tick could flip them between the tick's pick and its tipAgreed, and the tick
    // signed against a tip no second relay had seen. INVARIANT: every caller of Chain.pick holds Auto.class.
    static synchronized String offer(Context c) {
        String a = Chain.address(c);
        JSONObject st = Chain.pick(c), acc = a == null ? null : Chain.account(a),
                   ms = a == null ? null : Chain.get("/mining_status?address=" + a);
        if (st == null || acc == null || ms == null) return null;
        String cid = st.optString("chain_id", "");
        Sig k = key(c);
        if (k == null) return null;
        try {
            if (perm(acc)) return Renew.offerUrl(a, cid, k, 0, null);
            // THE ALLOW'S STATEMENT IS HELD TO THE SAME TIP AS THE TICK'S (2026-12-18): it is signed against a landing
            // block and an anchor read from this look, so one plain relay's word for the tip is not signed against here
            // either. INVARIANT: every device statement this app signs follows Relays.tipAgreed (tick and offer).
            if (!Relays.tipAgreed(st.optLong("latest_block_height"))) return null;
            long mb = st.optLong("latest_block_height") + Renew.HANDOFF_MARGIN;
            Object[] s = statement(c, a, cid, mb);
            if (s != null) Chain.prefs(c).edit().putString(REFUSED_BUILD, s[1] == null ? android.os.Build.FINGERPRINT : "").apply();
            if (s == null || s[1] == null) {
                // THIS PHONE COULD NOT VOUCH: told by itself (#256); a block hash out of reach is not the phone's failure
                if (s != null || attestErr != null)
                    Report.add(c, "device", s != null ? "the node would refuse this phone's certificate chain" : attestErr, "android-key");
                return null;
            }
            // THE ALLOW ALSO RENEWS WHEN A RENEWAL IS DUE (2026-12-17, "users can still join"): an identity that cannot pay
            // the renewer's key change yet (a newcomer before the first dividend) renews through this register, signed
            // in the wallet — the passkey no longer renews a key the app holds. Not due: the bare Allow, since a second
            // register in one epoch is refused and would stop the Allow before it sets the renewer.
            boolean bind = !bound(acc, s) || Plan.offerRenews(freq(c), acc, ms);
            return Renew.offerUrl(a, cid, k, mb, bind ? (JSONObject) s[0] : null);
        } catch (org.json.JSONException e) { return null; }
    }
    private Auto() {}
}
