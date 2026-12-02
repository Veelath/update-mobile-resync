import { describe, expect, it } from '@jest/globals';
import { EMPTY_REPORT_TEXT, fixCards, isEmptyReport, linkTag, lockedSummary, manuscriptPosition, ReportRecommendation, sampleFixCards, smallIssues, toFixCount, unreviewedPairs } from '../src/data/report';
import type { BackendScanResult } from '../src/data/scans';
import high from './fixtures/scoring/high.unlocked.json';
import currentHigh from './fixtures/scoring/2026-12-01/high.unlocked.json';
import moderateLocked from './fixtures/scoring/moderate.locked.json';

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

  it('shows the fixed wording for an empty report', () => {
    expect(EMPTY_REPORT_TEXT).toBe('This report has no recommendations to unlock, so there is nothing to pay for. Your score and the breakdown on this page are the full result.');
  });

  it('is false when any recommendation is shown', () => {
    expect(isEmptyReport(locked(), 1)).toBe(false);
  });

  it('is false when recommendations are held back in the locked count', () => {
    expect(isEmptyReport(locked({ locked_counts: { sections: 0, citations: 0, recommendations: 3 } }), 0)).toBe(false);
  });

  it('is false when locked sections are held back, so the unlock bar stays', () => {
    expect(isEmptyReport(locked({ locked_counts: { sections: 8, citations: 0, recommendations: 0 } }), 0)).toBe(false);
  });

  it('is false when locked citation checks are held back, so the unlock bar stays', () => {
    expect(isEmptyReport(locked({ locked_counts: { sections: 0, citations: 12, recommendations: 0 } }), 0)).toBe(false);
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

describe('smallIssues', () => {
  const pair = (order: number, a: string, b: string, coherence: number, explanation?: { link_summary?: string | null; highlighted_inconsistencies?: { what?: string | null }[] }) => ({
    order,
    section_a: a,
    section_b: b,
    severity: 'Minor',
    scores: { overall_coherence: coherence },
    explanation,
  });
  const result = {
    ...locked(),
    manuscript_flow: [
      pair(1, 'introduction', 'rationale', 0.7, { link_summary: 'The rationale jumps topics. More detail.' }),
      pair(2, 'methods', 'findings', 0.5, { highlighted_inconsistencies: [{ what: 'Findings use a different sample. Extra.' }] }),
      pair(3, 'scope', 'conclusion', 0.9),
      pair(4, 'objectives', 'review', 0.6),
      pair(5, 'abstract', 'methods', 0.8),
    ],
    recommendations: [{ recommendation_id: 'x', section_a: 'objectives', section_b: 'review', pair_order: 4, recommended_revision: 'Fix it.', recommendation_priority: 'High' as const }],
    dimension_breakdown: {
      context_alignment: { failures: [{ order: 1 }, { order: 5 }] },
      operational_alignment: { failures: [{ order: 2, credit: 0.5 }, { order: 4 }] },
      logical_support: { failures: [{ order: 2 }, { order: 3, credit: 1 }] },
    },
  } as BackendScanResult;

  it('lists weakest first, with the checks each failed and the AI reason', () => {
    expect(smallIssues(result)).toEqual([
      { pairOrder: 2, sectionA: 'Methods', sectionB: 'Findings', categories: ['Operational Alignment', 'Logical Support'], rating: 0.5, reason: 'Findings use a different sample.' },
      { pairOrder: 1, sectionA: 'Introduction', sectionB: 'Rationale', categories: ['Context Alignment'], rating: 0.7, reason: 'The rationale jumps topics.' },
      { pairOrder: 5, sectionA: 'Abstract', sectionB: 'Methods', categories: ['Context Alignment'], rating: 0.8, reason: null },
    ]);
  });

  it('leaves out pairs with advice and pairs whose failures lost no points', () => {
    const orders = smallIssues(result).map((item) => item.pairOrder);
    expect(orders).not.toContain(3);
    expect(orders).not.toContain(4);
  });

  it('limits the list when asked, for the three weakest under an empty Recommendations tab', () => {
    expect(smallIssues(result, 2).map((item) => item.pairOrder)).toEqual([2, 1]);
  });

  it('is empty without a breakdown', () => {
    expect(smallIssues({ ...result, dimension_breakdown: null, score_breakdown: undefined })).toEqual([]);
  });
});

describe('fixCards', () => {
  const fixture = (value: unknown) => JSON.parse(JSON.stringify(value)) as BackendScanResult;
  const base = fixture(high);
  // The current scoring format (2026-12-01): every loose link is counted in each area it lost points in
  const current = fixture(currentHigh);
  const note = {
    recommendation_id: 'n1', section_a: 'abstract', section_b: 'conclusion', pair_order: 7, section: 'conclusion', kind: 'note' as const,
    original_sentence: 'The conclusion is limited to the 120 students of one school.', issue: 'Check the sample.', found_by: 'AI review: a figure in the abstract', recommended_revision: 'Report both samples in the conclusion.', recommendation_priority: 'Medium' as const,
  };

  it('makes the cards of the website: the graded pair first with its finding, then the suggested linking sentences', () => {
    const cards = fixCards(base);
    expect(cards.map((card) => [card.pairOrder, card.level])).toEqual([[7, 'Moderate'], [27, 'Suggestion']]);
    expect(cards[0]).toMatchObject({
      tag: 'Moderate: mismatch to review',
      title: 'Different number of respondents',
      why: 'Abstract says 60 respondents, but Conclusion says 120.',
      foundBy: 'Headcount check: the number of participants is compared across the two parts · a fixed rule, the same on every scan',
    });
    expect(cards[0].items.map((item) => [item.kind, item.section, item.quote])).toEqual([['edit', 'conclusion', 'The conclusion is limited to the 120 students of one school.']]);
    expect(cards[0].items[0].revision).toBe('The conclusion is limited to the 60 students of one school.');
  });

  it('sorts the cards by where they sit in the paper, not by severity', () => {
    // Both of pair 2's sentences go to Conclusion, after pair 7's quote. Pair 27 has no sentence any more: its missing link sits at the start
    // of its first part (Conclusion), so it comes first.
    const moved = { ...base, recommendations: (base.recommendations ?? []).map((rec) => (rec.pair_order === 27 ? { ...rec, pair_order: 2 } : rec)) };
    expect(fixCards(moved).map((card) => [card.pairOrder, card.level])).toEqual([[27, 'Suggestion'], [7, 'Moderate'], [2, 'Suggestion']]);
  });

  it('numbers each card "n of total" in paper order, with a missing link in its place', () => {
    // Pair 26 (Findings and Conclusion) gets a counted loose link in one area and no sentence: it sits at the start of Findings, before pair 7's quote.
    const withLink = { ...current, manuscript_flow: (current.manuscript_flow ?? []).map((pair) => (pair.order === 26
      ? { ...pair, score_trace: { ...pair.score_trace, checks: { ...pair.score_trace?.checks, context_alignment: { ...pair.score_trace?.checks?.context_alignment, status: 'evaluated', rule: 'loose_link', credit: 0.4, counted: true, category_points_lost: 3 } } } } as typeof pair
      : pair)) };
    const cards = fixCards(withLink);
    expect(cards.map((card) => [card.pairOrder, card.index, card.total])).toEqual([[26, 1, 3], [7, 2, 3], [27, 3, 3]]);
    expect(cards[0]).toMatchObject({ tag: 'Weak link: Context Alignment', items: [], missingLink: { a: 'Findings', b: 'Conclusion', sectionA: 'findings', sectionB: 'conclusion' } });
  });

  it('puts both linking sentences of a suggested pair on one card, with the anchor each goes beside', () => {
    const [, card] = fixCards(current);
    expect(card).toMatchObject({
      tag: 'Weak link: Context Alignment, Operational Alignment, Logical Support',
      title: 'Conclusion and Recommendations need a clearer connection.',
      why: 'Recommendations comes right after Conclusion, but nothing tells the reader how one leads to the other, so the move between them feels sudden. The sentences below make that step clear.',
    });
    // A linking sentence card never says who found it (the website's RecommendationsList)
    expect(card.foundBy).toBeUndefined();
    expect(card.items.map((item) => [item.kind, item.placement, item.sectionLabel, item.anchor])).toEqual([
      ['add', 'end', 'Conclusion', 'The conclusion is limited to the 120 students of one school.'],
      ['add', 'start', 'Recommendations', 'Mathematics teachers are encouraged to schedule short weekly reviews of earlier lessons at the start of class.'],
    ]);
  });

  it('counts the cards the website counts', () => {
    expect(toFixCount(base)).toBe(2);
    expect(toFixCount(fixture(moderateLocked))).toBe(0);
  });

  it('gives a report with no advice no cards', () => {
    expect(fixCards(fixture(moderateLocked))).toEqual([]);
  });

  it('keeps a note as a note, and puts it on its pair\'s card', () => {
    const withNote = { ...base, recommendations: [...(base.recommendations ?? []), note] };
    const [card] = fixCards(withNote);
    expect(card.pairOrder).toBe(7);
    expect(card.items.map((item) => item.kind)).toEqual(['edit', 'note']);
    expect(card.items[1]).toMatchObject({ section: 'conclusion', quote: note.original_sentence, revision: 'Report both samples in the conclusion.' });
  });

  it('makes a missing-link card for a pair with a counted loose link and no sentence to add, placed where its first part sits in the paper', () => {
    const noAdvice = { ...current, recommendations: (current.recommendations ?? []).filter((rec) => rec.pair_order !== 27) };
    const cards = fixCards(noAdvice);
    // Conclusion starts before pair 7's quote, so the missing link (Conclusion and Recommendations) comes first
    expect(cards.map((card) => card.pairOrder)).toEqual([27, 7]);
    expect(cards[0]).toMatchObject({
      pairOrder: 27,
      level: 'Suggestion',
      tag: 'Weak link: Context Alignment, Operational Alignment, Logical Support',
      title: 'Conclusion and Recommendations need a clearer connection.',
      items: [],
      missingLink: { a: 'Conclusion', b: 'Recommendations', sectionA: 'conclusion', sectionB: 'recommendations' },
    });
  });

  it('a weak-link card explains each area that lost points on its own, and a problem card does too', () => {
    const noAdvice = { ...current, recommendations: (current.recommendations ?? []).filter((rec) => rec.pair_order !== 27) };
    const [card] = fixCards(noAdvice);
    expect(card.pairOrder).toBe(27);
    expect(card.areaNotes?.map((note) => note.label)).toEqual(['Context Alignment', 'Operational Alignment', 'Logical Support']);
    expect(card.areaNotes?.[0]).toMatchObject({ credit: expect.stringMatching(/of 1\.0$/), reason: expect.stringContaining('in this area') });
    expect(new Set(card.areaNotes?.map((note) => note.lacking)).size).toBe(3);   // different areas, different things lacking
    expect(card.areaTogether).toContain('same reason: nothing joins these two parts');
    // every card of the report: each area that lost points on its pair is listed (none is merged away)
    for (const each of fixCards(current)) {
      const pair = (current.manuscript_flow ?? []).find((p) => p.order === each.pairOrder)!;
      const lost = Object.values(pair.score_trace?.checks ?? {}).filter((check) => check?.counted && (check.credit ?? 1) < 1 && ['loose_link', 'contradiction', 'ai_failed', 'subject_not_checked'].includes(check.rule)).length;
      expect(each.areaNotes?.length ?? 0).toBe(lost);
    }
  });

  it('labels a missing link by the areas whose loose link lost points, and by the points lost when no area is named', () => {
    const pair27 = (current.manuscript_flow ?? []).find((pair) => pair.order === 27)!;
    const checks = pair27.score_trace!.checks;
    // Two areas lost points: the third area's loose link cost nothing
    const twoAreas = { ...pair27, score_trace: { ...pair27.score_trace, checks: { ...checks, logical_support: { ...checks.logical_support, credit: 1 } } } } as typeof pair27;
    expect(linkTag(twoAreas)).toBe('Weak link: Context Alignment, Operational Alignment');
    // No area lost anything but the link still cost 3 points
    const noArea = { ...pair27, score_trace: { ...pair27.score_trace, checks: Object.fromEntries(Object.entries(checks).map(([k, c]) => [k, { ...c, credit: 1 }])) } } as typeof pair27;
    expect(linkTag(noArea)).toBe('Missing link (−3 points, Logical Support)');
    const free = { ...pair27, score_trace: { ...pair27.score_trace, checks: Object.fromEntries(Object.entries(checks).map(([k, c]) => [k, { ...c, credit: 1, category_points_lost: 0 }])) } } as typeof pair27;
    expect(linkTag(free)).toBe('Missing link (no points lost)');
  });

  it('places a section the report does not hold last', () => {
    expect(manuscriptPosition({ section_a: 'Nowhere', section_b: 'Elsewhere' }, [], [])).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('like the website, a locked report does not list a missing link without advice but still counts it', () => {
    const noAdvice = { ...base, access: { unlocked: false, locked_counts: { sections: 0, citations: 0, recommendations: 0 } }, recommendations: (base.recommendations ?? []).filter((rec) => rec.pair_order !== 27) };
    expect(fixCards(noAdvice).map((card) => card.pairOrder)).toEqual([7]);
    expect(toFixCount(noAdvice)).toBe(2);
  });

  it('shows the first two cards of a locked report, counting a pair\'s sentences as one card', () => {
    const extra = { recommendation_id: 'x1', section_a: 'abstract', section_b: 'introduction', pair_order: 1, section: 'introduction', kind: 'add' as const, placement: 'end' as const, anchor_sentence: 'Sentence.', recommended_revision: 'Linking sentence.', recommendation_priority: 'Low' as const };
    const locked = { ...base, access: { unlocked: false, locked_counts: { sections: 0, citations: 0, recommendations: 1 } }, recommendations: [...(base.recommendations ?? []), extra] };
    expect(fixCards(locked).map((card) => card.pairOrder)).toEqual([7, 27]);
    expect(toFixCount(locked)).toBe(2);
  });

  it('lists the pairs the AI could not review, and leaves them out of the cards', () => {
    const unreviewed = { ...base, manuscript_flow: (base.manuscript_flow ?? []).map((pair) => (pair.order === 3 ? { ...pair, severity: null } : pair)) };
    expect(unreviewedPairs(unreviewed).map((pair) => pair.order)).toEqual([3]);
    expect(fixCards(unreviewed).some((card) => card.pairOrder === 3)).toBe(false);
  });
});


describe('lockedSummary', () => {
  it('names each part of the lock, with the website wording', () => {
    expect(lockedSummary({ recommendations: 2, sections: 8, citations: 12 })).toBe('The full report adds 2 more suggestions, 8 sections of your paper, 12 citation checks');
  });

  it('uses the singular for one of each', () => {
    expect(lockedSummary({ recommendations: 1, sections: 1, citations: 1 })).toBe('The full report adds 1 more suggestion, 1 section of your paper, 1 citation check');
  });

  it('names only the parts that are behind the lock', () => {
    expect(lockedSummary({ sections: 8 })).toBe('The full report adds 8 sections of your paper');
    expect(lockedSummary({ recommendations: 2, sections: 0, citations: 3 })).toBe('The full report adds 2 more suggestions, 3 citation checks');
  });

  it('is empty when nothing is behind the lock', () => {
    expect(lockedSummary({})).toBe('');
    expect(lockedSummary({ recommendations: 0, sections: 0, citations: 0 })).toBe('');
  });
});

describe('sampleFixCards', () => {
  const rec = (tag: string): ReportRecommendation => ({
    id: 'r', tag, category: 'c', title: 'Title', from: 'Introduction', to: 'Rationale', why: 'Why.', where: 'end', action: 'Add', sentences: 'New sentence.', highlight: 'quoted words',
  });

  it('makes one card with its highlight as the quote, and a High tag as Moderate', () => {
    const [high, quick] = sampleFixCards([rec('High priority'), rec('Quick fix · add 1 sentence')]);
    expect(high.level).toBe('Moderate');
    expect(quick.level).toBe('Minor');
    expect(quick.items).toEqual([{ id: 'r', kind: 'edit', section: 'Introduction', sectionLabel: 'Introduction', quote: 'quoted words', revision: 'New sentence.', placement: null }]);
    expect(quick.foundBy).toBeUndefined();
  });
});
