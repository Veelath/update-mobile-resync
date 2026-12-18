import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { describe, expect, it } from '@jest/globals';
import { AreaExplainer } from '../src/components/report/AreaExplainer';
import { OverallExplainer } from '../src/components/report/OverallExplainer';
import { areaCardLine, liveScoreCategories } from '../src/data/report';
import type { BackendScanResult, DimensionBreakdown, DimensionName } from '../src/data/scans';
import { scoringVersionNote } from '../src/data/traceability';
import high from './fixtures/scoring/high.unlocked.json';
import high1201 from './fixtures/scoring/2026-12-01/high.unlocked.json';
import paper11 from './fixtures/scoring/paper11_scored.json';

const high$ = high as unknown as BackendScanResult;
const high1201$ = high1201 as unknown as BackendScanResult;
const paper11$ = paper11 as unknown as BackendScanResult;

const AREAS: Record<DimensionName, { label: string; description: string; color: string }> = {
  context_alignment: { label: 'Context Alignment', description: 'How well the text stays aligned with the purpose and context the paper sets up.', color: '#F5A524' },
  operational_alignment: { label: 'Operational Alignment', description: 'How well how the work was done matches the rest of the paper.', color: '#10B981' },
  logical_support: { label: 'Logical Support', description: 'How well statements are backed up by the surrounding text.', color: '#F43F5E' },
  evidence_consistency: { label: 'Evidence Consistency', description: 'How well numbers and data agree across the paper.', color: '#6D4DF6' },
};

/** Every piece of text in a rendered tree, nested texts joined in order. */
const textOf = (node: any): string => {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return textOf(node.props?.children);
};
const render = (element: React.ReactElement) => {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(element);
  });
  return tree;
};
const texts = (tree: renderer.ReactTestRenderer) => tree.root.findAllByType('Text' as never).map((node) => textOf(node.props.children));
const has = (tree: renderer.ReactTestRenderer, text: string) => texts(tree).some((t) => t.includes(text));

const area = (scan: BackendScanResult, name: DimensionName, entry = (scan.dimension_breakdown as DimensionBreakdown)[name], onClose = () => {}) => (
  <AreaExplainer name={name} {...AREAS[name]} entry={entry} result={scan} onClose={onClose} />
);

describe('area pop-up on the high fixture (fixed cost)', () => {
  it('Evidence Consistency: 100 − 15 (Moderate) = 85%, and the lost point of the abstract and conclusion', () => {
    const tree = render(area(high$, 'evidence_consistency'));
    expect(has(tree, 'Evidence Consistency: 85%')).toBe(true);
    expect(has(tree, '100 − 15 (Moderate) = 85%')).toBe(true);
    expect(has(tree, 'Where points were lost (1)')).toBe(true);
    expect(has(tree, 'Abstract ↔ Conclusion')).toBe(true);
    expect(texts(tree)).toContain('−15 points');
  });

  it('Logical Support: 100 − 3 (Missing link) = 97%, with the missing-link sentence', () => {
    const tree = render(area(high$, 'logical_support'));
    expect(has(tree, '100 − 3 (Missing link) = 97%')).toBe(true);
    expect(has(tree, 'A missing link between two neighbouring parts costs −3 (at most 3 are charged).')).toBe(true);
  });

  it('Context Alignment: nothing lost, so the green line', () => {
    const tree = render(area(high$, 'context_alignment'));
    expect(texts(tree)).toContain('No problem was found in this area.');
    expect(has(tree, 'Where points were lost')).toBe(false);
  });

  it('opens the two lists collapsed and a press on the header opens one', () => {
    const tree = render(area(high$, 'evidence_consistency'));
    const countLines = () => texts(tree).filter((t) => t === 'Abstract ↔ Conclusion').length;
    const before = countLines();
    const header = tree.root.findAll((node) => typeof node.props.onPress === 'function' && node.props.accessibilityState?.expanded === false
      && textOf(node.props.children).includes('Objective and Cross-Section Pairs'))[0];
    expect(header).toBeDefined();
    act(() => header.props.onPress());
    expect(countLines()).toBeGreaterThan(before);
  });

  it('an older report without basis falls back to the formula of its two halves', () => {
    const entry = { score: 80, flow: { items: 4, passed: 3, credit: 3 }, cross: { items: 4, passed: 4, credit: 4 } };
    const tree = render(area(high$, 'evidence_consistency', entry));
    expect(has(tree, '100 − 20 points lost = 80%')).toBe(true);
    expect(has(tree, 'Older report: the two kinds of checks counted for half each.')).toBe(true);
  });
});

describe('area pop-up on a points-over-checks report', () => {
  // paper11_scored.json is saved with fixed-cost areas; the points-over-checks sentence is shown for the basis itself
  it('shows earned of total points = score', () => {
    const entry = { ...(paper11$.dimension_breakdown as DimensionBreakdown).operational_alignment, basis: 'points_over_checks' as const };
    const tree = render(area(paper11$, 'operational_alignment', entry));
    expect(has(tree, '100 − 30 points lost = 70%')).toBe(true);
    expect(has(tree, 'The area has 100 points, shared equally by its 13 checks (about 8 each).')).toBe(true);
  });
});

