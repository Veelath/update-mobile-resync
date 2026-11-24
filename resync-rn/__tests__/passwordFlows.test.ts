import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { changePassword, resetPasswordForEmail, RESET_PASSWORD_REDIRECT_URL } from '../src/services/api';
import { supabase } from '../src/services/supabase';
import { dismissNotice, subscribeNotice } from '../src/services/notify';
import { emailError } from '../src/services/validation';

jest.mock('../src/config.local', () => ({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'test-anon-key' }), { virtual: true });
jest.mock('../src/services/supabase', () => ({
  AUTH_REDIRECT_URL: 'com.resync.app://auth/callback',
  supabase: { auth: {
    getSession: jest.fn(), resetPasswordForEmail: jest.fn(), signInWithPassword: jest.fn(), updateUser: jest.fn(),
  } },
}));
jest.mock('../src/services/session', () => ({ saveSession: jest.fn() }));

const auth = jest.mocked(supabase.auth);
const emailSession = { data: { session: { user: { email: 'reader@example.com', app_metadata: { providers: ['email'] } } } }, error: null } as any;

describe('password flows', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.resetAllMocks();
    dismissNotice();
  });

  afterEach(() => {
    dismissNotice();
    jest.useRealTimers();
  });

  it('sends a reset link to the normalized email and shows the safe success notice', async () => {
    auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null } as any);
    const notices: unknown[] = [];
    const unsubscribe = subscribeNotice((notice) => { if (notice) { notices.push(notice); } });
    await resetPasswordForEmail(' Reader@Example.com ');
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('reader@example.com', { redirectTo: RESET_PASSWORD_REDIRECT_URL });
    expect(notices).toContainEqual({ kind: 'info', title: 'Reset password', message: 'If an account exists for that email, a reset link has been sent.' });
    unsubscribe();
  });

  it('shows the website failure notice when reset email fails', async () => {
    auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: new Error('rate limited') } as any);
    const notices: unknown[] = [];
    const unsubscribe = subscribeNotice((notice) => { if (notice) { notices.push(notice); } });
    await expect(resetPasswordForEmail('reader@example.com')).rejects.toThrow('rate limited');
    expect(notices).toContainEqual({ kind: 'error', title: 'Reset password', message: 'Unable to process request. Please try again later.' });
    unsubscribe();
  });

  it('rejects an invalid email before the reset call', () => {
    expect(emailError('not-an-email')).toBe('Enter a valid email address, like name@gmail.com.');
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it('does not update the password when the current password is wrong', async () => {
    auth.getSession.mockResolvedValue(emailSession);
    auth.signInWithPassword.mockResolvedValue({ data: { session: null }, error: new Error('Invalid login credentials') } as any);
    await expect(changePassword('', 'wrong', 'NewPassword1!')).resolves.toBe('wrong-current');
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('shows a server notice instead of blaming the password when verification fails for another reason', async () => {
    auth.getSession.mockResolvedValue(emailSession);
    auth.signInWithPassword.mockResolvedValue({ data: { session: null }, error: new Error('Network request failed') } as any);
    const notices: unknown[] = [];
    const unsubscribe = subscribeNotice((notice) => { if (notice) { notices.push(notice); } });
    await expect(changePassword('', 'Current1!', 'NewPassword1!')).resolves.toBe('failed');
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(notices).toContainEqual({ kind: 'error', title: "Couldn't update your password", message: 'We could not reach the server. Check your connection and try again.' });
    unsubscribe();
  });

  it('updates the password once and shows the success notice', async () => {
    auth.getSession.mockResolvedValue(emailSession);
    auth.signInWithPassword.mockResolvedValue({ data: { session: emailSession.data.session }, error: null } as any);
    auth.updateUser.mockResolvedValue({ data: { user: emailSession.data.session.user }, error: null } as any);
    const notices: unknown[] = [];
    const unsubscribe = subscribeNotice((notice) => { if (notice) { notices.push(notice); } });
    await expect(changePassword('', 'Current1!', 'NewPassword1!')).resolves.toBe('updated');
    expect(auth.updateUser).toHaveBeenCalledTimes(1);
    expect(auth.updateUser).toHaveBeenCalledWith({ password: 'NewPassword1!' });
    expect(notices).toContainEqual({ kind: 'success', title: 'Password updated', message: 'Your new password is saved.' });
    unsubscribe();
  });

  it('shows the expired-session notice without trying to update', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null } as any);
    const notices: unknown[] = [];
    const unsubscribe = subscribeNotice((notice) => { if (notice) { notices.push(notice); } });
    await expect(changePassword('', 'Current1!', 'NewPassword1!')).resolves.toBe('expired');
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(notices).toContainEqual({ kind: 'error', title: 'Password update failed', message: 'Your session has expired. Please sign in again.' });
    unsubscribe();
  });
});
