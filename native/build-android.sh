#!/bin/bash
# Builds the signed Android app bundle (.aab, uploaded to Google Play) and a test .apk from native/android.
# Needs: JDK 17, the Android SDK (see docs/store-release.md) and the upload key in ~/.sabirds-keys.
# Raise appVersionCode (and appVersionName) in make-android.mjs for every new upload, then run
# `node make-android.mjs` first. Output: native/android/sabirds-release.aab and sabirds-release.apk
set -euo pipefail
cd "$(dirname "$0")/android"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
export ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
export PATH="$JAVA_HOME/bin:$PATH"
KEYSTORE="$HOME/.sabirds-keys/sabirds-upload.keystore"
export KEY_PW="$(grep '^password=' "$HOME/.sabirds-keys/sabirds-upload.txt" | cut -d= -f2)"
BT="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)"

./gradlew --no-daemon bundleRelease assembleRelease

# The test APK: aligned, then signed.
"$BT/zipalign" -f -p 4 app/build/outputs/apk/release/app-release-unsigned.apk app-aligned.apk
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-key-alias sabirds --ks-pass env:KEY_PW --key-pass env:KEY_PW --out sabirds-release.apk app-aligned.apk
rm -f app-aligned.apk sabirds-release.apk.idsig

# The Play bundle: signed with the upload key (Google re-signs it with the app's own key).
cp app/build/outputs/bundle/release/app-release.aab sabirds-release.aab
jarsigner -keystore "$KEYSTORE" -storepass:env KEY_PW -keypass:env KEY_PW -sigalg SHA256withRSA -digestalg SHA-256 sabirds-release.aab sabirds

echo "Built: $(pwd)/sabirds-release.aab  and  $(pwd)/sabirds-release.apk"
