import { describe, expect, it, jest } from '@jest/globals';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { slimDocxBytes, slimWordFile } from '../src/services/slimDocx';

// Local files by path. readStream hands them out in chunks, as the native module does, each encoded on its own.
const mockFiles: Record<string, Uint8Array> = {};
jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: {
    fs: {
      dirs: { CacheDir: '/cache' },
      writeFile: jest.fn(async () => undefined),
      stat: jest.fn(async (path: string) => ({ size: mockFiles[path].length })),
      readStream: jest.fn(async (path: string, _encoding: string, bufferSize: number) => {
        const bytes = mockFiles[path];
        const on: Record<string, (value?: any) => void> = {};
        const open = () => setTimeout(() => {
          for (let at = 0; at < bytes.length; at += bufferSize) on.data(Buffer.from(bytes.subarray(at, at + bufferSize)).toString('base64'));
          on.end();
        }, 0);
        return { open, onData: (fn: any) => { on.data = fn; }, onError: (fn: any) => { on.error = fn; }, onEnd: (fn: any) => { on.end = fn; } };
      }),
    },
  },
}), { virtual: true });

// Pseudo-random bytes: a picture does not shrink when zipped, so the size drop comes from the swap
const picture = (size: number, seed: number) => {
  // xorshift: the bytes look random, so a zipped picture stays about its own size
  const bytes = new Uint8Array(size);
  let x = seed;
  for (let i = 0; i < size; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; bytes[i] = x & 255; }
  return bytes;
};

const paragraphs = (words: number) => {
  const text = Array.from({ length: words }, (_, i) => `word${i}`).join(' ');
  return `<w:p><w:r><w:t>${text}</w:t></w:r></w:p><w:p><w:r><w:t>Final line.</w:t></w:r></w:p>`;
};

const docx = (words: number, pictures: Record<string, Uint8Array>) => zipSync({
  '[Content_Types].xml': strToU8('<Types/>'),
  'word/document.xml': strToU8(`<w:document><w:body>${paragraphs(words)}</w:body></w:document>`),
  ...pictures,
}, { level: 6 });

const pictureNames = (bytes: Uint8Array) =>
  Object.keys(unzipSync(bytes, { filter: (f) => /^word\/media\//.test(f.name) }));

describe('slimDocxBytes', () => {
  it('shrinks a picture-heavy document and keeps its text', () => {
    const original = docx(300, {
      'word/media/a.png': picture(300_000, 1),
      'word/media/b.jpeg': picture(300_000, 2),
      'word/media/c.png': picture(300_000, 3),
    });
    const slim = slimDocxBytes(original);
    expect(slim).not.toBeNull();
    expect(slim!.length).toBeLessThan(original.length / 2);
    const before = unzipSync(original);
    const after = unzipSync(slim!);
    expect(strFromU8(after['word/document.xml'])).toBe(strFromU8(before['word/document.xml']));
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
    // Text-rich files are not picture-only, so every picture becomes the placeholder
    for (const name of pictureNames(slim!)) expect(after[name].length).toBeLessThan(100);
  });

  it('keeps the largest pictures of a document that is only pictures', () => {
    const pictures: Record<string, Uint8Array> = {};
    for (let i = 0; i < 6; i++) pictures[`word/media/p${i}.png`] = picture(100_000 + i * 1000, i + 10);
    const original = docx(5, pictures);
    const after = unzipSync(slimDocxBytes(original)!);
    const kept = Object.keys(after).filter((n) => /^word\/media\//.test(n) && after[n].length > 100);
    expect(kept.sort()).toEqual(['word/media/p2.png', 'word/media/p3.png', 'word/media/p4.png', 'word/media/p5.png']);
  });

  it('removes every picture when asked to (templates)', () => {
    const original = docx(300, { 'word/media/a.png': picture(200_000, 4) });
    const after = unzipSync(slimDocxBytes(original, true)!);
    expect(after['word/media/a.png'].length).toBeLessThan(100);
  });

  it('returns null for a file with no pictures, or one that does not get smaller', () => {
    expect(slimDocxBytes(docx(300, {}))).toBeNull();
    expect(slimDocxBytes(docx(300, { 'word/media/a.png': new Uint8Array(4) }))).toBeNull();
  });

  it('returns null for bytes that are not a zip (fallback to the original)', () => {
    expect(slimDocxBytes(strToU8('not a word file'))).toBeNull();
  });
});

describe('slimWordFile', () => {
  it('leaves a small file untouched without reading it', async () => {
    const file = { name: 'a.docx', uri: 'file:///x.docx', type: 'x', sizeMb: 0.2 };
    expect(await slimWordFile(file)).toBe(file);
  });

  it('shrinks a large local copy read in chunks, without one big base64 read', async () => {
    const original = docx(300, { 'word/media/a.png': picture(3_000_000, 7) });
    mockFiles['/cache/my thesis.docx'] = original;
    const file = { name: 'picked.docx', uri: 'file:///cache/my%20thesis.docx', type: 'x', sizeMb: 3 };
    const slim = await slimWordFile(file);
    const RNBU = require('react-native-blob-util').default;
    expect(RNBU.fs.readStream).toHaveBeenCalledWith('/cache/my thesis.docx', 'base64', 3 * 256 * 1024);
    expect(slim.uri).toMatch(/^file:\/\/\/cache\/slim-/);
    expect(slim.sizeMb).toBeLessThan(1);
    // The written file is the slimmed document: same text, pictures gone
    const written = Buffer.from(RNBU.fs.writeFile.mock.calls[0][1] as string, 'base64');
    const after = unzipSync(new Uint8Array(written));
    expect(strFromU8(after['word/document.xml'])).toBe(strFromU8(unzipSync(original)['word/document.xml']));
    expect(after['word/media/a.png'].length).toBeLessThan(100);
  });

  it('falls back to the picked file when it cannot be read', async () => {
    const file = { name: 'a.docx', uri: 'content://nowhere/a.docx', type: 'x', sizeMb: 5 };
    expect(await slimWordFile(file)).toBe(file);
  });
});
