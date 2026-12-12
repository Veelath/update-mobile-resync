import {describe, expect, it} from '@jest/globals';
import {costText, pairCosts, shownLosses} from '../src/data/traceability';
import type {DimensionBreakdown, ManuscriptFlowPair} from '../src/data/scans';

// A pair that lost `lost` points in Context Alignment (undefined: it lost none there).
const pair = (order: number, lost?: number) =>
  ({ order, score_trace: { checks: { context_alignment: { counted: true, category_points_lost: lost } } } }) as unknown as ManuscriptFlowPair;

describe('what a pair cost', () => {
  it('shares the area\'s whole points between its problems, so the costs add up to what the area shows as lost', () => {
    const flow = [pair(1, 4.6), pair(2, 5.4)];
    const breakdown = { context_alignment: { basis: 'points_over_checks', score: 90 } } as unknown as DimensionBreakdown;
    // 100 - 90 = 10 points: 4 and 5 by whole points, the spare point goes to the larger remainder (pair 1).
    expect(shownLosses(flow, 'context_alignment', breakdown['context_alignment']).get(1)).toBe(5);
    expect(shownLosses(flow, 'context_alignment', breakdown['context_alignment']).get(2)).toBe(5);
    expect(pairCosts(flow[0], flow, breakdown)).toEqual([{ label: 'Context Alignment', points: 5 }]);
  });

  it('says a pair cost nothing in an area it did not lose points in', () => {
    const flow = [pair(1, 4.6), pair(2)];
    const breakdown = { context_alignment: { basis: 'points_over_checks', score: 95 } } as unknown as DimensionBreakdown;
    expect(pairCosts(flow[1], flow, breakdown)).toEqual([]);
    expect(costText(pairCosts(flow[1], flow, breakdown))).toBe('');
  });

  it('keeps its own numbers for a report scored with fixed costs', () => {
    const flow = [pair(1, 15)];
    const breakdown = { context_alignment: { basis: 'fixed_cost', score: 85 } } as unknown as DimensionBreakdown;
    expect(pairCosts(flow[0], flow, breakdown)).toEqual([]);
  });

  it('words the cost as the website does, in the singular for one point', () => {
    expect(costText([{ label: 'Context Alignment', points: 4 }])).toBe('−4 points in Context Alignment');
    expect(costText([{ label: 'Logical Support', points: 1 }])).toBe('−1 point in Logical Support');
    expect(costText([{ label: 'Logical Support', points: 0 }])).toBe('under 1 point in Logical Support');
    expect(costText([{ label: 'Context Alignment', points: 2 }, { label: 'Logical Support', points: 3 }]))
      .toBe('−2 points in Context Alignment, −3 points in Logical Support');
  });
});
