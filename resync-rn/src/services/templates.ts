import AsyncStorage from '@react-native-async-storage/async-storage';
import { googleDocId } from './googleDocs';
import { TemplateChapter, TemplateOutline, base64ToBytes, blobToBase64, parseTemplateOutline, readBase64 } from './wordDoc';

export type { TemplateChapter } from './wordDoc';

/** A school template the user attached, linked or picked from their saved ones. */
export type SchoolTemplate = { name: string; source: 'file' | 'gdocs'; url?: string; chapters: TemplateChapter[] };
export type SavedTemplate = SchoolTemplate & { id: string; savedAt: string };

export type TemplateProblem = 'unreadable' | 'empty' | 'two-column' | 'language';
export type TemplateRead = { status: 'ok'; chapters: TemplateChapter[] } | { status: TemplateProblem };
export type TemplateLinkRead =
  | { status: 'ok'; chapters: TemplateChapter[]; name: string }
  | { status: TemplateProblem | 'invalid' | 'private' | 'missing' | 'unreachable' };

const SAVED_KEY = 'saved_templates';
const MAX_SAVED = 10;
// Google can take over 20 seconds to export a long document
const TIMEOUT_MS = 60000;

// Common short words of English and of the other languages templates turn up in (Filipino, Spanish, French, German, Indonesian)
const ENGLISH = new Set('the of and to in is for on with as by this that are be from or an at it its which their these study'.split(' '));
const OTHER = new Set('ng sa ang mga na ay ito para nang kung hindi siya de la el que y los las del por con una para le les des et est du au und der die das ist nicht mit ein yang dan di untuk dengan ini dari'.split(' '));

/** False when the text is mostly in another script, or its common words are mostly from another language. */
export const isEnglish = (text: string): boolean => {
  let latin = 0;
  let other = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 0xc0 && code <= 0x24f)) latin++;
    // Greek, Cyrillic, Arabic, Indic, Thai, CJK, Hangul and other scripts; punctuation and symbol blocks are skipped
    else if ((code >= 0x370 && code < 0x2000) || (code >= 0x3000 && code < 0xfe00)) other++;
  }
  if (other > (latin + other) * 0.3) return false;
  let english = 0;
  let foreign = 0;
  for (const word of text.toLowerCase().split(/[^a-zà-ÿ]+/)) {
    if (ENGLISH.has(word)) english++;
    else if (OTHER.has(word)) foreign++;
  }
  return foreign < 5 || foreign <= english * 1.5;
};

/** Whether a read template can be used, and its chapters when it can. */
export const checkTemplate = (outline: TemplateOutline): TemplateRead => {
  if (outline.twoColumn) return { status: 'two-column' };
  if (!isEnglish(outline.text)) return { status: 'language' };
  if (!outline.chapters.some((c) => c.sections.length)) return { status: 'empty' };
  return { status: 'ok', chapters: outline.chapters };
};

const readBytes = (bytes: Uint8Array): TemplateRead => {
  try {
    return checkTemplate(parseTemplateOutline(bytes));
  } catch {
    return { status: 'unreadable' };
  }
};

/** Reads a picked Word template. Old .doc files can't be read on the phone. */
export const readTemplateFile = async (file: { name: string; uri: string }): Promise<TemplateRead> => {
  if (!/\.docx$/i.test(file.name)) return { status: 'unreadable' };
  try {
    return readBytes(base64ToBytes(await readBase64(file.uri)));
  } catch {
    return { status: 'unreadable' };
  }
};

/** The document's name from Google's download header, such as filename="Thesis Template.docx". */
const exportName = (disposition: string | null) => {
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? '')?.[1];
  const plain = /filename="([^"]+)"/i.exec(disposition ?? '')?.[1];
  try {
    return (encoded ? decodeURIComponent(encoded) : plain) || null;
  } catch {
    return plain || null;
  }
};

/**
 * Reads a Google Docs template through its Word export, so it gets the same checks as an attached file.
 * Only works for docs shared as "Anyone with the link can view".
 */
export const fetchGoogleTemplate = async (url: string): Promise<TemplateLinkRead> => {
  const id = googleDocId(url);
  if (!id) return { status: 'invalid' };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`https://docs.google.com/document/d/${id}/export?format=docx`, { signal: controller.signal });
    if (res.status === 404) return { status: 'missing' };
    if (res.status === 401 || res.status === 403) return { status: 'private' };
    if (!res.ok) return { status: 'unreachable' };
    if (res.url.includes('accounts.google.com') || (res.headers.get('content-type') || '').includes('text/html')) return { status: 'private' };
    const name = exportName(res.headers.get('content-disposition')) ?? 'Google Docs template';
    const read = readBytes(base64ToBytes(await blobToBase64(await res.blob())));
    return read.status === 'ok' ? { ...read, name } : read;
  } catch {
    return { status: 'unreachable' };
  } finally {
    clearTimeout(timeout);
  }
};

const isSaved = (value: any): value is SavedTemplate =>
  value && typeof value.id === 'string' && typeof value.name === 'string' && Array.isArray(value.chapters);

/** Templates saved on this phone, newest first. */
export const getSavedTemplates = async (): Promise<SavedTemplate[]> => {
  try {
    const list = JSON.parse((await AsyncStorage.getItem(SAVED_KEY)) || '[]');
    return Array.isArray(list) ? list.filter(isSaved) : [];
  } catch {
    return [];
  }
};

/** Saves a template for next time. A template saved again under the same name replaces the older copy. */
export const saveTemplate = async (template: SchoolTemplate): Promise<SavedTemplate[]> => {
  const entry: SavedTemplate = { ...template, id: `${Date.now()}`, savedAt: new Date().toISOString() };
  const list = [entry, ...(await getSavedTemplates()).filter((t) => t.name !== template.name)].slice(0, MAX_SAVED);
  await AsyncStorage.setItem(SAVED_KEY, JSON.stringify(list));
  return list;
};

/** "Saved today", "Saved yesterday" or "Saved Nov 28". */
export const savedLabel = (iso: string, now = new Date()): string => {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const saved = new Date(iso);
  const days = Math.round((day(now) - day(saved)) / 86400000);
  if (days <= 0) return 'Saved today';
  if (days === 1) return 'Saved yesterday';
  return `Saved ${saved.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
};

export const countSections = (chapters: TemplateChapter[]) => chapters.reduce((sum, c) => sum + c.sections.length, 0);

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
