import { expect, test } from '@jest/globals';
import type { BackendScanResult, DimensionBreakdown, DimensionEntry, ManuscriptFlowPair } from '../src/data/scans';
import { areaFormula, capOf, checkRows, hasNoScore, overallSteps, pairVerdict, passageWhere, roleGroups, scoringVersionNote } from '../src/data/traceability';
import { reviewNotice } from '../src/data/report';
import high from './fixtures/scoring/high.unlocked.json';

const high0 = high as unknown as BackendScanResult;

const scores = { overall_coherence: 0.6, objectives_alignment: 0.6, methodology_fit: 0.6, numeric_consistency: 0.6, claim_support: 0.6 };
const pair = (order: number, extra: Partial<ManuscriptFlowPair> = {}): ManuscriptFlowPair => ({
  order, section_a: 'abstract', section_b: 'methodology', pair_weight: 1, scores, skipped_reason: null,
  culprit_sentences: { section_a: [], section_b: [] }, explanation: null, severity: 'None', ...extra,
});
const entry = (score: number | 'N/A', extra: Partial<DimensionEntry> = {}): DimensionEntry => ({ score, penalty: 0, ...extra });

test('the overall score is told step by step, ending with the cap', () => {
  const breakdown = { context_alignment: entry(100), operational_alignment: entry(92.86), evidence_consistency: entry(100), logical_support: entry(100) } as DimensionBreakdown;
  const cap = { score: 69, uncapped: 99, applied: true, grade: 'Critical' as const, ceiling: 69, band: 'Needs Revision', pairs: ['P2'], note: 'Overall Score: 69% (Capped from 99% due to Critical finding in P2)' };
  const steps = overallSteps({ overall_coherence_score: 69, scoring: { scoring_version: 'x', score_cap: cap } }, breakdown);
  expect(steps).toEqual(['Average of the 4 applicable categories: (100 + 92.86 + 100 + 100) ÷ 4 = 98.215', 'Rounded up: 99',
    'Overall Score: 69% (Capped from 99% due to Critical finding in P2)']);
});

test('a category that does not apply is named with its reason and left out of the average', () => {
  const breakdown = { context_alignment: entry(100), operational_alignment: entry(90), evidence_consistency: entry('N/A', { na_reason: 'Not applicable: no numerical data' }), logical_support: entry(80) } as DimensionBreakdown;
  const steps = overallSteps({ overall_coherence_score: 90 }, breakdown);
  expect(steps[0]).toBe('Average of the 3 applicable categories: (100 + 90 + 80) ÷ 3 = 90');
  expect(steps[1]).toBe('Left out (not applicable): Evidence Consistency (no numerical data)');
});

test('each category row says what the check earned, and a grouped pair says which pair counted for it', () => {
  const p = pair(3, { score_trace: { points_lost: 0, checks: {
    operational_alignment: { status: 'evaluated', rule: 'pass_reviewed', credit: 1, counted: false, group: 'Methodology vs Results', represented_by: 'P7' },
    context_alignment: { status: 'evaluated', rule: 'contradiction', credit: 0, counted: true },
  } } });
  const rows = checkRows(p);
  expect(rows.find(row => row.name === 'context_alignment')!.rule).toBe('Inconsistency quoted by the AI');
  const grouped = rows.find(row => row.name === 'operational_alignment')!;
  expect(grouped.counted).toBe(false);
  expect(grouped.note).toMatch(/counted through P7, the lowest in its group/);
  expect(rows.find(row => row.name === 'logical_support')!.rule).toBe('Not traced (older report)');
});

