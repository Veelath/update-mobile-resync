export interface ScanItem {
  id: string;
  title: string;
  status: string;
  date: string;
  score: number;
  url: string;
  isGoogleDoc?: boolean;
  versionName?: string;
  heavy?: boolean;
  unlocked?: boolean; // false while only the free preview is available; older scans have no flag and stay open
  result?: BackendScanResult;
  creditsRemaining?: number | null;
}

export type DimensionName = 'context_alignment' | 'operational_alignment' | 'evidence_consistency' | 'logical_support';

export interface CheckCount {
  items: number;
  passed: number;
  credit?: number; // points earned (full plus part); older scans don't send it
  pairs?: number; // far-apart checks: how many pairs were compared
  groups?: number; // far-apart checks: how many role groups they make (each group is one check)
}

/** One failed check: a pair of sections that did not pass a category. */
export interface DimensionFailure {
  order?: number | null;
  section_a?: string;
  section_b?: string;
  reason?: 'contradiction' | 'loose_link' | 'estimate';
  rule?: string; // the scoring rule that decided the points
  severity?: 'Critical' | 'Moderate' | 'Minor' | null;
  rating?: number;
  credit?: number; // points this check earned out of 1; under 1 means it lost points
  kind?: 'flow' | 'cross';
}

/** What one problem cost its area. 'Missing link' since scoring-2026-11-30.3. */
export interface DimensionDeduction { order: number | null; section_a: string; section_b: string; severity: 'Critical' | 'Moderate' | 'Minor' | 'Missing link' | 'Weak link'; points: number }

export interface CheckPoints { perfect: number; partial: number; zero: number; earned: number; total: number }

/** One area's entry in dimension_breakdown. `score` is 0 to 100, or 'N/A' when the area does not apply. Older reports lack the newer fields. */
export interface DimensionEntry extends Partial<CheckCount> {
  score?: number | 'N/A' | null;
  /** The area's unrounded score (scoring-2026-12-01.3); `score` is the whole number shown. */
  exact?: number;
  halves?: boolean;
  flow?: CheckCount;
  cross?: CheckCount;
  points?: CheckPoints;
  /** 'fixed_cost' = 100 minus a fixed cost per problem (scoring-2026-11-30); 'points_over_checks' = points earned / checks counted. */
  basis?: 'balanced' | 'flow_only' | 'chapters_only' | 'points_over_checks' | 'fixed_cost' | 'severity_penalty' | null;
  limited?: boolean;
  /** Checks that rest on the model's rating alone because the AI review did not finish. */
  estimated?: number;
  failures?: DimensionFailure[];
  /** Why the area does not apply, e.g. "Not applicable: no numerical data". */
  na_reason?: string;
  baseline?: number | null;
  /** Points taken off the area in total. */
  penalty?: number;
  issues?: number;
  pairs?: number;
  deductions?: DimensionDeduction[];
}

/** The four areas by name (keys are DimensionName in every current report). */
export type DimensionBreakdown = Record<string, DimensionEntry>;

/** How one check (a pair judged for one category) earned its point. See docs/SCORING.md in the backend. */
export interface TraceCheck {
  status: 'evaluated' | 'ai_failed' | 'not_applicable' | 'insufficient_evidence' | 'same_issue';
  rule: string;
  credit: number | null;
  severity?: 'Critical' | 'Moderate' | 'Minor' | null;
  rating?: number | null;
  kind?: 'flow' | 'cross';
  counted: boolean;
  /** Far-apart pairs: the role group this check belongs to, and the pair that represents the group when it is not this one. */
  group?: string;
  group_size?: number;
  represented_by?: string;
  category_points?: number;
  category_points_lost?: number;
  overall_points_lost?: number;
}

export interface ComparedPassage { section: string; part: 'start' | 'end'; text: string | null; paragraph_start: number | null; paragraph_end: number | null; char_start: number | null; char_end: number | null }

export interface SubjectCheck { first_ai: string; topic_overlap: { section_a: number | null; section_b: number | null }; off_topic_below: number; words_agree: boolean; second_ai: string | null; accepted: boolean; reason?: string }

/** The overall score cap: a Critical finding caps it at 69, a Moderate one at 84. */
export interface ScoreCap { score: number; uncapped: number; applied: boolean; grade: 'Critical' | 'Moderate' | null; ceiling: number | null; band: string | null; pairs: string[]; note: string }

