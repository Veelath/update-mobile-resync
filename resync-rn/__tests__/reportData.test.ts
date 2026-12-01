import { describe, it, expect } from '@jest/globals';
import { categoryPercent, liveScoreCategories, MANUSCRIPT_BLOCKS, overallScore, RECOMMENDATIONS, SCORE_CATEGORIES,
  liveFlowSummary, usablePair, hasRevision, reportCounts, reviewNotice, unlockPricing, reviewUnfinished, visibleRecommendations, citationPresentation, formatCategoryPercent, formatBand, groupRecommendations,
} from '../src/data/report';

it('points every recommendation at exactly one manuscript passage', () => {
  for (const rec of RECOMMENDATIONS) {
    const matches = MANUSCRIPT_BLOCKS.filter((b) => b.kind === 'text' && b.text.includes(rec.highlight));
    expect(matches).toHaveLength(1);
  }
});

it('keeps each manuscript paragraph to a single finding', () => {
  for (const block of MANUSCRIPT_BLOCKS) {
    expect(RECOMMENDATIONS.filter((r) => block.text.includes(r.highlight)).length).toBeLessThanOrEqual(1);
  }
});

it('averages only the categories that apply, rounded up', () => {
  expect(overallScore(SCORE_CATEGORIES)).toBe(62);
});

describe('liveScoreCategories', () => {
  const check = (score: number, items: number, passed: number) => ({ score, items, passed, flow: { items: 8, passed: 2 }, cross: { items: 8, passed: 8 } });

  it('uses the backend score and counts, in the report order, and averages to the overall score', () => {
    const categories = liveScoreCategories({
      dimensions: { claim_support: 0.3682 },
      dimension_breakdown: {
        logical_support: check(77.79, 16, 10),
        evidence_consistency: { score: 100, items: 1, passed: 1 },
        context_alignment: check(82.06, 16, 11),
        operational_alignment: check(70.85, 16, 9),
      },
    });
    expect(categories.map((c) => c.name)).toEqual(['Context Alignment', 'Operational Alignment', 'Logical Support', 'Evidence Consistency']);
    expect(categories.map(categoryPercent)).toEqual([82.06, 70.85, 77.79, 100]);
    expect(categories[0]).toMatchObject({ correct: 11, total: 16, flow: { passed: 2 }, cross: { passed: 8 } });
    expect(overallScore(categories)).toBe(83);
  });

  it('shows a numeric detailed score even without item counts', () => {
    expect(categoryPercent(liveScoreCategories({ dimension_breakdown: { context_alignment: { score: 91.8 } } })[0])).toBe(91.8);
  });

  it('marks a check with nothing to compare as not applicable', () => {
    const [category] = liveScoreCategories({ dimension_breakdown: { evidence_consistency: { score: null, items: 0, passed: 0 } } });
    expect(categoryPercent(category)).toBeNull();
    expect(category.naCaption).toBeTruthy();
  });

  it('scales the 0 to 1 averages of older scans to percentages', () => {
    const categories = liveScoreCategories({ dimensions: { claim_support: 0.3682, numeric_consistency: null } });
    expect(categories).toHaveLength(4);
    expect(categoryPercent(categories[2])).toBe(37);
    expect(categoryPercent(categories[3])).toBeNull();
    expect(categories[2].total).toBeUndefined();
  });
});

