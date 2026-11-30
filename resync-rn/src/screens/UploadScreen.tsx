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
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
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
import { ApiError, ScanProgress, getManuscriptOutline } from '../services/api';
import { GoogleDoc, GoogleDocResult, fetchGoogleDoc } from '../services/googleDocs';
import { clearActiveScan, startActiveScan, updateActiveScan } from '../services/activeScan';
import { trackScan } from '../services/notifications';
import { readWordFile, tocFromChapters } from '../services/wordDoc';
import {
  SavedTemplate,
  SchoolTemplate,
  TemplateChapter,
  TemplateProblem,
  countSections,
  fetchGoogleTemplate,
  getSavedTemplates,
  plural,
  readTemplateFile,
  saveTemplate,
} from '../services/templates';
import { ChapterCard, HeadingDialog, SavedTemplatesSheet, TemplateViewer } from '../components/scan/TemplateParts';
import { AppHeader, initialsOf } from '../components/AppHeader';
import { LineIcon, LineIconName } from '../components/LineIcon';
import { PressableScale } from '../components/PressableScale';
import { AnalyzingView } from '../components/scan/AnalyzingView';
import { ScanTour, TourRect, TOUR_STEPS } from '../components/scan/ScanTour';
import { ProblemDialog } from '../components/ProblemDialog';
import { notify } from '../services/notify';
import { blocksScan, isPaperProblem, paperProblemTitle } from '../services/paperProblem';

type Phase = 'template' | 'upload' | 'confirm' | 'analyzing';
type Source = 'file' | 'gdocs';
type PickedFile = { name: string; sizeMb: number; uri: string; type: string };
type GdocsStatus = 'idle' | 'checking' | GoogleDocResult['status'];
type Problem = { title: string; message: string; note?: string; actionLabel?: string; onAction?: () => void };

const MAX_MB = 25;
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

