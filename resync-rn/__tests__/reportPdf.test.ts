import { describe, expect, it, jest, beforeEach } from '@jest/globals';

jest.mock('../src/data/report', () => ({
  // The real module pulls in screen code; the PDF only needs the pair filter, written here the way the report writes it.
  usablePair: (pair: { section_a: string; section_b: string }) => !!pair.section_a.trim() && !!pair.section_b.trim() && pair.section_a !== pair.section_b,
}));

import { buildReportPdf, pdfSafe, reportFileName, reportPdfBase64, RESYNC_SITE } from '../src/services/reportPdf';
import { pairPoints, sectionScores } from '../src/data/traceability';
import sample from './fixtures/sampleResult.json';
import high from './fixtures/scoring/high.unlocked.json';
import highLocked from './fixtures/scoring/high.locked.json';
import current from './fixtures/scoring/2026-12-01/high.unlocked.json';
import currentLocked from './fixtures/scoring/2026-12-01/high.locked.json';

const result: any = sample;
const pdfText = (locked = false) => buildReportPdf(result, 'A Sample Thesis', [{ ref: 'Smith (2020). A paper.', status: 'public' }], locked).output();
/** The PDF text with the escaping jsPDF adds to brackets and backslashes taken out, so a phrase can be searched for as written. */
const readable = (pdf: string) => pdf.replace(/\\([()\\])/g, '$1');
const copy = (value: object): any => structuredClone(value);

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

  it('older reports without a scoring basis still build, with the two-halves explanation', () => {
    const pdf = readable(pdfText());
    expect(pdf).toContain('checked on four categories');
    expect(pdf).not.toContain('Each area starts at 100');
  });

  it('explains a fixed-cost report with its real costs, caps and area formulas', () => {
    const pdf = readable(buildReportPdf(high as any, 'High', []).output());
    expect(pdf).toContain('Capped from 96%');
    expect(pdf).toContain('Each area starts at 100');
    expect(pdf).toContain('caps the overall score at 69');
    expect(pdf).toContain('100 - 15 (Moderate)');
    expect(pdf).toContain('Traceability appendix');
  });

  it('explains a current report the way the website does, with the credits and decimals', () => {
    const pdf = readable(buildReportPdf(current as any, 'High', []).output());
    expect(pdf).toContain('Every check earns up to 1 point: 1.0 = Perfect, 0.5 = Minor, 0.25 = Moderate, 0.0 = Critical');
    expect(pdf).toContain('Neighbor Pairs');
    expect(pdf).toContain('91.67%');
    expect(pdf).toContain('Capped from 96%');
    expect(pdf).toContain('Points lost: P');
    expect(pdf).toContain('-8.33 points');
    expect(pdf).not.toContain('Minor contradiction 0.5');
    expect(pdf).not.toContain('(0.5 of the point)');
    expect(pdf).not.toContain('Each area starts at 100');
    expect(pdf).not.toContain('Each of the four areas has 100 points');
  });

  it('builds the locked current report and says it is a preview', () => {
    const pdf = readable(buildReportPdf(currentLocked as any, 'High', [], true).output());
    expect(pdf).toContain('preview');
    expect(pdf).toContain('Every check earns up to 1 point');
  });

  it('puts the pages of a current report in the website order', () => {
    const pdf = readable(buildReportPdf(current as any, 'High', []).output());
    const labels = ['Score by category', 'How the score is made', 'Scores by section', 'Findings', 'Recommendations', 'Citations', 'Traceability appendix', 'Manuscript text'];
    let from = 0;
    for (const label of labels) {
      const at = pdf.indexOf(label, from);
      expect(at).toBeGreaterThanOrEqual(from);
      from = at;
    }
  });

  it('takes the two cap numbers from the report when it has them', () => {
    const report = copy(high);
    report.scoring.caps = [{ grade: 'Critical', ceiling: 60, band: 'Needs Revision' }, { grade: 'Moderate', ceiling: 80, band: 'Solid' }];
    const pdf = readable(buildReportPdf(report, 'High', []).output());
    expect(pdf).toContain('caps the overall score at 60');
    expect(pdf).toContain('Moderate finding at 80');
  });

  it('puts the pages of a fixed-cost report in the website order', () => {
    const pdf = readable(buildReportPdf(high as any, 'High', []).output());
    const labels = ['Score by category', 'How the score is made', 'Scores by section', 'Findings', 'Recommendations', 'Citations', 'Traceability appendix', 'Manuscript text'];
    let from = 0;
    for (const label of labels) {
      const at = pdf.indexOf(label, from);
      expect(at).toBeGreaterThanOrEqual(from);
      from = at;
    }
  });

  it('builds the locked fixed-cost report and says it is a preview', () => {
    const pdf = readable(buildReportPdf(highLocked as any, 'High', [], true).output());
    expect(pdf).toContain('preview');
    expect(pdf).toContain('Each area starts at 100');
  });

  it('prints a note as an instruction: NOTE, the quote, and What to do, never Change to', () => {
    const report = copy(high);
    report.recommendations = [{ kind: 'note', section: 'Methodology', issue: 'The sample is not described.', original_sentence: 'The sample was small.', recommended_revision: 'Say how the sample was chosen.', pair_order: 1 }];
    const pdf = readable(buildReportPdf(report, 'High', []).output());
    expect(pdf).toContain('NOTE');
    expect(pdf).toContain('In "Methodology":');
    expect(pdf).toContain('"The sample was small."');
    expect(pdf).toContain('What to do:');
    expect(pdf).toContain('Say how the sample was chosen.');
    expect(pdf).not.toContain('Change to:');
  });

  it('prints a long pair name and a long issue in full, not cut short', () => {
    const report = copy(result);
    report.manuscript_flow[1].section_a = 'A very long section title that goes on and on for a while before it finally ends ENDNAMEWORD';
    const pair = report.manuscript_flow[2];
    pair.severity = 'Minor';
    pair.explanation = { ...(pair.explanation ?? {}), highlighted_inconsistencies: [{ what: 'Another long explanation that keeps going past any short limit and ends ENDISSUEWORD.' }] };
    const pdf = readable(buildReportPdf(report, 'Test', []).output());
    expect(pdf).toContain('ENDNAMEWORD');
    expect(pdf).toContain('ENDISSUEWORD.');
  });

  it('skips a pair with no counted check instead of printing NaN', () => {
    const report = copy(high);
    report.manuscript_flow[0].score_trace = { checks: {}, points_lost: 0 };
    const pdf = readable(buildReportPdf(report, 'High', []).output());
    expect(pdf).not.toContain('NaN');
  });
});

