#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
TB=$HOME/Tools/android-build
export JAVA_HOME=$(ls -d $TB/jdk-17*/Contents/Home | head -1)
BT=$TB/sdk/build-tools/34.0.0
JAR=$TB/sdk/platforms/android-34/android.jar
rm -rf build && mkdir -p build/res build/gen build/classes out
$BT/aapt2 compile --dir res -o build/res/
$BT/aapt2 link -o build/base.apk -I $JAR --manifest AndroidManifest.xml -A assets --java build/gen build/res/*.flat --auto-add-overlay
$JAVA_HOME/bin/javac -source 8 -target 8 -bootclasspath $JAR -classpath $JAR -d build/classes $(find src build/gen -name '*.java') 2>&1 | grep -v "bootstrap class path\|^warning\|^1 warning" || true
$BT/d8 --lib $JAR --min-api 24 --output build $(find build/classes -name '*.class')
cp build/base.apk build/unsigned.apk && (cd build && zip -q unsigned.apk classes.dex)
$BT/zipalign -f -p 4 build/unsigned.apk build/aligned.apk
KS=$HOME/Tools/android-build/remote-tv.keystore
[ -f $KS ] || $JAVA_HOME/bin/keytool -genkeypair -keystore $KS -storepass "$KS_PASS" -keypass "$KS_PASS" -alias remotetv -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Remote TV" >/dev/null 2>&1
$BT/apksigner sign --ks $KS --ks-pass pass:"$KS_PASS" --key-pass pass:"$KS_PASS" --out out/RemoteTV.apk build/aligned.apk
$BT/apksigner verify out/RemoteTV.apk && ls -la out/RemoteTV.apk
