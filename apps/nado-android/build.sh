#!/usr/bin/env bash
# Builds nado-lease.apk with the Android SDK's own tools — no Gradle: javac -> R8 (with BouncyCastle, the one library) ->
# aapt2 -> zipalign -> apksigner. Needs ANDROID_HOME (platforms;android-36, build-tools;36.0.0) and a JDK 17.
#   apps/nado-android/build.sh [out.apk]
# The APK is signed with the app's RELEASE key at $NADO_APK_KEYSTORE (default ~/.nado-android/release.jks). That key
# signs THE APP, not anyone's wallet — but every later version must be signed with the same one or phones refuse the
# update, so it is created once and kept, never in the repository.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
SDK=${ANDROID_HOME:-/opt/android-sdk}; BT=$SDK/build-tools/36.0.0; JAR=$SDK/platforms/android-36/android.jar
# THREE BUILDS OF ONE SOURCE (#263). `first` = the first signing key: updates for the phones that already run it, for good.
# `site` = the second key (protocol.ANDROID_STORE_APP), for new phones from the website. `store` = the bundle for the Play
# Store, signed for upload; Google signs what phones receive with the second key, so `site` and `store` replace each other.
FLAVOUR=${NADO_APK_FLAVOUR:-first}; KD=$HOME/.nado-android
case $FLAVOUR in
  first) KS=$KD/release.jks;     UPDATE=https://get.nadochain.com/static/nado-lease.apk; F=nado-lease.apk ;;
  site)  KS=$KD/play.jks;        UPDATE=https://get.nadochain.com/static/nado-app.apk;   F=nado-app.apk ;;
  store) KS=$KD/play-upload.jks; UPDATE="https://play.google.com/store/apps/details?id=com.nadochain.lease"; F=nado-app.aab ;;
  *) echo "NADO_APK_FLAVOUR is first, site or store"; exit 1 ;;
esac
OUT=${1:-$here/build/$F}
KS=${NADO_APK_KEYSTORE:-$KS}
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
MF=$W/AndroidManifest.xml
python3 - "$here/AndroidManifest.xml" "$MF" "$FLAVOUR" "$UPDATE" <<'PY'
import re, sys
src, out, flavour, update = sys.argv[1:]
s = open(src, encoding="utf-8").read()
s, n = re.subn(r'(android:name="com.nadochain.update" android:value=")[^"]*', lambda m: m[1] + update, s)
assert n == 1, "the manifest names its update address once"
if flavour == "store":
    s, n = re.subn(r'\n *<uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS"/>', "", s)
    assert n == 1, "the battery permission is declared once"
open(out, "w", encoding="utf-8").write(s)
PY
python3 "$here/strings.py" "$W/res"; python3 "$here/icon.py" "$W/res"; cp -r "$here/res/." "$W/res/"
"$BT/aapt2" compile --dir "$W/res" -o "$W/res.zip"
mkdir -p "$W/gen" "$W/cls"
link() { "$BT/aapt2" link -I "$JAR" --manifest "$MF" "$@" --java "$W/gen" "$W/res.zip" --min-sdk-version 26 --target-sdk-version 36 \
  --proguard "$W/aapt.pro"; }
link -o "$W/base.apk"
# the renew key signs in every offered scheme (CLAUDE.md rule 12) with BouncyCastle's ML-DSA and SLH-DSA, fetched once
# and checked against the SHA-1 pinned HERE (not one read beside the download) — then shrunk by R8 to what Sig calls
BC=${NADO_BCPROV:-$HOME/.nado-android/bcprov-jdk18on-1.80.jar}
if [ ! -f "$BC" ]; then
  mkdir -p "$(dirname "$BC")"
  curl -sSfL -o "$BC.tmp" https://repo1.maven.org/maven2/org/bouncycastle/bcprov-jdk18on/1.80/bcprov-jdk18on-1.80.jar
  [ "$(sha1sum "$BC.tmp" | cut -d' ' -f1)" = e22100b41042decf09cab914a5af8d2c57b5ac4a ]; mv "$BC.tmp" "$BC"
