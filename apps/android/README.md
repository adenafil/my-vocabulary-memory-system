# Wordkeep Android

Native Android client for Wordkeep (Kotlin, Jetpack Compose, Material 3).
Package/application ID: `id.wordkeep.app`.

## Requirements

- JDK 21 (JDK 17 or newer is the Gradle minimum; CI uses 21).
- Android SDK with platform **37.2** (`platforms;android-37.2`) and build tools
  **37.0.0** (`build-tools;37.0.0`).
- `ANDROID_HOME` pointing at the SDK, or a local `local.properties` file with
  `sdk.dir=/path/to/android-sdk` (untracked).

## Build and test

Run commands from `apps/android`:

```sh
./gradlew assembleDebug
./gradlew testDebugUnitTest
```

The debug APK is written to
`app/build/outputs/apk/debug/app-debug.apk`.

## Install on a device

```sh
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

## Versioning

`versionName` is declared once in `app/build.gradle.kts` (`appVersionName`); the
`versionCode` is computed from it with the scheme defined in issue #175:

```
versionCode = major * 1_000_000 + minor * 10_000 + patch * 100 + pre
```

`pre` is `99` for a final release and `1`–`98` for an optional `-beta.N`.
For example, `0.1.0` becomes `10099` and `1.0.0-beta.1` becomes `1000001`.
The `0.x` versions are internal dev checkpoints; test builds come from the
Android CI debug APK artifact. The first public release will be
`android-v1.0.0`.
