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

export interface CheckCount {
  items: number;
  passed: number;
  credit?: number; // points earned (full plus part); older scans don't send it
}

export interface DimensionBreakdown extends Partial<CheckCount> {
  score?: number | null; // 0 to 100
  flow?: CheckCount;
  cross?: CheckCount;
  failures?: { order: number; credit?: number }[]; // the section pairs that missed this check; credit under 1 means it lost points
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
  dimension_breakdown?: Record<string, DimensionBreakdown> | null;
  score_breakdown?: {
    band?: string;
    dimensions?: Record<string, number | null>; // 0 to 1
    dimension_breakdown?: Record<string, DimensionBreakdown> | null;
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
    kind?: 'edit' | 'add'; // add: a linking sentence to put in, not a change to an existing one
    placement?: 'start' | 'end' | null; // for add: where the sentence goes in its section
    original_sentence?: string | null;
    issue?: string;
    recommended_revision: string;
    recommendation_priority: 'High' | 'Medium' | 'Low';
  }[];
  manuscript_flow?: { order: number; section_a: string; section_b: string; severity?: string | null; scores?: { overall_coherence?: number | null }; explanation?: { link_summary?: string | null; highlighted_inconsistencies?: { what?: string | null }[] } | null }[];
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
