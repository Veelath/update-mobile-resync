import { beforeEach, describe, expect, it, jest } from '@jest/globals';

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

import {
  apiClient,
  ApiError,
  getCreditBalanceApi,
  LONG_PROCESSING_THRESHOLD_MS,
  PROVISIONAL_SCAN_MESSAGE,
  pollScan,
  scanFailureFromError,
  scanProgressFromStatus,
  startScanApi,
  downloadGoogleDocx,
  getManuscriptOutline,
  unlockScanApi,
} from '../src/services/api';
import { scanFromBackend } from '../src/services/scanRepository';
import { supabase } from '../src/services/supabase';
import { registerSessionEndedCleanup, registerSessionEndedHandler, resetSessionEnded } from '../src/services/sessionEvents';

const result = {
  analysis_run_id: 'scan-1',
  manuscript_title: 'Paper',
  overall_coherence_score: 82,
  sections_analyzed: ['Introduction', 'Methods'],
  access: { unlocked: false, unlock_cost: 1, locked_counts: { sections: 1, citations: 3, recommendations: 4 } },
  recommendations: [],
  citations: [],
};

beforeEach(() => {
  jest.restoreAllMocks();
  resetSessionEnded();
  jest.mocked(supabase.auth.getSession).mockResolvedValue({
    data: { session: { access_token: 'token', user: { id: 'user-1' } } }, error: null,
  } as any);
});

