import type { BackendScanResult, CheckCount, DimensionEntry, ManuscriptFlowPair } from './scans';
import { costText, lostText, missingLinkPoints, pairCosts, weakAreas, wholePercent } from './traceability';
import { breakdownFor, inScore, ledgerCost, ledgerOf } from './ledger';
import { quotesTable, tableTexts } from '../services/tableContent';

export interface Finding {
  id: string;
  kind: 'Issue' | 'Strength';
  color: string;
  link: string;
  title: string;
  description: string;
  fix: string;
  severity?: 'High' | 'Medium' | 'Low';
}

export interface SectionScore {
  id: string;
  label: string;
  score: number;
}

export const SAMPLE_FINDINGS: Record<string, Finding> = {
  f1: {
    id: 'f1',
    kind: 'Issue',
    color: '#F43F5E',
    link: 'Objectives ↔ Methodology',
    title: "Social support isn't measured",
    description: 'The Abstract names social support as a variable, but the Methodology lists no instrument for it.',
    fix: 'Add the support scale you used to Section 3, or drop the variable from the Abstract.',
    severity: 'High',
  },
  f2: {
    id: 'f2',
    kind: 'Strength',
    color: '#10B981',
    link: 'Methodology ↔ Findings',
    title: 'Claim matches the results',
    description: 'Workload and recovery time are reported as significant predictors in Chapter 4, so this statement is supported.',
    fix: 'No change needed. Keep the wording consistent with Table 4.2.',
  },
  f3: {
    id: 'f3',
    kind: 'Issue',
    color: '#F43F5E',
    link: 'Objectives ↔ Conclusion',
    title: 'Conclusion goes beyond the study',
    description: '"All STEM programs" generalises past your sample of three universities and isn\'t one of your objectives.',
    fix: 'Limit the recommendation to the institutions studied, or tie it to a stated objective.',
    severity: 'High',
  },
};

export const SECTIONS_SCORES: SectionScore[] = [
  { id: 's1', label: 'Executive synthesis', score: 74 },
  { id: 's2', label: 'Research objectives', score: 68 },
  { id: 's3', label: 'Methodology', score: 87 },
  { id: 's4', label: 'Findings & discussion', score: 72 },
  { id: 's5', label: 'Conclusion', score: 61 },
];

/** Sample scan result: the app has no analysis backend yet, so every report renders this. */
export const SAMPLE_REPORT_TITLE = 'UNIHUBChapter12';

export interface ScoreCategory {
  id: string;
  name: string;
  color: string;
  desc: string;
  correct?: number; // correct and total are unset when the category doesn't apply to this paper
  total?: number;
  percent?: number; // the backend's own score, which weighs the checks instead of just counting them
  flow?: CheckCount;
  cross?: CheckCount;
  groups?: string[]; // names of the flow and cross checks
  /** Live reports only: the one line under the area's card (the website's cardLine). Undefined for the built-in sample. */
  cardLine?: string | null;
  naCaption?: string;
  naNote?: string;
}

export const SCORE_CATEGORIES: ScoreCategory[] = [
  { id: 'context', name: 'Context Alignment', color: '#F5A524', desc: 'How well each section leads into the next.', correct: 5, total: 7 },
  { id: 'operational', name: 'Operational Alignment', color: '#10B981', desc: 'How well the methods match the stated objectives.', correct: 4, total: 7 },
  { id: 'logical', name: 'Logical Support', color: '#F43F5E', desc: 'How well statements are backed up by the surrounding text.', correct: 4, total: 7 },
  {
    id: 'evidence',
    name: 'Evidence Consistency',
    color: '#C4C2DA',
    desc: 'How well numbers and claims agree across chapters.',
    naCaption: 'No figures to compare',
    naNote: 'Needs figures or numeric claims to compare. None were found in this paper.',
  },
];

export interface CheckGroup {
  label: string;
  count: CheckCount;
  percent?: number; // 0 to 100, known when the backend sent points or the category score pins it down
}

/** Splits a category into its checks. A check's share is exact when it has credit or full marks; the other is what the category score leaves over. */
export const categoryGroups = (c: ScoreCategory): CheckGroup[] => {
  const overall = c.total === undefined ? undefined : { passed: c.correct ?? 0, items: c.total };
  const [flowLabel = 'Flow between neighboring sections', crossLabel = 'Chapters that should agree'] = c.groups ?? [];
  const known = (n: CheckCount) => (n.credit !== undefined ? (n.credit / n.items) * 100 : n.passed === n.items ? 100 : undefined);
  const groups: CheckGroup[] = [
    { label: flowLabel, count: c.flow ?? overall },
    { label: crossLabel, count: c.cross ?? overall },
  ]
    .filter((r): r is { label: string; count: CheckCount } => !!r.count && r.count.items > 0)
    .map((r) => ({ ...r, percent: known(r.count) }));
  const total = c.percent;
  if (total === undefined) return groups;
  if (groups.length === 1) groups[0].percent = total;
  else if (groups.length === 2 && c.flow && c.cross) {
    const [a, b] = groups;
    const rest = (other: number) => Math.min(100, Math.max(0, 2 * total - other));
    if (a.percent !== undefined && b.percent === undefined) b.percent = rest(a.percent);
    else if (b.percent !== undefined && a.percent === undefined) a.percent = rest(b.percent);
  }
  return groups;
};

export const categoryPercent = (c: ScoreCategory) =>
  c.percent ?? (c.correct === undefined || !c.total ? null : (c.correct / c.total) * 100);

const LIVE_CATEGORIES: Record<string, Pick<ScoreCategory, 'name' | 'color' | 'desc' | 'groups'>> = {
  context_alignment: { name: 'Context Alignment', color: '#F5A524', desc: 'How well the text stays aligned with the purpose and context the paper sets up.', groups: ['Transitions', 'Cross-Sections'] },
  operational_alignment: { name: 'Operational Alignment', color: '#10B981', desc: 'How well how the work was done matches the rest of the paper.', groups: ['Method flow', 'Method match'] },
  logical_support: { name: 'Logical Support', color: '#F43F5E', desc: 'How well statements are backed up by the surrounding text.', groups: ['Reasoning flow', 'Claim backing'] },
  evidence_consistency: { name: 'Evidence Consistency', color: '#6D4DF6', desc: 'How well numbers and data agree across the paper.', groups: ['Number carry-over'] },
  // Older scans only report these four 0 to 1 averages
  objectives_alignment: { name: 'Objectives Alignment', color: '#F5A524', desc: 'How well the research objectives align across sections.' },
  methodology_fit: { name: 'Methodology Fit', color: '#10B981', desc: 'How well the methods support the stated objectives.' },
  claim_support: { name: 'Claim Support', color: '#F43F5E', desc: 'How well claims are supported by the manuscript.' },
  numeric_consistency: { name: 'Numeric Consistency', color: '#C4C2DA', desc: 'How consistently numeric claims agree.' },
};

