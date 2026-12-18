import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { Animated } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ReportScreen } from '../src/screens/ReportScreen';
import { BuyCreditsSheet } from '../src/components/credits/BuyCreditsSheet';
import { getAllScans, unlockScan } from '../src/services/scanRepository';
import { useCreditBalance } from '../src/services/credits';
import moderateLocked from './fixtures/scoring/moderate.locked.json';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock('react-native-linear-gradient', () => 'Gradient');
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Circle: 'Circle', Path: 'Path', Polygon: 'Polygon', G: 'G', Rect: 'Rect', Ellipse: 'Ellipse' }));
jest.mock('../src/services/api', () => ({}));
jest.mock('../src/services/session', () => ({ getSession: jest.fn(async () => ({ userName: 'Test Student' })) }));
jest.mock('../src/services/credits', () => ({ useCreditBalance: jest.fn() }));
jest.mock('../src/services/scanRepository', () => ({ getAllScans: jest.fn(), unlockScan: jest.fn() }));
jest.mock('../src/services/notify', () => ({ notify: jest.fn() }));
jest.mock('../src/services/reportPdfFile', () => ({ saveReportPdf: jest.fn(), shareReportPdf: jest.fn() }));
jest.mock('../src/services/leaveReport', () => ({ leaveReport: jest.fn() }));
jest.mock('../src/components/credits/BuyCreditsSheet', () => ({ BuyCreditsSheet: jest.fn(() => null) }));
jest.mock('../src/components/BottomSheet', () => ({ BottomSheet: ({ visible, children }: { visible: boolean; children: React.ReactNode }) => (visible ? children : null) }));
jest.mock('../src/components/LeaveReportDialog', () => ({ LeaveReportDialog: () => null }));
jest.mock('../src/components/NoticeHost', () => ({ NoticeHost: () => null }));
jest.mock('../src/components/LineIcon', () => ({ LineIcon: () => null }));
jest.mock('../src/components/scan/BackgroundScanProgress', () => ({ BackgroundScanProgress: () => null }));
jest.mock('../src/components/report/AreaExplainer', () => ({ AreaExplainer: () => null }));
jest.mock('../src/components/report/OverallExplainer', () => ({ OverallExplainer: () => null }));
jest.mock('../src/components/report/CheckedTab', () => ({ CheckedTab: () => null }));

const scan = {
  id: 'scan-1',
  title: 'Chapter 12',
  status: 'done',
  date: '2026-11-01',
  score: 80,
  url: '',
  unlocked: false,
  result: moderateLocked,
  creditsRemaining: 0,
} as never;

const buySheetProps = () => {
  const calls = jest.mocked(BuyCreditsSheet).mock.calls;
  return calls[calls.length - 1][0] as { visible: boolean; onClose: () => void };
};

/** Presses the nearest pressable above the text that reads `text`. */
const press = (renderer: ReactTestRenderer, text: string) => {
  let node = renderer.root.findAll((n) => n.props.children === text)[0];
  while (node && !node.props.onPress) node = node.parent as typeof node;
  if (!node) throw new Error(`no pressable for "${text}"`);
  act(() => node.props.onPress());
};

const textShown = (renderer: ReactTestRenderer, text: string) => renderer.root.findAll((n) => n.props.children === text).length > 0;

// Screens are closed after each test, so the score card's animation stops with them.
const mounted: ReactTestRenderer[] = [];
const renderReport = async (scanId = 'scan-1') => {
  const navigation = { navigate: jest.fn(), popTo: jest.fn(), dispatch: jest.fn(), addListener: jest.fn(() => () => {}) };
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(<ReportScreen navigation={navigation as never} route={{ params: { scanId } } as never} />);
  });
  mounted.push(renderer);
  return { renderer, navigation };
};

describe('ReportScreen unlock with too few credits', () => {
  afterEach(() => {
    mounted.splice(0).forEach((renderer) => act(() => renderer.unmount()));
  });
  beforeEach(() => {
    jest.clearAllMocks();
    // The score card's confetti loops for ever; these tests are about unlocking, so it stays still.
    jest.spyOn(Animated, 'loop').mockReturnValue({ start: () => {}, stop: () => {}, reset: () => {} } as never);
    jest.mocked(getAllScans).mockResolvedValue([scan]);
    jest.mocked(useCreditBalance).mockReturnValue([0, jest.fn()] as never);
  });

  it('opens the buy-credits sheet on top of the report by itself once, and Buy credits opens it again', async () => {
    const { renderer, navigation } = await renderReport();
    expect(buySheetProps().visible).toBe(true);
    act(() => buySheetProps().onClose());

    press(renderer, 'Buy credits');

    expect(buySheetProps().visible).toBe(true);
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(navigation.dispatch).not.toHaveBeenCalled();
  });

  it('shows what the full report adds in the unlock bar, from the locked counts', async () => {
    const { renderer } = await renderReport();
    expect(textShown(renderer, 'The full report adds 8 sections of your paper')).toBe(true);
  });

  it('keeps the report when the sheet is closed', async () => {
    const { renderer, navigation } = await renderReport();
    press(renderer, 'Buy credits');
    act(() => buySheetProps().onClose());

    expect(buySheetProps().visible).toBe(false);
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(textShown(renderer, 'The full report adds 8 sections of your paper')).toBe(true);
  });
});

