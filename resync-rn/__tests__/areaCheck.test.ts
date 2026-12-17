import { expect, test } from '@jest/globals';
import { areaGaps, recommendedSections } from '../src/lib/areaCheck';

const paper = [{ name: 'introduction', role: 'introduction' }, { name: 'objectives', role: 'objectives' }, { name: 'methodology', role: 'methodology' },
  { name: 'results', role: 'results' }, { name: 'conclusion', role: 'conclusion' }, { name: 'appendix', role: null }];
const keys = (chosen: string[], sections = paper) => areaGaps(sections, chosen).map(gap => gap.key);

test('a whole paper has no gap', () => {
  expect(keys(paper.map(section => section.name))).toEqual([]);
});

test('chapters 1 and 3 only: the areas that need findings are named, with what to add', () => {
  const gaps = areaGaps(paper, ['introduction', 'objectives', 'methodology']);
  expect(gaps.map(gap => gap.key)).toEqual(['evidence_consistency', 'logical_support']);
  expect(gaps[0].add.map(item => item.name)).toEqual(['results', 'conclusion']);
  expect(gaps[1].need).toBe('Add Conclusion or Recommendations.');
  expect(gaps[1].add.map(item => item.name)).toEqual(['conclusion']);
});

test('a paper without those sections says so instead of suggesting them', () => {
  const early = paper.slice(0, 3);
  const logical = areaGaps(early, early.map(section => section.name)).find(gap => gap.key === 'logical_support')!;
  expect(logical.add).toEqual([]);
  expect(logical.need).toMatch(/no Results or Conclusion or Recommendations section/);
});

test('one methodology section is not a comparison with itself, two are', () => {
  expect(keys(['methodology', 'introduction'])).toContain('operational_alignment');
  const two = [...paper, { name: 'instruments', role: 'methodology' }];
  expect(keys(['methodology', 'instruments'], two)).not.toContain('operational_alignment');
});

test('the recommendation is the fewest sections that settle the gaps', () => {
  expect(recommendedSections(paper, ['introduction', 'objectives', 'methodology'])).toEqual(['conclusion']);
  expect(recommendedSections(paper, paper.map(section => section.name))).toEqual([]);
  const early = paper.slice(0, 3);
  expect(recommendedSections(early, early.map(section => section.name))).toEqual([]);
});
