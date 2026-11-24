import React from 'react';
import renderer from 'react-test-renderer';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('react-native/Libraries/Animated/Animated', () => {
  class Value {
    public value: number;
    constructor(mockValue: number) { this.value = mockValue; }
  }
  const timing = () => ({ start: (callback?: () => void) => callback?.() });
  const animated = { Value, timing, parallel: (animations: any[]) => ({ start: (callback?: () => void) => { animations.forEach((animation) => animation.start()); callback?.(); } }), View: 'Animated.View' };
  return { ...animated, default: animated };
});

import { NoticeHost } from '../src/components/NoticeHost';
import { dismissNotice, notify } from '../src/services/notify';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 12, right: 0, bottom: 0, left: 0 }) }));

describe('NoticeHost', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    dismissNotice();
  });

  afterEach(() => {
    dismissNotice();
    jest.useRealTimers();
  });

  it('renders the notice, error alert role, and dismisses from its close button', () => {
    let tree: renderer.ReactTestRenderer;
    act(() => { tree = renderer.create(<NoticeHost />); });
    act(() => { notify({ kind: 'error', title: 'Failed', message: 'Try again.' }); });
    const root = tree!;
    expect(root.root.findByProps({ children: 'Failed' })).toBeTruthy();
    expect(root.root.findByProps({ children: 'Try again.' })).toBeTruthy();
    expect(root.root.findByProps({ accessibilityRole: 'alert' })).toBeTruthy();
    act(() => { root.root.findByProps({ accessibilityLabel: 'Dismiss notification' }).props.onPress(); });
    expect(root.root.findAllByProps({ children: 'Failed' })).toHaveLength(0);
    root.unmount();
  });
});