describe('liveFlowSummary', () => {
  it('counts flagged or recommended pairs as issues and the rest as all clear, like the website', () => {
    const result = {
      recommendations: [{ pair_order: 1, recommended_revision: 'Fix' }, { pair_order: 3, recommended_revision: 'Fix' }],
      manuscript_flow: [
        { order: 1, section_a: 'introduction', section_b: 'presentation', severity: 'Critical', scores: { overall_coherence: 0.8 } },
        { order: 2, section_a: 'objectives of the study', section_b: 'methodology', severity: 'None', scores: { overall_coherence: 0.2 } },
        { order: 3, section_a: 'method', section_b: 'presentation', severity: 'None', scores: { overall_coherence: 0.3 } },
        { order: 4, section_a: 'design', section_b: 'findings', severity: null, scores: { overall_coherence: 0.4 } },
        { order: 5, section_a: 'a', section_b: 'b', severity: 'None', scores: { overall_coherence: null } },
      ],
    } as any;
    expect(liveFlowSummary(result)).toEqual({ issues: 2, allClear: [{ from: 'Objectives Of The Study', to: 'Methodology' }] });
    expect(liveFlowSummary(undefined)).toEqual({ issues: 0, allClear: [] });
  });

  it('does not treat failed checks without advice as recommendations', () => {
    const result = {
      recommendations: [],
      score_breakdown: {
        dimension_breakdown: {
          context_alignment: { failures: [{ order: 2 }] },
          logical_support: { failures: [{ order: 2 }, { order: 3 }] },
        },
      },
      manuscript_flow: [
        { order: 1, section_a: 'introduction', section_b: 'methodology', severity: 'None', scores: { overall_coherence: 0.2 } },
        { order: 2, section_a: 'related literature', section_b: 'related studies', severity: 'None', scores: { overall_coherence: 0.4 } },
        { order: 3, section_a: 'related studies', section_b: 'matrix', severity: 'None', scores: { overall_coherence: 0.5 } },
      ],
    } as any;
    expect(liveFlowSummary(result)).toEqual({ issues: 0, allClear: [{ from: 'Introduction', to: 'Methodology' }, { from: 'Related Literature', to: 'Related Studies' }, { from: 'Related Studies', to: 'Matrix' }] });
  });
});

it('uses full server display counts, including zero, and falls back per missing field', () => {
  const fallback = { recommendations: 2, all_clear: 3, citations: 4 };
  expect(reportCounts(undefined, fallback)).toEqual(fallback);
  expect(reportCounts({ display_counts: { recommendations: 0, citations: 9 } } as any, fallback))
    .toEqual({ recommendations: 0, all_clear: 3, citations: 9 });
});

it('shows provisional and whole-paper notes only when supported by review status', () => {
  const result = { manuscript_flow: [{ severity: null, scores: { overall_coherence: 1 } }], ai_synthesis: { review_status: { unreviewed: 0, whole_paper_check: 'partial', whole_paper_note: '  Server note  ' } } } as any;
  expect(reviewNotice(result)).toEqual({ unreviewed: 0, provisional: null, note: '  Server note  ' });
  result.ai_synthesis.review_status = { unreviewed: 2, whole_paper_check: 'failed', whole_paper_note: 'Failed note' };
  expect(reviewNotice(result)).toMatchObject({ unreviewed: 2, note: 'Failed note' });
  expect(reviewNotice(result).provisional).toContain('2 section pairs');
  result.ai_synthesis.review_status = { whole_paper_check: 'ran', whole_paper_note: 'hidden' };
  expect(reviewNotice(result)).toMatchObject({ unreviewed: 1, note: null });
  result.ai_synthesis.review_status = { whole_paper_check: 'partial', whole_paper_note: '   ' };
  expect(reviewNotice(result).note).toBeNull();
  expect(reviewNotice().note).toBeNull();
});

it('uses the server unlock cost and handles zero, insufficient and unknown balances', () => {
  expect(unlockPricing(2, 1).buyCredits).toBe(true);
  expect(unlockPricing(0, 0)).toEqual({ buyCredits: false, label: 'Unlock full report · 0 credits' });
  expect(unlockPricing(2, null).buyCredits).toBe(false);
  expect(unlockPricing(undefined, 0).buyCredits).toBe(true);
  expect(unlockPricing(1, 1).label).toBe('Unlock full report · 1 credit');
});

