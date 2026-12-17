
# LABBAYK Android downloads

Static GitHub Pages entry point for the public APK and the owner publishing tools. The public download links directly to the latest stable release asset named `LABBAYK.apk`. Printed QR codes can continue using that existing direct URL.

GitHub Pages serves the links and instructions. The private LABBAYK publisher owns upload, APK verification, and release promotion. Keep all GitHub access tokens out of this repository and out of the public page.

## Direct download without the release file servers

`download/index.html` fetches the APK from this same site as small gzip pieces in `download/apk-<build>/`
(the release file servers do not open on every network), unpacks them on the phone and saves `LABBAYK.apk`.
The saved file is byte-for-byte the released APK.

To publish a new build:

```
gzip -9 -c LABBAYK.apk > LABBAYK.apk.gz
mkdir download/apk-<build> && split -b 524288 -d -a 3 LABBAYK.apk.gz download/apk-<build>/
```

Then update the `REL` line in `download/index.html`: `dir`, `parts` (number of files), `packed` (size of the
.gz), `size` (size of the APK) and `keep` (any new name), and delete the previous `apk-<build>` folder.
