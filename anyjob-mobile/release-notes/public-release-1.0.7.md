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
- Artifacts are being built; download paths, hashes and validation results will be added after completion.
- No Google Play upload or rollout has been started. The user reports that Play Console document verification is pending.
- EAS does not yet have a Google Play submission service account assigned. This does not prevent building the files or manually uploading the AAB through Play Console after account setup.

## Validation limits

The existing regression, TypeScript and bundle verification is recorded in [the build 13 notes](1.0.7-build-13.md). This release step changes Android build profiles and store metadata, not application behavior. Physical-device push delivery and live payment settlement have not been independently verified. The separate web referral/backend payment changes and four new database migrations remain undeployed; uploading mobile binaries does not deploy them.
