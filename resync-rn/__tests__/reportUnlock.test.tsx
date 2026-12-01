import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ReportScreen } from '../src/screens/ReportScreen';
import { BuyCreditsSheet } from '../src/components/credits/BuyCreditsSheet';
import { getAllScans, unlockScan } from '../src/services/scanRepository';
import { useCreditBalance } from '../src/services/credits';
import { leaveReport } from '../src/services/leaveReport';
import moderateLocked from './fixtures/scoring/moderate.locked.json';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock('react-native-linear-gradient', () => 'Gradient');
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Circle: 'Circle' }));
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
  return calls[calls.length - 1][0] as { visible: boolean; onClose: () => void; onPurchased: (balance: number, added: number, amount: number) => void };
};

/** Presses the nearest pressable above the text that reads `text`. */
const press = (renderer: ReactTestRenderer, text: string) => {
  let node = renderer.root.findAll((n) => n.props.children === text)[0];
  while (node && !node.props.onPress) node = node.parent as typeof node;
  if (!node) throw new Error(`no pressable for "${text}"`);
  act(() => node.props.onPress());
};

const textShown = (renderer: ReactTestRenderer, text: string) => renderer.root.findAll((n) => n.props.children === text).length > 0;

const renderReport = async () => {
  const navigation = { navigate: jest.fn(), popTo: jest.fn(), dispatch: jest.fn(), addListener: jest.fn(() => () => {}) };
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(<ReportScreen navigation={navigation as never} route={{ params: { scanId: 'scan-1' } } as never} />);
  });
  return { renderer, navigation };
};

describe('ReportScreen unlock with too few credits', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getAllScans).mockResolvedValue([scan]);
    jest.mocked(useCreditBalance).mockReturnValue([0, jest.fn()] as never);
  });

  it('opens the payment sheet on top of the report as soon as it opens, without leaving for the Credits tab', async () => {
    const { navigation } = await renderReport();

    expect(buySheetProps().visible).toBe(true);
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(navigation.dispatch).not.toHaveBeenCalled();
    expect(unlockScan).not.toHaveBeenCalled();
  });

  it('shows what the full report adds in the unlock bar, from the locked counts', async () => {
    const { renderer } = await renderReport();
    expect(textShown(renderer, 'The full report adds 8 sections of your paper')).toBe(true);
  });

  it('leaves the report and returns Home when the sheet is closed without paying', async () => {
    const { navigation } = await renderReport();
    act(() => buySheetProps().onClose());
    await act(async () => {});

    expect(leaveReport).toHaveBeenCalledWith('scan-1');
    expect(navigation.popTo).toHaveBeenCalledWith('Main', { screen: 'Home' });
    expect(navigation.dispatch).not.toHaveBeenCalled();
  });
});

describe('ReportScreen unlock with credits', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getAllScans).mockResolvedValue([scan]);
    jest.mocked(useCreditBalance).mockReturnValue([3, jest.fn()] as never);
    jest.mocked(unlockScan).mockResolvedValue({ scan: { ...(scan as object), unlocked: true, creditsRemaining: 2 }, charged: true } as never);
  });

  it('uses one credit by itself when the report opens, and does not ask for payment', async () => {
    const { navigation } = await renderReport();
    await act(async () => {});

    expect(unlockScan).toHaveBeenCalledTimes(1);
    expect(unlockScan).toHaveBeenCalledWith('scan-1');
    expect(buySheetProps().visible).toBe(false);
    expect(leaveReport).not.toHaveBeenCalled();
    expect(navigation.popTo).not.toHaveBeenCalled();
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
