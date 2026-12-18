import { expect, test } from '@jest/globals';
// Audit Section 7: the numbers the screen and the PDF show must be the backend's numbers, never a second calculation.
// The fixture is the backend's own output (services/v7_scan.manuscript_score) for paper 11, without manuscript text.
import type { BackendScanResult, DimensionBreakdown, DimensionName } from '../src/data/scans';
import { areaFormula, hasNoScore, overallSteps, pairPoints, scoringVersionNote, sectionScores } from '../src/data/traceability';
import paper11 from './fixtures/scoring/paper11_scored.json';

const scan = paper11 as unknown as BackendScanResult;
const breakdown = scan.dimension_breakdown! as DimensionBreakdown;

test('the score steps shown on screen and in the PDF reproduce the backend uncapped score and cap', () => {
  const steps = overallSteps(scan, breakdown);
  // whole numbers only (scoring-2026-12-01.3): the average and its rounding up are one step (website a409bf5)
  expect(steps[0]).toBe(`Average of the 4 applicable categories, rounded up: (100 + 70 + 100 + 97) ÷ 4 → ${scan.scoring!.score_cap!.uncapped}`);
  expect(steps[1]).toBe('Overall Score: 69% (Capped from 92% due to Critical finding in P2)');
  expect(scan.overall_coherence_score).toBe(69);
});

test('every pair the backend traced adds up to its area scores', () => {
  for (const [name, entry] of Object.entries(breakdown)) {
    if (entry.score === 'N/A') continue;
    const points = scan.manuscript_flow!.reduce((sum, p) => sum + (p.score_trace?.checks?.[name as DimensionName]?.category_points ?? 0), 0);
    expect(Math.abs(points - (entry.score as number))).toBeLessThan(0.01);
  }
});

// Audit finding 2, fixed: the PDF's "Scores by section" and "Section pairs" tables used to recompute each pair's points with older
// rules (P1 showed 1.81 of 4 where the score counts 2 of 4). They now read the backend's stored trace.
test('the PDF pair points match the backend trace', () => {
  for (const p of scan.manuscript_flow!) {
    const checks = Object.values(p.score_trace!.checks).filter(check => check?.counted);
    const backend = { earned: checks.reduce((sum, check) => sum + (check!.credit ?? 0), 0), total: checks.length };
    expect(pairPoints(p)).toEqual(backend);
  }
});

test('P1 in the PDF earns what the score counts: 4 of 4 (a missing link is a writing tip)', () => {
  expect(pairPoints(scan.manuscript_flow!.find(p => p.order === 1)!)).toEqual({ earned: 4, total: 4 });
  expect(pairPoints(scan.manuscript_flow!.find(p => p.order === 2)!)).toEqual({ earned: 3, total: 4 });   // the Critical check earns 0
  expect(pairPoints(scan.manuscript_flow!.find(p => p.order === 5)!)).toEqual({ earned: 3, total: 3 });   // Evidence does not apply
  const abstract = sectionScores(scan.manuscript_flow!).find(row => row.name === 'abstract')!;
  expect(abstract.pairs).toBe(4);
});

test('a report says which scoring rules made it, and flags older ones', () => {
  // This fixture is the older scoring-2026-11-30.4 report: it is still read, and it is flagged as outdated now.
  expect(scan.scoring!.scoring_version).toBe('scoring-2026-11-30.4');
  expect(scoringVersionNote(scan)).toEqual({ text: 'Scored with the earlier method of 30 Nov 2026, which also scored four areas separately. Its overall score was not worked out from the pairings the way it now is. Scan again for the current method.', outdated: true });
  expect(scoringVersionNote({ scoring: { ...scan.scoring!, scoring_version: 'scoring-2026-11-30.3' } }).outdated).toBe(true);   // before the missing-part check
  expect(scoringVersionNote({ scoring: { ...scan.scoring!, scoring_version: 'scoring-2026-11-28' } }).outdated).toBe(true);
  expect(scoringVersionNote({ scoring: undefined }).outdated).toBe(true);
});

test('an analysis with nothing to score shows "No score", not 0', () => {
  expect(hasNoScore(scan, breakdown)).toBe(false);
  const empty = Object.fromEntries(Object.keys(breakdown).map(name => [name, { score: 'N/A', penalty: 0 }])) as DimensionBreakdown;
  expect(hasNoScore({ scoring: undefined }, empty)).toBe(true);
  // The current server scoring marks every area 'N/A' and gives one Overall Score
  expect(hasNoScore({ scoring: { ...scan.scoring!, ledger: [] } }, empty)).toBe(false);
  expect(hasNoScore({ scoring: { ...scan.scoring!, no_score: true } }, breakdown)).toBe(true);
});

test('the area formula shown on screen and in the PDF is 100 minus the cost of each problem, with the real numbers', () => {
  // scoring-2026-11-30: each area starts at 100 and every problem costs a fixed amount
  expect(areaFormula(breakdown.operational_alignment!)).toBe('100 − 30 (Critical) = 70%');
  expect(areaFormula(breakdown.evidence_consistency!)).toBe('100 − 0 = 100%');
  // a report scored with points over checks still shows that formula
  expect(areaFormula({ ...breakdown.operational_alignment!, basis: 'points_over_checks', score: 92.31 })).toBe('100 − 8 points lost = 92%');   // whole numbers (2026-12-01)
  for (const entry of Object.values(breakdown)) {   // the formula's result is the score the backend stored
    if (typeof entry.score === 'number') expect(areaFormula(entry)!.endsWith(`= ${Number(entry.score.toFixed(2))}%`)).toBe(true);
  }
});

test('a report scored before Option A still shows the formula it was scored with', () => {
  const older = { ...breakdown.operational_alignment!, basis: 'balanced' as const, score: 84.52 };
  expect(areaFormula(older)).toBe('100 − 15 points lost = 85%');
});
