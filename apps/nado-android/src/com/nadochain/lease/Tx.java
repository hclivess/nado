package com.nadochain.lease;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import org.bouncycastle.crypto.digests.Blake2bDigest;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The chain's two encodings, which must agree with the node BYTE FOR BYTE or nothing this app sends is accepted
 *  (apps/nado-tpm-attest/src/tx.rs is the Rust twin; both are checked against the node by tests):
 *    canonical  json.dumps(v, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
 *    txid       blake2b-256 hex over the canonical body with `public_key` removed. */
public final class Tx {
    public static byte[] canonical(Object v) {
        StringBuilder b = new StringBuilder(); write(v, b); return b.toString().getBytes(StandardCharsets.US_ASCII);
    }
    private static void write(Object v, StringBuilder b) {
        if (v == null || v == JSONObject.NULL) b.append("null");
        else if (v instanceof JSONObject) {
            JSONObject o = (JSONObject) v; ArrayList<String> ks = new ArrayList<>();
            for (Iterator<String> i = o.keys(); i.hasNext(); ) ks.add(i.next());
            Collections.sort(ks);       // Python sorts by code point; String.compareTo is UTF-16 order — equal for the ASCII keys sent
            b.append('{');
            for (int i = 0; i < ks.size(); i++) { if (i > 0) b.append(','); str(ks.get(i), b); b.append(':'); write(o.opt(ks.get(i)), b); }
            b.append('}');
        } else if (v instanceof JSONArray) {
            JSONArray a = (JSONArray) v; b.append('[');
            for (int i = 0; i < a.length(); i++) { if (i > 0) b.append(','); write(a.opt(i), b); }
            b.append(']');
        } else if (v instanceof String) str((String) v, b);
        else if (v instanceof Boolean) b.append(((Boolean) v) ? "true" : "false");
        else if (v instanceof Integer || v instanceof Long) b.append(v.toString());
        // NO FLOATS near a txid (CLAUDE.md, determinism): a double's text is not Python's, so refuse it rather than guess
        else throw new IllegalArgumentException("not canonical: " + v.getClass().getSimpleName());
    }
    /** Python's ensure_ascii escaping: printable ASCII as is (0x7f is escaped), everything else \\uXXXX per UTF-16 unit. */
    private static void str(String s, StringBuilder b) {
        b.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                case '\b': b.append("\\b"); break;
                case '\f': b.append("\\f"); break;
                default:
                    if (c >= 0x20 && c < 0x7f) b.append(c);
                    else b.append(String.format("\\u%04x", (int) c));
            }
        }
        b.append('"');
    }
    public static byte[] blake2b(byte[] m, int n) {
        Blake2bDigest d = new Blake2bDigest(n * 8); d.update(m, 0, m.length);
        byte[] o = new byte[n]; d.doFinal(o, 0); return o;
    }
    public static String createTxid(JSONObject body) throws JSONException {
        JSONObject c = new JSONObject();
        for (Iterator<String> i = body.keys(); i.hasNext(); ) { String k = i.next(); if (!k.equals("public_key")) c.put(k, body.opt(k)); }
        return hex(blake2b(canonical(c), 32));
    }
    public static String hex(byte[] b) {
        StringBuilder s = new StringBuilder(b.length * 2);
        for (byte x : b) s.append(Character.forDigit((x >> 4) & 15, 16)).append(Character.forDigit(x & 15, 16));
        return s.toString();
    }
    public static byte[] unhex(String h) {
        if (h.length() % 2 != 0) throw new IllegalArgumentException("odd hex");
        byte[] o = new byte[h.length() / 2];
        for (int i = 0; i < o.length; i++) {
            int a = Character.digit(h.charAt(2 * i), 16), z = Character.digit(h.charAt(2 * i + 1), 16);
            if (a < 0 || z < 0) throw new IllegalArgumentException("not hex");
            o[i] = (byte) (a * 16 + z);
        }
        return o;
    }
    private Tx() {}
}