fi
javac --release 8 -nowarn -cp "$JAR:$BC" -d "$W/cls" $(find "$here/src" "$W/gen" -name '*.java')
# the lease arithmetic is tested on this JVM before anything is packed. android.jar's org.json is stubs, so the test
# runs against the real one from Maven Central, fetched once and checked against Maven's published SHA-1.
OJ=${NADO_ORGJSON:-$HOME/.nado-android/json.jar}
if [ ! -f "$OJ" ]; then
  u=https://repo1.maven.org/maven2/org/json/json/20231013/json-20231013.jar; mkdir -p "$(dirname "$OJ")"
  curl -sSfL -o "$OJ.tmp" "$u"; [ "$(sha1sum "$OJ.tmp" | cut -d' ' -f1)" = "$(curl -sSfL "$u.sha1")" ]; mv "$OJ.tmp" "$OJ"
fi
# android.jar comes AFTER the real org.json: its stubs only let LeaseJob load for the alert checks (#248)
# TWO LINES, NEVER `javac ... && java ...`: set -e ignores a failure on the left of &&, so a test that did not compile
# skipped every check and the APK was packed anyway (found 2026-12-17, three compile errors and exit 0)
javac -cp "$W/cls:$OJ:$JAR" -d "$W/t" "$here/test/LeaseTest.java"
java -cp "$W/t:$W/cls:$OJ:$JAR" LeaseTest
# one dex with BouncyCastle in it: R8 keeps what the manifest's components reach (aapt2's rules) and drops the rest of
# the jar; names are kept so a crash report reads. BC's optional JNDI/LDAP references have nothing to resolve on Android.
# -dontoptimize: R8 8.2's OPTIMIZER MISCOMPILES BouncyCastle's Blake2bDigest (2026-12-14: blake2b-256("abc") came out
# e1f296c3… instead of bddd813c…), so every challenge and txid the phone made was wrong and the node refused them all.
# Shrinking alone is enough to fit one dex. The check below proves it on every build — keep both.
printf '%s\n' '-dontobfuscate' '-dontoptimize' '-dontwarn javax.naming.**' '-dontwarn org.bouncycastle.**' > "$W/r8.pro"
(cd "$W/cls" && jar cf "$W/app.jar" .)
R8() { java -cp "$BT/lib/d8.jar" com.android.tools.r8.R8 --release "$@" 2>&1 | grep -v "META-INF/MANIFEST.MF" || true; }
R8 --min-api 26 --lib "$JAR" --output "$W" --pg-conf "$W/aapt.pro" --pg-conf "$W/r8.pro" "$W/app.jar" "$BC"
# THE SHRINK CHANGES NOTHING: the same rules, to class files this JVM runs, must give the unshrunk code's answers — every
# scheme's key from a fixed seed, and a challenge (blake2b over canonical JSON) — byte for byte
mkdir -p "$W/h" "$W/hs"
javac --release 8 -nowarn -cp "$OJ:$BC" -d "$W/h" "$here"/src/com/nadochain/lease/{Sig,Tx,Phone,Renew}.java "$here/test/RenewTool.java"
(cd "$W/h" && jar cf "$W/h.jar" .)
{ cat "$W/r8.pro"; echo '-keep class RenewTool { public static void main(java.lang.String[]); }'; } > "$W/r8h.pro"
R8 --classfile --lib "$(dirname "$(dirname "$(readlink -f "$(command -v javac)")")")" --lib "$OJ" --output "$W/hs" --pg-conf "$W/r8h.pro" "$W/h.jar" "$BC"
ops='{"op":"client_data","chain_id":"betanet-10","sender":"ndo0","anchor":"00","max_block":12345}'
for a in mldsa44 mldsa65 mldsa87 slhdsa128s slhdsa128f; do ops="$ops,{\"op\":\"key\",\"stored\":\"$a:$(printf '5a%.0s' {1..32})\"}"; done
ops="$ops,{\"op\":\"pair_code\",\"public_key\":\"$(printf 'ab%.0s' {1..32})\"}"
echo "{\"ops\":[$ops]}" > "$W/k.json"
java -cp "$W/h:$OJ:$BC" RenewTool "$W/k.json" "$W/k1.json"; java -cp "$W/hs:$OJ:$BC" RenewTool "$W/k.json" "$W/k2.json"
grep -q '"challenge":"' "$W/k1.json" && grep -q '"code":"094D-EA6F-E73B-3176"' "$W/k1.json" && ! grep -q '"error"' "$W/k1.json" && cmp -s "$W/k1.json" "$W/k2.json" \
  || { echo "R8's shrink changed what the app computes — refusing to pack it"; exit 1; }