const liveCategoryMeta = (id: string) => ({
  id,
  ...(LIVE_CATEGORIES[id] ?? { name: id.replace(/_/g, ' '), color: '#2B25C8', desc: 'Backend score dimension.' }),
});

/** The one line under an area's card, as the website words it: how many problems were found in the area. Null when the area has no counts. */
export const areaCardLine = (entry: DimensionEntry): string | null => {
  if (entry.items == null || entry.passed == null) return null;
  const found = entry.deductions?.length || (entry.failures ?? []).filter((failure) => failure.reason === 'contradiction').length || 0;
  return `${found} ${found === 1 ? 'problem' : 'problems'} found`;
};

/** Turns a scan's score breakdown into report cards, preferring the per-check counts when the scan has them. */
export const liveScoreCategories = (breakdown: BackendScanResult['score_breakdown']): ScoreCategory[] => {
  const detailed = breakdown?.dimension_breakdown;
  if (detailed && Object.keys(detailed).length) {
    const known = Object.keys(LIVE_CATEGORIES);
    return Object.entries(detailed)
      .sort(([a], [b]) => known.indexOf(a) - known.indexOf(b))
      .map(([id, d]) =>
        typeof d.score === 'number'
          ? { ...liveCategoryMeta(id), percent: d.score, correct: d.passed, total: d.items, flow: d.flow, cross: d.cross, cardLine: areaCardLine(d) }
          : { ...liveCategoryMeta(id), naCaption: 'Not enough to compare', naNote: 'This paper has nothing for this check to compare.' },
      );
  }
  const dimensions = breakdown?.dimensions;
  if (!dimensions) return [];
  return (Object.entries({ context_alignment: 'objectives_alignment', operational_alignment: 'methodology_fit', logical_support: 'claim_support', evidence_consistency: 'numeric_consistency' }) as [string, string][])
    .map(([id, key]) => typeof dimensions[key] === 'number'
      ? { ...liveCategoryMeta(id), percent: Math.round(dimensions[key]! * 100) }
      : { ...liveCategoryMeta(id), naCaption: 'Not enough to compare', naNote: 'This paper has nothing for this check to compare.' });
};

/** Average of the categories that apply, rounded up. */
export const overallScore = (categories: ScoreCategory[]) => {
  const scores = categories.map(categoryPercent).filter((s): s is number => s !== null);
  return Math.ceil(scores.reduce((a, b) => a + b, 0) / scores.length);
};

const titleCase = (name: string) => name.replace(/\b([a-z])/g, (_, c: string) => c.toUpperCase());

const sectionIndex = (names: string[], name: string) => {
  const normalize = (value: string) => value.trim().replace(/^(?:(?:chapter|part|section)\s+)?(?:\d+(?:\.\d+)*|[ivxlcdm]+)(?:[\s:.)\-\u2013\u2014]+|$)/i, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
  const exact = names.map((value, i) => value.trim().toLowerCase() === name.trim().toLowerCase() ? i : -1).filter((i) => i >= 0);
  if (exact.length) return exact.length === 1 ? exact[0] : -1;
  const target = normalize(name);
  const matches = names.map((value, i) => target && normalize(value) === target ? i : -1).filter((i) => i >= 0);
  return matches.length === 1 ? matches[0] : -1;
};

export const usablePair = (pair: NonNullable<BackendScanResult['manuscript_flow']>[number], sections: NonNullable<BackendScanResult['manuscript_sections']> = []) => {
  const { section_a: a, section_b: b } = pair;
  const indices = [a, b].map((name) => sectionIndex(sections.map((section) => section.name), name));
  if (!a.trim() || !b.trim() || sectionIndex([a], b) === 0 || (indices[0] >= 0 && indices[0] === indices[1])) return false;
  const toc = (name: string, text: string) => /^chapter\b/i.test(name.trim()) && /(?:\.{2,}|\s{2,})\s*\d+\s*$/m.test(text);
  if ([a, b].some((name) => toc(name, name))) return false;
  return indices.every((index) => {
    if (index < 0) return true;
    const section = sections[index];
    if (typeof section.text === 'string' && !section.text.trim() && !section.blocks?.length) return false;
    return !toc(section.name, `${section.name}\n${section.text ?? ''}`);
  });
};

