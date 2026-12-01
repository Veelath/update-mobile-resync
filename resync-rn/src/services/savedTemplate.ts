// The one template kept on this phone: its headings and, when there was one, the name of its file. The file itself is not kept.
import type { TemplateChapter } from './templateRead';

export const SAVED_TEMPLATE_KEY = 'resync_saved_template';

// Loaded when used, so importing the template step does not touch native storage (screens that never reach it still import it).
const storage = (): typeof import('@react-native-async-storage/async-storage').default => {
  const native = require('@react-native-async-storage/async-storage');
  return native.default ?? native;
};

export interface SavedTemplate {
  chapters: TemplateChapter[];
  savedAt: string;
  /** Set when the headings came from a file that passed looksLikeTemplate. */
  checked: boolean;
  fileName?: string;
}

const isChapter = (value: any): boolean =>
  !!value && typeof value.title === 'string' && Array.isArray(value.sections) && value.sections.every((s: unknown) => typeof s === 'string');

/** The saved template, or null when there is none or it cannot be read. */
export async function readSavedTemplate(): Promise<SavedTemplate | null> {
  try {
    const saved = JSON.parse((await storage().getItem(SAVED_TEMPLATE_KEY)) ?? 'null');
    if (!saved || !Array.isArray(saved.chapters) || !saved.chapters.every(isChapter)) return null;
    return {
      chapters: saved.chapters.map((c: TemplateChapter, i: number) => ({ id: `c${i + 1}`, title: c.title, sections: c.sections })),
      savedAt: typeof saved.savedAt === 'string' ? saved.savedAt : '',
      checked: saved.checked === true,
      ...(typeof saved.fileName === 'string' ? { fileName: saved.fileName } : {}),
    };
  } catch {
    return null;
  }
}

/** Replaces the saved template with these headings. Throws if storage refuses. */
export async function saveTemplate(chapters: TemplateChapter[], fileName?: string): Promise<SavedTemplate> {
  const saved: SavedTemplate = {
    chapters,
    savedAt: new Date().toISOString(),
    checked: true,
    ...(fileName ? { fileName } : {}),
  };
  await storage().setItem(SAVED_TEMPLATE_KEY, JSON.stringify(saved));
  return saved;
}

export async function deleteSavedTemplate(): Promise<void> {
  await storage().removeItem(SAVED_TEMPLATE_KEY);
}
