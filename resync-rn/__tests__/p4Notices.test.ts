import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@react-navigation/native', () => ({ useFocusEffect: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../src/config.local', () => ({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'test-anon-key' }), { virtual: true });
jest.mock('../src/services/supabase', () => ({ supabase: { auth: { getSession: jest.fn() } } }));
jest.mock('../src/services/session', () => ({ saveSession: jest.fn() }));
import { dismissNotice, subscribeNotice } from '../src/services/notify';
import { reportCreditLoadFailure, resetCreditFailureStreak } from '../src/services/credits';
import {
  copyFailedNotice,
  profileSaveFailedNotice,
  profileSavedNotice,
  settingsSaveFailedNotice,
  settingsSavedNotice,
  unlockFailedNotice,
  unlockSuccessNotice,
} from '../src/services/noticeMessages';

beforeEach(() => {
  resetCreditFailureStreak();
  dismissNotice();
});

describe('P4 notice messages', () => {
  it('covers profile save success and failure notices', () => {
    expect(profileSavedNotice()).toEqual({ kind: 'success', title: 'Profile saved', message: 'Saved to your account.' });
    expect(profileSaveFailedNotice()).toEqual({ kind: 'error', title: "Couldn't save your profile", message: 'We could not save your profile. Please try again.' });
  });

  it('covers notification toggle success and failure notices', () => {
    expect(settingsSavedNotice()).toEqual({ kind: 'success', title: 'Notification settings saved' });
    expect(settingsSaveFailedNotice()).toEqual({ kind: 'error', title: "Couldn't save your settings", message: 'Please try again.' });
  });

  it('shows the credits-load notice once per failure streak and again after success', () => {
    const notices: unknown[] = [];
    const unsubscribe = subscribeNotice((notice) => { if (notice) notices.push(notice); });
    reportCreditLoadFailure();
    reportCreditLoadFailure();
    expect(notices).toHaveLength(1);
    resetCreditFailureStreak();
    reportCreditLoadFailure();
    expect(notices).toHaveLength(2);
    unsubscribe();
  });

  it('uses singular credit wording for one credit and plural otherwise', () => {
    expect(unlockSuccessNotice(true, 0).message).toBe('1 credit used. You have 0 credits left.');
    expect(unlockSuccessNotice(true, 1).message).toBe('1 credit used. You have 1 credit left.');
    expect(unlockSuccessNotice(true, 2).message).toBe('1 credit used. You have 2 credits left.');
  });

  it('uses the requested unlock and copy failure wording', () => {
    expect(unlockSuccessNotice(false, 0).message).toBe('No credit was used.');
    expect(unlockSuccessNotice(true, 7).message).toBe('1 credit used. You have 7 credits left.');
    expect(unlockFailedNotice('Not enough credits')).toEqual({ kind: 'error', title: 'Unlock failed', message: 'Not enough credits' });
    expect(unlockFailedNotice()).toEqual({ kind: 'error', title: 'Unlock failed', message: 'Unlock failed. Try again.' });
    expect(copyFailedNotice()).toEqual({ kind: 'error', title: "Couldn't copy", message: 'Select the sentence and copy it yourself.' });
  });
});