describe('session status errors', () => {
  it('passes a private-document 403 detail through without ending or clearing the session', async () => {
    const ended = jest.fn();
    const clearSession = jest.fn<() => void>();
    const unsubscribe = registerSessionEndedHandler(ended);
    registerSessionEndedCleanup(clearSession);
    jest.spyOn(apiClient, 'request').mockRejectedValue(new ApiError(403, 'Unable to open the document. Make sure sharing is set to Anyone with the link can view'));

    await expect(startScanApi({ document_url: 'https://docs.google.com/document/d/private' })).rejects.toThrow('Unable to open the document. Make sure sharing is set to Anyone with the link can view');
    expect(ended).not.toHaveBeenCalled();
    expect(clearSession).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('ends the session once for a 401', async () => {
    const ended = jest.fn();
    const unsubscribe = registerSessionEndedHandler(ended);
    jest.spyOn(apiClient, 'request').mockRejectedValue(new ApiError(401, 'Invalid or expired session.'));

    await expect(startScanApi({ document_url: 'https://docs.google.com/document/d/private' })).rejects.toThrow('Invalid or expired session.');
    await expect(startScanApi({ document_url: 'https://docs.google.com/document/d/private' })).rejects.toThrow('Invalid or expired session.');
    expect(ended).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});

describe('document and template requests', () => {
  it('checks a document using multipart form data', async () => {
    const request = jest.spyOn(apiClient, 'request').mockResolvedValue({ data: { looks_like_paper: false, paper_problem: 'Not a paper' } } as any);
    await expect(getManuscriptOutline({ docUrl: 'https://docs.google.com/document/d/example' })).resolves.toMatchObject({ looks_like_paper: false });
    expect((request.mock.calls[0][0].data as any).get('doc_url')).toBe('https://docs.google.com/document/d/example');
  });

  it('sends template_toc with the outline check only when a non-empty template is given', async () => {
    const request = jest.spyOn(apiClient, 'request').mockResolvedValue({ data: { looks_like_paper: true } } as any);
    const docUrl = { docUrl: 'https://docs.google.com/document/d/example' };
    await getManuscriptOutline(docUrl, ['Methods', 'References']);
    expect((request.mock.calls[0][0].data as any).get('template_toc')).toBe('["Methods","References"]');
    await getManuscriptOutline(docUrl, []);
    expect((request.mock.calls[1][0].data as any).get('template_toc')).toBeNull();
    await getManuscriptOutline(docUrl);
    expect((request.mock.calls[2][0].data as any).get('template_toc')).toBeNull();
  });

  it.each([true, false])('sends the template for file=%s and omits it without headings', async (file) => {
    const request = jest.spyOn(apiClient, 'request').mockImplementation(async (config: any) => config.method === 'POST'
      ? { data: { status: 'queued', analysis_run_id: 'scan-1' } } as any
      : { data: { status: 'completed', result } } as any);
    const source = file ? { file: { uri: 'file://paper', name: 'paper.docx', type: 'application/docx' } } : { document_url: 'https://docs.google.com/document/d/example' };
    await startScanApi({ ...source, template_toc: ['Methods', 'References'] }, { intervalMs: 0 });
    const data = request.mock.calls[0][0].data as any;
    if (file) expect(data.get('template_toc')).toBe('["Methods","References"]');
    else expect(data.template_toc).toEqual(['Methods', 'References']);
    request.mockClear();
    await startScanApi(source, { intervalMs: 0 });
    const without = request.mock.calls[0][0].data as any;
    if (file) expect(without.get('template_toc')).toBeNull();
    else expect(without).not.toHaveProperty('template_toc');
  });
});

describe('credits', () => {
  it('reads the balance for the signed-in user', async () => {
    const request = jest.spyOn(apiClient, 'request').mockResolvedValue({ data: { user_id: 'user-1', balance: 7 } } as any);
    await expect(getCreditBalanceApi()).resolves.toBe(7);
    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      url: 'api/credits/balance',
      headers: expect.objectContaining({ 'X-User-Id': 'user-1', Authorization: 'Bearer token' }),
    }));
  });

  it('does not invent a balance when the request fails', async () => {
    jest.spyOn(apiClient, 'request').mockRejectedValue(new Error('offline'));
    await expect(getCreditBalanceApi()).rejects.toThrow('offline');
  });
});

describe('scan polling', () => {
  it('checks immediately, then waits five seconds between status requests', async () => {
    jest.useFakeTimers();
    try {
      const request = jest.spyOn(apiClient, 'request')
        .mockResolvedValueOnce({ data: { status: 'processing', analysis_run_id: 'scan-1' } } as any)
        .mockResolvedValueOnce({ data: { status: 'completed', analysis_run_id: 'scan-1', result } } as any);
      const polling = pollScan('scan-1');
      await jest.advanceTimersByTimeAsync(0);
      expect(request).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(4999);
      expect(request).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      await expect(polling).resolves.toEqual(result);
      expect(request).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('uses a queued status message even without queue fields', () => {
    expect(scanProgressFromStatus({ status: 'processing', status_message: 'Waiting in queue' }))
      .toEqual({ state: 'processing', message: 'Waiting in queue' });
    expect(scanProgressFromStatus({ status: 'queued' }).message).toBe('Getting ready to analyze your manuscript');
  });

  it('takes the percent from the server progress, rounded and kept to 1-99', () => {
    expect(scanProgressFromStatus({ status: 'processing', progress: 42.4 })).toEqual({ state: 'processing', message: 'Analyzing your manuscript', percent: 42 });
    expect(scanProgressFromStatus({ status: 'processing', progress: 150 }).percent).toBe(99);
    expect(scanProgressFromStatus({ status: 'processing', progress: 0 }).percent).toBe(1);
    expect(scanProgressFromStatus({ status: 'processing', progress: 35, status_message: 'Waiting in queue' }))
      .toEqual({ state: 'processing', message: 'Waiting in queue', percent: 35 });
  });

  it('omits the percent when the server reports null or nothing', () => {
    expect(scanProgressFromStatus({ status: 'processing', progress: null })).not.toHaveProperty('percent');
    expect(scanProgressFromStatus({ status: 'processing' })).not.toHaveProperty('percent');
  });

  it('passes the server percent to onStatus while polling', async () => {
    jest.spyOn(apiClient, 'request')
      .mockResolvedValueOnce({ data: { status: 'processing', analysis_run_id: 'scan-1', progress: 60 } } as any)
      .mockResolvedValueOnce({ data: { status: 'completed', analysis_run_id: 'scan-1', result } } as any);
    const onStatus = jest.fn();

    await pollScan('scan-1', { intervalMs: 0, onStatus });
    expect(onStatus).toHaveBeenCalledWith(expect.objectContaining({ percent: 60 }));
  });

  it('finishes when the backend reports completed', async () => {
    jest.spyOn(apiClient, 'request')
      .mockResolvedValueOnce({ data: { status: 'processing', analysis_run_id: 'scan-1' } } as any)
      .mockResolvedValueOnce({ data: { status: 'completed', analysis_run_id: 'scan-1', result } } as any);

    await expect(pollScan('scan-1', { intervalMs: 0 })).resolves.toEqual(result);
  });

  it('fails when the backend reports failed', async () => {
    jest.spyOn(apiClient, 'request').mockResolvedValue({
      data: { status: 'failed', analysis_run_id: 'scan-1', error: 'Not a research paper.' },
    } as any);

    await expect(pollScan('scan-1', { intervalMs: 0 })).rejects.toThrow('Not a research paper.');
  });

  it('treats a provisional completed result as a failed scan, on the resume path and a fresh scan', async () => {
    const provisional = { ...result, ai_synthesis: { review_status: { status: 'partial', unreviewed: 2 } } };
    jest.spyOn(apiClient, 'request').mockResolvedValue({ data: { status: 'completed', analysis_run_id: 'scan-1', result: provisional } } as any);
    await expect(pollScan('scan-1', { intervalMs: 0 })).rejects.toThrow(PROVISIONAL_SCAN_MESSAGE);

    jest.spyOn(apiClient, 'request').mockImplementation(async (config: any) => config.method === 'POST'
      ? { data: { status: 'queued', analysis_run_id: 'scan-1' } } as any
      : { data: { status: 'completed', analysis_run_id: 'scan-1', result: provisional } } as any);
    await expect(startScanApi({ document_url: 'https://docs.google.com/document/d/example' }, { intervalMs: 0 })).rejects.toThrow(PROVISIONAL_SCAN_MESSAGE);
  });

  it('fails a completed scan whose listed pairings could not be evaluated, with the server note', async () => {
    const unevaluated = {
      ...result,
      ai_synthesis: { review_status: { status: 'complete', unreviewed: 0 } },
      scoring: { no_score: true, coverage: { state: 'incomplete', not_evaluated: 1, notes: ['1 listed pairing could not be evaluated, so no score is shown.'] } },
    };
    jest.spyOn(apiClient, 'request').mockResolvedValue({ data: { status: 'completed', analysis_run_id: 'scan-1', result: unevaluated } } as any);

    await expect(pollScan('scan-1', { intervalMs: 0 })).rejects.toThrow('1 listed pairing could not be evaluated, so no score is shown. Please scan again in a little while.');
  });

  it('does not fail a paper with nothing to compare: it stays No score and is not sent to scan again', async () => {
    const nothing = { ...result, scoring: { no_score: true, coverage: { state: 'none', not_evaluated: 0, notes: [] } } };
    jest.spyOn(apiClient, 'request').mockResolvedValue({ data: { status: 'completed', analysis_run_id: 'scan-1', result: nothing } } as any);

    await expect(pollScan('scan-1', { intervalMs: 0 })).resolves.toEqual(nothing);
  });

  it('still opens a result saved before review status existed', async () => {
    jest.spyOn(apiClient, 'request').mockResolvedValue({ data: { status: 'completed', analysis_run_id: 'scan-1', result } } as any);
    await expect(pollScan('scan-1', { intervalMs: 0 })).resolves.toEqual(result);
  });

  it('shows a queued scan as analyzing, since scans run side by side', () => {
    expect(scanProgressFromStatus({ status: 'queued' })).toMatchObject({ state: 'processing' });
  });

  it('keeps a long-running scan in progress with the taking-longer message', () => {
    const progress = scanProgressFromStatus({
      status: 'processing',
      elapsed_seconds: LONG_PROCESSING_THRESHOLD_MS / 1000,
    });

    expect(progress).toEqual({
      state: 'taking-longer',
      message: 'This is taking longer than usual. Your scan is still running.',
    });
  });

  it('maps an interrupted backend failure to the interrupted state', async () => {
    jest.spyOn(apiClient, 'request').mockResolvedValue({
      data: {
        status: 'failed',
        analysis_run_id: 'scan-1',
        error: 'This scan was interrupted because our server restarted. Nothing was charged. Please start it again.',
        failure_kind: 'interrupted',
      },
    } as any);

    const error = await pollScan('scan-1', { intervalMs: 0 }).catch((reason) => reason);
    expect(scanFailureFromError(error)).toBe('interrupted');
  });

  it('stops following a scan whose status checks keep failing', async () => {
    const request = jest.spyOn(apiClient, 'request').mockRejectedValue(new ApiError(500, 'boom'));

    await expect(pollScan('scan-1', { intervalMs: 0 })).rejects.toThrow('We could not check on your scan');
    expect(request).toHaveBeenCalledTimes(6);
  });

  it('stops right away when the session has expired', async () => {
    jest.spyOn(apiClient, 'request').mockRejectedValue(new ApiError(401, 'no'));

    await expect(pollScan('scan-1', { intervalMs: 0 })).rejects.toThrow('session expired');
  });

  it('maps a 503 response to the busy state', () => {
    expect(scanFailureFromError(new ApiError(503, 'busy'))).toBe('busy');
  });
});

it('maps a locked result without inventing locked counts', () => {
  const scan = scanFromBackend(result);
  expect(scan.unlocked).toBe(false);
  expect(scan.result?.access?.locked_counts).toEqual({ sections: 1, citations: 3, recommendations: 4 });
});

describe('unlock', () => {
  it('returns the refreshed unlocked result after successful unlock', async () => {
    jest.spyOn(apiClient, 'request')
      .mockResolvedValueOnce({ data: { unlocked: true, charged: true, credits_remaining: 2 } } as any)
      .mockResolvedValueOnce({ data: { status: 'completed', analysis_run_id: 'scan-1', result: { ...result, access: { ...result.access, unlocked: true } } } } as any);

    await expect(unlockScanApi('scan-1')).resolves.toMatchObject({
      unlock: { credits_remaining: 2 }, result: { access: { unlocked: true } },
    });
  });

  it('reports a 402 without treating the report as unlocked', async () => {
    const error = Object.assign(new Error('Request failed'), {
      isAxiosError: true, response: { status: 402, data: { detail: 'Not enough credits to unlock this report.' } },
    });
    jest.spyOn(apiClient, 'request').mockRejectedValue(error);

    await expect(unlockScanApi('scan-1')).rejects.toMatchObject({
      status: 402, message: 'Not enough credits to unlock this report.',
    });
  });
});

it('uses usable manuscript titles and available source fallbacks', () => {
  expect(scanFromBackend({ ...result, manuscript_title: '  My Thesis  ' }).title).toBe('My Thesis');
  expect(scanFromBackend({ ...result, manuscript_title: 'III', doc_url: 'https://docs.google.com/document/d/example' }).title).toBe('Google Docs manuscript');
  expect(scanFromBackend({ ...result, manuscript_title: 'Table of contents', doc_url: 'paper.docx' }).title).toBe('paper');
  expect(scanFromBackend({ ...result, manuscript_title: null }).title).toBe('Untitled manuscript');
});

describe('downloadGoogleDocx', () => {
  it('posts the link as doc_url and returns the Word bytes with the decoded file name', async () => {
    const request = jest.spyOn(apiClient, 'request').mockResolvedValue({
      data: new Uint8Array([80, 75, 3, 4]).buffer,
      headers: { 'x-doc-filename': encodeURIComponent('School Template Ä.docx') },
    } as any);

    const { bytes, name } = await downloadGoogleDocx('https://docs.google.com/document/d/abcdefghijk');

    const config = request.mock.calls[0][0] as any;
    expect(config.method).toBe('POST');
    expect(config.url).toBe('api/manuscripts/google-docx');
    expect(config.responseType).toBe('arraybuffer');
    expect(config.data).toBeInstanceOf(FormData);
    expect((config.data as any).get('doc_url')).toBe('https://docs.google.com/document/d/abcdefghijk');
    expect(Array.from(bytes)).toEqual([80, 75, 3, 4]);
    expect(name).toBe('School Template Ä.docx');
  });

  it('falls back to Google Doc.docx when the server sends no file name', async () => {
    jest.spyOn(apiClient, 'request').mockResolvedValue({ data: new ArrayBuffer(0), headers: {} } as any);
    const { name } = await downloadGoogleDocx('https://docs.google.com/document/d/abcdefghijk');
    expect(name).toBe('Google Doc.docx');
  });
});
