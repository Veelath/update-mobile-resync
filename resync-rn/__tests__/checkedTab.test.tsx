import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { describe, expect, it, jest } from '@jest/globals';
import { CheckedTab } from '../src/components/report/CheckedTab';
import { checkedCounts } from '../src/data/report';
import type { BackendScanResult } from '../src/data/scans';
import high from './fixtures/scoring/high.unlocked.json';
import locked from './fixtures/scoring/high.locked.json';

const high$ = high as unknown as BackendScanResult;
const locked$ = locked as unknown as BackendScanResult;

/** Every piece of text in a rendered tree, nested texts joined in order (element props, for finding buttons). */
const textOf = (node: any): string => {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return textOf(node.props?.children);
};

/** Every piece of text the host tree shows (toJSON nodes keep their text in `children`). */
const shown = (node: any): string => {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(shown).join('');
  return shown(node.children);
};
const allText = (tree: renderer.ReactTestRenderer) => shown(tree.toJSON());

const render = (result: BackendScanResult, onShowPassage?: (section: string, text: string, part: 'start' | 'end') => void) => {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<CheckedTab result={result} onShowPassage={onShowPassage} />);
  });
  return tree;
};

/** Presses the first button whose text contains `label`. */
const press = (tree: renderer.ReactTestRenderer, label: string) => {
  const button = tree.root.findAll((node) => node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function'
    && textOf(node).includes(label))[0];
  if (!button) throw new Error(`No button with "${label}"`);
  act(() => {
    button.props.onPress();
  });
};

describe('What we checked: lists', () => {
  it('starts with both lists closed: no basis text, no pairs', () => {
    const text = allText(render(high$));
    expect(text).toContain('Part to next part');
    expect(text).toContain('Parts that must agree');
    expect(text).not.toContain('How these were checked:');
    expect(text).not.toContain('Abstract ↔ Conclusion');
    expect(text).not.toContain('Abstract and Conclusion (3 parts)');
  });

  it('shows the BASIS text and the far-apart groups when "Parts that must agree" is opened', () => {
    const tree = render(high$);
    press(tree, 'Parts that must agree');
    const text = allText(tree);
    expect(text).toContain('How these were checked: Parts far apart that must say the same thing');
    expect(text).not.toContain('How these were checked: Each part and the part right after it');
    expect(text).toContain('Abstract and Conclusion (3 parts)');
  });

  it('gives the counts line of each list from checkedCounts', () => {
    const counts = checkedCounts(high$.manuscript_flow ?? []);
    expect(counts.next).toEqual({ total: 8, reviewed: 8, problems: 0, links: 1 });
    expect(counts.far).toEqual({ total: 19, reviewed: 19, problems: 1, links: 0 });
    const text = allText(render(high$));
    expect(text).toContain('8 pairs checked · 1 needs a linking sentence');
    expect(text).toContain('19 pairs checked · 1 with a problem');
  });

  it('closes the other list when one is opened', () => {
    const tree = render(high$);
    press(tree, 'Part to next part');
    expect(allText(tree)).toContain('How these were checked: Each part and the part right after it');
    press(tree, 'Parts that must agree');
    const text = allText(tree);
    expect(text).toContain('How these were checked: Parts far apart');
    expect(text).not.toContain('How these were checked: Each part and the part right after it');
  });
});

describe('What we checked: pairs and the objective', () => {
  it('shows the general objective box with its sentence and section', () => {
    const text = allText(render(high$));
    expect(text).toContain("Your paper's general objective");
    expect(text).toContain('The study aimed to determine the effect of weekly spaced review practice');
    expect(text).toContain('Found in Statement of the Problem.');
  });

  it('shows the cost and the finding when the Moderate abstract and conclusion pair is opened', () => {
    const onShowPassage = jest.fn();
    const tree = render(high$, onShowPassage);
    press(tree, 'Parts that must agree');
    press(tree, 'Abstract and Conclusion (3 parts)');
    press(tree, 'Abstract ↔ Conclusion');
    const text = allText(tree);
    expect(text).toContain('Problem');
    expect(text).toContain('This cost your score 3.75 points.');
    expect(text).toContain('Different number of respondents');
    expect(text).toContain('The text we read');
    press(tree, 'Show me where');
    expect(onShowPassage).toHaveBeenCalledWith('abstract', expect.stringContaining('This study determined whether'), 'start');
  });

  it('shows "The compared text is in the full report." for a locked report', () => {
    const tree = render(locked$);
    press(tree, 'Parts that must agree');
    press(tree, 'Abstract and Conclusion (3 parts)');
    press(tree, 'Abstract ↔ Conclusion');
    const text = allText(tree);
    expect(text).toContain('The compared text is in the full report.');
    expect(text).not.toContain('Different number of respondents');
  });

  it('never shows the old "All clear" sentence', () => {
    const tree = render(high$);
    press(tree, 'Parts that must agree');
    press(tree, 'Part to next part');
    expect(allText(tree)).not.toContain('Minor vocabulary difference');
    const lockedTree = render(locked$);
    press(lockedTree, 'Parts that must agree');
    expect(allText(lockedTree)).not.toContain('Minor vocabulary difference');
  });
});

describe('missing link status', () => {
  it('a pair that lost points for a missing link reads "Needs a linking sentence", never "Fine"', () => {
    const { statusText } = require('../src/components/report/CheckedTab');
    expect(statusText('Missing link')).toBe('Needs a linking sentence');
    expect(statusText('Missing link (tip)')).toBe('Needs a linking sentence');
    expect(statusText('No issue found')).toBe('Fine');
  });
});
