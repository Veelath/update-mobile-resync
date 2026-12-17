import axios, { AxiosRequestConfig } from 'axios';
import type { BackendScanResult } from '../data/scans';
import { pairingsUnevaluated, reviewUnfinished, unevaluatedPairingsMessage } from '../data/report';
import type { Session } from '@supabase/supabase-js';
import { sha256 } from '@noble/hashes/sha256';
import { Linking } from 'react-native';
import { config } from '../config';
import { AUTH_REDIRECT_URL, supabase } from './supabase';
import { saveSession } from './session';
import { notify } from './notify';
import { authNotice } from './authNotice';
import { reportSessionEnded, resetSessionEnded } from './sessionEvents';

export const apiClient = axios.create({
  baseURL: config.API_BASE_URL,
  timeout: 60000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export const WEB_BASE_URL = 'https://resync-web-m.onrender.com';
export const RESET_PASSWORD_REDIRECT_URL = `${WEB_BASE_URL}/reset-password`;

export async function resetPasswordForEmail(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: RESET_PASSWORD_REDIRECT_URL });
  if (error) {
    notify({ kind: 'error', title: 'Reset password', message: 'Unable to process request. Please try again later.' });
    throw error;
  }
  notify({ kind: 'info', title: 'Reset password', message: 'If an account exists for that email, a reset link has been sent.' });
}

export type PasswordChangeResult = 'updated' | 'wrong-current' | 'expired' | 'failed' | 'google-unavailable';

export async function changePassword(email: string, currentPassword: string, newPassword: string): Promise<PasswordChangeResult> {
  const { data, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !data.session) {
    notify({ kind: 'error', title: 'Password update failed', message: 'Your session has expired. Please sign in again.' });
    return 'expired';
  }
  const providers = data.session.user.app_metadata?.providers as string[] | undefined;
  if (providers?.length && !providers.includes('email')) {
    notify({ kind: 'error', title: 'Password update unavailable', message: 'Password change is not available for Google sign-in.' });
    return 'google-unavailable';
  }
  const userEmail = data.session.user.email || email;
  if (!userEmail) {
    notify({ kind: 'error', title: 'Password update failed', message: 'Your session has expired. Please sign in again.' });
    return 'expired';
  }
  const { error: verificationError } = await supabase.auth.signInWithPassword({ email: userEmail, password: currentPassword });
  if (verificationError) {
    const invalidCredentials = (verificationError as { status?: number; code?: string }).status === 400
      || (verificationError as { code?: string }).code === 'invalid_credentials'
      || verificationError.message === 'Invalid login credentials';
    if (invalidCredentials) { return 'wrong-current'; }
    notify({ kind: 'error', title: "Couldn't update your password", message: 'We could not reach the server. Check your connection and try again.' });
    return 'failed';
  }
  const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
  if (updateError) {
    const status = (updateError as { status?: number }).status;
    notify({
      kind: 'error',
      title: 'Password update failed',
      message: status === 401 || /session|token|jwt/i.test(updateError.message)
        ? 'Your session has expired. Please sign in again.'
        : 'We could not update your password. Please try again.',
    });
    return status === 401 || /session|token|jwt/i.test(updateError.message) ? 'expired' : 'failed';
  }
  notify({ kind: 'success', title: 'Password updated', message: 'Your new password is saved.' });
  return 'updated';
}

export async function authenticatedRequest<T>(request: AxiosRequestConfig) {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error('Unable to read your session. Please sign in again.');
  const token = data.session?.access_token;
  if (!token) throw new Error('Please sign in to continue.');
  return apiClient.request<T>({
    ...request,
    headers: { ...request.headers, Authorization: `Bearer ${token}` },
  });
}

export interface ScanRunRequest {
  document_url?: string;
  manuscript_title?: string;
  file?: { uri: string; name: string; type: string };
  template_toc?: string[];
  /** Names of the sections to scan (the outline's scan_sections). Leave out to scan every section. */
  selected_sections?: string[];
}

