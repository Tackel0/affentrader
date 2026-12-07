# AffenTerminal for Android

Download the signed APK from GitHub Releases and open it on Android 7.0 or newer. The app opens the live AffenTerminal site through a Trusted Web Activity. Use a compatible browser such as Chrome for the standalone app view. [GitHub Releases](https://github.com/Tackel0/affentrader/releases)

## Build and sign

Set `JAVA_HOME` to JDK 17 or newer and `ANDROID_HOME` to the Android SDK. Install the Android 36 platform and build tools, then run the Gradle wrapper from the repository root.

```sh
sdkmanager 'platforms;android-36' 'build-tools;36.0.0'
./android/gradlew -p android assembleRelease
```

Set `AFFENTRADER_ANDROID_SIGNING_DIR` to the private directory that holds the release `.p12` and its `passphrase` file. Use the same key for each update and increment `versionCode` in `android/build.gradle`.

```sh
signer="$ANDROID_HOME/build-tools/36.0.0/apksigner"
"$signer" sign \
  --ks "$AFFENTRADER_ANDROID_SIGNING_DIR/affentrader.p12" \
  --ks-key-alias affentrader \
  --ks-pass "file:$AFFENTRADER_ANDROID_SIGNING_DIR/passphrase" \
  --out affentrader-android.apk \
  android/build/outputs/apk/release/*-unsigned.apk
"$signer" verify --print-certs affentrader-android.apk
```

The live site serves `/.well-known/assetlinks.json` with the package ID and the signing certificate's SHA-256 fingerprint. The APK embeds the corresponding website association. The browser checks that association before offering the standalone app view.
