import { createHash, randomUUID, sign, verify } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';

const [exportDirectory, runtimeVersion, outputDirectory] = process.argv.slice(2);
if (!exportDirectory || !outputDirectory || !/^\d+\.\d+\.\d+-apk\.\d+$/.test(runtimeVersion ?? '')) {
  throw new Error('Usage: node direct-updates/prepare.mjs EXPORT_DIRECTORY RUNTIME OUTPUT_DIRECTORY');
}
const keyPath = process.env.LABBAYK_UPDATE_SIGNING_KEY_FILE;
if (!keyPath) throw new Error('Set LABBAYK_UPDATE_SIGNING_KEY_FILE to the private key path before signing.');

const mime = {
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  ttf: 'font/ttf',
  otf: 'font/otf',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  xml: 'application/xml',
};
const exportRoot = resolve(exportDirectory);
const meta = JSON.parse(await readFile(join(exportRoot, 'metadata.json'), 'utf8'));
const android = meta.fileMetadata?.android;
if (!android || !android.bundle.endsWith('.hbc')) throw new Error('Expected an Android Hermes export.');
const id = randomUUID();
const tag = 'ota-android-' + id;
const assetRoot = 'https://github.com/hasan-99/LABBAYK/releases/download/' + tag;
const assetDirectory = join(outputDirectory, 'files');
await mkdir(assetDirectory, { recursive: false });
const upload = new Set();

async function asset(path, ext) {
  const fullPath = resolve(exportRoot, path);
  if (relative(exportRoot, fullPath).startsWith('..')) throw new Error('Invalid asset path');
  const bytes = await readFile(fullPath);
  const digest = createHash('sha256').update(bytes).digest();
  const key = ext ? basename(path) : createHash('md5').update(bytes).digest('hex');
  if (!/^[a-f0-9]{32,64}$/.test(key) || (ext && !/^[a-z0-9]+$/.test(ext))) {
    throw new Error('Unexpected Metro asset key or extension');
  }
  const name = digest.toString('hex') + '.' + (ext || 'hbc');
  if (!upload.has(name)) await copyFile(fullPath, join(assetDirectory, name));
  upload.add(name);
  return {
    key,
    hash: digest.toString('base64url'),
    contentType: ext ? (mime[ext] ?? 'application/octet-stream') : 'application/javascript',
    ...(ext ? { fileExtension: '.' + ext } : {}),
    url: assetRoot + '/' + name,
  };
}

const expoClient = JSON.parse(await readFile(join(exportRoot, 'public-config.json'), 'utf8'));
if (expoClient.runtimeVersion !== runtimeVersion) throw new Error('Export runtime mismatch');
// Native request headers do not need to be distributed with the manifest.
delete expoClient.updates?.requestHeaders;
const manifest = JSON.stringify({
  id,
  createdAt: new Date().toISOString(),
  runtimeVersion,
  launchAsset: await asset(android.bundle),
  assets: await Promise.all(android.assets.map(({ path, ext }) => asset(path, ext))),
  metadata: {},
  extra: { expoClient },
});
const signature = sign('RSA-SHA256', Buffer.from(manifest), await readFile(keyPath)).toString('base64');
const certificate = await readFile(new URL('./certificate.pem', import.meta.url));
if (!verify('RSA-SHA256', Buffer.from(manifest), certificate, Buffer.from(signature, 'base64'))) {
  throw new Error('Signing key and APK certificate do not match.');
}
await writeFile(join(outputDirectory, 'envelope.json'), JSON.stringify({ manifest, signature }));
await writeFile(join(outputDirectory, 'tag.txt'), tag + '\n');
console.log(`${tag}: signed Android manifest and ${upload.size} files for ${runtimeVersion}`);
