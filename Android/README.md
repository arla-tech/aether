# Aether for Android (v0.4.500) — Open Source

Complete source code for the Aether Android app, including:
- `src/com/aether/assistant/MainActivity.java` — WebView host, JS bridge, EN/RU language sync, QR camera permission handling, Send to Notes
- `src/com/aether/assistant/FloatingOverlayService.java` — Movable translucent overlay bar with EN/RU localization
- `AndroidManifest.xml` & `res/` — Android manifest and launcher icons
- `web-src/` — Complete React/TypeScript UI source bundled into the APK

## Build APK Locally

Requirements: OpenJDK 17, Node.js 20+, Android SDK (`platforms;android-34`, `build-tools;34.0.0`).

```bash
ANDROID_SDK_ROOT=/path/to/android-sdk bash build-apk.sh
```

Output: `release/Aether-0.4.500.apk`. A local release keystore is generated automatically on first build if `aether-release.jks` is not present.

Licensed under the MIT License (ARLA TECH): https://arla-tech.github.io/arla-tech/#/license
