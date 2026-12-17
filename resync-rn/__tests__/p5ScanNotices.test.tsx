import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { UploadScreen } from '../src/screens/UploadScreen';
import { executeScan } from '../src/services/scanRepository';
import { getManuscriptOutline, ApiError } from '../src/services/api';
import { readTemplateToc } from '../src/services/wordDoc';
import { notify } from '../src/services/notify';

const mockPick = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), push: jest.fn() }),
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock('react-native-linear-gradient', () => 'Gradient');
jest.mock('@react-native-documents/picker', () => ({
  types: { doc: 'doc', docx: 'docx' },
  pick: (...a: unknown[]) => mockPick(...a),
  keepLocalCopy: async ({ files }: { files: { uri: string; fileName: string }[] }) => [{ status: 'success', sourceUri: files[0].uri, localUri: `file:///cache/${files[0].fileName}` }],
}));
jest.mock('../src/services/api', () => {
  class ApiError extends Error { status: number; constructor(m: string, status: number) { super(m); this.status = status; } }
  return { ApiError, getManuscriptOutline: jest.fn() };
});
jest.mock('../src/services/wordDoc', () => ({ readWordFile: jest.fn(async () => ({ blocks: [], sections: [{ title: 'Methods', words: 10 }], words: 10 })), readTemplateToc: jest.fn() }));
jest.mock('../src/services/session', () => ({ getSession: jest.fn(async () => ({ hasSeenScanTour: true, emailAlerts: true })), saveSession: jest.fn() }));
jest.mock('../src/services/credits', () => ({ useCreditBalance: () => [1] }));
jest.mock('../src/services/scanRepository', () => ({
  getPendingScan: jest.fn(async () => null), clearPendingScan: jest.fn(async () => {}), executeScan: jest.fn(),
  saveNewScan: jest.fn(async () => {}), scanFromBackend: jest.fn((r: any) => ({ id: 'run-1', title: r.title ?? 'paper.docx' })), resumeScan: jest.fn(),
}));
jest.mock('../src/services/notifications', () => ({ trackScan: jest.fn(async (_t: string, run: () => Promise<unknown>) => run()) }));
jest.mock('../src/services/activeScan', () => ({ startActiveScan: jest.fn(), updateActiveScan: jest.fn(), clearActiveScan: jest.fn() }));
jest.mock('../src/services/notify', () => ({ notify: jest.fn() }));
jest.mock('../src/components/AppHeader', () => ({ AppHeader: () => null, initialsOf: () => '' }));
jest.mock('../src/components/LineIcon', () => ({ LineIcon: () => null }));
jest.mock('../src/components/scan/ScanTour', () => ({ ScanTour: () => null, TOUR_STEPS: [] }));
jest.mock('../src/components/scan/AnalyzingView', () => ({ AnalyzingView: () => null }));

const run = jest.mocked(executeScan);
const outline = jest.mocked(getManuscriptOutline);
const toast = jest.mocked(notify);
let screen: ReactTestRenderer;

const button = (label: string) => screen.root.findAll((n) => n.props.label === label && typeof n.props.onPress === 'function')[0];
const drop = () => screen.root.findAll((n) => typeof n.type === 'function' && (n.type as any).name === 'DropZone')[0];
const dialog = () => screen.root.findAll((n) => (n.type as any)?.name === 'ProblemDialog')[0];
const goConfirm = async () => {
  await act(async () => { screen = create(<UploadScreen />); });
  await act(async () => { button('Continue to upload').props.onPress(); });
  await act(async () => { await drop().props.onPress(); });
  await act(async () => { button('Continue').props.onPress(); });
};
const startScan = async () => { await act(async () => { button('Yes, run coherence scan').props.onPress(); }); };

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(readTemplateToc).mockResolvedValue([]);
  outline.mockResolvedValue({ looks_like_paper: true } as any);
  mockPick.mockResolvedValue([{ uri: 'file://paper', name: 'paper.docx', type: 'application/docx', size: 100 }]);
});

describe('failed scan', () => {
  it('returns to the confirm step with inputs kept and shows the server reason', async () => {
    const reason = 'This scan was interrupted because our server restarted. Nothing was charged. Please start it again.';
    run.mockRejectedValue(new (ApiError as any)(reason, 500));
    await goConfirm();
    await startScan();
    expect(toast).toHaveBeenCalledWith({ kind: 'error', title: 'Scan failed', message: reason });
    expect(button('Yes, run coherence scan')).toBeTruthy();
    screen.unmount();
  });

  it('uses a plain fallback and works again after a retry', async () => {
    run.mockRejectedValueOnce(new Error('')).mockResolvedValueOnce({ title: 'paper.docx' } as any);
    await goConfirm();
    await startScan();
    expect(toast).toHaveBeenCalledWith({ kind: 'error', title: 'Scan failed', message: 'Something went wrong. Please try again.' });
    await startScan();
    expect(run).toHaveBeenCalledTimes(2);
    expect(toast).toHaveBeenLastCalledWith({ kind: 'success', title: 'Scan complete', message: 'Your scan of "paper.docx" is successful. Your report is ready.', durationMs: 8000 });
    screen.unmount();
  });

  it.each([
    [402, 'Not enough credits', 'No credits are available for this scan.'],
    [429, 'Scan could not start', 'Daily limit reached.'],
    [503, 'Scan could not start', 'Other scans are running.'],
  ])('shows status %s in the dialog', async (status, title, message) => {
    run.mockRejectedValue(new (ApiError as any)('server text', status));
    await goConfirm();
    await startScan();
    expect(dialog().props).toMatchObject({ visible: true, title, message: status === 402 ? message : 'server text' });
    screen.unmount();
  });
});

describe('scan complete', () => {
  it('shows the unchanged rescan notice', async () => {
    run.mockResolvedValue({ title: 'paper.docx', rescan_unchanged: true } as any);
    await goConfirm();
    await startScan();
    expect(toast).toHaveBeenCalledWith({ kind: 'success', title: 'No changes detected', message: 'Your manuscript is the same as your last scan, so the report is unchanged.', durationMs: 8000 });
    screen.unmount();
  });
});

describe('upload problems', () => {
  it('asks for a file first', async () => {
    await act(async () => { screen = create(<UploadScreen />); });
    await act(async () => { button('Continue to upload').props.onPress(); });
    await act(async () => { button('Continue').props.onPress(); });
    expect(dialog().props).toMatchObject({ visible: true, title: 'Choose a file first', message: 'Please select a manuscript file to upload.' });
    screen.unmount();
  });

  it('rejects an oversize file', async () => {
    mockPick.mockResolvedValue([{ uri: 'file://big', name: 'big.docx', type: 'application/docx', size: 30 * 1024 * 1024 }]);
    await act(async () => { screen = create(<UploadScreen />); });
    await act(async () => { button('Continue to upload').props.onPress(); });
    await act(async () => { await drop().props.onPress(); });
    expect(dialog().props).toMatchObject({ visible: true, title: 'File too large' });
    screen.unmount();
  });

  it('shows the not-a-paper problem', async () => {
    outline.mockResolvedValue({ looks_like_paper: false, paper_problem: 'This is a recipe.' } as any);
    await goConfirm();
    expect(dialog().props).toMatchObject({ visible: true, title: 'This does not look like a research paper', message: 'This is a recipe.' });
    screen.unmount();
  });
});
