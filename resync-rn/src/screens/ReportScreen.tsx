import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Pressable,
  Platform,
  StatusBar,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import type { NavigationAction } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RootStackParamList } from '../navigation/types';
import { fonts } from '../theme/colors';
import { brand } from '../theme/brand';
import { BottomSheet } from '../components/BottomSheet';
import { LineIcon } from '../components/LineIcon';
import { PressableScale } from '../components/PressableScale';
import {
  ALL_CLEAR_LINKS,
  citationPresentation,
  formatBand,
  lockedSummary,
  sampleFixCards,
  EMPTY_REPORT_TEXT,
  isEmptyReport,
  smallIssues,
  SmallIssue,
  fixCards,
  FixCard,
  FixItem,
  unreviewedMessage,
  unreviewedPairs,
  usablePair,
  liveFlowSummary,
  liveScoreCategories,
  Citation,
  CITATIONS,
  FREE_MANUSCRIPT_BLOCKS,
  MANUSCRIPT_BLOCKS,
  ManuscriptBlock,
  overallScore,
  reportCounts,
  reviewNotice,
  reviewUnfinished,
  unlockPricing,
  RECOMMENDATIONS,
  ReportRecommendation,
  SAMPLE_REPORT_TITLE,
  SCORE_CATEGORIES,
} from '../data/report';
import { DimensionBreakdown, DimensionName, ScanItem } from '../data/scans';
import { hasNoScore } from '../data/traceability';
import { AreaExplainer } from '../components/report/AreaExplainer';
import { OverallExplainer } from '../components/report/OverallExplainer';
import { getAllScans, unlockScan } from '../services/scanRepository';
import { useCreditBalance } from '../services/credits';
import { BuyCreditsSheet } from '../components/credits/BuyCreditsSheet';
import { BackgroundScanProgress } from '../components/scan/BackgroundScanProgress';
import { notify as showNotice } from '../services/notify';
import { unlockFailedNotice, unlockSuccessNotice } from '../services/noticeMessages';
import { sectionTextWithoutTables } from '../services/tableContent';
import { saveReportPdf, shareReportPdf } from '../services/reportPdfFile';
import { LeaveReportDialog } from '../components/LeaveReportDialog';
import { leaveReport } from '../services/leaveReport';
import { FixCard as FixCardView } from '../components/report/FixCard';
import { FixPreview } from '../components/report/FixPreview';
import { FixSummary, NothingToFix } from '../components/report/FixSummary';
import { ScoreCard } from '../components/report/ScoreCard';
import { CheckedTab } from '../components/report/CheckedTab';

type Props = NativeStackScreenProps<RootStackParamList, 'Report'>;
type ReportView = 'report' | 'manuscript';
type ReportTab = 'recs' | 'clear' | 'citations';

const FREE_RECOMMENDATIONS = 1;
const FREE_CITATIONS = 2;
const creditsLabel = (n: number | null) => (n === null ? 'Checking your credits…' : `You have ${n} ${n === 1 ? 'credit' : 'credits'}`);

/** Pairs that cost points with no advice: the checks they failed and the AI's one-line reason. */
const SmallIssueList: React.FC<{ title: string; items: SmallIssue[] }> = ({ title, items }) => (
  <View style={styles.smallIssues}>
    <Text style={styles.smallIssuesTitle}>{title}</Text>
    {items.map((item) => (
      <View key={item.pairOrder} style={styles.clearRow}>
        <Text style={styles.clearTitle}>
          {item.sectionA} <Text style={styles.clearArrow}>↔</Text> {item.sectionB}
        </Text>
        <Text style={styles.smallIssueCategories}>{item.categories.join(', ')}</Text>
        {item.reason ? <Text style={styles.clearNoteText}>{item.reason}</Text> : null}
      </View>
    ))}
    <Text style={styles.citeIntro}>No change is required; this only lowered the score.</Text>
  </View>
);

const CitationCard: React.FC<{ citation: Citation; number: number }> = ({ citation: c, number }) => (
  <View style={[styles.citation, !c.accessible && styles.citationPrivate]}>
    <View style={styles.citationBody}>
      <Text style={styles.citationNum}>{number}</Text>
      <Text style={styles.citationText}>
        {c.text}
        {c.url ? <Text style={styles.citationUrl}>{`\n${c.url}`}</Text> : null}
      </Text>
    </View>
    <Text style={[styles.citationPill, !c.accessible && styles.citationPillPrivate]}>
      {c.status === 'no_link' ? 'No link to check' : c.accessible ? 'Accessible (Public)' : 'Inaccessible (Private)'}
    </Text>
  </View>
);

