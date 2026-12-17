import { execFileSync } from 'node:child_process';
import { createHash, verify } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const [directory, commit] = process.argv.slice(2);
if (!directory || !/^[a-f0-9]{40}$/.test(commit ?? '')) {
  throw new Error('Usage: node direct-updates/publish.mjs SIGNED_DIRECTORY SOURCE_COMMIT_SHA');
}
const repository = 'hasan-99/LABBAYK';
const branch = 'labbayk-android-ota';
const envelopeText = await readFile(join(directory, 'envelope.json'), 'utf8');
const { manifest, signature } = JSON.parse(envelopeText);
const data = JSON.parse(manifest);
const cert = await readFile(new URL('./certificate.pem', import.meta.url));
if (!/^\d+\.\d+\.\d+-apk\.\d+$/.test(data.runtimeVersion) ||
    !/^[a-f0-9-]{36}$/.test(data.id) ||
    !verify('RSA-SHA256', Buffer.from(manifest), cert, Buffer.from(signature, 'base64'))) {
  throw new Error('Invalid update metadata or signature.');
}
const tag = 'ota-android-' + data.id;
const prefix = `https://github.com/${repository}/releases/download/${tag}/`;
const files = await readdir(join(directory, 'files'));
const assets = new Map([data.launchAsset, ...data.assets].map(asset => [asset.url, asset.hash]));
function gh(args, input) {
  return execFileSync('gh', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
}
if (files.length !== assets.size || files.some(name => !assets.has(prefix + name))) {
  throw new Error('Signed manifest and upload files do not match.');
}
const contents = `repos/${repository}/contents/android/${data.runtimeVersion}.json`;
let current;
try {
  current = JSON.parse(gh(['api', `${contents}?ref=${branch}`]));
} catch (error) {
  if (!String(error.stderr).includes('HTTP 404')) throw error;
}
if (current) {
  const prior = JSON.parse(Buffer.from(current.content, 'base64').toString());
  if (JSON.parse(prior.manifest).createdAt >= data.createdAt) {
    throw new Error('A newer or identical update is already published.');
  }
}
try {
  gh(['release', 'view', tag, '--repo', repository]);
} catch (error) {
  if (!String(error.stderr).includes('release not found')) throw error;
  gh(['release', 'create', tag, '--repo', repository, '--prerelease', '--latest=false',
    '--title', 'LABBAYK Android OTA ' + data.runtimeVersion,
    '--notes', 'Signed assets for the direct Android APK.',
    '--target', commit, ...files.map(name => join(directory, 'files', name))]);
}
const published = JSON.parse(gh(['api', `repos/${repository}/releases/tags/${tag}`]));
for (const [url, expectedHash] of assets) {
  const name = url.slice(prefix.length);
  const remoteAsset = published.assets.find(item => item.name === name && item.state === 'uploaded');
  const expectedDigest = 'sha256:' + Buffer.from(expectedHash, 'base64url').toString('hex');
  if (remoteAsset?.digest !== expectedDigest) {
    throw new Error('Missing or mismatched release file: ' + name);
  }
  const linkCheck = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(20000) });
  if (!linkCheck.ok) throw new Error('Public release file is unavailable: ' + name);
}
const write = {
  branch,
  message: 'Publish LABBAYK Android OTA ' + data.id,
  content: Buffer.from(envelopeText).toString('base64'),
  ...(current ? { sha: current.sha } : {}),
};
gh(['api', contents, '--method', 'PUT', '--input', '-'], JSON.stringify(write));
console.log('Published Android OTA', data.runtimeVersion, data.id);
