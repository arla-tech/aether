#!/usr/bin/env bash
set -euo pipefail

VERSION="1.0.000"
SDK_ROOT="${ANDROID_SDK_ROOT:-/opt/android-sdk}"
BUILD_TOOLS="$SDK_ROOT/build-tools/34.0.0"
PLATFORM_JAR="$SDK_ROOT/platforms/android-34/android.jar"

ANDROID_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB_SRC="$ANDROID_DIR/web-src"
WORK_DIR="$ANDROID_DIR/.build"
RELEASE_DIR="$ANDROID_DIR/release"
ASSETS_DIR="$WORK_DIR/assets"
RES_DIR="$ANDROID_DIR/res"

rm -rf "$WORK_DIR"
mkdir -p "$WORK_DIR/compiled" "$WORK_DIR/gen" "$WORK_DIR/classes" "$ASSETS_DIR/www" "$RELEASE_DIR"

echo "1/5 Installing web dependencies if needed..."
if [ ! -d "$WEB_SRC/node_modules" ]; then
  npm --prefix "$WEB_SRC" install --no-audit --no-fund
fi

echo "2/5 Building Aether web bundle for Android..."
npx --prefix "$WEB_SRC" vite build --base=./ --outDir="$ASSETS_DIR/www" "$WEB_SRC" >/dev/null

echo "3/5 Compiling Android resources..."
"$BUILD_TOOLS/aapt2" compile --dir "$RES_DIR" -o "$WORK_DIR/compiled/res.zip"
"$BUILD_TOOLS/aapt2" link \
  -I "$PLATFORM_JAR" \
  --manifest "$ANDROID_DIR/AndroidManifest.xml" \
  -o "$WORK_DIR/base.apk" \
  --java "$WORK_DIR/gen" \
  -A "$ASSETS_DIR" \
  "$WORK_DIR/compiled/res.zip"

echo "4/5 Compiling Java source and DEX bytecode..."
javac -source 1.8 -target 1.8 -bootclasspath "$PLATFORM_JAR" \
  -d "$WORK_DIR/classes" \
  "$ANDROID_DIR/src/com/aether/assistant/MainActivity.java" \
  "$ANDROID_DIR/src/com/aether/assistant/FloatingOverlayService.java" \
  "$WORK_DIR/gen/com/aether/assistant/R.java"

"$BUILD_TOOLS/d8" --lib "$PLATFORM_JAR" --output "$WORK_DIR" \
  "$WORK_DIR/classes/com/aether/assistant/"*.class

(cd "$WORK_DIR" && zip -q -u base.apk classes.dex)

echo "5/5 Aligning and signing APK..."
"$BUILD_TOOLS/zipalign" -f 4 "$WORK_DIR/base.apk" "$WORK_DIR/aligned.apk"

KEYSTORE="$ANDROID_DIR/aether-release.jks"
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -alias aether \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass aether2026 -keypass aether2026 \
    -dname "CN=Aether,O=ARLA TECH,C=US" >/dev/null 2>&1
fi

OUT_APK="$RELEASE_DIR/Aether-${VERSION}.apk"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias aether \
  --ks-pass pass:aether2026 \
  --key-pass pass:aether2026 \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --out "$OUT_APK" \
  "$WORK_DIR/aligned.apk"

"$BUILD_TOOLS/apksigner" verify "$OUT_APK"
ls -lh "$OUT_APK"