export const hasRevision = (text: string) => !!text.replace(/\*\*|`|\*/g, '').replace(/^\s*#{1,6}\s*/gm, '').replace(/^\s*(?:[-+]\s+|\d+[.)]\s+)/gm, '').trim();

export const liveFlowSummary = (result?: BackendScanResult) => {
  const advice = new Set((result?.recommendations ?? []).filter((r) => hasRevision(r.recommended_revision ?? '')).map((r) => r.pair_order));
  const pairs = (result?.manuscript_flow ?? []).filter((p) => usablePair(p, result?.manuscript_sections) && p.scores?.overall_coherence != null);
  const issues = pairs.filter((p) => p.severity !== null && advice.has(p.order));
  const allClear = pairs.filter((p) => p.severity === 'None' && !advice.has(p.order)).map((p) => ({ from: titleCase(p.section_a), to: titleCase(p.section_b) }));
  return { issues: issues.length, allClear };
};

export interface ReportRecommendation {
  id: string;
  pairOrder?: number;
  tag: string;
  category: string;
  title: string;
  from: string;
  to: string;
  why: string;
  where: string;
  action: string;
  sentences: string;
  highlight: string; // exact passage of the manuscript this finding points at
}

export const RECOMMENDATIONS: ReportRecommendation[] = [
  {
    id: 'r1',
    tag: 'Quick fix · add 2 sentences',
    category: 'Operational Alignment',
    title: 'Connect your Introduction to your Rationale Of The Study',
    from: 'Introduction',
    to: 'Rationale Of The Study',
    why: 'These two parts sit side by side with nothing joining them, so a reader may feel a sudden jump. Two short sentences can fix that.',
    where: 'end of the Introduction',
    action: 'Add these 2 sentences',
    sentences:
      'Students who cannot easily find or resell used items spend more than they need to and throw away items that others could use. This is why the study proposes a campus marketplace application, which is explained in the Rationale of the Study.',
    highlight: 'which leaves readers unsure why the study is needed.',
  },
  {
    id: 'r2',
    tag: 'Quick fix · add 1 sentence',
    category: 'Context Alignment',
    title: 'Lead your Rationale into your Statement of the Problem',
    from: 'Rationale Of The Study',
    to: 'Statement Of The Problem',
    why: 'The Rationale ends on waste, but the next section opens on building an app, so the reason for your questions is unclear.',
    where: 'end of the Rationale of the Study',
    action: 'Add this sentence',
    sentences: 'These needs lead to the questions this study sets out to answer.',
    highlight: 'how it reduces waste among students.',
  },
  {
    id: 'r3',
    tag: 'Quick fix · add 1 sentence',
    category: 'Operational Alignment',
    title: 'Match your third question to an objective',
    from: 'Statement Of The Problem',
    to: 'Objectives Of The Study',
    why: 'Question 3 asks which features students want, but no objective says how those features will be identified.',
    where: 'start of the specific objectives',
    action: 'Add this sentence',
    sentences: 'The study first identifies the features students need through a short survey.',
    highlight: 'What features would make a campus marketplace useful to them?',
  },
  {
    id: 'r4',
    tag: 'Quick fix · add 1 sentence',
    category: 'Operational Alignment',
    title: 'Say what secure messaging covers',
    from: 'Objectives Of The Study',
    to: 'Scope And Limitations',
    why: 'The objectives promise secure messaging, but the Scope never mentions it, so readers cannot tell whether it is built.',
    where: 'end of the Scope and Limitations',
    action: 'Add this sentence',
    sentences: 'Messaging between buyers and sellers is included and is limited to verified student accounts.',
    highlight: 'to message sellers securely',
  },
  {
    id: 'r5',
    tag: 'Quick fix · add 1 sentence',
    category: 'Logical Support',
    title: 'Back up the claim that trading becomes safer',
    from: 'Objectives Of The Study',
    to: 'Significance Of The Study',
    why: 'The Significance says trading becomes safer, but nothing in your objectives explains what makes it safer.',
    where: 'end of the Significance of the Study',
    action: 'Add this sentence',
    sentences: 'Safety here refers to verified student accounts and designated campus meet-ups.',
    highlight: 'a safer and more organized way of trading',
  },
  {
    id: 'r6',
    tag: 'Quick fix · add 1 sentence',
    category: 'Context Alignment',
    title: 'Reconcile the items your study covers',
    from: 'Introduction',
    to: 'Scope And Limitations',
    why: 'The Introduction mentions gadgets, but the Scope limits the study to school-related items.',
    where: 'end of the Scope and Limitations',
    action: 'Add this sentence',
    sentences: 'Gadgets are included only when they are used for school work.',
    highlight: 'the buying and selling of second-hand school-related items',
  },
  {
    id: 'r7',
    tag: 'Quick fix · add 1 sentence',
    category: 'Logical Support',
    title: 'Use one meaning of circular economy',
    from: 'Introduction',
    to: 'Definition Of Terms',
    why: 'The Introduction ties the term to students, while the definition is general, so its meaning shifts between sections.',
    where: 'end of the Definition of Terms',
    action: 'Add this sentence',
    sentences: 'In this study, the term refers to students reselling and reusing items within the campus.',
    highlight: 'keeping items in use for as long as possible',
  },
  {
    id: 'r8',
    tag: 'Quick fix · add 1 sentence',
    category: 'Logical Support',
    title: 'Tie the literature to your features',
    from: 'Review Of Related Literature',
    to: 'Objectives Of The Study',
    why: 'This passage describes marketplaces in general and never says how it supports the features you plan to build.',
    where: 'end of the first paragraph of Chapter II',
    action: 'Add this sentence',
    sentences: 'These findings support the search and messaging features of UNIHUB.',
    highlight: 'make it easy to compare prices and contact sellers directly',
  },
  {
    id: 'r9',
    tag: 'Quick fix · add 1 sentence',
    category: 'Context Alignment',
    title: 'Link the trust findings to your Rationale',
    from: 'Review Of Related Literature',
    to: 'Rationale Of The Study',
    why: 'Trust is your strongest argument for a campus-only platform, but the Rationale never mentions it.',
    where: 'end of the second paragraph of Chapter II',
    action: 'Add this sentence',
    sentences: 'This supports the Rationale of the Study, which limits UNIHUB to the campus community.',
    highlight: 'increase trust because buyers and sellers belong to the same community',
  },
];

export const ALL_CLEAR_LINKS = [
  { from: 'Rationale Of The Study', to: 'Comparative Matrix Summary' },
  { from: 'Rationale Of The Study', to: 'Suggestion/ Recommendation Generation' },
  { from: 'Rationale Of The Study', to: 'Recommendation' },
  { from: 'Rationale Of The Study', to: 'Conclusion' },
  { from: 'Objectives Of The Study', to: 'Findings' },
  { from: 'Research Methodology', to: 'Findings' },
];

export interface Citation {
  status?: 'accessible' | 'inaccessible' | 'no_link';
  text: string;
  url?: string;
  accessible: boolean;
}

export const CITATIONS: Citation[] = [
  {
    text: 'Beatrice, M., Pilar, E., Ellyza, O., & Abisado, M. (2025). CEBUANER: A new baseline Cebuano named entity recognition model. ResearchGate.',
    url: 'https://www.researchgate.net/publication/389436171_CEBUANER_A_New_Baseline_Cebuano_Named_Entity_Recognition_Model',
    accessible: true,
  },
  { text: 'Bolaños, F., Salatino, A., Osborne, F., & Motta, E. (2024). Artificial intelligence for literature reviews.', accessible: true },
  { text: 'Sample Author, A. (2024). Student resale platforms on campus. Sample Journal of Campus Technology.', url: 'https://example.org/resale-platforms', accessible: true },
  { text: 'Sample Author, B. (2023). Trust between student buyers and sellers. Sample Review of Commerce.', url: 'https://example.org/student-trust', accessible: true },
  { text: 'Sample Author, C. (2023). Second-hand goods and the circular economy. Sample Sustainability Letters.', url: 'https://example.org/circular-economy', accessible: true },
  { text: 'Sample Author, D. (2022). Designing mobile marketplaces. Sample Journal of Interaction.', url: 'https://example.org/mobile-marketplaces', accessible: true },
  { text: 'Sample Author, E. (2022). Agile methods in capstone projects. Sample Computing Education.', url: 'https://example.org/agile-capstone', accessible: true },
  { text: 'Sample Author, F. (2021). Price comparison among young consumers. Sample Consumer Studies.', url: 'https://example.org/price-comparison', accessible: true },
  { text: 'Sample Author, G. (2021). Campus commerce in Philippine universities. Unpublished thesis.', accessible: false },
  { text: 'Sample Author, H. (2020). Peer-to-peer trading behavior. Sample Subscription Journal.', url: 'https://example.org/peer-trading', accessible: false },
];

export interface ManuscriptBlock {
  kind: 'chapter' | 'heading' | 'text';
  text: string;
  section?: string;
  // Formatting read from a Word or Google Doc, so a preview can look like the page. Unset means plain.
  align?: 'center' | 'right' | 'justify';
  bold?: boolean;
  italic?: boolean;
  size?: number; // points
  gap?: boolean; // blank paragraph(s) before this one
}

export const MANUSCRIPT_BLOCKS: ManuscriptBlock[] = [
  { kind: 'chapter', text: 'CHAPTER I · INTRODUCTION' },
  { kind: 'text', text: 'Students on campus often buy, sell and pass on used items such as books, uniforms and gadgets through social media groups, where listings are hard to find and easy to lose.' },
  { kind: 'text', text: 'UNIHUB is a campus marketplace application that lets students list items, search by category and meet on campus. By keeping items in use for longer, it supports a circular economy among students, which leaves readers unsure why the study is needed.' },
  { kind: 'heading', text: 'Rationale of the Study' },
  { kind: 'text', text: 'The rationale explains why a campus marketplace is needed, who benefits from it and how it reduces waste among students.' },
  { kind: 'heading', text: 'Statement of the Problem' },
  { kind: 'text', text: 'This study aims to design and develop a campus marketplace application for students. Specifically, it seeks to answer the following questions: (1) How do students currently buy, sell and exchange used items? (2) What difficulties do they encounter in doing so? (3) What features would make a campus marketplace useful to them?' },
  { kind: 'heading', text: 'Objectives of the Study' },
  { kind: 'text', text: 'The general objective is to develop UNIHUB, a mobile and web application that connects student buyers and sellers within the campus. The specific objectives are to allow students to post listings with photos and prices, to search and filter items by category, to message sellers securely, and to arrange meet-ups at designated campus locations.' },
  { kind: 'heading', text: 'Significance of the Study' },
  { kind: 'text', text: 'The study benefits students who want affordable school items, students who wish to earn from items they no longer use, and the university community, which gains a safer and more organized way of trading. Future researchers may also use its findings as a reference for similar student-centered platforms.' },
  { kind: 'heading', text: 'Scope and Limitations' },
  { kind: 'text', text: 'The study covers currently enrolled students of the university and is limited to the buying and selling of second-hand school-related items. Online payment, delivery services and transactions with people outside the campus are not included in the system.' },
  { kind: 'heading', text: 'Definition of Terms' },
  { kind: 'text', text: 'Listing refers to an item posted by a student for sale. Marketplace refers to the application where listings are displayed and searched. Circular economy refers to the practice of keeping items in use for as long as possible.' },
  { kind: 'chapter', text: 'CHAPTER II · REVIEW OF RELATED LITERATURE' },
  { kind: 'text', text: 'This chapter presents related literature and studies that provide background and support for the present study. Online marketplaces have grown quickly among young consumers because they make it easy to compare prices and contact sellers directly.' },
  { kind: 'text', text: 'Studies on student resale platforms report that trust, convenience and price are the main reasons students choose to buy second-hand items. Campus-based platforms were found to increase trust because buyers and sellers belong to the same community.' },
];

/** Blocks a locked report shows in the clear; everything after them is blurred. */
export const FREE_MANUSCRIPT_BLOCKS = 3;

export const TITLE_PAGE = {
  title: 'UNIHUB: A CAMPUS MARKETPLACE APPLICATION\nFOR STUDENTS',
  lines: [
    'A Capstone Research Proposal\nPresented to the Faculty of the\nCollege of Computer Studies, University of Cebu',
    'In Partial Fulfillment of the Requirements\nfor the Degree of Bachelor of Science in Information Technology',
    'By:\nMaria L. Santos\nDaniel V. Reyes\nAna P. Villanueva\nJose T. Navarro',
    'Mr. Adviser Name\nAdviser',
  ],
};

export const PAPER_SECTIONS = [
  { title: 'Introduction', words: 461 },
  { title: 'Rationale Of The Study', words: 554 },
  { title: 'Objectives Of The Study', words: 167 },
  { title: 'Scope And Limitations Of The Study', words: 981 },
  { title: 'Agile Methodology', words: 629 },
  { title: 'Review Of Related Literature And Studies', words: 1477 },
  { title: 'Review Of Related Literature', words: 2828 },
  { title: 'Comparative Matrix Summary', words: 812 },
  { title: 'Research Methodology', words: 744 },
  { title: 'System Architecture', words: 903 },
  { title: 'Findings', words: 1206 },
  { title: 'Conclusion', words: 388 },
  { title: 'Recommendation', words: 301 },
];

export const reportCounts = (result: BackendScanResult | undefined, fallback: { recommendations: number; all_clear: number; citations: number }) => ({
  recommendations: result?.display_counts?.recommendations ?? fallback.recommendations,
  all_clear: result?.display_counts?.all_clear ?? fallback.all_clear,
  citations: result?.display_counts?.citations ?? fallback.citations,
});

export const reviewNotice = (result?: BackendScanResult) => {
  const review = result?.ai_synthesis?.review_status;
  const unreviewed = review?.unreviewed ?? (result?.manuscript_flow ?? []).filter((p) => p.severity === null && p.scores?.overall_coherence != null).length;
  const pair = unreviewed === 1 ? 'pair' : 'pairs';
  const provisional = unreviewed <= 0 ? null : review?.status === 'daily_limit' || (review?.status === 'partial' && review.reason === 'rate_limited')
    ? 'Some AI reviews could not finish. This score is provisional; try scanning again later.'
    : review?.analysis === 'incomplete'
      ? `This score is only an estimate from the model's ratings: the AI review could not finish for ${unreviewed} section ${pair}, so it is not AI-verified. Scan again to retry.`
      : `This score is provisional: ${unreviewed} section ${pair} could not be AI-reviewed, so ${unreviewed === 1 ? 'its check uses' : 'their checks use'} the model's rating alone. Scan again to retry.`;
  const note = (review?.whole_paper_check === 'partial' || review?.whole_paper_check === 'failed') && review.whole_paper_note?.trim() ? review.whole_paper_note : null;
  return { unreviewed, provisional, note };
};

