import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { describe, expect, it, jest } from '@jest/globals';
import { LeaveReportDialog } from '../src/components/LeaveReportDialog';

jest.mock('react-native-linear-gradient', () => 'Gradient');
// The sheet's slide animation would outlive the test; its content is what is checked here
jest.mock('../src/components/BottomSheet', () => ({ BottomSheet: ({ visible, children }: { visible: boolean; children: React.ReactNode }) => (visible ? children : null) }));

const render = (busy: boolean, handlers: { onDownload?: () => void; onStay?: () => void; onLeave?: () => void } = {}) => {
  const props = { onDownload: jest.fn(), onStay: jest.fn(), onLeave: jest.fn(), ...handlers };
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<LeaveReportDialog visible title="My essay" score={81.4} busy={busy} {...props} />);
  });
  const press = (label: string) => act(() => tree.root.findByProps({ accessibilityLabel: label }).props.onPress());
  return { tree, props, press };
};

describe('LeaveReportDialog', () => {
  it('shows the warning text, the score and title row and the red pill', () => {
    const { tree } = render(false);
    const texts = tree.root.findAllByType('Text' as never).map((node) => node.props.children);
    expect(texts).toContain('Download before you go');
    expect(texts).toContain('Reports aren’t stored. If you leave now, this one is gone for good.');
    expect(texts).toContain('My essay');
    expect(texts).toContain('Deleted if you leave');
    expect(texts).toContain(81);
  });

  it('routes each button to its handler', () => {
    const { press, props } = render(false);
    press('Download PDF');
    press('Stay here');
    press('Leave without saving');
    expect(props.onDownload).toHaveBeenCalledTimes(1);
    expect(props.onStay).toHaveBeenCalledTimes(1);
    expect(props.onLeave).toHaveBeenCalledTimes(1);
  });

  it('disables every button while busy', () => {
    const { tree } = render(true);
    const buttons = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button');
    expect(buttons.length).toBe(3);
    buttons.forEach((button) => expect(button.props.accessibilityState?.disabled).toBe(true));
  });
});
