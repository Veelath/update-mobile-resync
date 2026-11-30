import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { UploadScreen } from '../src/screens/UploadScreen';
import { downloadGoogleDocx, getManuscriptOutline } from '../src/services/api';
import { NOT_A_TEMPLATE_MESSAGE, readTemplateFile } from '../src/services/templateRead';

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), push: jest.fn() }),
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock('react-native-linear-gradient', () => 'Gradient');
jest.mock('@react-native-documents/picker', () => ({
  types: { doc: 'doc', docx: 'docx', plainText: 'text/plain' },
  pick: jest.fn(async () => [{ uri: 'file://template', name: 'template.docx', type: 'application/docx', size: 100 }]),
}));
jest.mock('../src/services/api', () => ({
  ApiError: class ApiError extends Error {},
  getManuscriptOutline: jest.fn(),
  downloadGoogleDocx: jest.fn(),
}));
jest.mock('../src/services/templateRead', () => ({
  ...(jest.requireActual('../src/services/templateRead') as object),
  readTemplateFile: jest.fn(),
  readDocxTemplate: jest.fn(),
}));
jest.mock('../src/services/wordDoc', () => ({ readWordFile: jest.fn(async () => ({ blocks: [], sections: [{ title: 'Methods', words: 10 }], words: 10 })) }));
jest.mock('../src/services/session', () => ({ getSession: jest.fn(async () => ({ hasSeenScanTour: true })), saveSession: jest.fn() }));
jest.mock('../src/services/credits', () => ({ useCreditBalance: () => [0] }));
jest.mock('../src/services/scanRepository', () => ({ getPendingScan: jest.fn(async () => null) }));
jest.mock('../src/services/notifications', () => ({}));
jest.mock('../src/components/AppHeader', () => ({ AppHeader: () => null, initialsOf: () => '' }));
jest.mock('../src/components/LineIcon', () => ({ LineIcon: () => null }));
jest.mock('../src/components/scan/ScanTour', () => ({ ScanTour: () => null, TOUR_STEPS: [] }));
jest.mock('../src/components/scan/AnalyzingView', () => ({ AnalyzingView: () => null }));

const outline = jest.mocked(getManuscriptOutline);
const download = jest.mocked(downloadGoogleDocx);
const readTemplate = jest.mocked(readTemplateFile);
const GOOGLE_READ_ERROR = "We could not open this Google document. Check the link and that sharing is set to 'Anyone with the link can view', then try again.";
const BAD_LINK = "This doesn't look like a Google Docs link.";
const CHAPTERS = [
  { id: 'c1', title: 'CHAPTER 1', sections: ['Background', 'Methods'] },
  { id: 'c2', title: 'CHAPTER 2', sections: ['Results'] },
];

let screen: ReactTestRenderer;

const button = (label: string) => screen.root.findAll((node) => node.props.label === label && typeof node.props.onPress === 'function')[0];
const drop = () => screen.root.findAll((node) => typeof node.type === 'function' && node.type.name === 'DropZone')[0];
const byLabel = (label: string) => screen.root.findAll((node) => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0];
const textNodes = (text: string) => screen.root.findAll((node) => node.props.children === text);
// Presses the Pressable that wraps a text (a PressableScale has no label of its own)
const pressText = (text: string) => {
  let node = textNodes(text)[0];
  while (node && typeof node.props.onPress !== 'function') node = node.parent as any;
  return node.props.onPress();
};

const enterTemplateStep = async () => {
  await act(async () => { screen = create(<UploadScreen />); });
};

beforeEach(() => {
  jest.clearAllMocks();
  outline.mockResolvedValue({ looks_like_paper: true, paper_problem: null });
});

describe('template step', () => {
  it('refuses a file that is not a template and sends no template', async () => {
    readTemplate.mockResolvedValue({ chapters: [], lines: [], error: NOT_A_TEMPLATE_MESSAGE });
    await enterTemplateStep();
    await act(async () => { await drop().props.onPress(); });
    expect(textNodes(NOT_A_TEMPLATE_MESSAGE).length).toBeGreaterThan(0);
    expect(textNodes('Template attached. Resync will follow its chapter headings.')).toHaveLength(0);
    expect(textNodes('Auto-detect').length).toBeGreaterThan(0);
    screen.unmount();
  });

  it('lists the chapters, renames and removes a section, and sends the headings with the outline check', async () => {
    readTemplate.mockResolvedValue({ chapters: CHAPTERS, lines: [] });
    await enterTemplateStep();
    await act(async () => { await drop().props.onPress(); });
    expect(textNodes('CHAPTER 1').length).toBeGreaterThan(0);
    expect(textNodes('CHAPTER 2').length).toBeGreaterThan(0);

    await act(async () => { byLabel('Edit heading Background').props.onPress(); });
    const input = screen.root.findAll((node) => node.props.accessibilityLabel === 'Heading Background')[0];
    await act(async () => { input.props.onChangeText('Background of the study'); });
    await act(async () => { input.props.onBlur(); });
    expect(textNodes('Background of the study').length).toBeGreaterThan(0);

    await act(async () => { byLabel('Remove section Methods').props.onPress(); });
    expect(textNodes('Methods')).toHaveLength(0);
    expect(textNodes('3 headings').length).toBeGreaterThan(0);

    await act(async () => { button('Continue to upload').props.onPress(); });
    await act(async () => { await drop().props.onPress(); });
    await act(async () => { button('Continue').props.onPress(); });
    expect(outline).toHaveBeenLastCalledWith(expect.anything(), ['Background of the study', 'Results', 'References']);
    screen.unmount();
  });

  it('shows a message and does not download when the Google Docs link is not a Google Docs link', async () => {
    await enterTemplateStep();
    const field = screen.root.findAll((node) => node.props.accessibilityLabel === 'Template Google Docs link')[0];
    await act(async () => { field.props.onChangeText('https://example.com/template'); });
    await act(async () => { pressText('Use link'); });
    expect(textNodes(BAD_LINK).length).toBeGreaterThan(0);
    expect(download).not.toHaveBeenCalled();
    screen.unmount();
  });

  it('shows the Google read message when the Google Doc cannot be downloaded', async () => {
    download.mockRejectedValue(new Error('private'));
    await enterTemplateStep();
    const field = screen.root.findAll((node) => node.props.accessibilityLabel === 'Template Google Docs link')[0];
    await act(async () => { field.props.onChangeText('https://docs.google.com/document/d/abcdefghijklmnop/edit'); });
    await act(async () => { await pressText('Use link'); });
    expect(download).toHaveBeenCalledWith('https://docs.google.com/document/d/abcdefghijklmnop/edit');
    expect(textNodes(GOOGLE_READ_ERROR).length).toBeGreaterThan(0);
    screen.unmount();
  });
});
