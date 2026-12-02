// The four area cards print the exact two-decimal score and the formula it came from, from the numbers the report saved (like the website).
import { describe, expect, it } from '@jest/globals';
import { areaPercent, areaValue, compactFormula, creditFormula, decimalFormula, fmtCredit, lostPoints2, lostReason, percentText, snapsWeakLinks, trim2, weakLinkRule, areaFixNotes, areaFixTogether } from '../src/data/areaDecimals';

const entry = (fields: Record<string, unknown>) => ({ penalty: 0, ...fields }) as never;

describe('area decimals', () => {
  it('shows the exact score with two decimals, trimmed', () => {
    expect(areaPercent(entry({ score: 98, exact: 98.08 }))).toBe('98.08');
    expect(areaPercent(entry({ score: 88, exact: 87.5 }))).toBe('87.5');
    expect(areaPercent(entry({ score: 95, exact: 95 }))).toBe('95');
    expect(areaValue(entry({ score: 98, exact: 98.08 }))).toBe(98.08);
  });

  it('an older report without the exact value shows its saved score', () => {
    expect(areaPercent(entry({ score: 95 }))).toBe('95');
    expect(areaPercent(entry({ score: 64.38 }))).toBe('64.38');
  });

  it('an area that lost any point never reads 100', () => {
    expect(percentText(99.996)).toBe('99.99');
    expect(percentText(100)).toBe('100');
    expect(areaPercent(entry({ score: 99, exact: 99.996 }))).toBe('99.99');
  });

  it('the decimal formula lists every problem and weak link, then the estimated checks', () => {
    expect(decimalFormula(entry({ basis: 'points_over_checks', score: 98, exact: 98.08, deductions: [{ order: 3, severity: 'Minor', points: 1.92 }] })))
      .toBe('100 − 1.92 (Minor) = 98.08%');
    expect(decimalFormula(entry({ basis: 'points_over_checks', score: 94, exact: 93.91,
      deductions: [{ order: 3, severity: 'Minor', points: 1.92 }, { order: 5, severity: 'Weak link', points: 4.17 }] })))
      .toBe('100 − 1.92 (Minor) − 4.17 (Weak link) = 93.91%');
    expect(decimalFormula(entry({ basis: 'points_over_checks', score: 90, exact: 90, deductions: [{ order: 2, severity: 'Minor', points: 5 }] })))
      .toBe('100 − 5 (Minor) − 5 (estimated) = 90%');
    expect(decimalFormula(entry({ basis: 'fixed_cost', score: 95, penalty: 5, deductions: [{ order: 4, severity: 'Minor', points: 5 }] })))
      .toBe('100 − 5 (Minor) = 95%');
    expect(decimalFormula(entry({ basis: 'balanced', score: 80 }))).toBeNull();
  });

  it('the actual scoring formula: every check earns 1.0, 0.5, 0.25, 0.0 or a weak link rating, and they add up to the score', () => {
    // 26 checks, 24 perfect, two weak links that lost 2.44 and 2.69 of the area's 100 points
    const area = entry({ basis: 'points_over_checks', score: 95, exact: 94.87, points: { perfect: 24, partial: 2, zero: 0, earned: 24.67, total: 26 },
      failures: [{ order: 4, credit: 0.3662 }, { order: 7, credit: 0.3006 }] });
    expect(creditFormula(area)).toBe('24 × 1.0 + 0.37 + 0.30 = 24.67 of 26 points = 94.87%');
    const graded = entry({ basis: 'points_over_checks', score: 93, exact: 93.33, points: { perfect: 10, partial: 2, zero: 1, earned: 10.75, total: 13 },
      failures: [{ order: 1, credit: 0.5 }, { order: 2, credit: 0.25 }, { order: 3, credit: 0 }] });
    expect(creditFormula(graded)).toBe('10 × 1.0 + 0.5 + 0.25 + 0.0 = 10.75 of 13 points = 93.33%');
    expect([1, 0.5, 0.25, 0, 0.3662].map(fmtCredit).join(' ')).toBe('1.0 0.5 0.25 0.0 0.37');
  });

  it('the credit formula is left out when the report did not save every check, or is not scored by checks', () => {
    expect(creditFormula(entry({ basis: 'fixed_cost', score: 95 }))).toBeNull();
    expect(creditFormula(entry({ basis: 'points_over_checks', score: 95, points: { perfect: 3, partial: 1, zero: 0, earned: 3.5, total: 5 }, failures: [{ order: 1, credit: 0.5 }] }))).toBeNull();
    expect(creditFormula(entry({ basis: 'points_over_checks', score: 95, points: { perfect: 3, partial: 1, zero: 0, earned: 3.5, total: 4 }, failures: [{ order: 1 }] }))).toBeNull();
  });

  it('many different partial credits are summed so the line stays short', () => {
    const failures = [0.9, 0.8, 0.7, 0.6, 0.4].map((credit, i) => ({ order: i + 1, credit }));
    const area = entry({ basis: 'points_over_checks', score: 90, exact: 90.1, points: { perfect: 5, partial: 5, zero: 0, earned: 8.4, total: 10 }, failures });
    expect(creditFormula(area)).toBe('5 × 1.0 + 5 partial credits (3.4) = 8.4 of 10 points = 90.1%');
  });

  it('a formula too long for the PDF card is shortened to the total, never cut', () => {
    const many = entry({ basis: 'points_over_checks', score: 60, exact: 60.12,
      deductions: Array.from({ length: 6 }, (_, i) => ({ order: i + 1, severity: 'Moderate', points: 6.65 })) });
    expect(compactFormula(many)).toBe('100 − 39.88 points lost = 60.12%');
  });

  it('points lost are printed with decimals', () => {
    expect(lostPoints2(1.92)).toBe('−1.92 points');
    expect(lostPoints2(5)).toBe('−5 points');
    expect(lostPoints2(1)).toBe('−1 point');
    expect(trim2(0.1 + 0.2)).toBe('0.3');
  });

  it('each pair in an area pop-up says why that check earned less than 1.0, in that area', () => {
    expect(lostReason({ rule: 'loose_link', credit: 0.25, rating: 0.38 })).toBe('The model rated these two parts 38% in this area, below 50%, so this check earns 0.25.');
    expect(lostReason({ rule: 'contradiction', credit: 0.5, severity: 'Minor' })).toBe('The AI quoted a Minor problem between them in this area, so this check earns 0.5.');
    expect(lostReason({ rule: 'ai_failed', credit: 0.5, rating: 0.44 })).toBe('The AI review did not finish; the model rated these two parts 44% in this area, so this check earns 0.5.');
    expect(lostReason({ rule: 'pass_reviewed', credit: 1 })).toBeNull();
  });

  it('each area that lost points on a pair is judged on its own, with what it checks, what is lacking and what to improve', () => {
    const weak = (rating: number, credit: number, lost: number) => ({ counted: true, rule: 'loose_link', credit, rating, category_points_lost: lost });
    const pair = { score_trace: { checks: { context_alignment: weak(0.38, 0.25, 5.77), operational_alignment: weak(0.44, 0.5, 3.85),
      evidence_consistency: { counted: false, rule: 'no_figures', credit: null }, logical_support: { counted: true, rule: 'pass_model', credit: 1 } } } } as never;
    const notes = areaFixNotes(pair);
    expect(notes.map((note) => note.label)).toEqual(['Context Alignment', 'Operational Alignment']);   // an area that lost nothing, or does not apply, is not listed
    expect(notes[0].credit).toBe('0.25 of 1.0');
    expect(notes[0].points).toBe('\u22125.77 points of this area');
    expect(notes[0].reason).toContain('38% in this area, below 50%');
    expect(notes[0].lacking).toContain('purpose');
    expect(notes[1].lacking).toContain('method, tool or step');
    expect(notes[0].lacking).not.toBe(notes[1].lacking);   // each area says its own thing
    expect(areaFixTogether(notes)).toContain('same reason: nothing joins these two parts');
    const mixed = areaFixNotes({ score_trace: { checks: { operational_alignment: { counted: true, rule: 'contradiction', credit: 0.5, severity: 'Minor', category_points_lost: 3 },
      logical_support: weak(0.4, 0.5, 3) } } } as never);
    expect(areaFixTogether(mixed)).toBeNull();
    expect(mixed[0].improve).toContain('change the quoted sentence');
    expect(areaFixNotes({ score_trace: { checks: {} } } as never)).toEqual([]);
    expect(areaFixNotes({} as never)).toEqual([]);
  });

  it('a weak link reads as 0.5, 0.25 or 0.0 only from the scoring version that does it', () => {
    expect(snapsWeakLinks('scoring-2026-12-02.4')).toBe(true);
    expect(snapsWeakLinks('scoring-2026-12-02.3')).toBe(false);
    expect(snapsWeakLinks(undefined)).toBe(false);
    expect(weakLinkRule('scoring-2026-12-02.4')).toContain('0.5, 0.25 or 0.0');
    expect(weakLinkRule('scoring-2026-12-02.3')).toContain("the model's rating instead, at most 0.5");
  });
});
