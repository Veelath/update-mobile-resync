import { describe, expect, it } from '@jest/globals';
import type { BackendScanResult, DimensionEntry, ManuscriptFlowPair } from '../src/data/scans';
import {
  checkedPairs,
  checksByKind,
  costRule,
  groupSummary,
  heroLine,
  lostPoints,
  nameCase,
  problemSummary,
  scoreBasis,
  tracedObjectives,
} from '../src/data/reportView';

const pair = (order: number, a: string, b: string, extra: Partial<ManuscriptFlowPair> = {}): ManuscriptFlowPair => ({
  order, section_a: a, section_b: b, severity: 'None', scores: { overall_coherence: 0.8 }, pair_type: 'neighbour', ...extra,
});

const check = (kind: 'flow' | 'cross', lost = 0, extra = {}) => ({
  context_alignment: { status: 'evaluated' as const, rule: lost ? 'contradiction' : 'pass_reviewed', credit: lost ? 0 : 1, kind, counted: true, category_points_lost: lost, ...extra },
});

const entry = (deductions: DimensionEntry['deductions'], extra: Partial<DimensionEntry> = {}): DimensionEntry => ({
  basis: 'fixed_cost',
  score: 100 - (deductions ?? []).reduce((s, d) => s + d.points, 0),
  penalty: (deductions ?? []).reduce((s, d) => s + d.points, 0),
  deductions,
  ...extra,
});

const d = (severity: 'Critical' | 'Moderate' | 'Minor' | 'Missing link', points: number, order = 1) => ({ order, section_a: 'methods', section_b: 'results', severity, points });

describe('nameCase', () => {
  it('capitalises section names but keeps small words lower case', () => {
    expect(nameCase('rationale of the study')).toBe('Rationale of the Study');
    expect(nameCase('SCOPE AND LIMITATIONS')).toBe('Scope and Limitations');
    expect(nameCase('analysis-design phase')).toBe('Analysis-Design Phase');
    expect(nameCase('planning/conception-initiation phase')).toBe('Planning/Conception-Initiation Phase');
  });
});

describe('heroLine', () => {
  it('names the band and the cap when one was applied', () => {
    const result = { score_breakdown: { band: 'NEEDS REVISION' }, scoring: { score_cap: { applied: true, grade: 'Critical', uncapped: 82.4, score: 69 } } } as unknown as BackendScanResult;
    expect(heroLine(result)).toBe('Needs Revision. Capped from 82% because of a Critical finding.');
  });

  it('is the band alone without a cap', () => {
    expect(heroLine({ score_breakdown: { band: 'STRONG' } } as BackendScanResult)).toBe('Strong.');
  });
});

describe('problemSummary', () => {
  it('counts the problems and what each kind cost', () => {
    expect(problemSummary(entry([d('Critical', 30), d('Minor', 5), d('Minor', 5), d('Minor', 5)]))).toEqual({
      lead: '4 problems',
      rest: 'cost 45 points: 1 critical mismatch (−30) and 3 small mismatches (−5 each).',
    });
  });

  it('uses the singular for one problem and names missing links', () => {
    expect(problemSummary(entry([d('Minor', 5)]))).toEqual({ lead: '1 problem', rest: 'costs 5 points: 1 small mismatch (−5).' });
    expect(problemSummary(entry([d('Minor', 5), d('Missing link', 3), d('Missing link', 3)]))?.rest).toBe('cost 11 points: 1 small mismatch (−5) and 2 missing links (−3 each).');
  });

  it('says when nothing was lost, and is null for older reports', () => {
    expect(problemSummary(entry([]))).toEqual({ lead: 'No problems', rest: 'were found, so no points were lost.' });
    expect(problemSummary({ score: 90, basis: 'points_over_checks' })).toBeNull();
  });
});

describe('costRule and scoreBasis', () => {
  it('adds the missing-link cost for Logical Support only', () => {
    expect(costRule('context_alignment')).not.toMatch(/missing link/);
    expect(costRule('logical_support')).toMatch(/A missing link between two neighbouring parts costs -3 \(at most 3 are charged\)\./);
  });

  it('lists the checks of each kind and the pairs too short to judge', () => {
    const flow = [pair(1, 'a', 'b', { score_trace: { checks: { context_alignment: { status: 'insufficient_evidence', rule: 'not_rated', credit: null, counted: false } }, points_lost: 0 } })];
    expect(scoreBasis(entry([], { flow: { items: 21, passed: 20 }, cross: { items: 6, passed: 6, pairs: 12 } }), 'context_alignment', flow)).toEqual([
      { count: 21, text: 'pairs checked part by part (each part with the one right after it)' },
      { count: 6, text: 'checks of parts that must match (12 pairs; pairs of the same two kinds of part count once)' },
      { text: '1 pair was not counted here: too little to judge.' },
    ]);
    expect(scoreBasis(entry([]), 'evidence_consistency')).toEqual([{ text: 'Pairs without numbers are skipped.' }]);
  });
});