describe('saving and sharing the report', () => {
  const writeFile = jest.fn<(path: string, data: string, encoding: string) => Promise<void>>();
  const actionViewIntent = jest.fn<(...args: unknown[]) => Promise<boolean>>();
  const copyToMediaStore = jest.fn<(meta: object, collection: string, path: string) => Promise<void>>();
  const open = jest.fn<(options: Record<string, unknown>) => Promise<unknown>>();

  beforeEach(() => {
    jest.resetModules();
    writeFile.mockReset().mockResolvedValue(undefined);
    copyToMediaStore.mockReset().mockResolvedValue(undefined);
    open.mockReset().mockResolvedValue({});
    actionViewIntent.mockReset().mockResolvedValue(true);
    jest.doMock('react-native-blob-util', () => ({ __esModule: true, default: { fs: { dirs: { CacheDir: '/cache' }, writeFile }, MediaCollection: { copyToMediaStore }, android: { actionViewIntent } } }), { virtual: true });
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

  it('previews the written PDF in the phone viewer before any Downloads copy, like the website', async () => {
    const { writeReportPdf, previewReportPdf } = require('../src/services/reportPdfFile');
    const written = await writeReportPdf(result, 'A Sample Thesis', []);
    expect(copyToMediaStore).not.toHaveBeenCalled();
    await expect(previewReportPdf(written.cachePath)).resolves.toBe(true);
    expect(actionViewIntent).toHaveBeenCalledWith('/cache/Resync-report-A-Sample-Thesis.pdf', 'application/pdf');
    actionViewIntent.mockRejectedValue(new Error('No Activity found'));
    await expect(previewReportPdf(written.cachePath)).resolves.toBe(false);
  });
});
