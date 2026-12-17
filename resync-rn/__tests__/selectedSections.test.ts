import { beforeEach, expect, it, jest } from '@jest/globals';

jest.mock('../src/config.local', () => ({
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'test-anon-key',
}), { virtual: true });
jest.mock('../src/services/supabase', () => ({
  AUTH_REDIRECT_URL: 'com.resync.app://auth/callback',
  supabase: { auth: { getSession: jest.fn() } },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(), setItem: jest.fn(),
}));
jest.mock('../src/services/session', () => ({ saveSession: jest.fn() }));

import { apiClient, startScanApi } from '../src/services/api';
import { supabase } from '../src/services/supabase';

const result = { analysis_run_id: 'scan-1', manuscript_title: 'Paper', overall_coherence_score: 82, sections_analyzed: [], access: { unlocked: false, unlock_cost: 1, locked_counts: { sections: 0, citations: 0, recommendations: 0 } }, recommendations: [], citations: [] };

beforeEach(() => {
  jest.restoreAllMocks();
  jest.mocked(supabase.auth.getSession).mockResolvedValue({
    data: { session: { user: { id: 'user-1' }, access_token: 'token' } },
  } as any);
});

const scanRequest = (request: ReturnType<typeof jest.spyOn>) => request.mockImplementation(async (config: any) => config.method === 'POST'
  ? { data: { status: 'queued', analysis_run_id: 'scan-1' } } as any
  : { data: { status: 'completed', result } } as any);

it.each([true, false])('sends the chosen sections with the scan when file=%s, and nothing when every section is chosen', async (file) => {
  const source = file ? { file: { uri: 'file://paper', name: 'paper.docx', type: 'application/docx' } } : { document_url: 'https://docs.google.com/document/d/example' };
  const request = scanRequest(jest.spyOn(apiClient, 'request'));
  await startScanApi({ ...source, selected_sections: ['abstract', 'methodology'] }, { intervalMs: 0 });
  const data = request.mock.calls[0][0].data as any;
  if (file) expect(data.get('selected_sections')).toBe('["abstract","methodology"]');
  else expect(data.selected_sections).toEqual(['abstract', 'methodology']);
  request.mockClear();
  await startScanApi(source, { intervalMs: 0 });
  const without = request.mock.calls[0][0].data as any;
  if (file) expect(without.get('selected_sections')).toBeNull();
  else expect(without).not.toHaveProperty('selected_sections');
});
