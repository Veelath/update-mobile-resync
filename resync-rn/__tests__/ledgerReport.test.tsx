// A report with one Overall Score (a pairing ledger), unlocked and locked: the explainer, Pairings summary, To fix cards and PDF must all
// read the ledger, never the category scores (which are 'N/A' by design). The fixture is a realistic 92: four problems (Minor 1, Moderate 5,
// Minor 1, Minor 1) plus a duplicate, an aligned pair and a writing tip the score does not count.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('../src/services/api', () => ({ getCreditBalanceApi: jest.fn() }));
jest.mock('../src/services/notify', () => ({ notify: jest.fn() }));
jest.mock('@react-navigation/native', () => {
  // The real useFocusEffect runs its effect when the screen is focused and its cleanup when it blurs or unmounts; useEffect does the same.
  const React = require('react');
  return { useFocusEffect: (effect: () => (() => void) | void) => React.useEffect(effect, [effect]) };
});

import { OverallExplainer } from '../src/components/report/OverallExplainer';
import { breakdownFor, inScore, pointsLostOf } from '../src/data/ledger';
import { fixCards, notCountedPairs, toFixCount } from '../src/data/report';
import { pairingSummary } from '../src/data/reportPairings';
import type { BackendScanResult } from '../src/data/scans';
import { pairVerdict } from '../src/data/traceability';
import { buildReportPdf } from '../src/services/reportPdf';
import { BALANCE_TIMEOUT_MS, useCreditBalance } from '../src/services/credits';
import { getCreditBalanceApi } from '../src/services/api';
import fixture from './fixtures/ledger/one_score.unlocked.json';

const unlocked = fixture as unknown as BackendScanResult;

/** What the server sends before unlocking (backend services/scan_access.locked_scan_view): the explanations, quotes and section text are
 *  withheld, the ledger keeps every row with its points, and only the first two recommendations in paper order remain. */
function lockedView(result: BackendScanResult): BackendScanResult {
  const view: any = structuredClone(result);
  const recommendations = view.recommendations;
  view.recommendations = recommendations.slice(0, 2);
  view.access = {
    unlocked: false, unlock_cost: 1,
    locked_counts: { sections: view.manuscript_sections.length - 1, recommendations: recommendations.length - 2, citations: 0, all_clear: 0, minor_points: 4 },
  };
  view.manuscript_sections.slice(1).forEach((section: any) => {
    section.text = null;
    delete section.blocks;
    section.placeholder = { heading: 'calm pale', paragraphs: ['soft open clear'] };
  });
  view.citations = [];
  view.inconsistencies = [];
  view.ai_synthesis.summary = null;
  view.manuscript_flow.forEach((pair: any) => { pair.explanation = null; pair.culprit_sentences = { section_a: [], section_b: [] }; });
  view.scoring.ledger.forEach((row: any) => { row.evidence = []; });
  return view;
}

const locked = lockedView(unlocked);

const textOf = (node: any): string => {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return textOf(node.props?.children);
};
const texts = (tree: renderer.ReactTestRenderer) => tree.root.findAllByType('Text' as never).map((node) => textOf(node.props.children));
const has = (tree: renderer.ReactTestRenderer, text: string) => texts(tree).some((line) => line.includes(text));

function explainerOf(result: BackendScanResult) {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    // breakdown is what the screen passes for every report; a ledger report's is all 'N/A'
    tree = renderer.create(<OverallExplainer result={result} breakdown={result.dimension_breakdown ?? {}} onClose={() => {}} onArea={() => {}} />);
  });
  return tree;
}

const pdfText = (result: BackendScanResult, isLocked = false) => {
  const pdf = buildReportPdf(result as any, 'Campus textbook marketplace', [], isLocked).output();
  return pdf.replace(/\\([()\\])/g, '$1');
};

