import AsyncStorage from '@react-native-async-storage/async-storage';
import { BackendScanResult, ScanItem } from '../data/scans';
import {
  ScanRunRequest,
  ScanProgress,
  pollScan,
  startScanApi,
  unlockScanApi,
} from './api';

// Each report is its own set of entries: one index entry (the ScanItem without `result`, plus `parts`)
// and its result JSON split into pieces. Android AsyncStorage cannot read back one value over about 2 MB,
// so one list of all reports breaks as soon as it grows.
const INDEX_KEY = 'resync_scans_index_v2';
const PIECE_CHUNK = 500_000;
const OLD_SCANS_KEY = 'resync_stored_scans_v1';
const MIGRATED_KEY = 'resync_scan_storage_v2_done';

type IndexEntry = Omit<ScanItem, 'result'> & { parts: number };

const pieceKey = (id: string, n: number) => `resync_scan_v2:${id}:${n}`;

const pieceKeys = (id: string, from: number, to: number) =>
  Array.from({ length: Math.max(0, to - from) }, (_, i) => pieceKey(id, from + i));

/** Removes the old single-value list once. A failure only means it is tried again on the next storage call. */
async function removeOldListOnce(): Promise<void> {
  try {
    if ((await AsyncStorage.getItem(MIGRATED_KEY)) === '1') return;
    await AsyncStorage.removeItem(OLD_SCANS_KEY);
    await AsyncStorage.setItem(MIGRATED_KEY, '1');
  } catch {}
}

/** Returns [] when nothing is saved yet. Throws when the index cannot be read, so a write never replaces it. */
async function readIndex(): Promise<IndexEntry[]> {
  const raw = await AsyncStorage.getItem(INDEX_KEY);
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('Scan index is not a list');
  return parsed as IndexEntry[];
}

/** Splits JSON text into pieces of at most PIECE_CHUNK characters, never cutting a surrogate pair. */
function splitIntoPieces(text: string): string[] {
  const pieces: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + PIECE_CHUNK, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end -= 1;
    pieces.push(text.slice(start, end));
    start = end;
  }
  return pieces;
}

/** Stores one report's result as pieces and returns how many pieces were written. */
async function writeResult(id: string, result: BackendScanResult | undefined): Promise<number> {
  const pieces = splitIntoPieces(JSON.stringify(result ?? null));
  await AsyncStorage.multiSet(pieces.map((piece, n): [string, string] => [pieceKey(id, n), piece]));
  return pieces.length;
}

async function removePieces(id: string, from: number, to: number): Promise<void> {
  const keys = pieceKeys(id, from, to);
  if (keys.length) await AsyncStorage.multiRemove(keys);
}

function withoutParts(entry: IndexEntry): ScanItem {
  const item: Partial<IndexEntry> = { ...entry };
  delete item.parts;
  return item as ScanItem;
}

function toEntry(item: ScanItem, parts: number): IndexEntry {
  const entry: Partial<ScanItem> = { ...item };
  delete entry.result;
  return { ...(entry as Omit<ScanItem, 'result'>), parts };
}

/** Loads one report with its result. Null when any piece is missing or the text is not valid JSON. */
async function loadItem(entry: IndexEntry): Promise<ScanItem | null> {
  try {
    const { parts } = entry;
    if (!Number.isInteger(parts) || parts < 1) return null;
    const item = withoutParts(entry);
    const texts = (await AsyncStorage.multiGet(pieceKeys(item.id, 0, parts))).map(([, value]) => value);
    if (texts.length !== parts || texts.some((t) => t === null)) return null;
    const result = JSON.parse((texts as string[]).join('')) ?? undefined;
    return { ...item, result };
  } catch {
    return null;
  }
}

export async function getAllScans(): Promise<ScanItem[]> {
  await removeOldListOnce();
  let entries: IndexEntry[];
  try {
    entries = await readIndex();
  } catch {
    return [];
  }
  const items: ScanItem[] = [];
  for (const entry of entries) {
    const item = await loadItem(entry);
    if (item) items.push(item);
  }
  return items;
}

/** One report with its result, or null when it is not saved or cannot be read. */
export async function getScan(id: string): Promise<ScanItem | null> {
  await removeOldListOnce();
  try {
    const entry = (await readIndex()).find((e) => e.id === id);
    return entry ? await loadItem(entry) : null;
  } catch {
    return null;
  }
}