export const unlockPricing = (cost: number | undefined, credits: number | null) => {
  const price = cost ?? 1;
  return { buyCredits: credits !== null && credits < price, label: `Unlock full report · ${price} ${price === 1 ? 'credit' : 'credits'}` };
};

export const citationPresentation = (citation: NonNullable<BackendScanResult['citations']>[number]): Citation => {
  const status = citation.display_status ?? (citation.citation_is_accessible ? 'accessible' : 'inaccessible');
  return { text: citation.citation_raw_reference_text, status, accessible: status === 'accessible', url: citation.citation_primary_link || undefined };
};

/** Whole numbers only (owner decision 2026-12-01): 92.31 shows 92, and 99.6 shows 99 rather than 100. */
export const formatCategoryPercent = (value: number) => wholePercent(value);

export const formatBand = (band?: string) => band ? band.toLowerCase().replace(/^./, (letter) => letter.toUpperCase()) : 'Completed';

export const reviewUnfinished = (result?: BackendScanResult) => {
  const review = result?.ai_synthesis?.review_status;
  return !!review && (review.status === 'partial' || review.status === 'daily_limit' || reviewNotice(result).unreviewed > 0);
};

/** Listed pairings the server could not evaluate, so it shows no score. A paper with nothing to compare has none of these. */
export const pairingsUnevaluated = (result?: BackendScanResult) => (result?.scoring?.coverage?.not_evaluated ?? 0) > 0;