describe('one Overall Score report, unlocked', () => {
  it('the explainer lists each problem with its points and the final score, and no category rows', () => {
    const tree = explainerOf(unlocked);
    expect(has(tree, 'Overall score: 92')).toBe(true);
    expect(has(tree, '−5')).toBe(true);
    expect(texts(tree).filter((line) => line === '−1')).toHaveLength(3);
    expect(has(tree, 'Final score')).toBe(true);
    expect(has(tree, 'not counted')).toBe(false);
    expect(has(tree, 'Average of')).toBe(false);
  });

  it('the Pairings summary shows the four problems at their real points (1, 5, 1, 1) and 7 pairs checked', () => {
    const summary = pairingSummary(unlocked);
    expect(summary.problems.map((problem) => problem.points)).toEqual([1, 5, 1, 1]);
    expect(summary.checked).toBe(7);
    expect(summary.aligned).toHaveLength(2);
    expect(summary.unchecked).toBe(0);
  });

  it('To fix counts the four problems the score counts, in paper order, each with its own points', () => {
    const cards = fixCards(unlocked);
    expect(cards.map((card) => card.pairOrder)).toEqual([2, 3, 4, 6]);
    expect(cards.map((card) => card.points)).toEqual([1, 5, 1, 1]);
    expect(cards.map((card) => card.cost)).toEqual(['−1 point', '−5 points', '−1 point', '−1 point']);
    expect(toFixCount(unlocked)).toBe(4);
    expect(cards.every((card) => !/nothing joining/i.test(card.why))).toBe(true);
    expect(cards[1].title).toMatch(/textbook|objective|survey|students/i);
  });

  it('a writing tip and an AI note the score does not count are not To fix items; they are listed apart', () => {
    expect(notCountedPairs(unlocked).map((pair) => pair.order)).toEqual([7]);
    expect(inScore(unlocked.scoring!.ledger, 7)).toBe(false);
    expect(inScore(unlocked.scoring!.ledger, 5)).toBe(false);
  });

  it('the points taken off come from the ledger, not from the category breakdown', () => {
    expect(pointsLostOf(unlocked)).toBe(8);
    const failures = Object.values(breakdownFor(unlocked) ?? {}).flatMap((entry) => entry.failures ?? []);
    expect(failures.map((failure) => failure.order).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([2, 3, 4, 6]);
  });

  it('a duplicate pair is not "Critical" in Pairings: its ledger row decides the verdict', () => {
    const pair = unlocked.manuscript_flow!.find((item) => item.order === 5)!;
    const row = unlocked.scoring!.ledger!.find((item) => item.order === 5);
    expect(pairVerdict(pair, row).label).toBe('Already counted');
    expect(pairVerdict(unlocked.manuscript_flow!.find((item) => item.order === 3)!, unlocked.scoring!.ledger!.find((item) => item.order === 3)).label).toBe('Moderate');
  });

  it('the PDF shows the ledger steps and no category cards, and says what the score does not count', () => {
    const pdf = pdfText(unlocked);
    expect(pdf).toContain('The score starts at 100.');
    expect(pdf).toContain('Minus 5 for the Moderate problem between Objectives and Methodology');
    expect(pdf).toContain('Other AI notes, not counted in your score');
    expect(pdf).not.toContain('Score by category');
    expect(pdf).not.toContain('Not applicable');
  });
});

describe('one Overall Score report, locked', () => {
  it('the locked report still shows every problem and its points, though the explanations are withheld', () => {
    const tree = explainerOf(locked);
    expect(has(tree, 'Overall score: 92')).toBe(true);
    expect(texts(tree).filter((line) => line === '−1')).toHaveLength(3);
    expect(has(tree, '−5')).toBe(true);
    expect(has(tree, 'not counted')).toBe(false);
    expect(pointsLostOf(locked)).toBe(8);
  });

  it('Pairings and the score still add up from the ledger', () => {
    expect(pairingSummary(locked).problems.map((problem) => problem.points)).toEqual([1, 5, 1, 1]);
  });

  it('To fix shows the two cards that are open, each with its real points and a real finding, not "nothing joining them"', () => {
    const cards = fixCards(locked);
    expect(cards.map((card) => card.pairOrder)).toEqual([2, 3]);
    expect(cards.map((card) => card.points)).toEqual([1, 5]);
    expect(cards.every((card) => !/nothing joining/i.test(card.why))).toBe(true);
    expect(cards[1].why).toBe('These two parts say different things, so both cannot stand as written.');
    expect(toFixCount(locked)).toBe(2);
  });

  it('the PDF of a locked report keeps the ledger steps and cards', () => {
    const pdf = pdfText(locked, true);
    expect(pdf).toContain('Minus 5 for the Moderate problem');
    expect(pdf).not.toContain('Score by category');
  });
});

describe('credit balance', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.mocked(getCreditBalanceApi).mockReset();
  });

  /** Lets pending promise callbacks run (the balance load chains a few). */
  const settle = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });

  /** Renders the hook and returns its latest value. */
  function renderBalance() {
    const seen: { current: ReturnType<typeof useCreditBalance> | null } = { current: null };
    function Probe() {
      seen.current = useCreditBalance();
      return null;
    }
    act(() => { renderer.create(<Probe />); });
    return seen;
  }

  it('a failed balance load is reported as failed, not left as "checking"', async () => {
    jest.mocked(getCreditBalanceApi).mockRejectedValue(new Error('offline'));
    const seen = renderBalance();
    await settle();
    const [balance, , status] = seen.current!;
    expect(balance).toBeNull();
    expect(status.failed).toBe(true);
  });

  it('a balance load that never answers fails after the timeout instead of waiting forever', async () => {
    jest.mocked(getCreditBalanceApi).mockReturnValue(new Promise(() => {}));
    const seen = renderBalance();
    expect(seen.current![2].failed).toBe(false);
    await act(async () => { jest.advanceTimersByTime(BALANCE_TIMEOUT_MS); });
    await settle();
    expect(seen.current![0]).toBeNull();
    expect(seen.current![2].failed).toBe(true);
  });

  it('a loaded balance is shown and clears a failure', async () => {
    jest.mocked(getCreditBalanceApi).mockResolvedValue(4);
    const seen = renderBalance();
    await settle();
    expect(seen.current![0]).toBe(4);
    expect(seen.current![2].failed).toBe(false);
  });
});
