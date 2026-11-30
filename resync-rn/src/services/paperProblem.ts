// Backend wordings for a manuscript that cannot be scanned (see POST api/manuscripts/outline and scan refusals).
// Ports the website's src/lib/uploadProblem.ts and its notAPaper rule.
export type PaperOutline = { looks_like_paper?: boolean; paper_problem?: string | null } | null | undefined;

/** The backend starts its sentence for a file it cannot read this way (another language, two columns, a scan, handwriting). */
export const isPaperProblem = (problem: string): boolean => /^Could not read this document because /.test(problem);

/** The pop-up title for a document the outline refused. The message under it is the server's own wording. */
export function paperProblemTitle(problem: string): string {
  if (/does not match the uploaded template/.test(problem)) return 'This does not match your template';
  if (isPaperProblem(problem)) return 'Document not supported';
  // The two older sentences are still sent by a backend that has not been redeployed.
  if (/looks like a scan/i.test(problem)) return 'This looks like a scanned document';
  if (/two-column/i.test(problem)) return 'Two columns are not supported';
  return 'This does not look like a research paper';
}

// An unreadable document blocks the scan with or without a template. A generic not-a-paper blocks only when
// no template with sections is attached, because a school template can supply its own headings.
export function blocksScan(outline: PaperOutline, hasTemplateSections: boolean): boolean {
  if (outline?.looks_like_paper !== false) return false;
  return isPaperProblem(outline.paper_problem ?? '') || !hasTemplateSections;
}
