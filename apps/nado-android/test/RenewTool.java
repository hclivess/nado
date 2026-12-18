import com.nadochain.lease.Phone;
import com.nadochain.lease.Renew;
import com.nadochain.lease.Sig;
import com.nadochain.lease.Tx;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;

/** The app's renewal code driven on the build host, so the node's own validation judges exactly what the phone would send
 *  (tests/test_the_android_app_renews_its_phone_in_every_scheme.py). The Keystore is the one part replaced: the test mints
 *  the chain with openssl, its leaf carrying sha256 of the client data this code made, as the Keystore's would.
 *    java RenewTool <in.json> <out.json>     in: {"ops": [{"op": ..., ...}, ...]}   out: one result per op */
public final class RenewTool {
    static byte[] file(String p) throws Exception { return Files.readAllBytes(Paths.get(p)); }

    static Object run(JSONObject o) throws Exception {
        switch (o.getString("op")) {
            case "key": {                    // a stored key, or a new one (the scheme new wallets use)
                Sig k = o.has("stored") ? Sig.parse(o.getString("stored")) : Sig.create();
                return new JSONObject().put("stored", k.stored()).put("alg", k.alg).put("public_key", k.publicKey())
                        .put("cfg_key", Renew.cfgKey(k));
            }
            case "pair_code":                // the wallet's renewPairCode and apps/nado-renew pair_code agree on it
                return new JSONObject().put("code", Renew.pairCode(o.getString("public_key")));
            case "client_data": {
                byte[] ch = Phone.challenge(o.getString("chain_id"), o.getString("sender"), o.getString("anchor"), o.getLong("max_block"));
                // the phone's user and Android ID are what Device reads on the phone (Device.user, Device.dev)
                String dev = Phone.deviceId(o.optString("android_id", "0123456789abcdef"));
                byte[] cdj = Phone.clientData(ch, o.optInt("user", 0), dev);
                return new JSONObject().put("challenge", Tx.hex(ch)).put("cdj", Base64.getEncoder().encodeToString(cdj))
                        .put("cdj_sha256", Tx.hex(Phone.sha256(cdj))).put("dev", dev).put("device_key", Phone.deviceKey(dev));
            }
            case "is_bound": {               // Auto.bound: the account's devkey against both keys this phone has
                return new JSONObject().put("bound", Phone.isBound(o.getString("devkey"), o.optString("cert_key", null), o.getString("dev")));
            }
            case "device": {                 // chain: DER files, leaf first; key: the leaf's PKCS#8 DER
                JSONArray ps = o.getJSONArray("chain");
                CertificateFactory cf = CertificateFactory.getInstance("X.509");
                X509Certificate[] chain = new X509Certificate[ps.length()];
                for (int i = 0; i < chain.length; i++)
                    chain[i] = (X509Certificate) cf.generateCertificate(new java.io.ByteArrayInputStream(file(ps.getString(i))));
                PrivateKey key = KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(file(o.getString("key"))));
                return new JSONObject().put("device", Phone.device(Base64.getDecoder().decode(o.getString("cdj")), chain, key))
                        .put("binding_key", Phone.bindingKey(chain) == null ? JSONObject.NULL : Phone.bindingKey(chain));
            }
            case "renewal":
                return Renew.renewal(o.getString("addr"), o.getString("chain_id"), o.getLong("max_block"),
                        Sig.parse(o.getString("stored")), o.optJSONObject("device"));
            case "offer":
                return Renew.offerUrl(o.getString("addr"), o.getString("chain_id"), Sig.parse(o.getString("stored")),
                        o.optLong("phone_block"), o.optJSONObject("device"));
            case "allowed":
                return Renew.allowed(Renew.effectiveCfg(o.getJSONObject("acc"), o.getLong("tip")), Sig.parse(o.getString("stored")));
            case "due":
                return Renew.due(o.getJSONObject("acc"), o.getJSONObject("ms"));
            default: throw new IllegalArgumentException("unknown op " + o.getString("op"));
        }
    }

    public static void main(String[] a) throws Exception {
        JSONArray ops = new JSONObject(new String(file(a[0]), "UTF-8")).getJSONArray("ops"), out = new JSONArray();
        for (int i = 0; i < ops.length(); i++) {
            try { out.put(new JSONObject().put("ok", run(ops.getJSONObject(i)))); }
            catch (Exception e) { out.put(new JSONObject().put("error", e.toString())); }
        }
        Files.write(Paths.get(a[1]), out.toString().getBytes("UTF-8"));
    }
}