// Builds the outline check form; template_toc is sent only when a template has headings (same field as the scan upload).
export function outlineForm(source: { file: NonNullable<ScanRunRequest['file']> } | { docUrl: string }, templateToc?: string[]) {
  const form = new FormData();
  if ('file' in source) form.append('file', source.file as any);
  else form.append('doc_url', source.docUrl);
  if (templateToc?.length) form.append('template_toc', JSON.stringify(templateToc));
  return form;
}

/** The outline check: the sections of the paper, and the names a scan can be limited to (scan_sections; missing on an older server). */
export interface ManuscriptOutline {
  sections?: { name: string; words: number; role?: string | null; label?: string | null; excerpt?: string[] }[];
  scan_sections?: string[];
  template_sections?: string[];
  looks_like_paper?: boolean;
  paper_problem?: string | null;
}

export async function getManuscriptOutline(source: { file: NonNullable<ScanRunRequest['file']> } | { docUrl: string }, templateToc?: string[]): Promise<ManuscriptOutline> {
  const form = outlineForm(source, templateToc);
  const response = await authenticatedRequest<ManuscriptOutline>({
    method: 'POST', url: 'api/manuscripts/outline', data: form, headers: { 'Content-Type': 'multipart/form-data' },
  });
  return response.data;
}

/** A Google Doc downloaded as Word bytes, with the file name the server sends in X-Doc-Filename. */
export async function downloadGoogleDocx(docUrl: string): Promise<{ bytes: Uint8Array; name: string }> {
  const form = new FormData();
  form.append('doc_url', docUrl);
  const response = await authenticatedRequest<ArrayBuffer>({
    method: 'POST', url: 'api/manuscripts/google-docx', data: form, responseType: 'arraybuffer', headers: { 'Content-Type': 'multipart/form-data' },
  });
  const raw = response.headers?.['x-doc-filename'];
  let name = 'Google Doc.docx';
  if (typeof raw === 'string' && raw) {
    try { name = decodeURIComponent(raw); } catch { name = raw; }
  }
  return { bytes: new Uint8Array(response.data), name };
}