/** The server's own note on those pairings, as it is, then the retry sentence. */
export const unevaluatedPairingsMessage = (result?: BackendScanResult) => {
  const note = result?.scoring?.coverage?.notes?.find((line) => line.includes('could not be evaluated'))
    ?? 'Some listed pairings could not be evaluated, so this scan has no score.';
  return `${note} Please scan again in a little while.`;
};

/** Mirrors the website's lib/featureFlags FIRST_SCAN_FREE_ENABLED (off there too). */
export const FIRST_SCAN_FREE_ENABLED = false;

export const EMPTY_REPORT_TEXT = 'This report has no recommendations to unlock, so there is nothing to pay for. Your score and the breakdown on this page are the full result.';

/** A locked report with nothing to unlock: no recommendation is shown, and no recommendation, section or citation is held back. Same rule as the website's emptyReport. */
export const isEmptyReport = (result: BackendScanResult | undefined, visibleRecommendationCount: number) => {
  const counts = result?.access?.locked_counts;
  return !!result && result.access?.unlocked === false && !reviewUnfinished(result) && visibleRecommendationCount === 0
    && (counts?.recommendations ?? 0) === 0 && (counts?.sections ?? 0) === 0 && (counts?.citations ?? 0) === 0;
};

/** The unlock bar's title: what the full report adds, naming only the parts behind the lock. The website's lockedSummary; '' when nothing is. */
export const lockedSummary = (counts: { recommendations?: number; sections?: number; citations?: number }) => {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const parts = [
    counts.recommendations ? plural(counts.recommendations, 'more suggestion', 'more suggestions') : '',
    counts.sections ? plural(counts.sections, 'section of your paper', 'sections of your paper') : '',
    counts.citations ? plural(counts.citations, 'citation check', 'citation checks') : '',
  ].filter(Boolean);
  return parts.length ? `The full report adds ${parts.join(', ')}` : '';
};

type BackendRecommendation = NonNullable<BackendScanResult['recommendations']>[number];

/** Linking sentences of one pair are one card; every other recommendation is its own card. */
const isAddGroup = (item: BackendRecommendation) => item.kind === 'add' && item.pair_order != null;

/** Keeps the first `limit` cards, counting a pair's linking sentences as one card. Later sentences of a kept card stay. */
const capCards = (items: BackendRecommendation[], limit?: number) => {
  if (limit === undefined) return items;
  let cards = 0;
  const kept = new Set<number>();
  return items.filter((item) => {
    if (isAddGroup(item) && kept.has(item.pair_order!)) return true;
    if (cards >= limit) return false;
    cards++;
    if (isAddGroup(item)) kept.add(item.pair_order!);
    return true;
  });
};

export const visibleRecommendations = (result?: BackendScanResult) => {
  // Findings that quote a table are left out before the free report's first two are taken, as on the website.
  const tableCells = tableTexts(result?.manuscript_sections ?? []);
  const recommendations = capCards((result?.recommendations ?? []).filter((r) => hasRevision(r.recommended_revision ?? '') && !quotesTable(r.original_sentence, tableCells)), result?.access?.unlocked === false ? 2 : undefined);
  const pairs = result?.manuscript_flow;
  if (!pairs?.length || !recommendations.some((r) => r.pair_order != null)) return recommendations;
  const usable = new Map(pairs.filter((p) => usablePair(p, result?.manuscript_sections) && p.scores?.overall_coherence != null && p.severity !== null).map((p) => [p.order, p]));
  const rank: Record<string, number> = { Critical: 0, Moderate: 1, Minor: 2, None: 3 };
  return recommendations.filter((r) => r.pair_order != null && usable.has(r.pair_order)).sort((a, b) => {
    const first = usable.get(a.pair_order!)!;
    const second = usable.get(b.pair_order!)!;
    return (rank[first.severity ?? 'None'] ?? 3) - (rank[second.severity ?? 'None'] ?? 3) || first.order - second.order;
  });
};

const POINT_CATEGORIES: Record<string, string> = {
  context_alignment: 'Context Alignment',
  operational_alignment: 'Operational Alignment',
  evidence_consistency: 'Evidence Consistency',
  logical_support: 'Logical Support',
};

export interface SmallIssue {
  pairOrder: number;
  sectionA: string;
  sectionB: string;
  categories: string[];
  rating: number;
  reason: string | null;
}

