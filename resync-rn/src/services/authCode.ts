import { supabase } from './supabase';
import { authNotice } from './authNotice';
import { saveSession } from './session';
import { resetSessionEnded } from './sessionEvents';
import type { Notice } from './notify';

// The emailed confirmation code (web lib/otp.ts): Supabase may send 6 to 10 digits; this project's emails carry 8.
export const OTP_MIN_LENGTH = 6;
export const OTP_MAX_LENGTH = 10;
// The web's "Send a new code" button waits this long between sends (SignupScreen.tsx).
export const RESEND_WAIT_SECONDS = 45;

export const CODE_WRONG_MESSAGE = 'That code is wrong or has expired. Check your email or ask for a new one.';
export const CODE_RESENT_MESSAGE = 'A new code is on its way. Check your inbox and spam folder.';
export const ALREADY_REGISTERED_MESSAGE = 'This email is already registered. Try signing in instead.';

/** Pasted text with spaces or dashes ("1234 5678") is cleaned to digits. */
export function cleanCode(value: string): string {
  return value.replace(/\D/g, '').slice(0, OTP_MAX_LENGTH);
}

export function codeReady(code: string): boolean {
  return code.length >= OTP_MIN_LENGTH && code.length <= OTP_MAX_LENGTH;
}

export type SignupDetails = {
  firstName: string;
  middleName: string;
  lastName: string;
  email: string;
  password: string;
};

export type SignupOutcome = { state: 'code-sent' } | { state: 'signed-in'; notice: Notice | null };

/** Creates the account with the same metadata keys as the web. No session means Supabase emailed a code. */
export async function startSignup(details: SignupDetails): Promise<SignupOutcome> {
  const first = details.firstName.trim();
  const middle = details.middleName.trim();
  const last = details.lastName.trim();
  const email = details.email.trim().toLowerCase();
  const { data, error } = await supabase.auth.signUp({
    email,
    password: details.password,
    options: {
      data: {
        first_name: first,
        middle_name: middle,
        last_name: last,
        suffix: '',
        full_name: [first, middle, last].filter(Boolean).join(' '),
      },
    },
  });
  if (error) throw new Error(error.message);
  if (data.user?.identities?.length === 0) throw new Error(ALREADY_REGISTERED_MESSAGE);
  if (!data.session) return { state: 'code-sent' };
  await saveSignedInSession(data.session, data.user);
  return { state: 'signed-in', notice: authNotice(data.user, 'signup') };
}

/** Checks the emailed code; on success the account is signed in. */
export async function verifySignupCode(email: string, code: string): Promise<{ notice: Notice | null }> {
  const { data, error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code, type: 'signup' });
  if (error || !data.session) throw new Error(CODE_WRONG_MESSAGE);
  await saveSignedInSession(data.session, data.user);
  return { notice: authNotice(data.user, 'signup') };
}

export async function resendSignupCode(email: string): Promise<void> {
  const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim().toLowerCase() });
  if (error) throw new Error(error.message);
}

// Same local session fields the login path saves (api.ts saveAuthSession).
async function saveSignedInSession(session: { access_token: string; user: any }, user: any) {
  const meta = (user ?? session.user).user_metadata ?? {};
  resetSessionEnded();
  await saveSession({
    authToken: session.access_token,
    userEmail: (user ?? session.user).email || '',
    userName: meta.full_name || meta.name || '',
    userInstitution: meta.school || '',
    isLoggedIn: true,
  });
}
