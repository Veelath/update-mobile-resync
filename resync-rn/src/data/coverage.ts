// "See every section": what the scan covered, every section taken from the file and what happened to it. A port of the website's
// screens/results/coverage.ts. Everything is counted from the saved report; reports without a ledger have no list (see CoverageList).
import { sectionDisplayName } from './report';
import type { BackendScanResult, LedgerRow } from './scans';

/** A longer section is read as its start, middle and end (services/gemini.SECTION_VIEW_CHARS). */
const READ_WHOLE_CHARS = 80_000;

const SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'vs', 'with']);

/** The website's titleCase: a name already in mixed case is kept as it is. */
export function titleCase(value: string): string {
  if (value !== value.toLowerCase()) return value;
  return value.replace(/[a-z][a-z'’-]*/g, (word, at: number) => (at > 0 && SMALL_WORDS.has(word) ? word : word[0].toUpperCase() + word.slice(1)));
}

/** Reports saved before 2026-12-17 do not mark cross-checks; their unscored rows are the same comparisons. */
export const isCrossCheck = (row: LedgerRow) => row.cross_check ?? (row.result === 'outside_lists' || row.result === 'held');

/** The preliminary survey's most flagged pairing that Resync compares. */
export const inSurvey = (roles?: { section_a?: string; section_b?: string }) => [roles?.section_a, roles?.section_b].sort().join('|') === 'methodology|objectives';

export type PairingKind = 'validated' | 'rule' | 'cross';
export const kindOf = (row: LedgerRow, roles?: { section_a?: string; section_b?: string }): PairingKind =>
  isCrossCheck(row) ? 'cross' : row.basis.kind === 'literature' || inSurvey(roles) ? 'validated' : 'rule';

export type SectionStatus = 'scanned' | 'part' | 'joined' | 'citations' | 'heading' | 'excluded';
export interface SectionAudit { name: string; status: SectionStatus; note: string }

export interface CoverageReport {
  sections: SectionAudit[];
  validated: number; rules: number; crossDone: number; crossNotDone: number; conflicts: number; notChecked: number;
}

type FlowRoles = BackendScanResult['manuscript_flow'];

export function coverageReport(result: BackendScanResult, ledger: LedgerRow[]): CoverageReport {
  const rows = ledger.filter(row => row.order !== null);
  const rolesOf = new Map((result.manuscript_flow ?? [] as NonNullable<FlowRoles>).map(pair => [pair.order, pair]));
  const kind = (row: LedgerRow) => kindOf(row, rolesOf.get(row.order!));
  const cross = rows.filter(row => kind(row) === 'cross');
  const crossDone = cross.filter(row => row.reviewed !== false).length;
  const listed = (name: string) => rows.filter(row => row.section_a === name || row.section_b === name);
  const scanned: SectionAudit[] = (result.manuscript_sections ?? []).map(section => {
    const own = listed(section.name);
    const count = (k: PairingKind) => own.filter(row => kind(row) === k).length;
    const lost = own.filter(row => row.result === 'problem').length;
    const long = (section.text ?? '').trim().length > READ_WHOLE_CHARS;
    const note = `${count('validated')} validated, ${count('rule')} design-rule, ${count('cross')} cross-checks · ${lost} ${lost === 1 ? 'problem' : 'problems'}`;
    return { name: section.name, status: long ? 'part' : 'scanned', note: long ? `Very long: the start, middle and end were read. ${note}` : note };
  });
  // A short or table-only part is read with the one above it and listed as scanned. The reference list is read by the
  // citation check, and a heading with no text of its own has nothing to compare. Every other part goes back where it sits in
  // the manuscript (a part read with another follows it, a chapter title goes before its first part, the references end).
  const ordered: SectionAudit[] = [...scanned];
  const last = new Map<string, number>();
  const left: SectionAudit[] = [];
  for (const item of result.pairing?.excluded_sections ?? []) {
    const parent = /^Joined to "(.+?)":/.exec(item.reason)?.[1];
    const into = parent ? scanned.find(section => section.name === parent) : undefined;
    // a continuation is the same part carried over a page, so it is named on that part; any other part keeps its own line
    if (into && /cont\W?d\b|continu/i.test(item.name)) into.note += ` · includes “${item.name}”`;
    else {
      const entry: SectionAudit = {
        name: item.name,
        note: into ? `Read together with “${into.name}”.` : item.reason,
        status: into ? 'scanned' : item.reason.startsWith('Reference list') ? 'citations'
          : item.reason.startsWith('Heading only') ? 'heading' : item.reason.startsWith('Chapter heading') ? 'scanned' : 'excluded',
      };
      const under = /^Chapter heading: scanned through (.+)\.$/.exec(item.reason)?.[1];
      const before = under ? ordered.findIndex(section => under === section.name || under.startsWith(`${section.name}, `)) : -1;
      if (into) {
        const at = ordered.indexOf(last.has(into.name) ? ordered[last.get(into.name)!] : into) + 1;
        ordered.splice(at, 0, entry);
        for (const [name, index] of last) if (index >= at) last.set(name, index + 1);
        last.set(into.name, at);
      } else if (before >= 0) {
        ordered.splice(before, 0, entry);
        for (const [name, index] of last) if (index >= before) last.set(name, index + 1);
      } else left.push(entry);
    }
  }
  return {
    sections: [...ordered, ...left],
    validated: rows.filter(row => kind(row) === 'validated').length,
    rules: rows.filter(row => kind(row) === 'rule').length,
    crossDone,
    crossNotDone: cross.length - crossDone,
    conflicts: cross.filter(row => row.result === 'problem').length,
    notChecked: rows.filter(row => row.result === 'not_evaluated' || row.result === 'not_selected').length + cross.length - crossDone,
  };
}

export const STATUS_LABEL: Record<SectionStatus, string> = {
  scanned: 'Scanned', part: 'Read in part', joined: 'Read with another', citations: 'Checked in Citations', heading: 'Heading only', excluded: 'Excluded',
};

/** The section's name as the report shows it. */
export const sectionLabel = (name: string, result: BackendScanResult) => titleCase(sectionDisplayName(name, result.manuscript_sections ?? []));
