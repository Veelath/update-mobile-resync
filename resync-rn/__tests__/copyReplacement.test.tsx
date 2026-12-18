import React from 'react';
import { Clipboard, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { expect, jest, test } from '@jest/globals';
import { FixCard } from '../src/components/report/FixCard';

test('Copy replacement copies only the suggested sentence and shows the reason apart', () => {
  jest.useFakeTimers();
  const set = jest.spyOn(Clipboard, 'setString').mockImplementation(() => undefined);
  const card = { pairOrder: 1, level: 'Minor', tag: '', title: 't', why: 'w', items: [{ id: 'r', kind: 'edit', section: 's', sectionLabel: 'S', quote: 'old', revision: 'The new sentence.', placement: null, reason: 'Matches the other section.' }] };
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<FixCard card={card as never} onShowWhere={() => undefined} onShowPlacement={() => undefined} />); });
  const button = tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => t.props.children === 'Copy replacement'))[0];
  act(() => { button.props.onPress(); });
  expect(set).toHaveBeenCalledWith('The new sentence.');
  expect(JSON.stringify(tree.toJSON())).toContain('Why this works: Matches the other section.');
  act(() => { jest.runAllTimers(); });
  jest.useRealTimers();
});
