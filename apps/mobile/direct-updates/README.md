# Direct Android APK

The `direct-apk` EAS build profile produces the Android package used by the printed QR code. It keeps all four Android ABIs, compresses native libraries and the bundled JavaScript, and uses the existing Android release keystore. The Play Store and iOS continue to use their existing profiles and update channels.

## Build and installation

Provide `LABBAYK_UPDATE_ANON_KEY` (the project's public legacy anon JWT) to the CLI and the production build environment. Use the existing production public application environment as usual.

```sh
npx eas-cli@28.5.0 build --platform android --profile direct-apk --freeze-credentials
```

Check the APK signature against the currently distributed APK, check the increasing Android version code, and install it over the previous APK on a test phone. Check startup without network, then check one signed OTA before replacing the QR download. Keep the previous release as a fallback.

Upload the approved APK as `LABBAYK.apk` to a new stable GitHub Release and mark it latest so the printed QR continues to use the same URL. OTA asset releases are prereleases and must never be marked latest.

## Publish a compatible OTA

Only use this procedure for JavaScript and asset updates that are compatible with the Android binary for the selected runtime. Rebuild the APK and bump the direct runtime suffix for any native changes that leave the app version unchanged. The source commit used below must already be on GitHub.

Use the same production public environment and keep the private OTA signing key in a private file outside the repository. Never include it in the JS export, APK, update payload, or a release. The public certificate checked into this directory must match it.

```sh
export LABBAYK_DIRECT_APK=1
work=$(mktemp -d)
mkdir "$work/signed"
pnpm exec expo export --platform android --output-dir "$work/export"
pnpm exec expo config --type public --json > "$work/export/public-config.json"
runtime=$(node -p "require('$work/export/public-config.json').runtimeVersion")
node direct-updates/prepare.mjs "$work/export" "$runtime" "$work/signed"
node direct-updates/publish.mjs "$work/signed" "$(git rev-parse HEAD)"
```

The publishing script uploads immutable, content-addressed assets to a prerelease, checks the uploaded hashes and public links, and advances the signed manifest on the `labbayk-android-ota` branch only after those checks pass. The Supabase function serves the manifest. Android verifies the manifest signature and file hashes. If no compatible update is available, the installed app starts with its existing bundle. To roll back a faulty update, sign and publish a new manifest from the last known good compatible source commit.

The download from GitHub does not consume EAS Update quota. Supabase function invocations still follow the project's plan. Certificate rotation and native changes require a new APK, and the previous public certificate should remain supported until older clients are retired.
