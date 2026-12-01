import { describe, expect, it } from '@jest/globals';
import { unreviewedPairs } from '../src/data/report';
import { capsApply } from '../src/data/traceability';

// A pair that lost points on an estimate (the AI review did not answer) and has no card must still be listed in "To fix".
const sections = [
  { name: 'Methods', text: 'We surveyed 40 students about screen time.' },
  { name: 'Results', text: 'Screen time predicted perceived safety.' },
] as never;

const estimatePair = {
  order: 1,
  section_a: 'Methods',
  section_b: 'Results',
  adjacent: true,
  severity: 'None',
  scores: { overall_coherence: 0.2 },
  score_trace: { checks: { context_alignment: { counted: true, rule: 'ai_failed', credit: 0.2 } } },
} as never;

const result = (manuscript_flow: unknown[], scoring?: unknown) => ({ manuscript_flow, manuscript_sections: sections, scoring }) as never;

describe('To fix lists a pair that lost points on an estimate', () => {
  it('lists the estimate-only pair even though it has no severity card', () => {
    expect(unreviewedPairs(result([estimatePair])).map((p) => p.order)).toEqual([1]);
  });

  it('does not list a pair that has no points lost on an estimate', () => {
    const clean = { ...(estimatePair as object), score_trace: { checks: { context_alignment: { counted: true, rule: 'evaluated', credit: 1 } } } };
    expect(unreviewedPairs(result([clean]))).toEqual([]);
  });
});

describe('score caps', () => {
  it('shows a cap only when the report carries one: new reports (12-02.2) carry none, older ones keep theirs', () => {
    const cap = { applied: true, ceiling: 69, grade: 'Critical', pairs: ['A ↔ B'], uncapped: 82, note: 'capped' };
    expect(capsApply({ scoring: { scoring_version: 'scoring-2026-12-01.3', score_cap: cap } } as never)).toBe(true);
    expect(capsApply({ scoring: { scoring_version: 'scoring-2026-12-02.2', caps: [], score_cap: { applied: false, uncapped: 82 } } } as never)).toBe(false);
    expect(capsApply({ scoring: { scoring_version: 'scoring-2026-12-02.2' } } as never)).toBe(false);
  });
});
