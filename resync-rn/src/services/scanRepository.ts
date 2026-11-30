import AsyncStorage from '@react-native-async-storage/async-storage';
import { BackendScanResult, ScanItem } from '../data/scans';
import {
  ScanRunRequest,
  ScanProgress,
  pollScan,
  startScanApi,
  unlockScanApi,
} from './api';

// Each report is stored as an index entry (the ScanItem without `result`, plus `parts` and `gen`) and its result
// JSON split into pieces. Every write of a report uses a new `gen`, so a write never overwrites pieces that
// another index entry still points to. Android AsyncStorage cannot read back one value over about 2 MB.
const INDEX_KEY = 'resync_scans_index_v2';
const PIECE_PREFIX = 'resync_scan_v2:';
const PIECE_CHUNK = 500_000;
const OLD_SCANS_KEY = 'resync_stored_scans_v1';
const MIGRATED_KEY = 'resync_scan_storage_v2_done';

/** `gen` is missing on entries written before generations existed; their pieces use the older key format. */
type IndexEntry = Omit<ScanItem, 'result'> & { parts: number; gen?: string };

const newGen = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const pieceKey = (id: string, gen: string | undefined, n: number) =>
  gen ? `${PIECE_PREFIX}${id}:${gen}:${n}` : `${PIECE_PREFIX}${id}:${n}`;

const pieceKeys = (id: string, gen: string | undefined, from: number, to: number) =>
  Array.from({ length: Math.max(0, to - from) }, (_, i) => pieceKey(id, gen, from + i));

/** Removes the old single-value list once. A failure only means it is tried again on the next storage call. */
async function removeOldListOnce(): Promise<void> {
  try {
    if ((await AsyncStorage.getItem(MIGRATED_KEY)) === '1') return;
    await AsyncStorage.removeItem(OLD_SCANS_KEY);
    await AsyncStorage.setItem(MIGRATED_KEY, '1');
  } catch {}
}

const isEntry = (e: unknown): e is IndexEntry => {
  if (!e || typeof e !== 'object') return false;
  const { id, parts, gen } = e as Partial<IndexEntry>;
  return typeof id === 'string' && Number.isInteger(parts) && (parts as number) >= 1 && (gen === undefined || typeof gen === 'string');
};

/**
 * Reads the index. Nothing saved gives []. A storage error throws, so nothing is written over the index.
 * Text that is not a list counts as an empty index; malformed entries are dropped. `damaged` tells the next write to clean up.
 */
async function readIndex(): Promise<{ entries: IndexEntry[]; damaged: boolean }> {
  const raw = await AsyncStorage.getItem(INDEX_KEY);
  if (!raw) return { entries: [], damaged: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { entries: [], damaged: true };
  }
  if (!Array.isArray(parsed)) return { entries: [], damaged: true };
  const entries = parsed.filter(isEntry);
  return { entries, damaged: entries.length !== parsed.length };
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

/** Stores one generation of a report's result as pieces and returns how many pieces were written. */
async function writeResult(id: string, gen: string, result: BackendScanResult | undefined): Promise<number> {
  const pieces = splitIntoPieces(JSON.stringify(result ?? null));
  await AsyncStorage.multiSet(pieces.map((piece, n): [string, string] => [pieceKey(id, gen, n), piece]));
  return pieces.length;
}

async function removeEntryPieces(entry: IndexEntry): Promise<void> {
  const keys = pieceKeys(entry.id, entry.gen, 0, entry.parts);
  if (keys.length) await AsyncStorage.multiRemove(keys);
}

/** Deletes every piece key that no index entry references. */
async function removeUnreferencedPieces(entries: IndexEntry[]): Promise<void> {
  const referenced = new Set(entries.flatMap((e) => pieceKeys(e.id, e.gen, 0, e.parts)));
  const orphans = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(PIECE_PREFIX) && !referenced.has(k));
  if (orphans.length) await AsyncStorage.multiRemove(orphans);
}

/**
 * Writes the index that now points at `fresh`. If that write fails, `fresh`'s pieces are unreferenced,
 * so they are removed and the error is rethrown; the previous generation is still intact.
 */
async function writeIndex(next: IndexEntry[], fresh: IndexEntry): Promise<void> {
  try {
    await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(next));
  } catch (error) {
    await removeEntryPieces(fresh).catch(() => {});
    throw error;
  }
}

function withoutParts(entry: IndexEntry): ScanItem {
  const item: Partial<IndexEntry> = { ...entry };
  delete item.parts;
  delete item.gen;
  return item as ScanItem;
}

function toEntry(item: ScanItem, parts: number, gen: string): IndexEntry {
  const entry: Partial<ScanItem> = { ...item };
  delete entry.result;
  return { ...(entry as Omit<ScanItem, 'result'>), parts, gen };
}

/** Loads one report with its result. Null when any piece is missing or the text is not valid JSON. */
async function loadItem(entry: IndexEntry): Promise<ScanItem | null> {
  try {
    const texts = (await AsyncStorage.multiGet(pieceKeys(entry.id, entry.gen, 0, entry.parts))).map(([, value]) => value);
    if (texts.length !== entry.parts || texts.some((t) => t === null)) return null;
    const result = JSON.parse((texts as string[]).join('')) ?? undefined;
    return { ...withoutParts(entry), result };
  } catch {
    return null;
  }
}

export async function getAllScans(): Promise<ScanItem[]> {
  await removeOldListOnce();
  let entries: IndexEntry[];
  try {
    ({ entries } = await readIndex());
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
    const entry = (await readIndex()).entries.find((e) => e.id === id);
    return entry ? await loadItem(entry) : null;
  } catch {
    return null;
  }
}

export async function saveNewScan(newScan: ScanItem): Promise<ScanItem[]> {
  await removeOldListOnce();
  const { entries, damaged } = await readIndex();
  const replaced = entries.find((e) => e.id === newScan.id);
  const gen = newGen();
  const parts = await writeResult(newScan.id, gen, newScan.result);
  const fresh = toEntry(newScan, parts, gen);
  const next = [fresh, ...entries.filter((e) => e.id !== newScan.id)];
  await writeIndex(next, fresh);
  // The save is committed; cleanup failing here must not fail it.
  if (replaced) await removeEntryPieces(replaced).catch(() => {});
  if (damaged) await removeUnreferencedPieces(next).catch(() => {});
  return getAllScans();
}

/** Drops one report from this phone and returns what is left. */
export async function removeScan(id: string): Promise<ScanItem[]> {
  await removeOldListOnce();
  const { entries } = await readIndex();
  const target = entries.find((e) => e.id === id);
  if (target) {
    await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(entries.filter((e) => e.id !== id)));
    await removeEntryPieces(target).catch(() => {});
  }
  return getAllScans();
}

export async function unlockScan(id: string): Promise<{ scan: ScanItem; charged: boolean }> {
  const { result, unlock } = await unlockScanApi(id);
  await removeOldListOnce();
  const { entries } = await readIndex();
  const old = entries.find((e) => e.id === id);
  const fresh = scanFromBackend(result);
  if (!old) return { scan: { ...fresh, creditsRemaining: unlock.credits_remaining }, charged: unlock.charged };
  const merged: ScanItem = { ...withoutParts(old), ...fresh, id, creditsRemaining: unlock.credits_remaining };
  const gen = newGen();
  const parts = await writeResult(id, gen, merged.result);
  const entry = toEntry(merged, parts, gen);
  await writeIndex(entries.map((e) => (e.id === id ? entry : e)), entry);
  await removeEntryPieces(old).catch(() => {});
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
