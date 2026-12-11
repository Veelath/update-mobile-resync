import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { apiClient, getCreditPaymentsApi, PurchaseProof, purchaseCreditsApi } from '../src/services/api';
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

const proof: PurchaseProof = {
  reference_number: '1234 567 890',
  payer_name: 'Test Reader',
  file_name: 'receipt.png',
  content_type: 'image/png',
  proof_data: 'iVBORw0KGgo=',
};

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(supabase.auth.getSession).mockResolvedValue({
    data: { session: { access_token: 'test-access-token', user: { id: 'test-user' } } },
    error: null,
  } as never);
});

describe('credit purchase request', () => {
  it.each(['gcash', 'bank_transfer'] as const)('posts a %s receipt to /api/credits/purchase with the proof', async (method) => {
    const request = jest.spyOn(apiClient, 'request').mockResolvedValue({
      data: { pymt_txn_id: 'p1', amount: 450, credit_amount: 20, balance: 25, method, status: 'approved', review_state: 'unreviewed' },
    });

    const result = await purchaseCreditsApi(20, method, proof);

    expect(request).toHaveBeenCalledTimes(1);
    const sent = request.mock.calls[0][0];
    expect(sent).toMatchObject({
      method: 'POST',
      url: 'api/credits/purchase',
      headers: { 'X-User-Id': 'test-user', Authorization: 'Bearer test-access-token' },
      data: { credit_amount: 20, method, proof },
    });
    expect(result.balance).toBe(25);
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