export class ApiError extends Error {
  constructor(
    public readonly status?: number,
    message = 'Request failed.',
    public readonly scanFailure?: 'interrupted' | 'busy',
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface ScanJobResponse {
  status: 'queued' | 'processing';
  analysis_run_id: string;
  queue_position?: number;
  estimated_wait_seconds?: number;
  status_message?: string;
  status_message_level?: string;
  elapsed_seconds?: number;
}
interface ScanStatusResponse {
  status: 'queued' | 'processing' | 'completed' | 'failed';
  analysis_run_id: string;
  error?: string;
  result?: BackendScanResult;
  failure_kind?: string;
  queue_position?: number;
  estimated_wait_seconds?: number;
  status_message?: string;
  status_message_level?: string;
  elapsed_seconds?: number;
  /** How far the running scan is, 0-99, from its real steps; null when the server does not know. */
  progress?: number | null;
}

interface UnlockResponse { unlocked: true; charged: boolean; credits_remaining: number | null; }

const POLL_INTERVAL_MS = 5000;
export const POLL_SAFETY_TIMEOUT_MS = 60 * 60 * 1000;
// Status checks that fail this many times in a row mean the scan can't be followed, so stop instead of spinning for an hour
const MAX_POLL_FAILURES = 6;
export const LONG_PROCESSING_THRESHOLD_MS = 2 * 60 * 1000;

export type ScanProgress = {
  state: 'sending' | 'processing' | 'taking-longer';
  message: string;
  /** The server's real progress, 1-99. Absent when the server does not report it. */
  percent?: number;
};

/** The server's progress as a bar percent: rounded and kept to 1-99 (100 only when the report is ready). Undefined when unknown. */
export const reportedPercent = (serverProgress: number | null | undefined): number | undefined =>
  typeof serverProgress === 'number' && Number.isFinite(serverProgress) ? Math.max(1, Math.min(99, Math.round(serverProgress))) : undefined;

/** Time pacing for the bar when the server reports no progress: reaches 99% at the "taking longer than usual" threshold. */
export const timePacedPercent = (elapsedMs: number) => Math.floor(Math.min(Math.max(0, elapsedMs) / LONG_PROCESSING_THRESHOLD_MS, 1) * 99);

/** What the bar shows for a running scan: the server's real progress when it has one, otherwise the time pacing. */
export const scanProgress = (serverProgress: number | null | undefined, elapsedMs: number): number =>
  reportedPercent(serverProgress) ?? timePacedPercent(elapsedMs);

const progressMessage = (
  response: Pick<ScanStatusResponse, 'status' | 'elapsed_seconds' | 'status_message'>,
  clientElapsedMs: number,
): Omit<ScanProgress, 'percent'> => {
  if (typeof response.status_message === 'string' && response.status_message.trim()) {
    return { state: 'processing', message: response.status_message.trim() };
  }
  if (response.status === 'queued') return { state: 'processing', message: 'Getting ready to analyze your manuscript' };
  if ((response.elapsed_seconds ?? 0) * 1000 >= LONG_PROCESSING_THRESHOLD_MS || clientElapsedMs >= LONG_PROCESSING_THRESHOLD_MS) {
    return { state: 'taking-longer', message: 'This is taking longer than usual. Your scan is still running.' };
  }
  return { state: 'processing', message: 'Analyzing your manuscript' };
};

export const scanProgressFromStatus = (
  response: Pick<ScanStatusResponse, 'status' | 'elapsed_seconds' | 'status_message' | 'progress'>,
  clientElapsedMs = 0,
): ScanProgress => {
  const progress = progressMessage(response, clientElapsedMs);
  const percent = reportedPercent(response.progress);
  return percent === undefined ? progress : { ...progress, percent };
};

export const scanFailureFromError = (error: unknown): 'interrupted' | 'busy' | null => {
  if (!(error instanceof ApiError)) return null;
  if (error.scanFailure) return error.scanFailure;
  return error.status === 503 ? 'busy' : null;
};

const errorMessage = (detail: unknown, fallback: string) => {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) return detail.map((item: any) => item?.msg || String(item)).join(' | ');
  if (detail && typeof detail === 'object' && typeof (detail as any).message === 'string') return (detail as any).message;
  return fallback;
};

const asApiError = (error: unknown): ApiError => {
  if (error instanceof ApiError) {
    if (error.status === 401) { reportSessionEnded(); }
    return error;
  }
  let apiError: ApiError;
  if (axios.isAxiosError(error)) {
    apiError = new ApiError(error.response?.status, errorMessage(error.response?.data?.detail, error.message));
  } else {
    apiError = new ApiError(undefined, error instanceof Error ? error.message : 'Unable to reach the backend.');
  }
  if (apiError.status === 401) { reportSessionEnded(); }
  return apiError;
};

export interface AuthLoginRequest {
  email: string;
  password: string;
}

export interface AuthRegisterRequest {
  name: string;
  email: string;
  school: string;
  password: string;
}

export interface AuthResponse {
  token: string;
  email: string;
  name: string;
  school?: string;
  notice?: ReturnType<typeof authNotice>;
}

export function validateGoogleDocsUrl(url: string): boolean {
  if (!url) return false;
  if (url.includes('demo')) return true;
  return url.includes('docs.google.com');
}

async function sessionUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new ApiError(undefined, 'Unable to read your session. Please sign in again.');
  if (!data.session?.user.id) throw new ApiError(undefined, 'Please sign in to continue.');
  return data.session.user.id;
}

const pause = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

export const PROVISIONAL_SCAN_MESSAGE = 'The AI review could not finish, so the score would only be provisional. Please scan again in a little while.';

