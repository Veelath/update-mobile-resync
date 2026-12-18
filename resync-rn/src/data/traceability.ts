// Plain-words helpers for the pair analysis view, the detailed trace and the PDF appendix, so all three say the same thing.
// The rules themselves live in the backend (services/v7_scan.py, docs/SCORING.md); these only put the saved trace into words.
// Ported from the website's src/screens/results/traceability.ts (716e60b). Costs and caps are read from the report wherever it has them.
import type { BackendScanResult, ComparedPassage, DimensionEntry, DimensionBreakdown, DimensionName, LedgerRow, ManuscriptFlowPair, TraceCheck } from './scans';
import { RESULT_LABEL } from './ledger';

/** The scoring rules this app explains (backend services/v7_scan.SCORING_VERSION). Bump both together. */
export const CURRENT_SCORING_VERSION = 'scoring-2026-12-18.2';   // matches SCORING_VERSION in the backend (services/v7_scan.py)

/** Which scoring rules a report was made with, in words, and whether they are older than the current ones. */
export function scoringVersionNote(result: Pick<BackendScanResult, 'scoring'>): { text: string; outdated: boolean } {
  const version = result.scoring?.scoring_version;
  const date = version?.match(/(\d{4})-(\d{2})-(\d{2})/);
  const when = date ? new Date(Number(date[1]), Number(date[2]) - 1, Number(date[3])).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
  if (!version) return { text: 'Scored with older Resync rules (before 28 Nov 2026). Scan again to use the current rules.', outdated: true };
  const outdated = version < CURRENT_SCORING_VERSION;
  if (outdated) return { text: `Scored with the earlier method of ${when ?? version}, which also scored four areas separately. Its overall score was not worked out from the pairings the way it now is. Scan again for the current method.`, outdated };
  return { text: `Scored with the Resync rules of ${when ?? version} (${version}).`, outdated };
}

/** True when nothing in the paper could be scored: show "No score" instead of 0. */
export function hasNoScore(result: Pick<BackendScanResult, 'scoring'>, breakdown: DimensionBreakdown | undefined): boolean {
  if (result.scoring?.no_score) return true;
  // One Overall Score (the report has a pairing ledger): every area is 'N/A' by design, so only no_score decides
  if (result.scoring?.ledger) return false;
  return !!breakdown && Object.values(breakdown).length > 0 && Object.values(breakdown).every(entry => entry.score === 'N/A');
}

/** The report's score cap (a Critical finding caps the overall score at 69, a Moderate one at 84), or null when the report has none. */
export function capOf(result: Pick<BackendScanResult, 'scoring'>) {
  return result.scoring?.score_cap ?? null;
}

type AreaEntry = DimensionEntry;
// Every number a student sees is a whole number (owner decision 2026-12-01): an area has 100 points, shared equally by its checks, and
// what a check lost is shown as whole points ("−2 points").
/** A percentage as a whole number; an area that lost any point never shows 100. */
export const wholePercent = (value: number) => { const whole = Math.round(value); return String(whole >= 100 && value < 100 ? 99 : whole); };
/** Points lost as a whole number, at least 1 when anything was lost. */
export const wholePoints = (value: number) => (value > 0.005 ? Math.max(1, Math.round(value)) : 0);
/** "−2 points", "−1 point". */
export const lostText = (value: number) => { const n = wholePoints(value); return `−${n} ${n === 1 ? 'point' : 'points'}`; };
/** A model rating (0 to 1) as a whole percentage, "42%". */
export const ratingPercent = (value: number | null | undefined) => (value == null ? '—' : `${Math.round(value * 100)}%`);

/** True when the area was scored as points earned / checks counted (scoring-2026-11-29.2 and later). */
export const pointsOverChecks = (entry: AreaEntry) => entry.basis === 'points_over_checks';
/** scoring-2026-11-30: each area starts at 100 and every verified problem costs a fixed amount, however long the paper is. */
export const fixedCost = (entry: AreaEntry) => entry.basis === 'fixed_cost';
/** The backend's costs, for reference. areaFormula reads the report's own `deductions` and `penalty`, never these. */
export const PROBLEM_COST = { Critical: 30, Moderate: 15, Minor: 5 } as const;
/** scoring-2026-11-30.3: a missing link costs Logical Support this much, for at most MAX_CHARGED_LINKS of them (reference only). */
export const LINK_COST = 3;
export const MAX_CHARGED_LINKS = 3;

/** The area's calculation with its real numbers, in the formula the report was scored with:
 *  100 minus the fixed cost of each problem for fixed-cost reports, otherwise 100 minus the points lost, in whole numbers. */
