"""THE PHONE KEEPS ITS RENEW KEY SEALED UNDER THE KEYSTORE (2026-12-17 second review of the attestation apps).

The phone app's renew seed sat in its preferences as plain hex, so a copy of that file renewed a chip's or a Ledger's
identity from anywhere. The Android keystore cannot hold an ML-DSA or SLH-DSA key, so it holds an AES-256-GCM key that
never leaves it and the seed is stored sealed under that. Pinned from the source (the keystore exists only on a phone;
the host build compiles it, LeaseTest runs the rest):
  1. Vault seals with AES/GCM under an AndroidKeyStore key the keystore made, its IV chosen by the keystore;
  2. Auto.key writes the seed only sealed; a plain seed from an earlier version is sealed on its first read, and the
     plain copy is removed only once the sealed one reads back equal (a keystore that seals but cannot open keeps it);
  3. a keystore that is busy never costs the key: key() answers null, and every caller waits for the next look;
  4. a seed that can never be read again (its keystore key gone) is replaced, as an unreadable one always was;
  5. a seed the keystore cannot seal yet is kept in memory, never written in the clear (2026-12-18 audit).
Run: python3 tests/test_the_phone_keeps_its_renew_key_sealed_under_the_keystore.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-phone-sealed-key-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
import _harness
_report = _harness.Report()
check = _report.check


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


L = "apps/nado-android/src/com/nadochain/lease/"
vault, auto, ui = src(L + "Vault.java"), src(L + "Auto.java"), src(L + "MainActivity.java")

check("Vault: an AES-256-GCM key made inside AndroidKeyStore",
      'KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")' in vault
      and "BLOCK_MODE_GCM" in vault and "setKeySize(256)" in vault and 'KeyStore.getInstance("AndroidKeyStore")' in vault)
check("Vault: sealing lets the keystore pick the IV, opening reads it back with a 128-bit tag",
      "c.init(Cipher.ENCRYPT_MODE, key(true));" in vault and "new GCMParameterSpec(128, Tx.unhex(p[1]))" in vault)
check("Vault: only a missing key, a foreign format or a failed tag is Gone",
      "if (!make) throw new Gone();" in vault and "catch (AEADBadTagException e) { throw new Gone(); }" in vault)

k = auto[auto.index("static synchronized Sig key(Context c)"):]
k = k[:k.index("\n    }\n")]
check("key: the seed is written sealed, and the plain copy removed in the same edit",
      'putString("renew_key_sealed", w).remove("renew_key")' in k)
check("key: the plain copy goes only after the sealed one reads back equal",
      k.index("Vault.seal(k.stored())") < k.index("k.stored().equals(Vault.open(w))") < k.index('putString("renew_key_sealed", w)'))
# a busy keystore throws runtime errors too (ProviderException just after unlock): only Gone, or an opened seed that
# does not parse, is loss (a590910a); every other failure of open() keeps the allowed key
check("key: a busy keystore answers null, a seed gone for good is replaced",
      'catch (Exception e) { android.util.Log.w("nado", "keystore busy: " + e); return null; }' in k
      and "catch (Vault.Gone e) { open = null;" in k
      and "catch (Vault.Gone | RuntimeException e)" not in k
      and k.index("catch (Vault.Gone e)") < k.index('"keystore busy: "') < k.index("return Sig.parse(open)"))
# 2026-12-18 audit: the fallback used to write the seed as PLAIN HEX when the keystore could not seal it. Now it is
# never written in the clear: kept in memory (unsealed) and sealed on a later read.
check("key: a seed is never written in the clear, not even when the keystore cannot seal it",
      len(re.findall(r'putString\("renew_key",', k)) == 0 and "unsealed = k;" in k
      and "if (k == null) k = unsealed;" in k and k.index("if (k == null) k = unsealed;") < k.index("Sig.create()"))
check("nowhere else writes the seed", len(re.findall(r'putString\("renew_key', auto + ui)) == 1)
check("every caller of key() waits when it is null",
      "if (k == null) { if (force) v.manual = FAILED; return v; }" in auto and "if (k == null) return null;" in auto
      and "k == null ? null : Renew.pairCode(k.publicKey())" in ui)
check("the invariant is written at the site", "THE RENEW KEY IS KEPT SEALED UNDER A KEYSTORE KEY" in vault)
man = src("apps/nado-android/AndroidManifest.xml")
check("the app keeps no backup of its data", 'android:allowBackup="false"' in man)
vc = re.search(r'android:versionCode="(\d+)"', man)
check("the app that ships the sealed key is 1.3.4 or later (versionCode 13 on)", vc is not None and int(vc.group(1)) >= 13)
_report.done()
