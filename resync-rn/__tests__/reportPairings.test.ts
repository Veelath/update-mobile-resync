import {describe, expect, it} from '@jest/globals';
import { pairingSummary } from '../src/data/reportPairings';
import type { BackendScanResult } from '../src/data/scans';

// The "Pairings" picture counts only the scan's own pairs: a checked pair has an overall score, a problem is a pair with a severity.
const result = {
  overall_coherence_score: 94,
  manuscript_sections: [{ name: 'Introduction', text: '' }, { name: 'Methodology', text: '' }, { name: 'Results', text: '' }],
  manuscript_flow: [
    { order: 0, section_a: 'Introduction', section_b: 'Methodology', severity: 'Moderate', scores: { overall_coherence: 70 } },
    { order: 1, section_a: 'Introduction', section_b: 'Results', severity: 'None', scores: { overall_coherence: 95 } },
    { order: 2, section_a: 'Methodology', section_b: 'Results', severity: null, scores: { overall_coherence: null } },
  ],
} as unknown as BackendScanResult;

describe('pairingSummary', () => {
  it('counts checked pairs, problems, aligned pairs and unchecked pairs from the flow', () => {
    const summary = pairingSummary(result);
    expect(summary.checked).toBe(2);
    expect(summary.problems.map((p) => [p.a, p.b])).toEqual([['Introduction', 'Methodology']]);
    expect(summary.aligned.map((p) => [p.a, p.b])).toEqual([['Introduction', 'Results']]);
    expect(summary.unchecked).toBe(1);
  });

  it('warns when the paper has sections but no abstract', () => {
    expect(pairingSummary(result).noAbstract).toBe(true);
    const withAbstract = { ...result, manuscript_sections: [{ name: 'Abstract', text: '' }] } as unknown as BackendScanResult;
    expect(pairingSummary(withAbstract).noAbstract).toBe(false);
  });
});