export async function pollScan(
  analysisRunId: string,
  options: { intervalMs?: number; timeoutMs?: number; onStatus?: (progress: ScanProgress) => void } = {},
): Promise<BackendScanResult> {
  const startedAt = Date.now();
  const deadline = startedAt + (options.timeoutMs ?? POLL_SAFETY_TIMEOUT_MS);
  const intervalMs = options.intervalMs ?? POLL_INTERVAL_MS;
  let failures = 0;
  let first = true;
  while (Date.now() <= deadline) {
    if (!first && intervalMs) await pause(intervalMs);
    first = false;
    try {
      const response = await authenticatedRequest<ScanStatusResponse>({ method: 'GET', url: `api/scans/${analysisRunId}` });
      if (response.data.status === 'completed' && response.data.result) {
        // A score the AI review did not finish is provisional: fail the scan so the person returns to the confirm step to retry
        if (reviewUnfinished(response.data.result)) throw new ApiError(undefined, PROVISIONAL_SCAN_MESSAGE);
        // Listed pairings were not evaluated: the server shows no score, so the scan fails like an unfinished review. A paper with nothing to compare is not this.
        if (pairingsUnevaluated(response.data.result)) throw new ApiError(undefined, unevaluatedPairingsMessage(response.data.result));
        return response.data.result;
      }
      if (response.data.status === 'failed') {
        throw new ApiError(
          undefined,
          response.data.error || 'The scan failed on the server.',
          response.data.failure_kind === 'interrupted' ? 'interrupted' : undefined,
        );
      }
      failures = 0;
      options.onStatus?.(scanProgressFromStatus(response.data, Date.now() - startedAt));
    } catch (error) {
      const apiError = asApiError(error);
      if (apiError.status === 402 || apiError.status === 422 || apiError.status === 503) throw apiError;
      if (error instanceof ApiError && error.status === undefined) throw error;
      if (apiError.status === 401) throw new ApiError(apiError.status, 'Your session expired. Please sign in again.');
      if (apiError.status === 404) throw new ApiError(404, 'We could not find this scan. Please start it again.');
      if (++failures >= MAX_POLL_FAILURES) throw new ApiError(apiError.status, 'We could not check on your scan. Check your connection and try again.');
    }
  }
  throw new ApiError(undefined, 'We could not confirm the scan status after an hour. Please try again.');
}

export async function startScanApi(
  req: ScanRunRequest,
  options?: { intervalMs?: number; timeoutMs?: number; onStatus?: (progress: ScanProgress) => void; onStarted?: (analysisRunId: string) => void },
): Promise<BackendScanResult> {
  try {
    const userId = await sessionUserId();
    let response;
    if (req.file) {
      const form = new FormData();
      form.append('file', req.file as any);
      form.append('user_id', userId);
      if (req.manuscript_title) form.append('manuscript_title', req.manuscript_title);
      if (req.template_toc?.length) form.append('template_toc', JSON.stringify(req.template_toc));
      if (req.selected_sections?.length) form.append('selected_sections', JSON.stringify(req.selected_sections));
      response = await authenticatedRequest<ScanJobResponse>({
        method: 'POST', url: 'api/scans/upload', data: form, headers: { 'Content-Type': 'multipart/form-data' },
      });
    } else {
      if (!req.document_url || !validateGoogleDocsUrl(req.document_url)) throw new ApiError(422, 'Invalid Google Docs URL');
      response = await authenticatedRequest<ScanJobResponse>({
        method: 'POST', url: 'api/scans/start',
        data: {
          user_id: userId, doc_url: req.document_url, manuscript_title: req.manuscript_title,
          ...(req.template_toc?.length ? { template_toc: req.template_toc } : {}),
          ...(req.selected_sections?.length ? { selected_sections: req.selected_sections } : {}),
        },
      });
    }
    if (!response.data.analysis_run_id) throw new ApiError(undefined, 'Backend accepted the scan but returned no analysis_run_id.');
    options?.onStarted?.(response.data.analysis_run_id);
    options?.onStatus?.(scanProgressFromStatus(response.data));
    return pollScan(response.data.analysis_run_id, options);
  } catch (error) {
    throw asApiError(error);
  }
}

export async function getScanApi(analysisRunId: string): Promise<BackendScanResult> {
  try {
    const response = await authenticatedRequest<ScanStatusResponse>({ method: 'GET', url: `api/scans/${analysisRunId}` });
    if (response.data.status !== 'completed' || !response.data.result) throw new ApiError(undefined, 'The full report is not ready. Refresh and try again.');
    return response.data.result;
  } catch (error) {
    throw asApiError(error);
  }
}

