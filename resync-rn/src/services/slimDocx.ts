import { strFromU8, unzipSync, zipSync } from 'fflate';
import { base64ToBytes, paragraphText, readWordBytes } from './wordDoc';

// Port of the website's src/lib/slimDocx.ts: pictures are swapped for a tiny placeholder, the text and layout stay.
// A 1x1 transparent PNG. Pictures are not scored (only the writing is compared), but the file still has to point at something.
const PLACEHOLDER_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const WORTH_SLIMMING = 1_000_000;
// A file with almost no text is made of its pictures (a scan or handwriting). The server looks at a few of them to say
// which, so the largest ones are kept. The three limits match services/paper_check.py and services/page_check.py.
const PICTURE_DOCUMENT_WORDS = 200;
const KEPT_PICTURES = 4;
const KEPT_BYTES = 8 * 1024 * 1024;
const MEDIA = /^word\/media\//i;
const PICTURE = /\.(png|jpe?g|webp)$/i;
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** The word/media pictures of a .docx, read from its zip directory only (no picture is inflated here). */
const listPictures = (bytes: Uint8Array) => {
  const pictures: { name: string; size: number }[] = [];
  unzipSync(bytes, {
    filter: (f) => {
      if (MEDIA.test(f.name) && !f.name.endsWith('/')) pictures.push({ name: f.name, size: f.originalSize });
      return false;
    },
  });
  return pictures;
};

/** The pictures of a file that is only pictures: the largest few, within a byte budget. Any other file keeps none. */
const picturesToKeep = (bytes: Uint8Array, pictures: { name: string; size: number }[]): Set<string> => {
  const keep = new Set<string>();
  const xml = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' })['word/document.xml'];
  if (!xml) return keep;
  let words = 0;
  for (const paragraph of strFromU8(xml, true).split('</w:p>')) {
    words += paragraphText(paragraph).split(/\s+/).filter(Boolean).length;
    if (words >= PICTURE_DOCUMENT_WORDS) return keep;
  }
  let total = 0;
  for (const { name, size } of pictures.filter((p) => PICTURE.test(p.name)).sort((a, b) => b.size - a.size)) {
    if (keep.size === KEPT_PICTURES || total + size > KEPT_BYTES) continue;
    keep.add(name);
    total += size;
  }
  return keep;
};

/**
 * The new bytes of a .docx with its pictures swapped for placeholders, or null when it should be sent as it is: it has
 * no pictures, the result is not smaller, or it cannot be read. `everyPicture` removes all of them (a template, of which
 * only the writing is read), and otherwise a file that is only pictures keeps a few of them.
 */
export const slimDocxBytes = (bytes: Uint8Array, everyPicture = false): Uint8Array | null => {
  try {
    const pictures = listPictures(bytes);
    if (!pictures.length) return null;
    const keep = everyPicture ? new Set<string>() : picturesToKeep(bytes, pictures);
    const kept = keep.size ? unzipSync(bytes, { filter: (f) => keep.has(f.name) }) : {};
    const rest = unzipSync(bytes, { filter: (f) => !MEDIA.test(f.name) });
    const entries: Record<string, Uint8Array> = { ...rest, ...kept };
    const placeholder = base64ToBytes(PLACEHOLDER_BASE64);
    for (const { name } of pictures) if (!keep.has(name)) entries[name] = placeholder;
    const out = zipSync(entries, { level: 1 });
    return out.length >= bytes.length ? null : out;
  } catch {
    return null;
  }
};

const bytesToBase64 = (bytes: Uint8Array): string => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = BASE64[(n >> 18) & 63] + BASE64[(n >> 12) & 63]
      + (i + 1 < bytes.length ? BASE64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? BASE64[n & 63] : '=');
    out += chars;
  }
  return out;
};

export type WordPick = { name: string; sizeMb: number; uri: string; type: string };

/**
 * A picked Word file with its pictures removed, written to the cache. Any failure, or a file that does not shrink,
 * returns the picked file itself so a scan is never blocked by shrinking.
 */
export const slimWordFile = async <T extends WordPick>(file: T, everyPicture = false): Promise<T> => {
  if (!/\.docx$/i.test(file.name)) return file;
  if (!everyPicture && file.sizeMb * 1024 * 1024 < WORTH_SLIMMING) return file;
  try {
    const slim = slimDocxBytes(await readWordBytes(file.uri), everyPicture);
    if (!slim) return file;
    // Loaded when needed, as the picker is: the native module is not touched by screens that only read pictures
    const ReactNativeBlobUtil = require('react-native-blob-util').default;
    const path = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/slim-${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
    await ReactNativeBlobUtil.fs.writeFile(path, bytesToBase64(slim), 'base64');
    return { ...file, uri: `file://${path}`, sizeMb: slim.length / (1024 * 1024) };
  } catch (e: any) {
    // Only the error is logged, never the file's contents
    console.warn('slimWordFile failed', e?.message ?? e);
    return file;
  }
};
