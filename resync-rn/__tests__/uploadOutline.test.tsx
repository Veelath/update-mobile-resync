import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { UploadScreen } from '../src/screens/UploadScreen';
import { getManuscriptOutline } from '../src/services/api';
import { readTemplateFile } from '../src/services/templates';

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), push: jest.fn() }),
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock('react-native-linear-gradient', () => 'Gradient');
jest.mock('@react-native-documents/picker', () => ({
  types: { doc: 'doc', docx: 'docx' },
  pick: jest.fn(async () => [{ uri: 'file://paper', name: 'paper.docx', type: 'application/docx', size: 100 }]),
}));
jest.mock('../src/services/api', () => ({ getManuscriptOutline: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../src/services/wordDoc', () => ({
  ...jest.requireActual<object>('../src/services/wordDoc'),
  readWordFile: jest.fn(async () => ({ blocks: [], sections: [{ title: 'Methods', words: 10 }], words: 10 })),
}));
jest.mock('../src/services/templates', () => ({ ...jest.requireActual<object>('../src/services/templates'), readTemplateFile: jest.fn() }));
jest.mock('../src/services/session', () => ({ getSession: jest.fn(async () => ({ hasSeenScanTour: true })), saveSession: jest.fn() }));
jest.mock('../src/services/credits', () => ({ useCreditBalance: () => [0] }));
jest.mock('../src/services/scanRepository', () => ({ getPendingScan: jest.fn(async () => null) }));
jest.mock('../src/services/notifications', () => ({}));
jest.mock('../src/components/AppHeader', () => ({ AppHeader: () => null, initialsOf: () => '' }));
jest.mock('../src/components/LineIcon', () => ({ LineIcon: () => null }));
jest.mock('../src/components/scan/ScanTour', () => ({ ScanTour: () => null, TOUR_STEPS: [] }));
jest.mock('../src/components/scan/AnalyzingView', () => ({ AnalyzingView: () => null }));

const outline = jest.mocked(getManuscriptOutline);
const readTemplate = jest.mocked(readTemplateFile);
let screen: ReactTestRenderer;

const button = (label: string) => screen.root.findAll((node) => node.props.label === label && typeof node.props.onPress === 'function')[0];
const drop = () => screen.root.findAll((node) => typeof node.type === 'function' && node.type.name === 'DropZone')[0];
const enterConfirm = async (template = false) => {
  await act(async () => { screen = create(<UploadScreen />); });
  if (template) await act(async () => { await drop().props.onPress(); });
  await act(async () => { button('Continue to upload manuscript').props.onPress(); });
  await act(async () => { await drop().props.onPress(); });
  await act(async () => { button('Continue').props.onPress(); });
};

beforeEach(() => {
  jest.clearAllMocks();
  readTemplate.mockResolvedValue({ status: 'ok', chapters: [{ title: 'CHAPTER III METHODOLOGY', sections: ['Methods'] }] });
});

describe('outline on confirm', () => {
  it('shows the problem and disables scanning for a non-paper', async () => {
    outline.mockResolvedValue({ looks_like_paper: false, paper_problem: 'Not a research paper' });
    await enterConfirm();
    expect(screen.root.findAllByProps({ children: 'Not a research paper' }).length).toBeGreaterThan(0);
    expect(button('Yes, run coherence scan').props.disabled).toBe(true);
    screen.unmount();
  });

  it('allows a non-paper with template headings', async () => {
    outline.mockResolvedValue({ looks_like_paper: false, paper_problem: 'Not a research paper' });
    await enterConfirm(true);
    expect(button('Yes, run coherence scan').props.disabled).toBe(false);
    screen.unmount();
  });

  it('allows scanning when the outline request fails', async () => {
    outline.mockRejectedValue(new Error('offline'));
    await enterConfirm();
    expect(button('Yes, run coherence scan').props.disabled).toBe(false);
    screen.unmount();
  });

  it('sends edited template sections with the outline check', async () => {
    outline.mockResolvedValue({ looks_like_paper: true });
    await act(async () => { screen = create(<UploadScreen />); });
    await act(async () => { await drop().props.onPress(); });
    const byName = (name: string) => screen.root.findAll((node) => (node.type as any)?.name === name)[0];
    await act(async () => { byName('ChapterCard').props.onAdd(); });
    await act(async () => { byName('HeadingDialog').props.onSave('Data Analysis'); });
    await act(async () => { button('Continue to upload manuscript').props.onPress(); });
    await act(async () => { await drop().props.onPress(); });
    await act(async () => { button('Continue').props.onPress(); });
    expect(outline).toHaveBeenLastCalledWith(expect.anything(), ['Methods', 'Data Analysis', 'References']);
    screen.unmount();
  });

  it('explains why a two-column template is not supported', async () => {
    readTemplate.mockResolvedValue({ status: 'two-column' });
    await act(async () => { screen = create(<UploadScreen />); });
    await act(async () => { await drop().props.onPress(); });
    const dialog = screen.root.findAll((node) => (node.type as any)?.name === 'ProblemDialog')[0];
    expect(dialog.props).toMatchObject({
      visible: true,
      title: 'Document not supported',
      note: 'Resync reads single-column documents only',
      actionLabel: 'Choose a different document',
    });
    screen.unmount();
  });

  it('disables scanning while the outline is pending', async () => {
    outline.mockReturnValue(new Promise(() => {}));
    await enterConfirm();
    expect(button('Checking document').props.disabled).toBe(true);
    screen.unmount();
  });
});
