import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Pressable,
  Platform,
  StatusBar,
  Modal,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Svg, { Circle } from 'react-native-svg';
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
  categoryGroups,
  citationPresentation,
  formatCategoryPercent,
  formatBand,
  groupRecommendations,
  categoryPercent,
  EMPTY_REPORT_TEXT,
  isEmptyReport,
  smallIssues,
  SmallIssue,
  fixCards,
  FixCard,
  FixItem,
  unreviewedMessage,
  unreviewedPairs,
  CheckGroup,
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
  ScoreCategory,
} from '../data/report';
import { DimensionBreakdown, DimensionName, ScanItem } from '../data/scans';
import { hasNoScore } from '../data/traceability';
import { AreaExplainer } from '../components/report/AreaExplainer';
import { OverallExplainer } from '../components/report/OverallExplainer';
import { getAllScans, unlockScan } from '../services/scanRepository';
import { useCreditBalance } from '../services/credits';
import { BackgroundScanProgress } from '../components/scan/BackgroundScanProgress';
import { NoticeHost } from '../components/NoticeHost';
import { notify as showNotice } from '../services/notify';
import { unlockFailedNotice, unlockSuccessNotice } from '../services/noticeMessages';
import { sectionTextWithoutTables } from '../services/tableContent';
import { saveReportPdf, shareReportPdf } from '../services/reportPdfFile';
import { LeaveReportDialog } from '../components/LeaveReportDialog';
import { leaveReport } from '../services/leaveReport';
import { FixCard as FixCardView } from '../components/report/FixCard';

type Props = NativeStackScreenProps<RootStackParamList, 'Report'>;
type ReportView = 'report' | 'manuscript';
type ReportTab = 'recs' | 'clear' | 'citations';

const FREE_RECOMMENDATIONS = 1;
const FREE_CITATIONS = 2;
const RING_RADIUS = 42;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const RING_SEGMENT = 21.5; // share of the ring each category owns, leaving small gaps between them
const GRID_TOP = 10;

const creditsLabel = (n: number | null) => (n === null ? 'Checking your credits…' : `You have ${n} ${n === 1 ? 'credit' : 'credits'}`);

/** Score ring split into one arc per category, each filled to that category's score. */
const CategoryRing: React.FC<{ score: number | null; categories: ScoreCategory[]; noScore?: boolean }> = ({ score, categories, noScore = false }) => (
  <View style={styles.ring}>
    <Svg width={108} height={108} viewBox="0 0 100 100">
      {categories.map((c, i) => {
        const pct = categoryPercent(c);
        const arc = (share: number) => [(share / 100) * RING_LENGTH, RING_LENGTH];
        const shared = {
          cx: 50,
          cy: 50,
          r: RING_RADIUS,
          fill: 'none',
          strokeWidth: 9,
          strokeLinecap: 'round' as const,
            rotation: -88 + i * (360 / categories.length),
          originX: 50,
          originY: 50,
        };
        const stroke = pct === null ? '#FFFFFF' : c.color;
        return (
          <React.Fragment key={c.id}>
            <Circle {...shared} stroke={stroke} strokeOpacity={0.3} strokeDasharray={arc(RING_SEGMENT)} />
            {pct !== null && <Circle {...shared} stroke={stroke} strokeDasharray={arc((RING_SEGMENT * pct) / 100)} />}
          </React.Fragment>
        );
      })}
    </Svg>
    <View style={styles.ringCenter}>
      <Text style={[styles.ringScore, score === null && !noScore && { fontSize: 12 }]}>{noScore ? '–' : score === null ? 'Unavailable' : score}</Text>
      {noScore ? <Text style={styles.ringMax}>no score</Text> : score !== null && <Text style={styles.ringMax}>/100</Text>}
    </View>
  </View>
);

const Bar: React.FC<{ pct: number; color: string }> = ({ pct, color }) => (
  <View style={styles.bar}>
    <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: color }]} />
  </View>
);