/** Pairs that cost points but have no advice, weakest first. Each names the checks it failed and the AI's one-line reason. Same rule as the website's clearPairs. */
export const smallIssues = (result?: BackendScanResult, limit = Infinity): SmallIssue[] => {
  const breakdown = result ? breakdownFor(result) : undefined;   // a ledger report's failures are its problem rows
  if (!breakdown) return [];
  const advice = new Set((result?.recommendations ?? []).filter((r) => hasRevision(r.recommended_revision ?? '')).map((r) => r.pair_order));
  return (result?.manuscript_flow ?? [])
    .filter((pair) => usablePair(pair, result?.manuscript_sections) && pair.scores?.overall_coherence != null && !advice.has(pair.order))
    .flatMap((pair): SmallIssue[] => {
      const categories = Object.entries(POINT_CATEGORIES)
        .filter(([key]) => breakdown[key]?.failures?.some((failure) => failure.order === pair.order && (failure.credit == null || failure.credit < 1)))
        .map(([, label]) => label);
      if (!categories.length) return [];
      const explanation = pair.explanation;
      const reason = firstSentence(explanation?.link_summary) || firstSentence(explanation?.highlighted_inconsistencies?.find((item) => item.what)?.what);
      return [{ pairOrder: pair.order, sectionA: titleCase(pair.section_a), sectionB: titleCase(pair.section_b), categories, rating: pair.scores?.overall_coherence ?? 1, reason }];
    })
    .sort((a, b) => a.rating - b.rating)
    .slice(0, limit);
};

const firstSentence = (text?: string | null) => (text ? text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/)[0] : '') || null;

export const groupRecommendations = (items: ReportRecommendation[]) => {
  const groups: ReportRecommendation[][] = [];
  for (const item of items) {
    const group = item.pairOrder == null ? undefined : groups.find((g) => g[0].pairOrder === item.pairOrder);
    if (group) group.push(item);
    else groups.push([item]);
  }
  return groups;
};

// The "To fix" list of a live report: the website's RecommendationsList, ResultsScreen and recommendationPresentation, ported.

export type FixLevel = 'Critical' | 'Moderate' | 'Minor' | 'Suggestion';

/** One sentence to change, add or report: its section, the quoted text, the words to use and where they go. */
export interface FixItem {
  id: string;
  kind: 'edit' | 'add' | 'note';
  /** The section's name as the manuscript has it ('' when the finding names none). */
  section: string;
  /** The section's name as the report shows it. */
  sectionLabel: string;
  quote: string | null;
  revision: string;
  placement: 'start' | 'end' | null;
  /** For a sentence to add: the existing sentence it goes right after (end) or right before (start). */
  anchor?: string;
  foundBy?: string;
  /** Why the suggested sentence settles the problem; shown apart from the text to copy. */
  reason?: string;
}

/** One card of the "To fix" list: a pair with its items, or a missing link with no sentence to add (missingLink set). */
export interface FixCard {
  pairOrder: number;
  level: FixLevel;
  tag: string;
  title: string;
  why: string;
  /** Where the findings came from, as the card shows it. */
  foundBy?: string;
  items: FixItem[];
  /** A missing link with no sentence: the two parts as shown (a, b) and as the manuscript names them (sectionA, sectionB). */
  missingLink?: { a: string; b: string; sectionA: string; sectionB: string };
  /** Its place in the list, from 1 (the website's "2 of 5"); the card shows it when total is above 1. */
  index?: number;
  total?: number;
  /** What the pair cost, in words ("−2 points in Operational Alignment"). Empty when it cost nothing. */
  cost?: string;
  /** The points the pair cost, in whole points: what fixing it gives back ("+5 pts when fixed"). */
  points?: number;
}

const MISMATCH = { Critical: 'serious mismatch', Moderate: 'mismatch to review', Minor: 'small mismatch' } as const;
const DIMENSION_LABELS: Record<string, string> = {
  objectives_alignment: 'Context alignment', methodology_fit: 'Operational alignment',
  numeric_consistency: 'Evidence consistency', claim_support: 'Logical support',
};
const CONNECTION_DEFAULT = 'These two parts sit side by side with nothing joining them, so a reader may feel a sudden jump. One short sentence can fix that.';
// A problem with no finding text (a locked report withholds the explanation): it is a contradiction, not a missing link.
const CONTRADICTION_DEFAULT = 'These two parts say different things, so both cannot stand as written.';

