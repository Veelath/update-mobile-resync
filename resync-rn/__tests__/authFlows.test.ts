import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Session } from '@supabase/supabase-js';
import { loginApi, registerApi } from '../src/services/api';
import { supabase } from '../src/services/supabase';
import { saveSession } from '../src/services/session';
import { signupConfirmationNotice } from '../src/services/authNotice';

jest.mock('../src/config.local', () => ({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'test-anon-key' }), { virtual: true });
jest.mock('../src/services/supabase', () => ({
  supabase: { auth: { signInWithPassword: jest.fn(), signUp: jest.fn() } },
}));
jest.mock('../src/services/session', () => ({ saveSession: jest.fn() }));

const auth = jest.mocked(supabase.auth);
const user = {
  id: 'user-1', email: 'reader@example.com', created_at: '2026-01-01T00:00:00Z', last_sign_in_at: '2026-11-24T00:00:00Z',
  app_metadata: {}, user_metadata: { first_name: 'Henry', full_name: 'Henry Reader', school: 'Test School' }, aud: 'authenticated',
} as any;
const session = { access_token: 'token', refresh_token: 'refresh', expires_in: 3600, token_type: 'bearer', user } as Session;

describe('auth flow notices', () => {
  beforeEach(() => { jest.resetAllMocks(); });

  it('returns the signed-in success notice for a successful password login', async () => {
    auth.signInWithPassword.mockResolvedValue({ data: { session, user }, error: null } as any);
    const result = await loginApi({ email: 'reader@example.com', password: 'Current1!' });
    expect(result.notice).toEqual({ kind: 'success', title: 'Signed in successfully', message: 'Welcome back, Henry!' });
  });

  it('returns account-created notice with a session and the confirmation notice without one', async () => {
    auth.signUp.mockResolvedValue({ data: { session, user }, error: null } as any);
    const withSession = await registerApi({ name: 'Henry Reader', email: 'reader@example.com', school: '', password: 'NewPassword1!' });
    expect(withSession?.notice).toEqual({ kind: 'success', title: 'Account created', message: 'Welcome to Resync, Henry!' });
    auth.signUp.mockResolvedValue({ data: { session: null, user }, error: null } as any);
    await expect(registerApi({ name: 'Henry Reader', email: 'reader@example.com', school: '', password: 'NewPassword1!' })).resolves.toBeNull();
    expect(signupConfirmationNotice(' Reader@Example.com ')).toEqual({ kind: 'info', title: 'Check your email', message: 'We sent a confirmation email to reader@example.com.' });
    expect(saveSession).toHaveBeenCalledTimes(1);
  });

  it('does not report session expiry for a failed password login', async () => {
    auth.signInWithPassword.mockResolvedValue({ data: { session: null, user: null }, error: new Error('Invalid login credentials') } as any);
    await expect(loginApi({ email: 'reader@example.com', password: 'wrong' })).rejects.toThrow('Invalid login credentials');
  });
});
