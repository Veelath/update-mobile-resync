import { describe, expect, it } from '@jest/globals';
import { EMPTY_REPORT_TEXT, isEmptyReport, liveRecommendationCards, smallIssues } from '../src/data/report';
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

  it('shows the fixed wording for an empty report', () => {
    expect(EMPTY_REPORT_TEXT).toBe('This report has no recommendations to unlock, so there is nothing to pay for. Your score and the breakdown on this page are the full result.');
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

describe('liveRecommendationCards', () => {
  const flow = (order: number, a: string, b: string, severity: string, coherence: number) => ({ order, section_a: a, section_b: b, severity, scores: { overall_coherence: coherence } });
  const add = (id: string, order: number, placement: 'start' | 'end', section: string, sentence: string) => ({
    recommendation_id: id, section_a: 'introduction', section_b: 'rationale', pair_order: order, kind: 'add' as const, placement, section, original_sentence: null, recommended_revision: sentence, recommendation_priority: 'Medium' as const,
  });
  const edit = {
    recommendation_id: 'e1', section_a: 'methods', section_b: 'findings', pair_order: 2, kind: 'edit' as const, original_sentence: 'Old text.', recommended_revision: 'New text.', recommendation_priority: 'High' as const,
  };
  const withRecs = (recommendations: unknown[], unlocked: boolean) => ({
    ...locked({ unlocked }),
    manuscript_flow: [flow(1, 'introduction', 'rationale', 'Moderate', 0.5), flow(2, 'methods', 'findings', 'Minor', 0.6), flow(3, 'scope', 'conclusion', 'Minor', 0.4)],
    recommendations,
  }) as unknown as BackendScanResult;

  it('makes one card for the linking sentences of a pair, with each sentence and its place', () => {
    const cards = liveRecommendationCards(withRecs([add('a1', 1, 'end', 'Introduction', 'Sentence one.'), add('a2', 1, 'start', 'Rationale', 'Sentence two.')], true));
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      title: 'Connection needs clarification',
      tag: 'Quick fix · add 2 sentences',
      why: 'These two parts sit side by side with nothing joining them, so a reader may feel a sudden jump. One short sentence can fix that.',
      steps: [{ where: 'End of Introduction', sentence: 'Sentence one.' }, { where: 'Start of Rationale', sentence: 'Sentence two.' }],
    });
  });

  it('uses the singular tag for one linking sentence', () => {
    const [card] = liveRecommendationCards(withRecs([add('a3', 3, 'end', 'Scope', 'Only one.')], true));
    expect(card.tag).toBe('Quick fix · add 1 sentence');
    expect(card.steps).toEqual([{ where: 'End of Scope', sentence: 'Only one.', section: 'Scope', placement: 'end' }]);
  });

  it('keeps an edit recommendation as its own card, unchanged', () => {
    const cards = liveRecommendationCards(withRecs([edit], true));
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: 'e1', tag: 'High priority', title: 'Revise methods and findings', from: 'methods', to: 'findings', sentences: 'New text.', highlight: 'Old text.' });
    expect(cards[0].steps).toBeUndefined();
  });

  it('gives each card its severity, heading, finding and where each sentence goes', () => {
    const result = {
      ...withRecs([{ ...add('a1', 1, 'end', 'Introduction', 'One.'), found_by: 'AI review: a linking sentence between the two parts', anchor_sentence: 'The last line of the intro.' }, add('a3', 3, 'end', 'Scope', 'Three.')], true),
      inconsistencies: [{ pair_order: 1, section_a: 'introduction', section_b: 'rationale', explanation_what: 'The two parts name different aims', explanation_why: 'A reader cannot tell which aim the study has.' }],
    } as BackendScanResult;
    const [mismatch, missing] = liveRecommendationCards(result);
    expect(mismatch).toMatchObject({
      severity: 'Moderate: mismatch',
      heading: 'The two parts name different aims',
      description: 'A reader cannot tell which aim the study has.',
      foundBy: 'AI review: a linking sentence between the two parts',
    });
    expect(mismatch.steps?.[0].anchor).toBe('The last line of the intro.');
    expect(missing).toMatchObject({
      severity: 'Minor: missing link',
      heading: 'Link the introduction to your rationale',
      description: 'These two parts sit side by side with nothing joining them, so a reader may feel a sudden jump.',
    });
  });

  it('counts cards, not sentences, toward a locked report\'s first two', () => {
    const cards = liveRecommendationCards(withRecs([add('a1', 1, 'end', 'Introduction', 'One.'), add('a2', 1, 'start', 'Rationale', 'Two.'), edit, add('a3', 3, 'end', 'Scope', 'Three.')], false));
    expect(cards.map((card) => card.tag)).toEqual(['Quick fix · add 2 sentences', 'High priority']);
    expect(cards[0].steps).toHaveLength(2);
  });
});
