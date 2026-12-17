import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import notifee, { AndroidForegroundServiceType, AndroidImportance, Event, EventType } from '@notifee/react-native';
import { supabase } from './supabase';
import { getSession } from './session';
import { getCreditPaymentsApi } from './api';
import { paymentChanges, type SeenPayments } from './paymentStatus';
import { navigationRef } from '../navigation/navigationRef';
import { notify } from './notify';

export type AppNotification = {
  id: string;
  kind: 'success' | 'error';
  title: string;
  message: string;
  at: number;
  read: boolean;
  documentTitle?: string;
  scanId?: string;
};

const MAX = 20;
const RESULT_CHANNEL = 'scan-results';
// Same notices with no sound: Android fixes a channel's sound when it is created, so the switch picks a channel.
const QUIET_CHANNEL = 'scan-results-quiet';
const PROGRESS_CHANNEL = 'scan-progress';
const RUNNING_ID = 'scan-running';
const listeners = new Set<(items: AppNotification[]) => void>();

async function storageKey(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  return `resync_notifications_v1:${data.session?.user.id ?? 'signed-out'}`;
}

export async function loadNotifications(): Promise<AppNotification[]> {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(await storageKey())) || '[]');
    return Array.isArray(parsed) ? parsed.slice(0, MAX) : [];
  } catch {
    return [];
  }
}

async function save(items: AppNotification[]): Promise<AppNotification[]> {
  const next = items.slice(0, MAX);
  await AsyncStorage.setItem(await storageKey(), JSON.stringify(next));
  listeners.forEach((listener) => listener(next));
  return next;
}

export async function addNotification(item: Omit<AppNotification, 'id' | 'at' | 'read'>, read = false): Promise<AppNotification[]> {
  const entry: AppNotification = { ...item, id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), read };
  return save([entry, ...(await loadNotifications())]);
}

export type AlertPrefs = { alerts: boolean; sound: boolean };

/** Flat keys on the account, so changing one switch never drops the other (the same keys the website uses). */
export const alertPrefsToMetadata = (prefs: AlertPrefs) => ({ alerts_enabled: prefs.alerts, alert_sound: prefs.sound });

/** Both switches default to on until the account has a saved choice. */
export function alertPrefsFromMetadata(meta?: Record<string, unknown> | null): AlertPrefs {
  return { alerts: meta?.alerts_enabled !== false, sound: meta?.alert_sound !== false };
}

export async function loadAlertPrefs(): Promise<AlertPrefs> {
  try {
    const { data } = await supabase.auth.getSession();
    return alertPrefsFromMetadata(data.session?.user.user_metadata);
  } catch {
    return alertPrefsFromMetadata(null);
  }
}

const PAYMENT_CHECK_MS = 60_000;

/** Tells the person what an administrator confirmed or rejected since the app last looked: each goes to their notifications in
 *  order, and the newest is shown as a notice, so a rejection that arrives with a confirmation is the one they see. */
export async function checkPaymentDecisions(): Promise<void> {
  try {
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId) return;
    const items = await getCreditPaymentsApi();
    const key = `resync_payments_${userId}`;
    let seen: SeenPayments | null = null;
    try { const saved = await AsyncStorage.getItem(key); seen = saved ? JSON.parse(saved) as SeenPayments : null; } catch { seen = null; }
    const next = paymentChanges(seen, items);
    await AsyncStorage.setItem(key, JSON.stringify(next.seen));
    for (const notice of next.notices) await addNotification({ kind: notice.kind, title: notice.title, message: notice.message });
    const shown = next.notices[next.notices.length - 1];
    if (shown) notify({ kind: shown.kind, title: shown.title, message: shown.message, durationMs: 8000 });
  } catch {
    // the server is unreachable or has no payments yet: the next check tries again
  }
}

/** Checks for decisions when the app opens, every minute while it is open, and when it comes back to the foreground. Returns the stop function. */
export function startPaymentDecisionChecks(): () => void {
  void checkPaymentDecisions();
  const timer = setInterval(() => { if (AppState.currentState === 'active') void checkPaymentDecisions(); }, PAYMENT_CHECK_MS);
  const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void checkPaymentDecisions(); });
  return () => { clearInterval(timer); subscription.remove(); };
}

export async function markNotificationsRead(): Promise<AppNotification[]> {
  return save((await loadNotifications()).map((item) => ({ ...item, read: true })));
}

