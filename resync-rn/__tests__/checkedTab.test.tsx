import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { describe, expect, it, jest } from '@jest/globals';
import { CheckedTab, statusText } from '../src/components/report/CheckedTab';
import type { BackendScanResult } from '../src/data/scans';
import high from './fixtures/scoring/2026-12-01/high.unlocked.json';
import locked from './fixtures/scoring/2026-12-01/high.locked.json';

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

const TITLES = ['Neighbor Pairs', 'Cross-Section Pairs'];

/** Presses the button whose whole text is `label`. */
const pressExact = (tree: renderer.ReactTestRenderer, label: string) => {
  const button = tree.root.findAll((node) => node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function'
    && textOf(node) === label)[0];
  if (!button) throw new Error(`No button "${label}"`);
  act(() => {
    button.props.onPress();
  });
};

/** Opens every list, group and pair once, each on its own (opening one closes the others), and returns the text shown after each step. */
const openEach = (tree: renderer.ReactTestRenderer) => {
  const steps: string[] = [];
  const tried = new Set<string>();
  const closed = () => [...new Set(tree.root.findAll((node) => node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function'
    && node.props.accessibilityState?.expanded === false).map(textOf))].filter((label) => !tried.has(label) && !label.includes(' checked'));
  for (const title of TITLES) {
    press(tree, title);
    steps.push(allText(tree));
    for (let next = closed(); next.length > 0; next = closed()) {
      tried.add(next[0]);
      pressExact(tree, next[0]);
      steps.push(allText(tree));
    }
  }
  return steps;
};

describe('Pairings: the three lists', () => {
  it('starts with the two lists closed: titles and counts only, no basis text, no pairs', () => {
    const text = allText(render(high$));
    expect(text).toContain('Neighbor Pairs8 pairs checked · no problems found');
    expect(text).toContain('Cross-Section Pairs19 pairs checked · 1 with a problem');
    expect(text).not.toContain('Objective Pairs');
    expect(text).not.toContain('How these were checked:');
    // the redesign names the pairs that don't agree up front; the full list underneath stays closed
    expect(text).toContain('SHOULD AGREE, BUT DON’T');
    expect(text).not.toContain('Abstract and Conclusion (3 parts)');
  });

  it('shows the BASIS text of the list opened, and the Cross-Section groups', () => {
    const tree = render(high$);
    press(tree, 'Cross-Section Pairs');
    const text = allText(tree);
    expect(text).toContain('How these were checked: Parts that are far apart but must say the same thing');
    expect(text).not.toContain('How these were checked: Your paper is read from its first part');
    expect(text).toContain('Abstract and Conclusion (3 parts)');
  });

  it('the Neighbor Pairs basis is the website text, and a weak link reads "Weakly connected: needs a linking sentence"', () => {
    const tree = render(high$);
    press(tree, 'Neighbor Pairs');
    const text = allText(tree);
    expect(text).toContain('How these were checked: Your paper is read from its first part to its last.');
    expect(text).toContain('Conclusion → Recommendations');
    expect(text).toContain('Weakly connected: needs a linking sentence');
  });

  it('Cross-Section Pairs holds the objective pairs too, the objective ones first and the basis says so', () => {
    const tree = render(high$);
    press(tree, 'Cross-Section Pairs');
    const text = allText(tree);
    expect(text).toContain('How these were checked: Parts that are far apart but must say the same thing. Your objective or purpose comes first');
    const objectivePair = text.indexOf('Abstract ↔ Statement of the Problem');
    expect(objectivePair).toBeGreaterThan(-1);
    expect(objectivePair).toBeLessThan(text.indexOf('Abstract and Conclusion (3 parts)'));
  });

  it('closes the other lists when one is opened', () => {
    const tree = render(high$);
    press(tree, 'Neighbor Pairs');
    expect(allText(tree)).toContain('How these were checked: Your paper is read from its first part');
    press(tree, 'Cross-Section Pairs');
    const text = allText(tree);
    expect(text).toContain('How these were checked: Parts that are far apart');
    expect(text).not.toContain('How these were checked: Your paper is read from its first part');
  });
});

describe('Pairings: the objective and pairs', () => {
  it('shows the general objective box with its sentence, section and the website text', () => {
    const text = allText(render(high$));
    expect(text).toContain("Your paper's general objective");
    expect(text).toContain('The study aimed to determine the effect of weekly spaced review practice');
    expect(text).toContain('Found in Statement of the Problem. The Methodology, Results, Discussion and Conclusion are each checked against it (see "Cross-Section Pairs").');
  });

  it('shows the finding of the Moderate abstract and conclusion pair, in Cross-Section Pairs, with "Problem"', () => {
    const onShowPassage = jest.fn();
    const tree = render(high$, onShowPassage);
    press(tree, 'Cross-Section Pairs');
    press(tree, 'Abstract and Conclusion (3 parts)');
    expect(allText(tree)).toContain('Abstract and Conclusion (3 parts)!Problem');
    press(tree, 'Abstract ↔ Conclusion');
    const text = allText(tree);
    expect(text).toContain('Abstract ↔ Conclusion!Problem');
    expect(text).toContain('What was checked:');
    expect(text).toContain('Different number of respondents');
    expect(text).toContain('The text we read');
    press(tree, 'Show me where');
    expect(onShowPassage).toHaveBeenCalledWith('abstract', expect.stringContaining('This study determined whether'), 'start');
  });

  it('shows no point tables and no cost sentence in any step, with every list, group and pair opened in turn', () => {
    const tree = render(high$);
    const text = openEach(tree).join('\n');
    expect(text).toContain('What was checked:');
    expect(text).toContain('Different number of respondents');
    expect(text).not.toContain('Show the points in each area');
    expect(text).not.toContain('This cost your score');
    expect(text).not.toContain('Part to next part');
    expect(text).not.toContain('Parts that must agree');
    expect(text).not.toContain('What we checked:');
  });

  it('shows "The compared text is in the full report." for a locked report', () => {
    const tree = render(locked$);
    press(tree, 'Cross-Section Pairs');
    press(tree, 'Abstract and Conclusion (3 parts)');
    press(tree, 'Abstract ↔ Conclusion');
    const text = allText(tree);
    expect(text).toContain('The compared text is in the full report.');
    expect(text).not.toContain('Different number of respondents');
  });

  it('never shows the old "All clear" sentence', () => {
    const tree = render(high$);
    press(tree, 'Cross-Section Pairs');
    press(tree, 'Neighbor Pairs');
    expect(allText(tree)).not.toContain('Minor vocabulary difference');
    const lockedTree = render(locked$);
    press(lockedTree, 'Cross-Section Pairs');
    expect(allText(lockedTree)).not.toContain('Minor vocabulary difference');
  });
});

describe('missing link status', () => {
  it('a link problem reads as the website does, never "Fine"', () => {
    expect(statusText('Missing link')).toBe('Needs a linking sentence');
    expect(statusText('Missing link (tip)')).toBe('Needs a linking sentence');
    expect(statusText('Weak link')).toBe('Weakly connected: needs a linking sentence');
    expect(statusText('No issue found')).toBe('Fine');
  });
});
