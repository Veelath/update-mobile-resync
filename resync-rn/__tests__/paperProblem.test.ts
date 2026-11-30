import { describe, expect, it } from '@jest/globals';
import { blocksScan, paperProblemTitle } from '../src/services/paperProblem';

describe('paperProblemTitle', () => {
  it.each([
    ['Could not read this document because it does not match the uploaded template: only 3 of the template\'s 12 headings are in the manuscript. Upload the manuscript written with this template, or change the template.', 'This does not match your template'],
    ['Could not read this document because it does not match the uploaded template: only 1 of 5.', 'This does not match your template'],
    ['Could not read this document because this language is unsupported.', 'Document not supported'],
    ['Could not read this document because it is a scanned file.', 'Document not supported'],
    ['Could not read this document because it is a handwritten file.', 'Document not supported'],
    ['Could not read this document because it contains an unsupported language and a two-column structure.', 'Document not supported'],
    ['This document looks like a scan of a paper.', 'This looks like a scanned document'],
    ['This document is two-column.', 'Two columns are not supported'],
    ['This does not look like a research paper.', 'This does not look like a research paper'],
  ])('titles %s', (problem, title) => {
    expect(paperProblemTitle(problem)).toBe(title);
  });
});

describe('blocksScan', () => {
  const mismatch = { looks_like_paper: false, paper_problem: 'Could not read this document because it does not match the uploaded template: only 3 of the template\'s 12 headings are in the manuscript.' };
  const unreadable = { looks_like_paper: false, paper_problem: 'Could not read this document because it is a scanned file.' };
  const notPaper = { looks_like_paper: false, paper_problem: 'This does not look like a research paper.' };

  it('blocks a not-a-paper without a template', () => {
    expect(blocksScan(notPaper, false)).toBe(true);
  });

  it('does not block a generic not-a-paper when a template with sections is selected', () => {
    expect(blocksScan(notPaper, true)).toBe(false);
  });

  it('blocks a template mismatch with or without a template', () => {
    expect(blocksScan(mismatch, true)).toBe(true);
    expect(blocksScan(mismatch, false)).toBe(true);
  });

  it('blocks an unreadable document with or without a template', () => {
    expect(blocksScan(unreadable, true)).toBe(true);
    expect(blocksScan(unreadable, false)).toBe(true);
  });

  it('does not block when looks_like_paper is true or the outline is missing', () => {
    expect(blocksScan({ looks_like_paper: true, paper_problem: null }, false)).toBe(false);
    expect(blocksScan({ looks_like_paper: true, paper_problem: 'Could not read this document because it is handwritten.' }, true)).toBe(false);
    expect(blocksScan(null, false)).toBe(false);
    expect(blocksScan(undefined, true)).toBe(false);
  });
});
