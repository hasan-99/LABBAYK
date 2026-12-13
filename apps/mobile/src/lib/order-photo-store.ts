import { Platform } from 'react-native';

/**
 * Keeps the photos attached to an unsent order in the app's own documents folder, so closing the
 * app (or the system killing it on a low-memory phone) no longer asks the customer to pick them
 * again. The draft already remembers each photo's id and type; this only keeps the file itself.
 *
 * expo-file-system ships inside every build of this app (it is part of Expo itself). If it still
 * cannot be loaded, everything here quietly does nothing and the app behaves exactly as before.
 */
type FileSystem = typeof import('expo-file-system');
let fileSystem: FileSystem | null | undefined;
const load = (): FileSystem | null => {
  if (fileSystem !== undefined) return fileSystem;
  if (Platform.OS === 'web') { fileSystem = null; return null; }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    fileSystem = require('expo-file-system') as FileSystem;
  } catch {
    fileSystem = null;
  }
  return fileSystem;
};

const safeName = (value: string) => value.replace(/[^a-zA-Z0-9-]/g, '');
const folder = (fs: FileSystem, userId: string) => new fs.Directory(fs.Paths.document, 'order-photos', safeName(userId));

/** Copies a picked photo into the documents folder; returns the kept file's address, or null. */
export async function keepOrderPhoto(userId: string, id: string, extension: string, uri: string): Promise<string | null> {
  const fs = load();
  if (!fs || !uri) return null;
  try {
    const directory = folder(fs, userId);
    if (!directory.exists) directory.create({ intermediates: true });
    const target = new fs.File(directory, `${safeName(id)}.${safeName(extension)}`);
    if (target.exists) target.delete();
    await new fs.File(uri).copy(target);
    return target.exists ? target.uri : null;
  } catch {
    return null;
  }
}

/** The kept file for a photo of the saved draft, if it is still there. */
export function findKeptOrderPhoto(userId: string, id: string, extension: string): string | null {
  const fs = load();
  if (!fs) return null;
  try {
    const file = new fs.File(folder(fs, userId), `${safeName(id)}.${safeName(extension)}`);
    return file.exists ? file.uri : null;
  } catch {
    return null;
  }
}

/** Removes one kept photo (it was taken off the order). */
export function forgetKeptOrderPhoto(userId: string, id: string, extension: string) {
  const fs = load();
  if (!fs) return;
  try {
    const file = new fs.File(folder(fs, userId), `${safeName(id)}.${safeName(extension)}`);
    if (file.exists) file.delete();
  } catch { /* nothing to clean */ }
}

/** Removes every kept photo of this account (order sent, or signed out). */
export function forgetKeptOrderPhotos(userId: string) {
  const fs = load();
  if (!fs) return;
  try {
    const directory = folder(fs, userId);
    if (directory.exists) directory.delete();
  } catch { /* nothing to clean */ }
}
