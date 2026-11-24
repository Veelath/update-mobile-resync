import { describe, expect, it } from '@jest/globals';
import { authNotice } from '../src/services/authNotice';

const now = Date.parse('2026-11-19T12:00:00Z');
const user = { created_at: '2026-11-19T11:59:30Z', last_sign_in_at: '2026-11-19T11:59:31Z', user_metadata: { first_name: 'Henry' } };

describe('authNotice', () => {
  it('uses account-created wording and the first name for signup', () => {
    expect(authNotice(user, 'signup', now)).toEqual({ kind: 'success', title: 'Account created', message: 'Welcome to Resync, Henry!' });
    expect(authNotice({ ...user, user_metadata: {} }, 'signup', now)?.message).toBe('Welcome to Resync!');
  });

  it('uses returning sign-in wording and stays quiet for refresh or no user', () => {
    expect(authNotice({ ...user, created_at: '2026-01-01T00:00:00Z' }, 'signin', now)?.message).toBe('Welcome back, Henry!');
    expect(authNotice({ ...user, last_sign_in_at: '2026-11-19T12:00:00Z' }, 'signin', now)?.title).toBe('Signed in successfully');
    expect(authNotice(user, 'refresh', now)).toBeNull();
    expect(authNotice(null, 'signin', now)).toBeNull();
  });
});