const CategoryCard: React.FC<{ category: ScoreCategory; open: boolean; onPress?: () => void }> = ({ category: c, open, onPress }) => {
  const pct = categoryPercent(c);
  return (
    <Pressable onPress={onPress} style={[styles.catCard, open && styles.catCardOpen]}>
      <View style={styles.catLabelRow}>
        <View style={[styles.dot, { backgroundColor: c.color }]} />
        <Text style={styles.catLabel}>{c.name}</Text>
      </View>
      {pct === null ? (
        <Text style={styles.catNa}>Not applicable</Text>
      ) : (
        <View style={styles.catScoreRow}>
          <Text style={styles.catScore}>{formatCategoryPercent(pct)}</Text>
          <Text style={styles.catUnit}>%</Text>
        </View>
      )}
      {pct !== null && c.cardLine !== undefined ? (
        // Live reports: the website's one line (what lost points, counted)
        c.cardLine ? <Text style={styles.catCaption}>{c.cardLine}</Text> : null
      ) : pct !== null && (c.flow || c.cross) ? (
        // One line per check, as the website shows them
        categoryGroups(c).map((g) => (
          <Text key={g.label} style={styles.catCaption}>
            {g.label} {g.count.passed}/{g.count.items}
          </Text>
        ))
      ) : (
        <Text style={styles.catCaption}>{pct === null ? c.naCaption : c.total === undefined ? `${Math.round(pct)} out of 100` : `${c.correct} out of ${c.total} correct`}</Text>
      )}
      <Bar pct={pct ?? 0} color={c.color} />
    </Pressable>
  );
};

const GROUP_FULL = '#00C875';
const GROUP_PART = '#F7C100';
const GROUP_LOST = '#E6E5EE';

const pctText = (n: number) => `${+n.toFixed(2)}%`;

/** Bar split into full points, part points and points lost. */
const PointsBar: React.FC<{ full: number; part: number }> = ({ full, part }) => (
  <View style={styles.pointsBar}>
    <View style={{ width: `${full}%`, backgroundColor: GROUP_FULL }} />
    <View style={{ width: `${part}%`, backgroundColor: GROUP_PART }} />
  </View>
);

const Legend: React.FC = () => (
  <View style={styles.legend}>
    {[
      ['full points', GROUP_FULL],
      ['part points', GROUP_PART],
      ['points lost', GROUP_LOST],
    ].map(([label, color]) => (
      <View key={label} style={styles.legendItem}>
        <View style={[styles.legendDot, { backgroundColor: color }]} />
        <Text style={styles.legendText}>{label}</Text>
      </View>
    ))}
  </View>
);

const groupParts = (g: CheckGroup) => {
  const full = (g.count.passed / g.count.items) * 100;
  const part = g.percent === undefined ? 0 : Math.max(0, Math.min(100 - full, g.percent - full));
  return { full, part };
};

const bothKnown = (groups: CheckGroup[]) => groups.length === 2 && groups.every((g) => g.percent !== undefined);

const CategoryDetail: React.FC<{ category: ScoreCategory; groups: CheckGroup[]; visible: boolean; onClose: () => void }> = ({
  category: c,
  groups,
  visible,
  onClose,
}) => {
  const pct = categoryPercent(c);
  const formula = groups.length === 2 ? `Score = ½ × ${groups[0].label} + ½ × ${groups[1].label}` : `Score = ${groups[0]?.label ?? c.name}`;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.detailScrim} onPress={onClose}>
        <Pressable style={styles.detailCard} onPress={() => {}}>
          <View style={styles.detailHead}>
            <View style={styles.flex1}>
              <View style={styles.catLabelRow}>
                <View style={[styles.legendDot, { backgroundColor: c.color }]} />
                <Text style={styles.detailTitle}>
                  {c.name}: {pct === null ? 'n/a' : pctText(pct)}
                </Text>
              </View>
              <Text style={styles.detailDesc}>{c.desc}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <Text style={styles.detailClose}>Close</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.detailBody}>
            <Legend />
            {groups.map((g) => {
              const { full, part } = groupParts(g);
              const points = g.percent === undefined ? undefined : +((g.percent / 100) * g.count.items).toFixed(2);
              return (
                <View key={g.label}>
                  <Text style={styles.detailGroup}>
                    {g.label}: {g.count.passed} of {g.count.items}
                  </Text>
                  <PointsBar full={full} part={part} />
                  <Text style={styles.detailLine}>
                    {g.count.passed} of {g.count.items} are correct (full point).
                    {g.percent !== undefined && g.percent > full
                      ? ` The others still earned part of a point, so together they earned ${points} of ${g.count.items} points = ${pctText(g.percent)}.`
                      : g.count.passed < g.count.items
                        ? ' The others earned little or nothing.'
                        : ''}
                  </Text>
                </View>
              );
            })}
            {pct !== null && (
              <View style={styles.putBox}>
                <Text style={styles.putTitle}>Putting it together</Text>
                <Text style={styles.putFormula}>{formula}</Text>
                <Text style={styles.putCalc}>
                  {bothKnown(groups) ? `= ½ × ${pctText(groups[0].percent!)} + ½ × ${pctText(groups[1].percent!)} = ${pctText(pct)}` : `= ${pctText(pct)}`}
                </Text>
                <Bar pct={pct} color={c.color} />
              </View>
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
      <NoticeHost modal />
    </Modal>
  );
};

