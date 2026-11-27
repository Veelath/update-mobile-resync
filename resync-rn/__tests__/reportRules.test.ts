import { describe, expect, it } from '@jest/globals';
import { isEmptyReport } from '../src/data/report';
import type { BackendScanResult } from '../src/data/scans';

const locked = (overrides: Partial<NonNullable<BackendScanResult['access']>> = {}, extra: Partial<BackendScanResult> = {}): BackendScanResult => ({
  analysis_run_id: 'run',
  overall_coherence_score: 80,
  sections_analyzed: [],
  access: { unlocked: false, locked_counts: { sections: 0, citations: 0, recommendations: 0 }, ...overrides },
  ...extra,
});

describe('isEmptyReport', () => {
  it('is true for a locked report with nothing shown and nothing held back', () => {
    expect(isEmptyReport(locked(), 0)).toBe(true);
  });

  it('is false when any recommendation is shown', () => {
    expect(isEmptyReport(locked(), 1)).toBe(false);
  });

  it('is false when recommendations are held back in the locked count', () => {
    expect(isEmptyReport(locked({ locked_counts: { sections: 0, citations: 0, recommendations: 3 } }), 0)).toBe(false);
  });

  it('is false when the report is unlocked', () => {
    expect(isEmptyReport(locked({ unlocked: true }), 0)).toBe(false);
  });

  it('is false while the review is unfinished', () => {
    const unfinished = locked({}, { ai_synthesis: { review_status: { status: 'partial', unreviewed: 1 } } });
    expect(isEmptyReport(unfinished, 0)).toBe(false);
  });

  it('is false with no result', () => {
    expect(isEmptyReport(undefined, 0)).toBe(false);
  });
});
