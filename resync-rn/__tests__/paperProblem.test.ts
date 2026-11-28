import { describe, expect, it } from '@jest/globals';
import { blocksScan, paperProblemTitle } from '../src/services/paperProblem';

describe('paperProblemTitle', () => {
  it.each([
    ['Could not read this document because it does not match the uploaded template: only 3 of the template\'s 12 headings are in the manuscript. Upload the manuscript written with this template, or change the template.', 'This manuscript does not match your template'],
    ['Could not read this document because it is a scanned file.', 'This looks like a scanned document'],
    ['This document looks like a scan of a paper.', 'This looks like a scanned document'],
    ['Could not read this document because it has two columns.', 'Two columns are not supported'],
    ['This document is two-column.', 'Two columns are not supported'],
    ['Could not read this document because it is handwritten.', 'We could not read this document'],
    ['Could not read this document because it is in a language other than English.', 'We could not read this document'],
    ['This does not look like a research paper.', 'This does not look like a research paper'],
  ])('titles %s', (why, title) => {
    expect(paperProblemTitle(why)).toBe(title);
  });
});

describe('blocksScan', () => {
  const mismatch = { looks_like_paper: false, paper_problem: 'Could not read this document because it does not match the uploaded template: only 3 of the template\'s 12 headings are in the manuscript.' };
  const notPaper = { looks_like_paper: false, paper_problem: 'This does not look like a research paper.' };

  it('blocks a not-a-paper without a template', () => {
    expect(blocksScan(notPaper, false)).toBe(true);
  });

  it('does not block a generic not-a-paper when a template is selected', () => {
    expect(blocksScan(notPaper, true)).toBe(false);
  });

  it('blocks a template mismatch when a template is selected', () => {
    expect(blocksScan(mismatch, true)).toBe(true);
  });

  it('does not block when looks_like_paper is true or the outline is missing', () => {
    expect(blocksScan({ looks_like_paper: true, paper_problem: null }, false)).toBe(false);
    expect(blocksScan({ looks_like_paper: true, paper_problem: 'does not match the uploaded template' }, true)).toBe(false);
    expect(blocksScan(null, false)).toBe(false);
    expect(blocksScan(undefined, true)).toBe(false);
  });
});