const CategoryPopover: React.FC<{ category: ScoreCategory; top: number; arrowLeft: `${number}%`; onClose: () => void }> = ({
  category: c,
  top,
  arrowLeft,
  onClose,
}) => {
  const [detail, setDetail] = useState(false);
  const pct = categoryPercent(c);
  const groups = categoryGroups(c);
  const totalChecks = groups.reduce((n, g) => n + g.count.items, 0);
  return (
    <View style={[styles.pop, { top }]}>
      <View style={[styles.popArrow, { left: arrowLeft }]} />
      <View style={styles.popHead}>
        <View style={[styles.catLabelRow, styles.flex1]}>
          <View style={[styles.dot, { backgroundColor: c.color }]} />
          <Text style={styles.popTitle}>{c.name}</Text>
        </View>
        {pct === null ? (
          <Text style={styles.popNa}>Not applicable</Text>
        ) : (
          <Text style={styles.popUnit}>
            <Text style={styles.popScore}>{+pct.toFixed(2)}</Text>%
          </Text>
        )}
      </View>
      <Text style={styles.popDesc}>{c.desc}</Text>
      {pct === null ? (
        <Text style={styles.popNote}>{c.naNote}</Text>
      ) : (
        <>
          <Legend />
          {groups.map((g) => {
            const { full, part } = groupParts(g);
            return (
              <View key={g.label}>
                <Text style={styles.popGroup}>
                  {g.label}: {g.count.passed} out of {g.count.items}
                </Text>
                <PointsBar full={full} part={part} />
                <Text style={styles.popBasis}>
                  <Text style={styles.popBasisBold}>Basis:</Text> The system checked {g.count.items} {g.count.items === 1 ? 'pair' : 'pairs'} of sections.{'\n'}
                  <Text style={styles.popBasisBold}>Result:</Text> {g.count.passed} got full points.
                  {g.count.passed < g.count.items ? ' The rest got partial points.' : ''}
                </Text>
              </View>
            );
          })}
          {groups.length > 0 && (
            <Pressable onPress={() => setDetail(true)} style={styles.computeBox}>
              <Text style={styles.computeHead}>How are these computed</Text>
              <Text style={styles.computeLine}>
                Total Checks = {groups.map((g) => g.count.items).join(' + ')}
                {groups.length > 1 ? ` = ${totalChecks}` : ''}
              </Text>
              {groups.map((g) =>
                g.percent === undefined ? null : (
                  <Text key={g.label} style={styles.computeLine}>
                    {g.label} = {+((g.percent / 100) * g.count.items).toFixed(2)} points ÷ {g.count.items} = {pctText(g.percent)}
                  </Text>
                ),
              )}
              <Text style={[styles.computeLine, styles.computeStrong]}>
                Category Score = {bothKnown(groups) ? `(${pctText(groups[0].percent!)} + ${pctText(groups[1].percent!)}) ÷ 2 = ` : ''}
                {pctText(pct)}
              </Text>
              {groups.length === 2 && <Text style={styles.computeLine}>50/50 weighting: each group counts for half.</Text>}
            </Pressable>
          )}
          {groups.length > 0 && (
            <Text style={styles.stepLink} onPress={() => setDetail(true)}>
              Tap the box for the step-by-step view.
            </Text>
          )}
          {groups.some((g) => g.count.items < 3) && <Text style={styles.popWarn}>A group has under 3 checks: one check moves the score a lot.</Text>}
          <CategoryDetail category={c} groups={groups} visible={detail} onClose={() => setDetail(false)} />
        </>
      )}
      <Pressable onPress={onClose} style={styles.popClose}>
        <Text style={styles.popCloseText}>Close</Text>
      </Pressable>
    </View>
  );
};

