import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanCode, codeReady, resendSignupCode, startSignup, verifySignupCode, CODE_WRONG_MESSAGE, RESEND_WAIT_SECONDS } from '../src/services/authCode';
import { supabase } from '../src/services/supabase';
import { saveSession } from '../src/services/session';

jest.mock('../src/services/supabase', () => ({
  supabase: { auth: { signUp: jest.fn(), verifyOtp: jest.fn(), resend: jest.fn() } },
}));
jest.mock('../src/services/session', () => ({ saveSession: jest.fn() }));
jest.mock('../src/services/sessionEvents', () => ({ resetSessionEnded: jest.fn() }));

const auth = jest.mocked(supabase.auth);
const details = { firstName: ' Ana ', middleName: '', lastName: 'Cruz', email: ' Ana@Example.com ', password: 'Secret#123' };

describe('sign-up code (web lib/otp.ts and SignupScreen.tsx)', () => {
  beforeEach(() => { jest.resetAllMocks(); });

  it('accepts 6 to 10 digits and cleans pasted spaces or dashes', () => {
    expect(cleanCode('1234 5678')).toBe('12345678');
    expect(cleanCode('12-34-56')).toBe('123456');
    expect(cleanCode('12345678901234')).toBe('1234567890');
    expect(codeReady('12345')).toBe(false);
    expect(codeReady('123456')).toBe(true);
    expect(codeReady('1234567890')).toBe(true);
  });

  it('waits 45 seconds between resends, as the website does', () => {
    expect(RESEND_WAIT_SECONDS).toBe(45);
  });

  it('creates the account with the website metadata and asks for the code when no session comes back', async () => {
    auth.signUp.mockResolvedValue({ data: { user: { identities: [{}] }, session: null }, error: null } as any);
    const outcome = await startSignup(details);
    expect(outcome).toEqual({ state: 'code-sent' });
    expect(auth.signUp).toHaveBeenCalledWith({
      email: 'ana@example.com',
      password: 'Secret#123',
      options: { data: { first_name: 'Ana', middle_name: '', last_name: 'Cruz', suffix: '', full_name: 'Ana Cruz' } },
    });
  });

  it('signs straight in when the project returns a session', async () => {
    const user = { email: 'ana@example.com', created_at: new Date().toISOString(), user_metadata: { first_name: 'Ana' }, identities: [{}] };
    auth.signUp.mockResolvedValue({ data: { user, session: { access_token: 't1', user } }, error: null } as any);
    const outcome = await startSignup(details);
    expect(outcome.state).toBe('signed-in');
    expect(saveSession).toHaveBeenCalledWith(expect.objectContaining({ authToken: 't1', isLoggedIn: true }));
  });

  it('shows the website message for an address that is already registered', async () => {
    auth.signUp.mockResolvedValue({ data: { user: { identities: [] }, session: null }, error: null } as any);
    await expect(startSignup(details)).rejects.toThrow('This email is already registered. Try signing in instead.');
  });

  it('verifies the emailed code with type signup and signs in', async () => {
    const user = { email: 'ana@example.com', created_at: new Date(0).toISOString(), user_metadata: {} };
    auth.verifyOtp.mockResolvedValue({ data: { user, session: { access_token: 't2', user } }, error: null } as any);
    await verifySignupCode(' Ana@Example.com ', '12345678');
    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: 'ana@example.com', token: '12345678', type: 'signup' });
    expect(saveSession).toHaveBeenCalledWith(expect.objectContaining({ authToken: 't2' }));
  });

  it('shows the website message when the code is wrong or expired', async () => {
    auth.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error: { message: 'Token has expired' } } as any);
    await expect(verifySignupCode('ana@example.com', '12345678')).rejects.toThrow(CODE_WRONG_MESSAGE);
  });

  it('resends the signup code to the normalized address', async () => {
    auth.resend.mockResolvedValue({ data: {}, error: null } as any);
    await resendSignupCode(' Ana@Example.com ');
    expect(auth.resend).toHaveBeenCalledWith({ type: 'signup', email: 'ana@example.com' });
  });
});
