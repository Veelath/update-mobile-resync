import {describe, expect, it} from '@jest/globals';
import { coverageReport, kindOf, STATUS_LABEL, titleCase } from '../src/data/coverage';
import type { BackendScanResult, LedgerRow } from '../src/data/scans';

// A small report: two compared parts, a continuation carried over a page, the reference list, and two ledger rows
// (one validated pairing with a problem, one unreviewed cross-check).
const result = {
  manuscript_sections: [
    { name: 'Introduction', text: 'Short introduction.' },
    { name: 'Methods', text: 'Short methods.' },
  ],
  manuscript_flow: [
    { order: 1, section_a: 'Introduction', section_b: 'Methods', roles: { section_a: 'introduction', section_b: 'methodology' } },
  ],
  pairing: {
    excluded_sections: [
      { name: 'References', reason: 'Reference list: read by the citation check' },
      { name: 'Methods (cont’d)', reason: 'Joined to "Methods": same part on the next page' },
    ],
  },
} as unknown as BackendScanResult;

const ledger: LedgerRow[] = [
  { order: 1, section_a: 'Introduction', section_b: 'Methods', categories: [], charged: 'Logical', basis: { kind: 'literature' },
    result: 'problem', severity: 'Moderate', points: 5, reviewed: true } as LedgerRow,
  { order: 2, section_a: 'Introduction', section_b: 'Results', categories: [], charged: null, basis: { kind: 'design-decision' },
    result: 'held', severity: null, points: 0, cross_check: true, reviewed: false } as LedgerRow,
];

describe('coverageReport', () => {
  it('lists every section in manuscript order, with the reference list last', () => {
    const report = coverageReport(result, ledger);
    expect(report.sections.map(s => [s.name, s.status])).toEqual([
      ['Introduction', 'scanned'],
      ['Methods', 'scanned'],
      ['References', 'citations'],
    ]);
  });

  it('counts each section from its own ledger rows and folds a continuation into its part', () => {
    const report = coverageReport(result, ledger);
    expect(report.sections[0].note).toBe('1 validated, 0 design-rule, 1 cross-checks · 1 problem');
    expect(report.sections[1].note).toBe('1 validated, 0 design-rule, 0 cross-checks · 1 problem · includes “Methods (cont’d)”');
  });

  it('counts the pairings and the comparisons that could not be checked', () => {
    const report = coverageReport(result, ledger);
    expect(report.validated).toBe(1);
    expect(report.rules).toBe(0);
    expect(report.crossDone).toBe(0);
    expect(report.crossNotDone).toBe(1);
    expect(report.conflicts).toBe(0);
    expect(report.notChecked).toBe(1);
  });

  it('treats an unmarked held row as a cross-check in an old report', () => {
    const old = { order: 3, section_a: 'A', section_b: 'B', categories: [], charged: null, basis: { kind: 'design-decision' },
      result: 'held', severity: null, points: 0 } as LedgerRow;
    expect(kindOf(old)).toBe('cross');
    expect(kindOf({ ...old, cross_check: false, result: 'aligned' } as LedgerRow)).toBe('rule');
  });

  it('uses the website labels and title case', () => {
    expect(STATUS_LABEL.citations).toBe('Checked in Citations');
    expect(titleCase('methods of the study')).toBe('Methods of the Study');
    expect(titleCase('Mixed Case Name')).toBe('Mixed Case Name');
  });
});