const RecommendationCard: React.FC<{ rec: ReportRecommendation; onShow: () => void }> = ({ rec, onShow }) => (
  <View style={styles.recCard}>
    <View style={styles.recTagRow}>
      <View style={styles.recTag}>
        <LineIcon name="bolt" size={13} color="#12703F" />
        <Text style={styles.recTagText}>{rec.tag}</Text>
      </View>
      <Text style={styles.recCategory}>Category: {rec.category}</Text>
    </View>
    <Text style={styles.recTitle}>{rec.title}</Text>
    <Pressable onPress={onShow} style={styles.recLink}>
      <Text style={styles.recChip} numberOfLines={1}>
        {rec.from}
      </Text>
      <View style={styles.weakLink}>
        <View style={styles.weakDash} />
        <Text style={styles.weakText}>weak link</Text>
      </View>
      <Text style={styles.recChip} numberOfLines={1}>
        {rec.to}
      </Text>
    </Pressable>
    <Text style={styles.recWhy}>{rec.why}</Text>
    <View style={styles.recDivider} />
    <Text style={styles.recStepsLabel}>WHAT TO DO</Text>
    <>
    <View style={styles.recStep}>
      <View style={styles.recStepNum}>
        <Text style={styles.recStepNumText}>1</Text>
      </View>
      <Text style={[styles.recStepText, styles.flex1]}>
        Go to the <Text style={styles.recStepBold}>{rec.where}</Text>.
      </Text>
    </View>
    <View style={styles.recStep}>
      <View style={styles.recStepNum}>
        <Text style={styles.recStepNumText}>2</Text>
      </View>
      <View style={[styles.flex1, styles.recStepBody]}>
        <Text style={styles.recStepText}>{rec.action}:</Text>
        <View style={styles.recQuote}>
          <View style={styles.recQuoteBar} />
          <Text style={styles.recQuoteText}>{rec.sentences}</Text>
        </View>
      </View>
    </View>
    </>
    <View style={styles.recActions}>
      <PressableScale onPress={onShow} style={styles.recShow}>
        <LineIcon name="pin" size={16} color={brand.primary} />
        <Text style={styles.recShowText}>Show me where</Text>
      </PressableScale>
    </View>
  </View>
);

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
  const [openCategory, setOpenCategory] = useState<number | null>(null);
  // Live reports: the area pop-up (one area) or the overall pop-up
  const [explain, setExplain] = useState<{ kind: 'area'; name: DimensionName } | { kind: 'overall' } | null>(null);
  const [rowBottoms, setRowBottoms] = useState([0, 0]);
  const [citationFilter, setCitationFilter] = useState<boolean | null>(null);
  const [sheetRec, setSheetRec] = useState<ReportRecommendation | null>(null);
  const [sheetCard, setSheetCard] = useState<FixCard | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const pendingLeave = useRef<NavigationAction | null>(null);
  const leavingConfirmed = useRef(false);

  const unlocking = useRef(false);
  const reportScroll = useRef<ScrollView>(null);
  const breakdownY = useRef(0);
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
  const shownCount = isLiveScan ? liveCards.length : recs.length;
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
    ? { label: 'Review incomplete - scan again', onPress: () => navigation.navigate('Main', { screen: 'Upload' }) }
    : pricing.buyCredits
    ? { label: 'Buy credits', onPress: () => navigation.navigate('Main', { screen: 'Credits' }) }
    : { label: pricing.label, onPress: unlock };

  // Bring the tapped row to the top so the whole popover clears the unlock bar
  const toggleCategory = (index: number) => {
    const opening = openCategory !== index;
    setOpenCategory(opening ? index : null);
    if (opening) reportScroll.current?.scrollTo({ y: breakdownY.current + (index < 2 ? 0 : rowBottoms[0]), animated: true });
  };

  const closeSheet = useCallback(() => {
    setSheetRec(null);
    setSheetCard(null);
  }, []);

  // Sample cards open their sheet next to the paper
  const showInManuscript = (rec: ReportRecommendation) => {
    const at = placeInPaper(manuscriptBlocks, { section: rec.where, quote: rec.highlight, placement: null, kind: 'edit' });
    scrollTo.current = at === 'withheld' ? null : at;
    setView('manuscript');
    setSheetRec(rec);
  };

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
  // beforeRemove also fires for navigate('Main') because it pops Report off the root stack.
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
        <Pressable onPress={() => navigation.navigate('Main', { screen: 'Home' })} style={styles.headerBtn} accessibilityLabel="Home">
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
          ref={reportScroll}
          contentContainerStyle={[styles.reportScroll, !locked && { paddingBottom: 24 + insets.bottom }]}
          showsVerticalScrollIndicator={false}
        >
          <LinearGradient
            colors={[brand.deep, brand.primary, brand.bright]}
            locations={[0, 0.7, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.hero}
          >
            <Pressable
              disabled={!isLiveScan}
              onPress={() => setExplain({ kind: 'overall' })}
              accessibilityRole="button"
              accessibilityLabel="How the overall score was worked out"
            >
              <CategoryRing score={score} categories={categories} noScore={noScore} />
            </Pressable>
            <View style={styles.heroText}>
              {review.unreviewed > 0 && <Text style={styles.heroSub}>Provisional</Text>}
              <Text style={styles.heroTitle}>Overall coherence score</Text>
              <Text style={styles.heroSub}>{isLiveScan ? formatBand(scan?.result?.score_breakdown?.band) : 'Needs revision. Average of the four categories, rounded up.'}</Text>
            </View>
          </LinearGradient>
          {review.provisional && <Text style={styles.overall}>{review.provisional}</Text>}
          {review.note && <Text style={styles.overall}>{review.note}</Text>}

          <View style={styles.breakdownHead}>
            <Text style={styles.breakdownLabel}>BREAKDOWN OF YOUR TOTAL SCORE</Text>
            <Text style={styles.breakdownHint}>Tap a card</Text>
          </View>

          {/* The popover floats over what follows the grid; they share this parent so it stays tappable on Android */}
          <View onLayout={(e) => (breakdownY.current = e.nativeEvent.layout.y)}>
            <View style={styles.grid}>
              {[0, 2].filter((start) => categories.length > start).map((start, row) => (
                <View
                  key={start}
                  style={styles.gridRow}
                  onLayout={(e) => {
                    const { y, height } = e.nativeEvent.layout;
                    setRowBottoms((prev) => prev.map((v, i) => (i === row ? y + height : v)));
                  }}
                >
                  {/* Live: the area's pop-up (an area that does not apply has none); sample: its own popover */}
                  {categories.slice(start, start + 2).map((c, i) => (
                    <CategoryCard
                      key={c.id}
                      category={c}
                      open={!isLiveScan && openCategory === start + i}
                      onPress={!isLiveScan ? () => toggleCategory(start + i) : categoryPercent(c) === null ? undefined : () => setExplain({ kind: 'area', name: c.id as DimensionName })}
                    />
                  ))}
                </View>
              ))}
            </View>

            <View style={styles.tabs}>
              {(
                [
                  { key: 'recs', label: `To fix (${toFixTotal})` },
                  { key: 'clear', label: 'What we checked' },
                  { key: 'citations', label: `Citations (${counts.citations})` },
                ] as const
              ).map((o) => (
                <Pressable key={o.key} onPress={() => setTab(o.key)} style={[styles.tab, tab === o.key && styles.toggleOn]}>
                  <Text style={[styles.tabText, tab === o.key && styles.toggleTextOn]} numberOfLines={1}>
                    {o.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {tab === 'recs' && (
              <View style={styles.panel}>
                {isLiveScan
                  ? liveCards.map((card) => <FixCardView key={`${card.pairOrder}-${card.missingLink ? 'link' : 'pair'}`} card={card} onShowWhere={showWhere} />)
                  : groupRecommendations(recs).map((group) => (
                    <View key={group[0].id}>
                      {group.map((rec) => <RecommendationCard key={rec.id} rec={rec} onShow={() => showInManuscript(rec)} />)}
                    </View>
                  ))}
                {isLiveScan && unreviewed.length > 0 && (
                  <View style={styles.unreviewed}>
                    <Text style={styles.unreviewedTitle}>{unreviewedMessage(scan?.result, unreviewed.length)}</Text>
                    {unreviewed.map((pair) => (
                      <Text key={pair.order} style={styles.unreviewedItem}>{pair.a} ↔ {pair.b}</Text>
                    ))}
                  </View>
                )}
                {shownCount === 0 && small.length > 0 && <SmallIssueList title="No recommendations. The weakest connections that cost points:" items={small.slice(0, 3)} />}
                {shownCount === 0 && small.length === 0 && unreviewed.length === 0 && <Text style={styles.citeIntro}>No recommendations to show.</Text>}
              </View>
            )}

            {tab === 'clear' && (
              <View style={styles.panel}>
                {locked && isLiveScan ? <Text style={styles.citeIntro}>Unlock the full report to see the sections with no issues.</Text> :
                allClear.map((l) => (
                  <View key={`${l.from}-${l.to}`} style={styles.clearRow}>
                    <Text style={styles.clearTitle}>
                      {l.from} <Text style={styles.clearArrow}>↔</Text> {l.to}
                    </Text>
                    <View style={styles.clearNote}>
                      <LineIcon name="checkCircle" size={15} color="#0F7A55" />
                      <Text style={styles.clearNoteText}>Minor vocabulary difference detected. No action needed.</Text>
                    </View>
                  </View>
                ))}
                {!(locked && isLiveScan) && small.length > 0 && <SmallIssueList title="Small issues that cost points" items={small} />}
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

            {openCategory !== null && (
              <CategoryPopover
                category={categories[openCategory]}
                top={GRID_TOP + rowBottoms[openCategory < 2 ? 0 : 1] + 6}
                arrowLeft={openCategory % 2 === 0 ? '22%' : '72%'}
                onClose={() => setOpenCategory(null)}
              />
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
          <Text style={styles.unlockTitle}>{lockedCount} more recommendations in the full report</Text>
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
                    activeId={sheetRec?.id}
                    onPick={(rec) => {
                      if (!isLiveScan) {
                        setSheetRec(rec);
                        return;
                      }
                      setSheetCard(liveCards.find((card) => card.items.some((item) => item.id === rec.id)) ?? null);
                    }}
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
                    <Text style={styles.lockTitle}>Unlock the full report to read every section and see all {lockedCount} more recommendations</Text>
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

      <BottomSheet inline visible={!!sheetRec || !!sheetCard} onClose={closeSheet}>
        {sheetCard ? (
          <ScrollView style={styles.cardSheet} showsVerticalScrollIndicator={false}>
            <FixCardView card={sheetCard} onShowWhere={(item) => { closeSheet(); showWhere(item); }} />
          </ScrollView>
        ) : sheetRec && (
          <View style={styles.sheet}>
            <View style={styles.sheetTagRow}>
              <View style={styles.sheetTag}>
                <View style={styles.sheetDot} />
                <Text style={styles.sheetTagText}>
                  NEEDS ATTENTION · {sheetRec.from.toUpperCase()} ↔ {sheetRec.to.toUpperCase()}
                </Text>
              </View>
              <Pressable onPress={closeSheet} style={styles.sheetClose} accessibilityLabel="Close">
                <LineIcon name="close" size={16} color={brand.label} />
              </Pressable>
            </View>
            <Text style={styles.sheetTitle}>{sheetRec.title}</Text>
            <Text style={styles.sheetWhy}>{sheetRec.why}</Text>
            <View style={styles.fix}>
              <Text style={styles.fixLabel}>SUGGESTED FIX</Text>
              <Text style={styles.fixText}>
                {sheetRec.action} at the {sheetRec.where}.
              </Text>
              <View style={styles.fixQuote}>
                <Text style={styles.fixQuoteText}>{sheetRec.sentences}</Text>
              </View>
            </View>
            <PressableScale onPress={closeSheet} style={styles.gotIt}>
              <Text style={styles.gotItText}>Got it</Text>
            </PressableScale>
          </View>
        )}
      </BottomSheet>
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
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginTop: 16,
    marginHorizontal: 16,
    padding: 18,
    borderRadius: 24,
  },
  ring: {
    width: 108,
    height: 108,
  },
  ringCenter: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringScore: {
    fontFamily: fonts.sans[800],
    fontSize: 32,
    lineHeight: 34,
    letterSpacing: -1,
    color: '#FFFFFF',
  },
  ringMax: {
    fontFamily: fonts.sans[700],
    fontSize: 11,
    color: 'rgba(255,255,255,0.7)',
  },
  heroText: {
    flex: 1,
    minWidth: 0,
    gap: 7,
  },
  heroTitle: {
    fontFamily: fonts.sans[800],
    fontSize: 19,
    lineHeight: 23,
    letterSpacing: -0.38,
    color: '#FFFFFF',
  },
  heroSub: {
    fontFamily: fonts.sans[400],
    fontSize: 12.5,
    lineHeight: 19,
    color: '#D3D1F5',
  },

  // Breakdown
  breakdownHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 20,
    marginHorizontal: 16,
  },
  breakdownLabel: {
    flexShrink: 1,
    fontFamily: fonts.mono[400],
    fontSize: 11,
    letterSpacing: 1.54,
    color: brand.hint,
  },
  breakdownHint: {
    fontFamily: fonts.sans[600],
    fontSize: 11.5,
    color: brand.placeholder,
  },
  grid: {
    gap: 10,
    marginTop: GRID_TOP,
    marginHorizontal: 16,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  catCard: {
    flex: 1,
    minWidth: 0,
    gap: 5,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: brand.line,
    backgroundColor: '#FFFFFF',
  },
  catCardOpen: {
    borderColor: '#B9B6F2',
  },
  catLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  catLabel: {
    flex: 1,
    fontFamily: fonts.sans[600],
    fontSize: 12.5,
    color: brand.label,
  },
  catScoreRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 3,
    marginTop: 2,
  },
  catScore: {
    fontFamily: fonts.sans[800],
    fontSize: 25,
    letterSpacing: -0.6,
    color: brand.ink,
  },
  catUnit: {
    fontFamily: fonts.sans[600],
    fontSize: 12,
    color: brand.hint,
  },
  catNa: {
    marginTop: 2,
    paddingVertical: 3,
    fontFamily: fonts.sans[800],
    fontSize: 20,
    letterSpacing: -0.4,
    color: brand.ink,
  },
  catCaption: {
    marginTop: 1,
    fontFamily: fonts.sans[600],
    fontSize: 11.5,
    color: brand.icon,
  },
  bar: {
    height: 6,
    borderRadius: 4,
    backgroundColor: brand.line,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
  },

  // Category popover
  pop: {
    position: 'absolute',
    left: 16,
    right: 16,
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#CFCDF5',
    backgroundColor: '#FFFFFF',
    shadowColor: brand.ink,
    shadowOffset: { width: 0, height: 20 },
    shadowOpacity: 0.3,
    shadowRadius: 24,
    elevation: 16,
  },
  popArrow: {
    position: 'absolute',
    top: -7,
    width: 12,
    height: 12,
    backgroundColor: '#FFFFFF',
    borderLeftWidth: 1,
    borderTopWidth: 1,
    borderColor: '#CFCDF5',
    transform: [{ rotate: '45deg' }],
  },
  popHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  popTitle: {
    flexShrink: 1,
    fontFamily: fonts.sans[800],
    fontSize: 15,
    color: brand.ink,
  },
  popScore: {
    fontFamily: fonts.sans[800],
    fontSize: 22,
    color: brand.ink,
  },
  popUnit: {
    fontFamily: fonts.sans[600],
    fontSize: 13,
    color: brand.hint,
  },
  popNa: {
    fontFamily: fonts.sans[800],
    fontSize: 15,
    color: brand.hint,
  },
  popDesc: {
    fontFamily: fonts.sans[400],
    fontSize: 13.5,
    lineHeight: 20,
    color: brand.sub,
  },
  popRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 4,
    marginBottom: 6,
  },
  popRowLabel: {
    flex: 1,
    fontFamily: fonts.sans[700],
    fontSize: 13,
    color: brand.ink,
  },
  popRowValue: {
    fontFamily: fonts.sans[700],
    fontSize: 13,
    color: brand.ink,
  },
  popNote: {
    marginTop: 4,
    fontFamily: fonts.sans[400],
    fontSize: 13,
    lineHeight: 19,
    color: brand.hint,
  },
  popClose: {
    marginTop: 6,
    height: 42,
    borderRadius: 14,
    backgroundColor: brand.tint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  popCloseText: {
    fontFamily: fonts.sans[800],
    fontSize: 14,
    color: brand.primary,
  },

  // Category detail
  pointsBar: {
    flexDirection: 'row',
    height: 8,
    borderRadius: 5,
    backgroundColor: GROUP_LOST,
    overflow: 'hidden',
    marginTop: 6,
    marginBottom: 6,
  },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 9, height: 9, borderRadius: 5 },
  legendText: { fontFamily: fonts.sans[400], fontSize: 11.5, color: '#4C4A6B' },
  popGroup: { marginTop: 8, fontFamily: fonts.sans[800], fontSize: 13.5, color: '#1A0F4B' },
  popBasis: { fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 17, color: '#4C4A6B' },
  popBasisBold: { fontFamily: fonts.sans[800], color: '#1A0F4B' },
  computeBox: { marginTop: 8, padding: 12, gap: 2, borderRadius: 12, borderWidth: 1, borderColor: '#EEEDF4', backgroundColor: '#F6F6FA' },
  computeHead: { fontFamily: fonts.sans[800], fontSize: 13, color: '#1A0F4B', marginBottom: 2 },
  computeLine: { fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 19, color: '#2A2750' },
  computeStrong: { fontFamily: fonts.sans[800], color: '#1A0F4B' },
  stepLink: { marginTop: 4, fontFamily: fonts.sans[700], fontSize: 12, color: '#6A0DC9' },
  popWarn: {
    marginTop: 4,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#F1EBB5',
    backgroundColor: '#FBF9E3',
    fontFamily: fonts.sans[400],
    fontSize: 12,
    lineHeight: 17,
    color: '#8A4B00',
  },
  detailScrim: { flex: 1, justifyContent: 'center', padding: 10, backgroundColor: 'rgba(11,10,46,0.5)' },
  detailCard: { maxHeight: '90%', borderRadius: 18, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  detailHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 18, paddingBottom: 8 },
  detailTitle: { flexShrink: 1, fontFamily: fonts.sans[800], fontSize: 17, color: '#1A0F4B' },
  detailDesc: { marginTop: 4, fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 17, color: '#6B6890' },
  detailClose: { fontFamily: fonts.sans[700], fontSize: 14, color: '#6B6890' },
  detailBody: { paddingHorizontal: 18, paddingBottom: 18, gap: 4 },
  detailGroup: { marginTop: 14, fontFamily: fonts.sans[800], fontSize: 15, color: '#1A0F4B' },
  detailLine: { fontFamily: fonts.sans[400], fontSize: 12.5, lineHeight: 19, color: '#2A2750' },
  putBox: { marginTop: 18, padding: 14, gap: 6, borderRadius: 12, backgroundColor: '#F6F6FA' },
  putTitle: { fontFamily: fonts.sans[800], fontSize: 13, color: '#1A0F4B' },
  putFormula: { fontFamily: fonts.sans[800], fontSize: 14.5, color: '#1A0F4B' },
  putCalc: { fontFamily: fonts.sans[600], fontSize: 12, color: '#2A2750' },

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
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 10,
    alignItems: 'center',
  },
  tabText: {
    fontFamily: fonts.sans[700],
    fontSize: 12.5,
    color: brand.muted,
  },
  panel: {
    gap: 10,
    marginTop: 14,
    marginHorizontal: 16,
  },

  // Recommendation
  recCard: {
    gap: 16,
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: brand.line,
    backgroundColor: '#FFFFFF',
  },
  recTagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  recTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 5,
    paddingHorizontal: 11,
    borderRadius: 999,
    backgroundColor: '#DDF7E8',
  },
  recTagText: {
    fontFamily: fonts.sans[800],
    fontSize: 12,
    color: '#12703F',
  },
  recCategory: {
    fontFamily: fonts.sans[600],
    fontSize: 12.5,
    color: brand.hint,
  },
  recTitle: {
    fontFamily: fonts.sans[800],
    fontSize: 19,
    lineHeight: 25,
    letterSpacing: -0.28,
    color: brand.ink,
  },
  recLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  recChip: {
    flexShrink: 1,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: '#F1F0FF',
    overflow: 'hidden',
    fontFamily: fonts.sans[800],
    fontSize: 12,
    color: brand.primary,
  },
  weakLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  weakDash: {
    width: 10,
    height: 2,
    backgroundColor: '#E0A53C',
  },
  weakText: {
    fontFamily: fonts.sans[700],
    fontSize: 11,
    color: '#B7791F',
  },
  recWhy: {
    fontFamily: fonts.sans[400],
    fontSize: 14.5,
    lineHeight: 23,
    color: '#3C3A5C',
  },
  recDivider: {
    height: 1,
    backgroundColor: brand.softLine,
  },
  recStepsLabel: {
    fontFamily: fonts.sans[800],
    fontSize: 12,
    letterSpacing: 0.96,
    color: brand.hint,
  },
  recStep: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  recStepBody: {
    gap: 9,
  },
  recStepNum: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: brand.tint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recStepNumText: {
    fontFamily: fonts.sans[800],
    fontSize: 13,
    color: brand.primary,
  },
  recStepText: {
    paddingTop: 3,
    fontFamily: fonts.sans[400],
    fontSize: 14.5,
    lineHeight: 22,
    color: brand.ink,
  },
  recStepBold: {
    fontFamily: fonts.sans[700],
  },
  recQuote: {
    paddingVertical: 13,
    paddingLeft: 17,
    paddingRight: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#BFEBD3',
    backgroundColor: '#ECFBF3',
    overflow: 'hidden',
  },
  recQuoteBar: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: 4,
    backgroundColor: '#10B981',
  },
  recQuoteText: {
    fontFamily: fonts.serif[400],
    fontSize: 15.5,
    lineHeight: 25,
    color: '#10311F',
  },
  recActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  recShow: {
    flexGrow: 1,
    flexBasis: 130,
    height: 46,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: brand.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  recShowText: {
    fontFamily: fonts.sans[800],
    fontSize: 14,
    color: brand.primary,
  },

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
  clearNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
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
  sheet: {
    gap: 10,
  },
  sheetTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sheetTag: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sheetDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#F5A524',
  },
  sheetTagText: {
    flex: 1,
    fontFamily: fonts.mono[500],
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 0.44,
    color: '#B7791F',
  },
  sheetClose: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F1F0FA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetTitle: {
    marginTop: 2,
    fontFamily: fonts.sans[800],
    fontSize: 21,
    lineHeight: 26,
    letterSpacing: -0.32,
    color: brand.ink,
  },
  sheetWhy: {
    fontFamily: fonts.sans[400],
    fontSize: 14.5,
    lineHeight: 22,
    color: brand.label,
  },
  fix: {
    paddingVertical: 13,
    paddingHorizontal: 15,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: brand.tint,
  },
  fixLabel: {
    marginBottom: 6,
    fontFamily: fonts.mono[500],
    fontSize: 10.5,
    letterSpacing: 1.05,
    color: brand.primary,
  },
  fixText: {
    fontFamily: fonts.sans[400],
    fontSize: 14.5,
    lineHeight: 22,
    color: '#1B1A47',
  },
  fixQuote: {
    marginTop: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#BFEBD3',
    backgroundColor: '#ECFBF3',
  },
  fixQuoteText: {
    fontFamily: fonts.serif[400],
    fontSize: 14.5,
    lineHeight: 22,
    color: '#10311F',
  },
  gotIt: {
    marginTop: 4,
    height: 52,
    borderRadius: 14,
    backgroundColor: '#1F2DB8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gotItText: {
    fontFamily: fonts.sans[800],
    fontSize: 15.5,
    color: '#FFFFFF',
  },
});