describe('lostPoints and checksByKind', () => {
  const result = {
    dimension_breakdown: { context_alignment: entry([d('Critical', 30, 2), d('Minor', 5, 1)]) },
    inconsistencies: [{ pair_order: 2, section_a: 'methods', section_b: 'results', explanation_what: 'Model version mismatch' }],
    manuscript_flow: [
      pair(1, 'methods', 'results', { score_trace: { checks: check('flow', 5), points_lost: 5 } }),
      pair(2, 'related literature', 'network design', { pair_type: 'cross_section', score_trace: { checks: check('cross', 30, { group_size: 3 }), points_lost: 30 } }),
      pair(3, 'results', 'conclusion', { score_trace: { checks: check('flow'), points_lost: 0 } }),
    ],
  } as unknown as BackendScanResult;

  it('names each problem by its rule, or by the finding when it is serious', () => {
    expect(lostPoints(result, 'context_alignment')).toEqual([
      { pair: 'Methods → Results', why: 'Critical: Model version mismatch', also: 'Also stands for 2 similar pairs', points: 30 },
      { pair: 'Methods → Results', why: 'Inconsistency quoted by the AI', also: undefined, points: 5 },
    ]);
  });

  it('splits the counted checks into part-by-part and must-match, with what each lost', () => {
    expect(checksByKind(result, 'context_alignment')).toEqual({
      flow: [{ pair: 'Methods → Results', lost: 5 }, { pair: 'Results → Conclusion', lost: 0 }],
      cross: [{ pair: 'Related Literature → Network Design', lost: 30 }],
    });
  });
});

describe('checkedPairs and tracedObjectives', () => {
  it('groups pairs in order, against the objective and the rest, with each result', () => {
    const result = {
      manuscript_flow: [
        pair(1, 'introduction', 'rationale'),
        pair(2, 'rationale', 'objectives', { severity: 'Minor' }),
        pair(3, 'objectives', 'results', { pair_type: 'cross_section', roles: { section_a: 'objectives', section_b: 'results' } }),
        pair(4, 'abstract', 'conclusion', { pair_type: 'cross_section', roles: { section_a: 'abstract', section_b: 'conclusion' }, severity: 'Critical' }),
      ],
    } as BackendScanResult;
    const groups = checkedPairs(result);
    expect(groups.inOrder.pairs.map((p) => p.status.label)).toEqual(['Fine', 'Small problem']);
    expect(groupSummary(groups.inOrder)).toBe('2 pairs checked · 1 with a problem');
    expect(groups.objective.pairs).toEqual([{ a: 'Objectives', b: 'Results', status: { label: 'Fine', tone: 'ok' } }]);
    expect(groupSummary(groups.objective)).toBe('1 pair checked · no problems found');
    expect(groups.other.pairs[0].status).toEqual({ label: 'Serious problem', tone: 'serious' });
  });

  it('says where each aim is answered', () => {
    const aim = (text: string, results: boolean, conclusion: boolean) => ({ kind: 'specific', number: null, text, section: 'objectives', terms: [], found: { methods: true, results, conclusion }, answered: results || conclusion });
    const trace = (results: string[]) => ({ pairing: { objective_trace: { aims: [aim('Build the app', true, true), aim('Test it', false, false)], sections: { methods: [], results, conclusion: [] } } } }) as unknown as BackendScanResult;
    expect(tracedObjectives(trace(['results']))).toEqual({
      rows: [
        { text: 'Build the app', where: 'Results · Conclusion', answered: true },
        { text: 'Test it', where: 'Not found', answered: false },
      ],
      summary: '1 not answered in the Results or the Conclusion',
      warn: true,
    });
  });

  it('does not call aims unanswered in a paper with no Results or Conclusion yet', () => {
    const aim = { kind: 'general', number: null, text: 'Develop SciTura', section: 'objectives', terms: [], found: { methods: true, results: false, conclusion: false }, answered: false };
    const result = { pairing: { objective_trace: { aims: [aim], sections: { methods: ['methodology'], results: [], conclusion: [] } } } } as unknown as BackendScanResult;
    expect(tracedObjectives(result)).toEqual({
      rows: [{ text: 'Develop SciTura', where: 'Not checked', answered: null }],
      summary: 'Your paper has no Results or Conclusion yet to answer them',
      warn: false,
    });
  });
});