test('verdicts, passage locations and role groups are put into words', () => {
  expect(pairVerdict(pair(1, { severity: 'Critical' }))).toEqual({ label: 'Critical', tone: 'red' });
  expect(pairVerdict(pair(1, { severity: null }))).toEqual({ label: 'Not AI-reviewed', tone: 'grey' });
  expect(passageWhere({ section: 'methodology', part: 'start', paragraph_start: 1, paragraph_end: 5 })).toBe('start of methodology, paragraphs 1–5');
  expect(passageWhere({ section: 'results', part: 'end', paragraph_start: 3, paragraph_end: 3 })).toBe('end of results, paragraph 3');
  const flow = [
    pair(2, { pair_id: 'P2', score_trace: { points_lost: 0, checks: { operational_alignment: { status: 'evaluated', rule: 'contradiction', credit: 0.25, counted: true, group: 'Methodology vs Results', group_size: 2 } } } }),
    pair(5, { pair_id: 'P5', score_trace: { points_lost: 0, checks: { operational_alignment: { status: 'evaluated', rule: 'pass_reviewed', credit: 1, counted: false, group: 'Methodology vs Results', represented_by: 'P2' } } } }),
  ];
  expect(roleGroups(flow, 'operational_alignment')).toEqual([{ group: 'Methodology vs Results', pairs: ['P2', 'P5'], counted: 'P2', credit: 0.25 }]);
});

test('the overall steps of the high fixture end with its cap note', () => {
  const steps = overallSteps(high0, high0.dimension_breakdown!);
  expect(steps[steps.length - 1]).toBe('Overall Score: 84% (Capped from 96% due to Moderate finding in P7)');
  expect(capOf(high0)?.uncapped).toBe(96);
  expect(capOf({ scoring: undefined })).toBeNull();
});

test('the area formula of the capped area is 100 minus its deductions, with the real numbers', () => {
  expect(areaFormula(high0.dimension_breakdown!.evidence_consistency!)).toBe('100 − 15 (Moderate) = 85%');
  expect(areaFormula(high0.dimension_breakdown!.context_alignment!)).toBe('100 − 0 = 100%');
});

test('the Moderate pair of the high fixture reads as Moderate', () => {
  const moderate = high0.manuscript_flow!.find(p => p.order === 7)!;
  expect(pairVerdict(moderate)).toEqual({ label: 'Moderate', tone: 'orange' });
});

test('the scoring version note says whether the report is outdated', () => {
  const current = scoringVersionNote(high0);
  expect(current.outdated).toBe(false);
  expect(current.text).toContain('scoring-2026-11-30.4');
  expect(scoringVersionNote({ scoring: { ...high0.scoring!, scoring_version: 'scoring-2026-11-30.3' } }).outdated).toBe(true);
  expect(scoringVersionNote({ scoring: { ...high0.scoring!, scoring_version: 'scoring-2026-11-28' } }).outdated).toBe(true);
  const missing = scoringVersionNote({ scoring: undefined });
  expect(missing.outdated).toBe(true);
  expect(missing.text).toMatch(/^Scored with older Resync rules/);
});

test('the high fixture has a score, so it is not "No score"', () => {
  expect(hasNoScore(high0, high0.dimension_breakdown!)).toBe(false);
});

test('the review notice never names an AI limit', () => {
  const statuses: BackendScanResult[] = [
    { ai_synthesis: { review_status: { status: 'daily_limit', unreviewed: 2 } } },
    { ai_synthesis: { review_status: { status: 'partial', reason: 'rate_limited', unreviewed: 1 } } },
    { ai_synthesis: { review_status: { status: 'partial', analysis: 'incomplete', unreviewed: 3 } } },
    { ai_synthesis: { review_status: { status: 'partial', unreviewed: 1 } } },
  ] as BackendScanResult[];
  for (const result of statuses) {
    const notice = reviewNotice(result).provisional ?? '';
    expect(notice).not.toMatch(/limit/i);
  }
  expect(reviewNotice(statuses[0]).provisional).toBe('Some AI reviews could not finish. This score is provisional; try scanning again later.');
  expect(reviewNotice(high0).provisional ?? '').not.toMatch(/limit/i);
});