describe('area pop-up on the 2026-12-01 high fixture (points over checks)', () => {
  const NO_DECIMALS = /\d\.\d/;
  const versionNote = scoringVersionNote(high1201$).text;
  const noDecimals = (tree: renderer.ReactTestRenderer) => texts(tree).filter((t) => t !== versionNote).every((t) => !NO_DECIMALS.test(t));

  it('Evidence Consistency: 92%, 100 − 8 points lost, the Moderate abstract-conclusion pair at −8 points', () => {
    const tree = render(area(high1201$, 'evidence_consistency'));
    expect(has(tree, 'Evidence Consistency: 92%')).toBe(true);
    expect(has(tree, '100 − 8 points lost = 92%')).toBe(true);
    expect(has(tree, 'Where points were lost (1)')).toBe(true);
    expect(has(tree, 'Abstract ↔ Conclusion')).toBe(true);
    expect(texts(tree)).toContain('−8 points');
    expect(has(tree, 'The area has 100 points, shared equally by its 9 checks (about 11 each). A check loses nothing when the parts agree, half its share for a small difference, three quarters for a mismatch and all of it for a serious one. Two neighbouring parts the model rates below 50% in this area are weakly connected and lose most of their share.')).toBe(true);
    expect(noDecimals(tree)).toBe(true);
  });

  it('Context Alignment: the weak-link loss of the conclusion and recommendations, −3 points', () => {
    const tree = render(area(high1201$, 'context_alignment'));
    expect(has(tree, '100 − 3 points lost = 97%')).toBe(true);
    expect(has(tree, 'Where points were lost (1)')).toBe(true);
    expect(has(tree, 'Weak link: the model rated the two parts below 50% in this area, and nothing joins them')).toBe(true);
    expect(texts(tree)).toContain('−3 points');
    expect(noDecimals(tree)).toBe(true);
  });

  it('the two lists are titled Neighbor Pairs and Objective and Cross-Section Pairs', () => {
    const tree = render(area(high1201$, 'evidence_consistency'));
    expect(has(tree, 'Neighbor Pairs (4)')).toBe(true);
    expect(has(tree, 'Objective and Cross-Section Pairs (5)')).toBe(true);
  });
});

describe('overall pop-up on the 2026-12-01 high fixture', () => {
  it('shows the average rounded up, the cap row and the final score, with no decimals', () => {
    const tree = render(<OverallExplainer result={high1201$} breakdown={high1201$.dimension_breakdown as DimensionBreakdown} onClose={() => {}} onArea={() => {}} />);
    expect(has(tree, 'Overall score: 84')).toBe(true);
    expect(has(tree, 'Average of 4 areas, rounded up')).toBe(true);
    expect(has(tree, '(97 + 97 + 92 + 97) ÷ 4 → 96')).toBe(true);
    expect(has(tree, 'at most 84: Moderate finding in P7')).toBe(true);
    expect(texts(tree)).toContain('84');
    expect(texts(tree).filter((t) => t !== scoringVersionNote(high1201$).text).every((t) => !/\d\.\d/.test(t))).toBe(true);
  });
});

describe('overall pop-up on the high fixture', () => {
  const overall = (scan: BackendScanResult, breakdown = (scan.dimension_breakdown ?? {}) as DimensionBreakdown) => render(
    <OverallExplainer result={scan} breakdown={breakdown} onClose={() => {}} onArea={() => {}} />,
  );

  it('shows the score, the average, the rounding, the cap and the final score', () => {
    const tree = overall(high$);
    expect(has(tree, 'Overall score: 84')).toBe(true);
    expect(has(tree, 'Average of 4 areas')).toBe(true);
    expect(has(tree, '(100 + 100 + 85 + 97) ÷ 4 → 96')).toBe(true);
    expect(has(tree, 'Average of 4 areas, rounded up')).toBe(true);
    expect(has(tree, 'at most 84: Moderate finding in P7')).toBe(true);
    expect(has(tree, 'Final score')).toBe(true);
    expect(texts(tree)).toContain('84');
    expect(has(tree, 'Any Critical finding caps the score at 69 and any Moderate finding at 84, whatever the other checks earned.')).toBe(true);
  });

  it('shows the rules version note', () => {
    const tree = overall(high$);
    expect(scoringVersionNote(high$).text).toContain('Scored with the earlier method of 30 Nov 2026');
    expect(has(tree, scoringVersionNote(high$).text)).toBe(true);
  });

  it('shows No score when every area is N/A', () => {
    const none = Object.fromEntries(Object.keys(AREAS).map((name) => [name, { score: 'N/A', na_reason: 'Not applicable: no numerical data' }])) as DimensionBreakdown;
    const tree = overall({ ...high$, overall_coherence_score: 0, dimension_breakdown: none }, none);
    expect(texts(tree)).toContain('No score');
    expect(has(tree, 'There is no score to explain.')).toBe(true);
  });
});

describe('area card lines', () => {
  it('reads the website line for each area of the high fixture', () => {
    const lines = Object.fromEntries(liveScoreCategories({ dimension_breakdown: high$.dimension_breakdown } as BackendScanResult['score_breakdown'])
      .map((c) => [c.id, c.cardLine]));
    expect(lines).toEqual({
      context_alignment: '0 problems found',
      operational_alignment: '0 problems found',
      logical_support: '1 problem found',
      evidence_consistency: '1 problem found',
    });
  });

  it('counts the problems in an area as the website does: its deductions, or else its disagreements', () => {
    expect(areaCardLine({ items: 3, passed: 2, deductions: [{ order: 1, section_a: 'A', section_b: 'B', severity: 'Moderate', points: 15 }, { order: 2, section_a: 'B', section_b: 'C', severity: 'Minor', points: 5 }] })).toBe('2 problems found');
    expect(areaCardLine({ items: 3, passed: 2, failures: [{ reason: 'contradiction' }, { reason: 'estimate' }] })).toBe('1 problem found');
    expect(areaCardLine({ items: 3, passed: 1, failures: [{ reason: 'estimate' }] })).toBe('0 problems found');
    expect(areaCardLine({ passed: 1 })).toBeNull();
  });
});
