package com.nadochain.lease;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;

/** The public chain, read for one address. The app stores that address and its own renew-only key (Auto.key) — never a
 *  wallet's. */
final class Chain {
    static final String WALLET = Renew.WALLET;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("nado", Context.MODE_PRIVATE); }
    static String address(Context c) { String a = prefs(c).getString("address", null); return Lease.valid(a) ? a : null; }

    /** Reads and renewals go through Relays (more than one door); the nodes it remembers live in this app's files. */
    static JSONObject pick(Context c) {
        Relays.file = new java.io.File(c.getFilesDir(), "relays");
        Relays.anchorFile = new java.io.File(c.getFilesDir(), "tls_tip");
        Relays.clock = android.os.SystemClock::elapsedRealtime;   // monotonic, deep sleep included: the network cannot move it
        return Relays.pick();
    }
    static JSONObject get(String path) { return Relays.get(path); }
    /** The account, {} for an address the chain has not seen yet, null when out of reach (Relays.account). */
    static JSONObject account(String addr) { return Relays.account(addr); }
    /** The node's reply to a transaction, read on a refusal too (a 4xx carries the reason); null when out of reach. */
    static JSONObject post(String path, JSONObject tx) { return Relays.post(path, Tx.canonical(tx)); }   // the wallet posts canonical JSON too
    /** A block's hash — the anchor a statement's challenge names. */
    static String blockHash(long n) {
        JSONObject b = get("/get_block?number=" + n);
        return b == null ? null : b.optString("block_hash", null);
    }
    /** Seconds left, or Lease.PAUSED / UNKNOWN / NO_ADDRESS. Blocking: call off the main thread. */
    static long read(Context c) {
        String a = address(c);
        if (a == null) return Lease.NO_ADDRESS;
        synchronized (Auto.class) {   // one look at a time (Auto.offer says why)
            if (pick(c) == null) return Lease.UNKNOWN;
            return Lease.secondsLeft(get("/get_account?address=" + a), get("/mining_status?address=" + a));
        }
    }
    static String human(Context c, long s) {
        long d = s / 86400, h = (s % 86400) / 3600, m = (s % 3600) / 60;
        if (d > 0) return h > 0 ? c.getString(R.string.dh, d, h) : c.getString(R.string.dOnly, d);
        if (h > 0) return m > 0 ? c.getString(R.string.hm, h, m) : c.getString(R.string.hOnly, h);
        return c.getString(R.string.m, Math.max(1, m));
    }
    static String line(Context c, long s) {
        if (s == Lease.NO_ADDRESS) return c.getString(R.string.noAddr);
        if (s == Lease.UNKNOWN) return c.getString(R.string.offline);
        if (s == Lease.PAUSED || s == 0) return c.getString(R.string.paused);
        return c.getString(R.string.left, human(c, s));
    }
    private Chain() {}
}