const pickWordFile = async (): Promise<PickedFile | 'too-big' | 'unsupported' | null> => {
  try {
    const picker = require('@react-native-documents/picker');
    const res = await picker.pick({ mode: 'open', type: [picker.types.docx, picker.types.doc, ...WORD_TYPES] });
    const file = res?.[0];
    if (!file) return null;
    const sizeMb = (file.size || 0) / (1024 * 1024);
    if (sizeMb > MAX_MB) return 'too-big';
    if (!file.uri) return null;
    if (/\.\w+$/.test(file.name || '') && !/\.docx?$/i.test(file.name || '')) return 'unsupported';
    return { name: file.name || 'manuscript.docx', sizeMb, uri: file.uri, type: file.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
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

const TEMPLATE_PROBLEMS: Record<TemplateProblem, Problem> = {
  'two-column': {
    title: 'Document not supported',
    message: 'Could not read this document because it contains a two-column structure.',
    note: 'Resync reads single-column documents only',
  },
  language: {
    title: 'Document not supported',
    message: 'Could not read this document because it contains an unsupported language.',
    note: 'Resync reads English documents only',
  },
  empty: { title: 'We could not read this document', message: 'No headings found in this template. Choose another template or continue without one.' },
  unreadable: { title: 'We could not read this document', message: 'Use a Word .docx file or a Google Docs link, or continue without a template.' },
};
const isTemplateProblem = (status: string): status is TemplateProblem => status in TEMPLATE_PROBLEMS;

// docs.google.com/document/d/1xK9…/edit
const shortDocUrl = (url = '') => url.replace(/^https?:\/\//, '').replace(/(\/d\/[\w-]{4})[\w-]+/, '$1…');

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

const Callout: React.FC<{ tone: 'warn' | 'ok' | 'info'; lead?: string; text: string }> = ({ tone, lead, text }) => {
  const t = {
    warn: { bg: '#FFF8E6', border: '#F7E2A8', icon: '#B7791F', text: '#8A5A12' },
    ok: { bg: '#F1FAF5', border: '#CDEBD9', icon: brand.success, text: '#1F6B45' },
    info: { bg: '#FFFFFF', border: brand.line, icon: brand.primary, text: brand.sub },
  }[tone];
  return (
    <View style={[styles.callout, { backgroundColor: t.bg, borderColor: t.border }]}>
      <LineIcon name="info" size={17} color={t.icon} />
      <Text style={[styles.calloutText, { color: t.text }]}>
        {!!lead && <Text style={styles.bold}>{lead} </Text>}
        {text}
      </Text>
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
  const [template, setTemplate] = useState<SchoolTemplate | null>(null);
  const templateToc = useMemo(() => (template ? tocFromChapters(template.chapters) : []), [template]);
  const sectionCount = template ? countSections(template.chapters) : 0;
  const [templateSaved, setTemplateSaved] = useState(false);
  const [savedTemplates, setSavedTemplates] = useState<SavedTemplate[]>([]);
  const [templateSheet, setTemplateSheet] = useState<'saved' | 'view' | null>(null);
  const [templateLink, setTemplateLink] = useState('');
  const [templateLinkBusy, setTemplateLinkBusy] = useState(false);
  const templateLinkInput = useRef<TextInput>(null);
  // Chapters showing all their sections instead of the first few
  const [expanded, setExpanded] = useState<number[]>([]);
  const [headingEdit, setHeadingEdit] = useState<{ chapter: number; section: number | null } | null>(null);
  const [outline, setOutline] = useState<{ looks_like_paper?: boolean; paper_problem?: string | null } | null>(null);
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
      void getSavedTemplates().then(setSavedTemplates);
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
    setTemplateSaved(false);
    setTemplateSheet(null);
    setTemplateLink('');
    setExpanded([]);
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
  const applyTemplate = (next: SchoolTemplate) => {
    setTemplate(next);
    setTemplateSaved(false);
    setExpanded([]);
    setTemplateLink('');
  };

  // A template that can't be used leaves the current one in place
  const attachTemplate = async () => {
    const res = await pickWordFile();
    if (res === 'too-big') setProblem({ title: 'Template too large', message: `This file is larger than ${MAX_MB} MB. Please upload a smaller Word document.` });
    else if (res === 'unsupported') setProblem({ title: 'We could not read this document', message: 'Only Word .docx files are accepted.' });
    else if (res) {
      const read = await readTemplateFile(res);
      if (read.status === 'ok') applyTemplate({ name: res.name, source: 'file', chapters: read.chapters });
      else setProblem({ ...TEMPLATE_PROBLEMS[read.status], actionLabel: 'Choose a different document', onAction: () => { setProblem(null); void attachTemplate(); } });
    }
  };

  const readTemplateLink = async () => {
    const url = templateLink.trim();
    if (!url || templateLinkBusy) return;
    setTemplateLinkBusy(true);
    const read = await fetchGoogleTemplate(url);
    setTemplateLinkBusy(false);
    if (read.status === 'ok') applyTemplate({ name: read.name, source: 'gdocs', url, chapters: read.chapters });
    else if (isTemplateProblem(read.status)) {
      setProblem({
        ...TEMPLATE_PROBLEMS[read.status],
        actionLabel: 'Choose a different document',
        onAction: () => {
          setProblem(null);
          setTemplateLink('');
          templateLinkInput.current?.focus();
        },
      });
    } else setProblem({ title: read.status === 'invalid' ? 'Check your Google Docs link' : 'We could not read this document', message: gdocsProblemMessage(read.status) });
  };

  const editChapters = (change: (chapters: TemplateChapter[]) => TemplateChapter[]) => {
    setTemplate((t) => (t ? { ...t, chapters: change(t.chapters) } : t));
    setTemplateSaved(false);
  };

  const removeSection = (chapter: number, section: number) =>
    editChapters((chapters) => chapters.map((c, i) => (i === chapter ? { ...c, sections: c.sections.filter((_, j) => j !== section) } : c)));

  const saveHeading = (text: string) => {
    if (!headingEdit || !text) return;
    const { chapter, section } = headingEdit;
    editChapters((chapters) =>
      chapters.map((c, i) =>
        i !== chapter ? c : { ...c, sections: section === null ? [...c.sections, text] : c.sections.map((s, j) => (j === section ? text : s)) },
      ),
    );
    setHeadingEdit(null);
  };

  const clearTemplate = () => {
    setTemplate(null);
    setTemplateSaved(false);
    setExpanded([]);
    notify({ kind: 'success', title: 'Template removed', message: 'Template and its sections removed.', durationMs: 2000 });
  };

  const saveCurrentTemplate = async () => {
    if (!template) return;
    try {
      setSavedTemplates(await saveTemplate(template));
      setTemplateSaved(true);
      notify({ kind: 'success', title: 'Template saved', message: 'Use it next time with “Use saved template”.', durationMs: 3200 });
    } catch {
      notify({ kind: 'error', title: 'Couldn’t save the template', message: 'Please try again.' });
    }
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
      const parsed = await readWordFile(res);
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
        if (blocksScan(result, templateToc.length > 0)) {
          const why = result.paper_problem || 'This document does not look like a research paper.';
          setProblem({ title: paperProblemTitle(why), message: why });
        }
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setOutlineLoading(false); });
    return () => { cancelled = true; };
  }, [phase, source, file, gdocsUrl, uploadValid, templateToc]);
  const notAPaper = blocksScan(outline, templateToc.length > 0);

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
      ? { file: file ? { uri: file.uri, name: file.name, type: file.type } : undefined, manuscript_title: title, template_toc: templateToc }
      : { document_url: gdocsUrl, manuscript_title: title, template_toc: templateToc }, { onStatus, onStarted: () => onStatus({ state: 'processing', message: 'Analyzing your manuscript' }) }, { title: title || 'Manuscript', isGoogleDoc: source === 'gdocs' }));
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
                  ? 'Attach your school’s template. Resync reads it, finds the chapters and sections, and checks your manuscript against them. Or skip this step.'
                  : 'Add a Word file or a Google Docs link. Resync detects sections if you skipped the template.'}
              </Text>
            )}
          </View>
        </View>

        {phase === 'template' && (
          <StepFade key="template">
            <View style={styles.toolbar}>
              <View style={styles.toolRow}>
                <ToolButton
                  icon={templateSaved ? 'check' : 'save'}
                  label={templateSaved ? 'Saved' : 'Save template'}
                  done={templateSaved}
                  disabled={!sectionCount}
                  onPress={saveCurrentTemplate}
                />
                <ToolButton icon="folder" label="Use saved template" disabled={!savedTemplates.length} onPress={() => setTemplateSheet('saved')} />
              </View>
              <View style={styles.toolRow}>
                <ToolButton
                  icon="trash"
                  label="Remove all sections"
                  danger
                  disabled={!sectionCount}
                  onPress={() => editChapters((chapters) => chapters.map((c) => ({ ...c, sections: [] })))}
                />
                <ToolButton icon="reset" label="Clear" disabled={!template} onPress={clearTemplate} />
              </View>
            </View>

            {template && (
              <View style={styles.readNote}>
                <LineIcon name="check" size={18} color={brand.success} strokeWidth={2.6} />
                <View style={styles.flex1}>
                  <Text style={styles.readTitle}>Template read</Text>
                  <Text style={styles.readText}>
                    Found <Text style={styles.bold}>{plural(template.chapters.length, 'chapter')}</Text> and{' '}
                    <Text style={styles.bold}>{plural(sectionCount, 'section')}</Text>. Tap a heading to rename it, or × to remove it.
                  </Text>
                </View>
              </View>
            )}

            {template?.chapters.map((chapter, c) => (
              <ChapterCard
                key={`${c}-${chapter.title}`}
                number={c + 1}
                chapter={chapter}
                expanded={expanded.includes(c)}
                onToggle={() => setExpanded((open) => (open.includes(c) ? open.filter((i) => i !== c) : [...open, c]))}
                onRename={(section) => setHeadingEdit({ chapter: c, section })}
                onRemove={(section) => removeSection(c, section)}
                onAdd={() => setHeadingEdit({ chapter: c, section: null })}
              />
            ))}

            <View ref={targets.templateCard} collapsable={false} style={[cardStyle, styles.cardPad]}>
              <View style={styles.cardHead}>
                <View style={[styles.ic, { width: 40, height: 40 }]}>
                  <LineIcon name="docLines" size={20} color={brand.primary} />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.cardTitle}>Have an institutional Word template?</Text>
                  <Text style={styles.cardSub}>Resync checks that your manuscript follows its headings.</Text>
                </View>
              </View>
              {template ? (
                <PressableScale
                  onPress={template.source === 'gdocs' ? () => templateLinkInput.current?.focus() : attachTemplate}
                  pressedScale={0.985}
                  style={styles.loaded}
                >
                  <View style={[styles.dzIcon, styles.loadedIcon]}>
                    <LineIcon name={template.source === 'gdocs' ? 'link' : 'upload'} size={20} color={template.source === 'gdocs' ? '#1A73E8' : brand.primary} />
                  </View>
                  <Text style={styles.loadedTitle} numberOfLines={2}>
                    {template.source === 'gdocs' ? 'Google Docs link' : template.name}
                  </Text>
                  {template.source === 'gdocs' && !!template.url && (
                    <Text style={styles.loadedUrl} numberOfLines={1}>{shortDocUrl(template.url)}</Text>
                  )}
                  <Text style={styles.dzSub}>{template.source === 'gdocs' ? 'Tap to replace this link' : 'Tap to replace this file'}</Text>
                </PressableScale>
              ) : (
                <>
                  <DropZone onPress={attachTemplate} height={168}>
                    <FloatingIcon icon="upload" />
                    <Text style={styles.dzTitle}>Attach your school’s template</Text>
                    <Text style={styles.dzSub}>Tap to choose a .doc or .docx file</Text>
                  </DropZone>
                  <View style={styles.divider}>
                    <View style={styles.dividerLine} />
                    <Text style={styles.dividerText}>or use a link</Text>
                    <View style={styles.dividerLine} />
                  </View>
                </>
              )}
              <View style={styles.linkRow}>
                <View style={styles.linkField}>
                  <LineIcon name="link" size={16} color={brand.icon} />
                  <TextInput
                    ref={templateLinkInput}
                    value={templateLink}
                    onChangeText={setTemplateLink}
                    onSubmitEditing={readTemplateLink}
                    placeholder={template ? 'Or paste a Google Docs link' : 'Paste a Google Docs link'}
                    placeholderTextColor={brand.placeholder}
                    accessibilityLabel="Google Docs link"
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    returnKeyType="go"
                    style={styles.linkText}
                  />
                </View>
                <PressableScale
                  onPress={readTemplateLink}
                  disabled={!templateLink.trim() || templateLinkBusy}
                  style={[styles.useLink, !templateLink.trim() && styles.btnOff]}
                >
                  {templateLinkBusy ? <ActivityIndicator size="small" color={brand.primary} /> : <Text style={styles.useLinkText}>Use link</Text>}
                </PressableScale>
              </View>
              {template ? (
                <PressableScale onPress={() => setTemplateSheet('view')} style={styles.viewTemplate}>
                  <Text style={styles.useLinkText}>{template.source === 'gdocs' ? 'View linked template' : 'View uploaded template'}</Text>
                </PressableScale>
              ) : (
                <Text style={styles.linkHint}>Set sharing to “Anyone with the link can view” so Resync can read it.</Text>
              )}
            </View>

            <View style={[cardStyle, styles.summary]}>
              <View style={styles.summaryHead}>
                <Text style={[styles.eyebrow, { color: brand.muted }]}>TEMPLATE SUMMARY</Text>
                <Text style={styles.pill}>{template ? 'Custom' : 'Auto-detect'}</Text>
              </View>
              <SummaryRow label="Chapters" value={template ? plural(template.chapters.length, 'chapter') : '0'} />
              <SummaryRow label="Total sections" value={plural(sectionCount, 'heading')} />
              <SummaryRow label="Scan preview" value="Free" valueColor="#0B9F6E" />
            </View>

            <Callout
              tone="warn"
              lead={template ? 'Template tip.' : 'Supported files:'}
              text={
                template
                  ? 'Your manuscript must have most of these headings to be scanned. Save the template to reuse it next time.'
                  : 'English, single-column Word documents. Other files can’t be read.'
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
                <Text style={styles.eyebrowSmall}>PAPER STRUCTURE</Text>
                <Text style={styles.sectionsPill}>{preview.sections.length} sections</Text>
              </View>
              {!preview.sections.length && (
                <Text style={styles.hint}>No headings found. Resync will try to detect sections when it scans.</Text>
              )}
              <ScrollView nestedScrollEnabled persistentScrollbar style={styles.sectionList}>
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
              </ScrollView>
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
            <PrimaryButton label="Continue to upload manuscript" onPress={() => goTo('upload')} />
            <GhostButton
              label="Skip, use detected headings"
              onPress={() => {
                setTemplate(null);
                setTemplateSaved(false);
                goTo('upload');
              }}
            />
          </>
        )}
        {phase === 'upload' && (
          <PrimaryButton label="Continue" onPress={continueToConfirm} />
        )}
        {phase === 'confirm' && (
          <>
            <View ref={targets.runButton} collapsable={false}>
              <PrimaryButton label={outlineLoading ? 'Checking document' : 'Yes, run coherence scan'} disabled={outlineLoading || notAPaper || !uploadValid} onPress={beginScan} />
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
        note={problem?.note}
        actionLabel={problem?.actionLabel}
        onAction={problem?.onAction}
        onClose={() => setProblem(null)}
      />
      {/* Mounted only while open: a hidden sheet renders nothing but would still run its slide animation */}
      {templateSheet === 'saved' && (
        <SavedTemplatesSheet
          visible
          templates={savedTemplates}
          onUse={(saved) => {
            applyTemplate({ name: saved.name, source: saved.source, url: saved.url, chapters: saved.chapters });
            setTemplateSaved(true);
            setTemplateSheet(null);
          }}
          onClose={() => setTemplateSheet(null)}
        />
      )}
      {templateSheet === 'view' && <TemplateViewer visible template={template} onClose={() => setTemplateSheet(null)} />}
      <HeadingDialog
        visible={!!headingEdit}
        title={headingEdit?.section === null ? 'Add a section' : 'Rename section'}
        initial={headingEdit && headingEdit.section !== null ? template?.chapters[headingEdit.chapter]?.sections[headingEdit.section] ?? '' : ''}
        onSave={saveHeading}
        onClose={() => setHeadingEdit(null)}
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

type ToolButtonProps = { icon: LineIconName; label: string; onPress: () => void; disabled?: boolean; danger?: boolean; done?: boolean };

/** One of the small template actions above the chapters. */
const ToolButton: React.FC<ToolButtonProps> = ({ icon, label, onPress, disabled, danger, done }) => {
  const color = done ? brand.success : danger ? brand.danger : brand.ink;
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled || done}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || done }}
      style={[styles.tool, danger && styles.toolDanger, done && styles.toolDone, disabled && !done && styles.btnOff]}
    >
      <LineIcon name={icon} size={15} color={color} strokeWidth={done ? 2.6 : 2} />
      <Text style={[styles.toolText, { color }]} numberOfLines={1}>{label}</Text>
    </PressableScale>
  );
};

