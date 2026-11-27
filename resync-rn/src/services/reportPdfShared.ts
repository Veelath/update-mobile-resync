// The small pieces the report PDF takes from the website's code (src/lib/reportPdf.ts, clearPairs.ts, helpers.ts, ScoreExplainer.tsx),
// kept here so the PDF is drawn by the same rules on the phone. The result shape is the one the backend sends to both apps.
import { usablePair } from '../data/report';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type DimensionName = 'context_alignment' | 'operational_alignment' | 'evidence_consistency' | 'logical_support';
export type Severity = 'Critical' | 'Moderate' | 'Minor' | 'None';

/** One half of a category: the flow between neighbours or the cross-section checks. */
export interface DimensionHalf { items: number; passed: number; credit?: number }
export interface DimensionEntry {
  score: number | 'N/A';
  flow?: DimensionHalf;
  cross?: DimensionHalf;
  failures?: { order?: number | null; section_a?: string; section_b?: string; credit?: number | null }[];
}
export type DimensionBreakdown = Partial<Record<DimensionName, DimensionEntry>>;

export interface ManuscriptFlowPair {
  order: number;
  section_a: string;
  section_b: string;
  adjacent?: boolean;
  numeric_applicable?: boolean;
  severity?: Severity | null;
  failed_dimension?: string | null;
  scores: { objectives_alignment?: number | null; methodology_fit?: number | null; claim_support?: number | null; numeric_consistency?: number | null; overall_coherence?: number | null };
  explanation?: { link_summary?: string; highlighted_inconsistencies?: { what?: string }[] } | null;
}

export interface PdfRecommendation {
  kind?: string;
  section?: string | null;
  section_b?: string;
  issue?: string;
  placement?: string;
  original_sentence?: string | null;
  recommended_revision: string;
  pair_order?: number;
}

export interface PdfInconsistency {
  pair_order?: number;
  section_a: string;
  section_b: string;
  explanation_what: string;
  explanation_why: string;
  evidence_quotes: { section: string; text: string }[];
}

export interface PdfSection {
  name: string;
  display_name?: string | null;
  text?: string | null;
  blocks?: ({ type: 'paragraph'; text: string } | { type: 'table'; rows: string[][] })[] | null;
}

/** The part of the scan result the report PDF reads; the backend sends the same result to the website and the phone. */
export interface V7ScanResponse {
  overall_coherence_score: number;
  score_breakdown: { band: string; dimension_breakdown?: DimensionBreakdown };
  dimension_breakdown?: DimensionBreakdown;
  ai_synthesis?: { review_status?: { unreviewed?: number } } | null;
  sections_analyzed: string[];
  manuscript_flow: ManuscriptFlowPair[];
  recommendations: PdfRecommendation[];
  inconsistencies: PdfInconsistency[];
  manuscript_sections?: PdfSection[];
  access?: { locked_counts: { citations: number } };
}

/** What the report calls the two kinds of checks of each category (the website's ScoreExplainer names). */
export const GROUP_NAMES: Record<DimensionName, { flow: string; cross: string }> = {
  context_alignment: { flow: 'Transitions', cross: 'Cross-Sections' },
  operational_alignment: { flow: 'Method flow', cross: 'Method match' },
  logical_support: { flow: 'Reasoning flow', cross: 'Claim backing' },
  evidence_consistency: { flow: 'Number carry-over', cross: 'Number match' },
};

const DIMENSION_LABELS: Record<string, string> = {
  objectives_alignment: 'context alignment', methodology_fit: 'operational alignment',
  numeric_consistency: 'evidence consistency', claim_support: 'logical support',
};

/** Text for a person: internal check names become their report names, and markdown marks are removed. */
export function plainText(value: string | null | undefined): string {
  return (value || '')
    .replace(/\b(objectives_alignment|methodology_fit|numeric_consistency|claim_support)\b/g, key => DIMENSION_LABELS[key])
    .replace(/\*\*|`|\*/g, '')
    .replace(/^\s*#{1,6}\s*/gm, '')
    .trim();
}

const LABELS = { context_alignment: 'Context Alignment', operational_alignment: 'Operational Alignment', evidence_consistency: 'Evidence Consistency', logical_support: 'Logical Support' } as const;

/**
 * Splits the reviewed pairs that have no advice into the clear ones and the small ones: a small one lost points in some category.
 * The same rules as the website's clearPairs.
 */
export function clearPairs(pairs: ManuscriptFlowPair[], hasAdvice: (order: number) => boolean, sections: PdfSection[] = [], breakdown?: DimensionBreakdown) {
  const hasFailures = breakdown && Object.values(breakdown).some(entry => Array.isArray(entry?.failures));
  const clear: ManuscriptFlowPair[] = [];
  const small: { pair: ManuscriptFlowPair; categories: string[] }[] = [];
  for (const pair of pairs) {
    if (!usablePair(pair as any, sections as any) || pair.scores?.overall_coherence == null || hasAdvice(pair.order)) continue;
    const categories = hasFailures
      ? (Object.keys(LABELS) as (keyof typeof LABELS)[]).filter(key => breakdown?.[key]?.failures?.some(failure =>
        (failure.order != null ? failure.order === pair.order : failure.section_a === pair.section_a && failure.section_b === pair.section_b)
        && (failure.credit == null || failure.credit < 1))).map(key => LABELS[key])
      : [];
    if (categories.length) small.push({ pair, categories });
    else if (hasFailures || pair.severity === 'None') clear.push(pair);
  }
  return { clear, small };
}