export function subscribeNotifications(listener: (items: AppNotification[]) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function timeAgo(at: number): string {
  const mins = Math.round((Date.now() - at) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  return hrs < 24 ? `${hrs}h ago` : `${Math.round(hrs / 24)}d ago`;
}

// A notification tapped before the app is past Splash/Auth waits here for the Dashboard
let pendingScanId: string | null = null;

export function openScanReport(scanId: string) {
  const route = navigationRef.isReady() ? navigationRef.getCurrentRoute() : undefined;
  if (route?.name === 'Report' && (route.params as { scanId?: string } | undefined)?.scanId === scanId) return;
  if (route && !['Splash', 'Welcome', 'Auth'].includes(route.name)) navigationRef.navigate('Report', { scanId });
  else pendingScanId = scanId;
}

export function takePendingScanId(): string | null {
  const id = pendingScanId;
  pendingScanId = null;
  return id;
}

export async function handleNotificationEvent({ type, detail }: Event) {
  const scanId = detail.notification?.data?.scanId;
  if (type === EventType.PRESS && typeof scanId === 'string') openScanReport(scanId);
}

// The foreground service keeps the process, and so the scan's polling loop, alive in the background
let finishService: (() => void) | null = null;

export function registerNotificationHandlers() {
  notifee.registerForegroundService(() => new Promise<void>((resolve) => { finishService = resolve; }));
  notifee.onBackgroundEvent(handleNotificationEvent);
  notifee.onForegroundEvent(handleNotificationEvent);
  notifee.getInitialNotification().then((initial) => {
    const scanId = initial?.notification.data?.scanId;
    if (typeof scanId === 'string') openScanReport(scanId);
  }).catch(() => {});
}

async function createChannels() {
  await notifee.createChannel({ id: RESULT_CHANNEL, name: 'Scan results', importance: AndroidImportance.HIGH, sound: 'default' });
  await notifee.createChannel({ id: QUIET_CHANNEL, name: 'Scan results (no sound)', importance: AndroidImportance.HIGH });
  await notifee.createChannel({ id: PROGRESS_CHANNEL, name: 'Scan in progress', importance: AndroidImportance.LOW });
}

let settled = false;

async function finish(item: Omit<AppNotification, 'id' | 'at' | 'read'>, notify: boolean, read = false, sound = true) {
  if (settled) return;
  settled = true;
  finishService?.();
  finishService = null;
  await notifee.stopForegroundService().catch(() => {});
  await addNotification(item, read).catch(() => {});
  if (notify) {
    await notifee.displayNotification({
      title: item.title,
      body: item.message,
      data: item.scanId ? { scanId: item.scanId } : {},
      android: { channelId: sound ? RESULT_CHANNEL : QUIET_CHANNEL, pressAction: { id: 'default' } },
    }).catch(() => {});
  }
}

/** Wraps one scan: a progress notification while it runs, then one outcome notification and history entry. */
export async function trackScan<T extends { analysis_run_id?: string; rescan_unchanged?: boolean; ai_synthesis?: { review_status?: { status?: string; unreviewed?: number; whole_paper_check?: string } } }>(documentTitle: string, run: () => Promise<T>): Promise<T> {
  settled = false;
  const session = await getSession();
  // The account's Scan alerts and Completion sound switches (web lib/accountPrefs.ts keys) decide what the phone shows.
  const prefs = await loadAlertPrefs();
  const notify = session.pushNotifications && prefs.alerts;
  const alertsEnabled = prefs.alerts;
  // The scan must never wait on notifications: a stuck permission prompt or service start would hang it
  const setup = (async () => {
    try {
      if (notify) await notifee.requestPermission();
      await createChannels();
      await notifee.displayNotification({
        id: RUNNING_ID,
        title: 'Analyzing your manuscript',
        body: documentTitle,
        android: {
          channelId: PROGRESS_CHANNEL,
          asForegroundService: true,
          ongoing: true,
          progress: { indeterminate: true },
          foregroundServiceTypes: [AndroidForegroundServiceType.FOREGROUND_SERVICE_TYPE_DATA_SYNC],
          pressAction: { id: 'default' },
        },
      });
    } catch {
      // Denied permission or a blocked service must not stop the scan itself
    }
  })();
  // Let the progress notification settle before the outcome one replaces it, but don't wait on it for long
  const setupSettled = () => Promise.race([setup, new Promise<void>((resolve) => setTimeout(resolve, 3000))]);
  try {
    const result = await run();
    await setupSettled();
    const review = result.ai_synthesis?.review_status;
    const incomplete = review?.status === 'partial' || review?.status === 'daily_limit' || (review?.unreviewed ?? 0) > 0 || review?.whole_paper_check === 'partial' || review?.whole_paper_check === 'failed';
    const scanOf = documentTitle ? `Your scan of "${documentTitle}"` : 'Your manuscript scan';
    const unchanged = result.rescan_unchanged === true;
    await finish({
      kind: 'success',
      title: unchanged ? 'No changes detected' : incomplete ? 'Scan finished' : 'Scan complete',
      message: unchanged ? 'Your manuscript is the same as your last scan, so the report is unchanged.' : incomplete ? 'Open your report to review its status.' : `${scanOf} is successful. Your report is ready.`,
      documentTitle,
      scanId: result.analysis_run_id,
    }, notify, !alertsEnabled, prefs.sound);
    return result;
  } catch (error) {
    await setupSettled();
    const message = error instanceof Error && error.message ? error.message : 'Something went wrong. Please try again.';
    await finish({ kind: 'error', title: 'Scan failed', message, documentTitle }, notify, !alertsEnabled, prefs.sound);
    throw error;
  }
}
