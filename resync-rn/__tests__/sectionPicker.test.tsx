import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { expect, it, jest } from '@jest/globals';
import { AreaWarning } from '../src/components/scan/AreaWarning';
import { SectionPicker } from '../src/components/scan/SectionPicker';

it('lists each section with a check box and reports the one that was tapped', () => {
  const onToggle = jest.fn();
  let screen!: ReactTestRenderer;
  act(() => { screen = create(<SectionPicker names={['abstract', 'methodology']} chosen={['abstract']} onToggle={onToggle} />); });
  const row = screen.root.findByProps({ accessibilityLabel: 'Scan methodology' });
  expect(row.props.accessibilityState).toEqual({ checked: false, disabled: false });
  act(() => { row.props.onPress(); });
  expect(onToggle).toHaveBeenCalledWith('methodology');
  expect(JSON.stringify(screen.toJSON())).toContain('Not scanned');
});

it('warns about score areas with nothing to compare and adds the recommended sections with "+ Add"', () => {
  const onAdd = jest.fn();
  const gaps = [{ key: 'logical_support', label: 'Logical Support', add: [{ name: 'conclusion', role: 'conclusion' }], need: 'Add Conclusion.' }];
  let screen!: ReactTestRenderer;
  act(() => { screen = create(<AreaWarning gaps={gaps} recommended={['conclusion']} onAdd={onAdd} />); });
  const text = JSON.stringify(screen.toJSON());
  expect(text).toContain('Not checkable yet');
  expect(text).toContain('Logical Support');
  const add = screen.root.findByProps({ accessibilityLabel: 'Add conclusion' });
  act(() => { add.props.onPress(); });
  expect(onAdd).toHaveBeenCalledWith(['conclusion']);
});

it('shows nothing when every area can be compared', () => {
  let screen!: ReactTestRenderer;
  act(() => { screen = create(<AreaWarning gaps={[]} recommended={[]} onAdd={jest.fn()} />); });
  expect(screen.toJSON()).toBeNull();
});
