import React from 'react';
import { Alert } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { UploadScreen } from '../src/screens/UploadScreen';
import { downloadGoogleDocx, getManuscriptOutline } from '../src/services/api';
import { NOT_A_TEMPLATE_MESSAGE, readTemplateFile } from '../src/services/templateRead';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), push: jest.fn() }),
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock('react-native-linear-gradient', () => 'Gradient');
jest.mock('@react-native-documents/picker', () => ({
  types: { doc: 'doc', docx: 'docx', plainText: 'text/plain' },
  pick: jest.fn(async () => [{ uri: 'file://template', name: 'template.docx', type: 'application/docx', size: 100 }]),
  keepLocalCopy: jest.fn(async ({ files }: { files: { uri: string; fileName: string }[] }) => [{ status: 'success', sourceUri: files[0].uri, localUri: `file:///cache/${files[0].fileName}` }]),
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
  return AsyncStorage.clear();
});

// Lets the saved-template reads and writes (which are asynchronous) finish
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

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

describe('saved template', () => {
  const SAVE = 'Save template';
  const USE_SAVED = 'Use saved template';
  const NONE_SAVED = 'No saved template yet. Save one first.';
  const alertButtons = (title: string) => {
    const call = jest.mocked(Alert.alert).mock.calls.find(([t]) => t === title);
    return (call?.[2] ?? []) as { text: string; onPress?: () => unknown }[];
  };
  const answer = async (title: string, text: string) => {
    await act(async () => { await alertButtons(title).find(b => b.text === text)?.onPress?.(); });
    await settle();
  };

  beforeEach(() => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });

  it('save then use restores the chapters and sends the same headings to the outline check', async () => {
    readTemplate.mockResolvedValue({ chapters: CHAPTERS, lines: [] });
    await enterTemplateStep();
    await act(async () => { await drop().props.onPress(); });
    await act(async () => { byLabel('Remove section Methods').props.onPress(); });
    await act(async () => { await pressText(SAVE); });
    await settle();
    expect(textNodes('Your saved template').length).toBeGreaterThan(0);

    await act(async () => { byLabel('Remove template').props.onPress(); });
    expect(textNodes('CHAPTER 1')).toHaveLength(0);

    await act(async () => { await pressText(USE_SAVED); });
    await settle();
    expect(textNodes('CHAPTER 1').length).toBeGreaterThan(0);
    expect(textNodes('Methods')).toHaveLength(0);

    await act(async () => { button('Continue to upload').props.onPress(); });
    await act(async () => { await drop().props.onPress(); });
    await act(async () => { button('Continue').props.onPress(); });
    expect(outline).toHaveBeenLastCalledWith(expect.anything(), ['Background', 'Results', 'References']);
    screen.unmount();
  });

  it('delete after confirm removes the card', async () => {
    readTemplate.mockResolvedValue({ chapters: CHAPTERS, lines: [] });
    await enterTemplateStep();
    await act(async () => { await drop().props.onPress(); });
    await act(async () => { await pressText(SAVE); });
    await settle();
    await act(async () => { await pressText('Delete'); });
    expect(alertButtons('Delete your saved template?').map(b => b.text)).toEqual(['Cancel', 'Delete']);
    await answer('Delete your saved template?', 'Delete');
    expect(textNodes('Your saved template')).toHaveLength(0);
    expect(textNodes(NONE_SAVED).length).toBeGreaterThan(0);
    screen.unmount();
  });

  it('delete cancelled keeps the card', async () => {
    readTemplate.mockResolvedValue({ chapters: CHAPTERS, lines: [] });
    await enterTemplateStep();
    await act(async () => { await drop().props.onPress(); });
    await act(async () => { await pressText(SAVE); });
    await settle();
    await act(async () => { await pressText('Delete'); });
    await answer('Delete your saved template?', 'Cancel');
    expect(textNodes('Your saved template').length).toBeGreaterThan(0);
    screen.unmount();
  });

  it('overwrite asks first and saves only when confirmed', async () => {
    readTemplate.mockResolvedValue({ chapters: CHAPTERS, lines: [] });
    const write = jest.spyOn(AsyncStorage, 'setItem');
    await enterTemplateStep();
    await act(async () => { await drop().props.onPress(); });
    await act(async () => { await pressText(SAVE); });
    await settle();
    expect(write).toHaveBeenCalledTimes(1);

    await act(async () => { await pressText(SAVE); });
    expect(alertButtons('Overwrite saved template?').map(b => b.text)).toEqual(['Cancel', 'Overwrite']);
    expect(write).toHaveBeenCalledTimes(1);

    await answer('Overwrite saved template?', 'Overwrite');
    expect(write).toHaveBeenCalledTimes(2);
    write.mockRestore();
    screen.unmount();
  });

  it('use saved is disabled with nothing saved', async () => {
    await enterTemplateStep();
    await settle();
    expect(textNodes(NONE_SAVED).length).toBeGreaterThan(0);
    await act(async () => { await pressText(USE_SAVED); });
    await settle();
    expect(textNodes('CHAPTER 1')).toHaveLength(0);
    expect(textNodes('Your saved template')).toHaveLength(0);
    screen.unmount();
  });
});
