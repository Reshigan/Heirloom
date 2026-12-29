# Native apps

SwiftUI (`ios/`) and Kotlin with Jetpack Compose (`android/`). Scope, API and
encryption format: `docs/NATIVE_APP_SPEC.md`. `test-vector.json` is sealed
text both apps must open in a unit test.

## iOS

The Xcode project is generated; `Heirloom.xcodeproj` is not committed.

```bash
cd native/ios
xcodegen generate
xcodebuild -project Heirloom.xcodeproj -scheme Heirloom \
  -destination 'platform=iOS Simulator,name=iPhone 18 Pro' test
```

## Android

```bash
cd native/android
export JAVA_HOME=/opt/homebrew/opt/openjdk@21
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
./gradlew testDebugUnitTest assembleDebug
# Signed release: point HEIRLOOM_KEYSTORE_PROPS at a keystore properties file.
HEIRLOOM_KEYSTORE_PROPS=/path/to/keystore.properties ./gradlew bundleRelease
```

minSdk 26. Compose BOM is pinned to 2025.12.00 until the project moves to
AGP 9.1 and compileSdk 37.

## iOS walk-through test

`HeirloomUITests` drives the real app against a local worker: sign up, ask,
answer (posted by the test, sealed as the web page would), listen, reply,
remove. It skips when nothing listens on `localhost:8787`.

```bash
cd cloudflare/worker && npx wrangler dev -c ../wrangler.toml --local --port 8787   # one terminal
cd native/ios && xcodegen generate && xcodebuild test -project Heirloom.xcodeproj -scheme Heirloom -destination 'platform=iOS Simulator,name=iPhone 18 Pro'
```

Debug builds read the API base from the `HEIRLOOM_API` environment variable;
release builds ignore it.

## Push

The iOS app registers its APNs token with `POST /push/register` after the
member sends their first question. Delivery needs the worker secrets
`APNS_TEAM_ID`, `APNS_KEY_ID`, `APNS_PRIVATE_KEY` and `APNS_BUNDLE_ID`; until
they are set the server falls back to email. Android uses no push
service: while a question is waiting, `AnswerCheck` asks the server about every
15 minutes and raises the notice on the phone. Android stretches that, to hours
for an app that is seldom opened, so the server mails Android members as well.

## Android walk-through test

`AskLoopTest` is the Android twin of the iOS walk-through: it drives the real
app on an emulator against a local worker (the emulator reaches the host as
`10.0.2.2`) and skips when none answers.

```bash
cd cloudflare/worker && npx wrangler dev -c ../wrangler.toml --local --port 8787   # one terminal
$ANDROID_HOME/emulator/emulator -avd heirloom -no-window                            # another
cd native/android && ./gradlew connectedDebugAndroidTest
```

Plain http is allowed in debug builds only (`app/src/debug/AndroidManifest.xml`).
