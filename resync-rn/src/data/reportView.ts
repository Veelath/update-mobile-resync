// The words of the report page for reports scored with fixed costs (scoring-2026-11-30): the hero line, what each area's
// problems cost, where an area's score comes from and the checks behind it, and the "What we checked" tab.
import type { BackendScanResult, DimensionDeduction, DimensionEntry, DimensionName, ManuscriptFlowPair } from './scans';
import { LINK_COST, MAX_CHARGED_LINKS, PROBLEM_COST, RULE_LABELS, fixedCost, missingLinkCostsPoints } from './traceability';
import { formatBand, usablePair } from './report';

const SMALL_WORDS = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);

/** "rationale of the study" → "Rationale of the Study", "analysis-design phase" → "Analysis-Design Phase". */
export const nameCase = (name: string) =>
  name.trim().toLowerCase().split(/\s+/)
    .map((word, i) => (i > 0 && SMALL_WORDS.has(word) ? word : word.replace(/(^|[-/])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase())))
    .join(' ');

const fmt = (value: number) => String(Number(value.toFixed(2)));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const joinAnd = (parts: string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

/** "Needs Revision. Capped from 82% because of a Critical finding." */
export const heroLine = (result?: BackendScanResult): string => {
  const band = result?.score_breakdown?.band ? nameCase(formatBand(result.score_breakdown.band)) : 'Completed';
  const cap = result?.scoring?.score_cap;
  if (cap?.applied && cap.grade && cap.uncapped > cap.score) return `${band}. Capped from ${Math.round(cap.uncapped)}% because of a ${cap.grade} finding.`;
  return `${band}.`;
};

const SEVERITY_ORDER: DimensionDeduction['severity'][] = ['Critical', 'Moderate', 'Minor', 'Missing link'];
const NOUNS: Record<DimensionDeduction['severity'], [string, string]> = {
  Critical: ['critical mismatch', 'critical mismatches'],
  Moderate: ['moderate mismatch', 'moderate mismatches'],
  Minor: ['small mismatch', 'small mismatches'],
  'Missing link': ['missing link', 'missing links'],
};

/** What an area's problems cost, as a bold lead and the rest: "4 problems" + "cost 45 points: 1 critical mismatch (−30) and 3 small mismatches (−5 each)." */
export const problemSummary = (entry: DimensionEntry): { lead: string; rest: string } | null => {
  if (!fixedCost(entry)) return null;
  const deductions = entry.deductions ?? [];
  const charged = deductions.reduce((sum, d) => sum + d.points, 0);
  const estimated = Math.max(0, (entry.penalty ?? 0) - charged);
  if (!deductions.length) {
    return estimated > 0.005
      ? { lead: `${fmt(estimated)} points`, rest: 'were taken off for checks the AI review could not finish.' }
      : { lead: 'No problems', rest: 'were found, so no points were lost.' };
  }
  const parts = SEVERITY_ORDER.flatMap((severity) => {
    const items = deductions.filter((d) => d.severity === severity);
    if (!items.length) return [];
    const [one, many] = NOUNS[severity];
    const same = items.every((d) => d.points === items[0].points);
    const cost = items.length === 1 ? `−${fmt(items[0].points)}` : same ? `−${fmt(items[0].points)} each` : `−${fmt(items.reduce((s, d) => s + d.points, 0))}`;
    return [`${plural(items.length, one, many)} (${cost})`];
  });
  if (estimated > 0.005) parts.push(`checks the AI review could not finish (−${fmt(estimated)})`);
  const total = charged + estimated;
  return { lead: plural(deductions.length, 'problem', 'problems'), rest: `${deductions.length === 1 ? 'costs' : 'cost'} ${fmt(total)} points: ${joinAnd(parts)}.` };
};

/** The fixed costs an area is scored with, in words. */
export const costRule = (name: string) =>
  `Every problem found costs a fixed amount, however long the paper is: Critical -${PROBLEM_COST.Critical}, Moderate -${PROBLEM_COST.Moderate}, Minor -${PROBLEM_COST.Minor}.` +
  (name === 'logical_support' ? ` A missing link between two neighbouring parts costs -${LINK_COST} (at most ${MAX_CHARGED_LINKS} are charged).` : '');

export type BasisLine = { count?: number; text: string };

/** Where an area's score comes from: how many checks of each kind, and what was left out. */
export const scoreBasis = (entry: DimensionEntry, name: string, flow: ManuscriptFlowPair[] = []): BasisLine[] => {
  const lines: BasisLine[] = [];
  if (entry.flow?.items) lines.push({ count: entry.flow.items, text: `${entry.flow.items === 1 ? 'pair' : 'pairs'} checked part by part (each part with the one right after it)` });
  if (entry.cross?.items) {
    const pairs = entry.cross.pairs ? ` (${entry.cross.pairs} pairs; pairs of the same two kinds of part count once)` : '';
    lines.push({ count: entry.cross.items, text: `${entry.cross.items === 1 ? 'check' : 'checks'} of parts that must match${pairs}` });
  }
  if (name === 'evidence_consistency') lines.push({ text: 'Pairs without numbers are skipped.' });
  else {
    const skipped = flow.filter((pair) => {
      const check = pair.score_trace?.checks?.[name as DimensionName];
      return !!check && !check.counted && (check.rule === 'not_rated' || check.rule === 'no_rating');
    }).length;
    if (skipped) lines.push({ text: `${plural(skipped, 'pair was', 'pairs were')} not counted here: too little to judge.` });
  }
  return lines;
};

const pairName = (a: string, b: string) => `${nameCase(a)} → ${nameCase(b)}`;

export type LostRow = { pair: string; why: string; also?: string; points: number };

/** Every problem that took points off an area, with the pair, the rule and what it cost. */
export const lostPoints = (result: BackendScanResult | undefined, name: string): LostRow[] => {
  const entry = (result?.dimension_breakdown ?? result?.score_breakdown?.dimension_breakdown)?.[name];
  const flow = result?.manuscript_flow ?? [];
  return (entry?.deductions ?? []).map((d) => {
    const pair = flow.find((p) => p.order === d.order);
    const check = pair?.score_trace?.checks?.[name as DimensionName];
    const what = result?.inconsistencies?.find((item) => item.pair_order === d.order)?.explanation_what
      ?? pair?.explanation?.highlighted_inconsistencies?.[0]?.what;
    const why = d.severity === 'Missing link'
      ? RULE_LABELS.loose_link
      : (d.severity === 'Critical' || d.severity === 'Moderate') && what
        ? `${d.severity}: ${what}`
        : RULE_LABELS[check?.rule ?? 'contradiction'] ?? RULE_LABELS.contradiction;
    const others = (check?.group_size ?? 1) - 1;
    return { pair: pairName(d.section_a, d.section_b), why, also: others > 0 ? `Also stands for ${plural(others, 'similar pair', 'similar pairs')}` : undefined, points: d.points };
  });
};

export type CheckRow = { pair: string; lost: number };

/** The counted checks of an area by kind, each with what it lost. */
export const checksByKind = (result: BackendScanResult | undefined, name: string) => {
  const rows = { flow: [] as CheckRow[], cross: [] as CheckRow[] };
  for (const pair of result?.manuscript_flow ?? []) {
    const check = pair.score_trace?.checks?.[name as DimensionName];
    if (!check?.counted) continue;
    rows[check.kind === 'cross' ? 'cross' : 'flow'].push({ pair: pairName(pair.section_a, pair.section_b), lost: check.category_points_lost ?? 0 });
  }
  return rows;
};

export const lostTotal = (rows: CheckRow[]) => rows.reduce((sum, row) => sum + row.lost, 0);

export type PairStatus = { label: string; tone: 'ok' | 'minor' | 'serious' | 'none' };

/** A pair's result in the words of the "What we checked" tab. */
export const pairStatus = (pair: ManuscriptFlowPair): PairStatus => {
  if (pair.scores?.overall_coherence == null) return { label: 'Not rated', tone: 'none' };
  if (pair.severity === 'Critical') return { label: 'Serious problem', tone: 'serious' };
  if (pair.severity === 'Moderate') return { label: 'Problem', tone: 'serious' };
  if (pair.severity === 'Minor') return { label: 'Small problem', tone: 'minor' };
  if (missingLinkCostsPoints(pair)) return { label: 'Missing link', tone: 'minor' };
  return { label: 'Fine', tone: 'ok' };
};

export type PairGroup = { pairs: { a: string; b: string; status: PairStatus }[]; problems: number };

const groupOf = (pairs: ManuscriptFlowPair[]): PairGroup => {
  const rows = pairs.map((pair) => ({ a: nameCase(pair.section_a), b: nameCase(pair.section_b), status: pairStatus(pair) }));
  return { pairs: rows, problems: rows.filter((row) => row.status.tone === 'minor' || row.status.tone === 'serious').length };
};

const isObjectivePair = (pair: ManuscriptFlowPair) => !!pair.roles && (pair.roles.section_a === 'objectives' || pair.roles.section_b === 'objectives');

/** The pairs behind the report, as the "What we checked" tab groups them: in order, against the objective, and the rest. */
export const checkedPairs = (result?: BackendScanResult) => {
  const pairs = (result?.manuscript_flow ?? []).filter((pair) => usablePair(pair, result?.manuscript_sections));
  const inOrder = pairs.filter((pair) => (pair.pair_type ? pair.pair_type === 'neighbour' : pair.adjacent !== false));
  const far = pairs.filter((pair) => !inOrder.includes(pair));
  return { inOrder: groupOf(inOrder), objective: groupOf(far.filter(isObjectivePair)), other: groupOf(far.filter((pair) => !isObjectivePair(pair))) };
};

/** "21 pairs checked · 5 with a problem" */
export const groupSummary = (group: PairGroup) =>
  `${plural(group.pairs.length, 'pair', 'pairs')} checked · ${group.problems ? `${group.problems} with a problem` : 'no problems found'}`;

/** answered is null when the paper has no Results or Conclusion to look in, such as a proposal. */
export type TracedObjective = { text: string; where: string; answered: boolean | null };

/** Each stated aim and whether the Results or the Conclusion answer it, with the accordion's summary line. */
export const tracedObjectives = (result?: BackendScanResult): { rows: TracedObjective[]; summary: string; warn: boolean } => {
  const trace = result?.pairing?.objective_trace;
  const traceable = !trace || trace.sections.results.length > 0 || trace.sections.conclusion.length > 0;
  const rows = (trace?.aims ?? []).map((aim): TracedObjective => {
    if (!traceable) return { text: aim.text, where: 'Not checked', answered: null };
    const where = [aim.found.results && 'Results', aim.found.conclusion && 'Conclusion'].filter(Boolean).join(' · ');
    return { text: aim.text, where: where || 'Not found', answered: aim.answered !== false && !!where };
  });
  if (!traceable) return { rows, summary: 'Your paper has no Results or Conclusion yet to answer them', warn: false };
  const unanswered = rows.filter((row) => row.answered === false).length;
  return {
    rows,
    summary: unanswered ? `${unanswered} not answered in the Results or the Conclusion` : 'Every objective is answered in the Results or the Conclusion',
    warn: unanswered > 0,
  };
};