export function areaFormula(entry: AreaEntry): string | null {
  if (typeof entry.score !== 'number') return null;
  if (fixedCost(entry)) {
    // "100 − 30 (Critical) − 5 (Minor) = 65%": every problem found, then what the estimated checks lost, if any.
    const costs = (entry.deductions ?? []).map(d => `${wholePoints(d.points)} (${d.severity})`);
    const estimated = Math.max(0, (entry.penalty ?? 0) - (entry.deductions ?? []).reduce((sum, d) => sum + d.points, 0));
    if (estimated > 0.005) costs.push(`${wholePoints(estimated)} (estimated)`);
    return costs.length ? `100 − ${costs.join(' − ')} = ${wholePercent(entry.score)}%` : `100 − 0 = ${wholePercent(entry.score)}%`;
  }
  // Whole numbers (2026-12-01): "100 − 4 points lost = 96%".
  const shown = Number(wholePercent(entry.score));
  return `100 − ${100 - shown} ${100 - shown === 1 ? 'point' : 'points'} lost = ${shown}%`;
}

export const CATEGORY_ORDER: { name: DimensionName; label: string }[] = [
  { name: 'context_alignment', label: 'Context Alignment' },
  { name: 'operational_alignment', label: 'Operational Alignment' },
  { name: 'evidence_consistency', label: 'Evidence Consistency' },
  { name: 'logical_support', label: 'Logical Support' },
];

export const PAIR_TYPE_LABELS: Record<string, string> = {
  neighbour: 'Neighbouring', cross_section: 'Far-apart', user: 'Added by you', whole_paper: 'Found by the whole-paper check',
};

/** One short phrase per scoring rule (the full wording is in result.scoring.check_rules). */
export const RULE_LABELS: Record<string, string> = {
  contradiction: 'Inconsistency quoted by the AI',
  pass_reviewed: 'AI reviewed: nothing to quote',
  pass_model: 'Model rated them 95% or more',
  loose_link: 'Weak link: the model rated the two parts below 50% in this area, and nothing joins them',
  no_figure_conflict: 'Figures agree',
  ai_failed: 'Estimated: the AI review did not finish, so the model rating was used',
  subject_not_checked: 'Estimated: the AI could not confirm both parts describe the same study, so the model rating was used',
  no_figures: 'No numerical data',
  whole_paper_other_category: 'Counts only in the category it contradicts',
  no_rating: 'Not enough to judge',
  not_rated: 'Too little text to rate',
  same_issue: 'Same issue already counted',
  advice_filtered: 'No problem in the argument: the AI quoted only supporting text, so nothing is charged',
};

export const STATUS_LABELS: Record<TraceCheck['status'], string> = {
  evaluated: 'Counted', ai_failed: 'Counted (estimate)', not_applicable: 'Not applicable', insufficient_evidence: 'Not enough evidence', same_issue: 'Counted elsewhere',
};

export type Tone = 'red' | 'orange' | 'blue' | 'green' | 'grey' | 'indigo';

/** The pair's outcome in a few words, with the colour it is shown in. With its ledger row (one Overall Score) the row decides: a pair
 *  whose sentence was already counted elsewhere is not "Critical" here. */
export function pairVerdict(pair: ManuscriptFlowPair, row?: LedgerRow): { label: string; tone: Tone } {
  if (row) {
    if (row.result === 'problem') return { label: row.severity ?? 'Problem', tone: row.severity === 'Critical' ? 'red' : row.severity === 'Moderate' ? 'orange' : 'blue' };
    if (row.result === 'aligned' || row.result === 'outside_lists') return { label: RESULT_LABEL[row.result], tone: 'green' };
    return { label: RESULT_LABEL[row.result], tone: 'grey' };
  }
  if (pair.scores?.overall_coherence == null) return { label: 'Not rated', tone: 'grey' };
  if (pair.severity === 'Critical') return { label: 'Critical', tone: 'red' };
  if (pair.severity === 'Moderate') return { label: 'Moderate', tone: 'orange' };
  if (pair.severity === 'Minor') return { label: 'Minor', tone: 'blue' };
  if (pair.severity == null) return { label: 'Not AI-reviewed', tone: 'grey' };
  if (missingLinkCostsPoints(pair)) return { label: 'Weak link', tone: 'blue' };
  if (Object.values(pair.score_trace?.checks ?? {}).some(check => check?.counted && check.rule === 'loose_link')) return { label: 'Missing link (tip)', tone: 'green' };
  return { label: 'No issue found', tone: 'green' };
}

/** Points one check earned, as "1", "0.25" or "0". */
export const points = (value: number | null | undefined) => value == null ? '—' : String(Number(value.toFixed(2)));

/** Where a compared passage is: "end of Methodology, paragraphs 3–4". */
export function passageWhere(passage: Pick<ComparedPassage, 'section' | 'part' | 'paragraph_start' | 'paragraph_end'>): string {
  const part = passage.part === 'end' ? 'end' : 'start';
  const range = passage.paragraph_start == null ? '' : passage.paragraph_end != null && passage.paragraph_end !== passage.paragraph_start
    ? `, paragraphs ${passage.paragraph_start}–${passage.paragraph_end}` : `, paragraph ${passage.paragraph_start}`;
  return `${part} of ${passage.section}${range}`;
}