/** A manuscript paragraph with its finding marked up as a tappable highlight. */
const Paragraph: React.FC<{ text: string; section?: string; recommendations: ReportRecommendation[]; activeId?: string; onPick: (rec: ReportRecommendation) => void }> = ({ text, section, recommendations, activeId, onPick }) => {
  const rec = recommendations.find((r) => r.highlight && text.includes(r.highlight) && (!section || r.where.trim().toLowerCase() === section.trim().toLowerCase()));
  if (!rec) return <Text style={styles.paperText}>{text}</Text>;
  const [before, after] = text.split(rec.highlight);
  return (
    <Text style={styles.paperText}>
      {before}
      <Text onPress={() => onPick(rec)} style={[styles.highlight, rec.id === activeId && styles.highlightActive]}>
        {rec.highlight}
      </Text>
      {after}
    </Text>
  );
};

const BLOCK_STYLE = (kind: ManuscriptBlock['kind']) =>
  kind === 'chapter' ? styles.paperChapter : kind === 'heading' ? styles.paperHeading : styles.paperText;

/** The quoted sentences of a live report, as highlights in the paper: a tap opens the card they belong to. */
const liveMarks = (cards: FixCard[]): ReportRecommendation[] => cards.flatMap((card) => card.items
  .filter((item) => item.quote && item.kind !== 'add')
  .map((item) => ({ id: item.id, tag: card.tag, category: '', title: card.title, from: '', to: '', why: card.why, where: item.section, action: '', sentences: item.revision, highlight: item.quote ?? '' })));

/** Where a "Show me where" lands in the paper: the quoted sentence, else the section's start (an added sentence at the end: its last
 *  paragraph). 'withheld' when the section's text is not in this report. */
const placeInPaper = (blocks: ManuscriptBlock[], item: Pick<FixItem, 'section' | 'quote' | 'placement' | 'kind'>, sectionText?: string | null): number | 'withheld' => {
  if (sectionText === null) return 'withheld';
  const inSection = (block: ManuscriptBlock) => !item.section || block.section === item.section || (block.kind === 'heading' && block.text === item.section);
  const quoted = item.quote ? blocks.findIndex((b) => b.kind === 'text' && b.text.includes(item.quote!) && (!b.section || b.section === item.section)) : -1;
  if (quoted >= 0) return quoted;
  if (item.kind === 'add' && item.placement === 'end') {
    const last = blocks.map((b, i) => (b.kind === 'text' && b.section === item.section ? i : -1)).filter((i) => i >= 0).pop();
    if (last !== undefined) return last;
  }
  const heading = blocks.findIndex((b) => b.kind === 'heading' && b.text === item.section);
  return heading >= 0 ? heading : Math.max(0, blocks.findIndex(inSection));
};

const liveCitations = (scan: ScanItem | null): Citation[] => (scan?.result?.citations || []).map(citationPresentation);

const liveManuscriptBlocks = (scan: ScanItem | null): ManuscriptBlock[] => (scan?.result?.manuscript_sections || [])
  .flatMap((section) => [{ kind: 'heading' as const, text: section.name }, ...sectionTextWithoutTables(section).split(/\n+/).filter(Boolean).map((text) => ({ kind: 'text' as const, text, section: section.name }))]);

