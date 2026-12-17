import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('../src/config.local', () => ({
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'test-anon-key',
}), { virtual: true });
jest.mock('../src/services/supabase', () => ({
  AUTH_REDIRECT_URL: 'com.resync.app://auth/callback',
  supabase: { auth: { getSession: jest.fn() } },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(), setItem: jest.fn(),
}));
jest.mock('../src/services/session', () => ({ saveSession: jest.fn() }));
jest.mock('react-native-linear-gradient', () => 'Gradient');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));

import { AnalyzingView } from '../src/components/scan/AnalyzingView';
import { RESY_LINES } from '../src/components/resy/resyLines';
import { PressableScale } from '../src/components/PressableScale';

/** Every piece of text the tree shows, in order. */
const shown = (node: any): string => {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(shown).join('');
  return shown(node.children);
};

const render = (progress: Parameters<typeof AnalyzingView>[0]['progress'], onBackground = jest.fn()) => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<AnalyzingView progress={progress} onBackground={onBackground} />);
  });
  return { tree, onBackground };
};

describe('AnalyzingView', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-01T10:00:00Z'));
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows the real server percent and the scan wording', () => {
    const { tree } = render({ state: 'processing', message: 'Checking section links…', percent: 42 });
    const text = shown(tree.toJSON());
    expect(text).toContain('Analyzing your manuscript');
    expect(text).toContain('Your scan is in progress…');
    expect(text).toContain('42%');
    expect(text).toContain('Checking section links…');
    expect(text).toContain('Feel free to close this page. Your report will be on your dashboard when it is done.');
  });

  it('paces the bar from time when the server reports no progress', () => {
    const { tree } = render({ state: 'processing', message: 'Analyzing your manuscript' });
    expect(shown(tree.toJSON())).toContain('0%');
  });

  it('says Sending while the manuscript is being sent', () => {
    const { tree } = render({ state: 'sending', message: 'Sending your manuscript' });
    const text = shown(tree.toJSON());
    expect(text).toContain('Sending your manuscript');
    expect(text).toContain('Sending your manuscript…');
    expect(text).not.toContain('Analyzing your manuscript');
    expect(text).toContain('Hi, I’m Resy! Send me your paper and please keep this page open.');
  });

  it('shows one Resy line at a time and changes it as time passes', () => {
    const { tree } = render({ state: 'processing', message: 'Analyzing your manuscript', percent: 10 });
    expect(shown(tree.toJSON())).toContain(RESY_LINES[0]);
    expect(shown(tree.toJSON())).not.toContain(RESY_LINES[1]);

    act(() => {
      jest.advanceTimersByTime(4000);
    });
    const text = shown(tree.toJSON());
    expect(text).toContain(RESY_LINES[1]);
    expect(text).not.toContain(RESY_LINES[0]);
  });

  it('keeps the background button working', () => {
    const { tree, onBackground } = render({ state: 'processing', message: 'Analyzing your manuscript' });
    act(() => {
      tree.root.findByType(PressableScale).props.onPress();
    });
    expect(onBackground).toHaveBeenCalledTimes(1);
  });
});