export async function saveNewScan(newScan: ScanItem): Promise<ScanItem[]> {
  await removeOldListOnce();
  const entries = await readIndex();
  const replaced = entries.find((e) => e.id === newScan.id);
  const parts = await writeResult(newScan.id, newScan.result);
  await AsyncStorage.setItem(INDEX_KEY, JSON.stringify([toEntry(newScan, parts), ...entries.filter((e) => e.id !== newScan.id)]));
  if (replaced && replaced.parts > parts) await removePieces(newScan.id, parts, replaced.parts);
  return getAllScans();
}

/** Drops one report from this phone and returns what is left. */
export async function removeScan(id: string): Promise<ScanItem[]> {
  await removeOldListOnce();
  const entries = await readIndex();
  const target = entries.find((e) => e.id === id);
  if (target) {
    await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(entries.filter((e) => e.id !== id)));
    await removePieces(id, 0, target.parts);
  }
  return getAllScans();
}

export async function unlockScan(id: string): Promise<{ scan: ScanItem; charged: boolean }> {
  const { result, unlock } = await unlockScanApi(id);
  await removeOldListOnce();
  const entries = await readIndex();
  const old = entries.find((e) => e.id === id);
  const fresh = scanFromBackend(result);
  if (!old) return { scan: { ...fresh, creditsRemaining: unlock.credits_remaining }, charged: unlock.charged };
  const merged: ScanItem = { ...withoutParts(old), ...fresh, id, creditsRemaining: unlock.credits_remaining };
  const parts = await writeResult(id, merged.result);
  await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(entries.map((e) => (e.id === id ? toEntry(merged, parts) : e))));
  if (old.parts > parts) await removePieces(id, parts, old.parts);
  return { scan: merged, charged: unlock.charged };
}

export { loginApi as loginUser, registerApi as registerUser } from './api';

const PENDING_SCAN_KEY = 'resync_pending_scan_v1';

export interface PendingScan {
  id: string;
  title: string;
  isGoogleDoc: boolean;
}

/** The scan that was running when the app last closed, if it never finished. */
export async function getPendingScan(): Promise<PendingScan | null> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_SCAN_KEY);
    return raw ? (JSON.parse(raw) as PendingScan) : null;
  } catch {
    return null;
  }
}

export const clearPendingScan = () => AsyncStorage.removeItem(PENDING_SCAN_KEY).catch(() => {});

/** Picks up polling for a scan the server may have finished while the app was closed. */
export function resumeScan(id: string, options?: { onStatus?: (progress: ScanProgress) => void }): Promise<BackendScanResult> {
  return pollScan(id, options);
}

export async function executeScan(
  req: ScanRunRequest,
  options?: { onStatus?: (progress: ScanProgress) => void; onStarted?: () => void },
  meta: { title: string; isGoogleDoc: boolean } = { title: 'Manuscript', isGoogleDoc: false },
): Promise<BackendScanResult> {
  const onStarted = (id: string) => {
    AsyncStorage.setItem(PENDING_SCAN_KEY, JSON.stringify({ id, ...meta })).catch(() => {});
    options?.onStarted?.();
  };
  return startScanApi(req, { ...options, onStarted });
}

const displayTitle = (result: BackendScanResult) => {
  const title = result.manuscript_title?.trim();
  const frontMatter = /^(?:table of contents|a\s+(?:capstone|thesis|research|project|dissertation)\b|presented to\b|in partial fulfil+ment|submitted (?:to|in)\b|by\b)/i;
  if (title && (title.match(/\p{L}/gu) ?? []).length >= 4 && !/^https?:\/\/docs\.google\.com\//i.test(title) && !/^(?:i|ii|iii|iv|v|vi|vii|viii|ix|x|xi|xii|xiii|xiv|xv|xvi|xvii|xviii|xix|xx)$/i.test(title) && !frontMatter.test(title)) return title;
  if (/^https?:\/\/docs\.google\.com\//i.test(result.doc_url ?? '')) return 'Google Docs manuscript';
  return result.doc_url?.split(/[\\/]/).pop()?.replace(/\.(docx|pdf|doc)$/i, '') || 'Untitled manuscript';
};

export function scanFromBackend(result: BackendScanResult): ScanItem {
  return {
    id: result.analysis_run_id,
    title: displayTitle(result),
    status: result.score_breakdown?.band || 'Completed',
    date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
    score: result.overall_coherence_score,
    url: result.analysis_run_id,
    unlocked: result.access?.unlocked,
    creditsRemaining: result.credits_remaining,
    result,
  };
}