export interface CheckRow { name: DimensionName; label: string; check: TraceCheck | undefined; rule: string; counted: boolean; note: string }

/** One row per category: what the check earned, under which rule, and whether it counted. */
export function checkRows(pair: ManuscriptFlowPair): CheckRow[] {
  return CATEGORY_ORDER.map(({ name, label }) => {
    const check = pair.score_trace?.checks?.[name];
    const rule = check ? RULE_LABELS[check.rule] ?? check.rule : 'Not traced (older report)';
    const note = !check ? '' : check.represented_by ? `Grouped with ${check.group}: counted through ${check.represented_by}, the lowest in its group.`
      : check.group && (check.group_size ?? 1) > 1 ? `Represents ${check.group_size} pairs of ${check.group}.` : '';
    return { name, label, check, rule, counted: !!check?.counted, note };
  });
}

/** The overall score, step by step: each category, their average, the rounding and the cap. */
export function overallSteps(result: Pick<BackendScanResult, 'overall_coherence_score' | 'scoring'>, breakdown: DimensionBreakdown | undefined): string[] {
  if (!breakdown) return [];
  const applicable = CATEGORY_ORDER.filter(({ name }) => typeof breakdown[name]?.score === 'number');
  if (!applicable.length) return [];
  const values = applicable.map(({ name }) => breakdown[name].score as number);
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  // The backend's own overall (scoring.score_cap.uncapped) wins. Without it, round up the average, but a paper that lost any point is at
  // most 99 (backend PERFECT_SHOWN_BELOW). The website shows 100 in that case; the backend shows 99, so this follows the backend.
  const ceiled = Math.ceil(Number(average.toFixed(6)));
  const fallback = values.some(value => value < 100) ? Math.min(ceiled, 99) : ceiled;
  const uncapped = result.scoring?.score_cap?.uncapped ?? fallback;
  const steps = [`Average of the ${applicable.length} applicable categories, rounded up: (${values.map(wholePercent).join(' + ')}) ÷ ${values.length} → ${uncapped}`];
  const na = CATEGORY_ORDER.filter(({ name }) => breakdown[name]?.score === 'N/A');
  if (na.length) steps.splice(1, 0, `Left out (not applicable): ${na.map(({ name, label }) => `${label} (${breakdown[name].na_reason?.replace(/^Not applicable:\s*/, '') ?? 'no checks'})`).join(', ')}`);
  const cap = result.scoring?.score_cap;
  if (cap) steps.push(cap.note);
  return steps;
}

/** The far-apart role groups of a category: each group name with its pairs and the pair that counts for it. */
export function roleGroups(flow: ManuscriptFlowPair[], name: DimensionName): { group: string; pairs: string[]; counted: string; credit: number | null }[] {
  const groups = new Map<string, { group: string; pairs: string[]; counted: string; credit: number | null }>();
  for (const pair of flow) {
    const check = pair.score_trace?.checks?.[name];
    if (!check?.group) continue;
    const id = pair.pair_id ?? `P${pair.order}`;
    const entry = groups.get(check.group) ?? { group: check.group, pairs: [], counted: '', credit: null };
    entry.pairs.push(id);
    if (check.counted) { entry.counted = id; entry.credit = check.credit; }
    groups.set(check.group, entry);
  }
  return [...groups.values()];
}

/** The areas where a neighbouring pair is weakly connected (scoring-2026-12-01.2: a 'loose_link' check in any area that lost points). */
export function weakAreas(pair: Pick<ManuscriptFlowPair, 'score_trace'>): string[] {
  const checks = pair.score_trace?.checks ?? {};
  return CATEGORY_ORDER.filter(({ name }) => { const check = checks[name]; return !!check?.counted && check.rule === 'loose_link' && (check.credit ?? 1) < 1; })
    .map(({ label }) => label);
}

/** What a missing link cost its area: LINK_COST since scoring-2026-11-30.3 (0 for links past the first MAX_CHARGED_LINKS), nothing
 *  from scoring-2026-11-29.8 to 11-30.2, and part of a point before that. 0 when the pair has no missing link. */
export function missingLinkPoints(pair: Pick<ManuscriptFlowPair, 'score_trace'>): number {
  const check = Object.values(pair.score_trace?.checks ?? {}).find(c => c?.counted && c.rule === 'loose_link');
  if (!check) return 0;
  if (check.category_points_lost != null) return check.category_points_lost;
  return (check.credit ?? 1) < 1 ? 1 - (check.credit ?? 1) : 0;
}

