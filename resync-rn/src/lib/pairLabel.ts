// Port of the website's src/lib/pairLabel.ts. A problem whose two quoted sentences are both inside one section is recorded on a
// pairing that section belongs to, so its row carries `within` and is named after that one section.
export interface LabelledRow { section_a: string; section_b: string; within?: string }

export function pairLabel(row: LabelledRow, nameOf: (name: string) => string = name => name): string {
  return row.within ? `Inside ${nameOf(row.within)}` : `${nameOf(row.section_a)} ↔ ${nameOf(row.section_b)}`;
}

/** The line under a problem's pairing name (the website's PairAnalysisTab). */
export const problemNote = (row: { within?: string }): string => row.within ? 'Two statements in this section disagree.' : 'These should agree, but don’t.';
