// The picture at the top of "Pairings" (design "5 · Report", the website's PairingsSummary), from the scan's own pairs only:
// how many pairs were checked, which ones do not match and what they cost, which ones line up, and what could not be checked.
import type { BackendScanResult, LedgerRow, ManuscriptFlowPair } from './scans';
import { pairCosts } from './traceability';
import { sectionDisplayName } from './report';
import { deductionsOf, ledgerOf } from './ledger';

export interface PairingProblem { order: number; a: string; b: string; points: number; within?: string; }

export interface PairingSummary {
  /** Pairs with an overall score: the ones that were checked. */
  checked: number;
  /** Pairs that do not match, in the paper's order, with the whole points each one cost. */
  problems: PairingProblem[];
  /** Pairs that were checked and line up. */
  aligned: { order: number; a: string; b: string; within?: string }[];
  /** Pairs in the scan that got no score (could not be checked). */
  unchecked: number;
  /** True when the paper has sections but none is an abstract, so its pairs were not checked. */
  noAbstract: boolean;
}

const isProblem = (pair: ManuscriptFlowPair) => pair.severity === 'Critical' || pair.severity === 'Moderate' || pair.severity === 'Minor';

export function pairingSummary(result: BackendScanResult): PairingSummary {
  const flow = result.manuscript_flow ?? [];
  const sections = result.manuscript_sections ?? [];
  const breakdown = result.dimension_breakdown ?? result.score_breakdown?.dimension_breakdown ?? undefined;
  const name = (value: string) => sectionDisplayName(value, sections);
  const ledger = ledgerOf(result);
  if (ledger) {
    // One Overall Score: every number is the ledger's (a problem costs its row's points, never a per-area share)
    const listed = ledger.filter((row) => row.order !== null);
    const label = (row: LedgerRow) => ({ order: row.order!, a: name(row.section_a), b: name(row.section_b), within: row.within ? name(row.within) : undefined });
    return {
      // Every pair the AI answered for, as the two lists below show them (the ones no published source asks about included)
      checked: listed.filter((row) => row.result === 'aligned' || row.result === 'problem' || row.result === 'duplicate' || (row.result === 'outside_lists' && row.reviewed !== false)).length,
      problems: deductionsOf(listed).map((row) => ({ ...label(row), points: row.points })),
      aligned: listed.filter((row) => row.result === 'aligned' || (row.result === 'outside_lists' && row.reviewed !== false)).map(label),
      unchecked: listed.filter((row) => row.result === 'not_evaluated').length,
      noAbstract: sections.length > 0 && !sections.some((section) => /abstract/i.test(section.name)),
    };
  }
  const checked = flow.filter((pair) => pair.scores?.overall_coherence != null);
  const label = (pair: ManuscriptFlowPair) => ({ order: pair.order, a: name(pair.section_a), b: name(pair.section_b) });
  return {
    checked: checked.length,
    problems: checked.filter(isProblem).map((pair) => ({
      ...label(pair),
      points: pairCosts(pair, flow, breakdown).reduce((sum, cost) => sum + cost.points, 0),
    })),
    aligned: checked.filter((pair) => !isProblem(pair)).map(label),
    unchecked: flow.filter((pair) => pair.scores?.overall_coherence == null).length,
    noAbstract: sections.length > 0 && !sections.some((section) => /abstract/i.test(section.name)),
  };
}