/** One pairing in the ledger of a report made with one Overall Score (scoring-2026-12-15 and later). The categories only label the pairing. */
export type LedgerResult = 'aligned' | 'problem' | 'duplicate' | 'held' | 'not_evaluated' | 'not_selected' | 'outside_lists';
export interface LedgerRow {
  /** A Whole-Manuscript Cross-Check: a pair on no scored list, read for contradictions (marked from 2026-12-17). */
  cross_check?: boolean;
  /** The AI answered for this pairing (older reports do not say). */
  reviewed?: boolean;
  order: number | null; section_a: string; section_b: string;
  categories: string[]; charged: string | null;
  basis: { kind: 'literature' | 'design-decision'; sources?: string[]; strength?: string | null };
  /** Why the pairing was compared, and the quoted sentences behind a problem (empty on a locked report: the server withholds them). */
  why?: string;
  evidence?: { section: string; quote: string }[];
  result: LedgerResult; severity: 'Critical' | 'Moderate' | 'Minor' | null; points: number;
  /** Both quoted sentences of a problem are inside this one section (the pairing is named after it). */
  within?: string;
}

export interface ScoringInfo {
  scoring_version: string;
  /** One row per pairing the score looked at. Missing in reports made before one Overall Score. */
  ledger?: LedgerRow[];
  /** Nothing could be scored: show "No score", never the 0 in overall_coherence_score. */
  no_score?: boolean;
  /** The Overall Score's coverage (backend services/overall_score.coverage): listed pairings the server could not evaluate, and its notes. */
  coverage?: { state?: string; eligible?: number; evaluated?: number; aligned?: number; problems?: number; not_evaluated?: number; not_selected?: number; outside_lists?: number; points_lost?: number; notes?: string[] };
  severity_rulebook?: Record<string, string>;
  check_rules?: Record<string, string>;
  check_statuses?: Record<string, string>;
  status_counts?: Record<string, number>;
  grouped_checks?: number;
  not_applicable_categories?: Record<string, string>;
  limitations?: string[];
  score_cap?: ScoreCap;
  caps?: { grade: string; ceiling: number; band: string }[];
  formula?: string;
}

export interface ObjectiveAim { kind: 'general' | 'abstract' | 'specific'; number: string | null; text: string; section: string; terms: string[]; found: { methods: boolean | null; results: boolean | null; conclusion: boolean | null }; answered: boolean | null }
export interface ObjectiveTrace { aims: ObjectiveAim[]; sections: { methods: string[]; results: string[]; conclusion: string[] } }

export interface PairingInfo {
  /** The sentence stating the paper's general objective and the section it is in. */
  general_objective?: { section: string; sentence: string } | null;
  /** Every stated aim and where its key terms were found. Missing in older reports. */
  objective_trace?: ObjectiveTrace;
  rules_version?: string;
  chosen_by?: string;
  neighbour_rule?: string;
  cross_section_rule?: string;
  cross_section_grouping?: string;
  cross_section_pairs?: { roles: string[]; checks: string }[];
  compared_text?: string;
  sections_compared?: { name: string; role: string }[];
  excluded_sections?: { name: string; reason: string }[];
  pairs_compared?: number;
  pairs_by_type?: Record<string, number>;
  pairs_not_compared?: { section_a: string; section_b: string; reason: string }[];
  user_changes?: { added: string[][]; removed: string[][]; notes: string[]; warnings: string[] };
  [key: string]: unknown;
}

/** One section pair of the manuscript flow: its scores, its verdict and, in current reports, the trace of its points. */
export interface ManuscriptFlowPair {
  order: number;
  section_a: string;
  section_b: string;
  pair_weight?: number | null;
  pair_score?: number | null;
  numeric_applicable?: boolean;
  severity?: 'Critical' | 'Moderate' | 'Minor' | 'None' | null;
  /** The grade of the AI's quoted sentences when they are all supporting text: nothing is charged (scoring-2026-12-01.3). */
  advice_filtered?: 'Critical' | 'Moderate' | 'Minor' | null;
  index_a?: number;
  index_b?: number;
  /** false for a pair of sections that are not neighbors (a cross-chapter check) */
  adjacent?: boolean;
  failed_dimension?: 'objectives_alignment' | 'methodology_fit' | 'numeric_consistency' | 'claim_support' | 'none' | null;
  scores?: Partial<Record<'objectives_alignment' | 'methodology_fit' | 'numeric_consistency' | 'claim_support' | 'overall_coherence', number | null>>;
  skipped_reason?: string | null;
  culprit_sentences?: { section_a: { sentence: string; delta: number }[]; section_b: { sentence: string; delta: number }[] };
  explanation?: {
    coherence_scores?: { overall: number; objectives: number; methodology: number; numeric: number; claims: number };
    link_summary?: string;
    comparison?: { a_says?: string; b_says?: string };
    highlighted_inconsistencies?: { section: string; quote: string; what: string; why: string }[];
    recommendations?: { section: string; original_sentence: string | null; recommended_revision: string }[];
    reference_list?: { section: string; sentence: string }[];
    severity_rule?: string;
  } | null;
  /** Why the pair was compared, what it checks, the exact text compared and the AI review. */
  pair_id?: string;
  pair_type?: 'neighbour' | 'cross_section' | 'user' | 'whole_paper';
  pair_reason?: string;
  relationship_checked?: string;
  roles?: { section_a: string; section_b: string };
  compared_passages?: { section_a: ComparedPassage; section_b: ComparedPassage };
  ai_review?: { reviewed: boolean; reason: string };
  user_modified?: 'included' | null;
  /** Every category's check, and what the pair cost the overall score. */
  score_trace?: { checks: Partial<Record<DimensionName, TraceCheck>>; points_lost: number };
  figures_in_sections?: boolean;
  subject_check?: SubjectCheck;
}

