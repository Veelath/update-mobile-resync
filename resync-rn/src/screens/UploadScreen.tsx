import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  StyleSheet,
  Pressable,
  StatusBar,
  Animated,
  Easing,
  BackHandler,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Modal,
  TextStyle,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MainTabParamList, RootStackParamList } from '../navigation/types';
import { fonts } from '../theme/colors';
import { brand, cardStyle } from '../theme/brand';
import { getSession, saveSession, UserSession } from '../services/session';
import { useCreditBalance } from '../services/credits';
import { clearPendingScan, executeScan, getPendingScan, resumeScan, saveNewScan, scanFromBackend } from '../services/scanRepository';
import { MANUSCRIPT_BLOCKS, ManuscriptBlock, PAPER_SECTIONS, TITLE_PAGE } from '../data/report';
import { ApiError, ManuscriptOutline, ScanProgress, downloadGoogleDocx, getManuscriptOutline } from '../services/api';
import { slimWordFile } from '../services/slimDocx';
import { GoogleDoc, GoogleDocResult, fetchGoogleDoc } from '../services/googleDocs';
import { clearActiveScan, startActiveScan, updateActiveScan } from '../services/activeScan';
import { trackScan } from '../services/notifications';
import { readWordFile } from '../services/wordDoc';
import { TemplateChapter, TemplateFileRead, buildTemplateToc, looksLikeTemplate, NOT_A_TEMPLATE_MESSAGE, readDocxTemplate, readTemplateFile } from '../services/templateRead';
import { deleteSavedTemplate, readSavedTemplate, SavedTemplate, saveTemplate } from '../services/savedTemplate';
import { AppHeader, initialsOf } from '../components/AppHeader';
import { LineIcon, LineIconName } from '../components/LineIcon';
import { PressableScale } from '../components/PressableScale';
import { AnalyzingView } from '../components/scan/AnalyzingView';
import { ScanTour, TourRect, TOUR_STEPS } from '../components/scan/ScanTour';
import { ProblemDialog } from '../components/ProblemDialog';
import { notify } from '../services/notify';
import { blocksScan, isPaperProblem, paperProblemTitle } from '../services/paperProblem';
import { chosenSections, enoughSections, offeredSections, selectionToSend, templateSelection } from '../lib/sectionSelection';
import { areaGaps, recommendedSections } from '../lib/areaCheck';
import { AreaWarning } from '../components/scan/AreaWarning';
import { SectionPicker, SelectBox } from '../components/scan/SectionPicker';

type Phase = 'template' | 'upload' | 'confirm' | 'analyzing';
type Source = 'file' | 'gdocs';
type PickedFile = { name: string; sizeMb: number; uri: string; type: string };
type GdocsStatus = 'idle' | 'checking' | GoogleDocResult['status'];
type Problem = { title: string; message: string; actionLabel?: string; onAction?: () => void };

const MAX_MB = 25;
const SLIM_TEMPLATE_BYTES = 1024 * 1024;
// The website's wording when a Google Doc cannot be opened
const GOOGLE_READ_ERROR = "We could not open this Google document. Check the link and that sharing is set to 'Anyone with the link can view', then try again.";
const isGoogleDocsLink = (url: string) => /^https?:\/\/docs\.google\.com\/document\/d\/[\w-]{10,}(?:[/?#]|$)/i.test(url);
const WORD_TYPES = [
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'application/docx',
];
const WORD_COUNT = PAPER_SECTIONS.reduce((sum, s) => sum + s.words, 0).toLocaleString('en-US');
// Shown on the confirm step while the tour walks through it without a real document
const DEMO_DOC = { name: 'Resync_Capstone_Manuscript_v3.docx', meta: `Word file · 2.4 MB · ~${WORD_COUNT} words` };
// Which flow step sits behind each tour step
const TOUR_PHASE: Phase[] = ['template', 'template', 'upload', 'confirm', 'confirm'];

const pickWordFile = async (kind: 'manuscript' | 'template' = 'manuscript'): Promise<PickedFile | 'too-big' | 'unsupported' | null> => {
  try {
    const picker = require('@react-native-documents/picker');
    // A template may also be a plain text file; readTemplateFile judges the file itself
    const types = kind === 'template' ? [picker.types.docx, picker.types.doc, picker.types.plainText] : [picker.types.docx, picker.types.doc];
    const res = await picker.pick({ mode: 'open', type: [...types, ...WORD_TYPES] });
    const file = res?.[0];
    if (!file) return null;
    const sizeMb = (file.size || 0) / (1024 * 1024);
    // A manuscript is judged after its pictures are removed (see chooseFile); a template is read in full
    if (kind === 'template' && sizeMb > MAX_MB) return 'too-big';
    if (!file.uri) return null;
    if (kind === 'manuscript' && /\.\w+$/.test(file.name || '') && !/\.docx?$/i.test(file.name || '')) return 'unsupported';
    const name = file.name || 'manuscript.docx';
    // A local copy in the app cache, read in chunks (see readWordBytes); a content:// file stays as picked if the copy fails
    const copy = await picker.keepLocalCopy({ files: [{ uri: file.uri, fileName: name }], destination: 'cachesDirectory' });
    const local = copy[0].status === 'success' ? copy[0].localUri : file.uri;
    return { name, sizeMb, uri: local.startsWith('file://') || local.startsWith('content://') ? local : `file://${local}`, type: file.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  } catch (e: any) {
    if (e?.code === 'DOCUMENT_PICKER_CANCELED' || e?.code === 'OPERATION_CANCELED') return null;
    return null;
  }
};

// "demo" links skip Google and show the sample manuscript, as the backend accepts them too
const SAMPLE_DOC: GoogleDoc = {
  blocks: MANUSCRIPT_BLOCKS,
  sections: PAPER_SECTIONS,
  words: PAPER_SECTIONS.reduce((sum, s) => sum + s.words, 0),
};
const EMPTY_DOC: GoogleDoc = { blocks: [], sections: [], words: 0 };

const checkGdocsLink = (text: string): Promise<GoogleDocResult> =>
  text.includes('demo') ? Promise.resolve({ status: 'ok', doc: SAMPLE_DOC }) : fetchGoogleDoc(text);

const formatMb = (mb: number) => `${(mb > 0 ? mb : 0.1).toFixed(1)} MB`;

const gdocsProblemMessage = (status: Exclude<GdocsStatus, 'idle' | 'checking' | 'ok'>) => ({
  invalid: 'Please provide a valid Google Docs link.',
  private: 'This document is private. Set sharing to “Anyone with the link can view”.',
  missing: 'We couldn’t find a document at that link.',
  unreachable: 'Couldn’t reach Google Docs. Check your connection and try again.',
}[status]);

/** Fades and nudges a step's content in whenever the step changes. */
const StepFade: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 380, easing: Easing.bezier(0.22, 1, 0.36, 1), useNativeDriver: true }).start();
  }, [v]);
  return (
    <Animated.View
      style={{ gap: 12, opacity: v, transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] }}
    >
      {children}
    </Animated.View>
  );
};

/** Floating icon tile inside a drop zone. */
const FloatingIcon: React.FC<{ icon: LineIconName }> = ({ icon }) => {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 1500, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <Animated.View style={[styles.dzIcon, { transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -5] }) }] }]}>
      <LineIcon name={icon} size={22} color={brand.primary} />
    </Animated.View>
  );
};

const DropZone: React.FC<{ onPress: () => void; height?: number; children: React.ReactNode }> = ({ onPress, height, children }) => (
  <PressableScale onPress={onPress} pressedScale={0.985} style={[styles.dz, height ? { height } : null]}>
    <LinearGradient colors={['#FAFAFF', '#F3F2FF']} style={[StyleSheet.absoluteFill, styles.dzBg]} />
    {children}
  </PressableScale>
);

const Callout: React.FC<{ tone: 'warn' | 'ok' | 'info'; text: string }> = ({ tone, text }) => {
  const t = {
    warn: { bg: '#FFF8E6', border: '#F7E2A8', icon: '#B7791F', text: '#8A5A12' },
    ok: { bg: '#F1FAF5', border: '#CDEBD9', icon: brand.success, text: '#1F6B45' },
    info: { bg: '#FFFFFF', border: brand.line, icon: brand.primary, text: brand.sub },
  }[tone];
  return (
    <View style={[styles.callout, { backgroundColor: t.bg, borderColor: t.border }]}>
      <LineIcon name="info" size={17} color={t.icon} />
      <Text style={[styles.calloutText, { color: t.text }]}>{text}</Text>
    </View>
  );
};

const Radio: React.FC<{ on: boolean }> = ({ on }) => (
  <View style={[styles.radio, on && styles.radioOn]}>{on && <View style={styles.radioDot} />}</View>
);