it('maps server citation status to public and private groups, preserving legacy fallback', () => {
  const base = { citation_raw_reference_text: 'reference', citation_is_accessible: true };
  const statuses = ['accessible', 'inaccessible', 'no_link'] as const;
  const mapped = statuses.map((display_status) => citationPresentation({ ...base, display_status }));
  expect(mapped.map((c) => c.accessible)).toEqual([true, false, false]);
  expect(mapped[2].status).toBe('no_link');
  expect(citationPresentation(base).accessible).toBe(true);
  expect(citationPresentation({ ...base, citation_is_accessible: false }).status).toBe('inaccessible');
});

it('formats category scores as whole numbers, and never shows 100 for a paper that lost a point', () => {
  expect([92.31, 99.6, 100, 0, 91.234].map(formatCategoryPercent)).toEqual(['92', '99', '100', '0', '91']);
});

it('normalizes the server band without recomputing it', () => {
  expect(formatBand('NEEDS REVISION')).toBe('Needs revision');
  expect(formatBand('gOoD')).toBe('Good');
  expect(formatBand('')).toBe('Completed');
  expect(formatBand()).toBe('Completed');
});

it('blocks unlocking an unfinished review while allowing legacy and completed reports', () => {
  const make = (review_status: any) => ({ ai_synthesis: { review_status } } as any);
  expect(reviewUnfinished()).toBe(false);
  expect(reviewUnfinished(make({ status: 'partial' }))).toBe(true);
  expect(reviewUnfinished(make({ status: 'daily_limit' }))).toBe(true);
  expect(reviewUnfinished(make({ status: 'complete', unreviewed: 1 }))).toBe(true);
  expect(reviewUnfinished(make({ status: 'complete', unreviewed: 0 }))).toBe(false);
});

it('applies usable section and revision rules to fallback counts', () => {
  const pair = { order: 1, section_a: 'Intro', section_b: 'Methods' };
  expect(usablePair(pair, [{ name: 'Intro', text: null }, { name: 'Methods', text: null }])).toBe(true);
  expect(usablePair(pair, [{ name: 'Intro', text: '' }, { name: 'Methods', text: null }])).toBe(false);
  expect(usablePair(pair, [{ name: 'Intro', text: '', blocks: [{}] }, { name: 'Methods', text: null }])).toBe(true);
  expect(usablePair({ ...pair, section_b: 'Intro' })).toBe(false);
  expect(usablePair({ ...pair, section_a: 'Chapter 1.... 2' })).toBe(false);
  expect(hasRevision('** **')).toBe(false);
  expect(hasRevision('Add a sentence')).toBe(true);
});

it('filters blank revisions and orders usable recommendations by severity and pair', () => {
  const rec = (pair_order: number, recommended_revision: string) => ({ pair_order, recommended_revision });
  const pair = (order: number, severity: string) => ({ order, severity, section_a: 'Intro', section_b: 'Methods', scores: { overall_coherence: 1 } });
  const result = { recommendations: [rec(2, 'second'), rec(1, 'first'), rec(1, '**')], manuscript_flow: [pair(1, 'Critical'), pair(2, 'Minor')] } as any;
  expect(visibleRecommendations(result).map((r) => r.recommended_revision)).toEqual(['first', 'second']);
  expect(visibleRecommendations({ recommendations: [rec(2, 'legacy')] } as any)).toHaveLength(1);
  expect(visibleRecommendations({ access: { unlocked: false }, recommendations: [rec(1, 'one'), rec(2, 'two'), rec(3, 'hidden')] } as any)).toHaveLength(2);
});

it('groups recommendations by pair without merging legacy items', () => {
  const items = [{ id: 'a', pairOrder: 1 }, { id: 'b', pairOrder: 2 }, { id: 'c', pairOrder: 1 }, { id: 'd' }, { id: 'e' }] as any;
  expect(groupRecommendations(items).map((group) => group.map((item) => item.id))).toEqual([['a', 'c'], ['b'], ['d'], ['e']]);
});
