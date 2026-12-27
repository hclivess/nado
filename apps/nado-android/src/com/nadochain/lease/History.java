package com.nadochain.lease;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** RENEWAL HISTORY, VISIBLE IN THE APP (operator 2026-12-19: "renewal history and log … visible from within the app.
 *  retries, failures, reasons"). Every renewal this phone sends, every one that lands, every try that did not land in
 *  time and every one a node did not take — with its try number and the node's reason — newest first, the last
 *  {@link #KEEP}. The desktop renewer's twin is nado-renew's Event (the tray shows its last one).
 *  INVARIANT: each branch of Auto.tick that changes "fails" or "pending_target", and Auto.failed, calls add() — the
 *  history is the record of those branches, so a branch without it is a try the owner cannot see. */
public final class History {
    static final int KEEP = 50;
    static final String KEY = "history";
    public static final String SENT = "sent", LANDED = "landed", MISSED = "missed", REFUSED = "refused", SLEPT = "slept";

    /** A new entry put first; the list held to KEEP. Pure, so the JVM test drives it. */
    public static JSONArray push(JSONArray old, JSONObject e) {
        JSONArray out = new JSONArray().put(e);
        for (int i = 0; old != null && i < old.length() && out.length() < KEEP; i++) out.put(old.opt(i));
        return out;
    }
    public static JSONObject entry(long atMs, String what, int tries, String reason, boolean manual, long nextMs, long secsLeft) {
        JSONObject e = new JSONObject();
        try {
            e.put("at", atMs).put("w", what).put("n", tries).put("m", manual);
            if (reason != null) e.put("r", Auto.reason(reason));
            if (nextMs > 0) e.put("next", nextMs);
            if (secsLeft > 0) e.put("left", secsLeft);
        } catch (JSONException x) { /* only a non-finite double throws, and none is put */ }
        return e;
    }
    public static JSONArray read(String stored) {
        try { return stored == null ? new JSONArray() : new JSONArray(stored); } catch (JSONException e) { return new JSONArray(); }
    }
    static synchronized void add(Context c, String what, int tries, String reason, boolean manual, long nextMs, long secsLeft) {
        JSONArray h = push(read(Chain.prefs(c).getString(KEY, null)),
                           entry(System.currentTimeMillis(), what, tries, reason, manual, nextMs, secsLeft));
        Chain.prefs(c).edit().putString(KEY, h.toString()).apply();
        // INVARIANT: every outcome reaches Report from here, beside the owner's own record of it (#256)
        if (REFUSED.equals(what)) Report.add(c, "renew", reason, "renew");
        else if (SLEPT.equals(what)) Report.add(c, "renew", reason, "paused");      // the phone paused the app (Wake)
        else if (MISSED.equals(what)) Report.add(c, "expired", "", "renew");
        else if (LANDED.equals(what)) Report.add(c, "accepted", "", "renew");
        android.util.Log.i("nado", "renewal " + what + (tries > 0 ? " try " + tries : "") + (reason != null ? ": " + Auto.reason(reason) : ""));
    }
    static JSONArray all(Context c) { return read(Chain.prefs(c).getString(KEY, null)); }

    /** One entry as the owner reads it: the local date and time, what happened, the node's reason, the next try. */
    static String text(Context c, JSONObject e) {
        long at = e.optLong("at");
        String when = android.text.format.DateFormat.getMediumDateFormat(c).format(new java.util.Date(at)) + " "
                    + android.text.format.DateFormat.getTimeFormat(c).format(new java.util.Date(at));
        String n = String.valueOf(e.optInt("n")), r = Auto.say(c, Auto.reason(e.optString("r", "?")));
        String what;
        switch (e.optString("w")) {
            case SENT: what = c.getString(R.string.histSent); break;
            case LANDED: what = e.optLong("left") > 0 ? c.getString(R.string.histLanded, Chain.human(c, e.optLong("left")))
                                                        : c.getString(R.string.renewedT); break;
            case MISSED: what = c.getString(R.string.histMissed, n); break;
            case SLEPT: what = c.getString(R.string.histSlept, Chain.human(c, e.optLong("left"))); break;   // its reason is for the report
            default: what = e.optInt("n") > 0 ? c.getString(R.string.histFailed, n, r) : c.getString(R.string.histRefused, r);
        }
        if (e.optBoolean("m")) what = c.getString(R.string.renewNow) + " · " + what;
        if (e.optLong("next") > 0) what += " · " + c.getString(R.string.histNext, LeaseJob.clock(c, e.optLong("next")));
        return when + "\n" + what;
    }
}