export const ReportScreen: React.FC<Props> = ({ navigation, route }) => {
  const insets = useSafeAreaInsets();
  const scanId = route.params?.scanId;

  const [loaded, setLoaded] = useState(false);
  const [scan, setScan] = useState<ScanItem | null>(null);
  const [credits, setCredits] = useCreditBalance();
  const [view, setView] = useState<ReportView>('report');
  const [tab, setTab] = useState<ReportTab>('recs');
  // Live reports: the area pop-up (one area) or the overall pop-up
  const [explain, setExplain] = useState<{ kind: 'area'; name: DimensionName } | { kind: 'overall' } | null>(null);
  const [citationFilter, setCitationFilter] = useState<boolean | null>(null);
  const [sheetCard, setSheetCard] = useState<FixCard | null>(null);
  // Buy credits opens on top of the report, so the report (and its leave dialog) stays where it is
  const [buying, setBuying] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const pendingLeave = useRef<NavigationAction | null>(null);
  const leavingConfirmed = useRef(false);

  const unlocking = useRef(false);
  const manuscriptScroll = useRef<ScrollView>(null);
  const paperY = useRef(0);
  const blockY = useRef<Record<number, number>>({});
  // The block the next manuscript view scrolls to (set just before the view changes)
  const scrollTo = useRef<number | null>(null);

  const load = useCallback(async () => {
    const scans = await getAllScans();
    setScan(scans.find((s) => s.id === scanId) ?? null);
    setLoaded(true);
  }, [scanId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const isLiveScan = !!scan?.result;
  const flow = liveFlowSummary(scan?.result);
  const review = reviewNotice(scan?.result);
  const allClear = isLiveScan ? flow.allClear : ALL_CLEAR_LINKS;
  const small = isLiveScan ? smallIssues(scan?.result) : [];
  const locked = isLiveScan ? scan?.result?.access?.unlocked === false : scan?.unlocked === false;
  const lockedCounts = scan?.result?.access?.locked_counts;
  const [pdfBusy, setPdfBusy] = React.useState(false);
  const downloadPdf = async () => {
    if (!isLiveScan || !scan?.result) {
      showNotice({ kind: 'info', title: 'PDF download', message: 'Open one of your scanned reports to download its PDF.' });
      return;
    }
    setPdfBusy(true);
    try {
      const refs = (scan.result.citations || []).map((c) => ({ ref: c.citation_raw_reference_text, status: c.display_status === 'accessible' || (!c.display_status && c.citation_is_accessible) ? 'public' : 'private', noLink: c.display_status === 'no_link' }));
      const saved = await saveReportPdf(scan.result as never, scan.title, refs, !!locked);
      showNotice({ kind: 'success', title: 'PDF saved', message: saved.inDownloads ? 'The report PDF is in your Downloads folder.' : 'The report PDF is ready to share.' });
      await shareReportPdf(saved);
    } catch {
      showNotice({ kind: 'error', title: 'PDF', message: "Couldn't prepare the PDF." });
    } finally {
      setPdfBusy(false);
    }
  };
  const lockedCount = isLiveScan ? lockedCounts?.recommendations || 0 : RECOMMENDATIONS.length - FREE_RECOMMENDATIONS;
  const categories = isLiveScan ? liveScoreCategories({ ...scan?.result?.score_breakdown, dimension_breakdown: scan?.result?.dimension_breakdown ?? scan?.result?.score_breakdown?.dimension_breakdown }) : SCORE_CATEGORIES;
  // Live reports: each area's own entry (its counts, pairs and points) for the pop-ups
  const liveBreakdown: DimensionBreakdown = (isLiveScan && (scan?.result?.dimension_breakdown ?? scan?.result?.score_breakdown?.dimension_breakdown)) || {};
  const noScore = isLiveScan && !!scan?.result && hasNoScore(scan.result, liveBreakdown);
  const explainArea = explain?.kind === 'area' ? categories.find((c) => c.id === explain.name) : undefined;
  const explainEntry = explain?.kind === 'area' ? liveBreakdown[explain.name] : undefined;
  const rawScore = scan?.result?.overall_coherence_score;
  const score = isLiveScan ? (typeof rawScore === 'number' && Number.isFinite(rawScore) ? Math.round(rawScore) : null) : overallScore(SCORE_CATEGORIES);
  // Live reports show the website's "To fix" cards; the built-in sample keeps its own cards
  const liveCards = isLiveScan ? fixCards(scan?.result) : [];
  const unreviewed = isLiveScan ? unreviewedPairs(scan?.result) : [];
  const recs = isLiveScan ? [] : (locked ? RECOMMENDATIONS.slice(0, FREE_RECOMMENDATIONS) : RECOMMENDATIONS);
  // The sample's recommendations shown as the same cards a live report has
  const cards = isLiveScan ? liveCards : sampleFixCards(recs);
  const shownCount = cards.length;
  const lost = cards.reduce((sum, card) => sum + (card.points ?? 0), 0);
  const usablePairs = isLiveScan ? (scan?.result?.manuscript_flow ?? []).filter((pair) => usablePair(pair, scan?.result?.manuscript_sections ?? [])).length : 0;
  const toFixTotal = shownCount;
  // Nothing to unlock: the report shows its text instead of an Unlock button
  const emptyReport = isLiveScan && isEmptyReport(scan?.result, shownCount);
  const allCitations = isLiveScan ? liveCitations(scan) : CITATIONS;
  const counts = reportCounts(scan?.result, { recommendations: isLiveScan ? flow.issues : recs.length, all_clear: (isLiveScan && locked ? lockedCounts?.all_clear : undefined) ?? allClear.length, citations: allCitations.length + (isLiveScan ? lockedCounts?.citations || 0 : 0) });
  const citations = allCitations
    .map((c, i) => ({ c, number: i + 1 }))
    .filter(({ c }) => citationFilter === null || c.accessible === citationFilter);
  const manuscriptBlocks = isLiveScan ? liveManuscriptBlocks(scan) : MANUSCRIPT_BLOCKS;
  const openBlocks = locked && !isLiveScan ? manuscriptBlocks.slice(0, FREE_MANUSCRIPT_BLOCKS) : manuscriptBlocks;

  const unlock = async () => {
    if (!scan || unlocking.current || emptyReport || reviewUnfinished(scan.result)) return;
    unlocking.current = true;
    try {
      const { scan: updated, charged } = await unlockScan(scan.id);
      setScan(updated);
      if (updated.creditsRemaining !== undefined && updated.creditsRemaining !== null) setCredits(updated.creditsRemaining);
      showNotice(unlockSuccessNotice(charged, updated.creditsRemaining));
    } catch (error: any) {
      showNotice(unlockFailedNotice(error?.message));
    } finally {
      unlocking.current = false;
    }
  };

  const pricing = unlockPricing(scan?.result?.access?.unlock_cost, credits);
  const unlockAction = locked && reviewUnfinished(scan?.result)
    ? { label: 'Review incomplete - scan again', onPress: () => navigation.popTo('Main', { screen: 'Upload' }) }
    : pricing.buyCredits
    ? { label: 'Buy credits', onPress: () => setBuying(true) }
    : { label: pricing.label, onPress: unlock };
  // The unlock bar's title: the sample only knows its recommendations
  const unlockSummary = lockedSummary(isLiveScan ? lockedCounts ?? {} : { recommendations: lockedCount });

  const closeSheet = useCallback(() => {
    setSheetCard(null);
  }, []);

  // "Show me where" on a live card: the quoted sentence, or where the new sentence goes, in the paper
  const showWhere = (item: FixItem) => {
    const sectionText = scan?.result?.manuscript_sections?.find((section) => section.name === item.section)?.text;
    const at = placeInPaper(manuscriptBlocks, item, sectionText);
    if (at === 'withheld') {
      showNotice({ kind: 'info', title: 'Show me where', message: 'This part is in the full report. Unlock it to see where.' });
      return;
    }
    scrollTo.current = at;
    setView('manuscript');
  };

  // A missing link with no sentence: "Show me the end of A" / "Show me the start of B"
  const showPlacement = (section: string, placement: 'start' | 'end') => showWhere({ id: `link-${section}-${placement}`, kind: 'add', section, sectionLabel: section, quote: null, revision: '', placement });

  // "Show me where" in "Pairings": the paragraph that holds the passage, else the start of its section
  const showPassage = (section: string, text: string) => {
    const at = placeInPaper(manuscriptBlocks, { section, quote: text.split('\n')[0].trim().slice(0, 80), placement: null, kind: 'edit' });
    scrollTo.current = at === 'withheld' ? null : at;
    setView('manuscript');
  };

  // The paragraph lands in view once the manuscript has laid out
  useEffect(() => {
    if (view !== 'manuscript' || scrollTo.current === null) return;
    const index = scrollTo.current;
    scrollTo.current = null;
    const t = setTimeout(() => {
      const y = paperY.current + (blockY.current[index] ?? 0) - 12;
      manuscriptScroll.current?.scrollTo({ y: Math.max(0, y), animated: true });
    }, 80);
    return () => clearTimeout(t);
  }, [view]);

  // Leaving a live report asks first (header Home, Android back, back gesture, any other route away).
  // beforeRemove also fires for popTo('Main') because it pops Report off the root stack.
  const liveId = isLiveScan ? scan?.id : undefined;
  useEffect(() => {
    if (!liveId) return;
    return navigation.addListener('beforeRemove', (e) => {
      if (leavingConfirmed.current) return;
      e.preventDefault();
      if (!pendingLeave.current) pendingLeave.current = e.data.action;
      setLeaveOpen(true);
    });
  }, [navigation, liveId]);

  const stayOnReport = () => {
    pendingLeave.current = null;
    setLeaveOpen(false);
  };

  // A live report on screen is remembered so a leftover one is handled at the next start (services/openReport.ts).
  // Loaded on demand, and best effort: a report that cannot be remembered is still deleted when it is left normally.
  useEffect(() => {
    if (!liveId) return;
    let stop: (() => void) | undefined;
    try {
      stop = (require('../services/openReport') as typeof import('../services/openReport')).watchOpenReport(liveId);
    } catch {}
    return () => stop?.();
  }, [liveId]);

  const confirmLeave = async () => {
    const action = pendingLeave.current;
    if (!action || !scan?.id) return;
    setLeaving(true);
    await leaveReport(scan.id);
    setLeaveOpen(false);
    pendingLeave.current = null;
    leavingConfirmed.current = true;
    navigation.dispatch(action);
    leavingConfirmed.current = false;
    setLeaving(false);
  };

  if (scanId && (!loaded || scan?.id !== scanId || !scan?.result)) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + 24, paddingHorizontal: 24 }]}>
        <Pressable onPress={() => navigation.navigate('Main', { screen: 'Home' })} accessibilityRole="button">
          <Text style={styles.headerSmall}>Home</Text>
        </Pressable>
        <Text style={styles.headerTitle}>{loaded && (!scan || scan.id === scanId) ? 'Report unavailable' : 'Loading report?'}</Text>
        {loaded && (!scan || scan.id === scanId) && <Text style={styles.overall}>This scan has no saved result on this device.</Text>}
      </View>
    );
  }

  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      <StatusBar translucent backgroundColor="transparent" barStyle="dark-content" />

      <View style={styles.header}>
        <Pressable onPress={() => navigation.popTo('Main', { screen: 'Home' })} style={styles.headerBtn} accessibilityLabel="Home">
          <LineIcon name="home" size={20} color={brand.ink} />
        </Pressable>
        <View style={styles.flex1}>
          <Text style={styles.headerSmall}>Report</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {scan?.title ?? SAMPLE_REPORT_TITLE}
          </Text>
        </View>
        <Pressable onPress={downloadPdf} disabled={pdfBusy} style={[styles.headerBtn, pdfBusy && { opacity: 0.5 }]} accessibilityLabel="Export PDF">
          <LineIcon name="exportDown" size={20} color={brand.primary} />
        </Pressable>
      </View>

      <View style={styles.toggle}>
        {(
          [
            { key: 'report', label: 'Report' },
            { key: 'manuscript', label: 'Manuscript' },
          ] as const
        ).map((o) => (
          <Pressable key={o.key} onPress={() => setView(o.key)} style={[styles.toggleItem, view === o.key && styles.toggleOn]}>
            <Text style={[styles.toggleText, view === o.key && styles.toggleTextOn]}>{o.label}</Text>
          </Pressable>
        ))}
      </View>

      {/* Nothing below renders until we know whether this report is locked */}
      {loaded && view === 'report' && (
        <ScrollView
          contentContainerStyle={[styles.reportScroll, !locked && { paddingBottom: 24 + insets.bottom }]}
          showsVerticalScrollIndicator={false}
        >
          <ScoreCard
            score={score}
            noScore={noScore || score === null}
            provisional={review.unreviewed > 0}
            onPress={isLiveScan ? () => setExplain({ kind: 'overall' }) : undefined}
          />
          {review.provisional && <Text style={styles.overall}>{review.provisional}</Text>}
          {review.note && <Text style={styles.overall}>{review.note}</Text>}

          <View>
            <View style={styles.tabs}>
              {(
                [
                  { key: 'recs', label: 'To fix', count: toFixTotal },
                  { key: 'clear', label: 'Pairings', count: usablePairs },
                  { key: 'citations', label: 'Citations', count: counts.citations },
                ] as const
              ).map((o) => (
                <Pressable key={o.key} onPress={() => setTab(o.key)} style={[styles.tab, tab === o.key && styles.toggleOn]}>
                  <Text style={[styles.tabText, tab === o.key && styles.toggleTextOn]} numberOfLines={1}>
                    {o.label}
                  </Text>
                  <Text style={[styles.tabCount, tab === o.key && styles.tabCountOn]}>{o.count}</Text>
                </Pressable>
              ))}
            </View>

            {tab === 'recs' && (
              <View style={styles.panel}>
                {!locked && score !== null && <FixSummary count={shownCount} score={score} lost={lost} />}
                {cards.map((card) => <FixPreview key={`${card.pairOrder}-${card.missingLink ? 'link' : 'pair'}`} card={card} onShowWhere={showWhere} onShowPlacement={showPlacement} onHowToFix={() => setSheetCard(card)} />)}
                {isLiveScan && unreviewed.length > 0 && (
                  <View style={styles.unreviewed}>
                    <Text style={styles.unreviewedTitle}>{unreviewedMessage(scan?.result, unreviewed.length)}</Text>
                    {unreviewed.map((pair) => (
                      <Text key={pair.order} style={styles.unreviewedItem}>{pair.a} ↔ {pair.b}</Text>
                    ))}
                  </View>
                )}
                {shownCount === 0 && small.length > 0 && <SmallIssueList title="No recommendations. The weakest connections that cost points:" items={small.slice(0, 3)} />}
                {shownCount === 0 && small.length === 0 && unreviewed.length === 0 && (isLiveScan ? <NothingToFix pairs={usablePairs} /> : <Text style={styles.citeIntro}>No recommendations to show.</Text>)}
              </View>
            )}

            {tab === 'clear' && (
              <View style={styles.panel}>
                {isLiveScan && scan?.result
                  ? <CheckedTab result={scan.result} onShowPassage={showPassage} />
                  : <Text style={styles.citeIntro}>The sample report has no pair details.</Text>}
              </View>
            )}

            {tab === 'citations' && (
              <View style={styles.panel}>
                {locked && isLiveScan ? <Text style={styles.citeIntro}>{lockedCounts?.citations ?? 0} citations checked in the full report.</Text> : <>
                <Text style={styles.citeIntro}>Tap any status card to filter the list. Tap it again to clear.</Text>
                <View style={styles.citeStats}>
                  {[
                    { value: true, label: 'ACCESSIBLE (PUBLIC)' },
                    { value: false, label: 'INACCESSIBLE (PRIVATE)' },
                  ].map((o) => (
                    <Pressable
                      key={o.label}
                      onPress={() => setCitationFilter(citationFilter === o.value ? null : o.value)}
                      style={[styles.citeStat, citationFilter === o.value && styles.citeStatOn]}
                    >
                      <Text style={styles.citeStatLabel}>{o.label}</Text>
                      <Text style={styles.citeStatValue}>{allCitations.filter((c) => c.accessible === o.value).length}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={styles.citeLegend}>
                  Accessible (Public) = anyone can open the source · Inaccessible (Private) = private, needs permission or a login, or has no link to check.
                </Text>
                {citations.map(({ c, number }) => (
                  <CitationCard key={number} citation={c} number={number} />
                ))}
                {locked && <Text style={styles.citeMore}>+ {isLiveScan ? lockedCounts?.citations || 0 : CITATIONS.length - FREE_CITATIONS} more citations</Text>}
                </>}
              </View>
            )}

          </View>
        </ScrollView>
      )}

      {loaded && view === 'report' && locked && emptyReport && (
        <View style={[styles.emptyNote, { paddingBottom: 16 + insets.bottom }]}>
          <Text style={styles.citeIntro}>{EMPTY_REPORT_TEXT}</Text>
        </View>
      )}

      {loaded && view === 'report' && locked && !emptyReport && (
        <LinearGradient colors={['#F1F0FF', '#E8E7FF']} style={[styles.unlockBar, { paddingBottom: 20 + insets.bottom }]}>
          {unlockSummary ? <Text style={styles.unlockTitle}>{unlockSummary}</Text> : null}
          <PressableScale onPress={unlockAction.onPress} style={styles.unlockBtn}>
            <LineIcon name="lock" size={18} color="#FFFFFF" />
            <Text style={styles.unlockBtnText}>{unlockAction.label}</Text>
          </PressableScale>
          <View style={styles.unlockHint}>
            <LineIcon name="coin" size={15} color={brand.sub} />
            <Text style={styles.unlockHintText}>{creditsLabel(credits)}</Text>
          </View>
        </LinearGradient>
      )}

      {loaded && view === 'manuscript' && (
        <ScrollView ref={manuscriptScroll} contentContainerStyle={{ paddingBottom: 24 + insets.bottom }} showsVerticalScrollIndicator={false}>
          <View style={styles.status}>
            <View style={styles.done}>
              <LineIcon name="check" size={14} color="#12703F" strokeWidth={2.4} />
              <Text style={styles.doneText}>{review.provisional || review.note ? 'Analysis finished' : 'Analysis complete'}</Text>
            </View>
            {locked ? (
              <Text style={styles.overall}>
                Free preview · <Text style={styles.overallBold}>{shownCount} finding{shownCount === 1 ? '' : 's'} shown</Text> · Unlock to see all
              </Text>
            ) : isLiveScan ? (
              <Text style={styles.overall}>
                Overall assessment <Text style={styles.overallBold}>{formatBand(scan?.result?.score_breakdown?.band)}</Text>. {scan?.result?.display_counts?.recommendations ?? recs.length} findings across {scan?.result?.sections_analyzed.length || 0} sections.
              </Text>
            ) : (
              <Text style={styles.overall}>
                Overall assessment <Text style={styles.overallBold}>Needs revision coherence</Text> · {RECOMMENDATIONS.length} findings
                across 8 sections
              </Text>
            )}
            <View style={styles.tip}>
              <LineIcon name="tap" size={15} color={brand.hint} />
              <Text style={styles.tipText}>Tap a highlight to see the finding.</Text>
            </View>
          </View>

          <View style={styles.paper} onLayout={(e) => (paperY.current = e.nativeEvent.layout.y)}>
            {openBlocks.map((b, i) => (
              <View key={i} onLayout={(e) => (blockY.current[i] = e.nativeEvent.layout.y)}>
                {b.kind === 'text' ? (
                  <Paragraph
                    text={b.text}
                    section={b.section}
                    recommendations={isLiveScan ? liveMarks(liveCards) : recs}
                    activeId={sheetCard?.items[0]?.id}
                    onPick={(rec) => setSheetCard(cards.find((card) => card.items.some((item) => item.id === rec.id)) ?? null)}
                  />
                ) : (
                  <Text style={BLOCK_STYLE(b.kind)}>{b.text}</Text>
                )}
              </View>
            ))}

            {locked && (
              <View style={styles.lockWrap}>
                {/* Decorative: the backend doesn't send locked text, so live reports blur the sample manuscript */}
                <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  {!isLiveScan && MANUSCRIPT_BLOCKS.slice(FREE_MANUSCRIPT_BLOCKS).map((b, i) => (
                    <Text key={i} style={[BLOCK_STYLE(b.kind), styles.blurred]}>
                      {b.text}
                    </Text>
                  ))}
                </View>
                {emptyReport ? (
                  <View style={styles.emptyNote}>
                    <Text style={styles.citeIntro}>{EMPTY_REPORT_TEXT}</Text>
                  </View>
                ) : (
                  <View style={styles.lockCard}>
                    <LineIcon name="lock" size={22} color={brand.primary} />
                    <Text style={styles.lockTitle}>The rest of your manuscript is covered by the full report.</Text>
                    <PressableScale onPress={unlockAction.onPress} style={styles.lockBtn}>
                      <Text style={styles.lockBtnText}>{unlockAction.label}</Text>
                    </PressableScale>
                    <Text style={styles.lockHint}>{creditsLabel(credits)}</Text>
                  </View>
                )}
              </View>
            )}
          </View>
        </ScrollView>
      )}

      <BottomSheet inline visible={!!sheetCard} onClose={closeSheet}>
        {sheetCard && (
          <ScrollView style={styles.cardSheet} showsVerticalScrollIndicator={false}>
            <FixCardView card={sheetCard} onShowWhere={(item) => { closeSheet(); showWhere(item); }} onShowPlacement={(section, placement) => { closeSheet(); showPlacement(section, placement); }} />
          </ScrollView>
        )}
      </BottomSheet>
      <BuyCreditsSheet visible={buying} onClose={() => setBuying(false)} />
      <BackgroundScanProgress />
      {explain?.kind === 'area' && explainArea && explainEntry && scan?.result && (
        <AreaExplainer name={explain.name} label={explainArea.name} description={explainArea.desc} color={explainArea.color} entry={explainEntry} result={scan.result} onClose={() => setExplain(null)} />
      )}
      {explain?.kind === 'overall' && scan?.result && (
        <OverallExplainer result={scan.result} breakdown={liveBreakdown} onClose={() => setExplain(null)} onArea={(name) => setExplain({ kind: 'area', name })} />
      )}
      {isLiveScan && (
        <LeaveReportDialog visible={leaveOpen} title={scan?.title ?? ''} score={scan?.score ?? 0} busy={leaving} onDownload={downloadPdf} onStay={stayOnReport} onLeave={confirmLeave} />
      )}
    </View>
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
  reportScroll: {
    paddingBottom: 24,
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: brand.line,
  },
  headerBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSmall: {
    fontFamily: fonts.sans[600],
    fontSize: 11.5,
    color: brand.hint,
  },
  headerTitle: {
    fontFamily: fonts.sans[700],
    fontSize: 14,
    color: brand.ink,
  },
  toggle: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 12,
    marginHorizontal: 16,
    padding: 4,
    borderRadius: 14,
    backgroundColor: '#EAE9F8',
  },
  toggleItem: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 4,
    borderRadius: 10,
    alignItems: 'center',
  },
  toggleOn: {
    backgroundColor: '#FFFFFF',
    shadowColor: brand.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 2,
  },
  toggleText: {
    fontFamily: fonts.sans[700],
    fontSize: 13,
    color: brand.muted,
  },
  toggleTextOn: {
    color: brand.ink,
  },

  // Hero

  // Breakdown

  // Category popover

  // Category detail

  // Tabs
  tabs: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 20,
    marginHorizontal: 16,
    padding: 4,
    borderRadius: 14,
    backgroundColor: '#EAE9F8',
  },
  tab: {
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 10,
  },
  tabText: {
    fontFamily: fonts.sans[700],
    fontSize: 12.5,
    color: brand.muted,
  },
  tabCount: {
    overflow: 'hidden',
    minWidth: 20,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    textAlign: 'center',
    fontFamily: fonts.sans[800],
    fontSize: 11,
    color: brand.sub,
    backgroundColor: '#DCDAF0',
  },
  tabCountOn: {
    color: brand.primary,
    backgroundColor: '#FFFFFF',
  },
  panel: {
    gap: 10,
    marginTop: 14,
    marginHorizontal: 16,
  },

  // Recommendation

  // All clear
  clearRow: {
    gap: 5,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#BDEFD8',
    backgroundColor: '#E9FBF3',
  },
  clearTitle: {
    fontFamily: fonts.sans[600],
    fontSize: 14.5,
    lineHeight: 20,
    color: '#064E3B',
  },
  clearArrow: {
    fontFamily: fonts.sans[500],
    color: '#3B8F70',
  },
  clearNoteText: {
    flex: 1,
    fontFamily: fonts.sans[500],
    fontSize: 13,
    color: '#0F7A55',
  },

  // Citations
  citeIntro: {
    fontFamily: fonts.sans[400],
    fontSize: 13,
    lineHeight: 20,
    color: brand.sub,
  },
  citeStats: {
    flexDirection: 'row',
    gap: 10,
  },
  citeStat: {
    flex: 1,
    minWidth: 0,
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E0DEF5',
    backgroundColor: '#FFFFFF',
  },
  citeStatOn: {
    borderColor: brand.primary,
    backgroundColor: '#F6F5FF',
  },
  citeStatLabel: {
    fontFamily: fonts.mono[400],
    fontSize: 10.5,
    letterSpacing: 0.84,
    color: brand.label,
  },
  citeStatValue: {
    fontFamily: fonts.sans[800],
    fontSize: 26,
    lineHeight: 28,
    color: brand.ink,
  },
  citeLegend: {
    fontFamily: fonts.sans[400],
    fontSize: 12.5,
    lineHeight: 19,
    color: brand.hint,
  },
  citation: {
    gap: 10,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#A7F0CE',
    backgroundColor: '#E9FBF3',
  },
  citationPrivate: {
    borderColor: brand.dangerBorder,
    backgroundColor: '#FFF4F6',
  },
  citationBody: {
    flexDirection: 'row',
    gap: 12,
  },
  citationNum: {
    minWidth: 10,
    paddingTop: 2,
    fontFamily: fonts.sans[700],
    fontSize: 11,
    color: brand.label,
  },
  citationText: {
    flex: 1,
    minWidth: 0,
    fontFamily: fonts.sans[400],
    fontSize: 13.5,
    lineHeight: 22,
    color: '#1B1A47',
  },
  citationUrl: {
    color: brand.bright,
  },
  citationPill: {
    alignSelf: 'flex-end',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: '#C9F5E0',
    fontFamily: fonts.sans[700],
    fontSize: 11,
    color: '#0F7A55',
  },
  citationPillPrivate: {
    backgroundColor: '#FBDDE4',
    color: brand.danger,
  },
  citeMore: {
    paddingVertical: 4,
    fontFamily: fonts.sans[400],
    fontSize: 12.5,
    color: brand.hint,
    textAlign: 'center',
  },

  smallIssues: { marginTop: 16, gap: 8 },
  unreviewed: { gap: 6, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#FDE68A', backgroundColor: '#FFFBEB' },
  unreviewedTitle: { fontFamily: fonts.sans[700], fontSize: 13.5, lineHeight: 20, color: '#78350F' },
  unreviewedItem: { fontFamily: fonts.sans[400], fontSize: 12.5, color: '#78350F' },
  cardSheet: { maxHeight: 520 },
  smallIssuesTitle: { fontSize: 14, fontWeight: '700', color: '#0B0F3D' },
  smallIssueCategories: { fontSize: 13, color: '#4B5275' },
  // Plain note shown instead of the unlock bar when a locked report has nothing to unlock
  emptyNote: {
    paddingHorizontal: 20,
    paddingTop: 16,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  // Unlock bar
  unlockBar: {
    gap: 9,
    paddingTop: 14,
    paddingHorizontal: 16,
    borderTopWidth: 1,
    borderTopColor: brand.border,
  },
  unlockTitle: {
    fontFamily: fonts.sans[700],
    fontSize: 14,
    color: brand.ink,
  },
  unlockBtn: {
    height: 50,
    borderRadius: 14,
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
  unlockBtnText: {
    fontFamily: fonts.sans[800],
    fontSize: 15,
    color: '#FFFFFF',
  },
  unlockHint: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  unlockHintText: {
    fontFamily: fonts.sans[400],
    fontSize: 12.5,
    color: brand.sub,
  },

  // Manuscript
  status: {
    gap: 7,
    marginTop: 14,
    marginHorizontal: 16,
  },
  done: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 28,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#DDF7E8',
  },
  doneText: {
    fontFamily: fonts.sans[800],
    fontSize: 12.5,
    color: '#12703F',
  },
  overall: {
    fontFamily: fonts.sans[400],
    fontSize: 13,
    lineHeight: 20,
    color: brand.label,
  },
  overallBold: {
    fontFamily: fonts.sans[800],
    color: brand.ink,
  },
  tip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tipText: {
    fontFamily: fonts.sans[600],
    fontSize: 12.5,
    color: brand.hint,
  },
  paper: {
    marginTop: 12,
    marginHorizontal: 16,
    paddingTop: 20,
    paddingHorizontal: 20,
    paddingBottom: 18,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: brand.line,
    backgroundColor: '#FFFFFF',
  },
  paperChapter: {
    marginBottom: 12,
    fontFamily: fonts.serif[700],
    fontSize: 12,
    letterSpacing: 1.2,
    color: brand.label,
  },
  paperHeading: {
    marginTop: 14,
    marginBottom: 8,
    fontFamily: fonts.serif[700],
    fontSize: 15,
    color: '#1B1A47',
  },
  paperText: {
    marginBottom: 10,
    fontFamily: fonts.serif[400],
    fontSize: 14.5,
    lineHeight: 25,
    color: '#1B1A47',
    textAlign: 'justify',
  },
  highlight: {
    backgroundColor: '#FFE8A3',
    // Android ignores textDecorationColor and would draw a black line
    ...Platform.select({ ios: { textDecorationLine: 'underline' as const, textDecorationColor: '#E0A53C' } }),
  },
  highlightActive: {
    backgroundColor: '#FFD86B',
  },
  lockWrap: {
    marginTop: 6,
  },
  // RN has no text blur, so the glyphs go near-invisible and only a soft shadow of them shows
  blurred: {
    color: 'rgba(27,26,71,0.02)',
    textShadowColor: 'rgba(27,26,71,0.6)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 16,
  },
  lockCard: {
    position: 'absolute',
    top: 36,
    left: '4%',
    right: '4%',
    alignItems: 'center',
    gap: 10,
    paddingTop: 18,
    paddingHorizontal: 18,
    paddingBottom: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: brand.line,
    backgroundColor: '#FFFFFF',
    shadowColor: brand.ink,
    shadowOffset: { width: 0, height: 20 },
    shadowOpacity: 0.3,
    shadowRadius: 24,
    elevation: 12,
  },
  lockTitle: {
    fontFamily: fonts.sans[800],
    fontSize: 14,
    lineHeight: 20,
    color: brand.ink,
    textAlign: 'center',
  },
  lockBtn: {
    alignSelf: 'stretch',
    height: 46,
    borderRadius: 12,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockBtnText: {
    fontFamily: fonts.sans[800],
    fontSize: 14.5,
    color: '#FFFFFF',
  },
  lockHint: {
    fontFamily: fonts.sans[600],
    fontSize: 12.5,
    color: brand.hint,
  },

  // Finding sheet
});
