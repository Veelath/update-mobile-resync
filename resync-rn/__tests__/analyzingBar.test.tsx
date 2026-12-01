import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, jest } from '@jest/globals';
import { AnalyzingView } from '../src/components/scan/AnalyzingView';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock('react-native-linear-gradient', () => 'Gradient');
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Svg: 'Svg', Circle: 'Circle', Rect: 'Rect', Defs: 'Defs', Pattern: 'Pattern', RadialGradient: 'RadialGradient', Stop: 'Stop', Mask: 'Mask' }));
jest.mock('../src/services/activeScan', () => ({ useActiveScan: () => null }));
jest.mock('../src/components/LineIcon', () => ({ LineIcon: () => null }));
jest.mock('../src/components/Rise', () => ({ Rise: ({ children }: { children: React.ReactNode }) => children }));

const render = (percent?: number) => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<AnalyzingView progress={{ state: 'processing', message: 'Analyzing your manuscript', percent }} onBackground={() => {}} />);
  });
  return renderer;
};

describe('AnalyzingView progress bar', () => {
  it('shows the server percent in the bar and beside the label', () => {
    const renderer = render(40);
    const bar = renderer.root.find((n) => n.props.accessibilityRole === 'progressbar' && n.props.accessibilityValue);
    expect(bar.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 40 });
    expect(renderer.root.findAll((n) => Array.isArray(n.props.children) && n.props.children.join('') === '40%').length).toBeGreaterThan(0);
  });

  it('starts at the website estimate (1%) when the server sends no progress', () => {
    const renderer = render(undefined);
    const bar = renderer.root.find((n) => n.props.accessibilityRole === 'progressbar' && n.props.accessibilityValue);
    expect(bar.props.accessibilityValue.now).toBe(1);
  });
});