/** True when the pair's missing link took points off its area. */
export function missingLinkCostsPoints(pair: Pick<ManuscriptFlowPair, 'score_trace'>): boolean {
  return missingLinkPoints(pair) > 0.005;
}

// The PDF's point tables. Ported from the website's src/lib/reportPdf.ts (716e60b), which reads the backend's trace.
const CREDIT = { Critical: 0, Moderate: 0.25, Minor: 0.5 } as const;
const PAIR_KEYS = ['objectives_alignment', 'methodology_fit', 'claim_support'] as const;

/** The points a pair earned over the checks it takes part in, by the same rules as the score (1 for a pass, part of a point for a problem). */
export function pairPoints(pair: ManuscriptFlowPair): { earned: number; total: number } | null {
  if (pair.scores?.overall_coherence == null) return null;
  // The backend's own trace: the counted checks of this pair and the points each earned, exactly what the score is made of.
  if (pair.score_trace) {
    const counted = Object.values(pair.score_trace.checks).filter(check => check?.counted);
    return { earned: counted.reduce((sum, check) => sum + (check!.credit ?? 0), 0), total: counted.length };
  }
  // Reports saved before 2026-11-28 have no trace: their pair points are rebuilt with the rules they were scored with.
  const keys = pair.numeric_applicable ? [...PAIR_KEYS, 'numeric_consistency' as const] : [...PAIR_KEYS];
  let earned = 0;
  for (const key of keys) {
    const rating = pair.scores?.[key];
    if (pair.severity && pair.severity !== 'None' && pair.failed_dimension === key) earned += CREDIT[pair.severity];
    else if (rating != null && rating < 0.5 && (pair.adjacent !== false || pair.severity == null)) earned += Math.max(0, rating);
    else earned += 1;
  }
  return { earned, total: keys.length };
}

/** The share of points each section earned over every check it takes part in: shows which parts of the paper fit least well. */
export function sectionScores(flow: ManuscriptFlowPair[]): { name: string; score: number; pairs: number }[] {
  const totals = new Map<string, { earned: number; total: number; pairs: number }>();
  for (const pair of flow) {
    const scored = pairPoints(pair);
    if (!scored) continue;
    for (const name of [pair.section_a, pair.section_b]) {
      const entry = totals.get(name) ?? { earned: 0, total: 0, pairs: 0 };
      entry.earned += scored.earned; entry.total += scored.total; entry.pairs += 1;
      totals.set(name, entry);
    }
  }
  return [...totals].map(([name, { earned, total, pairs }]) => ({ name, score: Number((earned / total * 100).toFixed(2)), pairs }));
}

export const severityPenalty = (entry: AreaEntry) => entry.basis === 'severity_penalty';

/** Whole points each check of an area is shown to have lost, by pair order, shared out so that together they are exactly what the
 *  area shows as lost (100 minus its whole score). Each check gets its whole points; the spare ones go to the largest remainders, in
 *  paper order when equal. Empty for reports scored another way (fixed costs), which keep their own numbers. Ported from the website. */
export function shownLosses(flow: ManuscriptFlowPair[], name: DimensionName, entry: AreaEntry | undefined): Map<number, number> {
  const shown = new Map<number, number>();
  if (!entry || !(pointsOverChecks(entry) || severityPenalty(entry)) || typeof entry.score !== 'number') return shown;
  const lost = flow.flatMap((pair) => {
    const check = pair.score_trace?.checks?.[name];
    const value = check?.counted ? check.category_points_lost ?? 0 : 0;
    return value > 0.005 ? [{ order: pair.order, value }] : [];
  });
  let spare = 100 - Number(wholePercent(entry.score));
  for (const item of lost) { shown.set(item.order, Math.floor(item.value)); spare -= Math.floor(item.value); }
  [...lost].sort((a, b) => (b.value % 1) - (a.value % 1) || a.order - b.order).slice(0, Math.max(0, spare))
    .forEach((item) => shown.set(item.order, shown.get(item.order)! + 1));
  return shown;
}

/** What one pair cost in each area, in whole points from shownLosses, so the cards of a report add up to the points it lost. */
export function pairCosts(pair: Pick<ManuscriptFlowPair, 'order'>, flow: ManuscriptFlowPair[], breakdown: DimensionBreakdown | undefined): { label: string; points: number }[] {
  return CATEGORY_ORDER.flatMap(({ name, label }) => {
    const points = shownLosses(flow, name, breakdown?.[name]).get(pair.order);
    return points === undefined ? [] : [{ label, points }];
  });
}

/** "−2 points in Operational Alignment", or "" when the pair cost nothing. */
export const costText = (costs: { label: string; points: number }[]) =>
  costs.map(({ label, points }) => points === 0 ? `under 1 point in ${label}` : `−${points} ${points === 1 ? 'point' : 'points'} in ${label}`).join(', ');
