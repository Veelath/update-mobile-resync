// The picture at the top of "Pairings" (design "5 · Report", the website's PairingsSummary), from the scan's own pairs only:
// how many pairs were checked, which ones do not match and what they cost, which ones line up, and what could not be checked.
import type { BackendScanResult, ManuscriptFlowPair } from './scans';
import { pairCosts } from './traceability';
import { sectionDisplayName } from './report';

export interface PairingProblem { order: number; a: string; b: string; points: number; }

export interface PairingSummary {
  /** Pairs with an overall score: the ones that were checked. */
  checked: number;
  /** Pairs that do not match, in the paper's order, with the whole points each one cost. */
  problems: PairingProblem[];
  /** Pairs that were checked and line up. */
  aligned: { order: number; a: string; b: string }[];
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
