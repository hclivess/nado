#!/usr/bin/env bash
# Builds nado-lease.apk with the Android SDK's own tools — no Gradle, no libraries: javac -> d8 -> aapt2 -> zipalign ->
# apksigner. Needs ANDROID_HOME (platforms;android-34, build-tools;34.0.0) and a JDK 17.
#   apps/nado-android/build.sh [out.apk]
# The APK is signed with the app's RELEASE key at $NADO_APK_KEYSTORE (default ~/.nado-android/release.jks). That key
# signs THE APP, not anyone's wallet — but every later version must be signed with the same one or phones refuse the
# update, so it is created once and kept, never in the repository.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
SDK=${ANDROID_HOME:-/opt/android-sdk}; BT=$SDK/build-tools/34.0.0; JAR=$SDK/platforms/android-34/android.jar
OUT=${1:-$here/build/nado-lease.apk}
KS=${NADO_APK_KEYSTORE:-$HOME/.nado-android/release.jks}
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
python3 "$here/strings.py" "$W/res"; cp -r "$here/res/." "$W/res/"
"$BT/aapt2" compile --dir "$W/res" -o "$W/res.zip"
mkdir -p "$W/gen" "$W/cls"
"$BT/aapt2" link -I "$JAR" --manifest "$here/AndroidManifest.xml" -o "$W/base.apk" --java "$W/gen" "$W/res.zip" --min-sdk-version 26 --target-sdk-version 34
javac --release 8 -nowarn -cp "$JAR" -d "$W/cls" $(find "$here/src" "$W/gen" -name '*.java')
# the lease arithmetic is tested on this JVM before anything is packed. android.jar's org.json is stubs, so the test
# runs against the real one from Maven Central, fetched once and checked against Maven's published SHA-1.
OJ=${NADO_ORGJSON:-$HOME/.nado-android/json.jar}
if [ ! -f "$OJ" ]; then
  u=https://repo1.maven.org/maven2/org/json/json/20231013/json-20231013.jar; mkdir -p "$(dirname "$OJ")"
  curl -sSfL -o "$OJ.tmp" "$u"; [ "$(sha1sum "$OJ.tmp" | cut -d' ' -f1)" = "$(curl -sSfL "$u.sha1")" ]; mv "$OJ.tmp" "$OJ"
fi
javac -cp "$W/cls:$OJ" -d "$W/t" "$here/test/LeaseTest.java" && java -cp "$W/t:$W/cls:$OJ" LeaseTest
"$BT/d8" --release --min-api 26 --lib "$JAR" --output "$W" $(find "$W/cls" -name "*.class")
cp "$W/base.apk" "$W/u.apk"; (cd "$W" && zip -q u.apk classes.dex)
"$BT/zipalign" -f 4 "$W/u.apk" "$W/a.apk"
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
