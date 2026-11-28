import AsyncStorage from '@react-native-async-storage/async-storage';
import { BackendScanResult, ScanItem } from '../data/scans';
import {
  ScanRunRequest,
  ScanProgress,
  pollScan,
  startScanApi,
  unlockScanApi,
} from './api';

const SCANS_STORAGE_KEY = 'resync_stored_scans_v1';

export async function getAllScans(): Promise<ScanItem[]> {
  try {
    const raw = await AsyncStorage.getItem(SCANS_STORAGE_KEY);
    if (raw) {
      const parsed: ScanItem[] = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {}
  return [];
}

export async function saveNewScan(newScan: ScanItem): Promise<ScanItem[]> {
  const current = await getAllScans();
  const updated = [newScan, ...current];
  await AsyncStorage.setItem(SCANS_STORAGE_KEY, JSON.stringify(updated));
  return updated;
}

/** Drops one report from this phone and returns what is left. */
export async function removeScan(id: string): Promise<ScanItem[]> {
  const remaining = (await getAllScans()).filter((s) => s.id !== id);
  await AsyncStorage.setItem(SCANS_STORAGE_KEY, JSON.stringify(remaining));
  return remaining;
}

export async function unlockScan(id: string): Promise<{ scan: ScanItem; charged: boolean }> {
  const { result, unlock } = await unlockScanApi(id);
  const current = await getAllScans();
  const updatedScan = scanFromBackend(result);
  const updated = current.map((s) => (s.id === id ? { ...s, ...updatedScan, creditsRemaining: unlock.credits_remaining } : s));
  await AsyncStorage.setItem(SCANS_STORAGE_KEY, JSON.stringify(updated));
  return { scan: updated.find((s) => s.id === id)!, charged: unlock.charged };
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
