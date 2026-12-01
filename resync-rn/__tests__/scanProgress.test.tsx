import React from 'react';
import renderer, { act } from 'react-test-renderer';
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

import { BackgroundScanProgress } from '../src/components/scan/BackgroundScanProgress';
import { CHECKS } from '../src/components/scan/AnalyzingView';
import { PressableScale } from '../src/components/PressableScale';
import { clearActiveScan, startActiveScan, updateActiveScan } from '../src/services/activeScan';
import { LONG_PROCESSING_THRESHOLD_MS, scanProgress } from '../src/services/api';

const T0 = new Date('2026-12-01T10:00:00Z').getTime();
const processing = (percent?: number) => ({
  state: 'processing' as const,
  message: 'Analyzing your manuscript',
  ...(percent === undefined ? {} : { percent }),
});

/** Every piece of text the host tree shows. */
const shown = (node: any): string => {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(shown).join('');
  return shown(node.children);
};

/** The popover's percent (the only "NN%" text on screen) and its check title, after opening it. */
const openPopover = (tree: renderer.ReactTestRenderer) => {
  act(() => {
    tree.root.findAllByType(PressableScale)[0].props.onPress();
  });
  const text = shown(tree.toJSON());
  return { percent: text.match(/\d+%/)?.[0], text };
};

const mount = () => {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<BackgroundScanProgress />);
  });
  return tree;
};

describe('scanProgress (the bar value)', () => {
  it('uses the server percent when there is one, kept to 1-99', () => {
    expect(scanProgress(42.6, 0)).toBe(43);
    expect(scanProgress(150, 0)).toBe(99);
    expect(scanProgress(0, 0)).toBe(1);
    expect(scanProgress(60, 10 * LONG_PROCESSING_THRESHOLD_MS)).toBe(60);
  });

  it('falls back to the website estimate without a server percent: 1% at once, toward 95%', () => {
    expect(scanProgress(null, 0)).toBe(1);
    expect(scanProgress(undefined, 150000)).toBe(37);
    expect(scanProgress(null, 300000)).toBe(60);
    expect(scanProgress(null, 600000)).toBe(82);
    expect(scanProgress(null, 3600000)).toBe(94);
  });
});

describe('BackgroundScanProgress popover', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(T0);
  });

  afterEach(() => {
    clearActiveScan();
    jest.useRealTimers();
  });

  it('shows the server percent', () => {
    startActiveScan('Paper', processing());
    updateActiveScan(processing(60));
    const tree = mount();
    expect(openPopover(tree).percent).toBe('60%');
    act(() => tree.unmount());
  });

  it('never goes backwards when the server percent drops or disappears', () => {
    startActiveScan('Paper', processing(60));
    const tree = mount();
    expect(openPopover(tree).percent).toBe('60%');

    act(() => updateActiveScan(processing(40)));
    expect(shown(tree.toJSON())).toContain('60%');

    act(() => updateActiveScan(processing()));
    expect(shown(tree.toJSON())).toContain('60%');
    act(() => tree.unmount());

    // A screen opened later starts from the scan's kept value, not from the lower report
    const later = mount();
    expect(openPopover(later).percent).toBe('60%');
    act(() => later.unmount());
  });

  it('does not drop from the time pacing to a lower server percent', () => {
    startActiveScan('Paper', processing());
    jest.setSystemTime(T0 + LONG_PROCESSING_THRESHOLD_MS / 2);
    const tree = mount();
    expect(openPopover(tree).percent).toBe('18%');

    act(() => updateActiveScan(processing(10)));
    expect(shown(tree.toJSON())).toContain('18%');
    act(() => tree.unmount());
  });

  it('without a server percent behaves as before: time pacing and the matching check', () => {
    startActiveScan('Paper', processing());
    const tree = mount();
    expect(openPopover(tree)).toMatchObject({ percent: '1%' });
    expect(shown(tree.toJSON())).toContain(CHECKS[0].title);

    act(() => tree.unmount());
    jest.setSystemTime(T0 + 150000);
    const later = mount();
    expect(openPopover(later).percent).toBe('37%');
    expect(shown(later.toJSON())).toContain(CHECKS[1].title);
    act(() => later.unmount());
  });

  it('follows the shown percent for the check title', () => {
    startActiveScan('Paper', processing(60));
    const tree = mount();
    openPopover(tree);
    expect(shown(tree.toJSON())).toContain(CHECKS[2].title);
    act(() => tree.unmount());
  });

  it('never shows 100 before the report is ready', () => {
    startActiveScan('Paper', processing());
    jest.setSystemTime(T0 + 10 * LONG_PROCESSING_THRESHOLD_MS);
    const tree = mount();
    expect(openPopover(tree).percent).toBe('93%');

    act(() => updateActiveScan(processing(100)));
    expect(shown(tree.toJSON())).toContain('99%');
    expect(shown(tree.toJSON())).not.toContain('100%');
    act(() => tree.unmount());
  });

  it('shows the same percent on every screen that shows the popover', () => {
    startActiveScan('Paper', processing());
    updateActiveScan(processing(60));
    const first = mount();
    const second = mount();
    expect(openPopover(first).percent).toBe('60%');
    expect(openPopover(second).percent).toBe('60%');
    act(() => {
      first.unmount();
      second.unmount();
    });
  });
});