export async function unlockScanApi(analysisRunId: string): Promise<{ result: BackendScanResult; unlock: UnlockResponse }> {
  try {
    const response = await authenticatedRequest<UnlockResponse>({ method: 'POST', url: `api/scans/${analysisRunId}/unlock` });
    if (!response.data.unlocked) throw new ApiError(undefined, 'The report could not be unlocked.');
    return { unlock: response.data, result: await getScanApi(analysisRunId) };
  } catch (error) {
    throw asApiError(error);
  }
}

/** Deletes the report on the server. Resolves false on any failure instead of throwing. */
export async function discardScanApi(analysisRunId: string): Promise<boolean> {
  try {
    await authenticatedRequest({ method: 'POST', url: `api/scans/${encodeURIComponent(analysisRunId)}/discard` });
    return true;
  } catch {
    return false;
  }
}

export interface CreditLedgerEntry { delta: number; balance_after: number; kind: string; created_at: string; }

export type PaymentStatus = 'pending' | 'approved' | 'rejected' | 'failed';
export type PaymentReviewState = 'unreviewed' | 'confirmed' | 'rejected' | 'not_required';

export interface CreditPayment {
  pymt_txn_id: string;
  /** The server's own code (RS-…). The reference the person typed is reference_number. */
  reference?: string;
  status: PaymentStatus;
  credit_amount: number;
  amount: number;
  method: string | null;
  reference_number: string | null;
  payer_name: string | null;
  has_proof: boolean;
  /** Old receipt rows have no provider; simulated checkouts say "simulated". */
  provider?: 'receipt' | 'simulated';
  gateway_status?: 'pending' | 'paid' | 'cancelled' | 'expired' | null;
  session_id?: string | null;
  paid_at?: string | null;
  submitted_at: string;
  reviewed_at: string | null;
  reject_reason: string | null;
  review_state: PaymentReviewState;
  credits_taken_back: number;
}

async function creditsRequest<T>(request: AxiosRequestConfig) {
  try {
    const userId = await sessionUserId();
    const response = await authenticatedRequest<T>({ ...request, headers: { ...request.headers, 'X-User-Id': userId } });
    return response.data;
  } catch (error) {
    throw asApiError(error);
  }
}

export const getCreditBalanceApi = async (): Promise<number> =>
  (await creditsRequest<{ balance: number }>({ method: 'GET', url: 'api/credits/balance' })).balance;

export const getCreditHistoryApi = async (): Promise<CreditLedgerEntry[]> =>
  (await creditsRequest<{ entries: CreditLedgerEntry[] }>({ method: 'GET', url: 'api/credits/history', params: { limit: 200 } })).entries;

export type CheckoutStatus = 'pending' | 'paid' | 'cancelled' | 'expired';

export interface CheckoutCreated {
  session_id: string;
  checkout_url: string;
  status: CheckoutStatus;
  amount: number;
  credits: number;
  expires_at: string;
  return_to: 'web' | 'app';
}

export interface Checkout extends Omit<CheckoutCreated, 'checkout_url'> {
  method: CheckoutMethodId | null;
  created_at: string;
  paid_at: string | null;
  /** The owner's balance now, so a paid checkout shows the new total at once. */
  balance: number;
}

/** Starts a simulated checkout for one of the server's packages. The app pays it in-app with payCheckoutApi. */
export const createCheckoutApi = (creditAmount: number, returnTo: 'app' | 'web') =>
  creditsRequest<CheckoutCreated>({
    method: 'POST',
    url: 'api/payments/checkout',
    data: { credit_amount: creditAmount, return_to: returnTo },
  });

export const getCheckoutApi = (sessionId: string) =>
  creditsRequest<Checkout>({ method: 'GET', url: `api/payments/${encodeURIComponent(sessionId)}` });

export type CheckoutMethodId = 'gcash' | 'maya' | 'card';