export interface BackendScanResult {
  analysis_run_id: string;
  manuscript_title?: string | null;
  doc_url?: string | null;
  overall_coherence_score: number;
  sections_analyzed: string[];
  ai_synthesis?: { review_status?: { status?: string; reason?: string; analysis?: string; unreviewed?: number; whole_paper_check?: 'ran' | 'partial' | 'failed' | 'skipped'; whole_paper_note?: string; whole_paper?: { chunks_total?: number; chunks_read?: number; compare?: unknown; confirm?: unknown } } };
  display_counts?: { recommendations?: number; all_clear?: number; citations?: number };
  access?: {
    unlocked: boolean;
    unlock_cost?: number;
    first_free?: boolean;
    locked_counts: { sections: number; citations: number; recommendations: number; all_clear?: number };
  };
  dimension_breakdown?: DimensionBreakdown | null;
  /** How the pairs were chosen (Phase 1) and how the points were given (Phase 2). Missing in older reports. */
  pairing?: PairingInfo;
  /** The scoring rules the report was made with, its cap and its formula. Missing in older reports. */
  scoring?: ScoringInfo;
  score_breakdown?: {
    band?: string;
    dimensions?: Record<string, number | null>; // 0 to 1
    dimension_breakdown?: DimensionBreakdown | null;
  };
  citations?: {
    citation_raw_reference_text: string;
    citation_is_accessible: boolean;
    display_status?: 'accessible' | 'inaccessible' | 'no_link';
    citation_primary_link?: string | null;
  }[];
  recommendations?: {
    recommendation_id: string;
    section?: string;
    section_a: string;
    section_b: string;
    pair_order?: number;
    kind?: 'edit' | 'add' | 'note'; // add: a linking sentence to put in, not a change to an existing one; note: an instruction, not a sentence to paste
    placement?: 'start' | 'end' | null; // for add: where the sentence goes in its section
    original_sentence?: string | null;
    issue?: string;
    /** Where the finding came from: a named fixed rule, or the AI review of the two parts. Missing in older reports. */
    found_by?: string;
    /** For a linking sentence to add: the prose sentence it goes right after ("end") or right before ("start"). */
    anchor_sentence?: string;
    recommended_revision: string;
    reason?: string;
    recommendation_priority: 'High' | 'Medium' | 'Low';
  }[];
  manuscript_flow?: ManuscriptFlowPair[];
  /** Contradictions confirmed with a quote: what the two parts say and why it matters. */
  inconsistencies?: { pair_order?: number; section_a: string; section_b: string; explanation_what?: string; explanation_why?: string }[];
  manuscript_sections?: { name: string; text: string | null; blocks?: unknown[] }[];
  credits_remaining?: number | null;
  rescan_unchanged?: boolean;
}

export const INITIAL_SCANS: ScanItem[] = [
  {
    id: 'novel_v3',
    title: 'Novel Draft - Chapter 1',
    status: 'Final review',
    date: 'Jul 2, 2026',
    score: 92,
    url: 'chapter1',
    versionName: 'v3',
    heavy: false,
  },
  {
    id: 'novel_v2',
    title: 'Novel Draft - Chapter 1',
    status: 'Revision 1',
    date: 'Jun 28, 2026',
    score: 78,
    url: 'chapter1',
    versionName: 'v2',
    heavy: true,
  },
  {
    id: 'novel_v1',
    title: 'Novel Draft - Chapter 1',
    status: 'Initial scan',
    date: 'Jun 20, 2026',
    score: 54,
    url: 'chapter1',
    versionName: 'v1',
    heavy: true,
  },
  {
    id: 's2',
    title: 'Capstone_Final_v3.docx',
    status: 'Revision',
    date: 'Jun 30, 2026',
    score: 74,
    url: 'capstone',
    heavy: false,
  },
  {
    id: 's3',
    title: 'Creative Writing Essay',
    status: 'Draft',
    date: 'Jun 24, 2026',
    score: 54,
    url: 'essay',
    heavy: true,
  },
  {
    id: 's4',
    title: 'Manuscript Draft Redux',
    status: 'Final',
    date: 'Jun 18, 2026',
    score: 92,
    url: 'redux',
    heavy: false,
  },
  {
    id: 's5',
    title: 'Poetry Anthology',
    status: 'Draft',
    date: 'Jun 9, 2026',
    score: 45,
    url: 'poetry',
    heavy: true,
  },
];
