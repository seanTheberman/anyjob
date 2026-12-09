# AnyJob 1.0.7 public release and Android artifacts

Prepared 5 December 2026 following the user's explicit request to release iOS publicly and prepare Android APK/AAB files while Google Play document verification is pending.

## iOS App Store

- Version 1.0.7, build 13, bundle `ie.anyjob.ios`.
- App Store version ID: `fe22c0a9-d229-43d4-8977-6b835219ac6a`.
- Apple build ID: `53bfbe94-e771-4d34-a31b-87172879ecdf`, processing `VALID`, audience `APP_STORE_ELIGIBLE`.
- Review submission ID: `fb153564-b15c-4c92-8bbc-2bf1fd84bae4`.
- Submitted 5 December 2026 at 09:55 IST. Read-back status: `WAITING_FOR_REVIEW`.
- Release mode: `AFTER_APPROVAL`. Apple approval is required before this update becomes public; no approval time is promised.
- Existing approved listing metadata, four processed iPhone screenshots and review account/contact details were retained and verified. New public release notes were attached and read back.
- [App Store Connect](https://appstoreconnect.apple.com/apps/6824039305/distribution/ios/version/inflight).

### What's New

This update improves notification navigation and payment status messages.

- Open notifications to the correct chat, support request or profile.
- More reliable notification handling when reopening the app or signing in.
- Clearer feedback when loading notifications or returning from checkout.

## Android

- Version 1.0.7, versionCode 13, package `ie.anyjob.mobile`.
- Source commit `eb92dfb8871c381f0e50e9330e86864a1cf18f3c`.
- Production AAB: [EAS build](https://expo.dev/accounts/shipiotech/projects/anyjob-mobile/builds/f02a5a82-2ef7-4536-9f5f-cc06a21dbde4).
- Production APK: [EAS build](https://expo.dev/accounts/shipiotech/projects/anyjob-mobile/builds/4a9da297-44b4-4fc2-8aba-78f7677d4213).
- Both builds use the existing remote Android signing keystore and production environment/channel. The APK profile extends production and changes only its output format.
- Existing FCM V1 credentials are assigned to Firebase project `anyjob-mobile-6824039305`, matching the bundled Android Firebase configuration. Remote signing certificate SHA-256: `38:C9:A2:3B:A2:74:8F:94:9A:E6:83:FB:0E:16:D4:AE:4B:CC:E8:01:F9:83:36:DA:2F:15:8C:3B:1A:5A:2C:11`.
- Both signed builds finished successfully. Local artifacts:
  - `output/store-release-1.0.7/AnyJob-1.0.7-13.aab` — 73,514,999 bytes; SHA-256 `393a3c92fbf9a7b3aff64f78fdbcbb1b48ce379749225daf01f3dca3ac0b160c`.
  - `output/store-release-1.0.7/AnyJob-1.0.7-13.apk` — 109,254,007 bytes; SHA-256 `0e2099d43e91e210419c17b898a632a3edb96bc7bc2a86f90b212575f00051e6`.
- APK signature verification and AAB JAR signature verification passed; both certificates match the existing remote signing certificate above. Bundletool 1.18.3 validation passed. Both compiled manifests have package `ie.anyjob.mobile`, version `1.0.7`, versionCode `13`, minimum SDK `24`, target SDK `36`, and no debuggable flag. APK 16 KB ZIP alignment check passed.
- The signed APK installed successfully on a temporary read-only ARM64 Android API 36 emulator. Cold start passed, the home screen rendered after declining the system location-accuracy prompt, the app remained resumed/alive and the crash buffer was empty. The temporary emulator was shut down after verification. This is a launch smoke test, not a complete signed-in or real-device push test.
- No Google Play upload or rollout has been started. The user reports that Play Console document verification is pending.
- EAS does not yet have a Google Play submission service account assigned. This does not prevent building the files or manually uploading the AAB through Play Console after account setup.

## Validation limits

The existing regression, TypeScript and bundle verification is recorded in [the build 13 notes](1.0.7-build-13.md). This release step changes Android build profiles and store metadata, not application behavior. Physical-device push delivery and live payment settlement have not been independently verified. The separate web referral, backend payment and sitewide email changes were deployed from `main` on 9 December 2026; see [the production release record](../../docs/notification-sitewide-2026-12-09.md). No new native binary is required for that server-side release. The Apple review status above is the last observed status from 5 December, not a new review-status check.