/** Pays a pending simulated checkout (test mode). Paying a paid checkout again changes nothing on the server. */
export const payCheckoutApi = (sessionId: string, method: CheckoutMethodId) =>
  creditsRequest<Checkout>({
    method: 'POST',
    url: `api/payments/${encodeURIComponent(sessionId)}/pay`,
    data: { method },
  });

/** Cancels a pending simulated checkout. Nothing is charged. */
export const cancelCheckoutApi = (sessionId: string) =>
  creditsRequest<Checkout>({ method: 'POST', url: `api/payments/${encodeURIComponent(sessionId)}/cancel` });

export const getCreditPaymentsApi = async (): Promise<CreditPayment[]> =>
  (await creditsRequest<{ items: CreditPayment[] }>({ method: 'GET', url: 'api/credits/payments' })).items;

export async function loginApi(req: AuthLoginRequest): Promise<AuthResponse> {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: req.email.trim().toLowerCase(),
    password: req.password,
  });
  if (error) throw new Error(error.message);
  if (!data.session) throw new Error('Sign-in did not return a session. Please try again.');
  return saveAuthSession(data.session, 'signin');
}

export async function registerApi(req: AuthRegisterRequest): Promise<AuthResponse | null> {
  const { data, error } = await supabase.auth.signUp({
    email: req.email.trim().toLowerCase(),
    password: req.password,
    options: {
      data: { full_name: req.name.trim(), school: req.school.trim() },
    },
  });
  if (error) throw new Error(error.message);
  if (data.user?.identities?.length === 0) {
    throw new Error('This email is already registered. Try signing in instead.');
  }
  return data.session ? saveAuthSession(data.session, 'signup') : null;
}

async function saveAuthSession(session: Session, action: 'signup' | 'signin'): Promise<AuthResponse> {
  const { user } = session;
  const response: AuthResponse = {
    token: session.access_token,
    email: user.email || '',
    name: user.user_metadata.full_name || user.user_metadata.name || user.email?.split('@')[0] || '',
    school: user.user_metadata.school || '',
    notice: authNotice(user, action),
  };
  resetSessionEnded();
  await saveSession({
    authToken: response.token,
    userEmail: response.email,
    userName: response.name,
    userInstitution: response.school,
    isLoggedIn: true,
  });
  return response;
}

export async function loginWithGoogle(): Promise<void> {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: AUTH_REDIRECT_URL, skipBrowserRedirect: true },
  });
  if (error) throw new Error(error.message);
  if (!data.url) throw new Error('Unable to start Google sign-in. Please try again.');
  const url = new URL(data.url);
  // Hermes lacks WebCrypto: upgrade Supabase's plain challenge while keeping its stored verifier.
  if (url.searchParams.get('code_challenge_method') === 'plain') {
    const verifier = url.searchParams.get('code_challenge');
    if (!verifier) throw new Error('Unable to start secure Google sign-in. Please try again.');
    const challenge = btoa(String.fromCharCode(...sha256(verifier)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    url.searchParams.set('code_challenge', challenge);
    url.searchParams.set('code_challenge_method', 's256');
  }
  try {
    await Linking.openURL(url.toString());
  } catch {
    throw new Error('Unable to open Google sign-in. Please check your browser and try again.');
  }
}

export async function completeAuthRedirect(url: string): Promise<boolean> {
  const callback = new URL(url);
  const redirect = new URL(AUTH_REDIRECT_URL);
  if (callback.protocol !== redirect.protocol || callback.host !== redirect.host || callback.pathname !== redirect.pathname) {
    return false;
  }
  const params = callback.searchParams;
  const error = params.get('error') || new URLSearchParams(callback.hash.slice(1)).get('error');
  if (error) throw new Error('Google sign-in was cancelled or could not be completed. Please try again.');
  const code = params.get('code');
  if (!code) throw new Error('Google sign-in did not return a code. Please try again.');
  const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) throw new Error(exchangeError.message);
  if (!data.session) throw new Error('Google sign-in did not return a session. Please try again.');
  await saveAuthSession(data.session, 'signin');
  return true;
}

export async function authNoticeForCurrentSession() {
  const { data } = await supabase.auth.getSession();
  return authNotice(data.session?.user ?? null, 'signin');
}
