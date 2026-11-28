import { describe, expect, it, jest, beforeEach } from '@jest/globals';

jest.mock('../src/data/report', () => ({
  // The real module pulls in screen code; the PDF only needs the pair filter, written here the way the report writes it.
  usablePair: (pair: { section_a: string; section_b: string }) => !!pair.section_a.trim() && !!pair.section_b.trim() && pair.section_a !== pair.section_b,
}));

import { buildReportPdf, pairPoints, pdfSafe, reportFileName, reportPdfBase64, sectionScores, RESYNC_SITE } from '../src/services/reportPdf';
import sample from './fixtures/sampleResult.json';

const result: any = sample;
const pdfText = (locked = false) => buildReportPdf(result, 'A Sample Thesis', [{ ref: 'Smith (2020). A paper.', status: 'public' }], locked).output();

describe('report PDF', () => {
  it('puts the score report first and the manuscript text after it', () => {
    const pdf = pdfText();
    const order = ['Score by category', 'Scores by section', 'Findings', 'Recommendations', 'Citations', 'Manuscript text'].map(label => pdf.indexOf(label));
    expect(order.every(position => position >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('links only to the Resync site and never to the report itself', () => {
    const pdf = pdfText();
    expect(pdf).toContain(RESYNC_SITE);
    const links = [...pdf.matchAll(/\/URI \((.*?)\)/g)].map(match => match[1]);
    expect(links.length).toBeGreaterThan(0);
    expect(links.every(link => link === RESYNC_SITE)).toBe(true);
    expect(pdf).not.toContain(result.analysis_run_id);
  });

  it('says a locked report is a preview and still builds', () => {
    expect(pdfText(true)).toContain('preview');
  });

  it('prints the stored sections as the manuscript text, with no Word copy', () => {
    const pdf = pdfText();
    expect(pdf).toContain('The text that was scanned, section by section.');
    expect(pdf).not.toContain('A copy of your uploaded document');
  });

  it('swaps characters the standard PDF fonts cannot draw', () => {
    expect(pdfSafe('A → B ≥ 5, β = .3')).toBe('A -> B >= 5, beta = .3');
    expect(pdfSafe('日本語')).toBe('???');
  });

  it('scores a pair by the points of the checks it takes part in, like the score does', () => {
    const pair = (over: object) => ({ order: 1, section_a: 'a', section_b: 'b', adjacent: true, numeric_applicable: false, severity: 'None', failed_dimension: 'none',
      scores: { objectives_alignment: 0.9, methodology_fit: 0.9, claim_support: 0.9, numeric_consistency: 0.9, overall_coherence: 0.9 }, ...over }) as any;
    expect(pairPoints(pair({}))).toEqual({ earned: 3, total: 3 });
    expect(pairPoints(pair({ severity: 'Minor', failed_dimension: 'claim_support' }))).toEqual({ earned: 2.5, total: 3 });
    expect(pairPoints(pair({ scores: { overall_coherence: null } }))).toBeNull();
    expect(sectionScores([pair({})])).toEqual([{ name: 'a', score: 100, pairs: 1 }, { name: 'b', score: 100, pairs: 1 }]);
  });

  it('wraps the whole explanation in the Issue column instead of cutting it after 24 characters', () => {
    const report = structuredClone(result);
    const pair = report.manuscript_flow[2];
    pair.severity = 'Minor';
    pair.explanation = { ...(pair.explanation ?? {}), highlighted_inconsistencies: [{ what: 'A long explanation of the problem that used to be cut off after twenty four characters and must now appear in full on the page.' }] };
    const pdf = buildReportPdf(report, 'Test', []).output();
    expect(pdf).toContain('in full on the page.');
  });

  it('names the file after the document and gives it as base64 that starts a PDF', () => {
    expect(reportFileName('My Thesis: Final?')).toBe('Resync-report-My-Thesis-Final.pdf');
    const base64 = reportPdfBase64(result, 'A Sample Thesis', []);
    expect(base64).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(Buffer.from(base64, 'base64').toString('latin1').startsWith('%PDF-')).toBe(true);
  });

  it('draws the linking-sentence suggestions as ADD items', () => {
    const withSuggestion = { ...result, recommendations: [{ kind: 'add', section: 'Methodology', placement: 'end', issue: '', original_sentence: null, recommended_revision: 'This links the aim to the method.', pair_order: 1 }] };
    const pdf = buildReportPdf(withSuggestion, 'A Sample Thesis', []).output();
    expect(pdf).toContain('ADD');
    expect(pdf).toContain('and add:');
    expect(pdf).toContain('This links the aim to the method.');
  });
});

describe('saving and sharing the report', () => {
  const writeFile = jest.fn<(path: string, data: string, encoding: string) => Promise<void>>();
  const copyToMediaStore = jest.fn<(meta: object, collection: string, path: string) => Promise<void>>();
  const open = jest.fn<(options: Record<string, unknown>) => Promise<unknown>>();

  beforeEach(() => {
    jest.resetModules();
    writeFile.mockReset().mockResolvedValue(undefined);
    copyToMediaStore.mockReset().mockResolvedValue(undefined);
    open.mockReset().mockResolvedValue({});
    jest.doMock('react-native-blob-util', () => ({ __esModule: true, default: { fs: { dirs: { CacheDir: '/cache' }, writeFile }, MediaCollection: { copyToMediaStore } } }), { virtual: true });
    jest.doMock('react-native-share', () => ({ __esModule: true, default: { open } }), { virtual: true });
    jest.doMock('../src/data/report', () => ({ usablePair: () => true }));
  });

  it('writes the PDF to the cache, copies it to Downloads and shares it', async () => {
    const { saveReportPdf, shareReportPdf } = require('../src/services/reportPdfFile');
    const saved = await saveReportPdf(result, 'A Sample Thesis', []);
    expect(saved).toEqual({ fileName: 'Resync-report-A-Sample-Thesis.pdf', cachePath: '/cache/Resync-report-A-Sample-Thesis.pdf', inDownloads: true });
    expect(writeFile).toHaveBeenCalledWith('/cache/Resync-report-A-Sample-Thesis.pdf', expect.stringMatching(/^[A-Za-z0-9+/]+=*$/), 'base64');
    expect(copyToMediaStore).toHaveBeenCalledWith({ name: 'Resync-report-A-Sample-Thesis.pdf', parentFolder: '', mimeType: 'application/pdf' }, 'Download', '/cache/Resync-report-A-Sample-Thesis.pdf');
    await expect(shareReportPdf(saved)).resolves.toBe(true);
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ url: 'file:///cache/Resync-report-A-Sample-Thesis.pdf', type: 'application/pdf' }));
  });

  it('still shares the file when the Downloads copy is refused', async () => {
    copyToMediaStore.mockRejectedValue(new Error('denied'));
    const { saveReportPdf } = require('../src/services/reportPdfFile');
    expect((await saveReportPdf(result, 'A Sample Thesis', [])).inDownloads).toBe(false);
  });

  it('throws when the PDF cannot be written at all, and reports a closed share sheet as false', async () => {
    const { saveReportPdf, shareReportPdf } = require('../src/services/reportPdfFile');
    writeFile.mockRejectedValue(new Error('disk full'));
    await expect(saveReportPdf(result, 'A Sample Thesis', [])).rejects.toThrow('disk full');
    open.mockRejectedValue(new Error('User did not share'));
    await expect(shareReportPdf({ fileName: 'x.pdf', cachePath: '/cache/x.pdf', inDownloads: true })).resolves.toBe(false);
  });
});
