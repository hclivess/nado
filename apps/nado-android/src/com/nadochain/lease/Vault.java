package com.nadochain.lease;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** THE RENEW KEY IS KEPT SEALED UNDER A KEYSTORE KEY (2026-12-17 second review): the stored seed used to sit in the app's
 *  preferences as plain hex, so any copy of that file (a rooted backup, a forensic image) renewed a chip's or a Ledger's
 *  identity from anywhere. The keystore cannot hold an ML-DSA or SLH-DSA key, so it holds an AES-256-GCM key that never
 *  leaves it (hardware-backed where the phone has it) and the seed is stored sealed under that: "v1:<iv hex>:<ct hex>".
 *  A copy of the file without the phone is ciphertext. INVARIANT: Auto.key writes the seed only through seal(). */
final class Vault {
    static final String ALIAS = "nado-renew-wrap";

    /** The sealing key is gone or the sealed value is not ours: the seed cannot come back (a new key is made). */
    static final class Gone extends Exception {}

    private static SecretKey key(boolean make) throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        java.security.Key k = ks.getKey(ALIAS, null);
        if (k instanceof SecretKey) return (SecretKey) k;
        if (!make) throw new Gone();
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build());
        return g.generateKey();
    }

    static String seal(String plain) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key(true));                 // the keystore picks the IV (randomized encryption)
        byte[] ct = c.doFinal(plain.getBytes(StandardCharsets.UTF_8));
        return "v1:" + Tx.hex(c.getIV()) + ":" + Tx.hex(ct);
    }

    /** The seed, or Gone when it can never be read again; any other exception is the keystore being busy (try later). */
    static String open(String sealed) throws Exception {
        String[] p = sealed.split(":");
        if (p.length != 3 || !p[0].equals("v1")) throw new Gone();
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, Tx.unhex(p[1])));
        try { return new String(c.doFinal(Tx.unhex(p[2])), StandardCharsets.UTF_8); }
        catch (AEADBadTagException e) { throw new Gone(); }
    }

    private Vault() {}
}