const styles = StyleSheet.create({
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
  bold: {
    fontFamily: fonts.sans[700],
  },

  // Template
  toolbar: {
    gap: 8,
  },
  toolRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tool: {
    flex: 1,
    minWidth: 0,
    height: 38,
    paddingHorizontal: 8,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  toolDanger: {
    borderColor: brand.dangerBorder,
  },
  toolDone: {
    borderColor: '#BFEBD9',
    backgroundColor: '#F1FBF6',
  },
  toolText: {
    flexShrink: 1,
    fontFamily: fonts.sans[700],
    fontSize: 12.5,
  },
  readNote: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#BFEBD9',
    backgroundColor: '#E8F8F0',
  },
  readTitle: {
    fontFamily: fonts.sans[700],
    fontSize: 14,
    color: '#0A6B4B',
  },
  readText: {
    marginTop: 3,
    fontFamily: fonts.sans[400],
    fontSize: 12.5,
    lineHeight: 19,
    color: '#2C7A5E',
  },
  loaded: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 22,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: brand.primary,
    backgroundColor: brand.tint,
  },
  loadedIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
  },
  loadedTitle: {
    fontFamily: fonts.sans[700],
    fontSize: 15.5,
    color: brand.ink,
    textAlign: 'center',
  },
  loadedUrl: {
    fontFamily: fonts.sans[400],
    fontSize: 12.5,
    color: brand.muted,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: brand.line,
  },
  dividerText: {
    fontFamily: fonts.sans[700],
    fontSize: 12,
    color: '#9391B8',
  },
  linkRow: {
    flexDirection: 'row',
    gap: 8,
  },
  linkField: {
    flex: 1,
    minWidth: 0,
    height: 46,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: '#FFFFFF',
  },
  linkText: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 0,
    fontFamily: fonts.sans[400],
    fontSize: 14,
    color: brand.ink,
  },
  useLink: {
    height: 46,
    minWidth: 82,
    paddingHorizontal: 14,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  useLinkText: {
    fontFamily: fonts.sans[700],
    fontSize: 13,
    color: brand.ink,
  },
  linkHint: {
    fontFamily: fonts.sans[400],
    fontSize: 12,
    lineHeight: 18,
    color: brand.muted,
  },
  viewTemplate: {
    alignSelf: 'flex-start',
    height: 42,
    paddingHorizontal: 16,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: '#FFFFFF',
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