echo "PASS  the shrunk app computes every scheme's key and the challenge exactly as the source does"
if [ "$FLAVOUR" = store ]; then
  # the bundle: aapt2's proto form of the same resources, laid out as one module, packed by Google's own bundletool
  BJ=${NADO_BUNDLETOOL:-$KD/bundletool.jar}; bh=a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29
  if [ ! -f "$BJ" ]; then
    curl -sSfL -o "$BJ.tmp" https://github.com/google/bundletool/releases/download/1.18.3/bundletool-all-1.18.3.jar; mv "$BJ.tmp" "$BJ"
  fi
  [ "$(sha256sum "$BJ" | cut -d' ' -f1)" = $bh ] || { echo "bundletool is not the pinned file"; exit 1; }
  [ -f "$KS" ] || { echo "no upload key at $KS"; exit 1; }
  link --proto-format -o "$W/proto.apk"
  mkdir -p "$W/m/manifest" "$W/m/dex"; (cd "$W/m" && unzip -q ../proto.apk && mv AndroidManifest.xml manifest/)
  cp "$W/classes.dex" "$W/m/dex/"; (cd "$W/m" && zip -qr ../base.zip .)
  java -jar "$BJ" build-bundle --modules="$W/base.zip" --output="$W/a.aab"; java -jar "$BJ" validate --bundle="$W/a.aab" >/dev/null
  mkdir -p "$(dirname "$OUT")"
  jarsigner -keystore "$KS" -storepass:file "$KS.pass" -keypass:file "$KS.pass" -sigalg SHA256withRSA -digestalg SHA-256 \
    -signedjar "$OUT" "$W/a.aab" nado >/dev/null
  jarsigner -verify "$OUT" | grep -q "jar verified"; echo "built $OUT"; exit 0
fi
cp "$W/base.apk" "$W/u.apk"; (cd "$W" && zip -q u.apk classes.dex)
"$BT/zipalign" -f 4 "$W/u.apk" "$W/a.apk"
[ "$FLAVOUR" = first ] || [ -f "$KS" ] || { echo "no signing key at $KS"; exit 1; }   # never a new key by accident
if [ ! -f "$KS" ]; then
  mkdir -p "$(dirname "$KS")"; chmod 700 "$(dirname "$KS")"
  pw=$(head -c 24 /dev/urandom | base64 | tr -d '/+='); echo "$pw" > "$KS.pass"; chmod 600 "$KS.pass"
  keytool -genkeypair -keystore "$KS" -alias nado -keyalg EC -groupname secp256r1 -validity 36500 \
    -dname "CN=NADO" -storepass "$pw" -keypass "$pw" >/dev/null 2>&1
fi
mkdir -p "$(dirname "$OUT")"
"$BT/apksigner" sign --ks "$KS" --ks-pass "file:$KS.pass" --out "$OUT" "$W/a.apk"
"$BT/apksigner" verify --print-certs "$OUT" | head -2
echo "built $OUT"
