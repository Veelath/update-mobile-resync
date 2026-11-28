// Backend wordings for a manuscript that cannot be scanned (see POST api/manuscripts/outline and scan refusals).
const TEMPLATE_MISMATCH = /does not match the uploaded template/i;

export type PaperOutline = { looks_like_paper?: boolean; paper_problem?: string | null } | null | undefined;

export const isPaperProblem = (why: string): boolean => /^Could not read this document because/i.test(why);

export function paperProblemTitle(why: string): string {
  if (TEMPLATE_MISMATCH.test(why)) return 'This manuscript does not match your template';
  if (/scan/i.test(why)) return 'This looks like a scanned document';
  if (/two.?column/i.test(why)) return 'Two columns are not supported';
  if (isPaperProblem(why)) return 'We could not read this document';
  return 'This does not look like a research paper';
}

// A template makes the generic not-a-paper answer non-blocking (older backends may call template-style papers "not a paper"),
// but a template mismatch always blocks.
export function blocksScan(outline: PaperOutline, hasTemplate: boolean): boolean {
  if (outline?.looks_like_paper !== false) return false;
  return !hasTemplate || TEMPLATE_MISMATCH.test(outline.paper_problem ?? '');
}
