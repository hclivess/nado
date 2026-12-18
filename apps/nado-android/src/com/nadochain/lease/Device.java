package com.nadochain.lease;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.Certificate;
import java.security.cert.X509Certificate;
import java.security.spec.ECGenParameterSpec;
import org.json.JSONObject;

/** The Keystore's half of the phone's statement (Phone.java builds the rest): a fresh P-256 key in the phone's secure
 *  hardware whose attestation challenge is sha256 of the client data, so the chain the Keystore returns vouches for THIS
 *  register and no other. The key signs one statement and is deleted — it is not the renew key and nothing else uses it. */
final class Device {
    static final String ALIAS = "nado-renew-att";

    /** The phone user this app runs in: 0 is the main user; a work profile, Secure Folder, a cloned app, a private space
     *  and a second user each have their own (android.os.UserHandle.PER_USER_RANGE = 100000 uids per user). */
    static int user() { return android.os.Process.myUid() / 100000; }
    /** ONE PHONE, ONE IDENTITY, IN EVERY PROFILE (protocol.py): every profile is its own app instance with its own
     *  Keystore key, so the app vouches from the main user only — the node refuses `user` other than 0 as well. */
    static boolean mainUser(android.content.Context c) {
        android.os.UserManager um = (android.os.UserManager) c.getSystemService(android.content.Context.USER_SERVICE);
        return user() == 0 && um != null && um.isSystemUser();
    }
    /** This phone's id for the node (Phone.deviceId of the Android ID the system gives this app's signer in this user). */
    static String dev(android.content.Context c) {
        return Phone.deviceId(android.provider.Settings.Secure.getString(c.getContentResolver(), android.provider.Settings.Secure.ANDROID_ID));
    }

    /** {device, bindingKey}; bindingKey is null when the node would refuse this phone's chain (Phone.bindingKey). Throws
     *  when the Keystore cannot attest at all (an emulator, or a phone without hardware attestation). */
    static synchronized Object[] statement(byte[] cdj) throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        try {
            KeyPairGenerator g = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore");
            g.initialize(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
                    .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1")).setDigests(KeyProperties.DIGEST_SHA256)
                    .setAttestationChallenge(Phone.sha256(cdj)).build());
            g.generateKeyPair();
            Certificate[] cs = ks.getCertificateChain(ALIAS);
            X509Certificate[] chain = new X509Certificate[cs.length];
            for (int i = 0; i < cs.length; i++) chain[i] = (X509Certificate) cs[i];
            JSONObject d = Phone.device(cdj, chain, (PrivateKey) ks.getKey(ALIAS, null));
            return new Object[]{d, Phone.bindingKey(chain)};
        } finally {
            if (ks.containsAlias(ALIAS)) ks.deleteEntry(ALIAS);
        }
    }
    private Device() {}
}
