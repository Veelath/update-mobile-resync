import type { Notice } from './notify';

type AuthUser = {
  created_at: string;
  last_sign_in_at?: string | null;
  user_metadata?: Record<string, any> | null;
};

export function authNotice(user: AuthUser | null, action: 'signup' | 'signin' | 'refresh', now = Date.now()): Notice | null {
  if (!user || action === 'refresh') { return null; }
  const created = Date.parse(user.created_at);
  const signedIn = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : created;
  const isNew = action === 'signup' || (now >= created && now - created <= 5 * 60_000 && signedIn >= created && signedIn - created <= 10_000);
  const meta = user.user_metadata;
  const firstName = (meta?.first_name || meta?.given_name || meta?.full_name?.trim().split(/\s+/)[0] || '').trim();
  return isNew
    ? { kind: 'success', title: 'Account created', message: firstName ? `Welcome to Resync, ${firstName}!` : 'Welcome to Resync!' }
    : { kind: 'success', title: 'Signed in successfully', message: firstName ? `Welcome back, ${firstName}!` : 'Welcome back!' };
}

export function signupConfirmationNotice(email: string): Notice {
  return { kind: 'info', title: 'Check your email', message: `We sent a confirmation email to ${email.trim().toLowerCase()}.` };
}