describe('ReportScreen automatic unlock', () => {
  /** A locked live report with this id and these result fields changed. */
  const lockedScan = (id: string, patch: Record<string, unknown> = {}) => ({ ...(scan as object), id, result: { ...(moderateLocked as object), ...patch } });
  const setScans = (...scans: object[]) => jest.mocked(getAllScans).mockResolvedValue(scans as never);
  const unlockedAfter = (id: string) => ({ scan: { ...lockedScan(id), unlocked: true }, charged: true, creditsRemaining: 2 }) as never;

  afterEach(() => {
    mounted.splice(0).forEach((renderer) => act(() => renderer.unmount()));
  });
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Animated, 'loop').mockReturnValue({ start: () => {}, stop: () => {}, reset: () => {} } as never);
    jest.mocked(useCreditBalance).mockReturnValue([3, jest.fn()] as never);
  });

  it('unlocks at once when the balance covers the price, and never again for the same report', async () => {
    setScans(lockedScan('auto-1'));
    jest.mocked(unlockScan).mockResolvedValue(unlockedAfter('auto-1'));

    await renderReport('auto-1');
    expect(unlockScan).toHaveBeenCalledTimes(1);
    expect(unlockScan).toHaveBeenCalledWith('auto-1');
    expect(buySheetProps().visible).toBe(false);

    // Reopening the report, or returning to it, does not charge it again
    await renderReport('auto-1');
    expect(unlockScan).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a No score report', 'noscore-1', { scoring: { no_score: true } }],
    ['a report with pairings that could not be evaluated', 'unevaluated-1', { scoring: { coverage: { state: 'incomplete', not_evaluated: 1, notes: [] } } }],
    ['a report with nothing to compare', 'nothing-1', { scoring: { no_score: true, coverage: { state: 'none', not_evaluated: 0, notes: [] } } }],
    ['an unfinished AI review', 'unfinished-1', { ai_synthesis: { review_status: { status: 'partial', unreviewed: 2 } } }],
  ])('never unlocks or charges %s', async (_label, id, patch) => {
    setScans(lockedScan(id, patch));

    await renderReport(id);
    expect(unlockScan).not.toHaveBeenCalled();
    expect(buySheetProps().visible).toBe(false);
  });

  it('opens the buy-credits sheet once when the balance is 0, and not again after reopening', async () => {
    jest.mocked(useCreditBalance).mockReturnValue([0, jest.fn()] as never);
    setScans(lockedScan('buy-1'));

    await renderReport('buy-1');
    expect(buySheetProps().visible).toBe(true);
    act(() => buySheetProps().onClose());

    await renderReport('buy-1');
    expect(buySheetProps().visible).toBe(false);
    expect(unlockScan).not.toHaveBeenCalled();
  });

  it('unlocks by itself when the person comes back to the report with the credits just bought', async () => {
    setScans(lockedScan('paid-1'));
    jest.mocked(unlockScan).mockResolvedValue({ scan: lockedScan('paid-1'), charged: true } as never);
    jest.mocked(useCreditBalance).mockReturnValue([0, jest.fn()] as never);
    const { renderer, navigation } = await renderReport('paid-1');
    expect(unlockScan).not.toHaveBeenCalled();

    // Back from the payment screens: the same report screen, with the balance read again
    jest.mocked(useCreditBalance).mockReturnValue([25, jest.fn()] as never);
    await act(async () => {
      renderer.update(<ReportScreen navigation={navigation as never} route={{ params: { scanId: 'paid-1' } } as never} />);
    });
    expect(unlockScan).toHaveBeenCalledTimes(1);
  });

  it('does not retry a failed unlock by itself, and leaves the button for a manual retry', async () => {
    setScans(lockedScan('fail-1'));
    jest.mocked(unlockScan).mockRejectedValue(new Error('Request failed'));

    await renderReport('fail-1');
    await renderReport('fail-1');
    expect(unlockScan).toHaveBeenCalledTimes(1);
  });
});

describe('ReportScreen tabs', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getAllScans).mockResolvedValue([scan]);
    jest.mocked(useCreditBalance).mockReturnValue([0, jest.fn()] as never);
  });

  it('names the middle tab Pairings, like the website', async () => {
    const { renderer } = await renderReport();
    const labels = renderer.root.findAll((n) => typeof n.props.children === 'string').map((n) => n.props.children as string);
    expect(labels).toContain('Pairings');
    expect(labels).not.toContain('What we checked');
  });

  it('pops back to Main > Home from the header Home button on a live report instead of pushing', async () => {
    const { renderer, navigation } = await renderReport();
    const homeButton = renderer.root.find((n) => n.props.accessibilityLabel === 'Home' && typeof n.props.onPress === 'function');
    act(() => homeButton.props.onPress());

    expect(navigation.popTo).toHaveBeenCalledWith('Main', { screen: 'Home' });
    expect(navigation.navigate).not.toHaveBeenCalled();
  });
});
