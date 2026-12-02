import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { describe, expect, it, jest } from '@jest/globals';
import { FixCard } from '../src/components/report/FixCard';
import type { FixCard as FixCardData } from '../src/data/report';

/** Every piece of text on screen, in order, joined by line breaks. */
const screenText = (node: unknown): string => {
  const leaves: string[] = [];
  const walk = (value: unknown) => {
    if (value == null || typeof value === 'boolean') return;
    if (typeof value === 'string' || typeof value === 'number') leaves.push(String(value));
    else if (Array.isArray(value)) value.forEach(walk);
    else if (typeof value === 'object' && 'children' in value) walk((value as { children: unknown }).children);
  };
  walk(node);
  return leaves.join('\n');
};

const edit: FixCardData = {
  pairOrder: 7,
  level: 'Moderate',
  tag: 'Moderate: mismatch to review',
  title: 'Different number of respondents',
  why: 'Abstract says 60 respondents, but Conclusion says 120.',
  foundBy: 'Headcount check: the number of participants is compared across the two parts · a fixed rule, the same on every scan',
  items: [{ id: 'e1', kind: 'edit', section: 'conclusion', sectionLabel: 'Conclusion', quote: 'The conclusion is limited to the 120 students of one school.', revision: 'The conclusion is limited to the 60 students of one school.', placement: null }],
};

const add: FixCardData = {
  pairOrder: 27,
  level: 'Suggestion',
  tag: 'Missing link (−3 points, Logical Support)',
  title: 'Conclusion and Recommendations need a clearer connection.',
  why: 'Recommendations comes right after Conclusion, but nothing tells the reader how one leads to the other, so the move between them feels sudden. The sentences below make that step clear.',
  foundBy: 'AI review: a linking sentence between the two parts',
  items: [
    { id: 'a1', kind: 'add', section: 'conclusion', sectionLabel: 'Conclusion', quote: null, revision: 'This leads into the next part of the study.', placement: 'end', anchor: 'The conclusion is limited to the 120 students of one school.' },
    { id: 'a2', kind: 'add', section: 'recommendations', sectionLabel: 'Recommendations', quote: null, revision: 'Building on the previous part, this section continues the study.', placement: 'start', anchor: 'Mathematics teachers are encouraged to schedule short weekly reviews.' },
  ],
};

const note: FixCardData = {
  pairOrder: 12,
  level: 'Minor',
  tag: 'Minor: small mismatch',
  title: 'Two samples are described differently',
  why: 'The sample size is stated two ways.',
  items: [{ id: 'n1', kind: 'note', section: 'results and discussion', sectionLabel: 'Results and Discussion', quote: 'The sample had 60 students.', revision: 'Report both group sizes in the results.', placement: null }],
};

const render = (card: FixCardData, onShowPlacement?: (section: string, placement: 'start' | 'end') => void) => {
  const onShowWhere = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<FixCard card={card} onShowWhere={onShowWhere} onShowPlacement={onShowPlacement} />);
  });
  // One press handler per "Show me where" button, in order (the test renderer reports each Pressable at more than one level)
  const showButtons = () => [...new Set(tree.root.findAll((node) => node.props.accessibilityLabel === 'Show me where' && typeof node.props.onPress === 'function').map((node) => node.props.onPress as () => void))]
    .map((onPress) => ({ props: { onPress } }));
  return { tree, onShowWhere, showButtons, text: () => screenText(tree.toJSON()) };
};

