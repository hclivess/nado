package com.nadochain.lease;

import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.cert.X509Certificate;
import java.security.interfaces.ECPublicKey;
import java.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;

/** THE PHONE'S OWN STATEMENT, in the android-key shape the node's kernel verifies (native/attest formats/android_key.rs,
 *  ops/transaction_ops.verify_register_device):
 *    clientDataJSON  {"type":"webauthn.create","challenge":b64url(register_device_challenge),"origin":...}
 *    authData        sha256(rp) | flags UP+AT | counter 0 | AAGUID 0 | credential id | COSE P-256 key of the leaf
 *    attStmt         {alg -7, sig = ECDSA-SHA256(authData || sha256(cdj)) by the leaf key, x5c = the Keystore chain}
 *  The Keystore put sha256(cdj) into the leaf's key description as its attestation challenge (Device.java), which is
 *  what makes the statement fresh. Pure JCA — no Android types — so the build host runs it (test/RenewTool.java) and
 *  the node's own kernel checks the result (tests/test_the_android_app_renews_its_phone_in_every_scheme.py). */
public final class Phone {
    /** The rp the statement names. The kernel accepts the tx's own rp beside the pinned ones, and this is the wallet's. */
    public static final String RP = "get.nadochain.com";

    /** register_device_challenge: blake2b-256 of canonical([CHAIN_ID, sender, anchor_hash, max_block]). */
    public static byte[] challenge(String chainId, String sender, String anchorHash, long maxBlock) {
        return Tx.blake2b(Tx.canonical(new JSONArray().put(chainId).put(sender).put(anchorHash).put(maxBlock)), 32);
    }
    /** The client data. The origin names THIS app truthfully — the kernel reads only type and challenge. */
    public static byte[] clientData(byte[] challenge) {
        String c = Base64.getUrlEncoder().withoutPadding().encodeToString(challenge);
        return ("{\"type\":\"webauthn.create\",\"challenge\":\"" + c + "\",\"origin\":\"android:apk:com.nadochain.lease\"}")
                .getBytes(StandardCharsets.US_ASCII);
    }
    public static byte[] sha256(byte[] b) {
        try { return MessageDigest.getInstance("SHA-256").digest(b); } catch (Exception e) { throw new IllegalStateException(e); }
    }

    /** The finished `device` field: att and cdj as standard base64, and the rp. `chain[0]` is the leaf whose key signs. */
    public static JSONObject device(byte[] cdj, X509Certificate[] chain, PrivateKey key) throws Exception {
        ECPublicKey pub = (ECPublicKey) chain[0].getPublicKey();
        byte[] credId = sha256(chain[0].getEncoded());                    // any id; this one names the credential's own cert
        ByteArrayOutputStream ad = new ByteArrayOutputStream();
        ad.write(sha256(RP.getBytes(StandardCharsets.US_ASCII)));
        ad.write(0x41);                                                   // UP | AT: a present user, an attested credential
        ad.write(new byte[4]);                                            // signCount 0
        ad.write(new byte[16]);                                           // AAGUID: none — the chain is the evidence
        ad.write(credId.length >> 8); ad.write(credId.length & 255); ad.write(credId);
        ad.write(coseP256(pub));
        byte[] authData = ad.toByteArray();
        Signature s = Signature.getInstance("SHA256withECDSA");
        s.initSign(key);
        s.update(authData); s.update(sha256(cdj));
        byte[] sig = s.sign();

        Cbor att = new Cbor().map(3);
        att.text("fmt").text("android-key");
        att.text("attStmt").map(3).text("alg").integer(-7).text("sig").bytes(sig).text("x5c").array(chain.length);
        for (X509Certificate c : chain) att.bytes(c.getEncoded());
        att.text("authData").bytes(authData);
        Base64.Encoder b = Base64.getEncoder();
        return new JSONObject().put("att", b.encodeToString(att.out())).put("cdj", b.encodeToString(cdj)).put("rp", RP);
    }

    /** The node's binding key for this chain (ops/device_attest.device_binding_key, canonical): the device attestation
     *  certificate x5c[1], hashed over its SIGNED part. Equal to the account's `devkey` = this phone is the bound device.
     *  null where the node refuses one: no x5c[1], or a long-lived one (a factory batch key shared by up to 100k phones —
     *  protocol.DEVICE_BIND_MAX_CERT_SECS); such a phone cannot vouch for itself, and the app says so. */
    public static final long MAX_CERT_SECS = 90L * 86400;
    public static String bindingKey(X509Certificate[] chain) throws Exception {
        if (chain.length < 3) return null;
        if ((chain[1].getNotAfter().getTime() - chain[1].getNotBefore().getTime()) / 1000 > MAX_CERT_SECS) return null;
        return "android-key:" + Tx.hex(sha256(chain[1].getTBSCertificate()));
    }

    static byte[] coseP256(ECPublicKey k) {
        return new Cbor().map(5).integer(1).integer(2).integer(3).integer(-7).integer(-1).integer(1)
                .integer(-2).bytes(fixed32(k.getW().getAffineX())).integer(-3).bytes(fixed32(k.getW().getAffineY())).out();
    }
    static byte[] fixed32(BigInteger v) {
        byte[] b = v.toByteArray(), o = new byte[32];
        int n = Math.min(32, b.length);
        System.arraycopy(b, b.length - n, o, 32 - n, n);
        return o;
    }

    /** The few CBOR items a statement needs, definite-length and canonical (the node decodes strictly). */
    static final class Cbor {
        private final ByteArrayOutputStream o = new ByteArrayOutputStream();
        private Cbor head(int major, long n) {
            int m = major << 5;
            if (n < 24) o.write(m | (int) n);
            else if (n < 256) { o.write(m | 24); o.write((int) n); }
            else if (n < 65536) { o.write(m | 25); o.write((int) (n >> 8)); o.write((int) n & 255); }
            else { o.write(m | 26); for (int i = 3; i >= 0; i--) o.write((int) (n >> (8 * i)) & 255); }
            return this;
        }
        Cbor integer(long v) { return v >= 0 ? head(0, v) : head(1, -1 - v); }
        Cbor bytes(byte[] b) { head(2, b.length); o.write(b, 0, b.length); return this; }
        Cbor text(String s) { byte[] b = s.getBytes(StandardCharsets.UTF_8); head(3, b.length); o.write(b, 0, b.length); return this; }
        Cbor array(int n) { return head(4, n); }
        Cbor map(int n) { return head(5, n); }
        byte[] out() { return o.toByteArray(); }
    }
    private Phone() {}
}
