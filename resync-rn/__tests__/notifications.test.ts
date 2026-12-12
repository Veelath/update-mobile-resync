import {jest, it, expect, beforeEach} from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import notifee from '@notifee/react-native';
import {addNotification, addPaymentNotification, checkPaymentDecisions, loadNotifications, markNotificationsRead, paymentNotice, paymentToastNotice, trackScan} from '../src/services/notifications';
import {getCreditPaymentsApi} from '../src/services/api';
import {subscribeNotice, type Notice} from '../src/services/notify';

let mockUserId = 'user-a';
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../src/services/api', () => ({getCreditPaymentsApi: jest.fn()}));
jest.mock('../src/services/supabase', () => ({supabase: {auth: {getSession: async () => ({data: {session: {user: {id: mockUserId}}}})}}}));
jest.mock('../src/navigation/navigationRef', () => ({navigationRef: {isReady: () => false}}));

beforeEach(async () => {
  mockUserId = 'user-a';
  await AsyncStorage.clear();
  jest.clearAllMocks();
});

it('keeps the 20 newest notifications per user and marks them read', async () => {
  for (let i = 0; i < 25; i++) await addNotification({kind: 'success', title: `t${i}`, message: 'm'});
  const items = await loadNotifications();
  expect(items).toHaveLength(20);
  expect(items[0].title).toBe('t24');
  expect((await markNotificationsRead()).every(item => item.read)).toBe(true);
  mockUserId = 'user-b';
  expect(await loadNotifications()).toEqual([]);
});

it('records one success with the scan id and stops the service', async () => {
  const result = await trackScan('Thesis', async () => ({analysis_run_id: 'run-1'}));
  expect(result.analysis_run_id).toBe('run-1');
  const [item] = await loadNotifications();
  expect(item).toMatchObject({kind: 'success', title: 'Scan complete', message: 'Your scan of "Thesis" is successful. Your report is ready.', scanId: 'run-1'});
  expect(notifee.stopForegroundService).toHaveBeenCalledTimes(1);
  expect(notifee.displayNotification).toHaveBeenLastCalledWith(expect.objectContaining({title: 'Scan complete', data: {scanId: 'run-1'}}));
});

it('records a failure and still rethrows it', async () => {
  await expect(trackScan('Thesis', async () => {throw new Error('Backend down');})).rejects.toThrow('Backend down');
  expect(await loadNotifications()).toMatchObject([{kind: 'error', title: 'Scan failed', message: 'Backend down'}]);
});

it('runs the scan even when notification permission fails', async () => {
  (notifee.requestPermission as jest.Mock<any>).mockRejectedValueOnce(new Error('denied'));
  await expect(trackScan('Thesis', async () => ({analysis_run_id: 'run-2'}))).resolves.toEqual({analysis_run_id: 'run-2'});
  expect(await loadNotifications()).toHaveLength(1);
});

it('uses neutral completion copy for incomplete reviews', async () => {
  await trackScan('Thesis', async () => ({analysis_run_id: 'run-3', ai_synthesis: {review_status: {whole_paper_check: 'failed'}}}));
  expect(await loadNotifications()).toMatchObject([{title: 'Scan finished', message: 'Open your report to review its status.'}]);
});

it('formats payment notices and marks the bell entry read when alerts are off', async () => {
  const wording = '₱450 for 1 credit. They are in your balance now; an admin will check your receipt.';
  expect(paymentNotice(450, 1)).toEqual({ title: 'Credits added', message: wording });
  expect(paymentToastNotice(450, 1, true)).toEqual({ kind: 'success', title: 'Credits added', message: wording, durationMs: 8000 });
  expect(paymentToastNotice(450, 1, false)).toBeNull();
  await addPaymentNotification(450, 1, false);
  expect(await loadNotifications()).toMatchObject([{ title: 'Credits added', message: wording, read: true }]);
  await addPaymentNotification(1000, 50, true);
  expect((await loadNotifications())[0]).toMatchObject({ title: 'Credits added', message: '₱1,000 for 50 credits. They are in your balance now; an admin will check your receipt.', read: false });
});

it('saves each payment decision in order and shows the rejection as the notice', async () => {
  const item = (id: string, review_state: string, extra: Record<string, unknown> = {}) => ({ pymt_txn_id: id, review_state, reference_number: `GC-${id}`, credit_amount: 5, credits_taken_back: 0, reject_reason: null, ...extra });
  jest.mocked(getCreditPaymentsApi).mockResolvedValueOnce([item('A', 'unreviewed'), item('R', 'unreviewed')] as never);
  await checkPaymentDecisions();
  expect(await loadNotifications()).toEqual([]);
  jest.mocked(getCreditPaymentsApi).mockResolvedValueOnce([item('A', 'confirmed'), item('R', 'rejected', { reject_reason: 'Blurry', credits_taken_back: 5 })] as never);
  const shown: Notice[] = [];
  const stop = subscribeNotice((notice) => { if (notice) shown.push(notice); });
  await checkPaymentDecisions();
  stop();
  expect(shown.at(-1)).toMatchObject({ kind: 'error', title: 'Payment rejected', message: 'GC-R: Blurry. 5 credits taken back.', durationMs: 8000 });
  // the list keeps the newest first, so the rejection is at the top and the confirmation under it
  expect((await loadNotifications()).map(n => n.title)).toEqual(['Payment rejected', 'Payment confirmed']);
});
