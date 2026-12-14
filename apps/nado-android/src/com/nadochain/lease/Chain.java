package com.nadochain.lease;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/** The public chain, read for one address. The app stores that address and its own renew-only key (Auto.key) — never a
 *  wallet's. */
final class Chain {
    static final String RELAY = "https://get.nadochain.com";
    static final String WALLET = Renew.WALLET;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("nado", Context.MODE_PRIVATE); }
    static String address(Context c) { String a = prefs(c).getString("address", null); return Lease.valid(a) ? a : null; }

    static JSONObject get(String path) {
        try {
            HttpURLConnection h = (HttpURLConnection) new URL(RELAY + path).openConnection();
            h.setConnectTimeout(20000); h.setReadTimeout(20000);
            if (h.getResponseCode() != 200) return null;
            try (InputStream in = h.getInputStream()) { return new JSONObject(body(in)); }
        } catch (Exception e) { return null; }
    }
    /** The node's reply to a transaction, read on a refusal too (a 4xx carries the reason); null when out of reach. */
    static JSONObject post(String path, JSONObject tx) {
        try {
            HttpURLConnection h = (HttpURLConnection) new URL(RELAY + path).openConnection();
            h.setConnectTimeout(20000); h.setReadTimeout(60000);
            h.setDoOutput(true); h.setRequestMethod("POST"); h.setRequestProperty("Content-Type", "application/json");
            try (java.io.OutputStream o = h.getOutputStream()) { o.write(Tx.canonical(tx)); }     // the wallet posts canonical JSON too
            InputStream in = h.getResponseCode() < 400 ? h.getInputStream() : h.getErrorStream();
            if (in == null) return null;
            try (InputStream i = in) { return new JSONObject(body(i)); }
        } catch (Exception e) { return null; }
    }
    static String body(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream(); byte[] buf = new byte[8192]; int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        return b.toString("UTF-8");
    }
    /** A block's hash — the anchor a statement's challenge names. */
    static String blockHash(long n) {
        JSONObject b = get("/get_block?number=" + n);
        return b == null ? null : b.optString("block_hash", null);
    }
    /** Seconds left, or Lease.PAUSED / UNKNOWN / NO_ADDRESS. Blocking: call off the main thread. */
    static long read(Context c) {
        String a = address(c);
        if (a == null) return Lease.NO_ADDRESS;
        return Lease.secondsLeft(get("/get_account?address=" + a), get("/mining_status?address=" + a));
    }
    static String human(Context c, long s) {
        long d = s / 86400, h = (s % 86400) / 3600, m = (s % 3600) / 60;
        if (d > 0) return c.getString(R.string.dh, d, h);
        if (h > 0) return c.getString(R.string.hm, h, m);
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
