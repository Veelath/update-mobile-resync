import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// The live report on screen. If the app is killed while it is open, the report cannot be deleted on the spot, so it is
// remembered here. At the next start it is deleted, unless the person comes back within QUICK_RETURN_MS (then it reopens).
const KEY = 'resync_open_report_v1';
export const QUICK_RETURN_MS = 30 * 60 * 1000;

export type OpenReport = { id: string; userId: string; seenAt: number };
export type LeftoverDecision = 'none' | 'reopen' | 'delete' | 'other-account';

/** Saves the open report. Storage errors are ignored: the report is still deleted when it is left normally. */
export async function rememberOpenReport(id: string, userId: string, now: number): Promise<void> {
  try {
    const saved: OpenReport = { id, userId, seenAt: now };
    await AsyncStorage.setItem(KEY, JSON.stringify(saved));
  } catch {}
}

/** Records that the open report was still on screen at `now`. Does nothing when no report is remembered. */
export async function touchOpenReport(now: number): Promise<void> {
  try {
    const saved = await loadOpenReport();
    if (saved) await AsyncStorage.setItem(KEY, JSON.stringify({ ...saved, seenAt: now }));
  } catch {}
}

export async function forgetOpenReport(): Promise<void> {
  try {
    await AsyncStorage.removeItem(KEY);
  } catch {}
}

/** The remembered report, or null when none is saved or the saved text is not one. */
export async function loadOpenReport(): Promise<OpenReport | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OpenReport> | null;
    if (typeof parsed?.id !== 'string' || typeof parsed.userId !== 'string' || typeof parsed.seenAt !== 'number') return null;
    return { id: parsed.id, userId: parsed.userId, seenAt: parsed.seenAt };
  } catch {
    return null;
  }
}

/** The signed-in user's id, or null when there is no session. */
export async function signedInUserId(): Promise<string | null> {
  try {
    // Loaded on demand so that screens and tests that never sign in do not load the Supabase client.
    const { supabase } = require('./supabase') as typeof import('./supabase');
    const { data } = await supabase.auth.getSession();
    return data.session?.user.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Remembers a live report while it is on screen: saved with the signed-in user, seenAt refreshed every minute and
 * when the app goes to the background. Returns the function that stops it.
 */
export function watchOpenReport(id: string): () => void {
  let active = true;
  void signedInUserId().then((userId) => {
    if (userId && active) void rememberOpenReport(id, userId, Date.now());
  });
  const timer = setInterval(() => void touchOpenReport(Date.now()), 60 * 1000);
  const subscription = AppState.addEventListener('change', (state) => {
    if (state === 'background' || state === 'inactive') void touchOpenReport(Date.now());
  });
  return () => {
    active = false;
    clearInterval(timer);
    subscription.remove();
  };
}

export function decideLeftover(saved: OpenReport | null, currentUserId: string | null, now: number): LeftoverDecision {
  if (!saved) return 'none';
  if (saved.userId !== currentUserId) return 'other-account';
  return now - saved.seenAt < QUICK_RETURN_MS ? 'reopen' : 'delete';
}

export interface LeftoverDeps {
  now: number;
  currentUserId: string | null;
  loadMarker: () => Promise<OpenReport | null>;
  forgetMarker: () => Promise<void>;
  discardScanApi: (id: string) => Promise<boolean>;
  removeScan: (id: string) => Promise<unknown>;
  /** The report being opened right now (for example from a notification): it is never deleted, as on the website. */
  openingId?: string | null;
}

let leftoverChecked = false;

/**
 * Handles a report left open at the last exit. Runs once per app process. Returns the id to reopen, or null.
 * A delete that the server does not confirm keeps the marker and the phone copy, so the next start tries again.
 * Never throws.
 */
export async function handleLeftoverReport(deps: LeftoverDeps): Promise<string | null> {
  if (leftoverChecked) return null;
  leftoverChecked = true;
  try {
    const saved = await deps.loadMarker();
    const decision = decideLeftover(saved, deps.currentUserId, deps.now);
    if (!saved || decision === 'none' || decision === 'other-account') return null;
    if (deps.openingId && saved.id === deps.openingId) return null;   // the person is opening this report now: keep it
    if (decision === 'reopen') return saved.id;
    if (!(await deps.discardScanApi(saved.id))) return null;
    await deps.removeScan(saved.id);
    await deps.forgetMarker();
  } catch {}
  return null;
}
