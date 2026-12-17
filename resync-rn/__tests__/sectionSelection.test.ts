import { expect, test } from '@jest/globals';
import { chosenSections, enoughSections, isReferenceList, normalizeHeading, offeredSections, selectionToSend, templateSelection } from '../src/lib/sectionSelection';

const OFFERED = ['abstract', 'introduction', 'review of related literature', 'objectives of the study', 'methodology'];
const outline = {
  scan_sections: [...OFFERED, 'references'],
  sections: [...OFFERED.map(name => ({ name, words: 100 })), { name: 'references', words: 20, role: 'references' }],
};

const templateSends = (chapters: { title: string; sections: string[] }[]) =>
  selectionToSend(offeredSections(outline), templateSelection(chapters, outline)) !== undefined;

test('the sections on offer are the ones the server says a scan can use', () => {
  expect(offeredSections(outline)).toEqual([...OFFERED, 'references']);
  expect(offeredSections(null)).toEqual([]);
  expect(isReferenceList(outline, 'references')).toBe(true);
  expect(isReferenceList(outline, 'abstract')).toBe(false);
});

test('an older server without scan_sections offers every section but the reference list', () => {
  expect(offeredSections({ sections: outline.sections })).toEqual(OFFERED);
});

test('with no choice made every section is chosen and nothing is sent', () => {
  expect(chosenSections(OFFERED, null)).toEqual(OFFERED);
  expect(selectionToSend(OFFERED, null)).toBeUndefined();
  expect(selectionToSend(OFFERED, [...OFFERED])).toBeUndefined();
});

test('unticking a section sends the rest, in reading order', () => {
  expect(selectionToSend(OFFERED, ['objectives of the study', 'abstract'])).toEqual(['abstract', 'objectives of the study']);
});

test('a name the server no longer offers is ignored', () => {
  expect(chosenSections(OFFERED, ['abstract', 'gone'])).toEqual(['abstract']);
});

test('a scan needs at least two sections, because a score is how sections agree with each other', () => {
  expect(enoughSections(OFFERED, ['abstract'])).toBe(false);
  expect(enoughSections(OFFERED, [])).toBe(false);
  expect(enoughSections(OFFERED, ['abstract', 'objectives of the study'])).toBe(true);
  expect(enoughSections(OFFERED, null)).toBe(true);
  expect(enoughSections([], null)).toBe(true);
});

test('a heading is compared by its words only', () => {
  expect(normalizeHeading('CHAPTER III: RESEARCH METHODOLOGY')).toBe('research methodology');
  expect(normalizeHeading('Objectives of the Study')).toBe('objectives of the study');
  expect(normalizeHeading('Chapter 2 - Review of Related Literature')).toBe('review of related literature');
});

test('the template keeps the sections its chapters and sections name, and always the reference list', () => {
  const chapters = [
    { title: 'CHAPTER I INTRODUCTION', sections: ['Objectives of the Study'] },
    { title: 'CHAPTER III METHODOLOGY', sections: ['Gantt chart that the paper does not have'] },
  ];
  expect(templateSelection(chapters, outline)).toEqual(['introduction', 'objectives of the study', 'methodology', 'references']);
});

test('deleting chapters from the template leaves them out of the scan', () => {
  const chapters = [{ title: 'Introduction', sections: [] }, { title: 'Objectives of the Study', sections: [] }];
  expect(templateSelection(chapters, outline)).toEqual(['introduction', 'objectives of the study', 'references']);
  expect(templateSends(chapters)).toBe(true);
});

test('no template, or one naming fewer than two sections of the paper, scans every section', () => {
  expect(templateSelection([], outline)).toBeNull();
  expect(templateSelection([{ title: 'Findings', sections: [] }], outline)).toBeNull();
  expect(templateSelection([{ title: 'Introduction', sections: [] }], outline)).toBeNull();
  expect(templateSelection([{ title: 'Introduction', sections: ['Methodology'] }], null)).toBeNull();
});
