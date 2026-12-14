package com.nadochain.lease;

import java.security.SecureRandom;
import org.bouncycastle.crypto.AsymmetricCipherKeyPair;
import org.bouncycastle.crypto.CipherParameters;
import org.bouncycastle.crypto.digests.SHAKEDigest;
import org.bouncycastle.crypto.params.ParametersWithRandom;
import org.bouncycastle.pqc.crypto.mldsa.MLDSAKeyGenerationParameters;
import org.bouncycastle.pqc.crypto.mldsa.MLDSAKeyPairGenerator;
import org.bouncycastle.pqc.crypto.mldsa.MLDSAParameters;
import org.bouncycastle.pqc.crypto.mldsa.MLDSAPublicKeyParameters;
import org.bouncycastle.pqc.crypto.mldsa.MLDSASigner;
import org.bouncycastle.pqc.crypto.slhdsa.SLHDSAKeyGenerationParameters;
import org.bouncycastle.pqc.crypto.slhdsa.SLHDSAKeyPairGenerator;
import org.bouncycastle.pqc.crypto.slhdsa.SLHDSAParameters;
import org.bouncycastle.pqc.crypto.slhdsa.SLHDSAPublicKeyParameters;
import org.bouncycastle.pqc.crypto.slhdsa.SLHDSASigner;

/** THIS APP'S OWN RENEW KEY, in any scheme the chain offers (CLAUDE.md rule 12) — made here, never the wallet's. The
 *  derivation is native/pqsig's, so one stored seed is one key everywhere (apps/nado-renew stores the same form):
 *    ML-DSA-44/65/87   FIPS 204 KeyGen_internal(xi = seed), Sign_internal (no context), hedged with 32 random bytes;
 *    SLH-DSA-128s/128f (SK.seed, SK.prf, PK.seed) = SHAKE256("NADO/sig/slh-dsa-sha2-128{s,f}/keygen" || seed)[0..48],
 *                      slh_sign_internal (no context), opt_rand = 16 random bytes.
 *  Stored as "<alg>:<seed hex>"; a bare seed is ML-DSA-44. Pure JVM code: test/RenewTool.java runs it on the build host
 *  and tests/test_the_android_app_renews_its_phone_in_every_scheme.py checks every scheme against the node's verify. */
public final class Sig {
    public static final String[] SCHEMES = {"mldsa44", "mldsa65", "mldsa87", "slhdsa128s", "slhdsa128f"};
    /** A NEW key is made in the scheme new wallets use; a stored key keeps its own (an installed renewer needs no new Allow). */
    public static final String NEW = "slhdsa128f";
    static final SecureRandom RNG = new SecureRandom();

    public final String alg;
    public final byte[] seed, pk;
    private final CipherParameters sk;

    private Sig(String alg, byte[] seed, byte[] pk, CipherParameters sk) { this.alg = alg; this.seed = seed; this.pk = pk; this.sk = sk; }

    /** A SecureRandom that hands out exactly the bytes given: the generators then run their _internal keygen on them. */
    private static SecureRandom fixed(byte[] b) {
        return new SecureRandom() {
            int at = 0;
            @Override public void nextBytes(byte[] out) { for (int i = 0; i < out.length; i++) out[i] = b[at++]; }
        };
    }
    private static MLDSAParameters ml(String alg) {
        switch (alg) { case "mldsa44": return MLDSAParameters.ml_dsa_44; case "mldsa65": return MLDSAParameters.ml_dsa_65;
                       case "mldsa87": return MLDSAParameters.ml_dsa_87; default: return null; }
    }
    private static SLHDSAParameters slh(String alg) {
        switch (alg) { case "slhdsa128s": return SLHDSAParameters.sha2_128s; case "slhdsa128f": return SLHDSAParameters.sha2_128f;
                       default: return null; }
    }

    public static Sig fromSeed(String alg, byte[] seed) {
        if (seed == null || seed.length != 32) throw new IllegalArgumentException("a renew seed is 32 bytes");
        MLDSAParameters m = ml(alg);
        if (m != null) {
            MLDSAKeyPairGenerator g = new MLDSAKeyPairGenerator();
            g.init(new MLDSAKeyGenerationParameters(fixed(seed), m));
            AsymmetricCipherKeyPair kp = g.generateKeyPair();
            return new Sig(alg, seed, ((MLDSAPublicKeyParameters) kp.getPublic()).getEncoded(), kp.getPrivate());
        }
        SLHDSAParameters p = slh(alg);
        if (p == null) throw new IllegalArgumentException("unknown scheme " + alg);
        byte[] dst = ("NADO/sig/slh-dsa-sha2-" + alg.substring(6) + "/keygen").getBytes(java.nio.charset.StandardCharsets.US_ASCII);
        SHAKEDigest x = new SHAKEDigest(256);
        x.update(dst, 0, dst.length); x.update(seed, 0, 32);
        byte[] s = new byte[48]; x.doFinal(s, 0, 48);
        SLHDSAKeyPairGenerator g = new SLHDSAKeyPairGenerator();
        g.init(new SLHDSAKeyGenerationParameters(RNG, p));
        AsymmetricCipherKeyPair kp = g.internalGenerateKeyPair(java.util.Arrays.copyOfRange(s, 0, 16),
                java.util.Arrays.copyOfRange(s, 16, 32), java.util.Arrays.copyOfRange(s, 32, 48));
        return new Sig(alg, seed, ((SLHDSAPublicKeyParameters) kp.getPublic()).getEncoded(), kp.getPrivate());
    }
    public static Sig create() { byte[] s = new byte[32]; RNG.nextBytes(s); return fromSeed(NEW, s); }
    /** "<alg>:<hex>", or a bare hex seed (ML-DSA-44). */
    public static Sig parse(String stored) {
        String t = stored.trim(); int c = t.indexOf(':');
        return c < 0 ? fromSeed("mldsa44", Tx.unhex(t)) : fromSeed(t.substring(0, c), Tx.unhex(t.substring(c + 1)));
    }
    public String stored() { return alg + ":" + Tx.hex(seed); }
    public String publicKey() { return Tx.hex(pk); }

    // the _internal signers are protected in BouncyCastle: these two subclasses are the only way in
    private static final class Ml extends MLDSASigner { byte[] go(byte[] m, byte[] r) { return internalGenerateSignature(m, r); } }
    private static final class Slh extends SLHDSASigner { byte[] go(byte[] m, byte[] r) { return internalGenerateSignature(m, r); } }

    /** A signature over raw bytes, as the chain verifies it. */
    public byte[] sign(byte[] msg) {
        if (ml(alg) != null) {
            Ml s = new Ml(); s.init(true, new ParametersWithRandom(sk, RNG));
            byte[] rnd = new byte[32]; RNG.nextBytes(rnd);
            return s.go(msg, rnd);
        }
        Slh s = new Slh(); s.init(true, new ParametersWithRandom(sk, RNG));
        byte[] rnd = new byte[16]; RNG.nextBytes(rnd);
        return s.go(msg, rnd);
    }
}
