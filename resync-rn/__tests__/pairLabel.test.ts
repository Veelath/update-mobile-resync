import { expect, test } from '@jest/globals';
import { pairLabel, problemNote } from '../src/lib/pairLabel';

test('a problem inside one section is named after that section, as the website does', () => {
  expect(pairLabel({ section_a: 'abstract', section_b: 'network design', within: 'network design' })).toBe('Inside network design');
  expect(pairLabel({ section_a: 'abstract', section_b: 'results' })).toBe('abstract ↔ results');
  expect(pairLabel({ section_a: 'a', section_b: 'b', within: 'b' }, (name) => name.toUpperCase())).toBe('Inside B');
  expect(problemNote({ within: 'x' })).toBe('Two statements in this section disagree.');
  expect(problemNote({})).toBe('These should agree, but don’t.');
});
