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
