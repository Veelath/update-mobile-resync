import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { apiClient, createCheckoutApi, getCheckoutApi, getCreditPaymentsApi } from '../src/services/api';
import { supabase } from '../src/services/supabase';

jest.mock('../src/config.local', () => ({
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'test-anon-key',
}), { virtual: true });
jest.mock('../src/services/supabase', () => ({
  AUTH_REDIRECT_URL: 'com.resync.app://auth/callback',
  supabase: { auth: { getSession: jest.fn() } },
}));
jest.mock('../src/services/session', () => ({ saveSession: jest.fn() }));

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(supabase.auth.getSession).mockResolvedValue({
    data: { session: { access_token: 'test-access-token', user: { id: 'test-user' } } },
    error: null,
  } as never);
});

describe('simulated checkout requests', () => {
  it('creates a checkout for the package, returning to the app', async () => {
    const request = jest.spyOn(apiClient, 'request').mockResolvedValue({
      data: { session_id: 'cs_sim_abc', checkout_url: '/pay/cs_sim_abc', status: 'pending', amount: 450, credits: 20, expires_at: '2026-12-14T10:00:00Z', return_to: 'app' },
    });

    const result = await createCheckoutApi(20, 'app');

    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toMatchObject({
      method: 'POST',
      url: 'api/payments/checkout',
      headers: { 'X-User-Id': 'test-user', Authorization: 'Bearer test-access-token' },
      data: { credit_amount: 20, return_to: 'app' },
    });
    expect(result.session_id).toBe('cs_sim_abc');
  });

  it('reads one checkout by its session id and maps the balance and status', async () => {
    const body = { session_id: 'cs_sim_abc', status: 'paid', amount: 450, credits: 20, method: 'gcash', created_at: '', expires_at: '', paid_at: '2026-12-14T09:00:00Z', balance: 25, return_to: 'app' };
    const request = jest.spyOn(apiClient, 'request').mockResolvedValue({ data: body });

    const result = await getCheckoutApi('cs_sim_abc');

    expect(request.mock.calls[0][0]).toMatchObject({ method: 'GET', url: 'api/payments/cs_sim_abc' });
    expect(result).toMatchObject({ status: 'paid', credits: 20, balance: 25 });
  });
});

describe('credit payments request', () => {
  it('reads the student payments list and returns its items', async () => {
    const items = [{ pymt_txn_id: 'p2', status: 'rejected', review_state: 'rejected', reject_reason: 'Wrong amount.', credits_taken_back: 3 }];
    const request = jest.spyOn(apiClient, 'request').mockResolvedValue({ data: { items } });

    await expect(getCreditPaymentsApi()).resolves.toEqual(items);
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ method: 'GET', url: 'api/credits/payments' }));
  });
});

describe('retired routes', () => {
  const SRC = join(__dirname, '..', 'src');
  const RETIRED = ['/api/credits/checkout', '/api/credits/confirm', '/api/credits/proof', 'credits/checkout', 'credits/confirm', 'credits/proof'];

  const sourceFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return sourceFiles(path);
      return /\.(ts|tsx|js|jsx)$/.test(name) ? [path] : [];
    });

  it('no source file calls /api/credits/checkout, /confirm or /proof', () => {
    const hits = sourceFiles(SRC).flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return RETIRED.filter((route) => text.includes(route)).map((route) => `${relative(SRC, file)} mentions ${route}`);
    });
    expect(hits).toEqual([]);
  });
});