describe('FixCard', () => {
  it('shows an edit as: where, the quoted sentence, the change to make, and no copy button', () => {
    const { text } = render(edit);
    const shown = text();
    expect(shown).toContain('Moderate: mismatch to review');
    expect(shown).toContain('Different number of respondents');
    expect(shown).toContain('Abstract says 60 respondents, but Conclusion says 120.');
    expect(shown).toContain('Found by:');
    expect(shown).toContain('Headcount check: the number of participants is compared across the two parts · a fixed rule, the same on every scan');
    expect(shown).toContain('In Conclusion, change:');
    expect(shown).toContain('“The conclusion is limited to the 120 students of one school.”');
    expect(shown).toContain('To:');
    expect(shown).toContain('The conclusion is limited to the 60 students of one school.');
    expect(shown).not.toContain('Copy sentences');
  });

  it('shows two linking sentences with their order, place and anchor', () => {
    const { text } = render(add);
    const shown = text();
    expect(shown).toContain('Missing link (−3 points, Logical Support)');
    expect(shown).toContain('Conclusion and Recommendations need a clearer connection.');
    expect(shown).toContain('The sentences below make that step clear.');
    expect(shown).toContain('Sentence 1 of 2: add at the end of Conclusion');
    expect(shown).toContain('This leads into the next part of the study.');
    expect(shown).toContain('Goes right after “The conclusion is limited to the 120 students of one school.”');
    expect(shown).toContain('Sentence 2 of 2: add at the beginning of Recommendations');
    expect(shown).toContain('Goes right before “Mathematics teachers are encouraged to schedule short weekly reviews.”');
    expect(shown).not.toContain('Copy sentences');
  });

  it('shows a note as an instruction in an amber box, never as a sentence to paste', () => {
    const { text } = render(note);
    const shown = text();
    expect(shown).toContain('In Results and Discussion:');
    expect(shown).toContain('“The sample had 60 students.”');
    expect(shown).toContain('What to do:');
    expect(shown).toContain('Report both group sizes in the results.');
    expect(shown).not.toContain('To:');
    expect(shown).not.toContain('Copy sentences');
  });

  it('shows the missing-link text when a pair has no sentence to add', () => {
    const { text } = render({
      pairOrder: 27, level: 'Suggestion', tag: 'Missing link (no points lost)', title: 'A and B need a clearer connection.', why: 'B comes right after A, but nothing tells the reader how one leads to the other, so the move between them feels sudden.', items: [], missingLink: { a: 'A', b: 'B', sectionA: 'A', sectionB: 'B' },
    });
    expect(text()).toContain('No suggested sentence was written for this pair this time. Scan again to get one.');
    expect(text()).toContain('Add one sentence at the end of A that says what B covers next');
  });

  it('shows, for every area that lost points on the pair, why, what is lacking and what to improve', () => {
    const notes = [
      { name: 'context_alignment', label: 'Context Alignment', measures: 'whether the text stays aligned with the purpose and context the paper sets up', credit: '0.25 of 1.0', points: '−5.77 points of this area',
        reason: 'The model rated these two parts 38% in this area, below 50%, so this check earns 0.25.', lacking: 'nothing ties the second part back to the purpose', improve: 'say in one sentence how the second part continues that purpose', rule: 'loose_link' },
      { name: 'logical_support', label: 'Logical Support', measures: 'whether statements are backed up by the surrounding text', credit: '0.5 of 1.0', points: '',
        reason: 'The model rated these two parts 41% in this area, below 50%, so this check earns 0.5.', lacking: 'nothing shows how the point of the first part leads to the second', improve: 'say how the first part leads to the second', rule: 'loose_link' },
    ];
    const shown = render({ ...edit, areaNotes: notes, areaTogether: 'These 2 areas lost points for the same reason: nothing joins these two parts.' }).text();
    expect(shown).toContain('Why points were lost, area by area');
    expect(shown).toContain('Context Alignment');
    expect(shown).toContain('Logical Support');
    expect(shown).toContain('What is lacking:');
    expect(shown).toContain('To improve:');
    expect(shown).toContain('Context Alignment checks whether the text stays aligned with the purpose and context the paper sets up.');
    expect(shown).toContain('same reason: nothing joins these two parts');
    expect(render(edit).text()).not.toContain('Why points were lost');
  });

  it('puts "n of total · " before the tag when the list has more than one card, and not for a single card', () => {
    expect(render({ ...edit, index: 1, total: 3 }).text()).toContain('1 of 3 · ');
    expect(render({ ...edit, index: 1, total: 3 }).text()).toContain('Moderate: mismatch to review');
    expect(render({ ...edit, index: 1, total: 1 }).text()).not.toContain(' of 1 · ');
  });

  it('shows a missing link with its two "Show me" buttons, which scroll to the end of A and the start of B', () => {
    const onShowPlacement = jest.fn();
    const link: FixCardData = {
      pairOrder: 27, level: 'Suggestion', tag: 'Weak link: Logical Support', title: 'Conclusion and Recommendations need a clearer connection.', why: 'Recommendations comes right after Conclusion.', items: [],
      missingLink: { a: 'Conclusion', b: 'Recommendations', sectionA: 'conclusion', sectionB: 'recommendations' },
    };
    const { showButtons, text, tree } = render(link, onShowPlacement);
    const shown = text();
    expect(shown).toContain('Show me the end of Conclusion');
    expect(shown).toContain('Show me the start of Recommendations');
    const press = (label: string) => act(() => tree.root.findAll((node) => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0].props.onPress());
    press('Show me the end of Conclusion');
    press('Show me the start of Recommendations');
    expect(onShowPlacement.mock.calls).toEqual([['conclusion', 'end'], ['recommendations', 'start']]);
    expect(showButtons()).toHaveLength(0);
  });

  it('hides the "Show me" buttons of a missing link when no handler is given', () => {
    const { text, tree } = render({
      pairOrder: 27, level: 'Suggestion', tag: 'Missing link (no points lost)', title: 'A and B need a clearer connection.', why: 'B comes right after A.', items: [],
      missingLink: { a: 'A', b: 'B', sectionA: 'A', sectionB: 'B' },
    });
    expect(text()).toContain('What to do');
    expect(text()).not.toContain('Show me the end of A');
    expect(tree.root.findAll((node) => typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityLabel.startsWith('Show me the')).length).toBe(0);
  });

  it('passes the item to the handler when its "Show me where" button is pressed', () => {
    const { showButtons, onShowWhere } = render(add);
    expect(showButtons()).toHaveLength(2);
    act(() => showButtons()[1].props.onPress());
    expect(onShowWhere).toHaveBeenCalledWith(add.items[1]);
  });
});
