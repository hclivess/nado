package com.nadochain.lease;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** A FAILED SIGN-UP OR RENEWAL REPORTS ITSELF, from the phone app as from the wallet and the desktop app (#256; operator
 *  2026-12-23: "we need to send data on its own, no manual intervention"). The address, the step, the reason, the phone's
 *  model and the versions go to the home site's POST /signup_report (ops/signup_reports.py), and the next success goes
 *  too. On by default; the switch on the screen stops it and drops what was waiting. The twin of nado-renew's report.rs.
 *  INVARIANTS (LeaseTest and tests/test_the_phone_app_reports_a_failed_sign_up_by_itself.py): never a key, a statement or
 *  the phone's id; HTTPS to the home site only; a report that cannot be sent waits, in order, at most KEEP of them;
 *  nothing here fails or changes a renewal. */
public final class Report {
    static final int KEEP = 20;
    static final String QUEUE = "reports", FAILED = "reports_failed", ON = "reports_on";
    public static final int TAKEN = 0, REFUSED = 1, LATER = 2;

    /** Oldest first, the newest KEEP. Pure, so the JVM test drives it. */
    public static JSONArray push(JSONArray old, JSONObject e) {
        JSONArray out = new JSONArray();
        for (int i = Math.max(0, old.length() + 1 - KEEP); i < old.length(); i++) out.put(old.opt(i));
        return out.put(e);
    }
    /** A success is told only after a failure of the same address: an ordinary renewal sends nothing. */
    public static boolean told(String stage, String addr, String failed) { return !"accepted".equals(stage) || addr.equals(failed); }
    /** One line with no direction mark, held to what the site keeps. */
    public static String tidy(String s) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; s != null && i < s.length() && b.length() < 400; i++) {
            char ch = s.charAt(i);
            if (!Auto.bidi(ch)) b.append(Character.isISOControl(ch) ? ' ' : ch);
        }
        return b.toString();
    }
    /** What the site said: {"ok":true} took it, {"ok":false} never will (do not hold the others up), anything else waits. */
    public static int answer(JSONObject r) {
        return r == null || !r.has("ok") ? LATER : r.optBoolean("ok") ? TAKEN : REFUSED;
    }

    static boolean on(Context c) { return Chain.prefs(c).getBoolean(ON, true); }
    static synchronized void set(Context c, boolean on) {
        SharedPreferences.Editor e = Chain.prefs(c).edit().putBoolean(ON, on);
        if (!on) e.remove(QUEUE);
        e.apply();
    }
    /** Keep one report. `stage` is one of ops/signup_reports.STAGES. */
    static synchronized void add(Context c, String stage, String reason, String fmt) {
        String a = Chain.address(c);
        SharedPreferences p = Chain.prefs(c);
        if (a == null || !on(c) || !told(stage, a, p.getString(FAILED, null))) return;
        try {
            JSONObject e = new JSONObject().put("address", a).put("stage", stage).put("reason", tidy(reason)).put("fmt", fmt)
                    .put("at", System.currentTimeMillis()).put("os", "android " + android.os.Build.VERSION.RELEASE)
                    .put("model", android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL)
                    .put("browser", "NADO Android app").put("wallet", version(c));
            SharedPreferences.Editor w = p.edit().putString(QUEUE, push(History.read(p.getString(QUEUE, null)), e).toString());
            if ("accepted".equals(stage)) w.remove(FAILED); else w.putString(FAILED, a);
            w.apply();
        } catch (JSONException e) { /* only a non-finite double throws, and none is put */ }
    }
    private static String version(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
    }

    private static final Object SENDING = new Object();      // one sender at a time, so a report never goes twice
    private static synchronized JSONObject first(Context c) {
        return on(c) ? History.read(Chain.prefs(c).getString(QUEUE, null)).optJSONObject(0) : null;
    }
    /** Drops the report just answered, unless the list moved on beneath it (it was full, or switched off). */
    private static synchronized void drop(Context c, JSONObject sent) {
        JSONArray q = History.read(Chain.prefs(c).getString(QUEUE, null)), out = new JSONArray();
        for (int i = 0; i < q.length(); i++) if (i > 0 || !sent.toString().equals(String.valueOf(q.opt(0)))) out.put(q.opt(i));
        SharedPreferences.Editor e = Chain.prefs(c).edit();
        if (out.length() == 0) e.remove(QUEUE); else e.putString(QUEUE, out.toString());
        e.apply();
    }
    /** Sends what waits, oldest first; stops at the first that must wait. Blocking, and called after the look is on the
     *  screen, so a slow site never holds one up. To the home site and no other relay: the line carries the address. */
    static void flush(Context c) {
        synchronized (SENDING) {
            for (int i = 0; i < KEEP; i++) {
                JSONObject e = first(c);
                if (e == null) return;
                try {
                    JSONObject b = new JSONObject(e.toString()).put("ago", Math.max(0, (System.currentTimeMillis() - e.optLong("at")) / 1000));
                    if (answer(Relays.postAt(Chain.WALLET, "signup_report", b.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8))) == LATER) return;
                } catch (JSONException x) { /* unreadable: dropped below, so it never holds the others up */ }
                drop(c, e);
            }
        }
    }
    private Report() {}
}