export const UploadScreen: React.FC = () => {
  const tabNav = useNavigation<BottomTabNavigationProp<MainTabParamList>>();
  const rootNav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);

  const [session, setSession] = useState<UserSession | null>(null);
  const [credits] = useCreditBalance();
  const [phase, setPhase] = useState<Phase>('template');
  const [template, setTemplate] = useState<{ name: string } | null>(null);
  const [templateChapters, setTemplateChapters] = useState<TemplateChapter[]>([]);
  const [templateLink, setTemplateLink] = useState('');
  const [templateLoading, setTemplateLoading] = useState(false);
  const [editingSection, setEditingSection] = useState<{ cIdx: number; sIdx: number; text: string } | null>(null);
  const [addingToChapter, setAddingToChapter] = useState<number | null>(null);
  const [newSectionText, setNewSectionText] = useState('');
  // undefined = no template. The headings sent with the outline check and the scan.
  const templateToc = useMemo(() => buildTemplateToc(templateChapters), [templateChapters]);
  const hasTemplateSections = templateChapters.some(chapter => chapter.sections.length > 0);
  const [templateError, setTemplateError] = useState('');
  const [outline, setOutline] = useState<ManuscriptOutline | null>(null);
  // The sections the person has ticked, kept with the paper and template they were ticked for (pickKey); otherwise the template decides.
  const [pick, setPick] = useState<{ key: string; names: string[] } | null>(null);
  // Template editing: the chapter whose sections are being ticked to delete, with their positions.
  const [chapterPick, setChapterPick] = useState<{ id: string; sIdxs: number[] } | null>(null);
  const [viewingAttached, setViewingAttached] = useState(false);
  const [outlineLoading, setOutlineLoading] = useState(false);
  const [source, setSource] = useState<Source>('file');
  const [file, setFile] = useState<PickedFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileDoc, setFileDoc] = useState<GoogleDoc | null>(null);
  const [fileReading, setFileReading] = useState(false);
  // Bumped on every pick so a slow read of an old file can't overwrite a newer one
  const fileRead = useRef(0);
  const [gdocsUrl, setGdocsUrl] = useState('');
  const [gdocsStatus, setGdocsStatus] = useState<GdocsStatus>('idle');
  const [gdocsDoc, setGdocsDoc] = useState<GoogleDoc | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Bumped on every edit so a slow fetch for an old link can't overwrite a newer one
  const linkCheck = useRef(0);
  const [linkDraft, setLinkDraft] = useState('');
  const [linkDraftStatus, setLinkDraftStatus] = useState<GdocsStatus>('idle');
  const [scanProgress, setScanProgress] = useState<ScanProgress>({ state: 'processing', message: 'Analyzing your manuscript' });
  const [problem, setProblem] = useState<Problem | null>(null);
  // The one template saved on this phone, read when the template step is shown
  const [savedTemplate, setSavedTemplate] = useState<SavedTemplate | null>(null);
  const [viewingSaved, setViewingSaved] = useState(false);
  useEffect(() => {
    if (phase === 'template') void readSavedTemplate().then(setSavedTemplate);
  }, [phase]);
  const savedOn = savedTemplate?.savedAt ? new Date(savedTemplate.savedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null;
  const savedSections = savedTemplate?.chapters.reduce((total, chapter) => total + chapter.sections.length, 0) ?? 0;
  // Set while the user is elsewhere in the app, so a finished scan offers the report instead of taking over the screen
  const backgrounded = useRef(false);
  const runningScan = useRef<ReturnType<typeof executeScan> | null>(null);

  // Guided tour
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [tourRect, setTourRect] = useState<TourRect | null>(null);
  const phaseBeforeTour = useRef<Phase>('template');
  const targets = {
    head: useRef<View>(null),
    templateCard: useRef<View>(null),
    uploadArea: useRef<View>(null),
    confirmDoc: useRef<View>(null),
    runButton: useRef<View>(null),
  };
  const TOUR_TARGET = [targets.head, targets.templateCard, targets.uploadArea, targets.confirmDoc, targets.runButton];

  const startTour = useCallback(() => {
    phaseBeforeTour.current = phase === 'analyzing' ? 'template' : phase;
    setTourRect(null);
    setTourStep(0);
  }, [phase]);

  useFocusEffect(
    useCallback(() => {
      backgrounded.current = false;
      getSession().then((s) => {
        setSession(s);
        if (!s.hasSeenScanTour) {
          setTourStep(0);
          saveSession({ hasSeenScanTour: true });
        }
      });
    }, []),
  );

  const resetFlow = () => {
    setPhase('template');
    setTemplate(null);
    setTemplateChapters([]);
    setTemplateError('');
    setTemplateLink('');
    setEditingSection(null);
    setAddingToChapter(null);
    setSource('file');
    setFile(null);
    setFileError(null);
    setFileDoc(null);
    setFileReading(false);
    fileRead.current++;
    setGdocsUrl('');
    setGdocsStatus('idle');
    setGdocsDoc(null);
    linkCheck.current++;
    setProblem(null);
  };

  const goTo = useCallback((next: Phase) => {
    if (next === 'confirm' && phase !== 'confirm') setOutlineLoading(true);
    setPhase(next);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [phase]);

  const goBack = useCallback(() => {
    if (tourStep !== null) setTourStep(null);
    else if (phase === 'confirm') goTo('upload');
    else if (phase === 'upload') goTo('template');
    else if (phase === 'template') {
      resetFlow();
      tabNav.navigate('Home');
    }
    // Analyzing can't be cancelled midway
    return true;
  }, [phase, tourStep, tabNav, goTo]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', goBack);
      return () => sub.remove();
    }, [goBack]),
  );

  // Tour: show the right step behind the coach mark, then measure its target
  useEffect(() => {
    if (tourStep === null) return;
    const want = TOUR_PHASE[tourStep];
    if (phase !== want) {
      goTo(want);
      return;
    }
    const t = setTimeout(() => {
      TOUR_TARGET[tourStep].current?.measureInWindow((x, y, width, height) => setTourRect({ x, y, width, height }));
    }, 90);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourStep, phase]);

  const endTour = () => {
    setTourStep(null);
    setTourRect(null);
    goTo(phaseBeforeTour.current);
  };

  // --- Template ---
  const resetTemplate = () => {
    setTemplate(null);
    setTemplateChapters([]);
    setTemplateError('');
    setEditingSection(null);
    setAddingToChapter(null);
  };

  // A template that cannot be used sends nothing; the reason shows on the page and in a pop-up.
  const rejectTemplate = (message: string) => {
    resetTemplate();
    setTemplateError(message);
    setProblem({
      title: 'We could not use this template',
      message,
      actionLabel: 'Choose another file',
      onAction: () => { setProblem(null); void attachTemplate(); },
    });
  };

  const applyTemplate = (read: TemplateFileRead, name: string) => {
    if (read.error) { rejectTemplate(read.error); return; }
    setTemplateError('');
    setTemplate({ name });
    setTemplateChapters(read.chapters);
  };

  const attachTemplate = async () => {
    const res = await pickWordFile('template');
    if (res === 'too-big') { rejectTemplate(`This file is larger than ${MAX_MB} MB. Please upload a smaller Word document.`); return; }
    if (!res || res === 'unsupported') return;
    // Only the writing of a template is read, so every picture goes from a larger Word file
    const slim = res.sizeMb * 1024 * 1024 > SLIM_TEMPLATE_BYTES ? await slimWordFile(res, true) : res;
    applyTemplate(await readTemplateFile(slim), res.name);
  };

  // A template shared as a Google Doc is downloaded as a Word file and then read like an uploaded one.
  const attachTemplateLink = async () => {
    const url = templateLink.trim();
    if (!url || templateLoading) return;
    if (!isGoogleDocsLink(url)) { rejectTemplate("This doesn't look like a Google Docs link."); return; }
    setTemplateLoading(true);
    const fetched = await downloadGoogleDocx(url)
      .then(download => ({ ...download, read: readDocxTemplate(download.bytes) }))
      .catch(() => null);
    setTemplateLoading(false);
    if (!fetched) { rejectTemplate(GOOGLE_READ_ERROR); return; }
    applyTemplate(fetched.read, fetched.name);
  };

  const removeTemplate = () => {
    resetTemplate();
    notify({ kind: 'success', title: 'Template removed', message: 'Template and its sections removed.', durationMs: 2000 });
  };

  const removeAllSections = () => {
    const message = template
      ? 'Remove all sections and the uploaded template? This cannot be undone.'
      : 'Remove all sections from all chapters? This cannot be undone.';
    Alert.alert('Remove all sections?', message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          if (template) { removeTemplate(); return; }
          setTemplateChapters(prev => prev.map(ch => ({ ...ch, sections: [] })));
          setEditingSection(null);
          notify({ kind: 'success', title: 'Sections removed', message: 'All sections removed.', durationMs: 2000 });
        },
      },
    ]);
  };

  // Renames are kept when the field is left, so the manuscript is not checked again on every letter.
  const commitSection = () => {
    const edit = editingSection;
    setEditingSection(null);
    const heading = edit?.text.trim();
    if (!edit || !heading) return;
    setTemplateChapters(prev => prev.map((ch, i) => i === edit.cIdx
      ? { ...ch, sections: ch.sections.map((s, si) => si === edit.sIdx ? heading : s) }
      : ch));
  };

  const removeSection = (cIdx: number, sIdx: number) => {
    setChapterPick(null);   // the positions shift, so an old selection would point at other headings
    setTemplateChapters(prev => prev.map((ch, i) => i === cIdx ? { ...ch, sections: ch.sections.filter((_, si) => si !== sIdx) } : ch));
  };

  const deleteChapter = (chapter: TemplateChapter) => {
    const n = chapter.sections.length;
    Alert.alert(`Remove "${chapter.title}"?`, `Its ${n} ${n === 1 ? 'section' : 'sections'} will leave the template.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => { setChapterPick(null); setTemplateChapters(prev => prev.filter(ch => ch.id !== chapter.id)); } },
    ]);
  };

  const togglePick = (id: string, sIdx: number) => setChapterPick(prev => {
    const current = prev?.id === id ? prev.sIdxs : [];
    return { id, sIdxs: current.includes(sIdx) ? current.filter(i => i !== sIdx) : [...current, sIdx] };
  });

  const pickAll = (chapter: TemplateChapter) => setChapterPick(prev => {
    const every = chapter.sections.map((_, i) => i);
    const full = prev?.id === chapter.id && every.every(i => prev.sIdxs.includes(i));
    return { id: chapter.id, sIdxs: full ? [] : every };
  });

  const deletePicked = (chapter: TemplateChapter) => {
    const sIdxs = chapterPick?.sIdxs ?? [];
    if (!sIdxs.length) return;
    const n = sIdxs.length;
    Alert.alert(`Remove ${n} ${n === 1 ? 'section' : 'sections'}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => {
        setChapterPick(null);
        setTemplateChapters(prev => prev.map(ch => ch.id === chapter.id ? { ...ch, sections: ch.sections.filter((_, i) => !sIdxs.includes(i)) } : ch));
      } },
    ]);
  };

  const addSection = (cIdx: number) => {
    const heading = newSectionText.trim();
    setAddingToChapter(null);
    setNewSectionText('');
    if (!heading) return;
    setTemplateChapters(prev => prev.map((ch, i) => i === cIdx ? { ...ch, sections: [...ch.sections, heading] } : ch));
  };

  // The saved template keeps headings only, so it is loaded as headings with its file name.
  const writeSavedTemplate = async () => {
    try {
      setSavedTemplate(await saveTemplate(templateChapters, template?.name));
      notify({ kind: 'success', title: 'Template saved.', durationMs: 2000 });
    } catch {
      notify({ kind: 'error', title: "Couldn't save the template", message: 'Please try again.' });
    }
  };

  const saveCurrentTemplate = () => {
    if (!templateChapters.length) return;
    if (!savedTemplate) { void writeSavedTemplate(); return; }
    Alert.alert('Overwrite saved template?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Overwrite', onPress: () => void writeSavedTemplate() },
    ]);
  };

  const useSavedTemplate = async () => {
    try {
      const saved = await readSavedTemplate();
      if (!saved) throw new Error('Saved template missing or invalid');
      // A template saved before it was checked may be any document.
      const headings = saved.chapters.flatMap(chapter => [chapter.title, ...chapter.sections]);
      if (!saved.checked && !looksLikeTemplate(headings)) { rejectTemplate(NOT_A_TEMPLATE_MESSAGE); return; }
      setTemplateError('');
      setTemplate(saved.fileName ? { name: saved.fileName } : null);
      setTemplateChapters(saved.chapters);
      setEditingSection(null);
      setAddingToChapter(null);
      notify({ kind: 'success', title: 'Saved template loaded.', durationMs: 2000 });
    } catch {
      notify({ kind: 'error', title: "Couldn't load the saved template", message: 'Please try again.' });
    }
  };

  const deleteSaved = () => {
    Alert.alert('Delete your saved template?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteSavedTemplate();
            setSavedTemplate(null);
            setViewingSaved(false);
            notify({ kind: 'success', title: 'Saved template deleted.', durationMs: 2000 });
          } catch {
            notify({ kind: 'error', title: "Couldn't delete the saved template", message: 'Please try again.' });
          }
        },
      },
    ]);
  };

  // --- Upload ---
  const chooseFile = async () => {
    const res = await pickWordFile();
    if (res === 'too-big') setProblem({ title: 'File too large', message: `This file is larger than ${MAX_MB} MB. Please upload a smaller Word document.` });
    else if (res === 'unsupported') setProblem({ title: 'We could not read this document', message: 'Only Word .docx files or a Google Docs link are accepted.' });
    else if (res) {
      setFileError(null);
      setFile(res);
      setFileDoc(null);
      setFileReading(true);
      const read = ++fileRead.current;
      // Pictures are removed first (the server does not read them), so the 25 MB limit applies to the shrunk file
      const slim = await slimWordFile(res);
      if (read !== fileRead.current) return;
      if (slim.sizeMb > MAX_MB) {
        setFile(null);
        setFileReading(false);
        // slimWordFile returns the picked file itself when it could not shrink it
        setProblem({
          title: 'File too large',
          message: slim === res
            ? 'This file is larger than 25 MB and could not be shrunk. Please upload a smaller Word document.'
            : 'This file is larger than 25 MB even without its pictures. Please upload a smaller Word document.',
        });
        return;
      }
      setFile(slim);
      // The preview is read from the slimmed file: same text and layout, without the pictures
      const parsed = await readWordFile(slim);
      if (read !== fileRead.current) return;
      if (!parsed && /\.docx$/i.test(res.name)) {
        setFile(null);
        setFileReading(false);
        setProblem({ title: 'We could not read this document', message: 'We could not read this document. Please choose another file.' });
        return;
      }
      setFileDoc(parsed);
      setFileReading(false);
    }
  };

  const onGdocsChange = (text: string) => {
    setGdocsUrl(text);
    if (debounce.current) clearTimeout(debounce.current);
    const check = ++linkCheck.current;
    setGdocsDoc(null);
    if (!text.trim()) {
      setGdocsStatus('idle');
      return;
    }
    setGdocsStatus('checking');
    debounce.current = setTimeout(async () => {
      const result = await checkGdocsLink(text);
      if (check !== linkCheck.current) return;
      setGdocsStatus(result.status);
      if (result.status === 'ok') setGdocsDoc(result.doc);
      else setProblem({ title: result.status === 'invalid' ? 'Check your Google Docs link' : 'We could not read this document', message: gdocsProblemMessage(result.status) });
    }, 900);
  };

  const uploadValid = source === 'file' ? !!file : gdocsStatus === 'ok';

  useEffect(() => {
    if (phase !== 'confirm' || !uploadValid || (source === 'file' && !file)) {
      setOutlineLoading(false);
      return;
    }
    let cancelled = false;
    setOutline(null);
    setOutlineLoading(true);
    const input = source === 'file' && file ? { file: { uri: file.uri, name: file.name, type: file.type } } : { docUrl: gdocsUrl };
    getManuscriptOutline(input, templateToc).then((result) => {
        if (cancelled) return;
        setOutline(result);
        if (blocksScan(result, hasTemplateSections)) {
          const why = result.paper_problem || 'This document does not look like a research paper.';
          setProblem({ title: paperProblemTitle(why), message: why });
        }
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setOutlineLoading(false); });
    return () => { cancelled = true; };
  }, [phase, source, file, gdocsUrl, uploadValid, templateToc, hasTemplateSections]);
  const notAPaper = blocksScan(outline, hasTemplateSections);

  // Which sections the scan reads. The template suggests them (the server's match, or its own headings); the ticks decide.
  const offered = offeredSections(outline);
  const suggested = useMemo(() => (!hasTemplateSections ? null : outline?.template_sections ?? templateSelection(templateChapters, outline)), [hasTemplateSections, templateChapters, outline]);
  const pickKey = JSON.stringify([offered, suggested]);
  const selected = pick?.key === pickKey ? pick.names : suggested;
  const chosen = chosenSections(offered, selected);
  const sectionsToSend = selectionToSend(offered, selected);
  const enoughChosen = enoughSections(offered, selected);
  // Score areas with nothing to compare among the chosen sections: said before the scan, never blocking it.
  const checked = offered.map(name => ({ name, role: outline?.sections?.find(section => section.name === name)?.role }));
  const gaps = outline && enoughChosen ? areaGaps(checked, chosen) : [];
  const recommended = gaps.length ? recommendedSections(checked, chosen) : [];
  const setChosen = (names: string[]) => setPick({ key: pickKey, names: offered.filter(name => names.includes(name)) });
  const toggleSection = (name: string) => setChosen(chosen.includes(name) ? chosen.filter(n => n !== name) : [...chosen, name]);
  const addSections = (names: string[]) => setChosen([...chosen, ...names]);

  // --- Confirm / run ---
  const touringConfirm = tourStep !== null && phase === 'confirm' && !uploadValid;
  const doc = touringConfirm
    ? { ...DEMO_DOC, source: 'file' as Source }
    : source === 'file'
      ? { name: file?.name ?? '', meta: `Word file · ${formatMb(file?.sizeMb ?? 0)}${fileDoc ? ` · ~${fileDoc.words.toLocaleString('en-US')} words` : ''}`, source }
      : { name: 'Google Docs manuscript', meta: `Google Doc · ~${(gdocsDoc?.words ?? 0).toLocaleString('en-US')} words`, source };
  // Only the tour and "demo" links show the sample manuscript; a file that can't be read shows a note instead
  const preview = touringConfirm ? SAMPLE_DOC : doc.source === 'gdocs' ? gdocsDoc ?? SAMPLE_DOC : fileDoc ?? EMPTY_DOC;

  const linkDirty = !!linkDraft.trim() && linkDraft.trim() !== gdocsUrl.trim();

  const continueToConfirm = () => {
    // The file is only the picked original until it is shrunk and its preview is read
    if (fileReading) return;
    if (source === 'file' && !file) {
      setProblem({ title: 'Choose a file first', message: 'Please select a manuscript file to upload.', actionLabel: 'Choose a file', onAction: () => { setProblem(null); void chooseFile(); } });
      return;
    }
    if (source === 'gdocs' && (!gdocsUrl.trim() || gdocsStatus !== 'ok')) {
      setProblem({ title: 'Check your Google Docs link', message: 'Please provide a valid Google Docs link.' });
      return;
    }
    goTo('confirm');
  };

  useEffect(() => {
    if (phase !== 'confirm') return;
    setLinkDraft(gdocsUrl);
    setLinkDraftStatus('idle');
  }, [phase, gdocsUrl]);

  const updateLink = async () => {
    const next = linkDraft.trim();
    const check = ++linkCheck.current;
    setLinkDraftStatus('checking');
    const result = await checkGdocsLink(next);
    if (check !== linkCheck.current) return;
    if (result.status === 'ok') {
      setOutlineLoading(true);
      setGdocsDoc(result.doc);
      setGdocsUrl(next);
    } else {
      setLinkDraftStatus(result.status);
      setProblem({ title: result.status === 'invalid' ? 'Check your Google Docs link' : 'We could not read this document', message: gdocsProblemMessage(result.status) });
    }
  };

  const continueInBackground = () => {
    backgrounded.current = true;
    tabNav.navigate('Home');
  };

  const finishScan = useCallback(async () => {
    try {
      const result = await runningScan.current;
      if (!result) return;
      const newScan = scanFromBackend(result);
      await saveNewScan({ ...newScan, isGoogleDoc: source === 'gdocs' });
      if ((await getSession()).emailAlerts !== false) {
        notify(result.rescan_unchanged
          ? { kind: 'success', title: 'No changes detected', message: 'Your manuscript is the same as your last scan, so the report is unchanged.', durationMs: 8000 }
          : { kind: 'success', title: 'Scan complete', message: `Your scan of "${newScan.title}" is successful. Your report is ready.`, durationMs: 8000 });
      }
      resetFlow();
      if (backgrounded.current) {
        return;
      }
      tabNav.navigate('Home');
      rootNav.push('Report', { scanId: newScan.id });
    } catch (error) {
      const apiError = error instanceof ApiError ? error : null;
      const message = apiError?.message || (error instanceof Error ? error.message : '') || 'Something went wrong. Please try again.';
      if (apiError?.status === 402) {
        setProblem({ title: 'Not enough credits', message: 'No credits are available for this scan.' });
      } else if (apiError?.status === 429 || apiError?.status === 413 || apiError?.status === 503) {
        setProblem({ title: 'Scan could not start', message });
      } else if (isPaperProblem(message)) {
        setProblem({ title: paperProblemTitle(message), message });
      } else {
        notify({ kind: 'error', title: 'Scan failed', message });
      }
      goTo('confirm');
      backgrounded.current = false;
    } finally {
      runningScan.current = null;
      clearActiveScan();
      void clearPendingScan();
    }
  }, [source, tabNav, rootNav, goTo]);

  useEffect(() => {
    if (phase === 'analyzing' && runningScan.current) void finishScan();
  }, [phase, finishScan]);

  // A scan the app lost track of (closed or restarted mid-scan) may have finished on the server
  useEffect(() => {
    let cancelled = false;
    void getPendingScan().then((pending) => {
      if (cancelled || !pending || runningScan.current) return;
      const initial: ScanProgress = { state: 'processing', message: 'Analyzing your manuscript' };
      setSource(pending.isGoogleDoc ? 'gdocs' : 'file');
      setScanProgress(initial);
      startActiveScan(pending.title, initial);
      const onStatus = (progress: ScanProgress) => {
        setScanProgress(progress);
        updateActiveScan(progress);
      };
      runningScan.current = trackScan(pending.title, () => resumeScan(pending.id, { onStatus }));
      goTo('analyzing');
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const beginScan = () => {
    if (runningScan.current) {
      notify({ kind: 'info', title: 'Scan already running', message: 'A scan is already running. Wait for it to finish, or open View progress, before starting another.' });
      return;
    }
    const title = source === 'file' ? file?.name : 'Google Docs manuscript';
    const initial: ScanProgress = { state: 'sending', message: 'Sending your manuscript' };
    setScanProgress(initial);
    startActiveScan(title || 'Manuscript', initial);
    const onStatus = (progress: ScanProgress) => {
      setScanProgress(progress);
      updateActiveScan(progress);
    };
    runningScan.current = trackScan(title || 'Manuscript', () => executeScan(source === 'file'
      ? { file: file ? { uri: file.uri, name: file.name, type: file.type } : undefined, manuscript_title: title, template_toc: templateToc, selected_sections: sectionsToSend }
      : { document_url: gdocsUrl, manuscript_title: title, template_toc: templateToc, selected_sections: sectionsToSend }, { onStatus, onStarted: () => onStatus({ state: 'processing', message: 'Analyzing your manuscript' }) }, { title: title || 'Manuscript', isGoogleDoc: source === 'gdocs' }));
    goTo('analyzing');
  };

  if (phase === 'analyzing') {
    return <AnalyzingView progress={scanProgress} onBackground={continueInBackground} />;
  }

  const stepIndex = phase === 'template' ? 0 : phase === 'upload' ? 1 : 2;

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusBar translucent backgroundColor="transparent" barStyle="dark-content" />
      <AppHeader
        title="Back"
        initials={initialsOf(session?.userName ?? '')}
        onBack={goBack}
        onAvatarPress={() => tabNav.navigate('Profile')}
        action={{ icon: 'help', label: 'Replay the scan tour', onPress: startTour }}
      />

      <ScrollView ref={scrollRef} contentContainerStyle={styles.main} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View ref={targets.head} collapsable={false} style={styles.headBlock}>
          <View style={styles.progress}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={[styles.progressSeg, i <= stepIndex && styles.progressOn]} />
            ))}
          </View>
          <View>
            <Text style={styles.eyebrow}>
              {phase === 'template' ? 'STEP 1 OF 3' : phase === 'upload' ? 'STEP 2 OF 3' : 'STEP 3 OF 3 · CONFIRM'}
            </Text>
            <Text style={[styles.h1, phase === 'confirm' && { fontSize: 26 }]}>
              {phase === 'template' ? 'Optional chapter template' : phase === 'upload' ? 'Upload manuscript' : 'Is this the right document?'}
            </Text>
            {phase !== 'confirm' && (
              <Text style={styles.sub}>
                {phase === 'template'
                  ? 'Attach a template if you need specific headings, or skip to use headings detected from your manuscript.'
                  : 'Add a Word file or a Google Docs link. Resync detects sections if you skipped the template.'}
              </Text>
            )}
          </View>
        </View>

        {phase === 'template' && (
          <StepFade key="template">
            <View ref={targets.templateCard} collapsable={false} style={[cardStyle, styles.cardPad]}>
              <View style={styles.cardHead}>
                <View style={[styles.ic, { width: 40, height: 40 }]}>
                  <LineIcon name="docLines" size={20} color={brand.primary} />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.cardTitle}>Have a school template?</Text>
                  <Text style={styles.cardSub}>.docx or .txt syllabus or format file</Text>
                </View>
              </View>
              {template ? (
                <View style={styles.attached}>
                  <View style={[styles.ic, { width: 40, height: 40 }]}>
                    <LineIcon name="doc" size={19} color={brand.primary} />
                  </View>
                  <View style={styles.flex1}>
                    <Text style={styles.attachedName} numberOfLines={1}>
                      {template.name}
                    </Text>
                    <Text style={styles.attachedMeta}>{`${templateChapters.length} ${templateChapters.length === 1 ? 'chapter' : 'chapters'} · Template`}</Text>
                  </View>
                  <Pressable onPress={removeTemplate} hitSlop={10} style={styles.removeBtn} accessibilityLabel="Remove template">
                    <LineIcon name="close" size={16} color={brand.sub} />
                  </Pressable>
                </View>
              ) : (
                <DropZone onPress={attachTemplate}>
                  <FloatingIcon icon="upload" />
                  <Text style={styles.dzTitle}>Attach your school's template</Text>
                  <Text style={styles.dzSub}>Syllabus or format document · .docx or .txt</Text>
                </DropZone>
              )}
              <View style={styles.linkRow}>
                <TextInput
                  accessibilityLabel="Template Google Docs link"
                  value={templateLink}
                  onChangeText={setTemplateLink}
                  placeholder="Or paste your template's Google Docs link"
                  placeholderTextColor={brand.placeholder}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  style={[styles.linkInput, styles.flex1]}
                />
                <PressableScale
                  onPress={attachTemplateLink}
                  disabled={!templateLink.trim() || templateLoading}
                  style={[styles.linkBtn, (!templateLink.trim() || templateLoading) && styles.btnOff]}
                >
                  <Text style={styles.linkBtnText}>{templateLoading ? 'Opening…' : 'Use link'}</Text>
                </PressableScale>
              </View>
            </View>

            <View style={styles.actionRow}>
              <PressableScale onPress={saveCurrentTemplate} disabled={!templateChapters.length} style={[styles.linkBtn, !templateChapters.length && styles.btnOff]}>
                <Text style={styles.linkBtnText}>Save template</Text>
              </PressableScale>
              <PressableScale onPress={useSavedTemplate} disabled={!savedTemplate} style={[styles.linkBtn, !savedTemplate && styles.btnOff]}>
                <Text style={styles.linkBtnText}>Use saved template</Text>
              </PressableScale>
            </View>
            {!savedTemplate && <Text style={styles.savedHint}>No saved template yet. Save one first.</Text>}

            {savedTemplate && (
              <View accessibilityLabel="Your saved template" style={[cardStyle, styles.cardPad, styles.savedCard]}>
                <Text style={styles.eyebrowSmall}>Your saved template</Text>
                <Text style={styles.attachedName} numberOfLines={2}>{savedTemplate.fileName ?? 'Saved headings'}</Text>
                <Text style={styles.attachedMeta}>
                  {`${savedOn ? `Saved ${savedOn} on this phone` : 'Saved on this phone'} · ${plural(savedTemplate.chapters.length, 'chapter')} · ${plural(savedSections, 'section')}`}
                </Text>
                <View style={styles.actionRow}>
                  <PressableScale onPress={() => setViewingSaved(true)} style={styles.linkBtn}>
                    <Text style={styles.linkBtnText}>View</Text>
                  </PressableScale>
                  <PressableScale onPress={useSavedTemplate} style={styles.linkBtn}>
                    <Text style={styles.linkBtnText}>Use this template</Text>
                  </PressableScale>
                  <PressableScale onPress={deleteSaved} style={styles.dangerBtn}>
                    <Text style={styles.dangerText}>Delete</Text>
                  </PressableScale>
                </View>
              </View>
            )}
            <Modal visible={viewingSaved && !!savedTemplate} transparent animationType="fade" onRequestClose={() => setViewingSaved(false)}>
              <View style={styles.modalBackdrop}>
                <View style={styles.modalCard}>
                  <Text style={styles.modalTitle}>{savedTemplate?.fileName ?? 'Saved headings'}</Text>
                  <ScrollView>
                    {savedTemplate?.chapters.map(chapter => (
                      <View key={chapter.id} style={styles.modalChapter}>
                        <Text style={styles.chapterTitle}>{chapter.title}</Text>
                        {chapter.sections.map((section, i) => (
                          <Text key={i} style={styles.modalSection}>{`• ${section}`}</Text>
                        ))}
                      </View>
                    ))}
                  </ScrollView>
                  <PressableScale onPress={() => setViewingSaved(false)} style={styles.linkBtn}>
                    <Text style={styles.linkBtnText}>Close</Text>
                  </PressableScale>
                </View>
              </View>
            </Modal>

            {!!templateError && <Text accessibilityRole="alert" style={styles.error}>{templateError}</Text>}

            {template && templateChapters.length > 0 && (
              <PressableScale onPress={() => setViewingAttached(true)} style={[styles.linkBtn, { alignSelf: 'flex-start' }]} accessibilityRole="button">
                <Text style={styles.linkBtnText}>View uploaded template</Text>
              </PressableScale>
            )}
            <Modal visible={viewingAttached && !!template} transparent animationType="fade" onRequestClose={() => setViewingAttached(false)}>
              <View style={styles.modalBackdrop}>
                <View style={styles.modalCard}>
                  <Text style={styles.modalTitle}>{template?.name ?? 'Uploaded template'}</Text>
                  <ScrollView>
                    {templateChapters.map(chapter => (
                      <View key={chapter.id} style={styles.modalChapter}>
                        <Text style={styles.chapterTitle}>{chapter.title}</Text>
                        {chapter.sections.map((section, i) => (
                          <Text key={i} style={styles.modalSection}>{`• ${section}`}</Text>
                        ))}
                      </View>
                    ))}
                  </ScrollView>
                  <PressableScale onPress={() => setViewingAttached(false)} style={styles.linkBtn}>
                    <Text style={styles.linkBtnText}>Close</Text>
                  </PressableScale>
                </View>
              </View>
            </Modal>
            {templateChapters.length > 0 && (
              <View style={styles.chapters}>
                <Text style={styles.chapterHint}>Tap a heading pill to rename it. Your manuscript must have most of these headings to be scanned.</Text>
                {templateChapters.map((chapter, cIdx) => (
                  <View key={chapter.id} style={[cardStyle, styles.cardPad, styles.chapter]}>
                    <View style={styles.chapterHead}>
                      <View style={styles.chapterNum}>
                        <Text style={styles.chapterNumText}>{cIdx + 1}</Text>
                      </View>
                      <Text style={styles.chapterTitle} numberOfLines={2}>{chapter.title}</Text>
                      <Text style={styles.chapterCount}>{`${chapter.sections.length} ${chapter.sections.length === 1 ? 'section' : 'sections'}`}</Text>
                    </View>
                    <View style={styles.chips}>
                      {chapter.sections.map((section, sIdx) => {
                        const editing = editingSection?.cIdx === cIdx && editingSection?.sIdx === sIdx;
                        const picking = chapterPick?.id === chapter.id;
                        return (
                          <View key={sIdx} style={styles.chip}>
                            {picking && (
                              <Pressable onPress={() => togglePick(chapter.id, sIdx)} hitSlop={6} accessibilityRole="checkbox" accessibilityLabel={`Select ${section}`}>
                                <SelectBox size={16} checked={chapterPick?.sIdxs.includes(sIdx) ?? false} />
                              </Pressable>
                            )}
                            {editing ? (
                              <TextInput
                                autoFocus
                                value={editingSection?.text ?? section}
                                onChangeText={text => setEditingSection({ cIdx, sIdx, text })}
                                onBlur={commitSection}
                                onSubmitEditing={commitSection}
                                returnKeyType="done"
                                accessibilityLabel={`Heading ${section}`}
                                style={styles.chipInput}
                              />
                            ) : (
                              <Pressable
                                onPress={picking ? () => togglePick(chapter.id, sIdx) : () => setEditingSection({ cIdx, sIdx, text: section })}
                                accessibilityRole="button"
                                accessibilityLabel={`Edit heading ${section}`}
                              >
                                <Text style={styles.chipText}>{section}</Text>
                              </Pressable>
                            )}
                            <Pressable onPress={() => removeSection(cIdx, sIdx)} hitSlop={8} accessibilityLabel={`Remove section ${section}`}>
                              <LineIcon name="close" size={12} color={brand.sub} />
                            </Pressable>
                          </View>
                        );
                      })}
                      {addingToChapter === cIdx ? (
                        <View style={styles.addRow}>
                          <TextInput
                            autoFocus
                            value={newSectionText}
                            onChangeText={setNewSectionText}
                            onSubmitEditing={() => addSection(cIdx)}
                            placeholder="Section heading name…"
                            placeholderTextColor={brand.placeholder}
                            returnKeyType="done"
                            accessibilityLabel="New section heading"
                            style={styles.chipInput}
                          />
                          <Pressable onPress={() => addSection(cIdx)} style={styles.addBtn} accessibilityRole="button">
                            <Text style={styles.addBtnText}>Add</Text>
                          </Pressable>
                          <Pressable onPress={() => setAddingToChapter(null)} hitSlop={8} accessibilityLabel="Cancel adding section">
                            <LineIcon name="close" size={14} color={brand.sub} />
                          </Pressable>
                        </View>
                      ) : (
                        <Pressable onPress={() => { setAddingToChapter(cIdx); setNewSectionText(''); }} style={styles.addChip} accessibilityRole="button">
                          <LineIcon name="plus" size={13} color={brand.label} />
                          <Text style={styles.addChipText}>Add section</Text>
                        </Pressable>
                      )}
                    </View>
                    <View style={styles.chapterActions}>
                      {chapterPick?.id === chapter.id ? (
                        <>
                          <Pressable onPress={() => pickAll(chapter)} accessibilityRole="button">
                            <Text style={styles.actionText}>{chapter.sections.every((_, i) => chapterPick.sIdxs.includes(i)) ? 'Unselect all' : 'Select all'}</Text>
                          </Pressable>
                          <Pressable onPress={() => deletePicked(chapter)} disabled={!chapterPick.sIdxs.length} accessibilityRole="button" style={!chapterPick.sIdxs.length && styles.btnOff}>
                            <Text style={styles.dangerText}>{`Delete selected (${chapterPick.sIdxs.length})`}</Text>
                          </Pressable>
                          <Pressable onPress={() => setChapterPick(null)} accessibilityRole="button">
                            <Text style={styles.actionText}>Done</Text>
                          </Pressable>
                        </>
                      ) : (
                        <Pressable onPress={() => setChapterPick({ id: chapter.id, sIdxs: [] })} accessibilityRole="button">
                          <Text style={styles.actionText}>Select sections</Text>
                        </Pressable>
                      )}
                      <Pressable onPress={() => deleteChapter(chapter)} accessibilityRole="button" accessibilityLabel={`Delete chapter ${chapter.title}`} style={styles.chapterDelete}>
                        <LineIcon name="close" size={12} color={brand.danger} />
                        <Text style={styles.dangerText}>Delete chapter</Text>
                      </Pressable>
                    </View>
                  </View>
                ))}
                <Pressable onPress={removeAllSections} style={styles.dangerBtn} accessibilityRole="button">
                  <LineIcon name="close" size={13} color={brand.danger} />
                  <Text style={styles.dangerText}>Remove all sections</Text>
                </Pressable>
              </View>
            )}

            <View style={[cardStyle, styles.summary]}>
              <View style={styles.summaryHead}>
                <Text style={[styles.eyebrow, { color: brand.muted }]}>TEMPLATE SUMMARY</Text>
                <Text style={styles.pill}>{template ? 'Custom' : 'Auto-detect'}</Text>
              </View>
              <SummaryRow label="Chapters" value={template ? `${templateChapters.length} ${templateChapters.length === 1 ? 'chapter' : 'chapters'}` : 'Auto-detected'} />
              <SummaryRow label="Total sections" value={template ? `${templateToc?.length ?? 0} headings` : 'Auto-detected'} />
              <SummaryRow label="Full report unlock" value="Shown on your report" />
            </View>

            <Callout
              tone={template ? 'ok' : 'warn'}
              text={
                template
                  ? 'Template attached. Resync will follow its chapter headings.'
                  : 'No template selected. Resync will detect sections from your manuscript.'
              }
            />
          </StepFade>
        )}

        {phase === 'upload' && (
          <StepFade key="upload">
            <View ref={targets.uploadArea} collapsable={false} style={styles.uploadArea}>
              <View style={styles.sources}>
                {(
                  [
                    { key: 'file', icon: 'docLines', title: 'Word file', sub: '.doc · .docx · 25 MB', mono: true },
                    { key: 'gdocs', icon: 'linkAlt', title: 'Google Docs', sub: 'Shared view link', mono: false },
                  ] as const
                ).map((o) => {
                  const on = source === o.key;
                  return (
                    <PressableScale key={o.key} onPress={() => setSource(o.key)} style={[styles.sourceCard, on && styles.sourceOn]}>
                      <View style={styles.sourceTop}>
                        <View style={[styles.ic, { width: 38, height: 38 }]}>
                          <LineIcon name={o.icon} size={20} color={brand.primary} />
                        </View>
                        <Radio on={on} />
                      </View>
                      <Text style={styles.sourceTitle}>{o.title}</Text>
                      <Text style={o.mono ? styles.sourceSubMono : styles.sourceSub}>{o.sub}</Text>
                    </PressableScale>
                  );
                })}
              </View>

              {source === 'file' ? (
                <DropZone onPress={chooseFile} height={210}>
                  {file ? (
                    <>
                      <View style={[styles.dzIcon, styles.dzIconDone]}>
                        <LineIcon name="check" size={24} color="#FFFFFF" strokeWidth={2.4} />
                      </View>
                      <Text style={styles.dzTitle} numberOfLines={2}>
                        {file.name}
                      </Text>
                      <Text style={styles.dzSub}>{formatMb(file.sizeMb)} · Tap to choose a different file</Text>
                    </>
                  ) : (
                    <>
                      <FloatingIcon icon="upload" />
                      <Text style={styles.dzTitle}>Tap to choose a file</Text>
                      <Text style={styles.dzSub}>.doc or .docx · max {MAX_MB} MB</Text>
                    </>
                  )}
                </DropZone>
              ) : (
                <View style={[cardStyle, styles.gdocsPanel]}>
                  <View style={styles.fld}>
                    <Text style={styles.fldLabel}>GOOGLE DOCS LINK</Text>
                    <View style={[styles.inp, gdocsStatus === 'ok' && { borderColor: '#34C16F' }, (gdocsStatus === 'invalid' || gdocsStatus === 'private') && { borderColor: brand.danger }]}>
                      <LineIcon name="linkAlt" size={20} color={brand.icon} />
                      <TextInput
                        value={gdocsUrl}
                        onChangeText={onGdocsChange}
                        placeholder="https://docs.google.com/document/d/…"
                        placeholderTextColor={brand.placeholder}
                        autoCapitalize="none"
                        autoCorrect={false}
                        keyboardType="url"
                        style={styles.inpText}
                      />
                      {gdocsStatus === 'checking' && <ActivityIndicator size="small" color={brand.primary} />}
                      {gdocsStatus === 'ok' && <LineIcon name="check" size={18} color="#34C16F" strokeWidth={2.4} />}
                    </View>
                    <GdocsHint status={gdocsStatus} />
                  </View>
                  <View style={styles.tipRow}>
                    <LineIcon name="info" size={17} color={brand.primary} />
                    <Text style={styles.tipText}>Set sharing to “Anyone with the link can view” so Resync can read it.</Text>
                  </View>
                </View>
              )}
              {source === 'file' && !!fileError && <Text style={styles.error}>{fileError}</Text>}
            </View>

            <Callout
              tone="info"
              text="Clear chapter headings help Resync check cross-chapter coherence. Google Docs must be set to “Anyone with the link can view”."
            />
          </StepFade>
        )}

        {phase === 'confirm' && (
          <StepFade key="confirm">
            {notAPaper && <Text accessibilityRole="alert" style={styles.error}>{outline?.paper_problem || 'This document does not look like a research paper.'}</Text>}
            <View style={styles.segmented}>
              {(
                [
                  { key: 'file', icon: 'docLines', label: 'Word file' },
                  { key: 'gdocs', icon: 'linkAlt', label: 'Google Docs link' },
                ] as const
              ).map((o) => {
                const on = doc.source === o.key;
                return (
                  <Pressable
                    key={o.key}
                    onPress={() => {
                      if (on || tourStep !== null) return;
                      setSource(o.key);
                      goTo('upload');
                    }}
                    style={[styles.segment, on && styles.segmentOn]}
                  >
                    <LineIcon name={o.icon} size={18} color={on ? brand.ink : brand.muted} />
                    <Text style={[styles.segmentText, on && { color: brand.ink }]}>{o.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.eyebrowSmall}>
              {doc.source === 'file' ? 'YOUR WORD FILE' : 'YOUR GOOGLE DOC'} · SCROLL TO READ IT
            </Text>
            <View ref={targets.confirmDoc} collapsable={false} style={styles.viewer}>
              <ScrollView nestedScrollEnabled persistentScrollbar contentContainerStyle={styles.viewerPage}>
                {preview === SAMPLE_DOC && (
                  <>
                    <Text style={styles.pageTitle}>{TITLE_PAGE.title}</Text>
                    {TITLE_PAGE.lines.map((line) => (
                      <Text key={line} style={styles.pageCentered}>
                        {line}
                      </Text>
                    ))}
                  </>
                )}
                {preview === EMPTY_DOC && (
                  <Text style={styles.pageCentered}>
                    {fileReading ? 'Reading your document…' : 'This file can’t be previewed here, but Resync can still scan it.'}
                  </Text>
                )}
                <View style={preview.blocks.some((b) => b.align || b.bold || b.italic || b.size || b.gap) ? styles.pageBodyFormatted : styles.pageBody}>
                  {preview.blocks.map((b, i) => (
                    <Text key={i} style={blockStyle(b)}>
                      {b.text}
                    </Text>
                  ))}
                </View>
              </ScrollView>
            </View>

            <View style={[cardStyle, styles.docCard]}>
              <View style={styles.docHead}>
                <View style={[styles.ic, styles.docIcon]}>
                  <LineIcon name="docLines" size={22} color={brand.primary} />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.docName}>{doc.name}</Text>
                  <Text style={styles.docMeta}>{doc.meta}</Text>
                </View>
              </View>
              {doc.source === 'gdocs' && (
                <View style={styles.linkEdit}>
                  <Text style={styles.eyebrowSmall}>EDIT THE LINK</Text>
                  <TextInput
                    value={linkDraft}
                    onChangeText={(text) => {
                      setLinkDraft(text);
                      setLinkDraftStatus('idle');
                      linkCheck.current++;
                    }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    style={styles.linkInput}
                  />
                  <GdocsHint status={linkDraftStatus} />
                  <Pressable onPress={updateLink} disabled={!linkDirty} style={[styles.updateBtn, linkDirty && styles.updateBtnOn]}>
                    <Text style={[styles.updateText, linkDirty && { color: brand.primary }]}>Update link</Text>
                  </Pressable>
                </View>
              )}
            </View>

            <View style={[cardStyle, styles.cardPad]}>
              <View style={styles.summaryHead}>
                <Text style={styles.eyebrowSmall}>SECTIONS TO SCAN</Text>
                <Text style={styles.sectionsPill} testID="sections-count">
                  {offered.length ? (sectionsToSend ? `${chosen.length} of ${offered.length}` : `All ${offered.length}`) : `${preview.sections.length} sections`}
                </Text>
              </View>
              {offered.length > 0 && (
                <>
                  <AreaWarning gaps={gaps} recommended={recommended} onAdd={addSections} disabled={outlineLoading} />
                  <SectionPicker names={offered} chosen={chosen} onToggle={toggleSection} disabled={outlineLoading} />
                  {!enoughChosen && (
                    <Text accessibilityRole="alert" style={styles.error}>At least two sections are needed. A score is how well sections agree with each other.</Text>
                  )}
                </>
              )}
              {!offered.length && !preview.sections.length && (
                <Text style={styles.hint}>No headings found. Resync will try to detect sections when it scans.</Text>
              )}
              {!offered.length && <ScrollView nestedScrollEnabled persistentScrollbar style={styles.sectionList}>
                {preview.sections.map((s, i) => (
                  <View key={`${i}-${s.title}`} style={styles.sectionRow}>
                    <View style={styles.sectionNum}>
                      <Text style={styles.sectionNumText}>{i + 1}</Text>
                    </View>
                    <Text style={styles.sectionTitle} numberOfLines={1}>
                      {s.title}
                    </Text>
                    <Text style={styles.sectionWords}>{s.words.toLocaleString('en-US')} words</Text>
                  </View>
                ))}
              </ScrollView>}
            </View>

            <View style={[cardStyle, styles.cardPad, styles.scanSummary]}>
              <Text style={styles.eyebrowSmall}>SCAN SUMMARY</Text>
              <View>
                <SummaryRow label="Chapter template" value={template ? 'From template' : 'Auto-detect'} valueColor={brand.primary} />
                <SummaryRow label="Scan preview" value="Free" valueColor="#0B9F6E" />
                <SummaryRow label="Full report unlock" value="Shown on your report" />
                <SummaryRow label="Your credits" value={credits === null ? '–' : String(credits)} />
              </View>
            </View>
          </StepFade>
        )}
      </ScrollView>

      {/* Sticky action bar */}
      <View style={[styles.sbar, { paddingBottom: 18 + insets.bottom }]}>
        {phase === 'template' && (
          <>
            <PrimaryButton label="Continue to upload" onPress={() => goTo('upload')} />
            <GhostButton
              label="Skip, use detected headings"
              onPress={() => {
                resetTemplate();
                setTemplateLink('');
                goTo('upload');
              }}
            />
          </>
        )}
        {phase === 'upload' && (
          <PrimaryButton label={fileReading ? 'Preparing your document…' : 'Continue'} onPress={continueToConfirm} disabled={fileReading} />
        )}
        {phase === 'confirm' && (
          <>
            <View ref={targets.runButton} collapsable={false}>
              <PrimaryButton label={outlineLoading ? 'Checking document' : 'Yes, run coherence scan'} disabled={outlineLoading || notAPaper || !uploadValid || !enoughChosen} onPress={beginScan} />
            </View>
            <GhostButton label="Choose a different document" onPress={() => goTo('upload')} />
          </>
        )}
      </View>

      {tourStep !== null && (
        <ScanTour
          step={tourStep}
          rect={tourRect}
          onNext={() => setTourStep((s) => Math.min(TOUR_STEPS.length - 1, (s ?? 0) + 1))}
          onBack={() => setTourStep((s) => Math.max(0, (s ?? 0) - 1))}
          onClose={endTour}
        />
      )}
      <ProblemDialog
        visible={!!problem}
        title={problem?.title ?? ''}
        message={problem?.message ?? ''}
        actionLabel={problem?.actionLabel}
        onAction={problem?.onAction}
        onClose={() => setProblem(null)}
      />
    </KeyboardAvoidingView>
  );
};

const SummaryRow: React.FC<{ label: string; value: string; valueColor?: string }> = ({ label, value, valueColor }) => (
  <View style={styles.summaryRow}>
    <Text style={styles.summaryLabel}>{label}</Text>
    <Text style={[styles.summaryValue, valueColor ? { color: valueColor } : null]}>{value}</Text>
  </View>
);

const GdocsHint: React.FC<{ status: GdocsStatus }> = ({ status }) => {
  if (status === 'idle') return null;
  const map = {
    checking: { text: 'Checking link…', color: brand.muted },
    ok: { text: 'Link opens correctly', color: '#1F7A4A' },
    invalid: { text: 'That doesn’t look like a Google Docs link.', color: brand.danger },
    private: { text: 'This document is private. Set sharing to “Anyone with the link can view”.', color: brand.danger },
    missing: { text: 'We couldn’t find a document at that link.', color: brand.danger },
    unreachable: { text: 'Couldn’t reach Google Docs. Check your connection and try again.', color: brand.danger },
  } as const;
  return <Text style={[styles.hint, { color: map[status].color }]}>{map[status].text}</Text>;
};

const PrimaryButton: React.FC<{ label: string; onPress: () => void; disabled?: boolean }> = ({ label, onPress, disabled }) => (
  <PressableScale onPress={onPress} disabled={disabled} style={[styles.primaryBtn, disabled && styles.btnOff]}>
    <Text style={styles.primaryText}>{label}</Text>
    <LineIcon name="arrowRight" size={16} color="#FFFFFF" />
  </PressableScale>
);

const GhostButton: React.FC<{ label: string; onPress: () => void }> = ({ label, onPress }) => (
  <PressableScale onPress={onPress} style={styles.ghostBtn}>
    <Text style={styles.ghostText}>{label}</Text>
  </PressableScale>
);

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const styles = StyleSheet.create({
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  savedHint: { fontFamily: fonts.sans[400], fontSize: 13, color: brand.muted },
  savedCard: { gap: 10 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(11,10,46,0.45)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 20, maxHeight: '80%', gap: 12 },
  modalTitle: { fontFamily: fonts.sans[700], fontSize: 17, color: brand.primary },
  modalChapter: { marginTop: 8, gap: 4 },
  modalSection: { fontFamily: fonts.sans[400], fontSize: 14, color: brand.sub, paddingLeft: 8 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  linkBtn: { height: 46, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: brand.border, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  linkBtnText: { fontFamily: fonts.sans[700], fontSize: 14, color: brand.primary },
  chapters: { gap: 12 },
  chapterHint: { fontFamily: fonts.sans[400], fontSize: 13, color: brand.muted },
  chapter: { gap: 12 },
  chapterHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chapterNum: { width: 26, height: 26, borderRadius: 8, backgroundColor: brand.primary, alignItems: 'center', justifyContent: 'center' },
  chapterNumText: { fontFamily: fonts.sans[800], fontSize: 12, color: '#FFFFFF' },
  chapterTitle: { flex: 1, minWidth: 0, fontFamily: fonts.sans[800], fontSize: 14.5, color: brand.ink },
  chapterCount: { fontFamily: fonts.sans[600], fontSize: 12, color: brand.muted },
  chapterActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16 },
  actionText: { fontFamily: fonts.sans[800], fontSize: 13, color: brand.primary },
  chapterDelete: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 'auto' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 10, paddingVertical: 7, maxWidth: '100%', borderRadius: 11, borderWidth: 1, borderColor: brand.border, backgroundColor: '#F6F5FF' },
  chipText: { flexShrink: 1, fontFamily: fonts.sans[600], fontSize: 13, color: brand.ink },
  chipInput: { minWidth: 140, flexShrink: 1, paddingVertical: 0, paddingHorizontal: 8, height: 32, borderRadius: 8, borderWidth: 1, borderColor: brand.primary, backgroundColor: '#FFFFFF', fontFamily: fonts.sans[400], fontSize: 13, color: brand.ink },
  addChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 11, borderWidth: 1, borderStyle: 'dashed', borderColor: brand.border },
  addChipText: { fontFamily: fonts.sans[700], fontSize: 13, color: brand.label },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  addBtn: { height: 34, paddingHorizontal: 12, borderRadius: 11, backgroundColor: brand.primary, alignItems: 'center', justifyContent: 'center' },
  addBtnText: { fontFamily: fonts.sans[800], fontSize: 13, color: '#FFFFFF' },
  dangerBtn: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 14, borderRadius: 11, borderWidth: 1, borderColor: brand.dangerBorder, backgroundColor: '#FFFFFF' },
  dangerText: { fontFamily: fonts.sans[700], fontSize: 13, color: brand.danger },
  page: {
    flex: 1,
    backgroundColor: brand.page,
  },
  flex1: {
    flex: 1,
    minWidth: 0,
  },
  main: {
    padding: 16,
    paddingBottom: 18,
    gap: 12,
  },
  headBlock: {
    gap: 12,
  },
  progress: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  progressSeg: {
    flex: 1,
    height: 5,
    borderRadius: 5,
    backgroundColor: brand.border,
  },
  progressOn: {
    backgroundColor: brand.primary,
  },
  eyebrow: {
    fontFamily: fonts.mono[500],
    fontSize: 11,
    letterSpacing: 1.54,
    color: brand.primary,
  },
  h1: {
    marginTop: 6,
    marginBottom: 6,
    fontFamily: fonts.sans[800],
    fontSize: 27,
    lineHeight: 30,
    letterSpacing: -0.54,
    color: brand.ink,
  },
  sub: {
    fontFamily: fonts.sans[400],
    fontSize: 14,
    lineHeight: 21,
    color: brand.sub,
  },
  cardPad: {
    padding: 16,
    gap: 12,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  ic: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: brand.tint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontFamily: fonts.sans[700],
    fontSize: 14.5,
    color: brand.ink,
  },
  cardSub: {
    marginTop: 1,
    fontFamily: fonts.sans[400],
    fontSize: 12.5,
    color: brand.muted,
  },

  // Drop zone
  dz: {
    minHeight: 112,
    paddingHorizontal: 24,
    paddingVertical: 16,
    borderRadius: 20,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#C9C7EE',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    overflow: 'hidden',
  },
  dzBg: {
    borderRadius: 18,
  },
  dzIcon: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: brand.primary,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 5,
  },
  dzIconDone: {
    backgroundColor: '#34C16F',
    shadowColor: '#34C16F',
  },
  dzTitle: {
    fontFamily: fonts.sans[700],
    fontSize: 16,
    color: brand.ink,
    textAlign: 'center',
  },
  dzSub: {
    fontFamily: fonts.sans[400],
    fontSize: 13,
    color: brand.muted,
    textAlign: 'center',
  },
  attached: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    backgroundColor: '#F3F2FF',
    borderWidth: 1.5,
    borderColor: brand.primary,
  },
  attachedName: {
    fontFamily: fonts.sans[700],
    fontSize: 14,
    color: brand.ink,
  },
  attachedMeta: {
    marginTop: 2,
    fontFamily: fonts.mono[400],
    fontSize: 11,
    color: brand.muted,
  },
  removeBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: brand.border,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Summary
  summary: {
    paddingVertical: 16,
    paddingHorizontal: 18,
  },
  summaryHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  pill: {
    height: 26,
    lineHeight: 26,
    paddingHorizontal: 11,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: brand.tint,
    fontFamily: fonts.sans[700],
    fontSize: 12,
    color: brand.primary,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 7,
  },
  summaryLabel: {
    fontFamily: fonts.sans[400],
    fontSize: 13.5,
    color: brand.muted,
  },
  summaryValue: {
    fontFamily: fonts.sans[700],
    fontSize: 13.5,
    color: brand.ink,
  },
  callout: {
    flexDirection: 'row',
    gap: 11,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
  },
  calloutText: {
    flex: 1,
    fontFamily: fonts.sans[400],
    fontSize: 12.5,
    lineHeight: 19,
  },

  // Upload
  uploadArea: {
    gap: 12,
  },
  sources: {
    flexDirection: 'row',
    gap: 10,
  },
  sourceCard: {
    flex: 1,
    minWidth: 0,
    padding: 14,
    gap: 10,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#E1DFFA',
    backgroundColor: '#FFFFFF',
  },
  sourceOn: {
    borderColor: brand.primary,
    backgroundColor: '#F3F2FF',
  },
  sourceTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  sourceTitle: {
    fontFamily: fonts.sans[700],
    fontSize: 14,
    color: brand.ink,
  },
  sourceSubMono: {
    marginTop: -8,
    fontFamily: fonts.mono[400],
    fontSize: 10.5,
    color: brand.muted,
  },
  sourceSub: {
    marginTop: -8,
    fontFamily: fonts.sans[400],
    fontSize: 11.5,
    color: brand.muted,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#CFCDE6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: {
    borderColor: brand.primary,
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: brand.primary,
  },
  gdocsPanel: {
    minHeight: 210,
    paddingHorizontal: 22,
    paddingVertical: 20,
    justifyContent: 'center',
    gap: 14,
  },
  fld: {
    gap: 8,
  },
  fldLabel: {
    fontFamily: fonts.sans[800],
    fontSize: 11.5,
    letterSpacing: 1.04,
    color: brand.label,
  },
  inp: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 50,
    paddingHorizontal: 15,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: '#FFFFFF',
  },
  inpText: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 0,
    fontFamily: fonts.sans[400],
    fontSize: 15,
    color: brand.ink,
  },
  hint: {
    marginLeft: 4,
    fontFamily: fonts.sans[600],
    fontSize: 12.5,
  },
  tipRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  tipText: {
    flex: 1,
    fontFamily: fonts.sans[400],
    fontSize: 13,
    lineHeight: 19,
    color: brand.muted,
  },
  error: {
    marginLeft: 4,
    fontFamily: fonts.sans[600],
    fontSize: 12.5,
    color: brand.danger,
  },

  // Confirm
  segmented: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    borderRadius: 12,
    backgroundColor: '#EDEDF6',
  },
  segment: {
    flex: 1,
    height: 34,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  segmentOn: {
    backgroundColor: '#FFFFFF',
    shadowColor: brand.ink,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 2,
  },
  segmentText: {
    fontFamily: fonts.sans[700],
    fontSize: 13,
    color: brand.muted,
  },
  eyebrowSmall: {
    fontFamily: fonts.mono[500],
    fontSize: 10,
    letterSpacing: 1.4,
    color: brand.muted,
  },
  viewer: {
    height: 300,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: brand.line,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  viewerPage: {
    paddingVertical: 26,
    paddingHorizontal: 34,
    gap: 30,
  },
  pageTitle: {
    fontFamily: 'serif',
    fontWeight: '700',
    fontSize: 11,
    lineHeight: 15,
    color: '#111111',
    textAlign: 'center',
  },
  pageCentered: {
    fontFamily: 'serif',
    fontSize: 10,
    lineHeight: 15,
    color: '#111111',
    textAlign: 'center',
  },
  pageBody: {
    gap: 8,
  },
  pageBodyFormatted: {
    gap: 2,
  },
  pageChapter: {
    marginTop: 8,
    fontFamily: 'serif',
    fontWeight: '700',
    fontSize: 11,
    color: '#111111',
    textAlign: 'center',
  },
  pageHeading: {
    marginTop: 4,
    fontFamily: 'serif',
    fontWeight: '700',
    fontSize: 10,
    color: '#111111',
  },
  pageText: {
    fontFamily: 'serif',
    fontSize: 10,
    lineHeight: 15,
    color: '#111111',
    textAlign: 'justify',
  },
  docCard: {
    padding: 16,
    gap: 14,
  },
  docHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  docIcon: {
    width: 52,
    height: 52,
    borderRadius: 16,
  },
  docName: {
    fontFamily: fonts.sans[700],
    fontSize: 15,
    color: brand.ink,
  },
  docMeta: {
    marginTop: 5,
    fontFamily: fonts.mono[400],
    fontSize: 11,
    color: brand.muted,
  },
  linkEdit: {
    gap: 8,
  },
  linkInput: {
    height: 46,
    paddingHorizontal: 14,
    paddingVertical: 0,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: '#FFFFFF',
    fontFamily: fonts.sans[400],
    fontSize: 14,
    color: brand.ink,
  },
  updateBtn: {
    marginTop: 2,
    height: 40,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: '#F6F5FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  updateBtnOn: {
    borderColor: brand.primary,
    backgroundColor: brand.tint,
  },
  updateText: {
    fontFamily: fonts.sans[700],
    fontSize: 13,
    color: brand.placeholder,
  },
  sectionsPill: {
    height: 24,
    lineHeight: 24,
    paddingHorizontal: 13,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: brand.tint,
    fontFamily: fonts.sans[700],
    fontSize: 11.5,
    color: brand.primary,
  },
  sectionList: {
    height: 180,
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    paddingRight: 10,
    borderBottomWidth: 1,
    borderBottomColor: brand.softLine,
  },
  sectionNum: {
    width: 21,
    height: 21,
    borderRadius: 6,
    backgroundColor: brand.tint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionNumText: {
    fontFamily: fonts.sans[700],
    fontSize: 10.5,
    color: brand.primary,
  },
  sectionTitle: {
    flex: 1,
    minWidth: 0,
    fontFamily: fonts.sans[700],
    fontSize: 13,
    color: brand.ink,
  },
  sectionWords: {
    fontFamily: fonts.sans[400],
    fontSize: 11.5,
    color: brand.hint,
  },
  scanSummary: {
    gap: 8,
  },

  // Sticky bar
  sbar: {
    paddingTop: 12,
    paddingHorizontal: 16,
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: brand.line,
    shadowColor: brand.primary,
    shadowOffset: { width: 0, height: -14 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 12,
  },
  primaryBtn: {
    height: 52,
    borderRadius: 15,
    backgroundColor: brand.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    shadowColor: brand.primary,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.45,
    shadowRadius: 12,
    elevation: 6,
  },
  btnOff: {
    opacity: 0.45,
  },
  primaryText: {
    fontFamily: fonts.sans[800],
    fontSize: 15.5,
    color: '#FFFFFF',
  },
  ghostBtn: {
    height: 48,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostText: {
    fontFamily: fonts.sans[700],
    fontSize: 14.5,
    color: brand.ink,
  },
});

// Points on the page scale down to fit the phone preview
const PAGE_SCALE = 0.85;

/** A block's style, following the Word or Google Doc's own look when it has one. */
const blockStyle = (b: ManuscriptBlock): TextStyle[] => {
  const base = PAGE_TEXT[b.kind];
  if (b.align === undefined && !b.bold && !b.italic && b.size === undefined && !b.gap) return [base];
  const fontSize = (b.size ?? 12) * PAGE_SCALE;
  return [
    styles.pageText,
    {
      fontSize,
      lineHeight: fontSize * 1.45,
      textAlign: b.align ?? 'left',
      fontWeight: b.bold ? '700' : '400',
      fontStyle: b.italic ? 'italic' : 'normal',
      marginTop: b.gap ? fontSize * 1.2 : 0,
    },
  ];
};

const PAGE_TEXT: Record<ManuscriptBlock['kind'], TextStyle> = {
  chapter: styles.pageChapter,
  heading: styles.pageHeading,
  text: styles.pageText,
};