/** Text for a person: internal check names become their report names, markdown marks and list marks are removed. */
export function plainText(value: string | null | undefined): string {
  return (value || '')
    .replace(/\b(objectives_alignment|methodology_fit|numeric_consistency|claim_support)\b/g, (key) => DIMENSION_LABELS[key])
    .replace(/\*\*|`|\*/g, '')
    .replace(/^\s*#{1,6}\s*/gm, '')
    .replace(/^\s*(?:[-+]\s+|\d+[.)]\s+)/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The website's sectionDisplayName: the section's display name, with title case for all-lower-case names. */
export function sectionDisplayName(name: string, sections: { name: string; display_name?: string | null }[] = []): string {
  const index = sectionIndex(sections.map((section) => section.name), name);
  const display = index < 0 ? name : sections[index].display_name?.trim() || sections[index].name;
  const stem = display.replace(/\s+cont['’]d$/i, '');
  if (stem !== stem.toLowerCase() && stem !== stem.toUpperCase()) return display;
  return display.toLowerCase().replace(/[a-z]+(?:['’][a-z]+)?/g, (word, offset: number) =>
    offset > 0 && /^(of|the|and|to|in|for|on|a|an)$/.test(word) ? word : word[0].toUpperCase() + word.slice(1));
}

/** A pair's severity, or the one an old report implies: a pair with advice counts as Moderate, the rest as not reviewed. */
export const severityOf = (pair: ManuscriptFlowPair, hasItems: boolean) => pair.severity !== undefined ? pair.severity : hasItems ? 'Moderate' : null;

/** The card level: a clear pair that still has linking sentences to add is a Suggestion. Null: not reviewed. */
export const levelOf = (pair: ManuscriptFlowPair, hasItems: boolean): FixLevel | 'None' | null => {
  const severity = severityOf(pair, hasItems);
  return severity === 'None' && hasItems ? 'Suggestion' : severity;
};

/** A missing link that came without a sentence to add (the AI wrote none). */
export const missingLinkWithoutAdvice = (pair: ManuscriptFlowPair, hasItems: boolean): boolean => {
  if (hasItems || pair.adjacent === false || pair.scores?.overall_coherence == null) return false;
  if (pair.severity === 'Critical' || pair.severity === 'Moderate' || pair.severity === 'Minor') return false;
  return Object.values(pair.score_trace?.checks ?? {}).some((check) => check?.counted && check.rule === 'loose_link');
};

/** A weak link's label: the areas whose loose-link check lost points ("Weak link: Context Alignment"); else the website's missing-link wording. */
export const linkTag = (pair: ManuscriptFlowPair): string => {
  const areas = weakAreas(pair);
  if (areas.length) return `Weak link: ${areas.join(', ')}`;
  const lost = missingLinkPoints(pair);
  if (lost <= 0.005) return 'Missing link (no points lost)';
  return `Missing link (${lostText(lost)}, Logical Support)`;
};

const cardHeading = (a: string, b: string, suggestion: boolean) => `${a} and ${b} ${suggestion ? 'need a clearer connection' : 'may not agree'}.`;

/** A graded pair's card heading: the quoted finding itself. */
const headingOf = (pair: ManuscriptFlowPair): string | null => {
  const graded = pair.severity === 'Critical' || pair.severity === 'Moderate' || pair.severity === 'Minor';
  const what = graded ? pair.explanation?.highlighted_inconsistencies?.find((item) => item.what)?.what : null;
  return what ? plainText(what).replace(/\.$/, '') : null;
};

/** A graded pair's one-line why: the finding's reason, else the AI's link summary. */
const problemOf = (pair: ManuscriptFlowPair): string => {
  const explanation = pair.explanation;
  const graded = pair.severity === 'Critical' || pair.severity === 'Moderate' || pair.severity === 'Minor';
  const finding = explanation?.highlighted_inconsistencies?.find((item) => item.what);
  const text = graded && finding ? finding.why || finding.what : explanation?.link_summary || finding?.what;
  if (text) return plainText(text).split(/(?<=[.!?])\s+/)[0];
  return graded ? CONTRADICTION_DEFAULT : CONNECTION_DEFAULT;
};

const missingLinkWhy = (a: string, b: string) => `${b} comes right after ${a}, but nothing tells the reader how one leads to the other, so the move between them feels sudden.`;

/** "(fixed rule)" sources are named without the suffix and say they are the same on every scan. */
const foundByText = (raw?: string): string | undefined => raw
  ? (/\s*\(fixed rule\)$/.test(raw) ? `${raw.replace(/\s*\(fixed rule\)$/, '')} · a fixed rule, the same on every scan` : raw)
  : undefined;

const toItem = (rec: NonNullable<BackendScanResult['recommendations']>[number], sections: NonNullable<BackendScanResult['manuscript_sections']>): FixItem => {
  const kind = rec.kind ?? 'edit';
  const section = rec.section ?? rec.section_b;
  return {
    id: rec.recommendation_id,
    kind,
    section,
    sectionLabel: section ? sectionDisplayName(section, sections) : '',
    quote: rec.original_sentence || null,
    revision: plainText(rec.recommended_revision),
    placement: rec.placement ?? null,
    anchor: kind === 'add' && rec.anchor_sentence?.trim() ? rec.anchor_sentence.trim() : undefined,
    foundBy: rec.found_by,
    reason: rec.reason,
  };
};

/** Where a card sits in the paper, so "To fix" reads from the first page to the last: the section of its first quoted sentence (or of
 *  its first part), then how far into that section the sentence is. Lower comes first. The website's manuscriptPosition. */
export const manuscriptPosition = (pair: Pick<ManuscriptFlowPair, 'section_a' | 'section_b'>,
  items: { section?: string; quote: string | null; placement?: 'start' | 'end' | null }[], sections: NonNullable<BackendScanResult['manuscript_sections']> = []): number => {
  const names = sections.map((section) => section.name);
  const at = (name: string, quote: string | null, placement?: 'start' | 'end' | null) => {
    const index = sectionIndex(names, name);
    if (index < 0) return Number.MAX_SAFE_INTEGER; // a section the report does not hold (a locked report): last
    const text = sections[index].text ?? '';
    const found = quote ? text.indexOf(quote.trim().slice(0, 60)) : -1;
    const offset = found >= 0 ? found : placement === 'end' ? text.length : 0;
    return index * 10_000_000 + Math.min(offset, 9_999_999);
  };
  const positions = items.filter((item) => item.section).map((item) => at(item.section!, item.quote, item.placement));
  return Math.min(...(positions.length ? positions : [at(pair.section_a, null), at(pair.section_b, null)]));
};

/** The "To fix" cards and the pairs the AI could not review, as the website builds them. */
const buildFix = (result?: BackendScanResult) => {
  const sections = result?.manuscript_sections ?? [];
  const name = (value: string) => sectionDisplayName(value, sections);
  const shown = visibleRecommendations(result);
  // One Overall Score: what a pairing cost is its ledger row (the website's ledgerCost), never a share of an area
  const ledger = result ? ledgerOf(result) ?? undefined : undefined;
  const breakdown = result?.dimension_breakdown ?? result?.score_breakdown?.dimension_breakdown ?? undefined;
  const costs = (pair: ManuscriptFlowPair) => pairCosts(pair, result?.manuscript_flow ?? [], breakdown);
  const cost = (pair: ManuscriptFlowPair) => (ledger ? ledgerCost(ledger, pair.order) : costText(costs(pair))) || undefined;
  const pointsOf = (pair: ManuscriptFlowPair) => (ledger ? ledger.find((row) => row.order === pair.order)?.points ?? 0 : costs(pair).reduce((sum, c) => sum + c.points, 0));
  const locked = result?.access?.unlocked === false;
  const pairs = (result?.manuscript_flow ?? []).filter((pair) => usablePair(pair, sections) && pair.scores?.overall_coherence != null);
  const shownOrders = new Set(shown.map((rec) => rec.pair_order));
  const cards: { at: number; card: FixCard }[] = [];
  const links: { at: number; card: FixCard }[] = [];
  const unreviewed: { order: number; a: string; b: string }[] = [];
  // A pair the score does not count (its finding is a duplicate, held or unverified) is not "to fix": the website lists it apart
  const notCounted: { order: number; a: string; b: string }[] = [];
  for (const pair of pairs) {
    const recs = shown.filter((rec) => rec.pair_order === pair.order);
    const level = levelOf(pair, recs.length > 0);
    if (level === null) {
      if (!locked || shownOrders.has(pair.order)) unreviewed.push({ order: pair.order, a: name(pair.section_a), b: name(pair.section_b) });
    } else if (recs.length > 0 && level !== 'None' && !inScore(ledger, pair.order)) {
      notCounted.push({ order: pair.order, a: name(pair.section_a), b: name(pair.section_b) });
    } else if (recs.length > 0 && level !== 'None') {
      const a = name(pair.section_a), b = name(pair.section_b);
      const suggestion = level === 'Suggestion';
      const adds = recs.filter((rec) => rec.kind === 'add').length;
      const items = recs.map((rec) => toItem(rec, sections));
      cards.push({
        at: manuscriptPosition(pair, items, sections),
        card: {
          pairOrder: pair.order,
          level,
          tag: suggestion ? linkTag(pair) : `${level}: ${MISMATCH[level]}`,
          title: (!suggestion && headingOf(pair)) || cardHeading(a, b, suggestion),
          why: suggestion
            ? `${b} comes right after ${a}, but nothing tells the reader how one leads to the other, so the move between them feels sudden. ${adds > 1 ? 'The sentences below make' : 'The sentence below makes'} that step clear.`
            : problemOf(pair),
          // The website shows no "Found by" on a linking-sentence card.
          foundBy: suggestion ? undefined : foundByText(items.map((item) => item.foundBy).find(Boolean)),
          items,
          cost: cost(pair),
          points: pointsOf(pair),
        },
      });
    }
    if (recs.length === 0 && missingLinkWithoutAdvice(pair, false) && !inScore(ledger, pair.order)) {
      notCounted.push({ order: pair.order, a: name(pair.section_a), b: name(pair.section_b) });
    } else if (recs.length === 0 && missingLinkWithoutAdvice(pair, false)) {
      const a = name(pair.section_a), b = name(pair.section_b);
      links.push({
        at: manuscriptPosition(pair, [], sections),
        card: { pairOrder: pair.order, level: 'Suggestion', tag: linkTag(pair), title: cardHeading(a, b, true), why: missingLinkWhy(a, b), items: [],
          missingLink: { a, b, sectionA: pair.section_a, sectionB: pair.section_b }, cost: cost(pair), points: pointsOf(pair) },
      });
    }
  }
  cards.sort((x, y) => x.at - y.at || x.card.pairOrder - y.card.pairOrder);
  links.sort((x, y) => x.card.pairOrder - y.card.pairOrder);
  // "To fix" runs in the order the problems come in the paper, and a missing link takes its place there too (the website's ordered list).
  // As on the website, a locked report lists only the pairs of its free cards, but the tab still counts every missing link.
  const ordered = [...cards, ...(locked ? [] : links)].sort((x, y) => x.at - y.at).map((entry) => entry.card);
  const total = ordered.length;
  return { cards: ordered.map((card, i) => ({ ...card, index: i + 1, total })), unreviewed, notCounted, count: cards.length + links.length };
};

/** The cards of the "To fix" tab for a live report, in the order the problems come in the paper, each numbered "n of total". */
export const fixCards = (result?: BackendScanResult): FixCard[] => buildFix(result).cards;

/** The built-in sample's recommendations as "To fix" cards: one card each, with its highlight as the quote and its sentences as the revision. */
export const sampleFixCards = (recs: ReportRecommendation[]): FixCard[] => recs.map((rec, index) => ({
  pairOrder: index,
  level: /high/i.test(rec.tag) ? 'Moderate' : 'Minor',
  tag: rec.tag,
  title: rec.title,
  why: rec.why,
  items: [{ id: rec.id, kind: 'edit', section: rec.from, sectionLabel: rec.from, quote: rec.highlight, revision: rec.sentences, placement: null }],
}));

/** The number on the "To fix" tab: the cards the website counts (pairs with a card, and missing links without advice). */
export const toFixCount = (result?: BackendScanResult): number => buildFix(result).count;

/** Pairs the AI could not review (severity null): shown as something still to do, never as fine. */
export const unreviewedPairs = (result?: BackendScanResult) => buildFix(result).unreviewed;

/** AI notes on pairs the Overall Score does not count (ledger reports): listed apart from "To fix", as the website's "not counted in your score". */
export const notCountedPairs = (result?: BackendScanResult) => buildFix(result).notCounted;

/** The website's wording for the unreviewed box. */
export const unreviewedMessage = (result: BackendScanResult | undefined, count: number) => {
  const review = result?.ai_synthesis?.review_status;
  if (review?.status === 'daily_limit' || (review?.status === 'partial' && review.reason === 'rate_limited')) {
    return 'Some AI reviews could not finish. This score is provisional; try scanning again later.';
  }
  return `${count} section ${count === 1 ? 'pair' : 'pairs'} could not be reviewed by the AI, so we can’t say whether ${count === 1 ? 'it is' : 'they are'} fine. Scan again to retry.`;
};

const ROLE_NAMES: Record<string, string> = {
  abstract: 'Abstract', introduction: 'Introduction', objectives: 'Objectives', literature: 'Review of literature', methodology: 'Methodology',
  results: 'Results', discussion: 'Discussion', conclusion: 'Conclusion', recommendations: 'Recommendations', body: 'Other section',
};

/** The role pair a far-apart pair is scored in, e.g. "Objectives vs Methodology" (the same name the score trace uses). */
export function roleGroupOf(pair: ManuscriptFlowPair): string {
  const traced = Object.values(pair.score_trace?.checks ?? {}).find((check) => check?.group)?.group;
  if (traced && traced !== 'one pair') { return traced; }
  const roles = pair.roles;
  if (roles && roles.section_a !== 'body' && roles.section_b !== 'body' && roles.section_a !== roles.section_b) {
    return [roles.section_a, roles.section_b].map((role) => ROLE_NAMES[role] ?? role).sort().join(' vs ');
  }
  return `${pair.section_a} vs ${pair.section_b}`;
}

const PAPER_ORDER = ['Abstract', 'Introduction', 'Objectives', 'Review of literature', 'Methodology', 'Results', 'Discussion', 'Conclusion', 'Recommendations'];

/** "Conclusion vs Introduction" -> "Introduction and Conclusion": the two parts in the order they come in a paper. */
export const groupTitle = (name: string) => name.split(' vs ')
  .sort((a, b) => (PAPER_ORDER.indexOf(a) + 1 || 99) - (PAPER_ORDER.indexOf(b) + 1 || 99)).join(' and ');
